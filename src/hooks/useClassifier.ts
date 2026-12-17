import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AppSettings,
  ClassifyResponse,
  MediaResolution,
  ScanHistoryItem,
} from '../../shared/types';
import { ApiClientError, classifyImage, fetchHealth } from '../services/api';
import { classifyDemoImage, type SampleId } from '../services/demoClassifier';
import type { CapturedImage } from '../services/imageProcessor';
import { playVerdictSound } from '../services/sound';

export type ClassifierPhase = 'capture' | 'evaluating' | 'result' | 'error';

const SETTINGS_STORAGE_KEY = 'seefood_settings_v1';

const DEFAULT_SETTINGS: AppSettings = {
  apiKey: '',
  resolution: 'medium',
  threshold: 0.5,
  soundEnabled: true,
  demoMode: false,
};

const VALID_RESOLUTIONS = new Set<MediaResolution>(['low', 'medium', 'high', 'ultra_high']);

function loadSettingsFromStorage(): AppSettings {
  try {
    if (typeof localStorage === 'undefined') {
      return { ...DEFAULT_SETTINGS };
    }
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_SETTINGS };
    }
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_SETTINGS };
    }

    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : DEFAULT_SETTINGS.apiKey,
      resolution:
        typeof parsed.resolution === 'string' &&
        VALID_RESOLUTIONS.has(parsed.resolution as MediaResolution)
          ? (parsed.resolution as MediaResolution)
          : DEFAULT_SETTINGS.resolution,
      threshold:
        typeof parsed.threshold === 'number' && Number.isFinite(parsed.threshold)
          ? Math.min(0.95, Math.max(0.05, parsed.threshold))
          : DEFAULT_SETTINGS.threshold,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_SETTINGS.soundEnabled,
      demoMode:
        typeof parsed.demoMode === 'boolean' ? parsed.demoMode : DEFAULT_SETTINGS.demoMode,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function persistSettingsToStorage(settings: AppSettings): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    }
  } catch {
    // Ignore storage errors (e.g. quota or disabled localStorage).
  }
}

function generateHistoryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface UseClassifierResult {
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => void;
  hasServerApiKey: boolean;
  healthLoaded: boolean;
  phase: ClassifierPhase;
  previewDataUrl: string | null;
  result: ClassifyResponse | null;
  error: { code?: string; message: string } | null;
  evaluateImage: (captured: CapturedImage, sampleHint?: SampleId) => Promise<void>;
  retryLast: (overrideSettings?: Partial<AppSettings>) => Promise<void>;
  resetToCapture: () => void;
  inspectHistoryItem: (item: ScanHistoryItem) => void;
}

export function useClassifier(onResult?: (item: ScanHistoryItem) => void): UseClassifierResult {
  const [settings, setSettings] = useState<AppSettings>(loadSettingsFromStorage);
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;

  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  const [hasServerApiKey, setHasServerApiKey] = useState(false);
  const [healthLoaded, setHealthLoaded] = useState(false);

  const [phase, setPhase] = useState<ClassifierPhase>('capture');
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [result, setResult] = useState<ClassifyResponse | null>(null);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const evalIdRef = useRef(0);
  const lastAttemptRef = useRef<{ captured: CapturedImage; sampleHint?: SampleId } | null>(null);

  useEffect(() => {
    let active = true;

    fetchHealth()
      .then((health) => {
        if (!active) return;
        setHasServerApiKey(Boolean(health.hasServerApiKey));
        setHealthLoaded(true);
      })
      .catch(() => {
        if (!active) return;
        setHasServerApiKey(false);
        setHealthLoaded(true);
      });

    return () => {
      active = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    const next: AppSettings = {
      ...settingsRef.current,
      ...patch,
    };
    settingsRef.current = next;
    persistSettingsToStorage(next);
    setSettings(next);
  }, []);

  const runEvaluation = useCallback(
    async (
      captured: CapturedImage,
      sampleHint: SampleId | undefined,
      activeSettings: AppSettings,
    ) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const evalId = ++evalIdRef.current;
      lastAttemptRef.current = { captured, sampleHint };

      setPhase('evaluating');
      setPreviewDataUrl(captured.previewDataUrl);
      setResult(null);
      setError(null);

      try {
        const response = activeSettings.demoMode
          ? await classifyDemoImage(
              sampleHint ?? 'custom',
              activeSettings.threshold,
              controller.signal,
            )
          : await classifyImage(
              {
                imageBase64: captured.base64,
                mimeType: captured.mimeType,
                resolution: activeSettings.resolution,
                threshold: activeSettings.threshold,
              },
              activeSettings.apiKey,
              controller.signal,
            );

        if (controller.signal.aborted || evalId !== evalIdRef.current) {
          return;
        }

        setResult(response);
        setError(null);
        setPhase('result');

        if (settingsRef.current.soundEnabled) {
          playVerdictSound(response.isHotdog);
        }

        onResultRef.current?.({
          id: generateHistoryId(),
          timestamp: Date.now(),
          thumbnailDataUrl: captured.thumbnailDataUrl,
          result: response,
        });
      } catch (err) {
        if (
          controller.signal.aborted ||
          evalId !== evalIdRef.current ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          return;
        }

        if (err instanceof ApiClientError) {
          setError({ code: err.code, message: err.message });
        } else if (err instanceof Error) {
          setError({ message: err.message });
        } else {
          setError({ message: 'Classification failed due to an unexpected error.' });
        }
        setPhase('error');
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    },
    [],
  );

  const evaluateImage = useCallback(
    async (captured: CapturedImage, sampleHint?: SampleId) => {
      await runEvaluation(captured, sampleHint, settingsRef.current);
    },
    [runEvaluation],
  );

  const retryLast = useCallback(
    async (overrideSettings?: Partial<AppSettings>) => {
      const last = lastAttemptRef.current;
      if (!last) {
        return;
      }
      const effectiveSettings = overrideSettings
        ? { ...settingsRef.current, ...overrideSettings }
        : settingsRef.current;
      await runEvaluation(last.captured, last.sampleHint, effectiveSettings);
    },
    [runEvaluation],
  );

  const resetToCapture = useCallback(() => {
    evalIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    lastAttemptRef.current = null;

    setPhase('capture');
    setPreviewDataUrl(null);
    setResult(null);
    setError(null);
  }, []);

  const inspectHistoryItem = useCallback((item: ScanHistoryItem) => {
    evalIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;

    setPreviewDataUrl(item.thumbnailDataUrl);
    setResult(item.result);
    setError(null);
    setPhase('result');
  }, []);

  return {
    settings,
    updateSettings,
    hasServerApiKey,
    healthLoaded,
    phase,
    previewDataUrl,
    result,
    error,
    evaluateImage,
    retryLast,
    resetToCapture,
    inspectHistoryItem,
  };
}
