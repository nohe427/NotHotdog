export type MediaResolution = 'low' | 'medium' | 'high' | 'ultra_high';

export type SubjectCategory =
  | 'hotdog'
  | 'pizza'
  | 'burger_or_sandwich'
  | 'other_food'
  | 'pet_dog'
  | 'not_food';

export interface ClassifyRequest {
  imageBase64: string;
  mimeType: string;
  resolution?: MediaResolution;
  threshold?: number;
}

export interface NoulResult {
  probability: number;
  confidence: number;
}

export interface ChoiceResult {
  choice: SubjectCategory | string;
  confidence: number;
  probabilities: Record<string, number>;
}

export interface ScoreResult {
  score: number;
  confidence: number;
  probabilities: Record<string, number>;
  legend: Record<string, string>;
}

export interface DecisionUsage {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  inputTokensByModality?: Array<{ modality: string; tokens: number }>;
}

export interface ClassifyResponse {
  isHotdog: boolean;
  verdict: 'hotdog' | 'not_hotdog';
  threshold: number;
  model: string;
  latencyMs: number;
  isDemo?: boolean;
  decisions: {
    isHotdog: NoulResult;
    isFood: NoulResult;
    subjectCategory: ChoiceResult;
    hotdogClassicScore: ScoreResult;
  };
  usage: DecisionUsage;
}

export interface HealthResponse {
  ok: boolean;
  model: string;
  hasServerApiKey: boolean;
}

export interface ApiErrorPayload {
  error: {
    code:
      | 'missing_api_key'
      | 'invalid_request'
      | 'invalid_api_key'
      | 'safety_blocked'
      | 'rate_limited'
      | 'upstream_error';
    message: string;
  };
}

export interface ScanHistoryItem {
  id: string;
  timestamp: number;
  thumbnailDataUrl: string;
  result: ClassifyResponse;
}

export interface AppSettings {
  apiKey: string;
  resolution: MediaResolution;
  threshold: number;
  soundEnabled: boolean;
  demoMode: boolean;
}
