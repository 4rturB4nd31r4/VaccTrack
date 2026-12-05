"use client";

import { useEffect } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  BookOpenCheck,
  Calculator,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  FileText,
  FileWarning,
  HelpCircle,
  Keyboard,
  ShieldCheck,
  Stethoscope,
  Syringe,
  UserRound,
} from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { MasonryGrid } from "@/components/MasonryGrid";
import { useSession } from "@/state/useSessionStore";
import {
  analysisText,
  granularStatusLabel,
  isExplicitlySelfPay,
  resolveGranularStatus,
} from "@/lib/analysis-copy";
import { usingMock } from "@/lib/api";
import { fmt } from "@/lib/i18n";
import { getHistoryStatusDetails, inferHistoryStatus, type HistoryGap } from "@/lib/review";
import { formatOfficialSources } from "@/lib/sourceDisplay";
import { compactSourceText, formatSourceReference } from "@/lib/sourceLinks";
import { matchesVaccineEntry } from "@/lib/vaccineMap";
import { vaccineKey, type AnalysisStatus, type AnalysisVaccine } from "@/types/analysis";
import type { HistoryStatus } from "@/types/contract";
import { cn } from "@/lib/utils";

const historyTone: Record<HistoryStatus, string> = {
  from_booklet: "border-success/30 bg-success-soft text-foreground",
  partial_booklet: "border-warning/60 bg-warning-soft text-foreground",
  manual_entry: "border-info/40 bg-info-soft text-foreground",
  unknown_no_booklet: "border-warning/60 bg-warning-soft text-foreground",
};

