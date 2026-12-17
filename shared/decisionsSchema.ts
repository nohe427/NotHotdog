import type { ClassifyResponse } from './types.js';

export const DECISIONS_MODEL = 'gemini-decision-2';
export const GEMINI_DECISIONS_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/decisions';

export const SAFETY_BLOCK_REASONS = new Set([
  'safety',
  'prohibited_content',
  'blocklist',
  'image_safety',
  'content_blocked',
]);

export interface SharedNoulQuestion {
  type: 'noul';
  instructions: string;
  criteria?: {
    true_description?: string;
    false_description?: string;
  };
}

export interface SharedChoiceQuestion {
  type: 'choice';
  instructions: string;
  criteria: Record<string, string>;
}

export interface SharedScoreQuestion {
  type: 'score';
  instructions: string;
  criteria: string[];
}

export type SharedDecisionQuestion =
  | SharedNoulQuestion
  | SharedChoiceQuestion
  | SharedScoreQuestion;

export function buildHotdogQuestions(): {
  is_hotdog: SharedNoulQuestion;
  is_food: SharedNoulQuestion;
  subject_category: SharedChoiceQuestion;
  hotdog_classic_score: SharedScoreQuestion;
} {
  return {
    is_hotdog: {
      type: 'noul',
      instructions:
        'Determine whether the primary subject of this image is an edible hot dog (a frankfurter, wiener, or sausage served in a hot dog bun or plated as a hot dog, plain or with toppings such as mustard, ketchup, relish, onions, or chili). Live pet dogs such as dachshunds, hamburgers, pizzas, and unrelated dishes are NOT hot dogs.',
      criteria: {
        true_description:
          'The main subject is an edible hot dog (sausage or frankfurter in a bun, or a plated hot dog).',
        false_description:
          'The main subject is not a hot dog, including other foods (pizza, burgers, sandwiches), live dogs or pets (including dachshunds), or non-food items.',
      },
    },
    is_food: {
      type: 'noul',
      instructions:
        'Determine whether the primary subject of this image is edible food or drink meant for human consumption.',
      criteria: {
        true_description:
          'The image primarily depicts edible food, snacks, meals, or beverages.',
        false_description:
          'The image primarily depicts non-food subjects such as live animals, people, objects, or scenes.',
      },
    },
    subject_category: {
      type: 'choice',
      instructions:
        'Classify the primary subject of this image into the single most accurate category.',
      criteria: {
        hotdog:
          'An edible frankfurter or sausage served in a hot dog bun or plated as a hot dog.',
        pizza:
          'A slice or whole pizza with crust, sauce, cheese, or toppings.',
        burger_or_sandwich:
          'A hamburger, cheeseburger, sub, panini, or sandwich that is not a hot dog.',
        other_food:
          'Any other edible food, dish, snack, dessert, or beverage.',
        pet_dog:
          'A live dog or puppy (including dachshunds / wiener dogs) or dog figurine.',
        not_food:
          'Any non-food object, person, animal (other than a pet dog), or scenery.',
      },
    },
    hotdog_classic_score: {
      type: 'score',
      instructions:
        'Score how closely the primary subject matches a classic American hot dog using the 4-level ordered rubric (0 to 3).',
      criteria: [
        'Not a hot dog (different food, live pet dog, or non-food object).',
        'Hotdog-adjacent or deconstructed (e.g., bunless frankfurter, sliced sausage, corn dog, or ambiguous sausage roll).',
        'Specialty or heavily topped hot dog (e.g., chili cheese dog, Chicago-style, bacon-wrapped, or gourmet loaded hot dog).',
        'Classic American hot dog in a bun (traditional frankfurter in a soft bun, plain or with classic mustard, ketchup, or relish).',
      ],
    },
  };
}

export function clampProbability(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

export function clampThreshold(value?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0.5;
  }
  return Math.min(0.95, Math.max(0.05, value));
}

export function stripBase64Prefix(raw: string): string {
  const trimmed = raw.trim();
  const match = /^data:([^;]+);base64,(.*)$/s.exec(trimmed);
  if (match) {
    return match[2].replace(/\s+/g, '');
  }
  return trimmed.replace(/\s+/g, '');
}

export type ParseDecisionResult =
  | { ok: true; data: ClassifyResponse }
  | {
      ok: false;
      code: 'safety_blocked' | 'upstream_error';
      status: number;
      message: string;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toNumberMap(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  const result: Record<string, number> = {};
  for (const [key, val] of Object.entries(value)) {
    if (typeof val === 'number' && Number.isFinite(val)) {
      result[key] = val;
    }
  }
  return result;
}

function toStringMap(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(value)) {
    if (typeof val === 'string') {
      result[key] = val;
    }
  }
  return result;
}

