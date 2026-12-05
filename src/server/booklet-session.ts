import { CANTONS } from "@/lib/cantons";
import {
  applyDateInferenceConfidence,
  formatNormalizedDate,
  formatSwissDate,
  isTwoDigitYearRaw,
  parseRawDate,
} from "@/lib/dates";
import { OCR_COPY } from "@/lib/ocrCopy";
import { isValidCommaList } from "@/lib/review";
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

const MIN_BIRTH_WIDTH = 0.095;
const MIN_BIRTH_HEIGHT = 0.036;
const MIN_POSTAL_WIDTH = 0.095;
const MIN_POSTAL_HEIGHT = 0.036;
const MIN_COVER_BOX_WIDTH = 0.25;
const TARGET_COVER_BOX_WIDTH = 0.37;
const MIN_ALLERGIES_HEIGHT = 0.075;
const TARGET_ALLERGIES_HEIGHT = 0.1;
const MIN_REMARKS_HEIGHT = 0.09;
const TARGET_REMARKS_HEIGHT = 0.125;

function expandSliver(
  base: Region | null,
  minWidth: number,
  minHeight: number,
): Region | null {
  if (!base) return null;
  if (base.width >= minWidth && base.height >= minHeight) return base;
  const width = Math.min(Math.max(base.width, minWidth), 1 - base.x);
  const y = Math.min(base.y, 1 - minHeight);
  const height = Math.min(Math.max(base.height, minHeight), 1 - y);
  return { ...base, y, width, height };
}

/**
 * Vision LLMs often tighten allergies/remarks to handwritten text only (or omit an empty box).
 * Expand collapsed text boxes to frame the printed cover rectangle and derive a missing sibling box.
 */
function normalizeCoverBox(
  base: Region | null,
  minHeight: number,
  targetHeight: number,
): Region | null {
  if (!base) return null;
  if (base.width >= MIN_COVER_BOX_WIDTH && base.height >= minHeight) return base;
  const x = Math.max(0, base.x - 0.012);
  const y = Math.max(0, Math.min(1 - targetHeight, base.y - 0.01));
  const width = Math.min(Math.max(base.width, TARGET_COVER_BOX_WIDTH), 1 - x);
  const height = Math.min(Math.max(base.height, targetHeight), 1 - y);
  return { ...base, x, y, width, height };
}

function normalizeHeaderRegions(
  patient: NonNullable<BookletExtractionResult["patient"]>,
  page_index: number,
): {
  birth: Region | null;
  postal: Region | null;
  allergies: Region | null;
  remarks: Region | null;
} {
  const birth = expandSliver(areaOnPage(patient.birth_date_region, page_index), MIN_BIRTH_WIDTH, MIN_BIRTH_HEIGHT);
  const postal = expandSliver(areaOnPage(patient.postal_code_region, page_index), MIN_POSTAL_WIDTH, MIN_POSTAL_HEIGHT);
  let allergies = normalizeCoverBox(
    areaOnPage(patient.allergies_region, page_index),
    MIN_ALLERGIES_HEIGHT,
    TARGET_ALLERGIES_HEIGHT,
  );
  let remarks = normalizeCoverBox(
    areaOnPage(patient.remarks_region, page_index),
    MIN_REMARKS_HEIGHT,
    TARGET_REMARKS_HEIGHT,
  );

  // If the cover has one printed box located and the other is empty (omitted by VLM), derive the adjacent box.
  if (allergies && !remarks) {
    const y = Math.min(allergies.y + allergies.height + 0.025, 1 - TARGET_REMARKS_HEIGHT);
    remarks = {
      page_index,
      x: allergies.x,
      y,
      width: allergies.width,
      height: Math.min(Math.max(allergies.height * 1.25, TARGET_REMARKS_HEIGHT), 1 - y),
    };
  } else if (remarks && !allergies) {
    const height = TARGET_ALLERGIES_HEIGHT;
    const y = Math.max(0, remarks.y - height - 0.025);
    allergies = {
      page_index,
      x: remarks.x,
      y,
      width: remarks.width,
      height,
    };
  } else if (
    !allergies &&
    !remarks &&
    birth &&
    postal &&
    postal.y > birth.y + birth.height + 0.04
  ) {
    // Genuine Swiss cover vertical layout (birth above postcode): place both printed boxes below the address.
    const x = Math.max(0.08, Math.min(birth.x, postal.x) - 0.1);
    const width = Math.min(TARGET_COVER_BOX_WIDTH, 1 - x);
    const allergiesY = Math.min(postal.y + postal.height + 0.065, 1 - TARGET_ALLERGIES_HEIGHT - TARGET_REMARKS_HEIGHT - 0.025);
    allergies = { page_index, x, y: allergiesY, width, height: TARGET_ALLERGIES_HEIGHT };
    const remarksY = Math.min(allergiesY + TARGET_ALLERGIES_HEIGHT + 0.025, 1 - TARGET_REMARKS_HEIGHT);
    remarks = { page_index, x, y: remarksY, width, height: Math.min(TARGET_REMARKS_HEIGHT, 1 - remarksY) };
  }

  return { birth, postal, allergies, remarks };
}

