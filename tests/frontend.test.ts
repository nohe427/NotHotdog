// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClassifyResponse, HealthResponse, ScanHistoryItem } from '../shared/types';
import {
  ApiClientError,
  classifyDirectWithGemini,
  classifyImage,
  fetchHealth,
} from '../src/services/api';
import { classifyDemoImage } from '../src/services/demoClassifier';
import { processImageFile, processVideoFrame, type CapturedImage } from '../src/services/imageProcessor';
import { playVerdictSound } from '../src/services/sound';
import { useCamera } from '../src/hooks/useCamera';
import { useClassifier } from '../src/hooks/useClassifier';
import { useHistory } from '../src/hooks/useHistory';

function makeMockResponse(isHotdog: boolean, probability = isHotdog ? 0.99 : 0.01): ClassifyResponse {
  return {
    isHotdog,
    verdict: isHotdog ? 'hotdog' : 'not_hotdog',
    threshold: 0.5,
    model: 'gemini-decision-2',
    latencyMs: 145,
    decisions: {
      isHotdog: { probability, confidence: 0.98 },
      isFood: { probability: 0.99, confidence: 0.98 },
      subjectCategory: {
        choice: isHotdog ? 'hotdog' : 'pizza',
        confidence: 0.97,
        probabilities: {
          hotdog: isHotdog ? 0.97 : 0.01,
          pizza: isHotdog ? 0.01 : 0.97,
        },
      },
      hotdogClassicScore: {
        score: isHotdog ? 2.9 : 0.05,
        confidence: 0.95,
        probabilities: { '0': isHotdog ? 0.01 : 0.97, '3': isHotdog ? 0.95 : 0.01 },
        legend: { '0': 'Not a hot dog', '3': 'Classic American hot dog in a bun' },
      },
    },
    usage: {
      totalInputTokens: 258,
      totalOutputTokens: 0,
      totalTokens: 258,
    },
  };
}

function makeRawDecisionPayload(isHotdogNoul: number) {
  return {
    answers: {
      is_hotdog: {
        type: 'noul',
        noul: isHotdogNoul,
        confidence: Math.max(isHotdogNoul, 1 - isHotdogNoul),
      },
      is_food: {
        type: 'noul',
        noul: 0.99,
        confidence: 0.99,
      },
      subject_category: {
        type: 'choice',
        choice: isHotdogNoul >= 0.5 ? 'hotdog' : 'pizza',
        confidence: 0.96,
        probabilities: {
          hotdog: isHotdogNoul >= 0.5 ? 0.96 : 0.01,
          pizza: isHotdogNoul >= 0.5 ? 0.01 : 0.96,
        },
      },
      hotdog_classic_score: {
        type: 'score',
        score: isHotdogNoul >= 0.5 ? 2.95 : 0.02,
        confidence: 0.94,
        probabilities: {
          '0': isHotdogNoul >= 0.5 ? 0.01 : 0.98,
          '3': isHotdogNoul >= 0.5 ? 0.95 : 0.01,
        },
        legend: {
          '0': 'Not a hot dog.',
          '3': 'Classic American hot dog in a bun.',
        },
      },
    },
    usage: {
      total_input_tokens: 266,
      total_output_tokens: 0,
      total_tokens: 266,
      input_tokens_by_modality: [{ modality: 'image', tokens: 266 }],
    },
  };
}

function makeHistoryItem(id: string, isHotdog: boolean): ScanHistoryItem {
  return {
    id,
    timestamp: Date.now(),
    thumbnailDataUrl: 'data:image/jpeg;base64,dGVzdA==',
    result: makeMockResponse(isHotdog),
  };
}

const SAMPLE_CAPTURED: CapturedImage = {
  base64: 'ZmFrZV9qcGVn',
  mimeType: 'image/jpeg',
  previewDataUrl: 'data:image/jpeg;base64,ZmFrZV9qcGVn',
  thumbnailDataUrl: 'data:image/jpeg;base64,dGh1bWI=',
  width: 640,
  height: 480,
};

