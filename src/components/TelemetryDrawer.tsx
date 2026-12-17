import { useState } from 'react';
import type { ClassifyResponse } from '../../shared/types';

interface TelemetryDrawerProps {
  result: ClassifyResponse;
}

const CATEGORY_LABELS: Record<string, string> = {
  hotdog: 'Hotdog',
  pizza: 'Pizza',
  burger_or_sandwich: 'Burger / Sandwich',
  other_food: 'Other Food',
  pet_dog: 'Pet Dog',
  not_food: 'Not Food',
};

function formatCategoryLabel(key: string): string {
  if (CATEGORY_LABELS[key]) {
    return CATEGORY_LABELS[key];
  }
  return key
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function clampPercent(value: number): number {
  const pct = value * 100;
  return Math.max(0, Math.min(100, pct));
}

export function TelemetryDrawer({ result }: TelemetryDrawerProps) {
  const [expanded, setExpanded] = useState(false);

  const { isHotdog, isFood, subjectCategory, hotdogClassicScore } = result.decisions;

  const sortedCategories = Object.entries(subjectCategory.probabilities).sort(
    ([, a], [, b]) => b - a
  );

  const sortedScoreLevels = Object.entries(hotdogClassicScore.probabilities).sort(
    ([a], [b]) => Number(a) - Number(b)
  );

  return (
    <div className="telemetry-wrap">
      <button
        id="btn-telemetry-toggle"
        type="button"
        className="telemetry-pill"
        aria-expanded={expanded}
        aria-controls="telemetry-sheet-panel"
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span>
          {(isHotdog.probability * 100).toFixed(1)}% Hotdog
        </span>
        <span>{Math.round(result.latencyMs)}ms</span>
        <span>{result.usage.totalOutputTokens} out tokens</span>
        {result.isDemo && (
          <span className="demo-pill" style={{ alignSelf: 'center' }}>
            DEMO
          </span>
        )}
        <span aria-hidden="true">{expanded ? '▾' : '▴'}</span>
      </button>

      {expanded && (
        <div
          id="telemetry-sheet-panel"
          className="telemetry-sheet"
          role="region"
          aria-label="Gemini Decision 2 telemetry"
        >
          <div className="telemetry-section">
            <div className="telemetry-section-title">
              Binary Decisions (noul)
            </div>

            <div className="metric-row">
              <span className="metric-label">is_hotdog</span>
              <span className="metric-value">
                {(isHotdog.probability * 100).toFixed(1)}% · conf{' '}
                {(isHotdog.confidence * 100).toFixed(0)}% (thresh{' '}
                {(result.threshold * 100).toFixed(0)}%)
              </span>
            </div>
            <div className="prob-bar-track">
              <div
                className={`prob-bar-fill ${
                  isHotdog.probability >= result.threshold
                    ? 'prob-bar-fill--hotdog'
                    : 'prob-bar-fill--not-hotdog'
                }`}
                style={{ width: `${clampPercent(isHotdog.probability)}%` }}
              />
              <div
                className="threshold-marker"
                style={{ left: `${clampPercent(result.threshold)}%` }}
                title={`Decision threshold ${(result.threshold * 100).toFixed(0)}%`}
              />
            </div>

            <div className="metric-row">
              <span className="metric-label">is_food</span>
              <span className="metric-value">
                {(isFood.probability * 100).toFixed(1)}% · conf{' '}
                {(isFood.confidence * 100).toFixed(0)}%
              </span>
            </div>
            <div className="prob-bar-track">
              <div
                className="prob-bar-fill prob-bar-fill--neutral"
                style={{ width: `${clampPercent(isFood.probability)}%` }}
              />
            </div>
          </div>

          <div className="telemetry-section">
            <div className="telemetry-section-title">
              subject_category (choice) · conf{' '}
              {(subjectCategory.confidence * 100).toFixed(0)}%
            </div>
            {sortedCategories.map(([category, prob]) => {
              const isSelected = subjectCategory.choice === category;
              const fillClass =
                category === 'hotdog'
                  ? 'prob-bar-fill--hotdog'
                  : isSelected
                    ? 'prob-bar-fill--not-hotdog'
                    : 'prob-bar-fill--neutral';

              return (
                <div key={category}>
                  <div className="metric-row">
                    <span className="metric-label">
                      {formatCategoryLabel(category)}
                      {isSelected ? ' ★' : ''}
                    </span>
                    <span className="metric-value">
                      {(prob * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="prob-bar-track">
                    <div
                      className={`prob-bar-fill ${fillClass}`}
                      style={{ width: `${clampPercent(prob)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="telemetry-section">
            <div className="telemetry-section-title">
              hotdog_classic_score (score) ·{' '}
              {hotdogClassicScore.score.toFixed(2)} / 3.00 · conf{' '}
              {(hotdogClassicScore.confidence * 100).toFixed(0)}%
            </div>
            {sortedScoreLevels.map(([level, prob]) => {
              const rubricLabel =
                hotdogClassicScore.legend[level] ?? `Level ${level}`;
              return (
                <div key={level}>
                  <div className="metric-row">
                    <span className="metric-label">
                      {level}: {rubricLabel}
                    </span>
                    <span className="metric-value">
                      {(prob * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="prob-bar-track">
                    <div
                      className={`prob-bar-fill ${
                        Number(level) >= 2
                          ? 'prob-bar-fill--hotdog'
                          : 'prob-bar-fill--neutral'
                      }`}
                      style={{ width: `${clampPercent(prob)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="usage-strip">
            <span className="usage-chip">model: {result.model}</span>
            <span className="usage-chip">
              in: {result.usage.totalInputTokens} tok
            </span>
            <span className="usage-chip">
              out: {result.usage.totalOutputTokens} tok
            </span>
            <span className="usage-chip">
              {Math.round(result.latencyMs)}ms
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
