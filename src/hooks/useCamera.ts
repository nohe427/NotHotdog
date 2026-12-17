import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

export type CameraStatus = 'idle' | 'starting' | 'active' | 'denied' | 'unavailable';

export interface UseCameraResult {
  videoRef: RefObject<HTMLVideoElement | null>;
  status: CameraStatus;
  errorMessage: string | null;
  facingMode: 'environment' | 'user';
  hasMultipleCameras: boolean;
  startCamera: () => Promise<void>;
  stopCamera: () => void;
  flipCamera: () => void;
}

function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore track stop errors during teardown.
    }
  }
}

function classifyCameraError(err: unknown): { status: CameraStatus; message: string } {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name: unknown }).name)
      : '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return {
      status: 'denied',
      message: 'Camera permission was denied. Allow camera access or upload a photo instead.',
    };
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return {
      status: 'unavailable',
      message: 'No compatible camera was found on this device. Take or upload a photo instead.',
    };
  }

  return {
    status: 'unavailable',
    message: 'Camera is currently unavailable or in use by another app.',
  };
}

export function useCamera(enabled: boolean): UseCameraResult {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const requestIdRef = useRef(0);
  const mountedRef = useRef(true);

  const [status, setStatus] = useState<CameraStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);

  const stopCamera = useCallback(() => {
    requestIdRef.current += 1;
    stopMediaStream(streamRef.current);
    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    if (mountedRef.current) {
      setStatus('idle');
      setErrorMessage(null);
    }
  }, []);

  const startCamera = useCallback(async () => {
    const requestId = ++requestIdRef.current;

    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      if (mountedRef.current && requestId === requestIdRef.current) {
        setStatus('unavailable');
        setErrorMessage(
          'Live camera is not supported in this browser context. Upload or take a photo instead.',
        );
      }
      return;
    }

    if (mountedRef.current) {
      setStatus('starting');
      setErrorMessage(null);
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
        },
        audio: false,
      });

      if (!mountedRef.current || requestId !== requestIdRef.current) {
        stopMediaStream(stream);
        return;
      }

      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => {});
      }

      setStatus('active');
      setErrorMessage(null);

      if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          if (mountedRef.current && requestId === requestIdRef.current) {
            const videoInputs = devices.filter((device) => device.kind === 'videoinput');
            setHasMultipleCameras(videoInputs.length > 1);
          }
        } catch {
          // Device enumeration is optional; leave hasMultipleCameras unchanged.
        }
      }
    } catch (err) {
      if (!mountedRef.current || requestId !== requestIdRef.current) {
        return;
      }
      const classified = classifyCameraError(err);
      setStatus(classified.status);
      setErrorMessage(classified.message);
    }
  }, [facingMode]);

  const flipCamera = useCallback(() => {
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  }, []);

  // Track mount lifecycle safely across React StrictMode double-invocations.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
      stopMediaStream(streamRef.current);
      streamRef.current = null;
    };
  }, []);

  // Automatically start or stop camera when enabled or facingMode changes.
  useEffect(() => {
    if (enabled) {
      void startCamera();
    } else {
      stopCamera();
    }

    return () => {
      requestIdRef.current += 1;
      stopMediaStream(streamRef.current);
      streamRef.current = null;
    };
  }, [enabled, startCamera, stopCamera]);

  // Attach active MediaStream once <video> mounts into the DOM after status becomes 'active'.
  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (status === 'active' && video && stream && video.srcObject !== stream) {
      video.srcObject = stream;
      void video.play().catch(() => {});
    }
  }, [status, enabled]);

  return {
    videoRef,
    status,
    errorMessage,
    facingMode,
    hasMultipleCameras,
    startCamera,
    stopCamera,
    flipCamera,
  };
}
