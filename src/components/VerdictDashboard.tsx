"use client";

import { useEffect } from "react";
import {
  ArrowLeft,
  BookOpenCheck,
  Calculator,
  ExternalLink,
  HelpCircle,
  ShieldAlert,
  Stethoscope,
  UserRound,
} from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { useSession } from "@/state/useSessionStore";
import { PERMISSION_LABELS, STATUS_LABELS, VACCINE_NAMES } from "@/lib/i18n";
import { formatSwissDate } from "@/lib/dates";
import { usingMock } from "@/lib/api";
import type {
  AssessmentStatus,
  PharmacyPermission,
  VaccineAssessment,
  VaccineSessionPayload,
} from "@/types/contract";
import { TriState } from "./TriagePanel";
import { cn } from "@/lib/utils";

const statusTone: Record<AssessmentStatus, string> = {
  up_to_date: "bg-success-soft text-success border-success/30",
  booster_due: "bg-warning-soft text-foreground border-warning",
  catch_up_needed: "bg-warning-soft text-foreground border-warning",
  information_missing: "bg-muted text-muted-foreground border-border",
  unverifiable: "bg-danger-soft text-danger border-danger/40",
  not_recommended: "bg-muted text-muted-foreground border-border",
};
const permTone: Record<PharmacyPermission, string> = {
  allowed_no_prescription: "text-success",
  allowed_follow_up_only: "text-warning",
  allowed_with_prescription: "text-info",
  doctor_only: "text-danger",
  unknown_check_canton: "text-muted-foreground",
};

function Card({ a }: { a: VaccineAssessment }) {
  const { t, appLang, setFocusIds, focusIds, select, hoveredId, selectedId } = useSession();
  const focused =
    a.related_vaccination_ids.length > 0 &&
    a.related_vaccination_ids.every((id) => focusIds.includes(id));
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
      </div>
      {a.okp_note && <p className="mt-1 text-xs text-muted-foreground">{a.okp_note}</p>}
      {(a.doctor_reason || a.combo_restriction || a.cantonal_conflict_note) && (
        <ul className="mt-2 space-y-1 text-xs">
          {[a.doctor_reason, a.combo_restriction, a.cantonal_conflict_note]
            .filter(Boolean)
            .map((m) => (
              <li key={m} className="flex gap-1.5 rounded bg-warning-soft p-1.5">
                <ShieldAlert className="size-3.5 shrink-0 text-warning" /> {m}
              </li>
            ))}
        </ul>
      )}
      <Accordion type="multiple" className="mt-auto pt-2">
        {a.calculation_trace.length > 0 && (
          <AccordionItem value="calc">
            <AccordionTrigger className="py-2 text-xs">
              <span className="flex items-center gap-1.5">
                <Calculator className="size-3.5" /> {t.showCalc}
              </span>
            </AccordionTrigger>
            <AccordionContent>
              <ol className="space-y-1.5 text-xs">
                {a.calculation_trace.map((s) => (
                  <li key={s.step} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-1">
                    <span className="font-mono text-muted-foreground">{s.step}.</span>
                    <span>
                      <span className="font-medium">{s.label}:</span>{" "}
                      <span className="font-mono">{s.detail}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </AccordionContent>
          </AccordionItem>
        )}
        <AccordionItem value="src" className="border-b-0">
          <AccordionTrigger className="py-2 text-xs">{t.sources}</AccordionTrigger>
          <AccordionContent>
            <ul className="space-y-2 text-xs">
              {a.citations.map((c) => (
                <li
                  key={`${c.source_id}|${c.document}|${c.locator ?? c.passage}`}
                  className="rounded border-l-2 border-ink bg-muted p-2"
                >
                  <p className="font-medium">
                    <span className="font-mono">[{c.source_id}]</span> {c.document}
                  </p>
                  <p className="text-muted-foreground">
                    {c.version} · {formatSwissDate(c.date) || c.date}{c.locator ? ` · ${c.locator}` : ""}
                  </p>
                  {c.passage && <p className="mt-1 italic">“{c.passage}”</p>}
                  {c.url && (
                    <a
                      href={c.url}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-primary underline"
                    >
                      {t.whereToCheck} <ExternalLink className="size-3" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      {a.related_vaccination_ids.length > 0 && (
        <Button
          variant={focused ? "secondary" : "ghost"}
          size="sm"
          className="mt-1 h-7 justify-start px-2 text-xs"
          onClick={() => {
            setFocusIds(focused ? [] : a.related_vaccination_ids);
            const first = a.related_vaccination_ids[0];
            if (!focused && first) select(first);
          }}
        >
          <BookOpenCheck /> {t.highlight} ({a.related_vaccination_ids.length})
        </Button>
      )}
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

  if (!evaluation) return null;
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setFocusIds([]);
            setView("review");
          }}
        >
          <ArrowLeft /> {t.backToReview}
        </Button>
        <div className="flex items-center gap-3 text-sm">
          {evaluation.computed_age_years !== null && (
            <span>
              {t.age}: <span className="font-mono font-semibold">{evaluation.computed_age_years}</span>{" "}
              {t.years}
            </span>
          )}
          <span className="font-mono">{evaluation.pharmacy_canton}</span>
          <Button onClick={() => setView("patient")}>
            <UserRound /> {t.showPatient}
          </Button>
        </div>
      </div>
      {(usingMock || isMockSession) && (
        <p className="rounded-md bg-info-soft px-3 py-2 text-xs text-info">{t.mockNote}</p>
      )}
      {evaluation.pending_follow_up_questions.length > 0 && (
        <div className="rounded-lg border border-primary/40 bg-accent p-3">
          <h3 className="mb-2 text-sm font-semibold text-accent-foreground">{t.followUps}</h3>
          <div className="space-y-2">
            {evaluation.pending_follow_up_questions.map((q) => (
              <div
                key={q.field}
                className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium">{q.question}</p>
                  <p className="text-xs text-muted-foreground">{q.reason}</p>
                </div>
                <TriState
                  label={q.question}
                  value={payload.pharmacist_triage[q.field] ?? null}
                  allowNull={false}
                  onChange={(v) => {
                    const next: VaccineSessionPayload = {
                      ...payload,
                      pharmacist_triage: { ...payload.pharmacist_triage, [q.field]: v },
                    };
                    setPayload(() => next);
                    void runEvaluation(next);
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {evaluation.vaccine_assessments.map((a) => (
          <Card key={a.vaccine_key} a={a} />
        ))}
      </div>
    </section>
  );
}