export function parseDecisionResponse(
  rawResponse: unknown,
  threshold: number,
  latencyMs: number,
): ParseDecisionResult {
  if (!isRecord(rawResponse)) {
    return {
      ok: false,
      code: 'upstream_error',
      status: 502,
      message: 'Gemini Decision 2 returned an unexpected non-object response.',
    };
  }

  const promptFeedback = isRecord(rawResponse.prompt_feedback)
    ? rawResponse.prompt_feedback
    : undefined;
  const blockReason =
    typeof promptFeedback?.block_reason === 'string'
      ? promptFeedback.block_reason
      : undefined;

  if (blockReason) {
    const normalizedReason = blockReason.toLowerCase();
    if (SAFETY_BLOCK_REASONS.has(normalizedReason) || normalizedReason.length > 0) {
      const blockMessage =
        typeof promptFeedback?.block_reason_message === 'string' &&
        promptFeedback.block_reason_message.trim()
          ? promptFeedback.block_reason_message
          : `Image was blocked by Gemini safety filters (${blockReason}).`;
      return {
        ok: false,
        code: 'safety_blocked',
        status: 400,
        message: blockMessage,
      };
    }
  }

  const answers = isRecord(rawResponse.answers) ? rawResponse.answers : undefined;
  const isHotdogAnswer = isRecord(answers?.is_hotdog)
    ? answers.is_hotdog
    : undefined;
  const isFoodAnswer = isRecord(answers?.is_food) ? answers.is_food : undefined;
  const subjectCategoryAnswer = isRecord(answers?.subject_category)
    ? answers.subject_category
    : undefined;
  const hotdogClassicScoreAnswer = isRecord(answers?.hotdog_classic_score)
    ? answers.hotdog_classic_score
    : undefined;

  if (
    !isHotdogAnswer ||
    isHotdogAnswer.type !== 'noul' ||
    typeof isHotdogAnswer.noul !== 'number' ||
    !isFoodAnswer ||
    isFoodAnswer.type !== 'noul' ||
    typeof isFoodAnswer.noul !== 'number' ||
    !subjectCategoryAnswer ||
    subjectCategoryAnswer.type !== 'choice' ||
    typeof subjectCategoryAnswer.choice !== 'string' ||
    !hotdogClassicScoreAnswer ||
    hotdogClassicScoreAnswer.type !== 'score' ||
    typeof hotdogClassicScoreAnswer.score !== 'number'
  ) {
    return {
      ok: false,
      code: 'upstream_error',
      status: 502,
      message:
        'Gemini Decision 2 returned an incomplete or unexpected answer payload.',
    };
  }

  const hotdogProbability = clampProbability(isHotdogAnswer.noul);
  const foodProbability = clampProbability(isFoodAnswer.noul);
  const effectiveThreshold = clampThreshold(threshold);
  const isHotdog = hotdogProbability >= effectiveThreshold;

  const usageObj = isRecord(rawResponse.usage) ? rawResponse.usage : undefined;
  const totalInputTokens =
    typeof usageObj?.total_input_tokens === 'number'
      ? usageObj.total_input_tokens
      : 0;
  const totalOutputTokens =
    typeof usageObj?.total_output_tokens === 'number'
      ? usageObj.total_output_tokens
      : 0;
  const totalTokens =
    typeof usageObj?.total_tokens === 'number'
      ? usageObj.total_tokens
      : totalInputTokens + totalOutputTokens;

  const rawByModality = Array.isArray(usageObj?.input_tokens_by_modality)
    ? usageObj.input_tokens_by_modality
    : undefined;
  const inputTokensByModality = rawByModality
    ?.filter(
      (item): item is { modality: string; tokens: number } =>
        isRecord(item) &&
        typeof item.modality === 'string' &&
        typeof item.tokens === 'number',
    )
    .map((item) => ({
      modality: item.modality,
      tokens: item.tokens,
    }));

  const isHotdogConfidence =
    typeof isHotdogAnswer.confidence === 'number'
      ? isHotdogAnswer.confidence
      : Math.max(hotdogProbability, 1 - hotdogProbability);
  const isFoodConfidence =
    typeof isFoodAnswer.confidence === 'number'
      ? isFoodAnswer.confidence
      : Math.max(foodProbability, 1 - foodProbability);

  return {
    ok: true,
    data: {
      isHotdog,
      verdict: isHotdog ? 'hotdog' : 'not_hotdog',
      threshold: effectiveThreshold,
      model: DECISIONS_MODEL,
      latencyMs: Math.max(0, latencyMs),
      decisions: {
        isHotdog: {
          probability: hotdogProbability,
          confidence: clampProbability(isHotdogConfidence),
        },
        isFood: {
          probability: foodProbability,
          confidence: clampProbability(isFoodConfidence),
        },
        subjectCategory: {
          choice: subjectCategoryAnswer.choice,
          confidence: clampProbability(
            typeof subjectCategoryAnswer.confidence === 'number'
              ? subjectCategoryAnswer.confidence
              : 0,
          ),
          probabilities: toNumberMap(subjectCategoryAnswer.probabilities),
        },
        hotdogClassicScore: {
          score: hotdogClassicScoreAnswer.score,
          confidence: clampProbability(
            typeof hotdogClassicScoreAnswer.confidence === 'number'
              ? hotdogClassicScoreAnswer.confidence
              : 0,
          ),
          probabilities: toNumberMap(hotdogClassicScoreAnswer.probabilities),
          legend: toStringMap(hotdogClassicScoreAnswer.legend),
        },
      },
      usage: {
        totalInputTokens,
        totalOutputTokens,
        totalTokens,
        ...(inputTokensByModality ? { inputTokensByModality } : {}),
      },
    },
  };
}
