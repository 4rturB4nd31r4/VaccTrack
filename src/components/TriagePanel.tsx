"use client";

import { useState } from "react";
import { AlertTriangle, ArrowLeft, Check, ChevronsUpDown, Loader2, ScanSearch } from "lucide-react";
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
import { ageOn, formatSwissDate, parseSwissDate } from "@/lib/dates";
import { VACCINE_NAMES, fmt } from "@/lib/i18n";
import { canEvaluate, getBlockers, inferHistoryStatus } from "@/lib/review";
import { CANTON_ANCHOR_ID } from "@/lib/session";
import { getVisibleTriageGroups } from "@/lib/triageRules";
import {
  CORE_VACCINES,
  type Lang,
  type TriState as TriValue,
} from "@/types/contract";
import { cn } from "@/lib/utils";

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
          type="button"
          key={String(o.v)}
          role="radio"
          aria-checked={value === o.v}
          onClick={() => onChange(o.v)}
          className={cn(
            "cursor-pointer rounded px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-2 sm:py-1",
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
  const { t, payload, hoveredId, setHoveredId, clearHover, selectedId, select } = useSession();
  const [open, setOpen] = useState(false);
  const hasCantonRegion = Boolean(inferred && payload.patient_extracted.inferred_canton_region);
  const isInferredSelected = Boolean(hasCantonRegion && value === inferred);
  const activeId = hoveredId ?? selectedId;
  const isActive = isInferredSelected && activeId === CANTON_ANCHOR_ID;

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (!nextOpen) clearHover(CANTON_ANCHOR_ID);
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            role="combobox"
            aria-expanded={open}
            aria-label={t.canton}
            data-selectable-id={isInferredSelected ? CANTON_ANCHOR_ID : undefined}
            data-hover-id={isInferredSelected ? CANTON_ANCHOR_ID : undefined}
            onMouseEnter={() => {
              if (isInferredSelected) setHoveredId(CANTON_ANCHOR_ID);
            }}
            onMouseLeave={() => clearHover(CANTON_ANCHOR_ID)}
            onPointerLeave={() => clearHover(CANTON_ANCHOR_ID)}
            onClick={() => {
              if (isInferredSelected) select(CANTON_ANCHOR_ID, "panel");
            }}
            className={cn(
              "flex h-9 w-full cursor-pointer items-center justify-between rounded-md border bg-card px-3 text-sm shadow-xs transition-all hover:border-foreground/30",
              !value && "border-primary",
              isActive && "border-info bg-info-soft ring-2 ring-info/30",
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
        <PopoverContent
          className="w-[min(18rem,calc(100vw-2rem))] p-0"
          align="start"
          data-keep-selection={hasCantonRegion ? "true" : undefined}
        >
          <Command filter={(v, s) => (v.toLowerCase().includes(s.toLowerCase()) ? 1 : 0)}>
            <CommandInput placeholder={t.cantonSearch} />
            <CommandList>
              <CommandEmpty>{t.cantonNoMatch}</CommandEmpty>
              <CommandGroup>
                {CANTON_CODES.map((c) => {
                  const isInferredOption = Boolean(hasCantonRegion && c === inferred);
                  return (
                    <CommandItem
                      key={c}
                      value={`${c} ${CANTONS[c]?.name}`}
                      data-hover-id={isInferredOption ? CANTON_ANCHOR_ID : undefined}
                      onMouseEnter={
                        isInferredOption ? () => setHoveredId(CANTON_ANCHOR_ID) : undefined
                      }
                      onMouseLeave={
                        isInferredOption ? () => clearHover(CANTON_ANCHOR_ID) : undefined
                      }
                      onPointerLeave={
                        isInferredOption ? () => clearHover(CANTON_ANCHOR_ID) : undefined
                      }
                      onSelect={() => {
                        onChange(c);
                        setOpen(false);
                        if (isInferredOption) {
                          select(CANTON_ANCHOR_ID, "panel");
                        } else {
                          if (selectedId === CANTON_ANCHOR_ID) select(null);
                          clearHover(CANTON_ANCHOR_ID);
                        }
                      }}
                    >
                      <Check className={cn("size-4", value === c ? "opacity-100" : "opacity-0")} />
                      <span className="font-mono">{c}</span> · {CANTONS[c]?.name}{" "}
                      {c === inferred && "📍"}
                    </CommandItem>
                  );
                })}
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
  const {
    t,
    appLang,
    payload,
    setPayload,
    birthInput,
    runEvaluation,
    evaluationPending,
    evaluationError,
    extractionPending,
    setView,
  } = useSession();
  const ctx = payload.session_context;
  const tri = payload.pharmacist_triage;
  const b = getBlockers(payload, birthInput);
  const ok = canEvaluate(b);
  const setCtx = (patch: Partial<typeof ctx>) =>
    setPayload((p) => ({ ...p, session_context: { ...p.session_context, ...patch } }));
  const setTri = (patch: Partial<typeof tri>) =>
    setPayload((p) => ({ ...p, pharmacist_triage: { ...p.pharmacist_triage, ...patch } }));
  const inferred = payload.patient_extracted.inferred_canton_from_zip;
  const inferredHistory = inferHistoryStatus(payload);
  const birthIso = payload.patient_extracted.birth_date.value;
  const patientAge =
    birthIso &&
    parseSwissDate(formatSwissDate(birthIso)) === birthIso &&
    birthIso <= ctx.reference_date
      ? ageOn(birthIso, ctx.reference_date)
      : null;
  const { groups, visibleTriStateFields, hiddenCount } = getVisibleTriageGroups({
    age: patientAge,
    canton: ctx.pharmacy_canton,
    requestedVaccines: ctx.requested_vaccines,
    triage: tri,
  });
  const allNotAsked =
    visibleTriStateFields.every((q) => (tri[q] ?? null) === null) &&
    tri.risk_conditions.length === 0;
  const allNo =
    visibleTriStateFields.every((q) => tri[q] === false) &&
    tri.has_medical_prescription === false &&
    tri.risk_conditions.length === 0;
  const setAllNotAsked = () =>
    setTri({
      ...Object.fromEntries(visibleTriStateFields.map((q) => [q, null])),
      risk_conditions: [],
    });
  const setAllNo = () =>
    setTri({
      ...Object.fromEntries(visibleTriStateFields.map((q) => [q, false])),
      has_medical_prescription: false,
      risk_conditions: [],
    });

  const msgs = [
    b.noCanton && t.b_canton,
    b.noVaccines && t.b_vaccines,
    b.birthDateInvalid && t.b_birth,
    b.birthDateUnconfirmed && t.b_birthConfirm,
    b.allergiesMalformed && t.b_allergies,
    b.remarksMalformed && t.b_remarks,
    b.incompleteManualRows.length > 0 &&
      fmt(b.incompleteManualRows.length === 1 ? t.b_manualRows : t.b_manualRows_many, {
        n: b.incompleteManualRows.length,
      }),
    b.invalidRows.length > 0 &&
      fmt(b.invalidRows.length === 1 ? t.b_invalidRows : t.b_invalidRows_many, {
        n: b.invalidRows.length,
      }),
    b.rows.length > 0 && fmt(b.rows.length === 1 ? t.b_rows : t.b_rows_many, { n: b.rows.length }),
  ].filter(Boolean) as string[];

  return (
    <section className="space-y-4 rounded-lg border bg-card p-3.5 shadow-panel sm:p-4">
      <div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-2"
          onClick={() => setView("review")}
        >
          <ArrowLeft /> {t.backToExtraction}
        </Button>
      </div>
      <div className="max-w-sm space-y-1">
        <label className="text-xs font-medium text-muted-foreground">{t.canton} *</label>
        <CantonPicker
          value={ctx.pharmacy_canton}
          inferred={inferred}
          onChange={(v) => setCtx({ pharmacy_canton: v })}
        />
      </div>
      {inferredHistory === "unknown_no_booklet" && (
        <p className="flex items-center gap-2 rounded-md bg-warning-soft p-2 text-xs text-foreground">
          <AlertTriangle className="size-4 shrink-0 text-warning" /> {t.noBookletWarning}
        </p>
      )}

      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t.requested}
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {CORE_VACCINES.map((k) => {
            const on = ctx.requested_vaccines.includes(k);
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setCtx({
                    requested_vaccines: on
                      ? ctx.requested_vaccines.filter((x) => x !== k)
                      : CORE_VACCINES.filter((x) => x === k || ctx.requested_vaccines.includes(x)),
                  })
                }
                className={cn(
                  "cursor-pointer rounded-full border px-2.5 py-1 text-xs transition-colors",
                  on
                    ? "border-ink bg-ink text-ink-foreground hover:bg-ink/90"
                    : "text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                )}
              >
                {VACCINE_NAMES[k][appLang]}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t.triage}
            </h3>
            {hiddenCount > 0 && (
              <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground">
                {fmt(hiddenCount === 1 ? t.triageHiddenOne : t.triageHiddenMany, { n: hiddenCount })}
              </span>
            )}
          </div>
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
        <div className="space-y-3.5">
          {groups.map((group) => (
            <div key={group.id} data-triage-group={group.id} className="space-y-1.5">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/85">
                {t[`triageGroup_${group.id}`]}
              </h4>
              <div className="grid gap-x-6 gap-y-1 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                {group.fields.map((q) => (
                  <div
                    key={q}
                    className="flex flex-col gap-1.5 border-b border-dashed py-2 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-2 sm:py-1.5"
                  >
                    <span className={cn("min-w-0 text-sm leading-snug", tri[q] === null && "text-muted-foreground")}>
                      {t[`q_${q}`]}
                    </span>
                    <div className="self-start sm:self-center">
                      {q === "has_medical_prescription" ? (
                        <TriState
                          label={t[`q_${q}`]}
                          value={tri.has_medical_prescription}
                          allowNull={false}
                          onChange={(v) => setTri({ has_medical_prescription: v === true })}
                        />
                      ) : (
                        <TriState
                          label={t[`q_${q}`]}
                          value={tri[q] ?? null}
                          onChange={(v) => setTri({ [q]: v })}
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {group.id === "vaccine" && tri.has_chronic_condition === true && (
                <div className="pt-1 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">{t.riskConditions}:</span>
                  {RISKS.map((r) => {
                    const on = tri.risk_conditions.includes(r);
                    return (
                      <button
                        type="button"
                        key={r}
                        onClick={() =>
                          setTri({
                            risk_conditions: on
                              ? tri.risk_conditions.filter((x) => x !== r)
                              : [...tri.risk_conditions, r],
                          })
                        }
                        className={cn(
                          "cursor-pointer rounded-full border px-2.5 py-0.5 text-xs transition-colors",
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
          ))}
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
          disabled={!ok || evaluationPending || extractionPending}
          onClick={() => void runEvaluation()}
          className="w-full shrink-0 sm:w-auto"
        >
          {evaluationPending ? <Loader2 className="animate-spin" /> : <ScanSearch />}{" "}
          {evaluationPending ? t.evaluating : t.evaluate}
        </Button>
      </div>
    </section>
  );
}
