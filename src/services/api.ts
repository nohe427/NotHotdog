import {
  buildHotdogQuestions,
  clampThreshold,
  DECISIONS_MODEL,
  GEMINI_DECISIONS_ENDPOINT,
  parseDecisionResponse,
  stripBase64Prefix,
} from '../../shared/decisionsSchema';
import type {
  ApiErrorPayload,
  ClassifyRequest,
  ClassifyResponse,
  HealthResponse,
} from '../../shared/types';

const DIRECT_TIMEOUT_MS = 15_000;

export function isStaticMode(): boolean {
  return import.meta.env.VITE_STATIC_MODE === 'true';
}

export class ApiClientError extends Error {
  code: string;
  status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
    Object.setPrototypeOf(this, ApiClientError.prototype);
  }
}

function defaultCodeForStatus(status: number): string {
  if (status === 401) return 'missing_api_key';
  if (status === 403) return 'invalid_api_key';
  if (status === 400) return 'invalid_request';
  if (status === 429) return 'rate_limited';
  return 'upstream_error';
}

function isApiErrorPayload(value: unknown): value is ApiErrorPayload {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  if (!record.error || typeof record.error !== 'object') return false;
  const errObj = record.error as Record<string, unknown>;
  return typeof errObj.code === 'string' && typeof errObj.message === 'string';
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  const fallbackCode = defaultCodeForStatus(response.status);
  const fallbackMessage = `Request failed with status ${response.status}.`;

  try {
    const data: unknown = await response.json();
    if (isApiErrorPayload(data)) {
      return new ApiClientError(
        data.error.code || fallbackCode,
        response.status,
        data.error.message || fallbackMessage,
      );
    }
  } catch {
    // Non-JSON error body (e.g. proxy 502 HTML); fall through to status-based error.
  }

  return new ApiClientError(fallbackCode, response.status, fallbackMessage);
}

async function parseDirectGeminiErrorResponse(
  response: Response,
): Promise<ApiClientError> {
  let rawText = '';
  let parsedMessage = '';
  let parsedCode = '';

  try {
    rawText = await response.text();
    if (rawText) {
      const json = JSON.parse(rawText) as {
        error?: { code?: unknown; status?: unknown; message?: unknown };
      };
      if (json && typeof json === 'object' && json.error) {
        if (typeof json.error.message === 'string') {
          parsedMessage = json.error.message.trim();
        }
        if (typeof json.error.status === 'string') {
          parsedCode = json.error.status;
        } else if (typeof json.error.code === 'string') {
          parsedCode = json.error.code;
        }
      }
    }
  } catch {
    // Keep raw text fallback when error body isn't JSON.
  }

  const combined = `${parsedCode} ${parsedMessage} ${rawText}`.toLowerCase();

  if (
    response.status === 401 ||
    response.status === 403 ||
    /api[_ ]?key.*(invalid|expired|not valid|unauthorized|missing)|invalid api key|api_key_invalid|permission_denied|unauthenticated/.test(
      combined,
    )
  ) {
    return new ApiClientError(
      'invalid_api_key',
      response.status === 403 ? 403 : 401,
      'Invalid or unauthorized Gemini API key. Check your key in Settings.',
    );
  }

  if (
    response.status === 429 ||
    /rate[_ ]?limit|resource_exhausted|quota exceeded|too many requests/.test(
      combined,
    )
  ) {
    return new ApiClientError(
      'rate_limited',
      429,
      'Gemini API rate limit reached. Please wait a moment and try again.',
    );
  }

  if (
    /safety|prohibited_content|blocklist|image_safety|content_blocked/.test(
      combined,
    )
  ) {
    return new ApiClientError(
      'safety_blocked',
      400,
      'This image was blocked by Gemini safety filters.',
    );
  }

  if (response.status === 400) {
    return new ApiClientError(
      'invalid_request',
      400,
      parsedMessage || 'Gemini rejected the image payload as an invalid request.',
    );
  }

  return new ApiClientError(
    'upstream_error',
    response.status || 502,
    parsedMessage || `Gemini Decision 2 request failed (${response.status}).`,
  );
}

export async function fetchHealth(): Promise<HealthResponse> {
  if (isStaticMode()) {
    return {
      ok: true,
      model: DECISIONS_MODEL,
      hasServerApiKey: false,
    };
  }

  const response = await fetch('/api/health', {
    method: 'GET',
    headers: {
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as HealthResponse;
}

export async function classifyDirectWithGemini(
  request: ClassifyRequest,
  apiKey: string,
  signal?: AbortSignal,
): Promise<ClassifyResponse> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new ApiClientError(
      'missing_api_key',
      401,
      'Paste your Gemini API key in Settings (or try Demo Mode) to classify photos.',
    );
  }

  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => {
    controller.abort();
  };

  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, DIRECT_TIMEOUT_MS);

  const startedAt = Date.now();
  let response: Response;

  try {
    response = await fetch(GEMINI_DECISIONS_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-goog-api-key': trimmedKey,
      },
      body: JSON.stringify({
        model: DECISIONS_MODEL,
        input: [
          {
            type: 'image',
            data: stripBase64Prefix(request.imageBase64),
            mime_type: request.mimeType,
            resolution: request.resolution ?? 'medium',
          },
        ],
        questions: buildHotdogQuestions(),
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if (signal?.aborted) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      throw new DOMException('Aborted', 'AbortError');
    }
    if (timedOut) {
      throw new ApiClientError(
        'upstream_error',
        504,
        'Gemini Decision 2 request timed out after 15 seconds.',
      );
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    throw new ApiClientError(
      'upstream_error',
      0,
      'Network error: unable to reach Gemini Decision 2 API.',
    );
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onCallerAbort);
  }

  if (!response.ok) {
    throw await parseDirectGeminiErrorResponse(response);
  }

  const latencyMs = Math.max(0, Date.now() - startedAt);
  const rawPayload: unknown = await response.json();
  const parsed = parseDecisionResponse(
    rawPayload,
    clampThreshold(request.threshold),
    latencyMs,
  );

  if (!parsed.ok) {
    throw new ApiClientError(parsed.code, parsed.status, parsed.message);
  }

  return parsed.data;
}

export async function classifyImage(
  request: ClassifyRequest,
  apiKey?: string,
  signal?: AbortSignal,
): Promise<ClassifyResponse> {
  if (isStaticMode()) {
    return classifyDirectWithGemini(request, apiKey ?? '', signal);
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  const trimmedKey = apiKey?.trim();
  if (trimmedKey) {
    headers['X-Gemini-Api-Key'] = trimmedKey;
  }

  let response: Response;
  try {
    response = await fetch('/api/classify', {
      method: 'POST',
      headers,
      body: JSON.stringify(request),
      signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    throw new ApiClientError(
      'upstream_error',
      0,
      'Network error: unable to reach the SeeFood API server.',
    );
  }

  if (response.status === 404 || response.status === 405) {
    return classifyDirectWithGemini(request, apiKey ?? '', signal);
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as ClassifyResponse;
}
