"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Check,
  CheckCheck,
  EyeOff,
  Lock,
  Merge,
  Plus,
  RotateCcw,
  Stamp,
  Tag,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useSession } from "@/state/useSessionStore";
import type { ExtractedField, VaccinationEntry } from "@/types/contract";
import {
  applyDateInferenceConfidence,
  formatNormalizedDate,
  formatSwissDate,
  isTwoDigitYearRaw,
  maskSwissDate,
  parseRawDate,
  parseSwissDate,
} from "@/lib/dates";
import { Textarea } from "@/components/ui/textarea";
import { READ_LABELS, fmt } from "@/lib/i18n";
import { OCR_COPY } from "@/lib/ocrCopy";
import {
  canConfirmAllEntries,
  canMarkAsOtherVaccine,
  canProceedToTriage,
  confirmAllEntries,
  getBlockers,
  hasIncompleteManualRow,
  isAntigenSelectionValid,
  isManualDraft,
  isRowConfirmable,
  isRowInvalid,
  isValidCommaList,
  rowBlocks,
} from "@/lib/review";
import { OTHER_VACCINE_ANTIGEN, isOtherVaccineSelection } from "@/lib/clinicalNotes";
import { createManualRow } from "@/lib/session";
import { inferAntigensFromLabel, possibleAntigensForLabel } from "@/lib/vaccineMap";
import { cn } from "@/lib/utils";

const pct = (c: number) => `${Math.round(c * 100)}%`;

