import {
  applyDateInferenceConfidence,
  formatNormalizedDate,
  formatSwissDate,
  isTwoDigitYearRaw,
  parseRawDate,
} from "@/lib/dates";
import { OCR_COPY } from "@/lib/ocrCopy";
import { emptySession, REFERENCE_DATE } from "@/lib/session";
import type { ExtractedField, Lang, Region, VaccineSessionPayload, VaccinationEntry } from "@/types/contract";
import type { BookletExtractionResult, ExtractedDose, VisionRegion } from "../../vision_ocr/schemas";

const ANTIGEN_CODES: Readonly<Record<string, string>> = {
  DIPHTHERIA: "d",
  TETANUS: "T",
  PERTUSSIS: "pa",
  POLIO: "IPV",
  HIB: "Hib",
  HEPATITIS_A: "HAV",
  HEPATITIS_B: "HBV",
  TBE: "FSME",
  COVID_19: "COVID19",
  HERPES_ZOSTER: "HZ",
  PNEUMOCOCCAL: "PNEUMO",
  MENINGOCOCCAL_A: "MEN_ACWY",
  MENINGOCOCCAL_C: "MEN_ACWY",
  MENINGOCOCCAL_W: "MEN_ACWY",
  MENINGOCOCCAL_Y: "MEN_ACWY",
  MENINGOCOCCAL_B: "MEN_B",
  MEASLES: "MMR",
  MUMPS: "MMR",
  RUBELLA: "MMR",
};

function areaOnPage(area: VisionRegion | null | undefined, page_index: number): Region | null {
  if (!area || area.x >= 1 || area.y >= 1 || area.width <= 0 || area.height <= 0 ||
      area.x + area.width > 1.001 || area.y + area.height > 1.001) {
    return null;
  }
  return { ...area, page_index, width: Math.min(area.width, 1 - area.x), height: Math.min(area.height, 1 - area.y) };
}

function parseMonthYearParts(raw: string): { year: string; month: string } | null {
  const trimmed = raw.trim();
  const mmyyyy = /^(\d{1,2})\s*[./-]\s*([1-9]\d{3})$/.exec(trimmed);
  if (mmyyyy) {
    const mo = Number(mmyyyy[1]);
    if (mo >= 1 && mo <= 12) return { month: String(mo).padStart(2, "0"), year: mmyyyy[2]! };
  }
  const yyyymm = /^([1-9]\d{3})\s*[./-]\s*(\d{1,2})$/.exec(trimmed);
  if (yyyymm) {
    const mo = Number(yyyymm[2]);
    if (mo >= 1 && mo <= 12) return { month: String(mo).padStart(2, "0"), year: yyyymm[1]! };
  }
  return null;
}

