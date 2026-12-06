import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VaccTrackerApp } from "@/components/VaccTrackerApp";
import { CameraCaptureDialog } from "@/components/CameraCaptureDialog";
import {
  captureVideoFrameToFile,
  classifyCameraError,
  requestCameraStream,
  stopMediaStream,
} from "@/lib/camera";
import { DICTS, fmt } from "@/lib/i18n";
import { demoSession } from "@/mocks/sampleResponses";
import { SessionProvider } from "@/state/useSessionStore";

interface MockTrack {
  stop: ReturnType<typeof vi.fn>;
  getSettings: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
  triggerEnded: () => void;
}

function createMockStream(deviceId = "cam-1"): { stream: MediaStream; track: MockTrack } {
  const endedListeners: Array<() => void> = [];
  const track: MockTrack = {
    stop: vi.fn(),
    getSettings: vi.fn(() => ({ deviceId })),
    addEventListener: vi.fn((event: string, listener: () => void) => {
      if (event === "ended") endedListeners.push(listener);
    }),
    triggerEnded() {
      for (const fn of endedListeners.splice(0)) fn();
    },
  };
  const stream = {
    getTracks: () => [track],
    getVideoTracks: () => [track],
  } as unknown as MediaStream;
  return { stream, track };
}

function setSecureContext(value: boolean) {
  Object.defineProperty(window, "isSecureContext", {
    configurable: true,
    value,
  });
}

function mockMediaDevices(overrides?: {
  getUserMedia?: ReturnType<typeof vi.fn>;
  enumerateDevices?: ReturnType<typeof vi.fn>;
}) {
  const listeners = new Map<string, Set<() => void>>();
  const mediaDevices = {
    getUserMedia: overrides?.getUserMedia ?? vi.fn(),
    enumerateDevices: overrides?.enumerateDevices ?? vi.fn().mockResolvedValue([]),
    addEventListener: vi.fn((event: string, fn: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    }),
    removeEventListener: vi.fn((event: string, fn: () => void) => {
      listeners.get(event)?.delete(fn);
    }),
    dispatchDeviceChange() {
      for (const fn of listeners.get("devicechange") ?? []) fn();
    },
  };
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: mediaDevices,
  });
  return mediaDevices;
}

function mockCanvasAndVideo(width = 1600, height = 1200) {
  const drawImage = vi.fn();
  const toBlob = vi.fn((cb: BlobCallback, type?: string) => {
    cb(new Blob(["\xff\xd8\xff\xe0mock-jpeg"], { type: type ?? "image/jpeg" }));
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage,
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(toBlob);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);

  Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", {
    configurable: true,
    get: () => width,
  });
  Object.defineProperty(HTMLVideoElement.prototype, "videoHeight", {
    configurable: true,
    get: () => height,
  });
  Object.defineProperty(HTMLMediaElement.prototype, "readyState", {
    configurable: true,
    get: () => 2,
  });

  return { drawImage, toBlob };
}

let blobSeq = 0;
let createObjectURLSpy: ReturnType<typeof vi.fn>;
let revokeObjectURLSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  blobSeq = 0;
  setSecureContext(true);
  createObjectURLSpy = vi.fn(() => `blob:camera-${++blobSeq}`);
  revokeObjectURLSpy = vi.fn();
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    writable: true,
    value: createObjectURLSpy,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    writable: true,
    value: revokeObjectURLSpy,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: undefined,
  });
});