function PatientField({
  label,
  f,
  value,
  onChange,
  placeholder,
  error,
  multiline,
}: {
  label: string;
  f: ExtractedField;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  error?: string | null;
  multiline?: boolean;
}) {
  const { t, hoveredId, setHoveredId, clearHover, select, selectedId, setPayload } = useSession();
  const flagged = f.needs_review && !f.verified_by_pharmacist;
  const activeId = hoveredId ?? selectedId;
  const isActive = activeId === f.anchor_id;
  const confirm = () => {
    if (selectedId === f.anchor_id) select(null);
    clearHover(f.anchor_id);
    setPayload((p) => {
      const key = (["birth_date", "allergies", "remarks"] as const).find(
        (k) => p.patient_extracted[k].anchor_id === f.anchor_id,
      );
      if (!key) return p;
      return {
        ...p,
        patient_extracted: {
          ...p.patient_extracted,
          [key]: {
            ...p.patient_extracted[key],
            verified_by_pharmacist: true,
            read_status: "verified",
            needs_review: false,
          },
        },
      };
    });
  };
  return (
    <div
      id={`panel-${f.anchor_id}`}
      data-selectable-id={f.anchor_id}
      onMouseEnter={() => setHoveredId(f.anchor_id)}
      onMouseLeave={() => clearHover(f.anchor_id)}
      onPointerLeave={() => clearHover(f.anchor_id)}
      onClick={(e) => {
        if (e.target instanceof HTMLElement && e.target.closest("button, input, textarea")) return;
        select(f.source_region ? f.anchor_id : null, "panel");
      }}
      onFocus={(e) => {
        if (e.target instanceof HTMLElement && e.target.matches("input, textarea")) {
          select(f.source_region ? f.anchor_id : null);
        }
      }}
      className={cn(
        "rounded-md border p-2.5 transition-colors",
        f.source_region && "cursor-pointer",
        error ? "border-danger bg-danger-soft" : flagged && "border-warning bg-warning-soft",
        isActive && "border-info bg-info-soft ring-2 ring-info/30",
      )}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-muted-foreground">{label}</label>
        {f.source_region && f.confidence > 0 && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="cursor-help font-mono text-[10px] text-muted-foreground">
                {pct(f.confidence)}
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {t.confidence}: {pct(f.confidence)}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      {multiline ? (
        <Textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          rows={2}
          aria-invalid={!!error}
          className={cn(
            "min-h-[2.5rem] resize-y bg-card py-1.5 text-sm",
            error && "border-danger/70 focus-visible:border-danger",
          )}
        />
      ) : (
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          inputMode="numeric"
          className="h-8 bg-card font-mono"
          aria-invalid={!!error}
        />
      )}
      {error && <p className="mt-1 text-xs font-medium text-danger">{error}</p>}
      {flagged && !error && (
        <Button size="sm" variant="outline" className="mt-2 h-7 border-warning" onClick={confirm}>
          <Check /> {t.confirm}
        </Button>
      )}
    </div>
  );
}

export function PatientPanel() {
  const { t, payload, setPayload, birthInput, setBirthInput, setHoveredId, selectedId, selectionOrigin, selectionSeq } =
    useSession();
  const pe = payload.patient_extracted;
  const iso = parseSwissDate(birthInput);

  useEffect(() => {
    if (selectionOrigin !== "booklet" || !selectedId) return;
    const isPatientField = [pe.birth_date.anchor_id, pe.allergies.anchor_id, pe.remarks.anchor_id].includes(
      selectedId,
    );
    if (!isPatientField) return;
    const el = document.getElementById(`panel-${selectedId}`);
    el?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  }, [pe.allergies.anchor_id, pe.birth_date.anchor_id, pe.remarks.anchor_id, selectedId, selectionOrigin, selectionSeq]);
  const setText = (k: "allergies" | "remarks", v: string) => {
    const valid = isValidCommaList(v);
    setPayload((p) => ({
      ...p,
      patient_extracted: {
        ...p.patient_extracted,
        [k]: {
          ...p.patient_extracted[k],
          value: v.trim() ? v : null,
          verified_by_pharmacist: valid,
          needs_review: !valid,
          read_status: valid ? "verified" : "unverifiable",
        },
      },
    }));
  };
  const allergiesError = !isValidCommaList(pe.allergies.value) ? t.commaListInvalid : null;
  const remarksError = !isValidCommaList(pe.remarks.value) ? t.commaListInvalid : null;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          {t.patient}
        </h2>
        <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <Lock className="size-3 shrink-0" /> {t.privacy}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-3" onMouseLeave={() => setHoveredId(null)}>
        <PatientField
          label={t.birthDate}
          f={pe.birth_date}
          value={birthInput}
          placeholder={t.birthDateHint}
          error={birthInput.length === 10 && !iso ? t.birthDateInvalid : null}
          onChange={(v) => {
            const masked = maskSwissDate(v);
            setBirthInput(masked);
            const parsed = parseSwissDate(masked);
            const shouldReinfer = parsed !== null || masked === "";
            setPayload((p) => ({
              ...p,
              patient_extracted: {
                ...p.patient_extracted,
                birth_date: { ...p.patient_extracted.birth_date, value: parsed },
              },
              ...(shouldReinfer
                ? {
                    vaccinations_extracted: p.vaccinations_extracted.map((row) => {
                      const rawShort =
                        row.date_inferred_from ?? (isTwoDigitYearRaw(row.date_raw) ? row.date_raw : null);
                      if (row.ignored || row.verified_by_pharmacist || !rawShort) {
                        return row;
                      }
                      const inferred = parseRawDate(rawShort, {
                        birthIso: parsed,
                        referenceDate: p.session_context.reference_date,
                      });
                      const expanded = inferred.year_inferred ? formatNormalizedDate(inferred) : null;
                      const baseConfidence = row.source === "manual" ? 1 : (row.ocr_confidence ?? row.confidence);
                      return {
                        ...row,
                        date_raw: expanded ?? rawShort,
                        date_inferred_from: expanded ? rawShort.trim() : undefined,
                        date_parsed: inferred.date_parsed,
                        date_year: inferred.date_year,
                        date_month: inferred.date_month,
                        date_precision: inferred.date_precision,
                        ...(row.source === "ocr" ? { ocr_confidence: baseConfidence } : {}),
                        confidence: applyDateInferenceConfidence(baseConfidence, inferred),
                        read_status:
                          inferred.date_precision === "illegible" ? "unverifiable" : "needs_review",
                        needs_review: true,
                      };
                    }),
                  }
                : {}),
            }));
          }}
        />
        <PatientField
          label={t.allergies}
          f={pe.allergies}
          value={pe.allergies.value ?? ""}
          placeholder={t.allergiesHint}
          error={allergiesError}
          onChange={(v) => setText("allergies", v)}
          multiline
        />
        <PatientField
          label={t.remarks}
          f={pe.remarks}
          value={pe.remarks.value ?? ""}
          placeholder={t.remarksHint}
          error={remarksError}
          onChange={(v) => setText("remarks", v)}
          multiline
        />
      </div>
    </section>
  );
}

