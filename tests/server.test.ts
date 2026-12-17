import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  ApiErrorPayload,
  ClassifyResponse,
  HealthResponse,
} from '../shared/types.js';
import { createApp } from '../server/classifyRoute.js';
import { classifyWithDecisions, DecisionsError } from '../server/decisionsClient.js';

interface RecordedUpstreamRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown>;
}

type MockHandler = (
  req: RecordedUpstreamRequest,
  res: http.ServerResponse,
) => void | Promise<void>;

const SAMPLE_IMAGE_BASE64 = Buffer.from('fake-jpeg-bytes-for-test').toString(
  'base64',
);

function makeDecisionsPayload(options: {
  isHotdogNoul: number;
  isFoodNoul?: number;
  choice?: string;
  score?: number;
  inputTokens?: number;
}) {
  const {
    isHotdogNoul,
    isFoodNoul = 0.992,
    choice = isHotdogNoul >= 0.5 ? 'hotdog' : 'pizza',
    score = isHotdogNoul >= 0.5 ? 2.91 : 0.04,
    inputTokens = 312,
  } = options;

  return {
    answers: {
      is_hotdog: {
        type: 'noul',
        noul: isHotdogNoul,
        confidence: Math.max(isHotdogNoul, 1 - isHotdogNoul),
      },
      is_food: {
        type: 'noul',
        noul: isFoodNoul,
        confidence: Math.max(isFoodNoul, 1 - isFoodNoul),
      },
      subject_category: {
        type: 'choice',
        choice,
        confidence: 0.94,
        probabilities: {
          hotdog: choice === 'hotdog' ? 0.94 : 0.01,
          pizza: choice === 'pizza' ? 0.94 : 0.02,
          burger_or_sandwich: 0.02,
          other_food: 0.01,
          pet_dog: choice === 'pet_dog' ? 0.94 : 0.01,
          not_food: 0.01,
        },
      },
      hotdog_classic_score: {
        type: 'score',
        score,
        confidence: 0.91,
        probabilities: {
          '0': isHotdogNoul >= 0.5 ? 0.01 : 0.96,
          '1': 0.02,
          '2': 0.05,
          '3': isHotdogNoul >= 0.5 ? 0.92 : 0.01,
        },
        legend: {
          '0': 'Not a hot dog',
          '1': 'Hotdog-adjacent or deconstructed',
          '2': 'Specialty or heavily topped hot dog',
          '3': 'Classic American hot dog in a bun',
        },
      },
    },
    usage: {
      total_input_tokens: inputTokens,
      total_output_tokens: 0,
      total_tokens: inputTokens,
      input_tokens_by_modality: [
        { modality: 'IMAGE', tokens: 258 },
        { modality: 'TEXT', tokens: 54 },
      ],
    },
  };
}

async function startHttpServer(
  handler: http.RequestListener,
): Promise<{ server: http.Server; baseUrl: string }> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as AddressInfo;
  return {
    server,
    baseUrl: `http://127.0.0.1:${addr.port}`,
  };
}

