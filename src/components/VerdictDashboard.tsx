"use client";

import { useEffect } from "react";
import { ArrowLeft, BookOpenCheck, Calculator, Stethoscope, UserRound } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { useSession } from "@/state/useSessionStore";
import { formatSwissDate } from "@/lib/dates";
import { analysisStatusLabel, analysisText } from "@/lib/analysis-copy";
import { usingMock } from "@/lib/api";
import type { AnalysisVaccine } from "@/types/analysis";
import { cn } from "@/lib/utils";

function Card({ vaccine }: { vaccine: AnalysisVaccine }) {
  const { t, evaluation, hoveredId, selectedId } = useSession();
  const lang = evaluation!.language;
  const medical = vaccine.pharmacy_permission.status === "doctor_needed";
  const activeId = hoveredId ?? selectedId;
  const linked = Boolean(activeId && a.related_vaccination_ids.includes(activeId));
  return (
    <article
      id={`verdict-${a.vaccine_key}`}
      className={cn(
        "flex flex-col rounded-lg border bg-card p-4 shadow-panel transition-colors",
        a.status === "booster_due" || a.status === "catch_up_needed"
          ? "border-l-4 border-l-primary"
          : "",
        linked && "border-info bg-info-soft/40 ring-2 ring-info/30",
      )}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <h3 className="min-w-0 font-semibold leading-tight">{VACCINE_NAMES[a.vaccine_key][appLang]}</h3>
        <span
          className={cn(
            "shrink-0 rounded-full border px-2 py-0.5 text-xs font-semibold",
            statusTone[a.status],
          )}
        >
          {STATUS_LABELS[a.status][appLang]}
        </span>
      </div>
      <div className={cn("mt-2 flex items-center gap-1.5 text-sm font-medium", permTone[a.pharmacy_permission])}>
        {a.pharmacy_permission === "doctor_only" ? (
          <Stethoscope className="size-4" />
        ) : (
          <BookOpenCheck className="size-4" />
        )}
        {PERMISSION_LABELS[a.pharmacy_permission][appLang]}
        {a.cantonal_min_age && (
          <span className="font-mono text-xs text-muted-foreground">
            · {t.minAge} {a.cantonal_min_age}
          </span>
        )}
      </div>
      {a.abstained ? (
        <div className="mt-3 rounded-md bg-danger-soft p-2.5 text-sm text-danger">
          <p className="flex gap-1.5 font-medium">
            <HelpCircle className="mt-0.5 size-4 shrink-0" /> {t.dontKnow}
          </p>
          <p className="mt-1 text-xs">{a.summary_reason}</p>
          {a.where_to_check && (
            <a
              href={a.where_to_check}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-xs underline"
            >
              {t.whereToCheck} <ExternalLink className="size-3" />
            </a>
          )}
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">{a.summary_reason}</p>
      )}
      {a.next_due_date && (
        <p className="mt-2 text-sm">
          {t.nextDue}: <span className="font-mono font-semibold">{formatSwissDate(a.next_due_date)}</span>
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
        <span
          className={cn(
            "rounded px-1.5 py-0.5",
            a.okp_reimbursed ? "bg-success-soft text-success" : "bg-muted text-muted-foreground",
          )}
        >
          {a.okp_reimbursed
            ? `OKP ✓${a.franchise_exempt ? ` · ${t.okpFranchise}` : ""}`
            : a.okp_reimbursed === null
              ? t.coverageUnknown
              : t.coverageUnavailable}
        </span>
    <article aria-label={vaccine.name} data-vaccine-id={vaccine.id} className="flex flex-col rounded-lg border bg-card p-4 shadow-panel">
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
    setPayload,
    setFocusIds,
    runEvaluation,
    isMockSession,
    selectedId,
    selectionOrigin,
    selectionSeq,
  } = useSession();

  useEffect(() => {
    if (!evaluation || selectionOrigin !== "booklet" || !selectedId) return;
    const match = evaluation.vaccine_assessments.find((a) =>
      a.related_vaccination_ids.includes(selectedId),
    );
    if (!match) return;
    document.getElementById(`verdict-${match.vaccine_key}`)?.scrollIntoView?.({
      behavior: "smooth",
      block: "center",
    });
  }, [evaluation, selectedId, selectionOrigin, selectionSeq]);

  const { t, evaluation, setView, setFocusIds } = useSession();
  if (!evaluation) return null;
  const patient = evaluation.patient_summary;
  return (
    <section className="space-y-4" lang={evaluation.language}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={() => { setFocusIds([]); setView("review"); }}><ArrowLeft />{t.backToReview}</Button>
        <div className="flex items-center gap-3 text-sm">
          {patient.age !== null && <span>{t.age}: <span className="font-mono font-semibold">{patient.age}</span> {t.years}</span>}
          <span className="font-mono">{patient.canton}</span>
          <Button onClick={() => setView("patient")}><UserRound />{t.showPatient}</Button>
        </div>
      </div>
      {(usingMock || isMockSession) && <p className="rounded-md bg-info-soft px-3 py-2 text-xs text-info">{t.mockNote}</p>}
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