function dupKey(v: VaccinationEntry) {
  return v.date_parsed && v.mapped_antigens[0] ? `${v.date_parsed}|${v.mapped_antigens[0]}` : null;
}

function Row({ v, dup }: { v: VaccinationEntry; dup: VaccinationEntry | undefined }) {
  const {
    t,
    appLang,
    payload,
    setPayload,
    setHoveredId,
    clearHover,
    select,
    selectedId,
    hoveredId,
    focusIds,
  } = useSession();
  const birthIso = payload.patient_extracted.birth_date.value;
  const referenceDate = payload.session_context.reference_date;
  const [dateDraft, setDateDraft] = useState(v.date_raw);
  const [manualAntigens, setManualAntigens] = useState(false);
  useEffect(() => {
    setDateDraft(v.date_raw);
  }, [v.date_raw]);
  const update = (patch: Partial<VaccinationEntry>) =>
    setPayload((p) => ({
      ...p,
      vaccinations_extracted: p.vaccinations_extracted.map((r) =>
        r.id === v.id ? { ...r, ...patch } : r,
      ),
    }));
  const remove = (id: string) => {
    if (selectedId === id) select(null);
    clearHover(id);
    setPayload((p) => ({
      ...p,
      vaccinations_extracted: p.vaccinations_extracted.filter((r) => r.id !== id),
    }));
  };
  const draft = isManualDraft(v);
  const invalid = isRowInvalid(v);
  const blocks = rowBlocks(v);
  const antigenValid = isAntigenSelectionValid(v);
  const allowOtherVaccine = canMarkAsOtherVaccine(v);
  const isOtherSelected = isOtherVaccineSelection(v.mapped_antigens);
  const antigenOptions = possibleAntigensForLabel(v.vaccine_raw);
  const tone = v.ignored
    ? "ignored"
    : draft
      ? "draft"
      : invalid
        ? "bad"
        : blocks
          ? "review"
          : "ok";
  const activeId = hoveredId ?? selectedId;
  const active = focusIds.length > 0 ? focusIds.includes(v.id) : activeId === v.id;
  const inferenceSourceRaw =
    v.date_inferred_from ?? (isTwoDigitYearRaw(v.date_raw) ? v.date_raw : null);
  const inferredDate = useMemo(
    () => (inferenceSourceRaw ? parseRawDate(inferenceSourceRaw, { birthIso, referenceDate }) : null),
    [birthIso, inferenceSourceRaw, referenceDate],
  );
  const inferredReason = inferredDate?.inference_basis
    ? t[`inferredYear_${inferredDate.inference_basis}`]
    : null;
  const precisionNote = draft
    ? null
    : v.date_precision === "year_only"
      ? t.yearOnly
      : v.date_precision === "month_year"
        ? t.monthYear
        : v.date_precision === "illegible"
          ? inferredReason ?? t.illegible
          : null;

  return (
    <tr
      id={`panel-${v.id}`}
      data-selectable-id={v.id}
      onMouseEnter={() => setHoveredId(v.id)}
      onMouseLeave={() => clearHover(v.id)}
      onPointerLeave={() => clearHover(v.id)}
      onFocus={(e) => {
        if (e.target instanceof HTMLElement && e.target.matches("input, textarea")) {
          const field = e.target.dataset.cellField;
          const cellField = field === "date" || field === "vaccine" ? field : null;
          select(v.source_region ? v.id : null, "panel", cellField);
        }
      }}
      onClick={() => select(v.source_region ? v.id : null)}
      className={cn(
        "grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-x-2.5 gap-y-2 border-b p-3 align-top transition-colors last:border-b-0 @[740px]:table-row @[740px]:p-0 @[740px]:[&>td]:px-2 @[740px]:[&>td]:py-2",
        tone === "draft" && "bg-muted/35 shadow-[inset_3px_0_0_var(--border)]",
        tone === "review" && "bg-warning-soft shadow-[inset_3px_0_0_var(--warning)]",
        tone === "bad" && "bg-danger-soft shadow-[inset_3px_0_0_var(--danger)]",
        tone === "ignored" && "opacity-45",
        active && "bg-info-soft shadow-[inset_3px_0_0_var(--info)] ring-1 ring-inset ring-info/40",
        v.source_region && "cursor-pointer",
      )}
    >
      <td className="col-span-2 block text-xs font-medium text-muted-foreground @[740px]:table-cell @[740px]:max-w-[8.5rem] @[740px]:font-normal">
        {v.page_section}
      </td>
      <td className="col-span-1 block @[740px]:table-cell @[740px]:w-32">
        <span
          aria-hidden="true"
          className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground @[740px]:hidden"
        >
          {t.date}
        </span>
        <Input
          value={dateDraft}
          data-cell-field="date"
          placeholder={v.source === "manual" ? t.birthDateHint : undefined}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            const val = e.target.value;
            setDateDraft(val);
            if (!val.trim()) {
              update({
                date_raw: "",
                date_inferred_from: undefined,
                date_parsed: null,
                date_year: null,
                date_month: null,
                date_precision: "illegible",
                read_status: v.source === "manual" ? "needs_review" : "unverifiable",
                needs_review: true,
                verified_by_pharmacist: false,
              });
              return;
            }
            const fullIso = parseSwissDate(val);
            if (fullIso && val.trim().length >= 8) {
              const [y, m] = fullIso.split("-");
              update({
                date_raw: val,
                date_inferred_from: undefined,
                date_parsed: fullIso,
                date_year: Number(y),
                date_month: Number(m),
                date_precision: "full",
                read_status: "needs_review",
                needs_review: true,
                verified_by_pharmacist: false,
              });
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          onBlur={() => {
            const needsNormalize =
              dateDraft !== v.date_raw ||
              Boolean(v.date_parsed && formatSwissDate(v.date_parsed) !== dateDraft);
            if (!needsNormalize) return;
            if (!dateDraft.trim() && v.source === "manual") {
              update({
                date_raw: "",
                date_inferred_from: undefined,
                date_parsed: null,
                date_year: null,
                date_month: null,
                date_precision: "illegible",
                read_status: "needs_review",
                needs_review: true,
                verified_by_pharmacist: false,
              });
              return;
            }
            const parsed = parseRawDate(dateDraft, { birthIso, referenceDate });
            const normalized = formatNormalizedDate(parsed);
            const nextDateRaw = normalized ?? dateDraft;
            const baseConfidence = v.source === "manual" ? 1 : (v.ocr_confidence ?? v.confidence);
            setDateDraft(nextDateRaw);
            update({
              date_raw: nextDateRaw,
              date_inferred_from: parsed.year_inferred ? dateDraft.trim() : undefined,
              date_parsed: parsed.date_parsed,
              date_year: parsed.date_year,
              date_month: parsed.date_month,
              date_precision: parsed.date_precision,
              ...(v.source === "ocr" ? { ocr_confidence: baseConfidence } : {}),
              confidence: applyDateInferenceConfidence(baseConfidence, parsed),
              read_status: parsed.date_precision === "illegible" ? "unverifiable" : "needs_review",
              needs_review: true,
              verified_by_pharmacist: false,
            });
          }}
          aria-invalid={!draft && invalid && (v.date_precision === "illegible" || !v.date_raw.trim())}
          className={cn(
            "h-8 bg-card font-mono text-sm",
            !draft && invalid && (v.date_precision === "illegible" || !v.date_raw.trim()) && "border-danger/70",
          )}
          aria-label={t.date}
          disabled={v.ignored}
        />
        <div className="mt-0.5 flex flex-wrap items-center gap-1 font-mono text-[10px] text-muted-foreground">
          {v.date_parsed ? (
            <span>
              {v.date_inferred_from && inferredDate?.year_inferred
                ? v.date_inferred_from
                : formatSwissDate(v.date_parsed)}
            </span>
          ) : (
            <>
              {v.date_precision === "month_year" && v.date_month && v.date_year && (
                <span>
                  {v.date_inferred_from && inferredDate?.year_inferred
                    ? v.date_inferred_from
                    : `${String(v.date_month).padStart(2, "0")}.${v.date_year}`}
                </span>
              )}
              {precisionNote && (
                <span
                  className={cn(
                    "font-sans font-medium",
                    v.date_precision === "illegible" ||
                      inferredDate?.inference_basis === "ambiguous" ||
                      inferredDate?.inference_basis === "out_of_range"
                      ? "text-danger"
                      : "text-warning",
                  )}
                >
                  ⚠ {precisionNote}
                </span>
              )}
            </>
          )}
          {inferredDate?.year_inferred && inferredReason && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="cursor-help rounded bg-secondary px-1 font-sans text-[10px] text-muted-foreground">
                  {t.inferredYear}
                </span>
              </TooltipTrigger>
              <TooltipContent>{inferredReason}</TooltipContent>
            </Tooltip>
          )}
        </div>
      </td>
      <td className="col-span-1 block @[740px]:table-cell @[740px]:min-w-[9rem]">
        <span
          aria-hidden="true"
          className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground @[740px]:hidden"
        >
          {t.vaccine}
        </span>
        <Input
          value={v.vaccine_raw}
          data-cell-field="vaccine"
          placeholder={v.source === "manual" ? t.vaccineHint : undefined}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            const nextLabel = e.target.value;
            const inferred = inferAntigensFromLabel(nextLabel);
            if (inferred !== null) setManualAntigens(false);
            const hasTypedBadDate = Boolean(v.date_raw.trim()) && v.date_precision === "illegible";
            update({
              vaccine_raw: nextLabel,
              verified_by_pharmacist: false,
              read_status:
                hasTypedBadDate || (v.source !== "manual" && !nextLabel.trim())
                  ? "unverifiable"
                  : "needs_review",
              needs_review: true,
              mapped_antigens: inferred ?? (manualAntigens && nextLabel.trim() ? v.mapped_antigens : []),
            });
          }}
          aria-invalid={!draft && invalid && !v.vaccine_raw.trim()}
          className={cn("h-8 bg-card text-sm", !draft && invalid && !v.vaccine_raw.trim() && "border-danger/70")}
          aria-label={t.vaccine}
          disabled={v.ignored}
        />
        <div className="mt-1 flex flex-wrap items-center gap-1">
          {v.mapped_antigens.map((a) => (
            <span
              key={a}
              className={cn(
                "rounded px-1 text-[10px]",
                a === OTHER_VACCINE_ANTIGEN
                  ? "bg-muted font-medium text-muted-foreground"
                  : "bg-secondary font-mono",
              )}
            >
              {a === OTHER_VACCINE_ANTIGEN ? t.otherVaccineShort : a}
            </span>
          ))}
          {!v.ignored && (
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  onClick={(e) => e.stopPropagation()}
                  aria-label={t.editAntigens}
                  title={t.editAntigens}
                  className={cn(
                    "inline-flex items-center gap-0.5 rounded border px-1 py-0.5 text-[10px] transition-colors",
                    v.mapped_antigens.length === 0 && !(draft && !v.vaccine_raw.trim())
                      ? "border-warning bg-warning-soft font-medium text-foreground"
                      : "border-transparent text-muted-foreground hover:border-border hover:bg-secondary hover:text-foreground",
                  )}
                >
                  <Tag className="size-2.5" />
                  {v.mapped_antigens.length === 0 && <span>{t.antigens}</span>}
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                className="w-64 p-2.5"
                onClick={(e) => e.stopPropagation()}
              >
                <p className="mb-2 text-xs font-medium text-muted-foreground">{t.antigens}</p>
                {allowOtherVaccine && (
                  <div className="mb-2 border-b pb-2">
                    <button
                      type="button"
                      aria-pressed={isOtherSelected}
                      onClick={() => {
                        const next = isOtherSelected ? [] : [OTHER_VACCINE_ANTIGEN];
                        setManualAntigens(next.length > 0);
                        update({
                          mapped_antigens: next,
                          verified_by_pharmacist: false,
                          read_status:
                            (Boolean(v.date_raw.trim()) && v.date_precision === "illegible") ||
                            (v.source !== "manual" && (!v.date_raw.trim() || !v.vaccine_raw.trim()))
                              ? "unverifiable"
                              : "needs_review",
                          needs_review: true,
                        });
                      }}
                      className={cn(
                        "w-full rounded border px-2 py-1 text-left text-xs font-medium transition-colors",
                        isOtherSelected
                          ? "border-ink bg-ink text-ink-foreground"
                          : "bg-card text-foreground hover:border-foreground/30 hover:bg-secondary",
                      )}
                    >
                      {t.otherVaccine}
                    </button>
                  </div>
                )}
                <div className="flex flex-wrap gap-1">
                  {antigenOptions.map((code) => {
                    const selected = v.mapped_antigens.includes(code);
                    return (
                      <button
                        key={code}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          const base = v.mapped_antigens.filter((item) => item !== OTHER_VACCINE_ANTIGEN);
                          const next = selected
                            ? base.filter((item) => item !== code)
                            : [...base, code];
                          setManualAntigens(next.length > 0);
                          update({
                            mapped_antigens: next,
                            verified_by_pharmacist: false,
                            read_status:
                              (Boolean(v.date_raw.trim()) && v.date_precision === "illegible") ||
                              (v.source !== "manual" && (!v.date_raw.trim() || !v.vaccine_raw.trim()))
                                ? "unverifiable"
                                : "needs_review",
                            needs_review: true,
                          });
                        }}
                        className={cn(
                          "rounded border px-1.5 py-0.5 font-mono text-[11px] transition-colors",
                          selected
                            ? "border-ink bg-ink text-ink-foreground"
                            : "bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                        )}
                      >
                        {code}
                      </button>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
          )}
          {v.source === "manual" && (
            <Badge variant="outline" className="h-4 px-1 text-[10px]">
              {t.manualSource}
            </Badge>
          )}
        </div>
      </td>
      <td className="col-span-1 block @[740px]:table-cell @[740px]:w-24">
        <span
          aria-hidden="true"
          className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground @[740px]:hidden"
        >
          {t.lot}
        </span>
        <Input
          value={v.lot_number ?? ""}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => update({ lot_number: e.target.value || null })}
          className="h-8 bg-card font-mono text-xs"
          aria-label={t.lot}
          disabled={v.ignored}
        />
      </td>
      <td className="col-span-1 flex flex-col items-start @[740px]:table-cell @[740px]:w-11 @[740px]:text-center">
        <span
          aria-hidden="true"
          className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground @[740px]:hidden"
        >
          {t.stamp}
        </span>
        <button
          type="button"
          disabled={v.ignored}
          onClick={(e) => {
            e.stopPropagation();
            update({ has_official_stamp: !v.has_official_stamp });
          }}
          aria-label={t.stamp}
          className={cn(
            "inline-grid size-8 place-items-center rounded border border-border/70 bg-card disabled:opacity-45 @[740px]:mt-1.5 @[740px]:size-6 @[740px]:border-0 @[740px]:bg-transparent",
            v.has_official_stamp ? "text-success" : "text-muted-foreground/40",
          )}
        >
          <Stamp className="size-4" />
        </button>
      </td>
      <td className="col-span-2 block @[740px]:table-cell @[740px]:min-w-[6.5rem]">
        <span
          aria-hidden="true"
          className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground @[740px]:hidden"
        >
          {t.notes}
        </span>
        <Input
          value={v.notes ?? ""}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => update({ notes: e.target.value || null })}
          className="h-8 bg-card text-xs"
          aria-label={t.notes}
          disabled={v.ignored}
        />
        {dup && !v.ignored && (
          <div className="mt-1 flex items-center gap-1 text-[11px] text-warning">
            {t.duplicate}
            <button
              type="button"
              className="inline-flex items-center gap-0.5 font-medium underline"
              onClick={(e) => {
                e.stopPropagation();
                remove(v.confidence >= dup.confidence ? dup.id : v.id);
              }}
            >
              <Merge className="size-3" /> {t.merge}
            </button>
          </div>
        )}
      </td>
      <td className="col-span-2 block border-t border-border/50 pt-2 @[740px]:table-cell @[740px]:w-44 @[740px]:border-t-0 @[740px]:pt-2">
        <div className="flex flex-col items-start gap-1">
          <span
            className={cn(
              "text-[11px] font-medium",
              tone === "ok" && "text-success",
              tone === "draft" && "text-muted-foreground",
              tone === "review" && "text-warning",
              tone === "bad" && "text-danger",
            )}
          >
            {v.ignored ? (
              t.ignored
            ) : draft ? (
              v.date_raw.trim() ? (
                <>
                  {t.newEntry} · <span className="font-mono">{pct(v.confidence)}</span>
                </>
              ) : (
                t.newEntry
              )
            ) : v.verified_by_pharmacist ? (
              <>
                ✓ {t.confirmed} · <span className="font-mono">{pct(v.confidence)}</span>
              </>
            ) : (
              <>
                {READ_LABELS[v.read_status][appLang]} ·{" "}
                <span className="font-mono">{pct(v.confidence)}</span>
              </>
            )}
          </span>
          {tone === "draft" && (
            <span className="text-[11px] text-muted-foreground">{t.manualDraftHint}</span>
          )}
          {tone === "bad" && <span className="text-[11px] text-danger">{t.illegibleHint}</span>}
          {blocks && !draft && v.review_note && (
            <span className="text-[11px] text-warning">{OCR_COPY[appLang].row}</span>
          )}
          {!v.ignored && !antigenValid && !(draft && !v.vaccine_raw.trim()) && (
            <span className="text-[11px] text-danger">{t.antigenMismatch}</span>
          )}
          <div className="flex flex-wrap gap-1" onClick={(e) => e.stopPropagation()}>
            {!v.ignored && !antigenValid && allowOtherVaccine && !draft && !invalid && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 text-xs"
                onClick={() => {
                  setManualAntigens(true);
                  update({
                    mapped_antigens: [OTHER_VACCINE_ANTIGEN],
                    verified_by_pharmacist: false,
                    read_status: "needs_review",
                    needs_review: true,
                  });
                }}
              >
                <Tag /> {t.markOtherVaccine}
              </Button>
            )}
            {isRowConfirmable(v) && (
              <Button
                size="sm"
                variant={blocks ? "default" : "outline"}
                className="h-7 px-2 text-xs"
                onClick={() => {
                  if (selectedId === v.id) select(null);
                  clearHover(v.id);
                  update({ verified_by_pharmacist: true });
                }}
              >
                <Check /> {t.confirm}
              </Button>
            )}
            {!v.ignored && !draft && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 text-xs"
                onClick={() => {
                  if (selectedId === v.id) select(null);
                  clearHover(v.id);
                  update({ ignored: true });
                }}
              >
                <EyeOff /> {t.ignore}
              </Button>
            )}
            {v.ignored && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs"
                onClick={() => update({ ignored: false })}
              >
                <RotateCcw /> {t.restore}
              </Button>
            )}
            {v.source === "manual" && (
              <Button
                size="icon"
                variant="ghost"
                className="size-7"
                aria-label={t.delete}
                onClick={() => remove(v.id)}
              >
                <Trash2 />
              </Button>
            )}
          </div>
        </div>
      </td>
    </tr>
  );
}

