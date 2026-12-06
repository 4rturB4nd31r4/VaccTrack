"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  TransformComponent,
  TransformWrapper,
  type ReactZoomPanPinchRef,
} from "react-zoom-pan-pinch";
import { BookOpen, Camera, Keyboard, Loader2, Maximize2, Minus, Plus, Upload } from "lucide-react";
import { CameraCaptureDialog } from "@/components/CameraCaptureDialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSession } from "@/state/useSessionStore";
import { CANTON_ANCHOR_ID, emptySession } from "@/lib/session";
import { BOOKLET_SAMPLES } from "@/lib/bookletSamples";
import { MAX_BOOKLET_PAGES, canUseNativeCaptureFallback, supportsLiveCamera } from "@/lib/camera";
import { isRowInvalid, isValidCommaList } from "@/lib/review";
import { matchesVaccineEntry } from "@/lib/vaccineMap";
import { vaccineKey } from "@/types/analysis";
import type { Region } from "@/types/contract";
import { usingMock } from "@/lib/api";
import { cn } from "@/lib/utils";

interface Box {
  id: string;
  label: string;
  region: Region;
  tone: "verified" | "review" | "unverifiable" | "neutral";
  /** When false, highlights strictly from the right panel and cannot be hovered or clicked on the booklet. */
  interactive?: boolean;
}

const IMAGE_TYPES = "image/jpeg,image/png";

export function computeFitZoomScale(
  region: Pick<Region, "width" | "height">,
  viewport?: {
    wrapperWidth: number;
    wrapperHeight: number;
    elWidth: number;
    elHeight: number;
    currentScale: number;
  },
): number {
  const fitScale =
    viewport &&
    viewport.wrapperWidth > 0 &&
    viewport.wrapperHeight > 0 &&
    viewport.elWidth > 0 &&
    viewport.elHeight > 0 &&
    viewport.currentScale > 0
      ? 0.85 *
        Math.min(
          viewport.wrapperWidth / (viewport.elWidth / viewport.currentScale),
          viewport.wrapperHeight / (viewport.elHeight / viewport.currentScale),
        )
      : Math.min(
          0.85 / Math.max(region.width, 0.01),
          0.85 / Math.max(region.height, 0.01),
        );
  return Math.min(3, Math.max(0.8, Math.min(fitScale, Math.max(1.5, 0.65 * fitScale))));
}

function UploadNotice() {
  const { t, fictionalDataConfirmed, setFictionalDataConfirmed, extractionPending, extractionError } = useSession();
  return (
    <div className="space-y-2 text-sm">
      <p className="text-muted-foreground">{t.fictionalOnly}</p>
      {!usingMock && (
        <label
          className={cn(
            "inline-flex items-start gap-2 select-none",
            extractionPending ? "cursor-not-allowed opacity-60" : "cursor-pointer",
          )}
        >
          <input
            type="checkbox"
            className="mt-0.5 size-4 cursor-pointer disabled:cursor-not-allowed"
            checked={fictionalDataConfirmed}
            disabled={extractionPending}
            onChange={(event) => setFictionalDataConfirmed(event.target.checked)}
          />
          {t.fictionalConfirmed}
        </label>
      )}
      {extractionPending && (
        <p role="status" className="flex items-center justify-center gap-2">
          <Loader2 className="size-4 animate-spin" /> {t.readingBooklet}
        </p>
      )}
      {extractionError && <p role="alert" className="text-danger">{t[`api_${extractionError}`]}</p>}
    </div>
  );
}

