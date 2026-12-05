"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Lang, PharmacistTriage, Region, VaccineSessionPayload } from "@/types/contract";
import type { AnalysisResponse } from "@/types/analysis";
import { CANTON_ANCHOR_ID, emptySession } from "@/lib/session";
import { formatSwissDate } from "@/lib/dates";
import { DICTS, type Dict } from "@/lib/i18n";
import { isEmptyManualRow } from "@/lib/review";
import { ApiError, evaluate, extract, errorCode, usingMock, type ApiErrorCode } from "@/lib/api";

export type View = "review" | "triage" | "verdict" | "patient";
export type SelectionOrigin = "panel" | "booklet";
export type SelectedCellField = "date" | "vaccine";

interface Store {
  payload: VaccineSessionPayload;
  setPayload: (fn: (p: VaccineSessionPayload) => VaccineSessionPayload) => void;
  load: (p: VaccineSessionPayload, options?: { mock?: boolean }) => void;
  isMockSession: boolean;
  birthInput: string;
  setBirthInput: (s: string) => void;
  started: boolean;
  setStarted: (b: boolean) => void;
  evaluation: AnalysisResponse | null;
  runEvaluation: (session?: VaccineSessionPayload, options?: { preserveCurrent?: boolean }) => Promise<void>;
  answerFollowUp: (patch: Partial<PharmacistTriage>) => void;
  evaluationPending: boolean;
  evaluationError: ApiErrorCode | null;
  importBooklet: (files: File[], append?: boolean, canton?: string) => Promise<void>;
  extractionPending: boolean;
  extractionError: ApiErrorCode | null;
  setExtractionError: (error: ApiErrorCode | null) => void;
  fictionalDataConfirmed: boolean;
  setFictionalDataConfirmed: (confirmed: boolean) => void;
  view: View;
  setView: (v: View) => void;
  activePage: number;
  setActivePage: (n: number) => void;
  hoveredId: string | null;
  setHoveredId: (id: string | null) => void;
  clearHover: (id?: string) => void;
  selectedId: string | null;
  selectedField: SelectedCellField | null;
  selectionOrigin: SelectionOrigin;
  selectionSeq: number;
  select: (id: string | null, origin?: SelectionOrigin, field?: SelectedCellField | null) => void;
  focusIds: string[];
  setFocusIds: (ids: string[]) => void;
  clearSelection: () => void;
  reset: () => void;
  t: Dict;
  appLang: Lang;
  setAppLang: (l: Lang) => void;
}

const Ctx = createContext<Store | null>(null);

function findRegionForId(payload: VaccineSessionPayload, id: string): Region | null {
  if (id === CANTON_ANCHOR_ID) {
    return payload.patient_extracted.inferred_canton_region ?? null;
  }
  const vacRegion = payload.vaccinations_extracted.find((v) => v.id === id)?.source_region;
  if (vacRegion) return vacRegion;
  for (const field of [
    payload.patient_extracted.birth_date,
    payload.patient_extracted.allergies,
    payload.patient_extracted.remarks,
  ]) {
    if (field.anchor_id === id) return field.source_region;
  }
  return null;
}

