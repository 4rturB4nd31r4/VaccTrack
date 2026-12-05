"use client";

import { useEffect } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpenCheck,
  Calculator,
  FileCheck2,
  FileWarning,
  Keyboard,
  Stethoscope,
  UserRound,
} from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { useSession } from "@/state/useSessionStore";
import { formatSwissDate } from "@/lib/dates";
import { analysisStatusLabel, analysisText } from "@/lib/analysis-copy";
import { usingMock } from "@/lib/api";
import { inferHistoryStatus } from "@/lib/review";
import { matchesVaccineEntry } from "@/lib/vaccineMap";
import { vaccineKey, type AnalysisVaccine } from "@/types/analysis";
import type { HistoryStatus } from "@/types/contract";
import { cn } from "@/lib/utils";

const historyTone: Record<HistoryStatus, string> = {
  from_booklet: "border-success/30 bg-success-soft text-foreground",
  partial_booklet: "border-warning bg-warning-soft text-foreground",
  manual_entry: "border-info/40 bg-info-soft text-foreground",
  unknown_no_booklet: "border-warning bg-warning-soft text-foreground",
};

function HistoryIcon({ status }: { status: HistoryStatus }) {
  switch (status) {
    case "from_booklet":
      return <FileCheck2 className="mt-0.5 size-4 shrink-0 text-success" />;
    case "partial_booklet":
      return <FileWarning className="mt-0.5 size-4 shrink-0 text-warning" />;
    case "manual_entry":
      return <Keyboard className="mt-0.5 size-4 shrink-0 text-info" />;
    case "unknown_no_booklet":
      return <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />;
  }
}

function Card({ vaccine }: { vaccine: AnalysisVaccine }) {
  const { t, evaluation, payload, hoveredId, selectedId } = useSession();
  const lang = evaluation!.language;
  const medical = vaccine.pharmacy_permission.status === "doctor_needed";
  const activeId = hoveredId ?? selectedId;
  const key = vaccineKey(vaccine.id);
  const linked = Boolean(
    activeId &&
      payload.vaccinations_extracted.some(
        (row) => !row.ignored && row.id === activeId && matchesVaccineEntry(row, key),
      ),
  );
  return (
    <article
      id={`verdict-${vaccine.id}`}
      data-selectable-id={vaccine.id}
      aria-label={vaccine.name}
      data-vaccine-id={vaccine.id}
      className={cn(
        "flex flex-col rounded-lg border bg-card p-4 shadow-panel transition-colors",
        linked && "border-info bg-info-soft/40 ring-2 ring-info/30",
      )}
    >
      <h3 className="font-semibold leading-tight">{vaccine.name}</h3>
      <p className="mt-3 text-xs font-semibold uppercase text-muted-foreground">{analysisText(lang, "clinical")}</p>
      <p className={cn("mt-1 text-sm font-semibold", vaccine.status === "info_missing" ? "text-warning" : "text-foreground")}>
        {analysisStatusLabel(lang, vaccine.status)}
      </p>
      <p className="mt-2 whitespace-pre-line break-words text-sm">{vaccine.action_summary}</p>
      <div className="mt-3 rounded-md bg-muted p-2.5">
        <p className="text-xs font-semibold uppercase text-muted-foreground">{analysisText(lang, "permission")}</p>
        <p className="mt-1 flex items-center gap-1.5 text-sm font-medium">
          {medical ? <Stethoscope className="size-4 shrink-0" /> : <BookOpenCheck className="size-4 shrink-0" />}
          {vaccine.pharmacy_permission.label}
        </p>
        <p className="mt-1 text-xs">{vaccine.pharmacy_permission.reason}</p>
      </div>
      <p className="mt-3 text-sm">
        <span className="font-semibold">{t.nextDue}: </span>
        {vaccine.next_dose_date === "Immediate" ? analysisText(lang, "immediate") :
          vaccine.next_dose_date ? <span className="font-mono">{formatSwissDate(vaccine.next_dose_date)}</span> : analysisText(lang, "noDate")}
      </p>
      <p className="mt-2 text-xs">{vaccine.insurance_okp_2027.text}</p>
      <Accordion type="multiple" className="mt-auto pt-2">
        {vaccine.calculation.available && (
          <AccordionItem value="calculation">
            <AccordionTrigger className="py-2 text-xs"><span className="flex items-center gap-1.5"><Calculator className="size-3.5" />{t.showCalc}</span></AccordionTrigger>
            <AccordionContent><ol className="list-inside list-decimal space-y-1.5 text-xs">
              {vaccine.calculation.steps.map((step, index) => <li key={index}>{step}</li>)}
            </ol></AccordionContent>
          </AccordionItem>
        )}
        <AccordionItem value="sources" className="border-b-0">
          <AccordionTrigger className="py-2 text-xs">{t.sources}</AccordionTrigger>
          <AccordionContent><ul className="space-y-2 text-xs">
            {vaccine.sources.map((source, index) => (
              <li key={index} className="rounded border-l-2 border-ink bg-muted p-2">
                <p className="font-medium">{source.document}</p>
                <p className="text-muted-foreground">{source.version_date}</p>
                <p className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words">{source.passage}</p>
              </li>
            ))}
          </ul></AccordionContent>
        </AccordionItem>
      </Accordion>
    </article>
  );
}

