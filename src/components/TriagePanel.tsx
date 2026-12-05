"use client";

import { REQUIRED_VACCINES } from "@/types/analysis";

import { useState } from "react";
import { AlertTriangle, Check, ChevronsUpDown, Loader2, ScanSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useSession } from "@/state/useSessionStore";
import { CANTONS, CANTON_CODES } from "@/lib/cantons";
import { LANGS, VACCINE_NAMES, fmt } from "@/lib/i18n";
import { canEvaluate, getBlockers } from "@/lib/review";
import {
  CORE_VACCINES,
  type HistoryStatus,
  type Lang,
  type TriageBoolField,
  type TriState as TriValue,
} from "@/types/contract";
import { cn } from "@/lib/utils";

const TRISTATE_QUESTIONS = [
  "is_pregnant",
  "is_immunocompromised",
  "has_autoimmune_disease",
  "has_chronic_condition",
  "has_severe_vaccine_allergy",
  "has_acute_severe_illness",
  "is_post_exposure",
  "lives_or_visits_fsme_risk_area",
  "close_contact_infant_under_6m",
] as const satisfies readonly Exclude<
  TriageBoolField,
  "has_medical_prescription" | "has_confirmed_covid19_infection_last_six_months"
>[];

const QUESTIONS: Exclude<TriageBoolField, "has_confirmed_covid19_infection_last_six_months">[] = [
  ...TRISTATE_QUESTIONS,
  "has_medical_prescription",
];
const ALL_NOT_ASKED_PATCH = Object.fromEntries(
  TRISTATE_QUESTIONS.map((q) => [q, null]),
) as Record<(typeof TRISTATE_QUESTIONS)[number], null>;
const ALL_NO_PATCH = Object.fromEntries(
  TRISTATE_QUESTIONS.map((q) => [q, false]),
) as Record<(typeof TRISTATE_QUESTIONS)[number], false>;
const RISKS = ["diabetes", "heart", "lung", "kidney", "liver", "asplenia", "cancer"] as const;
const RISK_LABEL: Record<(typeof RISKS)[number], Record<Lang, string>> = {
  diabetes: { de: "Diabetes", fr: "Diabète", en: "Diabetes", it: "Diabete" },
  heart: { de: "Herz", fr: "Cœur", en: "Heart", it: "Cuore" },
  lung: { de: "Lunge", fr: "Poumons", en: "Lung", it: "Polmoni" },
  kidney: { de: "Niere", fr: "Reins", en: "Kidney", it: "Reni" },
  liver: { de: "Leber", fr: "Foie", en: "Liver", it: "Fegato" },
  asplenia: { de: "Asplenie", fr: "Asplénie", en: "Asplenia", it: "Asplenia" },
  cancer: { de: "Krebs", fr: "Cancer", en: "Cancer", it: "Cancro" },
};

