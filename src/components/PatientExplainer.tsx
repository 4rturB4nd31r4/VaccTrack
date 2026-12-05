"use client";

import {
  ArrowLeft,
  Ban,
  BookOpenCheck,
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
import { MasonryGrid } from "@/components/MasonryGrid";
import { useSession } from "@/state/useSessionStore";
import { DICTS } from "@/lib/i18n";
import { analysisStatusLabel, analysisText } from "@/lib/analysis-copy";
import { formatSwissDate } from "@/lib/dates";
import { compactSourceText, formatSourceReference } from "@/lib/sourceLinks";
import type { AnalysisStatus, AnalysisVaccine } from "@/types/analysis";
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

function PatientVaccineCard({ vaccine, lang }: { vaccine: AnalysisVaccine; lang: keyof typeof DICTS }) {
  const pt = DICTS[lang];
  const isAction =
    vaccine.status === "action_needed" ||
    vaccine.status === "booster_due" ||
    vaccine.status === "catch_up_needed";
  const isUnknown = vaccine.status === "unknown" || vaccine.status === "info_missing";

  const cardBorder = isAction
    ? "border-primary/25 bg-card"
    : isUnknown
      ? "border-warning/35 bg-card"
      : "border-border/85 bg-card";

  const iconTile = isAction
    ? "bg-primary text-primary-foreground shadow-xs"
    : isUnknown
      ? "bg-warning-soft text-warning"
      : "bg-success-soft text-success";

  const statusPill = isAction
    ? "border-primary/20 bg-accent text-accent-foreground"
    : isUnknown
      ? "border-warning/35 bg-warning-soft text-foreground/85"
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

  const explanation = compactSourceText(vaccine.patient_explainer, lang);
  const sourceRef =
    vaccine.decision.code === "unknown_missing_data" && vaccine.decision.booklet_check_hint
      ? formatSourceReference(vaccine.decision.booklet_check_hint, lang)
      : null;

  return (
    <div
      className={cn(
        "break-inside-avoid overflow-hidden rounded-2xl border p-5 transition-shadow",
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
          {analysisStatusLabel(lang, vaccine.status)}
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
        <span className="font-medium text-muted-foreground">{pt.nextDue}:</span>
        <span className={nextDuePill}>{vaccine.decision.next_due_label}</span>
      </div>

      <p className="mt-3 whitespace-pre-line break-words text-sm leading-relaxed text-foreground/85">
        {explanation}
      </p>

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
              : "bg-secondary text-muted-foreground",
          )}
        >
          {vaccine.insurance_okp_2027.covered_without_rx && (
            <CheckCircle2 className="size-3 shrink-0" />
          )}
          <span>
            {vaccine.insurance_okp_2027.covered_without_rx
              ? pt.okpCoveredShort
              : pt.okpNotConfirmedShort}
          </span>
        </span>
      </div>

      {sourceRef && (
        <div className="mt-3 flex items-center gap-1.5 border-t border-border/60 pt-2.5 text-[11px] text-muted-foreground">
          <span className="shrink-0 font-medium">{pt.openSource}:</span>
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
  if (!evaluation) return null;
  const lang = evaluation.language;
  const pt = DICTS[lang];
  const patient = evaluation.patient_summary;

  const sortedVaccines = [...evaluation.vaccines].sort(
    (a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status],
  );
  const actionCount = sortedVaccines.filter((v) => STATUS_PRIORITY[v.status] === 0).length;
  const clarifyCount = sortedVaccines.filter((v) => STATUS_PRIORITY[v.status] === 1).length;
  const okCount = sortedVaccines.filter((v) => STATUS_PRIORITY[v.status] === 2).length;

  const handlePrint = () => {
    const prevLang = document.documentElement.lang;
    const prevTitle = document.title;
    document.documentElement.lang = lang;
    document.title = pt.appName;
    let restored = false;
    const restore = () => {
      if (restored) return;
      restored = true;
      document.documentElement.lang = prevLang;
      document.title = prevTitle;
    };
    window.addEventListener("afterprint", restore, { once: true });
    try {
      window.print();
    } finally {
      window.setTimeout(restore, 0);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 py-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" onClick={() => setView("verdict")}>
          <ArrowLeft /> {t.back}
        </Button>
        <Button variant="outline" disabled={evaluationPending} onClick={handlePrint}>
          {evaluationPending ? <Loader2 className="animate-spin" /> : <Printer />} {t.print}
        </Button>
      </div>
      <article
        lang={lang}
        className="rounded-2xl border bg-background/60 p-6 shadow-panel sm:p-8 print:border-0 print:bg-card print:p-0 print:shadow-none"
      >
        <header className="flex flex-col gap-4 border-b pb-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">
              {pt.patientReportTitle}
            </p>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{pt.appName}</h1>
            <p className="text-sm text-muted-foreground">{pt.patientReportSubtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full border bg-card px-2.5 py-1 font-mono text-muted-foreground">
              {formatSwissDate(payload.session_context.reference_date)}
            </span>
            {patient.age !== null && (
              <span className="rounded-full border bg-card px-2.5 py-1">
                {pt.age}: <span className="font-mono font-semibold">{patient.age}</span> {pt.years}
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

        <div className="mt-5">
          <MasonryGrid
            items={sortedVaccines}
            getKey={(vaccine) => vaccine.id}
            renderItem={(vaccine) => <PatientVaccineCard vaccine={vaccine} lang={lang} />}
            twoColQuery="(min-width: 768px)"
          />
        </div>

        <p className="mt-6 border-t pt-4 text-xs leading-relaxed text-muted-foreground">
          {analysisText(lang, "neutralNote")}
        </p>
      </article>
    </div>
  );
}