export function VerdictDashboard() {
  const {
    t,
    evaluation,
    setView,
    payload,
    clearSelection,
    isMockSession,
    selectedId,
    selectionOrigin,
    selectionSeq,
  } = useSession();

  useEffect(() => {
    if (!evaluation || selectionOrigin !== "booklet" || !selectedId) return;
    const row = payload.vaccinations_extracted.find((entry) => !entry.ignored && entry.id === selectedId);
    if (!row) return;
    const match = evaluation.vaccines.find((vaccine) => matchesVaccineEntry(row, vaccineKey(vaccine.id)));
    if (!match) return;
    document.getElementById(`verdict-${match.id}`)?.scrollIntoView?.({
      behavior: "smooth",
      block: "center",
    });
  }, [evaluation, payload.vaccinations_extracted, selectedId, selectionOrigin, selectionSeq]);

  if (!evaluation) return null;
  const patient = evaluation.patient_summary;
  return (
    <section className="space-y-4" lang={evaluation.language}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            clearSelection();
            setView("review");
          }}
        >
          <ArrowLeft /> {t.backToReview}
        </Button>
        <div className="flex items-center gap-3 text-sm">
          {patient.age !== null && <span>{t.age}: <span className="font-mono font-semibold">{patient.age}</span> {t.years}</span>}
          <span className="font-mono">{patient.canton}</span>
          <Button onClick={() => setView("patient")}><UserRound />{t.showPatient}</Button>
        </div>
      </div>
      {(usingMock || isMockSession) && (
        <p className="rounded-md bg-info-soft px-3 py-2 text-xs text-info">{t.mockNote}</p>
      )}
      {(() => {
        const historyStatus = inferHistoryStatus(payload);
        return (
          <div
            role="status"
            className={cn(
              "flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm",
              historyTone[historyStatus],
            )}
          >
            <HistoryIcon status={historyStatus} />
            <div className="min-w-0">
              <p className="font-semibold">
                {t.history} · {t[`hist_${historyStatus}`]}
              </p>
              <p className="text-xs text-muted-foreground">
                {t[`hist_desc_${historyStatus}`]}
              </p>
            </div>
          </div>
        );
      })()}
      <p className="text-xs text-muted-foreground">{analysisText(evaluation.language, "neutralNote")}</p>
      {patient.has_red_flags && <ul className="space-y-1 rounded-md bg-warning-soft p-3 text-sm">
        {patient.red_flag_reasons.map((reason) => <li key={reason}>{reason}</li>)}
      </ul>}
      <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {evaluation.vaccines.map((vaccine) => <Card key={vaccine.id} vaccine={vaccine} />)}
      </div>
    </section>
  );
}