export function TriState({
  value,
  onChange,
  allowNull = true,
  label,
}: {
  value: TriValue;
  onChange: (v: TriValue) => void;
  allowNull?: boolean;
  label: string;
}) {
  const { t } = useSession();
  const opts: { v: TriValue; l: string }[] = [
    ...(allowNull ? [{ v: null, l: t.notAsked }] : []),
    { v: false, l: t.no },
    { v: true, l: t.yes },
  ];
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex shrink-0 rounded-md border bg-card p-0.5"
    >
      {opts.map((o) => (
        <button
          key={String(o.v)}
          role="radio"
          aria-checked={value === o.v}
          onClick={() => onChange(o.v)}
          className={cn(
            "rounded px-2 py-1 text-xs font-medium transition-colors",
            value === o.v
              ? o.v === true
                ? "bg-primary text-primary-foreground"
                : o.v === false
                  ? "bg-ink text-ink-foreground"
                  : "bg-secondary text-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.l}
        </button>
      ))}
    </div>
  );
}

function CantonPicker({
  value,
  inferred,
  onChange,
}: {
  value: string;
  inferred: string | null;
  onChange: (v: string) => void;
}) {
  const { t } = useSession();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            role="combobox"
            aria-expanded={open}
            aria-label={t.canton}
            className={cn(
              "flex h-9 w-full items-center justify-between rounded-md border bg-card px-3 text-sm shadow-xs transition-all hover:border-foreground/30",
              !value && "border-primary",
            )}
          >
            <span className="truncate">
              {value ? (
                <>
                  <span className="font-mono">{value}</span> · {CANTONS[value]?.name}{" "}
                  {value === inferred && "📍"}
                </>
              ) : (
                "—"
              )}
            </span>
            <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-64 p-0" align="start">
          <Command filter={(v, s) => (v.toLowerCase().includes(s.toLowerCase()) ? 1 : 0)}>
            <CommandInput placeholder={t.cantonSearch} />
            <CommandList>
              <CommandEmpty>{t.cantonNoMatch}</CommandEmpty>
              <CommandGroup>
                {CANTON_CODES.map((c) => (
                  <CommandItem
                    key={c}
                    value={`${c} ${CANTONS[c]?.name}`}
                    onSelect={() => {
                      onChange(c);
                      setOpen(false);
                    }}
                  >
                    <Check className={cn("size-4", value === c ? "opacity-100" : "opacity-0")} />
                    <span className="font-mono">{c}</span> · {CANTONS[c]?.name}{" "}
                    {c === inferred && "📍"}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {inferred && <p className="text-[11px] text-muted-foreground">{t.cantonFromZip}</p>}
    </>
  );
}

export function TriagePanel() {
  const { t, appLang, payload, setPayload, birthInput, runEvaluation, evaluationPending, evaluationError, extractionPending } = useSession();
  const ctx = payload.session_context;
  const tri = payload.pharmacist_triage;
  const b = getBlockers(payload, birthInput);
  const ok = canEvaluate(b);
  const setCtx = (patch: Partial<typeof ctx>) =>
    setPayload((p) => ({ ...p, session_context: { ...p.session_context, ...patch } }));
  const setTri = (patch: Partial<typeof tri>) =>
    setPayload((p) => ({ ...p, pharmacist_triage: { ...p.pharmacist_triage, ...patch } }));
  const inferred = payload.patient_extracted.inferred_canton_from_zip;
  const allNotAsked =
    TRISTATE_QUESTIONS.every((q) => tri[q] === null) &&
    tri.risk_conditions.length === 0 &&
    (tri.has_confirmed_covid19_infection_last_six_months ?? null) === null;
  const allNo =
    TRISTATE_QUESTIONS.every((q) => tri[q] === false) &&
    tri.has_medical_prescription === false &&
    tri.risk_conditions.length === 0;
  const setAllNotAsked = () =>
    setTri({
      ...ALL_NOT_ASKED_PATCH,
      has_confirmed_covid19_infection_last_six_months: undefined,
      risk_conditions: [],
    });
  const setAllNo = () =>
    setTri({
      ...ALL_NO_PATCH,
      has_medical_prescription: false,
      risk_conditions: [],
    });

  const msgs = [
    b.noCanton && t.b_canton,
    b.birthDateInvalid && t.b_birth,
    b.birthDateUnconfirmed && t.b_birthConfirm,
    b.rows.length > 0 && fmt(b.rows.length === 1 ? t.b_rows : t.b_rows_many, { n: b.rows.length }),
  ].filter(Boolean) as string[];

  return (
    <section className="space-y-4 rounded-lg border bg-card p-4 shadow-panel">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">{t.canton} *</label>
          <CantonPicker
            value={ctx.pharmacy_canton}
            inferred={inferred}
            onChange={(v) => setCtx({ pharmacy_canton: v })}
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">{t.patientLanguage}</label>
          <div className="flex rounded-md border p-0.5">
            {LANGS.map((l) => (
              <button
                key={l}
                onClick={() => setCtx({ app_language: l, patient_language: l })}
                className={cn(
                  "flex-1 rounded px-2 py-1.5 text-xs font-semibold uppercase",
                  ctx.patient_language === l
                    ? "bg-ink text-ink-foreground"
                    : "text-muted-foreground",
                )}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1 lg:col-span-2">
          <label className="text-xs font-medium text-muted-foreground">{t.history}</label>
          <div className="flex rounded-md border p-0.5">
            {(["from_booklet", "partial_booklet", "unknown_no_booklet"] as HistoryStatus[]).map(
              (h) => (
                <button
                  key={h}
                  onClick={() => setTri({ history_status: h })}
                  className={cn(
                    "flex-1 rounded px-2 py-1.5 text-xs font-medium",
                    tri.history_status === h
                      ? "bg-ink text-ink-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  {t[`hist_${h}`]}
                </button>
              ),
            )}
          </div>
        </div>
      </div>
      {tri.history_status === "unknown_no_booklet" && (
        <p className="flex items-center gap-2 rounded-md bg-warning-soft p-2 text-xs text-foreground">
          <AlertTriangle className="size-4 text-warning" /> {t.noBookletWarning}
        </p>
      )}

      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t.triage}
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-xs"
              disabled={allNotAsked}
              onClick={setAllNotAsked}
            >
              {t.allNotAsked}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-xs"
              disabled={allNo}
              onClick={setAllNo}
            >
              {t.allNo}
            </Button>
          </div>
        </div>
        <div className="grid gap-x-6 gap-y-1.5 md:grid-cols-2">
          {QUESTIONS.map((q) => (
            <div
              key={q}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-dashed py-1"
            >
              <span className={cn("min-w-0 text-sm", tri[q] === null && "text-muted-foreground")}>
                {t[`q_${q}`]}
              </span>
              {q === "has_medical_prescription" ? (
                <TriState
                  label={t[`q_${q}`]}
                  value={tri.has_medical_prescription}
                  allowNull={false}
                  onChange={(v) => setTri({ has_medical_prescription: v === true })}
                />
              ) : (
                <TriState label={t[`q_${q}`]} value={tri[q]} onChange={(v) => setTri({ [q]: v })} />
              )}
            </div>
          ))}
        </div>
        {tri.has_chronic_condition === true && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground">{t.riskConditions}:</span>
            {RISKS.map((r) => {
              const on = tri.risk_conditions.includes(r);
              return (
                <button
                  key={r}
                  onClick={() =>
                    setTri({
                      risk_conditions: on
                        ? tri.risk_conditions.filter((x) => x !== r)
                        : [...tri.risk_conditions, r],
                    })
                  }
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-xs",
                    on ? "border-primary bg-accent text-accent-foreground" : "text-muted-foreground",
                  )}
                >
                  {RISK_LABEL[r][appLang]}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t.requested}
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {CORE_VACCINES.map((k) => {
            const mandatory = REQUIRED_VACCINES.includes(k);
            const on = mandatory || ctx.requested_vaccines.includes(k);
            return (
              <button
                key={k}
                disabled={mandatory}
                onClick={() =>
                  setCtx({
                    requested_vaccines: on
                      ? ctx.requested_vaccines.filter((x) => x !== k)
                      : CORE_VACCINES.filter((x) => x === k || ctx.requested_vaccines.includes(x)),
                  })
                }
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs",
                  on ? "border-ink bg-ink text-ink-foreground" : "text-muted-foreground",
                )}
              >
                {VACCINE_NAMES[k][appLang]}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 text-xs text-muted-foreground">
          {evaluationError && <p role="alert" className="text-danger">{t[`api_${evaluationError}`]}</p>}
          {msgs.length > 0 && (
            <>
              <span className="font-medium text-foreground">{t.blockers}</span> {msgs.join(" · ")}
            </>
          )}
        </div>
        <Button
          size="lg"
          disabled={!ok || evaluationPending || extractionPending || ctx.requested_vaccines.length === 0}
          onClick={() => void runEvaluation()}
          className="shrink-0"
        >
          {evaluationPending ? <Loader2 className="animate-spin" /> : <ScanSearch />}{" "}
          {evaluationPending ? t.evaluating : t.evaluate}
        </Button>
      </div>
    </section>
  );
}