describe('demoClassifier', () => {
  it('classifies hotdog, pizza, dachshund, and custom with Decision 2 metadata and 0 output tokens', async () => {
    const hotdog = await classifyDemoImage('hotdog');
    expect(hotdog.isHotdog).toBe(true);
    expect(hotdog.verdict).toBe('hotdog');
    expect(hotdog.isDemo).toBe(true);
    expect(hotdog.model).toBe('gemini-decision-2');
    expect(hotdog.usage.totalOutputTokens).toBe(0);
    expect(hotdog.decisions.isHotdog.probability).toBeGreaterThan(0.95);
    expect(hotdog.decisions.subjectCategory.choice).toBe('hotdog');

    const pizza = await classifyDemoImage('pizza');
    expect(pizza.isHotdog).toBe(false);
    expect(pizza.verdict).toBe('not_hotdog');
    expect(pizza.decisions.isFood.probability).toBeGreaterThan(0.9);
    expect(pizza.decisions.subjectCategory.choice).toBe('pizza');
    expect(pizza.usage.totalOutputTokens).toBe(0);

    const dachshund = await classifyDemoImage('dachshund');
    expect(dachshund.isHotdog).toBe(false);
    expect(dachshund.verdict).toBe('not_hotdog');
    expect(dachshund.decisions.isFood.probability).toBeLessThan(0.1);
    expect(dachshund.decisions.subjectCategory.choice).toBe('pet_dog');

    const customDefault = await classifyDemoImage('custom');
    expect(customDefault.isHotdog).toBe(false);
    expect(customDefault.verdict).toBe('not_hotdog');
    expect(customDefault.isDemo).toBe(true);
  });

  it('dynamically toggles verdict when custom threshold crosses sample probability', async () => {
    const lowThresholdCustom = await classifyDemoImage('custom', 0.1);
    expect(lowThresholdCustom.threshold).toBe(0.1);
    expect(lowThresholdCustom.isHotdog).toBe(true);
    expect(lowThresholdCustom.verdict).toBe('hotdog');

    const highThresholdHotdog = await classifyDemoImage('hotdog', 0.999);
    expect(highThresholdHotdog.threshold).toBe(0.999);
    expect(highThresholdHotdog.isHotdog).toBe(false);
    expect(highThresholdHotdog.verdict).toBe('not_hotdog');
  });
});

describe('api client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fetches health status cleanly', async () => {
    const expected: HealthResponse = {
      ok: true,
      model: 'gemini-decision-2',
      hasServerApiKey: true,
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(expected), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const result = await fetchHealth();
    expect(result).toEqual(expected);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/health',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('sends X-Gemini-Api-Key header when apiKey is non-empty and omits it when blank', async () => {
    const mockRes = makeMockResponse(true);
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify(mockRes), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(mockRes), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    await classifyImage(
      { imageBase64: 'abc', mimeType: 'image/jpeg', resolution: 'medium', threshold: 0.5 },
      '  AIzaTestKey123  ',
    );

    const [, firstInit] = fetchSpy.mock.calls[0];
    const firstHeaders = firstInit?.headers as Record<string, string>;
    expect(firstHeaders['X-Gemini-Api-Key']).toBe('AIzaTestKey123');

    await classifyImage(
      { imageBase64: 'abc', mimeType: 'image/jpeg' },
      '   ',
    );

    const [, secondInit] = fetchSpy.mock.calls[1];
    const secondHeaders = secondInit?.headers as Record<string, string>;
    expect(secondHeaders['X-Gemini-Api-Key']).toBeUndefined();
  });

  it('parses structured ApiErrorPayload into ApiClientError with code and status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            code: 'missing_api_key',
            message: 'No Gemini API key configured.',
          },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expect(
      classifyImage({ imageBase64: 'abc', mimeType: 'image/jpeg' }),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(ApiClientError);
      const apiErr = err as ApiClientError;
      expect(apiErr.code).toBe('missing_api_key');
      expect(apiErr.status).toBe(401);
      expect(apiErr.message).toBe('No Gemini API key configured.');
      return true;
    });
  });

  it('classifyDirectWithGemini throws missing_api_key without calling fetch when apiKey is empty', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await expect(
      classifyDirectWithGemini(
        { imageBase64: 'abc', mimeType: 'image/jpeg' },
        '   ',
      ),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(ApiClientError);
      expect((err as ApiClientError).code).toBe('missing_api_key');
      expect((err as ApiClientError).status).toBe(401);
      return true;
    });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('classifyDirectWithGemini calls Gemini v1beta/decisions directly and parses full Decision 2 response', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(makeRawDecisionPayload(0.997)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const res = await classifyDirectWithGemini(
      {
        imageBase64: 'data:image/jpeg;base64,ZmFrZQ==',
        mimeType: 'image/jpeg',
        resolution: 'high',
        threshold: 0.6,
      },
      '  AIzaDirectKey  ',
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/decisions');
    expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe(
      'AIzaDirectKey',
    );

    const sentBody = JSON.parse(String(init?.body)) as {
      model: string;
      input: Array<{ type: string; data: string; mime_type: string; resolution: string }>;
      questions: Record<string, unknown>;
    };
    expect(sentBody.model).toBe('gemini-decision-2');
    expect(sentBody.input[0]).toEqual({
      type: 'image',
      data: 'ZmFrZQ==',
      mime_type: 'image/jpeg',
      resolution: 'high',
    });
    expect(Object.keys(sentBody.questions)).toEqual([
      'is_hotdog',
      'is_food',
      'subject_category',
      'hotdog_classic_score',
    ]);

    expect(res.isHotdog).toBe(true);
    expect(res.verdict).toBe('hotdog');
    expect(res.model).toBe('gemini-decision-2');
    expect(res.threshold).toBe(0.6);
    expect(res.decisions.isHotdog.probability).toBe(0.997);
    expect(res.usage.totalOutputTokens).toBe(0);
    expect(res.usage.totalInputTokens).toBe(266);
  });

  it('classifyDirectWithGemini maps 403 invalid key and safety block responses', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: 400,
              status: 'INVALID_ARGUMENT',
              message: 'API key not valid. Please pass a valid API key.',
            },
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            prompt_feedback: {
              block_reason: 'image_safety',
              block_reason_message: 'Blocked by image safety policy.',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    await expect(
      classifyDirectWithGemini(
        { imageBase64: 'ZmFrZQ==', mimeType: 'image/jpeg' },
        'bad-key',
      ),
    ).rejects.toMatchObject({
      code: 'invalid_api_key',
    });

    await expect(
      classifyDirectWithGemini(
        { imageBase64: 'ZmFrZQ==', mimeType: 'image/jpeg' },
        'good-key',
      ),
    ).rejects.toMatchObject({
      code: 'safety_blocked',
      message: 'Blocked by image safety policy.',
    });
  });

  it('falls back to direct Gemini Decisions call when /api/classify returns 404', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Not Found', { status: 404 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify(makeRawDecisionPayload(0.004)), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const res = await classifyImage(
      { imageBase64: 'ZmFrZQ==', mimeType: 'image/jpeg' },
      'AIzaFallbackKey',
    );

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/classify');
    expect(fetchSpy.mock.calls[1][0]).toBe(
      'https://generativelanguage.googleapis.com/v1beta/decisions',
    );
    expect(res.isHotdog).toBe(false);
    expect(res.verdict).toBe('not_hotdog');
    expect(res.decisions.isHotdog.probability).toBe(0.004);
  });
});