/**
 * Build per-cell date/vaccine regions from explicit Vision OCR cell coordinates when valid,
 * falling back to proportional Swiss vaccination-table column geometry derived from the row region.
 */
function buildRowFieldRegions(
  dose: ExtractedDose,
  rowRegion: Region | null,
  pageIndex: number,
): Record<string, Region> | null {
  const insideRow = (cell: Region | null): Region | null => {
    if (!cell) return null;
    if (!rowRegion) return cell;
    const tol = 0.03;
    const overlapsHoriz =
      cell.x + cell.width >= rowRegion.x - tol && cell.x <= rowRegion.x + rowRegion.width + tol;
    const overlapsVert =
      cell.y + cell.height >= rowRegion.y - tol && cell.y <= rowRegion.y + rowRegion.height + tol;
    return overlapsHoriz && overlapsVert ? cell : null;
  };

  let dateRegion = insideRow(areaOnPage(dose.date_region, pageIndex));
  let vaccineRegion = insideRow(areaOnPage(dose.vaccine_region, pageIndex));

  if (rowRegion && rowRegion.width >= 0.2) {
    if (!dateRegion) {
      dateRegion = {
        page_index: pageIndex,
        x: rowRegion.x,
        y: rowRegion.y,
        width: Number((rowRegion.width * 0.24).toFixed(4)),
        height: rowRegion.height,
      };
    }
    if (!vaccineRegion) {
      vaccineRegion = {
        page_index: pageIndex,
        x: Number((rowRegion.x + rowRegion.width * 0.24).toFixed(4)),
        y: rowRegion.y,
        width: Number((rowRegion.width * 0.42).toFixed(4)),
        height: rowRegion.height,
      };
    }
  }

  const out: Record<string, Region> = {};
  if (dateRegion) out.date = dateRegion;
  if (vaccineRegion) out.vaccine = vaccineRegion;
  return Object.keys(out).length > 0 ? out : null;
}

