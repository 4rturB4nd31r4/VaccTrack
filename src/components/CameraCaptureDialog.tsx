"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  CameraOff,
  Check,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  SwitchCamera,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  MAX_BOOKLET_PAGES,
  activeDeviceIdFromStream,
  canUseNativeCaptureFallback,
  captureVideoFrameToFile,
  classifyCameraError,
  listVideoInputDevices,
  requestCameraStream,
  stopMediaStream,
  type CameraErrorCode,
  type VideoInputDevice,
} from "@/lib/camera";
import { fmt, type Dict } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useSession } from "@/state/useSessionStore";

export interface CameraCaptureDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCapture: (files: File[]) => void;
  onFallbackToFiles?: () => void;
  maxPhotos?: number;
}

interface CapturedShot {
  id: string;
  file: File;
  previewUrl: string;
}

function errorMessageFor(code: CameraErrorCode, t: Dict): string {
  switch (code) {
    case "permission_denied":
      return t.cameraErrPermission;
    case "not_found":
      return t.cameraErrNotFound;
    case "in_use":
      return t.cameraErrInUse;
    case "insecure_context":
      return t.cameraErrInsecure;
    case "unsupported":
      return t.cameraErrUnsupported;
    case "capture_failed":
      return t.cameraErrFailed;
  }
}

interface CameraSessionProps {
  onClose: () => void;
  onCapture: (files: File[]) => void;
  onFallbackToFiles?: () => void;
  limit: number;
}

