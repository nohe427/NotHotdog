import { useRef, useState, type DragEvent, type RefObject } from 'react';
import type { ClassifyResponse } from '../../shared/types';
import type { CameraStatus } from '../hooks/useCamera';
import type { ClassifierPhase } from '../hooks/useClassifier';
import { VerdictOverlay } from './VerdictOverlay';

interface ViewfinderProps {
  phase: ClassifierPhase;
  cameraStatus: CameraStatus;
  cameraError: string | null;
  facingMode: 'environment' | 'user';
  videoRef: RefObject<HTMLVideoElement | null>;
  previewDataUrl: string | null;
  result: ClassifyResponse | null;
  onTakePhoto: () => void;
  onUploadPhoto: () => void;
  onRetryCamera: () => void;
  onDropFile: (file: File) => void;
}

export function Viewfinder({
  phase,
  cameraStatus,
  cameraError,
  facingMode,
  videoRef,
  previewDataUrl,
  result,
  onTakePhoto,
  onUploadPhoto,
  onRetryCamera,
  onDropFile,
}: ViewfinderProps) {
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);

  const canAcceptDrop = phase !== 'evaluating';

  function handleDragEnter(e: DragEvent<HTMLElement>) {
    if (!canAcceptDrop) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  }

  function handleDragOver(e: DragEvent<HTMLElement>) {
    if (!canAcceptDrop) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }

  function handleDragLeave(e: DragEvent<HTMLElement>) {
    if (!canAcceptDrop) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  }

  function handleDrop(e: DragEvent<HTMLElement>) {
    if (!canAcceptDrop) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    const file = Array.from(e.dataTransfer.files).find((item) =>
      item.type.startsWith('image/')
    ) ?? e.dataTransfer.files[0];
    if (file) {
      onDropFile(file);
    }
  }

  const fallbackTitle =
    cameraStatus === 'starting'
      ? 'Starting camera…'
      : cameraStatus === 'denied'
        ? 'Camera access blocked'
        : 'Camera unavailable';

  const fallbackCopy =
    cameraError ??
    (cameraStatus === 'starting'
      ? 'Waiting for live camera permission, or pick a photo below.'
      : 'Take a photo, upload an image, drag & drop, paste with Ctrl/Cmd+V, or try a sample below.');

  return (
    <section
      className="stage-viewport"
      aria-label="Camera viewfinder and classification stage"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {phase === 'capture' &&
        (cameraStatus === 'active' ? (
          <>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`camera-video ${
                facingMode === 'user' ? 'camera-video--mirrored' : ''
              }`}
            />
            <div className="viewfinder-reticle" aria-hidden="true" />
          </>
        ) : (
          <div className="camera-fallback">
            <div className="fallback-card">
              <h2 className="fallback-title">{fallbackTitle}</h2>
              <p className="fallback-copy">{fallbackCopy}</p>
              <div className="fallback-actions">
                <button
                  type="button"
                  className="primary-btn"
                  onClick={onTakePhoto}
                >
                  Take Photo
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={onUploadPhoto}
                >
                  Upload Photo
                </button>
                {cameraStatus !== 'starting' && (
                  <button
                    type="button"
                    className="ghost-btn"
                    onClick={onRetryCamera}
                  >
                    Retry Camera
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}

      {phase !== 'capture' && previewDataUrl && (
        <img
          className="captured-photo"
          src={previewDataUrl}
          alt="Captured photo under evaluation"
        />
      )}

      {phase === 'evaluating' && (
        <div className="scan-overlay" role="status" aria-live="polite">
          <div className="scan-beam" aria-hidden="true" />
          <div className="scan-status-pill">Evaluating with Decision 2…</div>
        </div>
      )}

      {phase === 'result' && result && <VerdictOverlay result={result} />}

      {isDragging && (
        <div className="drop-overlay" aria-hidden="true">
          <span>Drop image to classify</span>
        </div>
      )}
    </section>
  );
}
