"use client";

import { useEffect } from "react";
import {
  ArrowLeft,
  Ban,
  BookOpenCheck,
  CalendarPlus,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Loader2,
  Printer,
  ShieldCheck,
  Stethoscope,
  Syringe,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CoadministrationTable } from "@/components/CoadministrationTable";
import { MasonryGrid } from "@/components/MasonryGrid";
import { useSession } from "@/state/useSessionStore";
import { DICTS } from "@/lib/i18n";
import {
  analysisStatusLabel,
  granularStatusLabel,
  isExplicitlySelfPay,
  resolveGranularStatus,
  stripTrailingSourceNote,
} from "@/lib/analysis-copy";
import {
  buildCalendarIcs,
  calendarFilename,
  downloadIcsFile,
  isValidIsoDate,
  scheduledReminderItems,
} from "@/lib/calendarReminder";
import { formatSwissDate } from "@/lib/dates";
import { compactSourceText, formatSourceReference } from "@/lib/sourceLinks";
import type { AnalysisStatus, AnalysisVaccine } from "@/types/analysis";
import type { Lang } from "@/types/contract";
import { cn } from "@/lib/utils";

const STATUS_PRIORITY: Record<AnalysisStatus, number> = {
  action_needed: 0,
  booster_due: 0,
  catch_up_needed: 0,
  unknown: 1,
  info_missing: 1,
  ok: 2,
  up_to_date: 2,
};

function patientCardPriority(vaccine: AnalysisVaccine): number {
  const base = STATUS_PRIORITY[vaccine.status];
  if (base === 2 && vaccine.decision.code === "not_indicated") return 3;
  return base;
}

function estimatePatientCardHeight(vaccine: AnalysisVaccine, lang: Lang): number {
  const hasSource = vaccine.decision.code === "unknown_missing_data" && Boolean(vaccine.decision.booklet_check_hint);
  const rawExplanation = compactSourceText(vaccine.patient_explainer, lang);
  const explanation = hasSource ? stripTrailingSourceNote(rawExplanation) : rawExplanation;
  const hasPills =
    vaccine.decision.code === "due_now" ||
    vaccine.decision.code === "scheduled_future" ||
    vaccine.decision.code === "unknown_missing_data";
  const hasReminder =
    vaccine.decision.code === "scheduled_future" && isValidIsoDate(vaccine.decision.next_due_date);
  return (
    148 +
    Math.ceil(Math.max(explanation.length, 40) / 46) * 20 +
    (hasPills ? 44 : 0) +
    (hasReminder ? 48 : 0) +
    (hasSource ? 40 : 0)
  );
}

function colon(lang: Lang): string {
  return lang === "fr" ? "\u202f:" : ":";
}

/** Build a clean, localized PDF/print document title (e.g. `VaccTracker_Summary_BE_2026-12-05`). */
export function patientReportFilename(
  lang: Lang,
  canton: string | null | undefined,
  referenceDate: string | null | undefined,
): string {
  const parts = [
    DICTS[lang].patientReportFilePrefix,
    canton?.trim().toUpperCase(),
    referenceDate?.trim(),
  ].filter(Boolean);
  return parts.join("_");
}