const COLS = ["section", "date", "vaccine", "lot", "stamp", "notes", "status"] as const;
type Col = (typeof COLS)[number];
const STATUS_RANK = (v: VaccinationEntry) =>
  v.ignored
    ? 4
    : !rowBlocks(v)
      ? 3
      : isRowInvalid(v)
        ? 0
        : 1;

/** Sort key per column; unknown dates sort by year/month only, never an invented day. */
export function sortKey(v: VaccinationEntry, c: Col): string | number {
  switch (c) {
    case "section":
      return v.page_section.toLowerCase();
    case "date":
      return v.date_year
        ? v.date_year * 10000 +
            (v.date_month ?? 0) * 100 +
            (v.date_parsed ? Number(v.date_parsed.slice(8, 10)) : 0)
        : Number.MAX_SAFE_INTEGER;
    case "vaccine":
      return v.vaccine_raw.toLowerCase();
    case "lot":
      return (v.lot_number ?? "").toLowerCase();
    case "stamp":
      return v.has_official_stamp ? 1 : 0;
    case "notes":
      return (v.notes ?? "").toLowerCase();
    case "status":
      return STATUS_RANK(v);
  }
}

function RowsTable({ rows }: { rows: VaccinationEntry[] }) {
  const { t, setHoveredId } = useSession();
  const [sort, setSort] = useState<{ col: Col; dir: 1 | -1 } | null>(null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    return [...rows].sort((a, b) => {
      const x = sortKey(a, sort.col);
      const y = sortKey(b, sort.col);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [rows, sort]);
  const seen = new Map<string, VaccinationEntry>();
  const dups = new Map<string, VaccinationEntry>();
  for (const r of rows) {
    const k = dupKey(r);
    if (!k || r.ignored) continue;
    const other = seen.get(k);
    if (other) {
      dups.set(r.id, other);
      dups.set(other.id, r);
    } else seen.set(k, r);
  }
  if (!rows.length) {
    return (
      <p className="p-6 text-center text-sm text-muted-foreground">
        {t.emptyRows}
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="block w-full text-sm @[740px]:table @[740px]:min-w-[740px]">
        <thead className="block border-b bg-muted/65 px-3 py-2 text-left text-xs text-muted-foreground @[740px]:table-header-group @[740px]:border-b-0 @[740px]:bg-muted @[740px]:p-0 @[740px]:[&_th]:px-1 @[740px]:[&_th]:py-1 @[740px]:[&_th]:font-medium">
          <tr className="flex flex-wrap items-center gap-1 @[740px]:table-row">
            {COLS.map((c) => {
              const label = t[c];
              const on = sort?.col === c;
              return (
                <th
                  key={c}
                  className="block p-0 @[740px]:table-cell"
                  aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSort(on ? (sort.dir === 1 ? { col: c, dir: -1 } : null) : { col: c, dir: 1 })
                    }
                    title={fmt(t.sortBy, { col: label })}
                    className={cn(
                      "group inline-flex items-center gap-1 rounded border border-border/70 bg-card px-2 py-1 hover:bg-background hover:text-foreground @[740px]:border-0 @[740px]:bg-transparent @[740px]:px-1",
                      on && "border-primary/40 text-foreground",
                    )}
                  >
                    {label}
                    {on ? (
                      sort.dir === 1 ? (
                        <ArrowUp className="size-3" />
                      ) : (
                        <ArrowDown className="size-3" />
                      )
                    ) : (
                      <ArrowUpDown className="size-3 opacity-40 group-hover:opacity-100" />
                    )}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="block @[740px]:table-row-group" onMouseLeave={() => setHoveredId(null)}>
          {sorted.map((r) => (
            <Row key={r.id} v={r} dup={dups.get(r.id)} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ExtractionTable() {
  const {
    t,
    appLang,
    payload,
    setPayload,
    birthInput,
    extractionPending,
    setView,
    selectedId,
    selectionOrigin,
    selectionSeq,
    clearSelection,
  } = useSession();
  const rows = payload.vaccinations_extracted;
  const canConfirmAll = canConfirmAllEntries(payload, birthInput);
  const addRowDisabled = hasIncompleteManualRow(rows);
  const warnings = payload.extraction_warning_codes?.map((code) => OCR_COPY[appLang][code])
    ?? payload.extraction_warnings ?? [];
  const b = getBlockers(payload, birthInput);
  const ok = canProceedToTriage(b);
  const msgs = [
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

  useEffect(() => {
    if (selectionOrigin !== "booklet" || !selectedId) return;
    const match = rows.find((r) => r.id === selectedId);
    if (!match) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(`panel-${match.id}`)?.scrollIntoView?.({
        behavior: "smooth",
        block: "center",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [rows, selectedId, selectionOrigin, selectionSeq]);
  const addRow = () =>
    setPayload((p) => ({
      ...p,
      vaccinations_extracted: [...p.vaccinations_extracted, createManualRow()],
    }));
  return (
    <section className="space-y-2">
      {warnings.length > 0 && (
        <ul role="status" className="list-disc rounded-md bg-warning-soft py-2 pl-7 pr-3 text-sm">
          {warnings.map((warning) => <li key={warning}>{warning}</li>)}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          {t.vaccinations}
          <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">
            {rows.length}
          </span>
        </h2>
        <Button size="sm" variant="outline" disabled={addRowDisabled} onClick={addRow}>
          <Plus /> {t.addRow}
        </Button>
      </div>
      <div className="@container overflow-hidden rounded-lg border bg-card shadow-panel">
        <RowsTable rows={rows} />
        <div className="flex flex-col gap-2.5 border-t px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
          <div className="min-w-0 text-xs text-muted-foreground">
            {msgs.length > 0 && (
              <>
                <span className="font-medium text-foreground">{t.blockers}</span> {msgs.join(" · ")}
              </>
            )}
          </div>
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:shrink-0 sm:flex-wrap sm:items-center">
            <Button
              size="lg"
              variant="secondary"
              disabled={!canConfirmAll}
              onClick={() => {
                clearSelection();
                setPayload(confirmAllEntries);
              }}
              className="w-full shrink-0 sm:w-auto"
            >
              <CheckCheck /> {t.confirmAll}
            </Button>
            <Button
              size="lg"
              disabled={!ok || extractionPending}
              onClick={() => setView("triage")}
              className="w-full shrink-0 sm:w-auto"
            >
              {t.next} <ArrowRight />
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