async function stopHttpServer(server: http.Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe('SeeFood server & Gemini Decision 2 integration', () => {
  let mockServer: http.Server;
  let mockBaseUrl: string;
  let recordedRequests: RecordedUpstreamRequest[] = [];
  let currentMockHandler: MockHandler;

  let appServer: http.Server;
  let appBaseUrl: string;

  beforeAll(async () => {
    const mock = await startHttpServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        let parsedBody: Record<string, unknown> = {};
        try {
          parsedBody = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
        } catch {
          parsedBody = {};
        }
        const recorded: RecordedUpstreamRequest = {
          method: req.method ?? '',
          url: req.url ?? '',
          headers: req.headers,
          body: parsedBody,
        };
        recordedRequests.push(recorded);
        void Promise.resolve(currentMockHandler(recorded, res));
      });
    });
    mockServer = mock.server;
    mockBaseUrl = mock.baseUrl;

    const app = createApp({
      envApiKey: 'test-server-key',
      baseUrl: mockBaseUrl,
      maxRetries: 0,
    });
    const startedApp = await startHttpServer(app);
    appServer = startedApp.server;
    appBaseUrl = startedApp.baseUrl;
  });

  afterAll(async () => {
    await stopHttpServer(appServer);
    await stopHttpServer(mockServer);
  });

  beforeEach(() => {
    recordedRequests = [];
    currentMockHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(makeDecisionsPayload({ isHotdogNoul: 0.997 })));
    };
  });

  it('GET /api/health reports model and server API key presence', async () => {
    const res = await fetch(`${appBaseUrl}/api/health`);
    expect(res.status).toBe(200);
    const json = (await res.json()) as HealthResponse;
    expect(json).toEqual({
      ok: true,
      model: 'gemini-decision-2',
      hasServerApiKey: true,
    });

    const noKeyApp = createApp({ envApiKey: '', baseUrl: mockBaseUrl });
    const noKeyServer = await startHttpServer(noKeyApp);
    try {
      const resNoKey = await fetch(`${noKeyServer.baseUrl}/api/health`);
      expect(resNoKey.status).toBe(200);
      const jsonNoKey = (await resNoKey.json()) as HealthResponse;
      expect(jsonNoKey).toEqual({
        ok: true,
        model: 'gemini-decision-2',
        hasServerApiKey: false,
      });
    } finally {
      await stopHttpServer(noKeyServer.server);
    }
  });

  it('sends POST /v1beta/decisions via @google/genai with gemini-decision-2, image input, and all 4 typed questions', async () => {
    const dataUrl = `data:image/png;base64,${SAMPLE_IMAGE_BASE64}`;
    const res = await fetch(`${appBaseUrl}/api/classify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: dataUrl,
        mimeType: 'image/png',
        resolution: 'high',
      }),
    });

    expect(res.status).toBe(200);
    const json = (await res.json()) as ClassifyResponse;
    expect(json.isHotdog).toBe(true);
    expect(json.verdict).toBe('hotdog');
    expect(json.model).toBe('gemini-decision-2');
    expect(json.decisions.isHotdog.probability).toBeCloseTo(0.997, 5);
    expect(json.usage.totalOutputTokens).toBe(0);
    expect(json.usage.totalInputTokens).toBe(312);

    expect(recordedRequests).toHaveLength(1);
    const upstream = recordedRequests[0];
    expect(upstream.method).toBe('POST');
    expect(upstream.url).toBe('/v1beta/decisions');
    expect(upstream.headers['x-goog-api-key']).toBe('test-server-key');
    expect(upstream.body.model).toBe('gemini-decision-2');
    expect(upstream.body.input).toEqual([
      {
        type: 'image',
        data: SAMPLE_IMAGE_BASE64,
        mime_type: 'image/png',
        resolution: 'high',
      },
    ]);

    const questions = upstream.body.questions as Record<
      string,
      Record<string, unknown>
    >;
    expect(Object.keys(questions).sort()).toEqual([
      'hotdog_classic_score',
      'is_food',
      'is_hotdog',
      'subject_category',
    ]);
    expect(questions.is_hotdog.type).toBe('noul');
    expect(questions.is_food.type).toBe('noul');
    expect(questions.subject_category.type).toBe('choice');
    expect(
      Object.keys(questions.subject_category.criteria as Record<string, string>),
    ).toEqual([
      'hotdog',
      'pizza',
      'burger_or_sandwich',
      'other_food',
      'pet_dog',
      'not_food',
    ]);
    expect(questions.hotdog_classic_score.type).toBe('score');
    expect(Array.isArray(questions.hotdog_classic_score.criteria)).toBe(true);
    expect(
      (questions.hotdog_classic_score.criteria as string[]).length,
    ).toBe(4);
  });

  it('classifies not-hotdog (noul: 0.004) accurately', async () => {
    currentMockHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          makeDecisionsPayload({
            isHotdogNoul: 0.004,
            isFoodNoul: 0.02,
            choice: 'pet_dog',
            score: 0.01,
          }),
        ),
      );
    };

    const res = await fetch(`${appBaseUrl}/api/classify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: SAMPLE_IMAGE_BASE64,
        mimeType: 'image/jpeg',
      }),
    });

    expect(res.status).toBe(200);
    const json = (await res.json()) as ClassifyResponse;
    expect(json.isHotdog).toBe(false);
    expect(json.verdict).toBe('not_hotdog');
    expect(json.decisions.isHotdog.probability).toBeCloseTo(0.004, 5);
    expect(json.decisions.subjectCategory.choice).toBe('pet_dog');
    expect(json.usage.totalOutputTokens).toBe(0);
  });

  it('supports Decision 2 exact boundary probabilities noul = 0 and noul = 1', async () => {
    currentMockHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          makeDecisionsPayload({
            isHotdogNoul: 0,
            isFoodNoul: 0,
            choice: 'not_food',
            score: 0,
          }),
        ),
      );
    };

    const zeroResult = await classifyWithDecisions({
      apiKey: 'direct-test-key',
      imageBase64: SAMPLE_IMAGE_BASE64,
      mimeType: 'image/jpeg',
      baseUrl: mockBaseUrl,
      maxRetries: 0,
    });
    expect(zeroResult.decisions.isHotdog.probability).toBe(0);
    expect(zeroResult.isHotdog).toBe(false);
    expect(zeroResult.verdict).toBe('not_hotdog');

    currentMockHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          makeDecisionsPayload({
            isHotdogNoul: 1,
            isFoodNoul: 1,
            choice: 'hotdog',
            score: 3,
          }),
        ),
      );
    };

    const oneResult = await classifyWithDecisions({
      apiKey: 'direct-test-key',
      imageBase64: SAMPLE_IMAGE_BASE64,
      mimeType: 'image/jpeg',
      baseUrl: mockBaseUrl,
      maxRetries: 0,
    });
    expect(oneResult.decisions.isHotdog.probability).toBe(1);
    expect(oneResult.isHotdog).toBe(true);
    expect(oneResult.verdict).toBe('hotdog');
  });

  it('respects custom threshold and clamps threshold to [0.05, 0.95]', async () => {
    currentMockHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(makeDecisionsPayload({ isHotdogNoul: 0.72 })));
    };

    const resStrict = await fetch(`${appBaseUrl}/api/classify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: SAMPLE_IMAGE_BASE64,
        mimeType: 'image/jpeg',
        threshold: 0.8,
      }),
    });
    const strictJson = (await resStrict.json()) as ClassifyResponse;
    expect(strictJson.threshold).toBe(0.8);
    expect(strictJson.isHotdog).toBe(false);
    expect(strictJson.verdict).toBe('not_hotdog');

    const resClampedHigh = await fetch(`${appBaseUrl}/api/classify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: SAMPLE_IMAGE_BASE64,
        mimeType: 'image/jpeg',
        threshold: 0.99,
      }),
    });
    const clampedHighJson = (await resClampedHigh.json()) as ClassifyResponse;
    expect(clampedHighJson.threshold).toBe(0.95);
    expect(clampedHighJson.isHotdog).toBe(false);

    const resClampedLow = await fetch(`${appBaseUrl}/api/classify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: SAMPLE_IMAGE_BASE64,
        mimeType: 'image/jpeg',
        threshold: 0.01,
      }),
    });
    const clampedLowJson = (await resClampedLow.json()) as ClassifyResponse;
    expect(clampedLowJson.threshold).toBe(0.05);
    expect(clampedLowJson.isHotdog).toBe(true);
  });

  it('forwards X-Gemini-Api-Key header and returns 401 missing_api_key when no key is available', async () => {
    const noKeyApp = createApp({
      envApiKey: '',
      baseUrl: mockBaseUrl,
      maxRetries: 0,
    });
    const noKeyServer = await startHttpServer(noKeyApp);
    try {
      const missingRes = await fetch(`${noKeyServer.baseUrl}/api/classify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: SAMPLE_IMAGE_BASE64,
          mimeType: 'image/jpeg',
        }),
      });
      expect(missingRes.status).toBe(401);
      const missingPayload = (await missingRes.json()) as ApiErrorPayload;
      expect(missingPayload.error.code).toBe('missing_api_key');
      expect(recordedRequests).toHaveLength(0);

      const headerRes = await fetch(`${noKeyServer.baseUrl}/api/classify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Gemini-Api-Key': 'user-provided-byok-key',
        },
        body: JSON.stringify({
          imageBase64: SAMPLE_IMAGE_BASE64,
          mimeType: 'image/jpeg',
        }),
      });
      expect(headerRes.status).toBe(200);
      expect(recordedRequests).toHaveLength(1);
      expect(recordedRequests[0].headers['x-goog-api-key']).toBe(
        'user-provided-byok-key',
      );
    } finally {
      await stopHttpServer(noKeyServer.server);
    }
  });

  it('returns 400 invalid_request for invalid MIME type or empty imageBase64', async () => {
    const badMimeRes = await fetch(`${appBaseUrl}/api/classify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: SAMPLE_IMAGE_BASE64,
        mimeType: 'application/pdf',
      }),
    });
    expect(badMimeRes.status).toBe(400);
    const badMimeJson = (await badMimeRes.json()) as ApiErrorPayload;
    expect(badMimeJson.error.code).toBe('invalid_request');

    const emptyImgRes = await fetch(`${appBaseUrl}/api/classify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: 'data:image/jpeg;base64,',
        mimeType: 'image/jpeg',
      }),
    });
    expect(emptyImgRes.status).toBe(400);
    const emptyImgJson = (await emptyImgRes.json()) as ApiErrorPayload;
    expect(emptyImgJson.error.code).toBe('invalid_request');
    expect(recordedRequests).toHaveLength(0);
  });

  it('maps safety blocks from prompt_feedback to 400 safety_blocked', async () => {
    for (const reason of [
      'safety',
      'prohibited_content',
      'blocklist',
      'image_safety',
      'content_blocked',
    ]) {
      currentMockHandler = (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            prompt_feedback: {
              block_reason: reason,
              block_reason_message: `Blocked due to ${reason}`,
            },
          }),
        );
      };

      const res = await fetch(`${appBaseUrl}/api/classify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: SAMPLE_IMAGE_BASE64,
          mimeType: 'image/jpeg',
        }),
      });
      expect(res.status).toBe(400);
      const errJson = (await res.json()) as ApiErrorPayload;
      expect(errJson.error.code).toBe('safety_blocked');
    }
  });

  it('maps upstream 401/403, 429, 500, and request timeouts to typed DecisionsError responses', async () => {
    currentMockHandler = (_req, res) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'API key not valid' } }));
    };
    const invalidKeyRes = await fetch(`${appBaseUrl}/api/classify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: SAMPLE_IMAGE_BASE64,
        mimeType: 'image/jpeg',
      }),
    });
    expect(invalidKeyRes.status).toBe(401);
    expect(((await invalidKeyRes.json()) as ApiErrorPayload).error.code).toBe(
      'invalid_api_key',
    );

    currentMockHandler = (_req, res) => {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Rate limit exceeded' } }));
    };
    const rateLimitRes = await fetch(`${appBaseUrl}/api/classify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: SAMPLE_IMAGE_BASE64,
        mimeType: 'image/jpeg',
      }),
    });
    expect(rateLimitRes.status).toBe(429);
    expect(((await rateLimitRes.json()) as ApiErrorPayload).error.code).toBe(
      'rate_limited',
    );

    currentMockHandler = (_req, res) => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Internal failure' } }));
    };
    const upstreamRes = await fetch(`${appBaseUrl}/api/classify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: SAMPLE_IMAGE_BASE64,
        mimeType: 'image/jpeg',
      }),
    });
    expect(upstreamRes.status).toBe(502);
    expect(((await upstreamRes.json()) as ApiErrorPayload).error.code).toBe(
      'upstream_error',
    );

    currentMockHandler = (_req, res) => {
      setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(makeDecisionsPayload({ isHotdogNoul: 0.9 })));
        }
      }, 250);
    };
    await expect(
      classifyWithDecisions({
        apiKey: 'timeout-key',
        imageBase64: SAMPLE_IMAGE_BASE64,
        mimeType: 'image/jpeg',
        baseUrl: mockBaseUrl,
        timeoutMs: 50,
        maxRetries: 0,
      }),
    ).rejects.toMatchObject({
      name: 'DecisionsError',
      code: 'upstream_error',
      status: 504,
    });
    expect(DecisionsError).toBeDefined();
  });
});
