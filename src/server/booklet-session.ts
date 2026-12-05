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

  const dateParts = rawDate.match(/\d+/g) ?? [];
  const year = dateParts.find((part) => part.length === 4) ?? "";
  const month = dateParts.find((part) => part.length < 3) ?? "";
  const afterReference = dose.date_parsed
    ? dose.date_parsed > REFERENCE_DATE
    : !!year && (year > REFERENCE_DATE.slice(0, 4) || (
      dose.date_precision === "month_year" && year + "-" + month.padStart(2, "0") > REFERENCE_DATE.slice(0, 7)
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
    session.patient_extracted = {
      birth_date: patientField(
        "patient_birth_date",
        missingBirth ? null : patient.birth_date,
        birthConfidence,
        missingBirth || birthConfidence < 0.85 || patient.needs_review,
        areaOnPage(patient.birth_date_region, index),
      ),
      inferred_canton_from_zip: patient.inferred_canton_from_zip,
      inferred_canton_region: patient.inferred_canton_from_zip
        ? areaOnPage(patient.postal_code_region, index)
        : null,
      allergies: patientField(
        "patient_allergies",
        patient.allergies.join(", ") || null,
        0,
        patient.needs_review,
        areaOnPage(patient.allergies_region, index),
      ),
      remarks: patientField(
        "patient_remarks",
        patient.remarks,
        0,
        patient.needs_review,
        areaOnPage(patient.remarks_region, index),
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
