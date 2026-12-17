import { GoogleGenAI, type Decisions } from '@google/genai';
import type {
  ApiErrorPayload,
  ClassifyResponse,
  MediaResolution,
} from '../shared/types.js';
import {
  buildHotdogQuestions as buildSharedHotdogQuestions,
  DECISIONS_MODEL,
  parseDecisionResponse,
  SAFETY_BLOCK_REASONS,
} from '../shared/decisionsSchema.js';

export { DECISIONS_MODEL, SAFETY_BLOCK_REASONS };
export const DEFAULT_DECISIONS_TIMEOUT_MS = 15_000;

export type DecisionsErrorCode = ApiErrorPayload['error']['code'];

export class DecisionsError extends Error {
  readonly code: DecisionsErrorCode;
  readonly status: number;

  constructor(code: DecisionsErrorCode, status: number, message: string) {
    super(message);
    this.name = 'DecisionsError';
    this.code = code;
    this.status = status;
  }
}

export interface ClassifyWithDecisionsParams {
  apiKey: string;
  imageBase64: string;
  mimeType: string;
  resolution?: MediaResolution;
  threshold?: number;
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
}

export function buildHotdogQuestions(): Record<string, Decisions.Question> {
  return buildSharedHotdogQuestions();
}

function extractErrorDetails(err: unknown): {
  status?: number;
  text: string;
  message: string;
} {
  if (!err || typeof err !== 'object') {
    const message = typeof err === 'string' ? err : 'Unknown upstream error';
    return { text: message.toLowerCase(), message };
  }

  const record = err as Record<string, unknown>;
  const status =
    typeof record.status === 'number'
      ? record.status
      : typeof record.statusCode === 'number'
        ? record.statusCode
        : undefined;

  const parts: string[] = [];
  if (typeof record.message === 'string') {
    parts.push(record.message);
  }
  if (typeof record.body === 'string') {
    parts.push(record.body);
  }
  if (record.error && typeof record.error === 'object') {
    try {
      parts.push(JSON.stringify(record.error));
    } catch {
      // ignore serialization failure
    }
  }

  const combined = parts.join(' ').trim() || 'Unknown upstream error';
  const rawMessage =
    typeof record.message === 'string' && record.message.trim()
      ? record.message.trim()
      : 'Upstream Gemini Decision 2 request failed.';

  return {
    status,
    text: combined.toLowerCase(),
    message: rawMessage,
  };
}

function mapSdkError(err: unknown, timedOut: boolean): DecisionsError {
  if (err instanceof DecisionsError) {
    return err;
  }

  const errName =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name)
      : '';

  if (
    timedOut ||
    errName === 'APIConnectionTimeoutError' ||
    errName === 'RequestTimeoutError' ||
    errName === 'TimeoutError'
  ) {
    return new DecisionsError(
      'upstream_error',
      504,
      'Gemini Decision 2 request timed out after 15 seconds.',
    );
  }

  const { status, text, message } = extractErrorDetails(err);

  if (
    status === 401 ||
    status === 403 ||
    /api[_ ]?key.*(invalid|expired|not valid|unauthorized|missing)|invalid api key|api_key_invalid|permission_denied|unauthenticated/.test(
      text,
    )
  ) {
    return new DecisionsError(
      'invalid_api_key',
      401,
      'Invalid or unauthorized Gemini API key. Check your key in Settings.',
    );
  }

  if (
    status === 429 ||
    /rate[_ ]?limit|resource_exhausted|quota exceeded|too many requests/.test(
      text,
    )
  ) {
    return new DecisionsError(
      'rate_limited',
      429,
      'Gemini API rate limit reached. Please wait a moment and try again.',
    );
  }

  if (
    /safety|prohibited_content|blocklist|image_safety|content_blocked/.test(
      text,
    )
  ) {
    return new DecisionsError(
      'safety_blocked',
      400,
      'This image was blocked by Gemini safety filters.',
    );
  }

  if (status === 400) {
    return new DecisionsError(
      'invalid_request',
      400,
      'Gemini rejected the image payload as an invalid request.',
    );
  }

  const safeMessage =
    text.includes('timed out') || text.includes('timeout')
      ? 'Gemini Decision 2 request timed out.'
      : message.replace(/key=[^&\s"']+/gi, 'key=[REDACTED]');

  return new DecisionsError(
    'upstream_error',
    status && status >= 500 && status < 600 ? 502 : 502,
    safeMessage || 'Gemini Decision 2 service is temporarily unavailable.',
  );
}

export async function classifyWithDecisions(
  params: ClassifyWithDecisionsParams,
): Promise<ClassifyResponse> {
  const {
    apiKey,
    imageBase64,
    mimeType,
    resolution = 'medium',
    threshold = 0.5,
    baseUrl,
    timeoutMs = DEFAULT_DECISIONS_TIMEOUT_MS,
    maxRetries = 0,
  } = params;

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      apiVersion: 'v1beta',
      ...(baseUrl ? { baseUrl } : {}),
    },
  });

  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(
        new DecisionsError(
          'upstream_error',
          504,
          'Gemini Decision 2 request timed out after 15 seconds.',
        ),
      );
    }, timeoutMs);
  });

  const startedAt = Date.now();
  let response: Decisions.CreateDecisionResponse;

  try {
    response = await Promise.race([
      ai.decisions.create(
        {
          model: DECISIONS_MODEL,
          input: [
            {
              type: 'image',
              data: imageBase64,
              mime_type: mimeType,
              resolution,
            },
          ],
          questions: buildHotdogQuestions(),
        },
        {
          signal: controller.signal,
          maxRetries,
        },
      ),
      timeoutPromise,
    ]);
  } catch (err) {
    throw mapSdkError(err, timedOut);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }

  const latencyMs = Math.max(0, Date.now() - startedAt);
  const parsed = parseDecisionResponse(response, threshold, latencyMs);
  if (!parsed.ok) {
    throw new DecisionsError(parsed.code, parsed.status, parsed.message);
  }
  return parsed.data;
}
