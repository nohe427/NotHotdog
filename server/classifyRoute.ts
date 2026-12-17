import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import type {
  ApiErrorPayload,
  HealthResponse,
  MediaResolution,
} from '../shared/types.js';
import {
  classifyWithDecisions,
  DECISIONS_MODEL,
  DecisionsError,
} from './decisionsClient.js';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/gif',
]);

const ALLOWED_RESOLUTIONS = new Set<MediaResolution>([
  'low',
  'medium',
  'high',
  'ultra_high',
]);

const MAX_DECODED_BYTES = 10 * 1024 * 1024;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export interface CreateAppOptions {
  envApiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
}

function sendError(
  res: Response,
  status: number,
  code: ApiErrorPayload['error']['code'],
  message: string,
): void {
  const payload: ApiErrorPayload = {
    error: {
      code,
      message,
    },
  };
  res.status(status).json(payload);
}

function resolveEnvApiKey(options?: CreateAppOptions): string | undefined {
  if (options?.envApiKey !== undefined) {
    const trimmed = options.envApiKey.trim();
    return trimmed || undefined;
  }
  const envVal = process.env.GEMINI_API_KEY?.trim();
  return envVal || undefined;
}

function resolveDistDir(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'dist'),
    path.resolve(import.meta.dirname, '..', 'dist'),
    path.resolve(import.meta.dirname, '..', '..', 'dist'),
  ];

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

function stripDataUrlPrefix(rawBase64: string): {
  base64: string;
  extractedMimeType?: string;
} {
  const trimmed = rawBase64.trim();
  const match = /^data:([^;]+);base64,(.*)$/s.exec(trimmed);
  if (match) {
    return {
      extractedMimeType: match[1].trim().toLowerCase(),
      base64: match[2].replace(/\s+/g, ''),
    };
  }
  return {
    base64: trimmed.replace(/\s+/g, ''),
  };
}

export function createApp(options?: CreateAppOptions) {
  const app = express();

  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const payload: HealthResponse = {
      ok: true,
      model: DECISIONS_MODEL,
      hasServerApiKey: Boolean(resolveEnvApiKey(options)),
    };
    res.json(payload);
  });

  app.post('/api/classify', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      sendError(
        res,
        400,
        'invalid_request',
        'Request body must be a JSON object.',
      );
      return;
    }

    const rawImage = body.imageBase64;
    if (typeof rawImage !== 'string') {
      sendError(
        res,
        400,
        'invalid_request',
        'imageBase64 must be a non-empty base64 string.',
      );
      return;
    }

    const { base64: cleanBase64, extractedMimeType } =
      stripDataUrlPrefix(rawImage);

    if (
      !cleanBase64 ||
      cleanBase64.length % 4 === 1 ||
      !BASE64_PATTERN.test(cleanBase64)
    ) {
      sendError(
        res,
        400,
        'invalid_request',
        'imageBase64 must be a valid, non-empty base64-encoded image.',
      );
      return;
    }

    const decodedBuffer = Buffer.from(cleanBase64, 'base64');
    if (decodedBuffer.byteLength === 0) {
      sendError(
        res,
        400,
        'invalid_request',
        'Decoded image payload cannot be empty.',
      );
      return;
    }

    if (decodedBuffer.byteLength > MAX_DECODED_BYTES) {
      sendError(
        res,
        400,
        'invalid_request',
        'Decoded image exceeds the 10MB maximum size.',
      );
      return;
    }

    const rawMimeType =
      typeof body.mimeType === 'string'
        ? body.mimeType.trim().toLowerCase()
        : extractedMimeType;

    if (!rawMimeType || !ALLOWED_MIME_TYPES.has(rawMimeType)) {
      sendError(
        res,
        400,
        'invalid_request',
        'Unsupported or missing image mimeType. Allowed types: image/jpeg, image/png, image/webp, image/heic, image/heif, image/gif.',
      );
      return;
    }

    let resolution: MediaResolution = 'medium';
    if (body.resolution !== undefined) {
      if (
        typeof body.resolution !== 'string' ||
        !ALLOWED_RESOLUTIONS.has(body.resolution as MediaResolution)
      ) {
        sendError(
          res,
          400,
          'invalid_request',
          'resolution must be one of: low, medium, high, ultra_high.',
        );
        return;
      }
      resolution = body.resolution as MediaResolution;
    }

    let threshold = 0.5;
    if (body.threshold !== undefined) {
      if (
        typeof body.threshold !== 'number' ||
        !Number.isFinite(body.threshold)
      ) {
        sendError(
          res,
          400,
          'invalid_request',
          'threshold must be a finite number.',
        );
        return;
      }
      threshold = Math.min(0.95, Math.max(0.05, body.threshold));
    }

    const headerApiKey = req.header('x-gemini-api-key')?.trim();
    const apiKey = headerApiKey || resolveEnvApiKey(options);

    if (!apiKey) {
      sendError(
        res,
        401,
        'missing_api_key',
        'No Gemini API key configured. Provide X-Gemini-Api-Key or set GEMINI_API_KEY on the server.',
      );
      return;
    }

    try {
      const result = await classifyWithDecisions({
        apiKey,
        imageBase64: cleanBase64,
        mimeType: rawMimeType,
        resolution,
        threshold,
        baseUrl: options?.baseUrl,
        timeoutMs: options?.timeoutMs,
        maxRetries: options?.maxRetries,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof DecisionsError) {
        sendError(res, err.status, err.code, err.message);
        return;
      }
      sendError(
        res,
        500,
        'upstream_error',
        'Unexpected server error while evaluating image.',
      );
    }
  });

  const distDir = resolveDistDir();
  if (distDir) {
    const indexHtmlPath = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method === 'GET' && !req.path.startsWith('/api')) {
        return res.sendFile(indexHtmlPath);
      }
      next();
    });
  }

  app.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
      const record = err as { type?: string; status?: number; statusCode?: number };
      const status = record?.status ?? record?.statusCode;

      if (record?.type === 'entity.too.large' || status === 413) {
        sendError(
          res,
          413,
          'invalid_request',
          'Request JSON payload exceeds the 15MB limit.',
        );
        return;
      }

      if (
        err instanceof SyntaxError ||
        record?.type === 'entity.parse.failed' ||
        status === 400
      ) {
        sendError(
          res,
          400,
          'invalid_request',
          'Malformed JSON request body.',
        );
        return;
      }

      sendError(
        res,
        500,
        'upstream_error',
        'Unexpected server error.',
      );
    },
  );

  return app;
}
