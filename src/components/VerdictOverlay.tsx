import type { ClassifyResponse } from '../../shared/types';

interface VerdictOverlayProps {
  result: ClassifyResponse;
}

export function VerdictOverlay({ result }: VerdictOverlayProps) {
  const isHotdog = result.isHotdog;

  return (
    <div
      className={`verdict-banner ${
        isHotdog ? 'verdict-banner--hotdog' : 'verdict-banner--not-hotdog'
      }`}
      role="status"
      aria-live="polite"
      data-verdict={result.verdict}
    >
      <span className="verdict-text">
        {isHotdog ? 'Hotdog!' : 'Not hotdog!'}
      </span>
      <span
        className={`verdict-emblem ${
          isHotdog ? 'verdict-emblem--hotdog' : 'verdict-emblem--not-hotdog'
        }`}
        aria-hidden="true"
      >
        {isHotdog ? (
          <svg viewBox="0 0 36 36" width="36" height="36" fill="none">
            <path
              d="M8.5 18.5L15 25L27.5 11.5"
              stroke="#FFFFFF"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <svg viewBox="0 0 36 36" width="36" height="36" fill="none">
            <path
              d="M11 11L25 25M25 11L11 25"
              stroke="#FFFFFF"
              strokeWidth="4.5"
              strokeLinecap="round"
            />
          </svg>
        )}
      </span>
    </div>
  );
}