function wireDose(
  dose: ExtractedDose,
  index: number,
  reviewNote: string,
  birthIso: string | null,
): VaccinationEntry {
  const antigens = [...new Set(dose.mapped_antigens.map((antigen) => ANTIGEN_CODES[antigen] ?? antigen))];
  const rawDate = dose.date_raw ?? "";
  const inferred =
    dose.date_precision === "illegible" && isTwoDigitYearRaw(rawDate)
      ? parseRawDate(rawDate, { birthIso, referenceDate: REFERENCE_DATE })
      : null;

  const monthYear = dose.date_precision === "month_year" ? parseMonthYearParts(rawDate) : null;
  const year = monthYear?.year ?? (/^([1-9]\d{3})$/.exec(rawDate.trim())?.[1] ?? "");
  const month = monthYear?.month ?? "";
  const afterReference = dose.date_parsed
    ? dose.date_parsed > REFERENCE_DATE
    : !!year && (year > REFERENCE_DATE.slice(0, 4) || (
      dose.date_precision === "month_year" && !!month && year + "-" + month > REFERENCE_DATE.slice(0, 7)
    ));

  const datePrecision = inferred?.year_inferred
    ? inferred.date_precision
    : afterReference
      ? "illegible"
      : dose.date_precision;
  const parsedDate = inferred?.year_inferred
    ? inferred.date_parsed
    : afterReference
      ? null
      : dose.date_parsed;
  const dateYear = inferred?.year_inferred
    ? inferred.date_year
    : parsedDate
      ? Number(parsedDate.slice(0, 4))
      : datePrecision !== "illegible" && year
        ? Number(year)
        : null;
  const dateMonth = inferred?.year_inferred
    ? inferred.date_month
    : parsedDate
      ? Number(parsedDate.slice(5, 7))
      : datePrecision === "month_year" && month
        ? Number(month)
        : null;
  const expandedDate = inferred?.year_inferred ? formatNormalizedDate(inferred) : null;
  const normalizedDate =
    expandedDate ??
    (datePrecision === "full" && parsedDate
      ? formatSwissDate(parsedDate)
      : datePrecision === "month_year" && dateMonth && dateYear
        ? `${String(dateMonth).padStart(2, "0")}.${dateYear}`
        : null);
  const rawConfidence = dose.confidence ?? 0;
  const confidence = inferred
    ? applyDateInferenceConfidence(rawConfidence, inferred)
    : rawConfidence;
  const needsReview = dose.needs_review || confidence < 0.85 || Boolean(inferred?.year_inferred);
  const unverifiable = datePrecision === "illegible" || !dose.vaccine_raw;
  return {
    id: "page_" + index + "_" + dose.id,
    source: "ocr",
    page_section: dose.page_section ?? "—",
    date_raw: normalizedDate ?? rawDate,
    date_parsed: parsedDate,
    date_year: dateYear,
    date_month: dateMonth,
    date_precision: datePrecision,
    vaccine_raw: dose.vaccine_raw ?? "",
    mapped_antigens: antigens,
    lot_number: dose.lot_number,
    has_official_stamp: dose.has_official_stamp === true,
    notes: dose.notes,
    confidence,
    read_status: unverifiable ? "unverifiable" : needsReview ? "needs_review" : "verified",
    needs_review: needsReview || unverifiable,
    verified_by_pharmacist: false,
    source_region: areaOnPage(dose.region, index),
    field_regions: null,
    ...(expandedDate ? { date_inferred_from: rawDate.trim() } : {}),
    ...(inferred ? { ocr_confidence: rawConfidence } : {}),
    ...(needsReview || unverifiable ? { review_note: reviewNote } : {}),
  };
}

function patientField(
  anchor_id: string,
  value: string | null,
  confidence: number,
  needs_review: boolean,
  source_region: Region | null,
): ExtractedField {
  return {
    anchor_id,
    value,
    confidence,
    read_status: needs_review ? "needs_review" : "verified",
    needs_review,
    verified_by_pharmacist: false,
    source_region,
  };
}

function mergeHeaderTextField(
  anchorId: string,
  headers: { patient: NonNullable<BookletExtractionResult["patient"]>; index: number }[],
  pick: (patient: NonNullable<BookletExtractionResult["patient"]>) => {
    text: string;
    region: VisionRegion | null | undefined;
  },
  chosen: { patient: NonNullable<BookletExtractionResult["patient"]>; index: number },
): ExtractedField {
  const entries = headers
    .map(({ patient, index }) => {
      const { text, region } = pick(patient);
      const rawConfidence = patient.birth_date_confidence ?? 0;
      const confidence = rawConfidence > 0
        ? (patient.needs_review ? Math.min(rawConfidence, 0.79) : rawConfidence)
        : (patient.needs_review ? 0.7 : 1);
      return {
        text: text.trim(),
        region: areaOnPage(region, index),
        needsReview: patient.needs_review,
        confidence,
      };
    })
    .filter((entry) => entry.text.length > 0);
  const uniqueTexts = [...new Set(entries.map((entry) => entry.text))];
  const value = uniqueTexts.join("\n") || null;
  const fallbackConfidence = chosen.patient.birth_date_confidence && chosen.patient.birth_date_confidence > 0
    ? (chosen.patient.needs_review ? Math.min(chosen.patient.birth_date_confidence, 0.79) : chosen.patient.birth_date_confidence)
    : (chosen.patient.needs_review ? 0.7 : 1);
  if (entries.length === 0) {
    return patientField(
      anchorId,
      null,
      fallbackConfidence,
      chosen.patient.needs_review,
      areaOnPage(pick(chosen.patient).region, chosen.index),
    );
  }
  const confidence = Math.min(...entries.map((entry) => entry.confidence));
  const needsReview = entries.some((entry) => entry.needsReview) || uniqueTexts.length > 1;
  const region = uniqueTexts.length === 1 ? (entries[0]?.region ?? null) : null;
  return patientField(anchorId, value, confidence, needsReview, region);
}

