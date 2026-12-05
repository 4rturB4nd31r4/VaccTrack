import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { posix } from "node:path";
import { z } from "zod";

import { applyDateInferenceConfidence, isTwoDigitYearRaw, parseRawDate } from "../src/lib/dates";
import { REFERENCE_DATE } from "../src/lib/session";
import { HttpVisionEngine, VisionExtractionError, type VisionEngine } from "./engine";
import { normalizeVaccine } from "./normalizer";
import {
  BookletExtractionResult,
  VisionTranscription,
  type DatePrecision,
  type ExtractedDose,
  type PatientHeader,
  type VisionDose,
  type VisionPatientHeader,
} from "./schemas";

const MIN_CONFIDENCE = 0.8;
// Residential postal codes on the five fictional covers. These do not identify the pharmacy canton.
const CANTON_BY_ZIP = new Map([
  ["1007", "VD"], ["2000", "NE"], ["3014", "BE"], ["3900", "VS"], ["8003", "ZH"],
]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const YEAR = /^[1-9][0-9]{3}$/;
const DATE_PART = /^[0-9]{1,2}$/;
const ISO_DATE = z.iso.date();
const LOT_CODE = /^[A-Za-z0-9]+(?:[ ._/-][A-Za-z0-9]+)*$/;
const UNKNOWN_LOT = new Set([
  "na", "unknown", "illegible", "unreadable", "illisible", "inconnu",
  "unleserlich", "unlesbar", "unbekannt",
]);
const UNCERTAIN_TEXT = /[?…�]|\.\.\.|\[(?:illegible|unclear|illisible|unleserlich)\]/i;
const PATIENT_REPORT = new RegExp(
  String.raw`(?<![\p{L}\p{N}_])(?:lt\.?\s*pat(?:ient(?:in)?)?|laut\s+pat(?:ient(?:in)?)?` +
    String.raw`|gem[aä]ss\s+pat(?:ient(?:in)?)?|(?:selon|d[’']apr[èe]s)\s+(?:(?:le|la)\s+)?patiente?` +
    String.raw`|rapport[ée]e?\s+par\s+(?:(?:le|la)\s+)?patiente?|patient[- ]reported)(?![\p{L}\p{N}_])`,
  "iu",
);
const COPIED_ENTRY = /(?<![\p{L}\p{N}_])(?:recopi[ée]e?|abgeschrieben|übertragen)(?![\p{L}\p{N}_])/iu;

export interface BookletExtractionOptions {
  mediaType?: string;
  sourceImageName?: string;
  asJsonString?: boolean;
  engine?: VisionEngine;
  signal?: AbortSignal;
}

function parseDate(raw: string | null): [DatePrecision, string | null] {
  if (!raw) return ["illegible", null];

  const parts = raw.trim().split(/\s*[./-]\s*|\s+/);
  const [p0, p1, p2] = parts;
  if (parts.length === 1 && p0 !== undefined && YEAR.test(p0)) return ["year_only", null];

  if (parts.length === 2 && p0 !== undefined && p1 !== undefined) {
    const [month, year] = YEAR.test(p0) ? [p1, p0] : [p0, p1];
    const monthNumber = Number(month);
    if (YEAR.test(year) && DATE_PART.test(month) && monthNumber >= 1 && monthNumber <= 12) {
      return ["month_year", null];
    }
  }

  if (parts.length === 3 && p0 !== undefined && p1 !== undefined && p2 !== undefined) {
    const [day, month, year] = YEAR.test(p0) ? [p2, p1, p0] : [p0, p1, p2];
    if (YEAR.test(year) && DATE_PART.test(month) && DATE_PART.test(day)) {
      const value = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
      if (ISO_DATE.safeParse(value).success) return ["full", value];
    }
  }
  return ["illegible", null];
}

function extractDose(raw: VisionDose, id: string): [ExtractedDose, string[]] {
  const warnings: string[] = [];
  const uncertain = new Set(raw.uncertain_fields);
  const [rawPrecision, rawParsedDate] = parseDate(raw.date_raw);
  const hasUncertainDateChars = UNCERTAIN_TEXT.test(raw.date_raw ?? "");
  // Keep clean year-only ("1968") or month/year ("06.2004") readings as partial rather than illegible
  // even when a vision model lists "date" in uncertain_fields solely because day/month are absent.
  const [datePrecision, parsedDate] =
    uncertain.has("date") &&
    (hasUncertainDateChars || (rawPrecision !== "year_only" && rawPrecision !== "month_year"))
      ? (["illegible", null] as const)
      : ([rawPrecision, rawParsedDate] as const);
  if (datePrecision === "illegible") {
    warnings.push("Data ausente, incerta ou inválida. Confira a data e o ano na caderneta.");
  } else if (datePrecision === "year_only") {
    warnings.push("Data registrada somente com o ano.");
  } else if (datePrecision === "month_year") {
    warnings.push("Data registrada somente com mês e ano.");
  }

  const vaccination = normalizeVaccine(raw.vaccine_raw);
  let antigens = vaccination.mapped_antigens;
  if (uncertain.has("vaccine")) {
    antigens = [];
    warnings.push("Nome da vacina com leitura incerta.");
  } else if (vaccination.needs_review) {
    warnings.push(vaccination.warning ?? "Identificação da vacina requer revisão.");
  }

  let lot = raw.lot_number?.trim() || null;
  if (uncertain.has("lot_number") || (lot && (
    !LOT_CODE.test(lot) || UNKNOWN_LOT.has(lot.toLowerCase().replace(/[ ./_-]/g, ""))
  ))) {
    lot = null;
    warnings.push("Lote ilegível ou incerto.");
  }

  const stamp = uncertain.has("stamp") ? null : raw.has_official_stamp;
  if (stamp === null) warnings.push("Presença de carimbo incerta.");
  if ([raw.notes, raw.vaccine_raw].some((text) => PATIENT_REPORT.test(text ?? ""))) {
    warnings.push("Relato do paciente. Confira a comprovação da aplicação.");
  }
  if (stamp !== true && COPIED_ENTRY.test(raw.notes ?? "")) {
    warnings.push("Entrada copiada sem carimbo confirmado. Confira o registro original.");
  }
  if (uncertain.has("other") || UNCERTAIN_TEXT.test(raw.notes ?? "")) {
    warnings.push("A entrada contém outra anotação incerta.");
  }
  if (raw.confidence === null || raw.confidence < MIN_CONFIDENCE) {
    warnings.push("Confiança de leitura baixa ou não informada.");
  }
  if (raw.needs_review && warnings.length === 0) {
    warnings.push("O motor de visão sinalizou a entrada para conferência.");
  }

  return [{
    id,
    page_section: raw.page_section,
    date_raw: raw.date_raw,
    date_parsed: parsedDate,
    date_precision: datePrecision,
    vaccine_raw: raw.vaccine_raw,
    mapped_antigens: antigens,
    lot_number: lot,
    has_official_stamp: stamp,
    notes: raw.notes,
    confidence: raw.confidence,
    needs_review: warnings.length > 0,
    verified_by_pharmacist: false,
    region: raw.region,
  }, warnings.map((warning) => `Dose ${id}. ${warning}`)];
}

function extractPatient(raw: VisionPatientHeader): [PatientHeader, string[]] {
  const warnings: string[] = [];
  let [, birthDate] = parseDate(raw.birth_date_raw);
  let birthDateConfidence = raw.birth_date_confidence;
  const rawBirth = raw.birth_date_raw?.trim() ?? "";
  if (birthDate === null && isTwoDigitYearRaw(rawBirth) && /^\d{1,2}\.\d{1,2}\.\d{2}$/.test(rawBirth)) {
    const inferred = parseRawDate(rawBirth, { referenceDate: REFERENCE_DATE });
    if (inferred.date_parsed) {
      birthDate = inferred.date_parsed;
      if (birthDateConfidence !== null) {
        birthDateConfidence = applyDateInferenceConfidence(birthDateConfidence, inferred);
      }
      warnings.push("Ano da data de nascimento com 2 dígitos inferido; confirme na caderneta.");
    }
  }
  if (birthDate === null) warnings.push("Data de nascimento ausente, incompleta ou ilegível.");
  if (raw.birth_date_confidence === null || raw.birth_date_confidence < MIN_CONFIDENCE) {
    birthDate = null;
    warnings.push("Confiança de leitura da data de nascimento baixa ou não informada.");
  }
  const zip = /\b(\d{4})\b/.exec(raw.postal_code ?? "")?.[1] ?? "";
  const canton = CANTON_BY_ZIP.get(zip) ?? null;
  if (raw.postal_code && canton === null) {
    warnings.push("Não foi possível identificar o cantão pelo código postal na tabela do pacote.");
  }
  if (raw.needs_review || [...raw.allergies, raw.remarks ?? ""].some((text) => UNCERTAIN_TEXT.test(text))) {
    warnings.push("O cabeçalho contém informações que precisam de conferência.");
  }

  return [{
    birth_date: birthDate,
    birth_date_confidence: birthDateConfidence,
    inferred_canton_from_zip: canton,
    allergies: raw.allergies,
    remarks: raw.remarks,
    needs_review: warnings.length > 0,
    birth_date_region: raw.birth_date_region,
    postal_code_region: raw.postal_code_region,
    allergies_region: raw.allergies_region,
    remarks_region: raw.remarks_region,
  }, warnings];
}

function detectMediaType(image: Buffer): "image/jpeg" | "image/png" {
  const matches = (signature: Buffer) =>
    image.length >= signature.length &&
    signature.every((byte, index) => image[index] === byte);
  if (matches(JPEG_SIGNATURE)) return "image/jpeg";
  if (matches(PNG_SIGNATURE)) return "image/png";
  throw new VisionExtractionError("A imagem da caderneta deve estar em JPEG ou PNG.");
}

export function extractBookletFromBuffer(
imageBytes: Buffer | Uint8Array,
options: BookletExtractionOptions & { asJsonString: true },
): Promise<string>;
export function extractBookletFromBuffer(
imageBytes: Buffer | Uint8Array,
options?: BookletExtractionOptions & { asJsonString?: false },
): Promise<BookletExtractionResult>;
export function extractBookletFromBuffer(
imageBytes: Buffer | Uint8Array,
options: BookletExtractionOptions,
): Promise<BookletExtractionResult | string>;
/** Transcribe a fictional JPEG or PNG in memory on the Node.js server. */
export async function extractBookletFromBuffer(
imageBytes: Buffer | Uint8Array,
options: BookletExtractionOptions = {},
): Promise<BookletExtractionResult | string> {
  const image = Buffer.isBuffer(imageBytes) ? imageBytes : Buffer.from(imageBytes);
  const mediaType = detectMediaType(image);
  if (options.mediaType !== undefined && options.mediaType.trim().toLowerCase() !== mediaType) {
    throw new VisionExtractionError("O mediaType informado não corresponde ao formato da imagem.");
  }
  const imageId = createHash("sha256").update(image).digest("hex").slice(0, 16);
  const sourceImage = posix.basename(options.sourceImageName?.replaceAll("\\", "/") ?? "")
    || (mediaType === "image/png" ? "booklet.png" : "booklet.jpg");
  const engine = options.engine ?? HttpVisionEngine.fromEnv();
  let response: unknown;
  try {
    response = await engine.transcribe(image, mediaType, options.signal);
  } catch (error) {
    if (error instanceof VisionExtractionError) throw error;
    throw new VisionExtractionError("Falha durante a transcrição da imagem.");
  }
  const transcription = VisionTranscription.safeParse(response);
  if (!transcription.success) {
    throw new VisionExtractionError("O motor de visão retornou uma transcrição inválida.");
  }

  const result: BookletExtractionResult = {
    source_image: sourceImage,
    patient: null,
    doses: [],
    warnings: [],
    image_needs_review: transcription.data.image_needs_review,
  };
  if (transcription.data.image_needs_review) {
    result.warnings.push("A imagem precisa de conferência. Algumas entradas podem estar ausentes.");
  }
  if (transcription.data.doses.length === 0) {
    result.warnings.push("Nenhuma dose foi transcrita. Confira a caderneta original.");
  }
  if (transcription.data.patient !== null) {
    const [patient, warnings] = extractPatient(transcription.data.patient);
    result.patient = patient;
    result.warnings.push(...warnings);
  }
  for (const [index, raw] of transcription.data.doses.entries()) {
    const [dose, warnings] = extractDose(raw, `${imageId}-${index + 1}`);
    result.doses.push(dose);
    result.warnings.push(...warnings);
  }
  const validated = BookletExtractionResult.parse(result);
  return options.asJsonString ? JSON.stringify(validated) : validated;
}