function PatientVaccineCard({
  vaccine,
  lang,
  canton,
  referenceDate,
}: {
  vaccine: AnalysisVaccine;
  lang: Lang;
  canton: string | null | undefined;
  referenceDate: string;
}) {
  const pt = DICTS[lang];
  const granular = resolveGranularStatus(vaccine, lang);
  const isAction = granular === "booster_due" || granular === "catch_up_needed";
  const isUnknown = granular === "information_missing";
  const isNotIndicated = granular === "not_indicated";
  const isActionableOrScheduled =
    vaccine.decision.code === "due_now" ||
    vaccine.decision.code === "scheduled_future" ||
    vaccine.decision.code === "unknown_missing_data";
  const scheduledDate =
    vaccine.decision.code === "scheduled_future" && isValidIsoDate(vaccine.decision.next_due_date)
      ? vaccine.decision.next_due_date
      : null;

  const cardBorder = isAction
    ? "border-primary/25 bg-card"
    : isUnknown
      ? "border-warning/35 bg-card"
      : "border-border/85 bg-card";

  // Keep print icon dark-on-tint with a crisp border so the syringe never disappears if background graphics are stripped.
  const iconTile = isAction
    ? "bg-primary text-primary-foreground shadow-xs print:border print:border-primary/40 print:bg-accent print:text-primary print:shadow-none"
    : isUnknown
      ? "bg-warning-soft text-warning print:border print:border-warning/40"
      : "bg-success-soft text-success print:border print:border-success/30";

  const statusPill = isAction
    ? "border-primary/20 bg-accent text-accent-foreground"
    : isUnknown
      ? "border-warning/35 bg-warning-soft text-foreground/85"
      : isNotIndicated
        ? "border-border bg-secondary text-muted-foreground"
        : "border-success/20 bg-success-soft text-success";

  const statusLabel = granularStatusLabel(lang, granular, "patient");

  const nextDuePill =
    vaccine.decision.code === "due_now"
      ? "rounded-md bg-accent px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent-foreground"
      : vaccine.decision.code === "scheduled_future"
        ? "rounded-md bg-success-soft px-1.5 py-0.5 font-mono text-[11px] font-semibold text-success"
        : vaccine.decision.code === "unknown_missing_data"
          ? "rounded-md bg-warning-soft px-1.5 py-0.5 font-mono text-[11px] font-semibold text-foreground/80"
          : "font-mono text-[11px] font-medium text-muted-foreground";

  const permStatus = vaccine.pharmacy_permission.status;
  const permPill =
    permStatus === "allowed"
      ? "bg-success-soft text-success"
      : permStatus === "follow_up_only"
        ? "bg-warning-soft text-foreground/85"
        : "bg-danger-soft text-destructive";
  const PermissionIcon =
    permStatus === "doctor_needed"
      ? Stethoscope
      : permStatus === "not_allowed"
        ? Ban
        : BookOpenCheck;

  const selfPay = isExplicitlySelfPay(
    vaccine.insurance_okp_2027.text,
    vaccine.insurance_okp_2027.covered_without_rx,
  );
  const sourceRef =
    vaccine.decision.code === "unknown_missing_data" && vaccine.decision.booklet_check_hint
      ? formatSourceReference(vaccine.decision.booklet_check_hint, lang)
      : null;
  const rawExplanation = compactSourceText(vaccine.patient_explainer, lang);
  const explanation = sourceRef ? stripTrailingSourceNote(rawExplanation) : rawExplanation;

  return (
    <div
      className={cn(
        "break-inside-avoid overflow-hidden rounded-2xl border p-4 transition-shadow sm:p-5 print:p-4",
        "shadow-[0_1px_3px_rgba(15,23,42,0.04),0_6px_18px_-12px_rgba(15,23,42,0.12)] print:shadow-none",
        cardBorder,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", iconTile)}>
          {isAction ? (
            <Syringe className="size-4" />
          ) : isUnknown ? (
            <HelpCircle className="size-4" />
          ) : (
            <ShieldCheck className="size-4" />
          )}
        </span>
        <span
          className={cn(
            "inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
            statusPill,
          )}
        >
          {statusLabel}
        </span>
      </div>

      <h2
        className={cn(
          "mt-3 text-[17px] font-semibold leading-snug tracking-tight break-words",
          isAction ? "text-primary" : "text-foreground",
        )}
      >
        {vaccine.name}
      </h2>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span className="font-medium text-muted-foreground">
          {pt.nextDue}
          {colon(lang)}
        </span>
        <span className={nextDuePill}>{vaccine.decision.next_due_label}</span>
      </div>

      <p className="mt-3 whitespace-pre-line break-words text-sm leading-relaxed text-foreground/85">
        {explanation}
      </p>

      {isActionableOrScheduled && (
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium",
              permPill,
            )}
          >
            <PermissionIcon className="size-3 shrink-0" />
            <span>{vaccine.pharmacy_permission.label}</span>
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium",
              vaccine.insurance_okp_2027.covered_without_rx
                ? "bg-success-soft text-success"
                : selfPay
                  ? "bg-warning-soft text-foreground/85"
                  : "bg-secondary text-muted-foreground",
            )}
          >
            {vaccine.insurance_okp_2027.covered_without_rx && (
              <CheckCircle2 className="size-3 shrink-0" />
            )}
            <span>
              {vaccine.insurance_okp_2027.covered_without_rx
                ? pt.okpCoveredShort
                : selfPay
                  ? pt.selfPay
                  : pt.okpNotConfirmedShort}
            </span>
          </span>
        </div>
      )}

      {scheduledDate && (
        <div className="no-print mt-3 border-t border-border/60 pt-2.5">
          <button
            type="button"
            onClick={() => {
              const item = [{ id: vaccine.id, name: vaccine.name, nextDueDate: scheduledDate, canton }];
              const ics = buildCalendarIcs(item, lang, referenceDate);
              if (ics) downloadIcsFile(ics, calendarFilename(item, lang, referenceDate));
            }}
            className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-border/80 bg-card px-2.5 py-1.5 text-xs font-medium text-foreground/85 transition-colors hover:border-primary/40 hover:bg-accent hover:text-accent-foreground sm:w-auto sm:justify-start sm:py-1"
          >
            <CalendarPlus className="size-3.5 shrink-0" />
            <span>{pt.addToCalendar}</span>
          </button>
        </div>
      )}

      {sourceRef && (
        <div className="mt-3 flex items-center gap-1.5 border-t border-border/60 pt-2.5 text-[11px] text-muted-foreground">
          <span className="shrink-0 font-medium">
            {pt.openSource}
            {colon(lang)}
          </span>
          {sourceRef.url ? (
            <a
              href={sourceRef.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-w-0 items-center gap-1 underline decoration-border underline-offset-2 transition-colors hover:text-primary"
            >
              <span className="truncate">{sourceRef.label}</span>
              <ExternalLink className="size-3 shrink-0 no-print" />
            </a>
          ) : (
            <span className="min-w-0 break-words">{sourceRef.label}</span>
          )}
        </div>
      )}
    </div>
  );
}