function wireDose(
  dose: ExtractedDose,
  index: number,
  reviewNote: string,
  birthIso: string | null,
): VaccinationEntry {
  const hasQuadrivalentMen = dose.mapped_antigens.some(
    (antigen) =>
      antigen === "MENINGOCOCCAL_A" ||
      antigen === "MENINGOCOCCAL_W" ||
      antigen === "MENINGOCOCCAL_Y",
  );
  const antigens = [
    ...new Set(
      dose.mapped_antigens.map((antigen) => {
        if (antigen === "MENINGOCOCCAL_C") return hasQuadrivalentMen ? "MEN_ACWY" : "MEN_C";
        return ANTIGEN_CODES[antigen] ?? antigen;
      }),
    ),
  ];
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
  const sourceRegion = areaOnPage(dose.region, index);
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
    source_region: sourceRegion,
    field_regions: buildRowFieldRegions(dose, sourceRegion, index),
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
  invalid = false,
): ExtractedField {
  return {
    anchor_id,
    value,
    confidence,
    read_status: invalid ? "unverifiable" : needs_review ? "needs_review" : "verified",
    needs_review: invalid || needs_review,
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
  chosenRegion: Region | null,
  normalizeRegion: (region: Region | null) => Region | null,
): ExtractedField {
  const entries = headers
    .map((entry) => {
      const { patient, index } = entry;
      const { text, region } = pick(patient);
      const rawConfidence = patient.birth_date_confidence ?? 0;
      const confidence = rawConfidence > 0
        ? (patient.needs_review ? Math.min(rawConfidence, 0.79) : rawConfidence)
        : (patient.needs_review ? 0.7 : 1);
      return {
        text: text.trim(),
        region: entry === chosen ? chosenRegion : normalizeRegion(areaOnPage(region, index)),
        needsReview: patient.needs_review,
        confidence,
      };
    })
    .filter((entry) => entry.text.length > 0);
  const uniqueTexts = [...new Set(entries.map((entry) => entry.text))];
  const value = uniqueTexts.join(", ") || null;
  const fallbackConfidence = chosen.patient.birth_date_confidence && chosen.patient.birth_date_confidence > 0
    ? (chosen.patient.needs_review ? Math.min(chosen.patient.birth_date_confidence, 0.79) : chosen.patient.birth_date_confidence)
    : (chosen.patient.needs_review ? 0.7 : 1);
  if (entries.length === 0) {
    return patientField(
      anchorId,
      null,
      fallbackConfidence,
      chosen.patient.needs_review,
      chosenRegion,
    );
  }
  const confidence = Math.min(...entries.map((entry) => entry.confidence));
  const needsReview = entries.some((entry) => entry.needsReview) || uniqueTexts.length > 1;
  const region = uniqueTexts.length === 1 ? (entries[0]?.region ?? null) : null;
  const invalid = !isValidCommaList(value);
  return patientField(anchorId, value, confidence, needsReview, region, invalid);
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
    const cantonSource = (patient.inferred_canton_from_zip ? chosen : null)
      ?? headers.find((entry) => Boolean(entry.patient.inferred_canton_from_zip));
    const inferredCanton = cantonSource?.patient.inferred_canton_from_zip ?? null;
    if (!session.session_context.pharmacy_canton && inferredCanton && CANTONS[inferredCanton]) {
      session.session_context.pharmacy_canton = inferredCanton;
    }
    const regions = normalizeHeaderRegions(patient, index);
    const cantonRegion =
      inferredCanton && cantonSource
        ? cantonSource === chosen
          ? regions.postal
          : expandSliver(
              areaOnPage(cantonSource.patient.postal_code_region, cantonSource.index),
              MIN_POSTAL_WIDTH,
              MIN_POSTAL_HEIGHT,
            )
        : null;
    session.patient_extracted = {
      birth_date: patientField(
        "patient_birth_date",
        missingBirth ? null : patient.birth_date,
        birthConfidence,
        missingBirth || birthConfidence < 0.85 || patient.needs_review,
        regions.birth,
      ),
      inferred_canton_from_zip: inferredCanton,
      inferred_canton_region: cantonRegion,
      allergies: mergeHeaderTextField(
        "patient_allergies",
        headers,
        (header) => ({ text: header.allergies.map((item) => item.trim()).filter(Boolean).join(", "), region: header.allergies_region }),
        chosen,
        regions.allergies,
        (r) => normalizeCoverBox(r, MIN_ALLERGIES_HEIGHT, TARGET_ALLERGIES_HEIGHT),
      ),
      remarks: mergeHeaderTextField(
        "patient_remarks",
        headers,
        (header) => ({ text: header.remarks ?? "", region: header.remarks_region }),
        chosen,
        regions.remarks,
        (r) => normalizeCoverBox(r, MIN_REMARKS_HEIGHT, TARGET_REMARKS_HEIGHT),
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
