export const MAX_BOOKLET_PAGES = 6;

const MAX_CAPTURE_DIMENSION = 4096;
const MAX_UPLOAD_JPEG_BYTES = 7.5 * 1024 * 1024;
const PRIMARY_JPEG_QUALITY = 0.92;
const FALLBACK_JPEG_QUALITY = 0.82;

export type CameraErrorCode =
  | "permission_denied"
  | "not_found"
  | "in_use"
  | "insecure_context"
  | "unsupported"
  | "capture_failed";

export interface VideoInputDevice {
  deviceId: string;
  label: string;
}

export interface CameraStreamOptions {
  deviceId?: string;
  facingMode?: "environment" | "user";
}

export function isSecureCameraContext(): boolean {
  if (typeof window === "undefined") return false;
  return window.isSecureContext !== false;
}

export function supportsLiveCamera(): boolean {
  if (typeof navigator === "undefined") return false;
  return isSecureCameraContext() && typeof navigator.mediaDevices?.getUserMedia === "function";
}

/**
 * Coarse-pointer touch devices (phones/tablets) can fall back to the OS native
 * `<input type="file" capture="environment">` picker when `getUserMedia` is unavailable
 * (for example, over plain HTTP on a local network).
 */
export function canUseNativeCaptureFallback(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(pointer: coarse)").matches;
}

export function stopMediaStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore already-ended tracks.
    }
  }
}

export function classifyCameraError(error: unknown): CameraErrorCode {
  if (!isSecureCameraContext()) return "insecure_context";
  if (typeof navigator === "undefined" || typeof navigator.mediaDevices?.getUserMedia !== "function") {
    return "unsupported";
  }
  const name =
    typeof error === "object" && error !== null && "name" in error
      ? String((error as { name?: unknown }).name)
      : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return "permission_denied";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "not_found";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "in_use";
    default:
      return "capture_failed";
  }
}

function buildConstraintAttempts(options: CameraStreamOptions): MediaStreamConstraints[] {
  const highRes = { width: { ideal: 1920 }, height: { ideal: 1080 } };

  if (options.deviceId) {
    return [
      { video: { deviceId: { exact: options.deviceId }, ...highRes }, audio: false },
      { video: { deviceId: { exact: options.deviceId } }, audio: false },
      { video: true, audio: false },
    ];
  }

  const facing = options.facingMode ?? "environment";
  return [
    { video: { facingMode: { ideal: facing }, ...highRes }, audio: false },
    { video: { facingMode: { ideal: facing } }, audio: false },
    { video: true, audio: false },
  ];
}

function shouldRetryWithFallback(error: unknown): boolean {
  const name =
    typeof error === "object" && error !== null && "name" in error
      ? String((error as { name?: unknown }).name)
      : "";
  return (
    name === "OverconstrainedError" ||
    name === "ConstraintNotSatisfiedError" ||
    name === "NotFoundError" ||
    name === "TypeError"
  );
}

/**
 * Opens a video-only MediaStream from the best matching functional camera,
 * stepping down gracefully from high-resolution rear/selected camera to any available camera.
 */
export async function requestCameraStream(options: CameraStreamOptions = {}): Promise<MediaStream> {
  if (!isSecureCameraContext()) {
    throw Object.assign(new Error("Camera requires HTTPS or localhost"), { name: "SecurityError" });
  }
  const mediaDevices = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
  if (!mediaDevices || typeof mediaDevices.getUserMedia !== "function") {
    throw Object.assign(new Error("Camera API unavailable"), { name: "NotSupportedError" });
  }

  const attempts = buildConstraintAttempts(options);
  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    try {
      return await mediaDevices.getUserMedia(attempts[i]!);
    } catch (error) {
      lastError = error;
      if (i === attempts.length - 1 || !shouldRetryWithFallback(error)) {
        throw error;
      }
    }
  }
  throw lastError;
}

export async function listVideoInputDevices(): Promise<VideoInputDevice[]> {
  const mediaDevices = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
  if (!mediaDevices || typeof mediaDevices.enumerateDevices !== "function") return [];
  try {
    const devices = await mediaDevices.enumerateDevices();
    const seen = new Set<string>();
    const out: VideoInputDevice[] = [];
    for (const device of devices) {
      if (device.kind !== "videoinput" || !device.deviceId || seen.has(device.deviceId)) continue;
      seen.add(device.deviceId);
      out.push({
        deviceId: device.deviceId,
        label: device.label.trim(),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function activeDeviceIdFromStream(stream: MediaStream | null | undefined): string | null {
  const track = stream?.getVideoTracks?.()[0];
  const deviceId = track?.getSettings?.().deviceId;
  return typeof deviceId === "string" && deviceId.length > 0 ? deviceId : null;
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
  });
}

/**
 * Captures the current live video frame into an in-memory JPEG File sized cleanly
 * for `/api/v1/extract` (max 8 MB, max 35 MP, true JPEG bytes).
 */
export async function captureVideoFrameToFile(
  video: HTMLVideoElement,
  pageNumber: number,
): Promise<File> {
  const sourceWidth = video.videoWidth;
  const sourceHeight = video.videoHeight;
  if (!sourceWidth || !sourceHeight) {
    throw new Error("Video stream is not ready");
  }

  const scale = Math.min(1, MAX_CAPTURE_DIMENSION / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable");
  }
  ctx.drawImage(video, 0, 0, width, height);

  let blob = await canvasToJpegBlob(canvas, PRIMARY_JPEG_QUALITY);
  if (blob && blob.size > MAX_UPLOAD_JPEG_BYTES) {
    blob = await canvasToJpegBlob(canvas, FALLBACK_JPEG_QUALITY);
  }
  if (!blob || blob.size === 0) {
    throw new Error("Failed to encode JPEG image");
  }

  return new File([blob], `booklet-photo-${pageNumber}.jpg`, {
    type: "image/jpeg",
    lastModified: Date.now(),
  });
}
