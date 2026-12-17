import type { ScanHistoryItem } from '../../shared/types';

interface HistoryDrawerProps {
  open: boolean;
  items: ScanHistoryItem[];
  hotdogCount: number;
  notHotdogCount: number;
  onSelectItem: (item: ScanHistoryItem) => void;
  onClearHistory: () => void;
  onClose: () => void;
}

function formatTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function HistoryDrawer({
  open,
  items,
  hotdogCount,
  notHotdogCount,
  onSelectItem,
  onClearHistory,
  onClose,
}: HistoryDrawerProps) {
  if (!open) {
    return null;
  }

  return (
    <div
      className="sheet-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        id="history-drawer"
        className="bottom-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="history-drawer-title"
      >
        <div className="sheet-handle" aria-hidden="true" />

        <div className="sheet-header">
          <h2 id="history-drawer-title" className="sheet-title">
            Scan History
          </h2>
          <button
            id="btn-close-history"
            type="button"
            className="sheet-close"
            onClick={onClose}
            aria-label="Close scan history"
          >
            ✕
          </button>
        </div>

        <div className="sheet-body">
          <div className="history-stats">
            <span>
              <strong>{hotdogCount}</strong> Hotdog ·{' '}
              <strong>{notHotdogCount}</strong> Not Hotdog
            </span>
            <button
              id="btn-clear-history"
              type="button"
              className="ghost-btn"
              disabled={items.length === 0}
              onClick={onClearHistory}
            >
              Clear
            </button>
          </div>

          {items.length === 0 ? (
            <div className="empty-state">
              No scans yet. Snap, upload, or pick a sample photo to classify it with Decision 2.
            </div>
          ) : (
            <div className="history-grid">
              {items.map((item) => {
                const isHotdog = item.result.isHotdog;
                const probPct = (
                  item.result.decisions.isHotdog.probability * 100
                ).toFixed(0);
                const timeLabel = formatTime(item.timestamp);

                return (
                  <button
                    key={item.id}
                    type="button"
                    className="history-card"
                    title={
                      timeLabel
                        ? `${isHotdog ? 'Hotdog!' : 'Not hotdog!'} (${probPct}%) at ${timeLabel}`
                        : undefined
                    }
                    onClick={() => {
                      onSelectItem(item);
                      onClose();
                    }}
                  >
                    <img
                      className="history-card-thumb"
                      src={item.thumbnailDataUrl}
                      alt={isHotdog ? 'Hotdog scan' : 'Not hotdog scan'}
                    />
                    <div className="history-card-meta">
                      <span
                        className={`history-badge ${
                          isHotdog
                            ? 'history-badge--hotdog'
                            : 'history-badge--not-hotdog'
                        }`}
                      >
                        {isHotdog ? 'Hotdog!' : 'Not hotdog!'}
                      </span>
                      <span style={{ whiteSpace: 'nowrap' }}>{probPct}%</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