describe('useHistory', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('persists up to 12 items in sessionStorage, tracks counts, and clears cleanly', () => {
    const { result, unmount } = renderHook(() => useHistory());

    expect(result.current.items).toEqual([]);
    expect(result.current.hotdogCount).toBe(0);
    expect(result.current.notHotdogCount).toBe(0);

    act(() => {
      for (let i = 1; i <= 15; i += 1) {
        result.current.addItem(makeHistoryItem(`scan-${i}`, i % 3 === 0));
      }
    });

    expect(result.current.items).toHaveLength(12);
    // Most recent items kept first: scan-15 down to scan-4
    expect(result.current.items[0].id).toBe('scan-15');
    expect(result.current.items[11].id).toBe('scan-4');

    // Divisible by 3 among 4..15 are 6, 9, 12, 15 -> 4 hotdogs, 8 not-hotdogs
    expect(result.current.hotdogCount).toBe(4);
    expect(result.current.notHotdogCount).toBe(8);

    unmount();

    // Remounting reads persisted history from sessionStorage
    const { result: reloaded } = renderHook(() => useHistory());
    expect(reloaded.current.items).toHaveLength(12);
    expect(reloaded.current.items[0].id).toBe('scan-15');
    expect(reloaded.current.hotdogCount).toBe(4);
    expect(reloaded.current.notHotdogCount).toBe(8);

    act(() => {
      reloaded.current.clearHistory();
    });

    expect(reloaded.current.items).toEqual([]);
    expect(reloaded.current.hotdogCount).toBe(0);
    expect(reloaded.current.notHotdogCount).toBe(0);
  });
});

