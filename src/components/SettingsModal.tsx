import { useState } from 'react';
import type { AppSettings, MediaResolution } from '../../shared/types';
import { isStaticMode } from '../services/api';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  hasServerApiKey: boolean;
  healthLoaded: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onClose: () => void;
}

const RESOLUTIONS: Array<{ value: MediaResolution; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

export function SettingsModal({
  open,
  settings,
  hasServerApiKey,
  healthLoaded,
  onUpdateSettings,
  onClose,
}: SettingsModalProps) {
  const [showApiKey, setShowApiKey] = useState(false);

  if (!open) {
    return null;
  }

  const staticMode = isStaticMode();
  const hasPersonalKey = settings.apiKey.trim().length > 0;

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
        id="settings-modal"
        className="bottom-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
      >
        <div className="sheet-handle" aria-hidden="true" />

        <div className="sheet-header">
          <h2 id="settings-modal-title" className="sheet-title">
            Settings
          </h2>
          <button
            id="btn-close-settings"
            type="button"
            className="sheet-close"
            onClick={onClose}
            aria-label="Close settings"
          >
            ✕
          </button>
        </div>

        <div className="sheet-body">
          {healthLoaded && staticMode && (
            <div
              className={`status-banner ${
                hasPersonalKey ? 'status-banner--ok' : 'status-banner--warn'
              }`}
            >
              {hasPersonalKey
                ? "API key saved in this browser. Photos are sent directly to Google's Gemini Decision 2 API."
                : 'Paste a Google AI Studio API key below to classify live photos, or enable Demo Mode.'}
            </div>
          )}

          {healthLoaded && !staticMode && (
            <div
              className={`status-banner ${
                hasServerApiKey ? 'status-banner--ok' : 'status-banner--warn'
              }`}
            >
              {hasServerApiKey
                ? 'Server Gemini API key is configured. Optional personal key below overrides it.'
                : 'No server Gemini API key configured. Enter a key below or enable Demo Mode.'}
            </div>
          )}

          <div className="field-group">
            <label htmlFor="input-api-key" className="field-label">
              Gemini API Key
            </label>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input
                id="input-api-key"
                type={showApiKey ? 'text' : 'password'}
                className="text-input"
                style={{ minWidth: 0, flex: '1 1 auto' }}
                value={settings.apiKey}
                onChange={(e) => onUpdateSettings({ apiKey: e.target.value })}
                placeholder="AIza..."
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                className="secondary-btn"
                style={{ flexShrink: 0 }}
                onClick={() => setShowApiKey((prev) => !prev)}
                aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
              >
                {showApiKey ? 'Hide' : 'Show'}
              </button>
              {hasPersonalKey && (
                <button
                  id="btn-clear-api-key"
                  type="button"
                  className="secondary-btn"
                  style={{ flexShrink: 0 }}
                  onClick={() => onUpdateSettings({ apiKey: '' })}
                  aria-label="Clear saved API key"
                >
                  Clear
                </button>
              )}
            </div>
            <p className="field-hint">
              {staticMode ? (
                <>
                  No API key is shipped with this app. Your key stays only in{' '}
                  <code>localStorage</code> and is sent directly from your browser to{' '}
                  <code>generativelanguage.googleapis.com</code>. Get a free key at{' '}
                </>
              ) : (
                <>
                  Stored locally in your browser and forwarded only via{' '}
                  <code>X-Gemini-Api-Key</code>. Create a key at{' '}
                </>
              )}
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
              >
                aistudio.google.com/apikey
              </a>
              .
            </p>
          </div>

          <div className="field-group">
            <div className="toggle-row">
              <div>
                <span className="field-label">Demo Mode</span>
                <p className="field-hint">
                  Simulate Gemini Decision 2 responses locally without an API call.
                </p>
              </div>
              <button
                id="toggle-demo-mode"
                type="button"
                role="switch"
                aria-checked={settings.demoMode}
                aria-label="Toggle Demo Mode"
                className={`toggle-switch ${
                  settings.demoMode ? 'toggle-switch--on' : ''
                }`}
                onClick={() =>
                  onUpdateSettings({ demoMode: !settings.demoMode })
                }
              />
            </div>
          </div>

          <div className="field-group">
            <span className="field-label">Image Resolution</span>
            <div
              className="segmented-control"
              role="radiogroup"
              aria-label="Image resolution"
            >
              {RESOLUTIONS.map((option) => {
                const active = settings.resolution === option.value;
                return (
                  <button
                    key={option.value}
                    id={`res-btn-${option.value}`}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`segmented-option ${
                      active ? 'segmented-option--active' : ''
                    }`}
                    onClick={() =>
                      onUpdateSettings({ resolution: option.value })
                    }
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
            <p className="field-hint">
              Controls Gemini Decision 2 media token resolution and upload sizing.
            </p>
          </div>

          <div className="field-group">
            <label htmlFor="input-threshold" className="field-label">
              Hotdog Probability Threshold:{' '}
              <strong>{(settings.threshold * 100).toFixed(0)}%</strong>
            </label>
            <input
              id="input-threshold"
              type="range"
              className="range-input"
              min={0.1}
              max={0.9}
              step={0.05}
              value={settings.threshold}
              onChange={(e) =>
                onUpdateSettings({ threshold: Number(e.target.value) })
              }
            />
            <p className="field-hint">
              Minimum calibrated <code>is_hotdog</code> probability required to call a match.
            </p>
          </div>

          <div className="field-group">
            <div className="toggle-row">
              <div>
                <span className="field-label">Sound Effects</span>
                <p className="field-hint">
                  Play synthesized chime or buzzer when a verdict arrives.
                </p>
              </div>
              <button
                id="toggle-sound"
                type="button"
                role="switch"
                aria-checked={settings.soundEnabled}
                aria-label="Toggle sound effects"
                className={`toggle-switch ${
                  settings.soundEnabled ? 'toggle-switch--on' : ''
                }`}
                onClick={() =>
                  onUpdateSettings({ soundEnabled: !settings.soundEnabled })
                }
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