describe("camera utility helpers", () => {
  it("falls back to simpler video constraints when high-resolution facingMode is overconstrained", async () => {
    const { stream } = createMockStream();
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("Overconstrained"), { name: "OverconstrainedError" }))
      .mockRejectedValueOnce(Object.assign(new Error("Overconstrained"), { name: "OverconstrainedError" }))
      .mockResolvedValueOnce(stream);
    mockMediaDevices({ getUserMedia });

    const result = await requestCameraStream({ facingMode: "environment" });
    expect(result).toBe(stream);
    expect(getUserMedia).toHaveBeenCalledTimes(3);
    expect(getUserMedia.mock.calls[0]?.[0]).toEqual({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
    expect(getUserMedia.mock.calls[2]?.[0]).toEqual({ video: true, audio: false });
  });

  it("does not retry when camera permission is denied", async () => {
    const denied = Object.assign(new Error("Denied"), { name: "NotAllowedError" });
    const getUserMedia = vi.fn().mockRejectedValue(denied);
    mockMediaDevices({ getUserMedia });

    await expect(requestCameraStream()).rejects.toBe(denied);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(classifyCameraError(denied)).toBe("permission_denied");
  });

  it("classifies hardware, busy, insecure context, and unsupported errors", () => {
    mockMediaDevices();
    expect(classifyCameraError({ name: "NotFoundError" })).toBe("not_found");
    expect(classifyCameraError({ name: "NotReadableError" })).toBe("in_use");
    expect(classifyCameraError(new Error("boom"))).toBe("capture_failed");

    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
    expect(classifyCameraError(new Error("missing"))).toBe("unsupported");

    setSecureContext(false);
    expect(classifyCameraError({ name: "SecurityError" })).toBe("insecure_context");
  });

  it("scales oversized frames to 4096px max and retries JPEG quality if blob exceeds 7.5 MB", async () => {
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    const qualities: number[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb, _type, quality) => {
      qualities.push(Number(quality));
      if (qualities.length === 1) {
        cb({ size: 8 * 1024 * 1024, type: "image/jpeg" } as unknown as Blob);
      } else {
        cb(new Blob(["smaller-jpeg"], { type: "image/jpeg" }));
      }
    });

    const video = document.createElement("video");
    Object.defineProperty(video, "videoWidth", { configurable: true, value: 8192 });
    Object.defineProperty(video, "videoHeight", { configurable: true, value: 4096 });

    const file = await captureVideoFrameToFile(video, 2);
    expect(file.name).toBe("booklet-photo-2.jpg");
    expect(file.type).toBe("image/jpeg");
    expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 4096, 2048);
    expect(qualities).toEqual([0.92, 0.82]);
  });

  it("stops all tracks safely even if a track stop call throws", () => {
    const first = { stop: vi.fn(() => { throw new Error("already ended"); }) };
    const second = { stop: vi.fn() };
    stopMediaStream({ getTracks: () => [first, second] } as unknown as MediaStream);
    expect(first.stop).toHaveBeenCalledTimes(1);
    expect(second.stop).toHaveBeenCalledTimes(1);
  });
});

