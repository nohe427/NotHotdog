interface HeaderProps {
  soundEnabled: boolean;
  demoMode: boolean;
  historyCount: number;
  historyOpen: boolean;
  settingsOpen: boolean;
  onToggleSound: () => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
}

export function Header({
  soundEnabled,
  demoMode,
  historyCount,
  historyOpen,
  settingsOpen,
  onToggleSound,
  onOpenHistory,
  onOpenSettings,
}: HeaderProps) {
  return (
    <header className="seefood-header">
      <div className="brand-group">
        <h1 className="brand-title">SeeFood</h1>
        <p className="brand-sub">Not Hotdog · Decision 2</p>
      </div>

      <div className="header-actions">
        {demoMode && (
          <span
            className="demo-pill"
            style={{ alignSelf: 'center' }}
            title="Demo Mode active (simulated Decision 2)"
          >
            DEMO
          </span>
        )}

        <button
          id="btn-toggle-sound"
          type="button"
          className={`icon-btn ${soundEnabled ? 'icon-btn--active' : ''}`}
          onClick={onToggleSound}
          aria-label={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
          aria-pressed={soundEnabled}
          title={soundEnabled ? 'Sound on' : 'Sound off'}
        >
          {soundEnabled ? (
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
              <path
                d="M11 5L6 9H2v6h4l5 4V5z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
              <path
                d="M11 5L6 9H2v6h4l5 4V5z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M23 9l-6 6M17 9l6 6"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </button>

        <button
          id="btn-open-history"
          type="button"
          className={`icon-btn ${historyOpen ? 'icon-btn--active' : ''}`}
          onClick={onOpenHistory}
          aria-label={`Open scan history (${historyCount} ${historyCount === 1 ? 'scan' : 'scans'})`}
          aria-expanded={historyOpen}
          title="Scan history"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
            <path
              d="M3 12a9 9 0 1 0 3-6.7L3 8"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M3 3v5h5M12 7v5l3 2"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {historyCount > 0 && (
            <span className="badge-count">{historyCount > 99 ? '99+' : historyCount}</span>
          )}
        </button>

        <button
          id="btn-open-settings"
          type="button"
          className={`icon-btn ${settingsOpen ? 'icon-btn--active' : ''}`}
          onClick={onOpenSettings}
          aria-label="Open settings"
          aria-expanded={settingsOpen}
          title="Settings"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="2" />
            <path
              d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
    </header>
  );
}