function CameraSession({ onClose, onCapture, onFallbackToFiles, limit }: CameraSessionProps) {
  const { t } = useSession();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const requestSeqRef = useRef(0);
  const shotSeqRef = useRef(0);
  const previewUrlsRef = useRef<Set<string>>(new Set());

  const [status, setStatus] = useState<"starting" | "live" | "error">("starting");
  const [streamReady, setStreamReady] = useState(false);
  const [errorCode, setErrorCode] = useState<CameraErrorCode | null>(null);
  const [devices, setDevices] = useState<VideoInputDevice[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | undefined>(undefined);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [retryNonce, setRetryNonce] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [captured, setCaptured] = useState<CapturedShot[]>([]);
  const [draft, setDraft] = useState<CapturedShot | null>(null);

  const createPreviewUrl = useCallback((file: File): string => {
    const url = URL.createObjectURL(file);
    previewUrlsRef.current.add(url);
    return url;
  }, []);

  const revokePreviewUrl = useCallback((url: string) => {
    if (previewUrlsRef.current.delete(url)) {
      URL.revokeObjectURL(url);
    }
  }, []);

  const stopActiveStream = useCallback(() => {
    requestSeqRef.current += 1;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    stopMediaStream(streamRef.current);
    streamRef.current = null;
  }, []);

  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const seq = ++requestSeqRef.current;

    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    void (async () => {
      try {
        const stream = await requestCameraStream(
          selectedDeviceId ? { deviceId: selectedDeviceId } : { facingMode },
        );
        if (cancelled || seq !== requestSeqRef.current) {
          stopMediaStream(stream);
          return;
        }
        streamRef.current = stream;
        const primaryTrack = stream.getVideoTracks?.()[0];
        if (primaryTrack && typeof primaryTrack.addEventListener === "function") {
          primaryTrack.addEventListener(
            "ended",
            () => {
              if (cancelled || seq !== requestSeqRef.current) return;
              setStreamReady(false);
              setErrorCode("not_found");
              setStatus("error");
            },
            { once: true },
          );
        }
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          const playPromise = video.play?.();
          if (playPromise && typeof playPromise.catch === "function") {
            void playPromise.catch(() => {});
          }
          if (video.readyState >= 1 && video.videoWidth > 0 && video.videoHeight > 0) {
            setStreamReady(true);
          }
        }
        setActiveDeviceId(activeDeviceIdFromStream(stream));
        setErrorCode(null);
        setStatus("live");

        const found = await listVideoInputDevices();
        if (!cancelled && seq === requestSeqRef.current) {
          setDevices(found);
        }
      } catch (error) {
        if (cancelled || seq !== requestSeqRef.current) return;
        setStreamReady(false);
        setErrorCode(classifyCameraError(error));
        setStatus("error");
      }
    })();

    return () => {
      cancelled = true;
      stopActiveStream();
    };
  }, [facingMode, retryNonce, selectedDeviceId, stopActiveStream]);

  useEffect(() => {
    const mediaDevices = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!mediaDevices || typeof mediaDevices.addEventListener !== "function") return;
    const onDeviceChange = () => {
      void listVideoInputDevices().then((found) => {
        setDevices(found);
        if (found.length > 0 && status === "error" && errorCode === "not_found") {
          setStatus("starting");
          setStreamReady(false);
          setErrorCode(null);
          setRetryNonce((n) => n + 1);
        }
      });
    };
    mediaDevices.addEventListener("devicechange", onDeviceChange);
    return () => mediaDevices.removeEventListener("devicechange", onDeviceChange);
  }, [errorCode, status]);

  const markVideoReady = () => {
    const video = videoRef.current;
    if (video && video.videoWidth > 0 && video.videoHeight > 0) {
      setStreamReady(true);
    }
  };

  const restartStream = () => {
    setStatus("starting");
    setStreamReady(false);
    setErrorCode(null);
    setRetryNonce((n) => n + 1);
  };

  const canSwitchCamera = devices.length > 1 || (status === "live" && canUseNativeCaptureFallback());

  const handleSwitchCamera = () => {
    setStatus("starting");
    setStreamReady(false);
    setErrorCode(null);
    if (devices.length > 1) {
      const currentId = selectedDeviceId ?? activeDeviceId;
      const currentIndex = devices.findIndex((d) => d.deviceId === currentId);
      const next = devices[(currentIndex + 1) % devices.length]!;
      setSelectedDeviceId(next.deviceId);
      return;
    }
    setSelectedDeviceId(undefined);
    setFacingMode((mode) => (mode === "environment" ? "user" : "environment"));
  };

  const handleSelectDevice = (deviceId: string) => {
    if (!deviceId || deviceId === (selectedDeviceId ?? activeDeviceId)) return;
    setStatus("starting");
    setStreamReady(false);
    setErrorCode(null);
    setSelectedDeviceId(deviceId);
  };

  const handleCaptureFrame = async () => {
    const video = videoRef.current;
    if (!video || capturing || captured.length >= limit) return;
    setCapturing(true);
    try {
      const pageNumber = captured.length + 1;
      const file = await captureVideoFrameToFile(video, pageNumber);
      const previewUrl = createPreviewUrl(file);
      const id = `shot_${++shotSeqRef.current}`;
      setDraft({ id, file, previewUrl });
    } catch {
      setErrorCode("capture_failed");
      setStatus("error");
    } finally {
      setCapturing(false);
    }
  };

  const handleRetake = () => {
    if (!draft) return;
    revokePreviewUrl(draft.previewUrl);
    setDraft(null);
  };

  const handleAddAnother = () => {
    if (!draft) return;
    setCaptured((prev) => [...prev, draft]);
    setDraft(null);
  };

  const handleRemoveShot = (id: string) => {
    setCaptured((prev) => {
      const target = prev.find((shot) => shot.id === id);
      if (target) revokePreviewUrl(target.previewUrl);
      return prev.filter((shot) => shot.id !== id);
    });
  };

  const handleConfirm = () => {
    const allShots = draft ? [...captured, draft] : captured;
    if (allShots.length === 0) return;
    const files = allShots.map((shot) => shot.file);
    stopActiveStream();
    onClose();
    onCapture(files);
  };

  const handleFallbackToFiles = () => {
    stopActiveStream();
    onClose();
    onFallbackToFiles?.();
  };

  const totalCount = captured.length + (draft ? 1 : 0);
  const canAddAnother = Boolean(draft) && totalCount < limit;
  const confirmLabel =
    totalCount <= 1 ? t.cameraUsePhoto : fmt(t.cameraUsePhotos, { n: totalCount });
  const canRetry = errorCode !== "insecure_context" && errorCode !== "unsupported";

  return (
    <div className="flex flex-col gap-3">
      <div className="relative flex aspect-[4/3] max-h-[56dvh] w-full items-center justify-center overflow-hidden rounded-lg border bg-ink">
        {status !== "error" && (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            onLoadedMetadata={markVideoReady}
            onCanPlay={markVideoReady}
            className={cn(
              "size-full object-contain",
              (draft || !streamReady) && "hidden",
            )}
          />
        )}

        {draft && (
          <img
            src={draft.previewUrl}
            alt={`${t.page} ${captured.length + 1}`}
            className="size-full object-contain"
          />
        )}

        {!draft && status !== "error" && !streamReady && (
          <div
            role="status"
            className="flex flex-col items-center gap-2 px-4 text-center text-sm text-ink-foreground/85"
          >
            <Loader2 className="size-6 animate-spin" />
            <span>{t.cameraStarting}</span>
          </div>
        )}

        {!draft && status === "live" && streamReady && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-4 rounded-md border border-white/25 sm:inset-6"
          >
            <span className="absolute -left-px -top-px h-5 w-5 rounded-tl-md border-l-2 border-t-2 border-primary" />
            <span className="absolute -right-px -top-px h-5 w-5 rounded-tr-md border-r-2 border-t-2 border-primary" />
            <span className="absolute -bottom-px -left-px h-5 w-5 rounded-bl-md border-b-2 border-l-2 border-primary" />
            <span className="absolute -bottom-px -right-px h-5 w-5 rounded-br-md border-b-2 border-r-2 border-primary" />
          </div>
        )}

        {!draft && status === "live" && canSwitchCamera && (
          <div className="absolute right-2 top-2 flex items-center gap-1.5">
            {devices.length > 2 && (
              <select
                aria-label={t.cameraSelect}
                value={selectedDeviceId ?? activeDeviceId ?? devices[0]?.deviceId ?? ""}
                onChange={(event) => handleSelectDevice(event.target.value)}
                className="h-9 max-w-[180px] truncate rounded-md border border-white/20 bg-ink/85 px-2 text-xs text-ink-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                {devices.map((device, index) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label || `${t.camera} ${index + 1}`}
                  </option>
                ))}
              </select>
            )}
            <Button
              type="button"
              size="icon"
              variant="secondary"
              aria-label={t.cameraSwitch}
              title={t.cameraSwitch}
              onClick={handleSwitchCamera}
            >
              <SwitchCamera className="size-4" />
            </Button>
          </div>
        )}

        {!draft && status === "error" && errorCode && (
          <div className="flex max-w-sm flex-col items-center gap-3 px-5 py-6 text-center text-ink-foreground">
            <div className="grid size-12 place-items-center rounded-full bg-white/10">
              <CameraOff className="size-6" />
            </div>
            <p role="alert" className="text-sm leading-relaxed text-ink-foreground/95">
              {errorMessageFor(errorCode, t)}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {canRetry && (
                <Button type="button" size="sm" variant="secondary" onClick={restartStream}>
                  <RefreshCw className="size-4" /> {t.cameraRetry}
                </Button>
              )}
              {onFallbackToFiles && (
                <Button type="button" size="sm" onClick={handleFallbackToFiles}>
                  <Upload className="size-4" /> {t.cameraUseFiles}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {captured.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{fmt(t.cameraCapturedCount, { n: totalCount, max: limit })}</span>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {captured.map((shot, index) => (
              <div
                key={shot.id}
                className="relative h-14 w-20 shrink-0 overflow-hidden rounded-md border bg-ink"
              >
                <img
                  src={shot.previewUrl}
                  alt={`${t.page} ${index + 1}`}
                  className="size-full object-cover"
                />
                <span className="absolute bottom-0.5 left-1 rounded bg-ink/80 px-1 font-mono text-[10px] text-ink-foreground">
                  {index + 1}
                </span>
                <button
                  type="button"
                  onClick={() => handleRemoveShot(shot.id)}
                  aria-label={fmt(t.cameraRemovePhoto, { n: index + 1 })}
                  className="absolute right-0.5 top-0.5 grid size-5 place-items-center rounded-full bg-ink/80 text-ink-foreground hover:bg-destructive"
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="ghost" onClick={onClose}>
          {t.cancel}
        </Button>

        {draft ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Button type="button" variant="outline" onClick={handleRetake}>
              <RotateCcw className="size-4" /> {t.cameraRetake}
            </Button>
            {canAddAnother && (
              <Button type="button" variant="outline" onClick={handleAddAnother}>
                <Plus className="size-4" /> {t.cameraAddAnother}
              </Button>
            )}
            <Button type="button" onClick={handleConfirm}>
              <Check className="size-4" /> {confirmLabel}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {captured.length > 0 && (
              <Button type="button" variant="outline" onClick={handleConfirm}>
                <Check className="size-4" /> {confirmLabel}
              </Button>
            )}
            {status !== "error" && captured.length < limit && (
              <Button
                type="button"
                disabled={!streamReady || capturing}
                onClick={() => void handleCaptureFrame()}
              >
                {capturing ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Camera className="size-4" />
                )}
                {t.cameraCapture}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function CameraCaptureDialog({
  open,
  onOpenChange,
  onCapture,
  onFallbackToFiles,
  maxPhotos = MAX_BOOKLET_PAGES,
}: CameraCaptureDialogProps) {
  const { t } = useSession();
  const limit = Math.max(1, Math.min(MAX_BOOKLET_PAGES, maxPhotos));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-1.5rem)] max-w-2xl overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>{t.cameraTitle}</DialogTitle>
          <DialogDescription>{t.cameraHint}</DialogDescription>
        </DialogHeader>
        {open ? (
          <CameraSession
            onClose={() => onOpenChange(false)}
            onCapture={onCapture}
            onFallbackToFiles={onFallbackToFiles}
            limit={limit}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