/** Ephemeral session state. Never persisted (no localStorage or cookies): privacy by design. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [payload, setP] = useState<VaccineSessionPayload>(() => emptySession());
  const payloadRef = useRef<VaccineSessionPayload>(payload);
  useEffect(() => {
    payloadRef.current = payload;
  }, [payload]);
  const [birthInput, setBirthInput] = useState("");
  const [started, setStarted] = useState(false);
  const [evaluation, setEvaluation] = useState<AnalysisResponse | null>(null);
  const [view, setCurrentView] = useState<View>("review");
  const [evaluationPending, setEvaluationPending] = useState(false);
  const [evaluationError, setEvaluationError] = useState<ApiErrorCode | null>(null);
  const [extractionPending, setExtractionPending] = useState(false);
  const [extractionError, setExtractionError] = useState<ApiErrorCode | null>(null);
  const [fictionalDataConfirmed, setFictionalDataConfirmed] = useState(false);
  const [isMockSession, setIsMockSession] = useState(usingMock);
  const evaluationRequest = useRef<AbortController | null>(null);
  const extractionRequest = useRef<AbortController | null>(null);
  const [activePage, setActivePage] = useState(0);
  const [hoveredId, setHoveredIdState] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedField, setSelectedField] = useState<SelectedCellField | null>(null);
  const [selectionOrigin, setSelectionOrigin] = useState<SelectionOrigin>("panel");
  const [selectionSeq, setSelectionSeq] = useState(0);
  const [focusIds, setFocusIds] = useState<string[]>([]);

  const appLang = payload.session_context.app_language;
  useEffect(() => { document.documentElement.lang = appLang; }, [appLang]);
  const cancelEvaluation = useCallback(() => {
    evaluationRequest.current?.abort();
    evaluationRequest.current = null;
    setEvaluationPending(false);
    setEvaluationError(null);
  }, []);
  const setPayload = useCallback((fn: (p: VaccineSessionPayload) => VaccineSessionPayload) => {
    cancelEvaluation();
    setEvaluation(null);
    setCurrentView((current) => (current === "triage" ? "triage" : "review"));
    setP(fn);
  }, [cancelEvaluation]);
  const setHoveredId = useCallback(
    (id: string | null) => {
      setHoveredIdState(id);
      if (!id) return;
      const region = findRegionForId(payload, id);
      if (region) setActivePage(region.page_index);
    },
    [payload],
  );
  const clearHover = useCallback((id?: string) => {
    setHoveredIdState((current) => (!id || current === id ? null : current));
  }, []);
  const clearSelection = useCallback(() => {
    setSelectedId(null);
    setSelectedField(null);
    setHoveredIdState(null);
    setFocusIds([]);
  }, []);
  const setView = useCallback((next: View) => {
    if (next === "review" || next === "triage") cancelEvaluation();
    clearSelection();
    setCurrentView(next);
  }, [cancelEvaluation, clearSelection]);

  const runEvaluation = useCallback(
    async (session = payload, options?: { preserveCurrent?: boolean }) => {
      evaluationRequest.current?.abort();
      const controller = new AbortController();
      evaluationRequest.current = controller;
      if (!options?.preserveCurrent) setEvaluation(null);
      setEvaluationError(null);
      setEvaluationPending(true);
      setCurrentView(view === "patient" ? "patient" : "verdict");
      try {
        const result = await evaluate(session, controller.signal);
        if (controller.signal.aborted) return;
        setEvaluation(result);
        clearSelection();
        setCurrentView(view === "patient" ? "patient" : "verdict");
      } catch (error) {
        if (!controller.signal.aborted) setEvaluationError(errorCode(error));
      } finally {
        if (evaluationRequest.current === controller) {
          evaluationRequest.current = null;
          setEvaluationPending(false);
        }
      }
    },
    [clearSelection, payload, view],
  );

  const answerFollowUp = useCallback(
    (patch: Partial<PharmacistTriage>) => {
      const current = payloadRef.current;
      const next: VaccineSessionPayload = {
        ...current,
        pharmacist_triage: { ...current.pharmacist_triage, ...patch },
      };
      payloadRef.current = next;
      setP(next);
      void runEvaluation(next, { preserveCurrent: true });
    },
    [runEvaluation],
  );

  const setAppLang = useCallback((language: Lang) => {
    if (language === appLang) return;
    const current = payloadRef.current;
    const next = { ...current, session_context: { ...current.session_context, app_language: language } };
    payloadRef.current = next;
    setP(next);
    if (view === "verdict" || view === "patient" || evaluationPending) {
      void runEvaluation(next, { preserveCurrent: true });
    }
  }, [appLang, evaluationPending, runEvaluation, view]);

  const load = useCallback((p: VaccineSessionPayload, options?: { mock?: boolean }) => {
    cancelEvaluation();
    setIsMockSession(options?.mock ?? usingMock);
    setP((old) => ({
      ...p,
      session_context: {
        ...p.session_context,
        app_language: old.session_context.app_language,
      },
    }));
    setBirthInput(formatSwissDate(p.patient_extracted.birth_date.value));
    setEvaluation(null);
    setCurrentView("review");
    setActivePage(0);
    setHoveredIdState(null);
    setSelectedId(null);
    setSelectedField(null);
    setFocusIds([]);
    setStarted(true);
  }, [cancelEvaluation]);

  const importBooklet = useCallback(async (files: File[], append = false, canton = payload.session_context.pharmacy_canton) => {
    cancelEvaluation();
    setEvaluation(null);
    setCurrentView("review");
    extractionRequest.current?.abort();
    const controller = new AbortController();
    extractionRequest.current = controller;
    setExtractionPending(true);
    setExtractionError(null);
    try {
      const result = await extract(files, { ...payload.session_context, pharmacy_canton: canton }, fictionalDataConfirmed, controller.signal);
      if (controller.signal.aborted) return;
      if (result.booklet_pages.length !== files.length) throw new ApiError("ocr_failed");

      const offset = append ? payload.booklet_pages.length : 0;
      const shift = (region: Region | null): Region | null =>
        region ? { ...region, page_index: region.page_index + offset } : null;
      const pages = files.map((file, index) => {
        const page = result.booklet_pages[index]!;
        return {
          ...page,
          page_index: index + offset,
          page_id: `page_${index + offset}`,
          src: URL.createObjectURL(file),
        };
      });
      if (!append) {
        load({ ...result, booklet_pages: pages });
        return;
      }

      const incoming = result.patient_extracted;
      for (const field of [incoming.birth_date, incoming.allergies, incoming.remarks]) {
        field.source_region = shift(field.source_region);
      }
      if (!birthInput && incoming.birth_date.value) {
        setBirthInput(formatSwissDate(incoming.birth_date.value));
      }
      setP((old) => {
        const current = old.patient_extracted;
        const mergeField = (key: "birth_date" | "allergies" | "remarks") => {
          const existing = current[key];
          const added = incoming[key];
          if (!existing.value) {
            return added.value || added.needs_review || (!existing.source_region && added.source_region)
              ? added
              : existing;
          }
          if (added.value && added.value !== existing.value) {
            return {
              ...existing,
              // A new page may add a clinically relevant detail. Keep both readings until reviewed.
              value: key === "birth_date" ? existing.value : `${existing.value}, ${added.value}`,
              confidence: Math.min(existing.confidence, added.confidence),
              source_region: key === "birth_date" ? existing.source_region : null,
              needs_review: true,
              verified_by_pharmacist: false,
              read_status: "needs_review" as const,
            };
          }
          return existing;
        };
        const mergedCanton = current.inferred_canton_from_zip ?? incoming.inferred_canton_from_zip;
        return {
          ...old,
          session_context: {
            ...old.session_context,
            pharmacy_canton: old.session_context.pharmacy_canton || mergedCanton || "",
          },
          booklet_pages: [...old.booklet_pages, ...pages],
          patient_extracted: {
            birth_date: mergeField("birth_date"),
            allergies: mergeField("allergies"),
            remarks: mergeField("remarks"),
            inferred_canton_from_zip: mergedCanton,
            inferred_canton_region: current.inferred_canton_from_zip
              ? (current.inferred_canton_region ?? null)
              : shift(incoming.inferred_canton_region ?? null),
          },
          vaccinations_extracted: [
            ...old.vaccinations_extracted.filter((row) => !isEmptyManualRow(row)),
            ...result.vaccinations_extracted.map((row) => ({
              ...row,
              id: `${offset}_${row.id}`,
              source_region: shift(row.source_region),
              field_regions: row.field_regions && Object.fromEntries(
                Object.entries(row.field_regions).map(([name, region]) => [name, { ...region, page_index: region.page_index + offset }]),
              ),
            })),
          ],
          extraction_warnings: [...new Set([...(old.extraction_warnings ?? []), ...(result.extraction_warnings ?? [])])],
          extraction_warning_codes: [...new Set([...(old.extraction_warning_codes ?? []), ...(result.extraction_warning_codes ?? [])])],
        };
      });
      setActivePage(offset);
    } catch (error) {
      if (!controller.signal.aborted) setExtractionError(errorCode(error));
    } finally {
      if (extractionRequest.current === controller) {
        extractionRequest.current = null;
        setExtractionPending(false);
      }
    }
  }, [birthInput, cancelEvaluation, fictionalDataConfirmed, load, payload]);

  const reset = useCallback(() => {
    cancelEvaluation();
    extractionRequest.current?.abort();
    setExtractionPending(false);
    setExtractionError(null);
    setFictionalDataConfirmed(false);
    setIsMockSession(usingMock);
    setP((old) => {
      old.booklet_pages.forEach(
        (pg) => pg.src?.startsWith("blob:") && URL.revokeObjectURL(pg.src),
      );
      const s = emptySession();
      s.session_context.app_language = old.session_context.app_language;
      return s;
    });
    setBirthInput("");
    setEvaluation(null);
    setCurrentView("review");
    setActivePage(0);
    setHoveredIdState(null);
    setSelectedId(null);
    setSelectedField(null);
    setFocusIds([]);
    setStarted(false);
  }, [cancelEvaluation]);

  useEffect(() => () => {
    evaluationRequest.current?.abort();
    extractionRequest.current?.abort();
  }, []);

  useEffect(() => {
    if (!hoveredId) return;
    const onPointerMove = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("[data-selectable-id], [data-hover-id]")
      ) {
        return;
      }
      setHoveredIdState(null);
    };
    const clear = () => setHoveredIdState(null);
    document.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("mouseleave", clear);
    window.addEventListener("blur", clear);
    return () => {
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("mouseleave", clear);
      window.removeEventListener("blur", clear);
    };
  }, [hoveredId]);

  useEffect(() => {
    if (!selectedId && focusIds.length === 0) return;
    const onPointerOutside = (event: Event) => {
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("[data-selectable-id], [data-keep-selection]")
      ) {
        return;
      }
      clearSelection();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") clearSelection();
    };
    document.addEventListener("mousedown", onPointerOutside, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerOutside, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [clearSelection, focusIds.length, selectedId]);

  const select = useCallback(
    (id: string | null, origin: SelectionOrigin = "panel", field: SelectedCellField | null = null) => {
      setSelectedId(id);
      setSelectedField(id ? field : null);
      setSelectionOrigin(origin);
      setSelectionSeq((seq) => seq + 1);
      if (!id) return;
      if (origin === "booklet" && view === "review") {
        setFocusIds([]);
      }
      if (origin === "panel") {
        const region = findRegionForId(payload, id);
        if (region) setActivePage(region.page_index);
      }
    },
    [payload, view],
  );

  const value = useMemo<Store>(
    () => ({
      payload,
      setPayload,
      load,
      isMockSession,
      birthInput,
      setBirthInput,
      started,
      setStarted,
      evaluation,
      runEvaluation,
      answerFollowUp,
      evaluationPending,
      evaluationError,
      importBooklet,
      extractionPending,
      extractionError,
      setExtractionError,
      fictionalDataConfirmed,
      setFictionalDataConfirmed,
      view,
      setView,
      activePage,
      setActivePage,
      hoveredId,
      setHoveredId,
      clearHover,
      selectedId,
      selectedField,
      selectionOrigin,
      selectionSeq,
      select,
      focusIds,
      setFocusIds,
      clearSelection,
      reset,
      t: DICTS[appLang],
      appLang,
      setAppLang,
    }),
    [
      payload,
      setPayload,
      load,
      isMockSession,
      birthInput,
      started,
      evaluation,
      runEvaluation,
      answerFollowUp,
      evaluationPending,
      evaluationError,
      importBooklet,
      extractionPending,
      extractionError,
      fictionalDataConfirmed,
      view,
      setView,
      activePage,
      hoveredId,
      setHoveredId,
      clearHover,
      selectedId,
      selectedField,
      selectionOrigin,
      selectionSeq,
      select,
      focusIds,
      clearSelection,
      reset,
      appLang,
      setAppLang,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside SessionProvider");
  return s;
}