describe("CameraCaptureDialog", () => {
  it("supports multi-page capture, retake, shot removal, camera switching, and cleans up stream + blob URLs", async () => {
    mockCanvasAndVideo();
    const first = createMockStream("cam-rear");
    const second = createMockStream("cam-usb");
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(first.stream)
      .mockResolvedValueOnce(second.stream);
    const enumerateDevices = vi.fn().mockResolvedValue([
      { kind: "videoinput", deviceId: "cam-rear", label: "Rear Camera" },
      { kind: "videoinput", deviceId: "cam-usb", label: "USB Document Cam" },
      { kind: "videoinput", deviceId: "cam-front", label: "Front Camera" },
    ]);
    mockMediaDevices({ getUserMedia, enumerateDevices });

    const onCapture = vi.fn();
    const onOpenChange = vi.fn();
    const copy = DICTS.de;

    render(
      <SessionProvider>
        <CameraCaptureDialog
          open
          onOpenChange={onOpenChange}
          onCapture={onCapture}
          maxPhotos={2}
        />
      </SessionProvider>,
    );

    const captureBtn = await screen.findByRole("button", { name: copy.cameraCapture });
    await waitFor(() => expect(captureBtn).toBeEnabled());

    // Switch camera -> stops first stream before opening second deviceId
    const switchBtn = await screen.findByRole("button", { name: copy.cameraSwitch });
    expect(screen.getByLabelText(copy.cameraSelect)).toBeInTheDocument();
    fireEvent.click(switchBtn);
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
    expect(first.track.stop).toHaveBeenCalledTimes(1);
    expect(getUserMedia.mock.calls[1]?.[0]).toEqual({
      video: { deviceId: { exact: "cam-usb" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });

    // Capture shot 1, then retake -> revokes draft blob URL
    fireEvent.click(screen.getByRole("button", { name: copy.cameraCapture }));
    const retakeBtn = await screen.findByRole("button", { name: copy.cameraRetake });
    expect(createObjectURLSpy).toHaveBeenCalledTimes(1);
    fireEvent.click(retakeBtn);
    expect(revokeObjectURLSpy).toHaveBeenCalledWith("blob:camera-1");

    // Capture page 1 and add another page
    fireEvent.click(await screen.findByRole("button", { name: copy.cameraCapture }));
    fireEvent.click(await screen.findByRole("button", { name: copy.cameraAddAnother }));

    // Capture page 2 -> wait for preview, maxPhotos=2 reached so "Add another page" is hidden
    fireEvent.click(await screen.findByRole("button", { name: copy.cameraCapture }));
    await screen.findByRole("button", { name: copy.cameraRetake });
    expect(screen.queryByRole("button", { name: copy.cameraAddAnother })).not.toBeInTheDocument();

    // Remove page 1 while previewing page 2 -> total drops to 1 and Add another reappears
    fireEvent.click(screen.getByRole("button", { name: fmt(copy.cameraRemovePhoto, { n: 1 }) }));
    expect(revokeObjectURLSpy).toHaveBeenCalledWith("blob:camera-2");
    expect(screen.getByRole("button", { name: copy.cameraAddAnother })).toBeInTheDocument();

    // Re-add page 2 into batch and capture one more so we confirm 2 photos
    fireEvent.click(screen.getByRole("button", { name: copy.cameraAddAnother }));
    fireEvent.click(await screen.findByRole("button", { name: copy.cameraCapture }));
    await screen.findByRole("button", { name: copy.cameraRetake });
    const confirmBtn = screen.getByRole("button", {
      name: fmt(copy.cameraUsePhotos, { n: 2 }),
    });
    fireEvent.click(confirmBtn);

    expect(second.track.stop).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onCapture).toHaveBeenCalledTimes(1);
    const files = onCapture.mock.calls[0]?.[0] as File[];
    expect(files).toHaveLength(2);
    expect(files.every((file) => file.type === "image/jpeg")).toBe(true);
  });

  it("stops a late-resolving stream if the dialog closes before getUserMedia settles", async () => {
    let resolveStream!: (stream: MediaStream) => void;
    const pendingStream = new Promise<MediaStream>((resolve) => {
      resolveStream = resolve;
    });
    mockMediaDevices({ getUserMedia: vi.fn().mockReturnValue(pendingStream) });

    const { rerender } = render(
      <SessionProvider>
        <CameraCaptureDialog open onOpenChange={() => {}} onCapture={() => {}} />
      </SessionProvider>,
    );

    rerender(
      <SessionProvider>
        <CameraCaptureDialog open={false} onOpenChange={() => {}} onCapture={() => {}} />
      </SessionProvider>,
    );

    const late = createMockStream("cam-late");
    await act(async () => {
      resolveStream(late.stream);
      await pendingStream;
    });

    expect(late.track.stop).toHaveBeenCalledTimes(1);
  });

  it("shows localized camera error states with retry and choose-files fallback, and reacts to unexpected track disconnect", async () => {
    mockCanvasAndVideo();
    const { stream, track } = createMockStream("cam-1");
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("Denied"), { name: "NotAllowedError" }))
      .mockResolvedValueOnce(stream);
    mockMediaDevices({ getUserMedia });

    const onFallbackToFiles = vi.fn();
    const onOpenChange = vi.fn();
    const copy = DICTS.de;

    render(
      <SessionProvider>
        <CameraCaptureDialog
          open
          onOpenChange={onOpenChange}
          onCapture={() => {}}
          onFallbackToFiles={onFallbackToFiles}
        />
      </SessionProvider>,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(copy.cameraErrPermission);

    // Retry succeeds and opens live stream
    fireEvent.click(screen.getByRole("button", { name: copy.cameraRetry }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: copy.cameraCapture })).toBeEnabled(),
    );

    // Simulate unplugging the webcam mid-preview
    act(() => {
      track.triggerEnded();
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(copy.cameraErrNotFound);

    // Fallback to file picker closes dialog and calls fallback callback
    fireEvent.click(screen.getByRole("button", { name: copy.cameraUseFiles }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onFallbackToFiles).toHaveBeenCalledTimes(1);
  });
});

describe("BookletStart and BookletViewer camera integration", () => {
  it("captures a booklet photo via the live camera dialog and sends it to /api/v1/extract", async () => {
    mockCanvasAndVideo();
    const { stream, track } = createMockStream("cam-laptop");
    mockMediaDevices({ getUserMedia: vi.fn().mockResolvedValue(stream) });

    const copy = DICTS.de;
    const session = demoSession("B2");
    session.booklet_pages = session.booklet_pages.slice(0, 1);

    const fetcher = vi.fn((input: string, init?: RequestInit) => {
      if (input === "/api/v1/extract") {
        const body = init?.body as FormData;
        const images = body.getAll("images") as File[];
        expect(images).toHaveLength(1);
        expect(images[0]?.type).toBe("image/jpeg");
        expect(images[0]?.name).toBe("booklet-photo-1.jpg");
        return Promise.resolve(Response.json(session));
      }
      return Promise.resolve(Response.json({ status: "ok", data_freeze_date: "2026-12-02" }));
    });
    vi.stubGlobal("fetch", fetcher);

    render(<VaccTrackerApp />);

    const takePhotoBtn = screen.getByRole("button", { name: copy.camera });
    expect(takePhotoBtn).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: copy.fictionalConfirmed }));
    expect(takePhotoBtn).toBeEnabled();

    fireEvent.click(takePhotoBtn);
    const captureBtn = await screen.findByRole("button", { name: copy.cameraCapture });
    await waitFor(() => expect(captureBtn).toBeEnabled());
    fireEvent.click(captureBtn);
    fireEvent.click(await screen.findByRole("button", { name: copy.cameraUsePhoto }));

    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(await screen.findByAltText(`${copy.page} 1`)).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledWith("/api/v1/extract", expect.any(Object));

    // In BookletViewer thumbnail strip, camera button is available to append another page
    const appendCameraBtn = screen.getByRole("button", { name: copy.camera });
    expect(appendCameraBtn).toBeEnabled();
  });

  it("falls back to the native capture file input on coarse-pointer mobile devices when getUserMedia is unavailable", () => {
    setSecureContext(false);
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(pointer: coarse)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );

    const copy = DICTS.de;
    const { container } = render(<VaccTrackerApp />);
    fireEvent.click(screen.getByRole("checkbox", { name: copy.fictionalConfirmed }));

    const nativeInput = container.querySelector('input[type="file"][capture="environment"]') as HTMLInputElement;
    expect(nativeInput).not.toBeNull();
    const clickSpy = vi.spyOn(nativeInput, "click");

    fireEvent.click(screen.getByRole("button", { name: copy.camera }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows the camera button in manual mode empty booklet view", () => {
    const copy = DICTS.de;
    render(<VaccTrackerApp />);
    fireEvent.click(screen.getByRole("button", { name: copy.manual }));

    const takePhotoBtn = screen.getByRole("button", { name: copy.camera });
    expect(takePhotoBtn).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: copy.fictionalConfirmed }));
    expect(takePhotoBtn).toBeEnabled();
  });
});
