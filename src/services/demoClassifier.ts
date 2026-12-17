import type { ClassifyResponse } from '../../shared/types';

export type SampleId = 'hotdog' | 'pizza' | 'dachshund' | 'custom';

const SCORE_LEGEND: Record<string, string> = {
  '0': 'Not a hot dog',
  '1': 'Hot dog-adjacent or deconstructed',
  '2': 'Specialty or heavily topped hot dog',
  '3': 'Classic American hot dog in a bun',
};

interface DemoFixture {
  latencyMs: number;
  isHotdogProb: number;
  isHotdogConfidence: number;
  isFoodProb: number;
  isFoodConfidence: number;
  subjectChoice: string;
  subjectConfidence: number;
  subjectProbabilities: Record<string, number>;
  scoreProbabilities: Record<string, number>;
  scoreConfidence: number;
  inputTokens: number;
}

const DEMO_FIXTURES: Record<SampleId, DemoFixture> = {
  hotdog: {
    latencyMs: 164,
    isHotdogProb: 0.994,
    isHotdogConfidence: 0.988,
    isFoodProb: 0.998,
    isFoodConfidence: 0.996,
    subjectChoice: 'hotdog',
    subjectConfidence: 0.991,
    subjectProbabilities: {
      hotdog: 0.991,
      burger_or_sandwich: 0.005,
      other_food: 0.002,
      pizza: 0.001,
      pet_dog: 0.0005,
      not_food: 0.0005,
    },
    scoreProbabilities: {
      '0': 0.003,
      '1': 0.009,
      '2': 0.062,
      '3': 0.926,
    },
    scoreConfidence: 0.912,
    inputTokens: 258,
  },
  pizza: {
    latencyMs: 158,
    isHotdogProb: 0.006,
    isHotdogConfidence: 0.988,
    isFoodProb: 0.996,
    isFoodConfidence: 0.992,
    subjectChoice: 'pizza',
    subjectConfidence: 0.986,
    subjectProbabilities: {
      pizza: 0.986,
      other_food: 0.009,
      burger_or_sandwich: 0.003,
      hotdog: 0.001,
      not_food: 0.0008,
      pet_dog: 0.0002,
    },
    scoreProbabilities: {
      '0': 0.992,
      '1': 0.006,
      '2': 0.001,
      '3': 0.001,
    },
    scoreConfidence: 0.985,
    inputTokens: 258,
  },
  dachshund: {
    latencyMs: 162,
    isHotdogProb: 0.018,
    isHotdogConfidence: 0.964,
    isFoodProb: 0.004,
    isFoodConfidence: 0.992,
    subjectChoice: 'pet_dog',
    subjectConfidence: 0.982,
    subjectProbabilities: {
      pet_dog: 0.982,
      not_food: 0.012,
      hotdog: 0.004,
      other_food: 0.001,
      burger_or_sandwich: 0.0005,
      pizza: 0.0005,
    },
    scoreProbabilities: {
      '0': 0.978,
      '1': 0.015,
      '2': 0.005,
      '3': 0.002,
    },
    scoreConfidence: 0.961,
    inputTokens: 258,
  },
  custom: {
    latencyMs: 160,
    isHotdogProb: 0.18,
    isHotdogConfidence: 0.64,
    isFoodProb: 0.52,
    isFoodConfidence: 0.04,
    subjectChoice: 'other_food',
    subjectConfidence: 0.48,
    subjectProbabilities: {
      other_food: 0.48,
      not_food: 0.34,
      hotdog: 0.12,
      burger_or_sandwich: 0.04,
      pizza: 0.015,
      pet_dog: 0.005,
    },
    scoreProbabilities: {
      '0': 0.82,
      '1': 0.11,
      '2': 0.05,
      '3': 0.02,
    },
    scoreConfidence: 0.68,
    inputTokens: 258,
  },
};

function computeExpectedScore(probabilities: Record<string, number>): number {
  let expected = 0;
  for (const [level, prob] of Object.entries(probabilities)) {
    const numeric = Number(level);
    if (Number.isFinite(numeric)) {
      expected += numeric * prob;
    }
  }
  return Number(expected.toFixed(3));
}

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Demo classification aborted.', 'AbortError'));
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    function onAbort() {
      clearTimeout(timer);
      reject(new DOMException('Demo classification aborted.', 'AbortError'));
    }

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function classifyDemoImage(
  sampleId: SampleId,
  threshold = 0.5,
  signal?: AbortSignal,
): Promise<ClassifyResponse> {
  const fixture = DEMO_FIXTURES[sampleId] ?? DEMO_FIXTURES.custom;
  const effectiveThreshold =
    typeof threshold === 'number' && Number.isFinite(threshold)
      ? Math.min(1, Math.max(0, threshold))
      : 0.5;

  await waitWithAbort(fixture.latencyMs, signal);

  const isHotdog = fixture.isHotdogProb >= effectiveThreshold;

  return {
    isHotdog,
    verdict: isHotdog ? 'hotdog' : 'not_hotdog',
    threshold: effectiveThreshold,
    model: 'gemini-decision-2',
    latencyMs: fixture.latencyMs,
    isDemo: true,
    decisions: {
      isHotdog: {
        probability: fixture.isHotdogProb,
        confidence: fixture.isHotdogConfidence,
      },
      isFood: {
        probability: fixture.isFoodProb,
        confidence: fixture.isFoodConfidence,
      },
      subjectCategory: {
        choice: fixture.subjectChoice,
        confidence: fixture.subjectConfidence,
        probabilities: { ...fixture.subjectProbabilities },
      },
      hotdogClassicScore: {
        score: computeExpectedScore(fixture.scoreProbabilities),
        confidence: fixture.scoreConfidence,
        probabilities: { ...fixture.scoreProbabilities },
        legend: { ...SCORE_LEGEND },
      },
    },
    usage: {
      totalInputTokens: fixture.inputTokens,
      totalOutputTokens: 0,
      totalTokens: fixture.inputTokens,
      inputTokensByModality: [{ modality: 'IMAGE', tokens: fixture.inputTokens }],
    },
  };
}
