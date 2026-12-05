"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { EvaluationResponse, Lang, VaccineSessionPayload } from "@/types/contract";
import { emptySession } from "@/mocks/sampleResponses";
import { formatSwissDate } from "@/lib/dates";
import { DICTS, type Dict } from "@/lib/i18n";

export type View = "review" | "verdict" | "patient";

interface Store {
  payload: VaccineSessionPayload;
  setPayload: (fn: (p: VaccineSessionPayload) => VaccineSessionPayload) => void;
  load: (p: VaccineSessionPayload) => void;
  birthInput: string;
  setBirthInput: (s: string) => void;
  started: boolean;
  setStarted: (b: boolean) => void;
  evaluation: EvaluationResponse | null;
  setEvaluation: (e: EvaluationResponse | null) => void;
  view: View;
  setView: (v: View) => void;
  activePage: number;
  setActivePage: (n: number) => void;
  hoveredId: string | null;
  setHoveredId: (id: string | null) => void;
  selectedId: string | null;
  select: (id: string | null) => void;
  focusIds: string[];
  setFocusIds: (ids: string[]) => void;
  reset: () => void;
  t: Dict;
  appLang: Lang;
  setAppLang: (l: Lang) => void;
}

const Ctx = createContext<Store | null>(null);

/** Ephemeral session state. Never persisted (no localStorage or cookies): privacy by design. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [payload, setP] = useState<VaccineSessionPayload>(() => emptySession());
  const [birthInput, setBirthInput] = useState("");
  const [started, setStarted] = useState(false);
  const [evaluation, setEvaluation] = useState<EvaluationResponse | null>(null);
  const [view, setView] = useState<View>("review");
  const [activePage, setActivePage] = useState(0);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusIds, setFocusIds] = useState<string[]>([]);

  const setPayload = useCallback(
    (fn: (p: VaccineSessionPayload) => VaccineSessionPayload) => setP(fn),
    [],
  );
  const appLang = payload.session_context.app_language;
  const setAppLang = useCallback(
    (l: Lang) => setP((p) => ({ ...p, session_context: { ...p.session_context, app_language: l } })),
    [],
  );

  const load = useCallback((p: VaccineSessionPayload) => {
    setP((old) => ({
      ...p,
      session_context: {
        ...p.session_context,
        app_language: old.session_context.app_language,
        patient_language: old.session_context.patient_language,
      },
    }));
    setBirthInput(formatSwissDate(p.patient_extracted.birth_date.value));
    setEvaluation(null);
    setView("review");
    setActivePage(0);
    setHoveredId(null);
    setSelectedId(null);
    setFocusIds([]);
    setStarted(true);
  }, []);

  const reset = useCallback(() => {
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
    setView("review");
    setActivePage(0);
    setHoveredId(null);
    setSelectedId(null);
    setFocusIds([]);
    setStarted(false);
  }, []);

  const select = useCallback(
    (id: string | null) => {
      setSelectedId(id);
      if (!id) return;
      const region =
        payload.vaccinations_extracted.find((v) => v.id === id)?.source_region ??
        Object.values(payload.patient_extracted).find(
          (f) => typeof f === "object" && f !== null && "anchor_id" in f && f.anchor_id === id,
        )?.source_region;
      if (region) setActivePage(region.page_index);
    },
    [payload],
  );

  const value = useMemo<Store>(
    () => ({
      payload,
      setPayload,
      load,
      birthInput,
      setBirthInput,
      started,
      setStarted,
      evaluation,
      setEvaluation,
      view,
      setView,
      activePage,
      setActivePage,
      hoveredId,
      setHoveredId,
      selectedId,
      select,
      focusIds,
      setFocusIds,
      reset,
      t: DICTS[appLang],
      appLang,
      setAppLang,
    }),
    [
      payload,
      setPayload,
      load,
      birthInput,
      started,
      evaluation,
      view,
      activePage,
      hoveredId,
      selectedId,
      select,
      focusIds,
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