export function buildBookletSession(
  pages: VaccineSessionPayload["booklet_pages"],
  transcriptions: BookletExtractionResult[],
  pharmacyCanton: string,
  appLanguage: Lang,
): VaccineSessionPayload {
  const session = emptySession(pharmacyCanton);
  const copy = OCR_COPY[appLanguage];
  session.session_context.app_language = appLanguage;
  session.booklet_pages = pages;
  const headers = transcriptions.flatMap(({ patient }, index) => patient ? [{ patient, index }] : []);
  const birthDates = new Set(headers.flatMap(({ patient }) =>
    patient.birth_date && patient.birth_date <= REFERENCE_DATE ? [patient.birth_date] : [],
  ));
  const chosen = headers.find(({ patient }) => patient.birth_date && birthDates.has(patient.birth_date)) ?? headers[0];
  const missingBirth = birthDates.size !== 1;
  const resolvedBirth = !missingBirth && chosen ? chosen.patient.birth_date : null;

  session.vaccinations_extracted = transcriptions.flatMap((page, index) =>
    page.doses.map((dose) => wireDose(dose, index, copy.row, resolvedBirth)),
  );
  if (chosen) {
    const { patient, index } = chosen;
    const birthConfidence = patient.birth_date_confidence ?? 0;
    const cantonHeader = (patient.inferred_canton_from_zip ? chosen : null)
      ?? headers.find((entry) => Boolean(entry.patient.inferred_canton_from_zip));
    session.patient_extracted = {
      birth_date: patientField(
        "patient_birth_date",
        missingBirth ? null : patient.birth_date,
        birthConfidence,
        missingBirth || birthConfidence < 0.85 || patient.needs_review,
        areaOnPage(patient.birth_date_region, index),
      ),
      inferred_canton_from_zip: cantonHeader?.patient.inferred_canton_from_zip ?? null,
      inferred_canton_region: cantonHeader?.patient.inferred_canton_from_zip
        ? areaOnPage(cantonHeader.patient.postal_code_region, cantonHeader.index)
        : null,
      allergies: mergeHeaderTextField(
        "patient_allergies",
        headers,
        (header) => ({ text: header.allergies.map((item) => item.trim()).filter(Boolean).join(", "), region: header.allergies_region }),
        chosen,
      ),
      remarks: mergeHeaderTextField(
        "patient_remarks",
        headers,
        (header) => ({ text: header.remarks ?? "", region: header.remarks_region }),
        chosen,
      ),
    };
  }
  const pageUnclear = transcriptions.some((page) => page.image_needs_review);
  const noDoses = session.vaccinations_extracted.length === 0;
  const warningCodes: NonNullable<VaccineSessionPayload["extraction_warning_codes"]> = [];
  if (pageUnclear) warningCodes.push("page");
  if (noDoses) warningCodes.push("noDoses");
  if (missingBirth) warningCodes.push("birth");
  session.extraction_warning_codes = warningCodes;
  session.extraction_warnings = warningCodes.map((code) => copy[code]);
  return session;
}