const STATUS_PRIORITY: Record<AnalysisStatus, number> = {
  action_needed: 0,
  booster_due: 0,
  catch_up_needed: 0,
  unknown: 1,
  info_missing: 1,
  ok: 2,
  up_to_date: 2,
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

function colon(lang: string): string {
  return lang === "fr" ? "\u202f:" : ":";
}

function splitStep(step: string): { label: string | null; detail: string } {
  const idx = step.indexOf(":");
  if (idx <= 0 || idx > 42) return { label: null, detail: step };
  return { label: step.slice(0, idx), detail: step.slice(idx + 1).trim() };
}

function Card({ vaccine }: { vaccine: AnalysisVaccine }) {
  const { t, evaluation, payload, hoveredId, selectedId } = useSession();
  const lang = evaluation!.language;
  const activeId = hoveredId ?? selectedId;
  const key = vaccineKey(vaccine.id);
  const linked = Boolean(
    activeId &&
      payload.vaccinations_extracted.some(
        (row) => !row.ignored && row.id === activeId && matchesVaccineEntry(row, key),
      ),
  );

  const granular = resolveGranularStatus(vaccine, lang);
  const isAction = granular === "booster_due" || granular === "catch_up_needed";
  const isUnknown = granular === "information_missing";
  const isNotIndicated = granular === "not_indicated";

  const cardBorder = isAction
    ? "border-primary/25 hover:border-primary/45"
    : isUnknown
      ? "border-warning/35 hover:border-warning/60"
      : "border-border/90 hover:border-success/40";

  const iconTile = isAction
    ? "bg-primary text-primary-foreground shadow-xs"
    : isUnknown
      ? "bg-warning-soft text-warning"
      : "bg-success-soft text-success";

  const statusPill = isAction
    ? "border-primary/20 bg-accent text-accent-foreground"
    : isUnknown
      ? "border-warning/35 bg-warning-soft text-foreground/85"
      : isNotIndicated
        ? "border-border bg-secondary text-muted-foreground"
        : "border-success/20 bg-success-soft text-success";

  const nextDuePill =
    vaccine.decision.code === "due_now"
      ? "rounded-md bg-accent px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent-foreground"
      : vaccine.decision.code === "scheduled_future"
        ? "rounded-md bg-success-soft px-1.5 py-0.5 font-mono text-[11px] font-semibold text-success"
        : vaccine.decision.code === "unknown_missing_data"
          ? "rounded-md bg-warning-soft px-1.5 py-0.5 font-mono text-[11px] font-semibold text-foreground/80"
          : "font-mono text-[11px] font-medium text-muted-foreground";

  const permStatus = vaccine.pharmacy_permission.status;
  const permissionTone =
    permStatus === "allowed"
      ? "text-success"
      : permStatus === "follow_up_only"
        ? "text-warning"
        : "text-destructive";

  const PermissionIcon =
    permStatus === "doctor_needed"
      ? Stethoscope
      : permStatus === "not_allowed"
        ? Ban
        : BookOpenCheck;

  const headline = compactSourceText(vaccine.decision.headline, lang);
  const permissionReason = compactSourceText(vaccine.pharmacy_permission.reason, lang);
  const sourceRef =
    vaccine.decision.code === "unknown_missing_data" && vaccine.decision.booklet_check_hint
      ? formatSourceReference(vaccine.decision.booklet_check_hint, lang)
      : null;
  const formattedSources = formatOfficialSources(vaccine.sources, key, lang);
  const selfPay = isExplicitlySelfPay(
    vaccine.insurance_okp_2027.text,
    vaccine.insurance_okp_2027.covered_without_rx,
  );

  return (
    <article
      id={`verdict-${vaccine.id}`}
      data-selectable-id={vaccine.id}
      aria-label={vaccine.name}
      data-vaccine-id={vaccine.id}
      className={cn(
        "overflow-hidden rounded-2xl border bg-card p-5 transition-all duration-200",
        "shadow-[0_1px_3px_rgba(15,23,42,0.05),0_8px_24px_-14px_rgba(15,23,42,0.14)]",
        "hover:shadow-[0_4px_14px_rgba(15,23,42,0.08),0_12px_28px_-14px_rgba(15,23,42,0.18)]",
        cardBorder,
        linked && "border-info bg-info-soft/30 ring-2 ring-info/30",
      )}
    >
      {/* Top row: status icon tile + status pill */}
      <div className="flex items-start justify-between gap-3">
        <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", iconTile)}>
          {isAction ? (
            <Syringe className="size-4.5" />
          ) : isUnknown ? (
            <HelpCircle className="size-4.5" />
          ) : (
            <ShieldCheck className="size-4.5" />
          )}
        </span>
        <span
          className={cn(
            "inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-tight",
            statusPill,
          )}
        >
          {granularStatusLabel(lang, granular, "pharmacist")}
        </span>
      </div>

      {/* Vaccine title & compact next-due accent line */}
      <div className="mt-3.5">
        <h3
          className={cn(
            "text-[17px] font-semibold leading-snug tracking-tight break-words",
            isAction ? "text-primary" : "text-foreground",
          )}
        >
          {vaccine.name}
        </h3>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="font-medium text-muted-foreground">
            {t.nextDue}
            {colon(lang)}
          </span>
          <span className={nextDuePill}>{vaccine.decision.next_due_label}</span>
        </div>
      </div>

      {/* Clinical decision copy + discreet compact reference link */}
      <p className="mt-3 text-[13px] leading-relaxed text-foreground/85 break-words">{headline}</p>
      {sourceRef && (
        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span className="shrink-0 font-medium">
            {t.openSource}
            {colon(lang)}
          </span>
          {sourceRef.url ? (
            <a
              href={sourceRef.url}
              target="_blank"
              rel="noopener noreferrer"
              title={sourceRef.url}
              className="inline-flex min-w-0 items-center gap-1 text-muted-foreground underline decoration-border underline-offset-2 transition-colors hover:text-primary hover:decoration-primary"
            >
              <span className="truncate">{sourceRef.label}</span>
              <ExternalLink className="size-3 shrink-0" />
            </a>
          ) : (
            <span className="min-w-0 break-words">{sourceRef.label}</span>
          )}
        </div>
      )}

      {/* Pharmacy permission inset panel */}
      <div className="mt-3.5 rounded-xl border border-border/70 bg-muted/45 px-3.5 py-2.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          {analysisText(lang, "permission")}
        </p>
        <p className={cn("mt-1 flex items-center gap-1.5 text-[13px] font-semibold", permissionTone)}>
          <PermissionIcon className="size-4 shrink-0" />
          <span className="min-w-0 break-words">{vaccine.pharmacy_permission.label}</span>
        </p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground break-words">
          {permissionReason}
        </p>
      </div>

      {/* A negative without-prescription flag is not necessarily a coverage exclusion. */}
      <div className="mt-3 space-y-1.5" role="group" aria-label={t.insuranceCoverage}>
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          {t.insuranceCoverage}
        </p>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
            vaccine.insurance_okp_2027.covered_without_rx
              ? "bg-success-soft text-success"
              : selfPay
                ? "bg-warning-soft text-foreground/85"
                : "bg-secondary text-muted-foreground",
          )}
        >
          {vaccine.insurance_okp_2027.covered_without_rx
            ? <CheckCircle2 className="size-3 shrink-0" />
            : selfPay ? <Ban className="size-3 shrink-0" /> : <HelpCircle className="size-3 shrink-0" />}
          {vaccine.insurance_okp_2027.covered_without_rx
            ? t.okpCoveredShort
            : selfPay ? t.okpNotCoveredShort : t.okpNotConfirmedShort}
        </span>
        <p className="text-[11px] leading-relaxed text-muted-foreground break-words">
          {vaccine.insurance_okp_2027.text}
        </p>
      </div>

      {/* Collapsible calculation trace & official sources */}
      <Accordion type="multiple" className="mt-3 border-t border-border/70 pt-1">
        <AccordionItem value="calculation" className="border-border/60">
          <AccordionTrigger aria-label={t.showCalc} className="py-2 text-xs hover:no-underline">
            <span className="flex items-center gap-1.5 font-medium text-foreground/85">
              <Calculator className="size-3.5 shrink-0 text-muted-foreground" />
              {t.showCalc}
            </span>
          </AccordionTrigger>
          <AccordionContent className="pb-2.5 pt-0.5">
            {vaccine.calculation.available && vaccine.calculation.steps.length > 0 ? (
              <ol className="space-y-1.5 text-xs">
                {vaccine.calculation.steps.map((step, index) => {
                  const { label, detail } = splitStep(step);
                  return (
                    <li key={index} className="flex items-start gap-2 leading-relaxed">
                      <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-secondary font-mono text-[10px] font-medium text-muted-foreground">
                        {index + 1}
                      </span>
                      <span className="min-w-0 break-words text-foreground/85">
                        {label ? (
                          <>
                            <span className="font-medium text-foreground">
                              {label}
                              {colon(lang)}
                            </span>{" "}
                            {detail}
                          </>
                        ) : (
                          detail
                        )}
                      </span>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="text-xs leading-relaxed text-muted-foreground">{t.calcUnavailable}</p>
            )}
          </AccordionContent>
        </AccordionItem>
        <AccordionItem value="sources" className="border-b-0">
          <AccordionTrigger aria-label={t.sources} className="py-2 text-xs hover:no-underline">
            <span className="flex items-center gap-1.5 font-medium text-foreground/85">
              <FileText className="size-3.5 shrink-0 text-muted-foreground" />
              {t.sources}
              <span
                aria-hidden="true"
                className="rounded-full bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
              >
                {formattedSources.length}
              </span>
            </span>
          </AccordionTrigger>
          <AccordionContent className="pb-1 pt-0.5">
            <ul className="space-y-2.5 text-xs">
              {formattedSources.map((source, index) => (
                <li
                  key={index}
                  className="min-w-0 space-y-2 overflow-hidden rounded-xl border border-border/70 bg-muted/40 p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-1.5">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold leading-snug text-foreground break-words">
                        {source.title}
                      </p>
                      {source.originalTitle && (
                        <p className="mt-0.5 text-[10px] text-muted-foreground break-words">
                          {source.originalTitle}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {source.originalLang && (
                        <span className="rounded bg-card px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground ring-1 ring-border/70">
                          {source.originalLang}
                        </span>
                      )}
                      {source.version && (
                        <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          {source.version}
                        </span>
                      )}
                    </div>
                  </div>
                  {source.summary && (
                    <p className="text-[12px] leading-relaxed text-foreground/90 break-words">
                      {source.summary}
                    </p>
                  )}
                  {source.structuredFields.length > 0 && (
                    <dl className="space-y-1.5 text-[11px] leading-relaxed">
                      {source.structuredFields.map((item) => (
                        <div key={item.label} className="min-w-0 break-words">
                          <dt className="inline font-medium text-foreground/85">
                            {item.label}
                            {colon(lang)}
                          </dt>{" "}
                          <dd className="inline text-muted-foreground">{item.value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {source.link && (
                    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
                      <span className="shrink-0 font-medium">
                        {t.openSource}
                        {colon(lang)}
                      </span>
                      {source.link.url ? (
                        <a
                          href={source.link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={source.link.url}
                          className="inline-flex min-w-0 max-w-full items-center gap-1 underline decoration-border underline-offset-2 transition-colors hover:text-primary hover:decoration-primary"
                        >
                          <span className="break-words">{source.link.label}</span>
                          <ExternalLink className="size-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="min-w-0 break-words">{source.link.label}</span>
                      )}
                    </div>
                  )}
                  {source.formattedOriginal && (
                    <details className="group rounded-lg border border-border/60 bg-card/70 px-2.5 py-1.5">
                      <summary className="cursor-pointer select-none text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground">
                        {fmt(t.originalExcerpt, { lang: source.originalLang ?? "DE" })}
                      </summary>
                      <p className="mt-2 max-h-52 overflow-y-auto whitespace-pre-line break-words text-[11px] leading-relaxed text-muted-foreground">
                        {source.formattedOriginal}
                      </p>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </AccordionContent>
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
  const sortedVaccines = [...evaluation.vaccines].sort(
    (a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status],
  );

  return (
    <section className="space-y-4" lang={evaluation.language}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            clearSelection();
            setView("triage");
          }}
        >
          <ArrowLeft /> {t.backToTriage}
        </Button>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {patient.age !== null && (
            <span className="rounded-full border bg-card px-2.5 py-1 text-xs">
              {t.age}
              {colon(evaluation.language)}{" "}
              <span className="font-mono font-semibold">{patient.age}</span> {t.years}
            </span>
          )}
          <span className="rounded-full border bg-card px-2.5 py-1 font-mono text-xs font-semibold">
            {patient.canton}
          </span>
          <Button onClick={() => setView("patient")}>
            <UserRound /> {t.showPatient}
          </Button>
        </div>
      </div>
      {(usingMock || isMockSession) && (
        <p className="rounded-xl border border-info/25 bg-info-soft px-3.5 py-2 text-xs text-info">
          {t.mockNote}
        </p>
      )}
      {(() => {
        const historyStatus = inferHistoryStatus(payload);
        const gaps = getHistoryStatusDetails(payload, evaluation.language);
        const describeGap = (gap: HistoryGap): string => {
          const items = gap.items.join(", ");
          if (gap.code === "ignored_rows" && gap.items.length === 0) {
            return t.gap_ignored_rows_generic;
          }
          if (gap.count === 1) {
            if (gap.code === "ignored_rows") return fmt(t.gap_ignored_rows_one, { items });
            if (gap.code === "partial_dates") return fmt(t.gap_partial_dates_one, { items });
            if (gap.code === "unmapped_vaccines") return fmt(t.gap_unmapped_vaccines_one, { items });
            if (gap.code === "unverified_notes") return fmt(t.gap_unverified_notes_one, { items });
          }
          return fmt(t[`gap_${gap.code}`], { n: gap.count, items });
        };
        return (
          <div
            role="status"
            className={cn(
              "flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm",
              historyTone[historyStatus],
            )}
          >
            <HistoryIcon status={historyStatus} />
            <div className="min-w-0 space-y-1.5">
              <div>
                <p className="font-semibold">
                  {t.history} · {t[`hist_${historyStatus}`]}
                </p>
                <p className="text-xs text-muted-foreground">{t[`hist_desc_${historyStatus}`]}</p>
              </div>
              {gaps.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-4 text-xs leading-relaxed text-foreground/90">
                  {gaps.map((gap) => (
                    <li key={gap.code} className="break-words">
                      {describeGap(gap)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        );
      })()}
      <p className="text-xs text-muted-foreground">{analysisText(evaluation.language, "neutralNote")}</p>
      {patient.has_red_flags && (
        <ul className="space-y-1 rounded-xl border border-warning/40 bg-warning-soft p-3.5 text-sm">
          {patient.red_flag_reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      <MasonryGrid
        items={sortedVaccines}
        getKey={(vaccine) => vaccine.id}
        renderItem={(vaccine) => <Card vaccine={vaccine} />}
        twoColQuery="(min-width: 1280px)"
      />
    </section>
  );
}