export function PatientExplainer() {
  const { t, evaluation, evaluationPending, payload, setView } = useSession();
  const lang = evaluation?.language ?? payload.session_context.app_language;
  const canton = evaluation?.patient_summary.canton ?? payload.session_context.pharmacy_canton;
  const referenceDate = payload.session_context.reference_date;
  const reportTitle = patientReportFilename(lang, canton, referenceDate);

  // Keep document title & lang synchronized for both "Print summary" and Ctrl+P Save-as-PDF filenames.
  useEffect(() => {
    if (!evaluation) return;
    const prevLang = document.documentElement.lang;
    const prevTitle = document.title;
    document.documentElement.lang = lang;
    document.title = reportTitle;
    return () => {
      document.documentElement.lang = prevLang;
      document.title = prevTitle;
    };
  }, [evaluation, lang, reportTitle]);

  if (!evaluation) return null;
  const pt = DICTS[lang];
  const patient = evaluation.patient_summary;

  const sortedVaccines = [...evaluation.vaccines].sort(
    (a, b) => patientCardPriority(a) - patientCardPriority(b),
  );
  const actionCount = sortedVaccines.filter((v) => STATUS_PRIORITY[v.status] === 0).length;
  const clarifyCount = sortedVaccines.filter((v) => STATUS_PRIORITY[v.status] === 1).length;
  const okCount = sortedVaccines.filter((v) => STATUS_PRIORITY[v.status] === 2).length;

  const reminderItems = scheduledReminderItems(sortedVaccines, patient.canton);

  const handlePrint = () => {
    document.documentElement.lang = lang;
    document.title = reportTitle;
    window.print();
  };

  const handleDownloadAllReminders = () => {
    const ics = buildCalendarIcs(reminderItems, lang, referenceDate);
    if (ics) downloadIcsFile(ics, calendarFilename(reminderItems, lang, referenceDate));
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4 py-2 sm:space-y-5 sm:py-4 print:max-w-none print:space-y-0 print:py-0">
      <div className="no-print flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button variant="ghost" className="self-start -ml-2 sm:ml-0" onClick={() => setView("verdict")}>
          <ArrowLeft /> {t.back}
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          {reminderItems.length > 1 && (
            <Button
              variant="outline"
              disabled={evaluationPending}
              onClick={handleDownloadAllReminders}
              className="flex-1 sm:flex-none"
            >
              <CalendarPlus /> {pt.downloadAllReminders}
            </Button>
          )}
          <Button
            variant="outline"
            disabled={evaluationPending}
            onClick={handlePrint}
            className="flex-1 sm:flex-none"
          >
            {evaluationPending ? <Loader2 className="animate-spin" /> : <Printer />} {t.print}
          </Button>
        </div>
      </div>
      <article
        lang={lang}
        className="rounded-2xl border bg-background/60 p-4 shadow-panel sm:p-8 print:rounded-none print:border-0 print:bg-card print:p-0 print:shadow-none"
      >
        <header className="flex flex-col gap-3.5 border-b pb-4 sm:flex-row sm:items-start sm:justify-between sm:gap-4 sm:pb-5 print:flex-row print:items-start print:justify-between print:pb-4">
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">
              {pt.patientReportTitle}
            </p>
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{pt.appName}</h1>
              <span lang="en" className="text-xs font-medium text-muted-foreground">
                {pt.tagline}
              </span>
            </div>
            <p className="text-sm text-muted-foreground">{pt.patientReportSubtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs sm:shrink-0 sm:gap-2 print:shrink-0 print:flex-nowrap">
            <span className="rounded-full border bg-card px-2.5 py-1 font-mono text-muted-foreground">
              {formatSwissDate(referenceDate)}
            </span>
            {patient.age !== null && (
              <span className="rounded-full border bg-card px-2.5 py-1">
                {pt.age}
                {colon(lang)} <span className="font-mono font-semibold">{patient.age}</span>{" "}
                {pt.years}
              </span>
            )}
            {patient.canton && (
              <span className="rounded-full border bg-card px-2.5 py-1 font-mono font-semibold">
                {patient.canton}
              </span>
            )}
          </div>
        </header>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {actionCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground">
              <Syringe className="size-3.5" />
              {actionCount} · {analysisStatusLabel(lang, "action_needed")}
            </span>
          )}
          {clarifyCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/35 bg-warning-soft px-3 py-1 text-xs font-semibold text-foreground/85">
              <HelpCircle className="size-3.5 text-warning" />
              {clarifyCount} · {analysisStatusLabel(lang, "unknown")}
            </span>
          )}
          {okCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-success/20 bg-success-soft px-3 py-1 text-xs font-semibold text-success">
              <ShieldCheck className="size-3.5" />
              {okCount} · {analysisStatusLabel(lang, "ok")}
            </span>
          )}
        </div>

        <MasonryGrid
          items={sortedVaccines}
          getKey={(vaccine) => vaccine.id}
          estimateHeight={(vaccine) => estimatePatientCardHeight(vaccine, lang)}
          twoColQuery="(min-width: 768px), print"
          className="mt-5 gap-4 print:mt-4 print:gap-3"
          columnClassName="gap-4 print:gap-3"
          renderItem={(vaccine) => (
            <PatientVaccineCard
              vaccine={vaccine}
              lang={lang}
              canton={patient.canton}
              referenceDate={referenceDate}
            />
          )}
        />

        <CoadministrationTable analysis={evaluation} />

        <p className="mt-6 border-t pt-4 text-xs leading-relaxed text-muted-foreground print:mt-4 print:pt-3">
          {pt.patientReportFooter}
        </p>
      </article>
    </div>
  );
}