export function BookletStart() {
  const { t, load, payload, importBooklet, fictionalDataConfirmed, extractionPending, setExtractionError } = useSession();
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const busy = extractionPending || loadingSample;
  const uploadDisabled = busy || !fictionalDataConfirmed || usingMock;

  const onFiles = (list: FileList | null) => {
    if (!list?.length || busy) return;
    void importBooklet(Array.from(list));
  };

  const onCameraCapture = (files: File[]) => {
    if (!files.length || uploadDisabled) return;
    void importBooklet(files);
  };

  const openCamera = () => {
    if (uploadDisabled) return;
    if (!supportsLiveCamera() && canUseNativeCaptureFallback()) {
      camRef.current?.click();
      return;
    }
    setCameraOpen(true);
  };

  const loadSample = async ({ id }: (typeof BOOKLET_SAMPLES)[number]) => {
    setLoadingSample(true);
    setExtractionError(null);
    try {
      // Preloaded sample flow: load prepared booklet extraction data and evaluate via /api/v1/evaluate.
      const { demoSession } = await import("@/mocks/sampleResponses");
      load(demoSession(id), { mock: true });
    } finally {
      setLoadingSample(false);
    }
  };

  const startManual = () => {
    setExtractionError(null);
    load(emptySession(payload.session_context.pharmacy_canton));
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!uploadDisabled) setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        void onFiles(e.dataTransfer.files);
      }}
      className={cn(
        "flex h-full min-h-[320px] flex-col items-center justify-center gap-4 rounded-lg border-2 border-dashed border-input bg-card p-5 text-center transition-colors sm:min-h-[420px] sm:gap-5 sm:p-8",
        drag && "border-primary bg-accent",
      )}
    >
      <div className="grid size-14 place-items-center rounded-full bg-accent text-accent-foreground">
        <BookOpen className="size-7" />
      </div>
      <div>
        <h2 className="text-lg font-semibold">{t.uploadTitle}</h2>
        {!usingMock && <p className="mt-1 text-sm text-muted-foreground">{t.uploadHint}</p>}
      </div>
      <UploadNotice />
      <div className="flex w-full max-w-sm flex-col items-stretch justify-center gap-2 sm:w-auto sm:max-w-none sm:flex-row sm:flex-wrap sm:items-center">
        {!usingMock && (
          <>
            <Button disabled={uploadDisabled} onClick={() => fileRef.current?.click()}>
              <Upload /> {t.chooseButton}
            </Button>
            <Button variant="outline" disabled={uploadDisabled} onClick={openCamera}>
              <Camera /> {t.camera}
            </Button>
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" disabled={busy}>
              <BookOpen /> {usingMock ? t.loadDemo : t.loadSample}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {BOOKLET_SAMPLES.map((sample) => (
              <DropdownMenuItem key={sample.id} onSelect={() => void loadSample(sample)}>
                {sample.id} · {sample.canton}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="flex flex-wrap justify-center gap-2 border-t pt-4">
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={startManual}
        >
          <Keyboard /> {t.manual}
        </Button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept={IMAGE_TYPES}
        multiple
        hidden
        onChange={(event) => {
          onFiles(event.currentTarget.files);
          event.currentTarget.value = "";
        }}
      />
      <input
        ref={camRef}
        type="file"
        accept={IMAGE_TYPES}
        capture="environment"
        hidden
        onChange={(event) => {
          onFiles(event.currentTarget.files);
          event.currentTarget.value = "";
        }}
      />
      <CameraCaptureDialog
        open={cameraOpen}
        onOpenChange={setCameraOpen}
        onCapture={onCameraCapture}
        onFallbackToFiles={() => fileRef.current?.click()}
        maxPhotos={MAX_BOOKLET_PAGES}
      />
    </div>
  );
}

export function BookletViewer() {
  const {
    t,
    payload,
    view,
    evaluation,
    activePage,
    setActivePage,
    hoveredId,
    setHoveredId,
    clearHover,
    selectedId,
    selectedField,
    selectionSeq,
    select,
    clearSelection,
    focusIds,
    importBooklet,
    fictionalDataConfirmed,
    extractionPending,
    extractionError,
    evaluationPending,
    isMockSession,
  } = useSession();
  const ref = useRef<ReactZoomPanPinchRef>(null);
  const addRef = useRef<HTMLInputElement>(null);
  const camAddRef = useRef<HTMLInputElement>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const pointerDownPos = useRef<{ x: number; y: number } | null>(null);
  const isPointerOverBookletRef = useRef(false);
  const pages = payload.booklet_pages;
  const page = pages[activePage];

  const boxes = useMemo<Box[]>(() => {
    const out: Box[] = [];
    const pe = payload.patient_extracted;
    const patientFields = [
      { field: pe.birth_date, label: t.birthDate, checkList: false },
      { field: pe.allergies, label: t.allergies, checkList: true },
      { field: pe.remarks, label: t.remarks, checkList: true },
    ];
    for (const { field: f, label, checkList } of patientFields) {
      if (f.source_region) {
        const malformed = checkList && !isValidCommaList(f.value);
        out.push({
          id: f.anchor_id,
          label,
          region: f.source_region,
          tone: malformed
            ? "unverifiable"
            : f.needs_review && !f.verified_by_pharmacist
              ? "review"
              : "neutral",
        });
      }
    }
    if (pe.inferred_canton_from_zip && pe.inferred_canton_region) {
      out.push({
        id: CANTON_ANCHOR_ID,
        label: t.canton,
        region: pe.inferred_canton_region,
        tone: "neutral",
        interactive: false,
      });
    }
    for (const v of payload.vaccinations_extracted) {
      if (!v.source_region || v.ignored) continue;
      out.push({
        id: v.id,
        label: [v.date_raw, v.vaccine_raw].filter(Boolean).join(" · ") || v.page_section,
        region: v.source_region,
        tone: isRowInvalid(v)
          ? "unverifiable"
          : v.verified_by_pharmacist
            ? "verified"
            : v.needs_review
              ? "review"
              : "neutral",
      });
    }
    return out;
  }, [
    payload.patient_extracted,
    payload.vaccinations_extracted,
    t.allergies,
    t.birthDate,
    t.canton,
    t.remarks,
  ]);

  const visible = useMemo(
    () => boxes.filter((b) => b.region.page_index === activePage),
    [boxes, activePage],
  );

  // Only boxes with a matching highlightable target on the right panel may highlight blue.
  const linkedPanelIds = useMemo(() => {
    if (view === "review") {
      const pe = payload.patient_extracted;
      return new Set<string>([
        pe.birth_date.anchor_id,
        pe.allergies.anchor_id,
        pe.remarks.anchor_id,
        ...payload.vaccinations_extracted.filter((v) => !v.ignored).map((v) => v.id),
      ]);
    }
    if (view === "triage") {
      const pe = payload.patient_extracted;
      return new Set<string>(
        pe.inferred_canton_from_zip && pe.inferred_canton_region ? [CANTON_ANCHOR_ID] : [],
      );
    }
    if (view === "verdict" && evaluation) {
      const keys = evaluation.vaccines.map((vaccine) => vaccineKey(vaccine.id));
      return new Set<string>(
        payload.vaccinations_extracted
          .filter((row) => !row.ignored && keys.some((key) => matchesVaccineEntry(row, key)))
          .map((row) => row.id),
      );
    }
    return new Set<string>();
  }, [evaluation, payload.patient_extracted, payload.vaccinations_extracted, view]);

  const activeCellRegion = useMemo(() => {
    if (view !== "review" || hoveredId || !selectedId || !selectedField) return null;
    const row = payload.vaccinations_extracted.find((v) => !v.ignored && v.id === selectedId);
    const cell = row?.field_regions?.[selectedField] ?? null;
    return cell && cell.page_index === activePage ? cell : null;
  }, [activePage, hoveredId, payload.vaccinations_extracted, selectedField, selectedId, view]);

  const boxesRef = useRef<Box[]>(boxes);
  useEffect(() => {
    boxesRef.current = boxes;
  }, [boxes]);

  // When switching pages via hover (no selected box on the target page), reset zoom so the full page & highlight fit in view.
  const prevPageRef = useRef(activePage);
  useEffect(() => {
    if (prevPageRef.current === activePage) return;
    prevPageRef.current = activePage;
    const selectedOnPage = Boolean(
      selectedId && boxesRef.current.some((b) => b.id === selectedId && b.region.page_index === activePage),
    );
    if (!selectedOnPage) {
      ref.current?.resetTransform(150);
    }
  }, [activePage, selectedId]);

  // When hovering a right-panel item on the current page while zoomed/panned elsewhere,
  // reset the viewport if the hovered region is clipped or off-screen so the highlight is always visible.
  useEffect(() => {
    if (!hoveredId || isPointerOverBookletRef.current) return;
    const box = boxesRef.current.find((b) => b.id === hoveredId);
    if (!box || box.region.page_index !== activePage) return;
    const ctrl = ref.current;
    const wrapper = ctrl?.instance.wrapperComponent;
    const el = document.getElementById(`box-${hoveredId}`);
    if (!ctrl || !wrapper || !el) return;
    const wrapRect = wrapper.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    if (wrapRect.width <= 0 || wrapRect.height <= 0 || elRect.width <= 0 || elRect.height <= 0) {
      return;
    }
    const tolerance = 1;
    const fullyVisible =
      elRect.left >= wrapRect.left - tolerance &&
      elRect.right <= wrapRect.right + tolerance &&
      elRect.top >= wrapRect.top - tolerance &&
      elRect.bottom <= wrapRect.bottom + tolerance;
    if (!fullyVisible) {
      ctrl.resetTransform(180);
    }
  }, [hoveredId, activePage]);

  // Selection from either panel or booklet: smoothly pan & zoom so the entire clicked region fits in view.
  // Hover only highlights without moving the camera; editing fields does not re-trigger zoom.
  useEffect(() => {
    if (!selectedId) return;
    const box = boxesRef.current.find((b) => b.id === selectedId);
    if (!box || box.region.page_index !== activePage) return;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`box-${selectedId}`);
      const ctrl = ref.current;
      if (!el || !ctrl) return;
      const wrapper = ctrl.instance.wrapperComponent;
      const elRect = el.getBoundingClientRect();
      const targetScale = computeFitZoomScale(
        box.region,
        wrapper
          ? {
              wrapperWidth: wrapper.clientWidth,
              wrapperHeight: wrapper.clientHeight,
              elWidth: elRect.width,
              elHeight: elRect.height,
              currentScale: ctrl.instance.state.scale,
            }
          : undefined,
      );
      ctrl.zoomToElement(el, targetScale, 300);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [selectedId, selectionSeq, activePage]);

  const uploadDisabled = usingMock || isMockSession || !fictionalDataConfirmed || extractionPending || evaluationPending;
  const remainingPages = Math.max(0, MAX_BOOKLET_PAGES - pages.length);
  const canAddPages = !uploadDisabled && remainingPages > 0;
  const addPages = (list: FileList | null) => {
    if (list?.length && canAddPages) void importBooklet(Array.from(list), true);
  };
  const addCameraPages = (files: File[]) => {
    if (files.length && canAddPages) void importBooklet(files, true);
  };
  const openAddCamera = () => {
    if (!canAddPages) return;
    if (!supportsLiveCamera() && canUseNativeCaptureFallback()) {
      camAddRef.current?.click();
      return;
    }
    setCameraOpen(true);
  };

  const pageInputs = (
    <>
      <input
        ref={addRef}
        type="file"
        accept={IMAGE_TYPES}
        multiple
        hidden
        onChange={(event) => {
          addPages(event.currentTarget.files);
          event.currentTarget.value = "";
        }}
      />
      <input
        ref={camAddRef}
        type="file"
        accept={IMAGE_TYPES}
        capture="environment"
        hidden
        onChange={(event) => {
          addPages(event.currentTarget.files);
          event.currentTarget.value = "";
        }}
      />
      <CameraCaptureDialog
        open={cameraOpen}
        onOpenChange={setCameraOpen}
        onCapture={addCameraPages}
        onFallbackToFiles={() => addRef.current?.click()}
        maxPhotos={Math.max(1, remainingPages)}
      />
    </>
  );

  if (!page) {
    return (
      <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-3 rounded-lg border border-dashed bg-card p-5 text-center text-sm text-muted-foreground sm:min-h-[300px] sm:p-6">
        <Keyboard className="size-6" />
        <p>{t.sidebar_no_booklet}</p>
        {!usingMock && !isMockSession && (
          <div className="shrink-0">
            <UploadNotice />
          </div>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button variant="outline" size="sm" disabled={!canAddPages} onClick={() => addRef.current?.click()}>
            <Plus /> {t.addPage}
          </Button>
          <Button variant="outline" size="sm" disabled={!canAddPages} onClick={openAddCamera}>
            <Camera /> {t.camera}
          </Button>
        </div>
        {pageInputs}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div
        className="relative h-[44vh] min-h-[240px] max-h-[360px] overflow-hidden rounded-lg border bg-ink sm:h-[400px] sm:max-h-[460px] lg:h-auto lg:max-h-none lg:min-h-0 lg:flex-1"
        onMouseEnter={() => {
          isPointerOverBookletRef.current = true;
        }}
        onMouseLeave={() => {
          isPointerOverBookletRef.current = false;
          clearHover();
        }}
        onPointerLeave={() => {
          isPointerOverBookletRef.current = false;
          clearHover();
        }}
      >
        <TransformWrapper
          ref={ref}
          minScale={0.8}
          maxScale={6}
          centerOnInit
          wheel={{ step: 0.0015 }}
          doubleClick={{ mode: "zoomIn" }}
        >
          <TransformComponent
            wrapperClass="!h-full !w-full cursor-grab active:cursor-grabbing"
            contentClass="!w-full"
          >
            <div
              className="relative w-full"
              style={{ aspectRatio: `${page.width_px} / ${page.height_px}` }}
            >
              <img
                src={page.src}
                alt={`${t.page} ${activePage + 1}`}
                className="absolute inset-0 size-full select-none"
                draggable={false}
              />
              {visible.map((b) => {
                const hasPanelTarget = linkedPanelIds.has(b.id);
                const canInteract = hasPanelTarget && b.interactive !== false;
                const activeId = hoveredId ?? selectedId;
                const active =
                  hasPanelTarget &&
                  (focusIds.length > 0
                    ? focusIds.includes(b.id) || b.id === activeId
                    : b.id === activeId);
                return (
                  <div
                    key={b.id}
                    id={`box-${b.id}`}
                    data-selectable-id={canInteract ? b.id : undefined}
                    role={canInteract ? "button" : undefined}
                    tabIndex={canInteract ? 0 : undefined}
                    aria-label={canInteract ? b.label : undefined}
                    onMouseEnter={canInteract ? () => setHoveredId(b.id) : undefined}
                    onMouseLeave={canInteract ? () => clearHover(b.id) : undefined}
                    onPointerLeave={canInteract ? () => clearHover(b.id) : undefined}
                    onMouseDown={
                      canInteract
                        ? (e) => {
                            pointerDownPos.current = { x: e.clientX, y: e.clientY };
                          }
                        : undefined
                    }
                    onPointerDown={
                      canInteract
                        ? (e) => {
                            if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
                              pointerDownPos.current = { x: e.clientX, y: e.clientY };
                            }
                          }
                        : undefined
                    }
                    onClick={
                      canInteract
                        ? (e) => {
                            const start = pointerDownPos.current;
                            pointerDownPos.current = null;
                            if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) {
                              return;
                            }
                            e.stopPropagation();
                            select(b.id, "booklet");
                          }
                        : undefined
                    }
                    onKeyDown={
                      canInteract
                        ? (e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              select(b.id, "booklet");
                            }
                          }
                        : undefined
                    }
                    className={cn(
                      "absolute rounded-sm border-[1.5px] transition-all active:!transform-none",
                      canInteract ? "pointer-events-auto cursor-pointer" : "pointer-events-none",
                      b.tone === "verified" && "border-success/70 bg-success/5",
                      b.tone === "review" && "border-warning bg-warning/10",
                      b.tone === "unverifiable" && "border-danger bg-danger/10",
                      b.tone === "neutral" && "border-transparent",
                      active && "z-10 border-info bg-info/12 ring-2 ring-info/35",
                    )}
                    style={{
                      left: `${b.region.x * 100}%`,
                      top: `${b.region.y * 100}%`,
                      width: `${b.region.width * 100}%`,
                      height: `${b.region.height * 100}%`,
                    }}
                  />
                );
              })}
              {activeCellRegion && (
                <div
                  data-active-cell={selectedField ?? undefined}
                  aria-hidden="true"
                  className="pointer-events-none absolute z-20 rounded-sm border-2 border-primary bg-primary/15 transition-all"
                  style={{
                    left: `${activeCellRegion.x * 100}%`,
                    top: `${activeCellRegion.y * 100}%`,
                    width: `${activeCellRegion.width * 100}%`,
                    height: `${activeCellRegion.height * 100}%`,
                  }}
                />
              )}
            </div>
          </TransformComponent>
        </TransformWrapper>
        <div className="absolute right-2 top-2 flex flex-col gap-1">
          <Button
            size="icon"
            variant="secondary"
            data-keep-selection="true"
            aria-label={t.zoomIn}
            onClick={() => ref.current?.zoomIn(0.6, 200)}
          >
            <Plus />
          </Button>
          <Button
            size="icon"
            variant="secondary"
            data-keep-selection="true"
            aria-label={t.zoomOut}
            onClick={() => ref.current?.zoomOut(0.6, 200)}
          >
            <Minus />
          </Button>
          <Button
            size="icon"
            variant="secondary"
            aria-label={t.reset}
            onClick={() => {
              clearSelection();
              ref.current?.resetTransform();
            }}
          >
            <Maximize2 />
          </Button>
        </div>
      </div>
      <div className="flex shrink-0 snap-x gap-2 overflow-x-auto pb-1">
        {pages.map((p, i) => (
          <button
            type="button"
            key={p.page_id}
            onClick={() => {
              clearSelection();
              setActivePage(i);
              ref.current?.resetTransform();
            }}
            className={cn(
              "relative h-16 w-24 shrink-0 cursor-pointer overflow-hidden rounded-md border-2 transition-colors",
              i === activePage
                ? "border-primary"
                : "border-transparent opacity-70 hover:opacity-100",
            )}
            aria-label={`${t.page} ${i + 1}`}
          >
            <img src={p.src} alt="" className="size-full object-cover" />
            <span className="absolute bottom-0.5 left-1 rounded bg-ink/80 px-1 font-mono text-[10px] text-ink-foreground">
              {i + 1}
            </span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => addRef.current?.click()}
          disabled={!canAddPages}
          className="grid h-16 w-24 shrink-0 cursor-pointer place-items-center rounded-md border-2 border-dashed text-muted-foreground enabled:hover:border-primary enabled:hover:text-primary disabled:cursor-not-allowed disabled:opacity-45"
          aria-label={t.addPage}
          title={t.addPage}
        >
          <Plus className="size-5" />
        </button>
        <button
          type="button"
          onClick={openAddCamera}
          disabled={!canAddPages}
          className="grid h-16 w-24 shrink-0 cursor-pointer place-items-center rounded-md border-2 border-dashed text-muted-foreground enabled:hover:border-primary enabled:hover:text-primary disabled:cursor-not-allowed disabled:opacity-45"
          aria-label={t.camera}
          title={t.camera}
        >
          <Camera className="size-5" />
        </button>
        {pageInputs}
      </div>
      {!usingMock && !isMockSession && (extractionPending || extractionError) && (
        <div className="shrink-0 space-y-1 text-xs">
          {extractionPending && (
            <p role="status" className="flex items-center gap-1.5 text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> {t.readingBooklet}
            </p>
          )}
          {extractionError && (
            <p role="alert" className="text-danger">
              {t[`api_${extractionError}`]}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
