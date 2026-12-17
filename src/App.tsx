import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { MediaResolution } from '../shared/types';
import { Header } from './components/Header';
import { HistoryDrawer } from './components/HistoryDrawer';
import { SampleStrip } from './components/SampleStrip';
import { SettingsModal } from './components/SettingsModal';
import { TelemetryDrawer } from './components/TelemetryDrawer';
import { Viewfinder } from './components/Viewfinder';
import { useCamera } from './hooks/useCamera';
import { useClassifier } from './hooks/useClassifier';
import { useHistory } from './hooks/useHistory';
import type { SampleId } from './services/demoClassifier';
import {
  processImageFile,
  processImageUrl,
  processVideoFrame,
} from './services/imageProcessor';

function maxDimensionForResolution(resolution: MediaResolution): number {
  switch (resolution) {
    case 'low':
      return 640;
    case 'high':
      return 1536;
    case 'ultra_high':
      return 2048;
    case 'medium':
    default:
      return 1024;
  }
}

export default function App() {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isPreparingImage, setIsPreparingImage] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const fileUploadRef = useRef<HTMLInputElement>(null);
  const fileCameraRef = useRef<HTMLInputElement>(null);

  const history = useHistory();

  const classifier = useClassifier((item) => {
    history.addItem(item);
  });

  const cameraEnabled =
    classifier.phase === 'capture' && !historyOpen && !settingsOpen;
  const camera = useCamera(cameraEnabled);

  const maxDimension = maxDimensionForResolution(classifier.settings.resolution);

  const handleImageFile = useCallback(
    async (file: File) => {
      setLocalError(null);
      setIsPreparingImage(true);
      try {
        const captured = await processImageFile(file, maxDimension);
        await classifier.evaluateImage(captured, 'custom');
      } catch (err) {
        setLocalError(
          err instanceof Error ? err.message : 'Unable to read image file.'
        );
      } finally {
        setIsPreparingImage(false);
      }
    },
    [classifier, maxDimension]
  );

  const handleFileInputChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (file) {
        void handleImageFile(file);
      }
    },
    [handleImageFile]
  );

  const handleSelectSample = useCallback(
    async (sampleId: Exclude<SampleId, 'custom'>, imageUrl: string) => {
      setLocalError(null);
      setIsPreparingImage(true);
      try {
        const captured = await processImageUrl(imageUrl, maxDimension);
        await classifier.evaluateImage(captured, sampleId);
      } catch (err) {
        setLocalError(
          err instanceof Error ? err.message : 'Unable to load sample photo.'
        );
      } finally {
        setIsPreparingImage(false);
      }
    },
    [classifier, maxDimension]
  );

  const handleShutter = useCallback(() => {
    setLocalError(null);
    if (camera.status === 'active' && camera.videoRef.current) {
      try {
        const captured = processVideoFrame(camera.videoRef.current, maxDimension);
        void classifier.evaluateImage(captured, 'custom');
      } catch (err) {
        setLocalError(
          err instanceof Error ? err.message : 'Unable to capture camera frame.'
        );
      }
    } else {
      fileCameraRef.current?.click();
    }
  }, [camera.status, camera.videoRef, classifier, maxDimension]);

  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const items = e.clipboardData?.items;
      if (!items) return;

      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            setHistoryOpen(false);
            setSettingsOpen(false);
            void handleImageFile(file);
            return;
          }
        }
      }
    }

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleImageFile]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (settingsOpen) setSettingsOpen(false);
        if (historyOpen) setHistoryOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [historyOpen, settingsOpen]);

  const openUploadPicker = () => fileUploadRef.current?.click();
  const openCameraCapture = () => fileCameraRef.current?.click();

  return (
    <div className="app-backdrop">
      <main className="phone-stage">
        <Header
          soundEnabled={classifier.settings.soundEnabled}
          demoMode={classifier.settings.demoMode}
          historyCount={history.items.length}
          historyOpen={historyOpen}
          settingsOpen={settingsOpen}
          onToggleSound={() =>
            classifier.updateSettings({
              soundEnabled: !classifier.settings.soundEnabled,
            })
          }
          onOpenHistory={() => {
            setSettingsOpen(false);
            setHistoryOpen(true);
          }}
          onOpenSettings={() => {
            setHistoryOpen(false);
            setSettingsOpen(true);
          }}
        />

        <Viewfinder
          phase={classifier.phase}
          cameraStatus={camera.status}
          cameraError={camera.errorMessage}
          facingMode={camera.facingMode}
          videoRef={camera.videoRef}
          previewDataUrl={classifier.previewDataUrl}
          result={classifier.result}
          onTakePhoto={openCameraCapture}
          onUploadPhoto={openUploadPicker}
          onRetryCamera={() => void camera.startCamera()}
          onDropFile={(file) => void handleImageFile(file)}
        />

        <div className="bottom-dock">
          {localError && classifier.phase === 'capture' && (
            <div className="error-banner" role="alert">
              <div className="error-banner-title">Image Error</div>
              <div className="error-banner-copy">{localError}</div>
              <div className="error-banner-actions">
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => setLocalError(null)}
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {classifier.phase === 'capture' && (
            <>
              <SampleStrip
                disabled={isPreparingImage}
                onSelectSample={(sampleId, url) =>
                  void handleSelectSample(sampleId, url)
                }
              />

              <div className="shutter-row">
                <button
                  id="btn-upload-photo"
                  type="button"
                  className="dock-btn"
                  disabled={isPreparingImage}
                  onClick={openUploadPicker}
                  aria-label="Upload photo"
                >
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
                    <path
                      d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span className="dock-btn-label">Upload</span>
                </button>

                <button
                  id="btn-shutter"
                  type="button"
                  className="shutter-btn"
                  disabled={isPreparingImage}
                  onClick={handleShutter}
                  aria-label={
                    camera.status === 'active'
                      ? 'Snap photo and classify'
                      : 'Take photo with device camera'
                  }
                >
                  <span className="shutter-btn-inner" />
                </button>

                <button
                  id="btn-flip-camera"
                  type="button"
                  className="dock-btn"
                  disabled={!camera.hasMultipleCameras || camera.status !== 'active'}
                  onClick={camera.flipCamera}
                  aria-label="Flip camera"
                  title={
                    camera.hasMultipleCameras
                      ? 'Switch front or back camera'
                      : 'Only one camera detected'
                  }
                >
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
                    <path
                      d="M20 7h-3l-2-2H9L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M9 13l2-2-2-2M15 13l-2 2 2 2"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span className="dock-btn-label">Flip</span>
                </button>
              </div>
            </>
          )}

          {classifier.phase === 'evaluating' && (
            <div className="result-actions">
              <button
                type="button"
                className="ghost-btn"
                onClick={() => classifier.resetToCapture()}
              >
                Cancel
              </button>
            </div>
          )}

          {classifier.phase === 'result' && classifier.result && (
            <>
              <TelemetryDrawer result={classifier.result} />
              <div className="result-actions">
                <button
                  id="btn-scan-another"
                  type="button"
                  className="primary-btn"
                  onClick={() => {
                    setLocalError(null);
                    classifier.resetToCapture();
                  }}
                >
                  Scan Another
                </button>
                <button
                  id="btn-upload-new"
                  type="button"
                  className="secondary-btn"
                  onClick={openUploadPicker}
                >
                  Upload New
                </button>
              </div>
            </>
          )}

          {classifier.phase === 'error' && classifier.error && (
            <div className="error-banner" role="alert">
              <div className="error-banner-title">
                {classifier.error.code === 'missing_api_key'
                  ? 'API Key Needed'
                  : 'Classification Failed'}
              </div>
              <div className="error-banner-copy">
                {classifier.error.message}
              </div>
              <div className="error-banner-actions">
                {classifier.error.code === 'missing_api_key' ||
                classifier.error.code === 'invalid_api_key' ? (
                  <>
                    <button
                      id="btn-error-add-key"
                      type="button"
                      className="primary-btn"
                      onClick={() => setSettingsOpen(true)}
                    >
                      Add API Key
                    </button>
                    <button
                      id="btn-error-demo"
                      type="button"
                      className="secondary-btn"
                      onClick={() => {
                        classifier.updateSettings({ demoMode: true });
                        void classifier.retryLast({ demoMode: true });
                      }}
                    >
                      Try Demo Mode
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => void classifier.retryLast()}
                  >
                    Retry
                  </button>
                )}
                <button
                  id="btn-error-back"
                  type="button"
                  className="ghost-btn"
                  onClick={() => classifier.resetToCapture()}
                >
                  Back
                </button>
              </div>
            </div>
          )}
        </div>

        <input
          ref={fileUploadRef}
          id="input-file-upload"
          type="file"
          accept="image/*"
          hidden
          onChange={handleFileInputChange}
        />
        <input
          ref={fileCameraRef}
          id="input-file-camera"
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={handleFileInputChange}
        />

        <HistoryDrawer
          open={historyOpen}
          items={history.items}
          hotdogCount={history.hotdogCount}
          notHotdogCount={history.notHotdogCount}
          onSelectItem={(item) => classifier.inspectHistoryItem(item)}
          onClearHistory={history.clearHistory}
          onClose={() => setHistoryOpen(false)}
        />

        <SettingsModal
          open={settingsOpen}
          settings={classifier.settings}
          hasServerApiKey={classifier.hasServerApiKey}
          healthLoaded={classifier.healthLoaded}
          onUpdateSettings={classifier.updateSettings}
          onClose={() => {
            setSettingsOpen(false);
            if (
              classifier.phase === 'error' &&
              (classifier.error?.code === 'missing_api_key' ||
                classifier.error?.code === 'invalid_api_key') &&
              (classifier.settings.apiKey.trim().length > 0 ||
                classifier.settings.demoMode)
            ) {
              void classifier.retryLast();
            }
          }}
        />
      </main>
    </div>
  );
}