describe('playVerdictSound', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('safely no-ops when AudioContext is missing or throws', () => {
    const originalAudioContext = (window as unknown as { AudioContext?: unknown }).AudioContext;
    const originalWebkit = (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext;

    try {
      delete (window as unknown as { AudioContext?: unknown }).AudioContext;
      delete (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext;

      expect(() => playVerdictSound(true)).not.toThrow();
      expect(() => playVerdictSound(false)).not.toThrow();

      (window as unknown as { AudioContext?: unknown }).AudioContext = function BrokenAudioContext() {
        throw new Error('AudioContext blocked');
      };

      expect(() => playVerdictSound(true)).not.toThrow();
      expect(() => playVerdictSound(false)).not.toThrow();
    } finally {
      (window as unknown as { AudioContext?: unknown }).AudioContext = originalAudioContext;
      (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext = originalWebkit;
    }
  });
});

describe('imageProcessor & useClassifier integration', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('throws clear error from processVideoFrame when video is not ready', () => {
    const fakeVideo = { readyState: 0, videoWidth: 0, videoHeight: 0 } as HTMLVideoElement;
    expect(() => processVideoFrame(fakeVideo)).toThrow(/not ready/i);
  });

  it('throws clear errors from processImageFile for empty or non-image files', async () => {
    const emptyFile = new File([], 'empty.jpg', { type: 'image/jpeg' });
    await expect(processImageFile(emptyFile)).rejects.toThrow(/empty/i);

    const textFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    await expect(processImageFile(textFile)).rejects.toThrow(/unsupported file type/i);
  });

  it('aborts an in-flight classification when resetToCapture is called', async () => {
    let capturedSignal: AbortSignal | undefined;
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ ok: true, model: 'gemini-decision-2', hasServerApiKey: true }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockImplementationOnce((_input, init) => {
        capturedSignal = init?.signal ?? undefined;
        return new Promise((_resolve, reject) => {
          capturedSignal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      });

    const { result } = renderHook(() => useClassifier());
    await waitFor(() => expect(result.current.healthLoaded).toBe(true));

    let evalPromise: Promise<void> | undefined;
    act(() => {
      evalPromise = result.current.evaluateImage(SAMPLE_CAPTURED);
    });

    expect(result.current.phase).toBe('evaluating');
    expect(capturedSignal?.aborted).toBe(false);

    act(() => {
      result.current.resetToCapture();
    });

    await act(async () => {
      await evalPromise;
    });

    expect(capturedSignal?.aborted).toBe(true);
    expect(result.current.phase).toBe('capture');
    expect(result.current.result).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it('supports missing_api_key -> Try Demo Mode retryLast({ demoMode: true }) recovery', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ ok: true, model: 'gemini-decision-2', hasServerApiKey: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: 'missing_api_key', message: 'Missing Gemini API key.' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const onResult = vi.fn();
    const { result } = renderHook(() => useClassifier(onResult));

    await waitFor(() => {
      expect(result.current.healthLoaded).toBe(true);
    });
    expect(result.current.hasServerApiKey).toBe(false);

    await act(async () => {
      await result.current.evaluateImage(SAMPLE_CAPTURED, 'hotdog');
    });

    expect(result.current.phase).toBe('error');
    expect(result.current.error?.code).toBe('missing_api_key');

    await act(async () => {
      result.current.updateSettings({ demoMode: true });
      await result.current.retryLast({ demoMode: true });
    });

    expect(result.current.phase).toBe('result');
    expect(result.current.result?.isHotdog).toBe(true);
    expect(result.current.result?.isDemo).toBe(true);
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});

describe('useCamera', () => {
  const originalMediaDevices = navigator.mediaDevices;

  afterEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: originalMediaDevices,
    });
    vi.restoreAllMocks();
  });

  it('reports unavailable when mediaDevices is missing and denied on NotAllowedError', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: undefined,
    });

    const { result, unmount } = renderHook(() => useCamera(true));
    await waitFor(() => expect(result.current.status).toBe('unavailable'));
    unmount();

    const notAllowed = new Error('Permission denied');
    notAllowed.name = 'NotAllowedError';
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(notAllowed),
      },
    });

    const { result: deniedHook, unmount: unmountDenied } = renderHook(() => useCamera(true));
    await waitFor(() => expect(deniedHook.current.status).toBe('denied'));
    unmountDenied();
  });

  it('activates camera stream, detects multiple cameras, and stops tracks on disable/unmount', async () => {
    const stopTrack = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: stopTrack }],
    } as unknown as MediaStream;

    const getUserMedia = vi.fn().mockResolvedValue(fakeStream);
    const enumerateDevices = vi.fn().mockResolvedValue([
      { kind: 'videoinput', deviceId: 'back' },
      { kind: 'videoinput', deviceId: 'front' },
    ]);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia, enumerateDevices },
    });

    const { result, rerender, unmount } = renderHook(({ enabled }) => useCamera(enabled), {
      initialProps: { enabled: true },
    });

    await waitFor(() => expect(result.current.status).toBe('active'));
    expect(result.current.hasMultipleCameras).toBe(true);
    expect(getUserMedia).toHaveBeenCalledWith({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });

    rerender({ enabled: false });
    await waitFor(() => expect(result.current.status).toBe('idle'));
    expect(stopTrack).toHaveBeenCalled();

    unmount();
  });
});

