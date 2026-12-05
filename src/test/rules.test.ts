import { describe, expect, it } from "vitest";
import {
  ageOn,
  applyDateInferenceConfidence,
  formatNormalizedDate,
  isTwoDigitYearRaw,
  maskSwissDate,
  parseRawDate,
  parseSwissDate,
} from "@/lib/dates";
import { hasUnresolvedRowNote } from "@/lib/analysis-core";
import { compactSourceText, formatSourceReference } from "@/lib/sourceLinks";
import {
  formatOfficialSources,
  formatPdfPassage,
  parseCantonalWorkbookPassage,
} from "@/lib/sourceDisplay";
import pdfCorpus from "@/data/gsk_pdf_pages.json";
import {
  canConfirmAllEntries,
  canEvaluate,
  canMarkAsOtherVaccine,
  canProceedToTriage,
  confirmAllEntries,
  emptyTriage,
  getBlockers,
  getHistoryStatusDetails,
  hasBlockingValidationError,
  hasIncompleteManualRow,
  inferHistoryStatus,
  isAntigenSelectionValid,
  isEmptyManualRow,
  isManualDraft,
  isRowInvalid,
  isValidCommaList,
  toWirePayload,
} from "@/lib/review";
import { cantonFromSwissPostcode } from "@/lib/swissPostcodes";
import { findExcipientMatches } from "@/lib/excipients";
import {
  cantonChecksAutoimmune,
  getVisibleTriageGroups,
  isPregnancyApplicable,
} from "@/lib/triageRules";
import {
  granularStatusLabel,
  resolveGranularStatus,
} from "@/lib/analysis-copy";
import {
  buildCalendarIcs,
  calendarFilename,
  escapeIcsText,
  foldIcsLine,
  nextDayCompact,
  scheduledReminderItems,
} from "@/lib/calendarReminder";
import { computeAnalysis } from "@/server/analysis";
import { createManualRow, emptySession } from "@/lib/session";
import { inferAntigensFromLabel, matchesVaccineEntry } from "@/lib/vaccineMap";
import { mockAnalysis, mockEvaluate } from "@/mocks/mockEngine";
import { DEMOS, demoSession } from "@/mocks/sampleResponses";

describe("Swiss date entry", () => {
  it("accepts dd.mm.yyyy with optional OCR spacing around dots and sends ISO", () => {
    expect(parseSwissDate("14.03.1992")).toBe("1992-03-14");
    expect(parseSwissDate("14. 03. 1992")).toBe("1992-03-14");
    expect(
      parseRawDate("16. 6. 92", { birthIso: "1992-03-14", referenceDate: "2026-12-05" }).date_parsed,
    ).toBe("1992-06-16");
  });
  it("rejects impossible dates and other formats", () => {
    expect(parseSwissDate("31.02.2020")).toBeNull();
    expect(parseSwissDate("1992-03-14")).toBeNull();
  });
  it("never turns a year-only date into 1 January", () => {
    expect(parseRawDate("1968")).toEqual({
      date_parsed: null,
      date_year: 1968,
      date_month: null,
      date_precision: "year_only",
    });
  });
  it("marks unreadable dates as illegible", () => {
    expect(parseRawDate("1?.0?.202?").date_precision).toBe("illegible");
  });
  it("computes age on the reference date", () => {
    expect(ageOn("1992-03-14", "2026-12-05")).toBe(34);
  });
  it("inserts dots while typing", () => {
    expect(maskSwissDate("11")).toBe("11");
    expect(maskSwissDate("1106")).toBe("11.06");
    expect(maskSwissDate("11061948")).toBe("11.06.1948");
    expect(maskSwissDate("11.06.19489")).toBe("11.06.1948");
  });
});

describe("Vaccine antigen validation", () => {
  it("keeps tetanus, diphtheria, pertussis, and polio/IPV semantically separate", () => {
    expect(inferAntigensFromLabel("Tetanus")).toEqual(["T"]);
    expect(inferAntigensFromLabel("Polio")).toEqual(["IPV"]);
    expect(inferAntigensFromLabel("IPV")).toEqual(["IPV"]);
    expect(inferAntigensFromLabel("dT")).toEqual(["d", "T"]);
    expect(inferAntigensFromLabel("dTpa")).toEqual(["d", "T", "pa"]);
    expect(inferAntigensFromLabel("dTpa")).not.toContain("IPV");
    expect(inferAntigensFromLabel("dTpa-IPV")).toEqual(["d", "T", "pa", "IPV"]);
    expect(inferAntigensFromLabel("dT-IPV")).toEqual(["d", "T", "IPV"]);
  });

  it("does not treat T or IPV as interchangeable when matching a vaccine", () => {
    expect(matchesVaccineEntry({ mapped_antigens: ["T"] }, "dt_dtpa")).toBe(true);
    expect(matchesVaccineEntry({ mapped_antigens: ["IPV"] }, "dt_dtpa")).toBe(false);
    expect(matchesVaccineEntry({ mapped_antigens: ["T"] }, "fsme")).toBe(false);
  });

  it("keeps the B3 IPV distinction between dTpa and dTpa-IPV products", () => {
    expect(isAntigenSelectionValid({
      vaccine_raw: "Boostrix® dTpa",
      mapped_antigens: ["d", "T", "pa"],
    })).toBe(true);
    expect(isAntigenSelectionValid({
      vaccine_raw: "Boostrix® dTpa",
      mapped_antigens: ["d", "T", "pa", "IPV"],
    })).toBe(false);
    expect(isAntigenSelectionValid({
      vaccine_raw: "Boostrix Polio",
      mapped_antigens: ["d", "T", "pa", "IPV"],
    })).toBe(true);
    expect(isAntigenSelectionValid({
      vaccine_raw: "dTpa-IPV",
      mapped_antigens: ["d", "T", "pa"],
    })).toBe(false);
    // Uncertainty markers must never match aliases via token inclusion
    expect(inferAntigensFromLabel("Boostrix® dTpa?")).toBeNull();
    expect(inferAntigensFromLabel("FSME...")).toBeNull();
    expect(isAntigenSelectionValid({
      vaccine_raw: "Boostrix® dTpa?",
      mapped_antigens: ["d", "T", "pa"],
    })).toBe(false);
    expect(isAntigenSelectionValid({
      vaccine_raw: "Custom Tick Shot",
      mapped_antigens: ["FSME"],
    })).toBe(false);
    // MenC maps strictly to MEN_C (never MEN_ACWY)
    expect(inferAntigensFromLabel("MenC")).toEqual(["MEN_C"]);
    expect(inferAntigensFromLabel("NeisVac-C")).toEqual(["MEN_C"]);
    expect(isAntigenSelectionValid({ vaccine_raw: "MenC", mapped_antigens: ["MEN_C"] })).toBe(true);
    expect(isAntigenSelectionValid({ vaccine_raw: "MenC", mapped_antigens: ["MEN_ACWY"] })).toBe(false);
    // Readable non-evaluated travel vaccine can be confirmed as OTHER, but recognized or uncertain labels cannot
    expect(canMarkAsOtherVaccine({ vaccine_raw: "Stamaril" })).toBe(true);
    expect(canMarkAsOtherVaccine({ vaccine_raw: "Stamaril?" })).toBe(false);
    expect(canMarkAsOtherVaccine({ vaccine_raw: "Boostrix" })).toBe(false);
    expect(isAntigenSelectionValid({ vaccine_raw: "Stamaril", mapped_antigens: ["OTHER"] })).toBe(true);
    expect(isAntigenSelectionValid({ vaccine_raw: "Boostrix", mapped_antigens: ["OTHER"] })).toBe(false);
    expect(isAntigenSelectionValid({ vaccine_raw: "Dukor.. 2x", mapped_antigens: ["OTHER"] })).toBe(false);
  });

  it("resolves Swiss postcodes across all 26 cantons while excluding Liechtenstein and foreign enclaves", () => {
    const cases: [string, string][] = [
      ["5000 Aarau", "AG"],
      ["9050 Appenzell", "AI"],
      ["9100 Herisau", "AR"],
      ["3014 Bern", "BE"],
      ["4410 Liestal", "BL"],
      ["4051 Basel", "BS"],
      ["4125 Riehen", "BS"],
      ["1700 Fribourg", "FR"],
      ["1201 Genève", "GE"],
      ["8750 Glarus", "GL"],
      ["7000 Chur", "GR"],
      ["2800 Delémont", "JU"],
      ["2740 Moutier", "JU"],
      ["6003 Luzern", "LU"],
      ["2000 Neuchâtel", "NE"],
      ["6370 Stans", "NW"],
      ["6052 Hergiswil", "NW"],
      ["6060 Sarnen", "OW"],
      ["6390 Engelberg", "OW"],
      ["9000 St. Gallen", "SG"],
      ["8640 Rapperswil", "SG"],
      ["7310 Bad Ragaz", "SG"],
      ["8200 Schaffhausen", "SH"],
      ["4500 Solothurn", "SO"],
      ["4143 Dornach", "SO"],
      ["6430 Schwyz", "SZ"],
      ["8500 Frauenfeld", "TG"],
      ["CH-6900 Lugano", "TI"],
      ["6460 Altdorf", "UR"],
      ["1007 Lausanne", "VD"],
      ["1260 Nyon", "VD"],
      ["3900 Brig", "VS"],
      ["1950 Sion", "VS"],
      ["6300 Zug", "ZG"],
      ["8003 Zürich", "ZH"],
    ];
    for (const [zip, canton] of cases) {
      expect(cantonFromSwissPostcode(zip), zip).toBe(canton);
    }
    expect(cantonFromSwissPostcode("9490 Vaduz")).toBeNull();
    expect(cantonFromSwissPostcode("8238 Büsingen")).toBeNull();
    expect(cantonFromSwissPostcode("6911 Campione")).toBeNull();
    expect(cantonFromSwissPostcode("9999")).toBeNull();
    expect(cantonFromSwissPostcode(null)).toBeNull();
  });

  it("cross-checks excipient allergies strictly per affected vaccine", () => {
    expect(findExcipientMatches("Penicillin, Pollen", null, "influenza")).toEqual([]);
    expect(findExcipientMatches("Keine bekannt", null, "influenza")).toEqual([]);
    expect(findExcipientMatches("Hühnereiweiss", null, "influenza")).toHaveLength(1);
    expect(findExcipientMatches("Hühnereiweiss", null, "fsme")).toHaveLength(1);
    expect(findExcipientMatches("Hühnereiweiss", null, "dt_dtpa")).toEqual([]);
    expect(findExcipientMatches("PEG-2000", null, "covid19")).toHaveLength(1);
    expect(findExcipientMatches("PEG-2000", null, "influenza")).toEqual([]);
    expect(findExcipientMatches("Neomycin", null, "meningococcal")).toHaveLength(1);
    expect(findExcipientMatches("Latex", null, "dt_dtpa")).toHaveLength(1);
    expect(findExcipientMatches("Latex", null, "covid19")).toEqual([]);
  });

  it("blocks canConfirmAllEntries when any active row has an antigen mismatch and unblocks once fixed or ignored", () => {
    const s = demoSession("B5");
    s.vaccinations_extracted[0] = {
      ...s.vaccinations_extracted[0]!,
      vaccine_raw: "Boostrix® dTpa",
      mapped_antigens: ["d", "T", "pa", "IPV"],
    };
    expect(canConfirmAllEntries(s, "30.09.2007")).toBe(false);
    expect(canProceedToTriage(getBlockers(confirmAllEntries(s), "30.09.2007"))).toBe(false);

    s.vaccinations_extracted[0]!.mapped_antigens = ["d", "T", "pa"];
    expect(canConfirmAllEntries(s, "30.09.2007")).toBe(true);
    expect(canProceedToTriage(getBlockers(confirmAllEntries(s), "30.09.2007"))).toBe(true);
  });
});

describe("Two-digit year inference", () => {
  const ref = "2026-12-05";

  it("identifies dot-separated Swiss two-digit year formats without matching smudged slash dates", () => {
    expect(isTwoDigitYearRaw("16.6.92")).toBe(true);
    expect(isTwoDigitYearRaw("3.4.15")).toBe(true);
    expect(isTwoDigitYearRaw("06.92")).toBe(true);
    expect(isTwoDigitYearRaw("16.06.1992")).toBe(false);
    expect(isTwoDigitYearRaw("19/1.16")).toBe(false);
    expect(isTwoDigitYearRaw("1992")).toBe(false);
  });

  it("infers centuries uniquely from patient date of birth and caps confidence at 0.92", () => {
    const p92 = parseRawDate("16.6.92", { birthIso: "1992-03-14", referenceDate: ref });
    expect(p92).toEqual({
      date_parsed: "1992-06-16",
      date_year: 1992,
      date_month: 6,
      date_precision: "full",
      year_inferred: true,
      inference_basis: "birth_date",
      confidence_factor: 0.92,
    });
    expect(applyDateInferenceConfidence(0.98, p92)).toBe(0.92);
    expect(applyDateInferenceConfidence(0.82, p92)).toBe(0.82);

    const p15 = parseRawDate("3.4.15", { birthIso: "1992-03-14", referenceDate: ref });
    expect(p15.date_parsed).toBe("2015-04-03");
    expect(p15.inference_basis).toBe("birth_date");
    expect(p15.confidence_factor).toBe(0.92);
  });

  it("falls back to 122-year max human lifespan (0.85) when unique and 100-year rolling window (0.75) when two centuries fit", () => {
    // 2092 is in the future -> only 1992 fits in [1904-12-05, 2026-12-05]
    const p92 = parseRawDate("16.6.92", { referenceDate: ref });
    expect(p92).toMatchObject({
      date_parsed: "1992-06-16",
      date_year: 1992,
      date_month: 6,
      date_precision: "full",
      year_inferred: true,
      inference_basis: "max_lifespan",
      confidence_factor: 0.85,
    });

    // 1902 is >122 years before 2026-12-05 -> only 2002 fits
    const p02 = parseRawDate("11.3.02", { referenceDate: ref });
    expect(p02).toMatchObject({
      date_parsed: "2002-03-11",
      inference_basis: "max_lifespan",
      confidence_factor: 0.85,
    });

    // Both 1915 and 2015 fall within 122 years -> rolling 100-year window picks 2015 at lower confidence (0.75)
    const p15 = parseRawDate("3.4.15", { referenceDate: ref });
    expect(p15).toMatchObject({
      date_parsed: "2015-04-03",
      inference_basis: "rolling_century",
      confidence_factor: 0.75,
    });

    // Exact reference date 05.12.26 resolves to 2026-12-05 rather than tripping the 100-year boundary
    const pToday = parseRawDate("05.12.26", { referenceDate: ref });
    expect(pToday).toMatchObject({
      date_parsed: "2026-12-05",
      inference_basis: "rolling_century",
      confidence_factor: 0.75,
    });

    // Day after reference date in current year (06.12.26) cannot be 2026 -> uniquely 1926
    const pPast = parseRawDate("06.12.26", { referenceDate: ref });
    expect(pPast).toMatchObject({
      date_parsed: "1926-12-06",
      inference_basis: "max_lifespan",
      confidence_factor: 0.85,
    });
  });

  it("fails closed when a centenarian's lifetime spans two matching years or when a date falls outside lifetime", () => {
    // Born 1920-01-10: both 1922-04-03 and 2022-04-03 fall within [1920-01-10, 2026-12-05]
    const ambiguous = parseRawDate("3.4.22", { birthIso: "1920-01-10", referenceDate: ref });
    expect(ambiguous).toMatchObject({
      date_parsed: null,
      date_year: null,
      date_precision: "illegible",
      inference_basis: "ambiguous",
      confidence_factor: 0.4,
    });

    // Born 1992-03-14: 1984 is before birth, 2084 is after reference date -> out_of_range
    const outOfRange = parseRawDate("14.5.84", { birthIso: "1992-03-14", referenceDate: ref });
    expect(outOfRange).toMatchObject({
      date_parsed: null,
      date_year: null,
      date_precision: "illegible",
      inference_basis: "out_of_range",
      confidence_factor: 0.3,
    });
  });

  it("infers mm.yy without inventing a day, validates leap years, and rejects invalid calendar dates", () => {
    const my = parseRawDate("06.92", { birthIso: "1992-03-14", referenceDate: ref });
    expect(my).toEqual({
      date_parsed: null,
      date_year: 1992,
      date_month: 6,
      date_precision: "month_year",
      year_inferred: true,
      inference_basis: "birth_date",
      confidence_factor: 0.92,
    });

    // 1992 is a leap year; 1993 is not
    expect(parseRawDate("29.2.92", { birthIso: "1990-01-01", referenceDate: ref }).date_parsed).toBe("1992-02-29");
    expect(parseRawDate("29.2.93", { birthIso: "1990-01-01", referenceDate: ref })).toEqual({
      date_parsed: null,
      date_year: null,
      date_month: null,
      date_precision: "illegible",
    });

    // Impossible date 31.02.92 is plain illegible without an inference_basis
    expect(parseRawDate("31.02.92", { birthIso: "1990-01-01", referenceDate: ref })).toEqual({
      date_parsed: null,
      date_year: null,
      date_month: null,
      date_precision: "illegible",
    });

    // Mixed separator stays illegible
    expect(parseRawDate("19/1.16", { birthIso: "1992-03-14", referenceDate: ref }).date_precision).toBe("illegible");
  });

  it("normalizes all parsed full/month-year demo rows to dd.mm.yyyy, caps inferred confidence, and strips frontend-only fields on wire export", () => {
    const b1 = demoSession("B1");
    const fsmeRow = b1.vaccinations_extracted.find((v) => v.id === "vac_10");
    const mmrRow = b1.vaccinations_extracted.find((v) => v.id === "vac_09");
    const hbvRow = b1.vaccinations_extracted.find((v) => v.id === "vac_13");
    expect(fsmeRow?.date_raw).toBe("03.04.2015");
    expect(fsmeRow?.date_inferred_from).toBe("3.4.15");
    expect(mmrRow?.date_raw).toBe("12.09.1997");
    expect(mmrRow?.date_inferred_from).toBe("12.9.97");
    // 4-digit year with single-digit month (14.6.2004) normalizes to dd.mm.yyyy without being marked inferred
    expect(hbvRow?.date_raw).toBe("14.06.2004");
    expect(hbvRow?.date_inferred_from).toBeUndefined();

    const b3 = demoSession("B3");
    expect(b3.vaccinations_extracted.find((v) => v.id === "b3_vac_02")?.date_raw).toBe("02.07.1990");
    expect(b3.vaccinations_extracted.find((v) => v.id === "b3_vac_06")?.date_raw).toBe("06.03.2000");

    const b5 = demoSession("B5");
    const shortRow = b5.vaccinations_extracted.find((v) => v.id === "b5_vac_01");
    const fullRow = b5.vaccinations_extracted.find((v) => v.date_raw === "12.09.2026");
    expect(shortRow?.date_raw).toBe("30.11.2007");
    expect(shortRow?.date_inferred_from).toBe("30.11.07");
    expect(shortRow?.confidence).toBe(0.92);
    expect(shortRow?.ocr_confidence).toBe(0.97);
    expect(fullRow?.confidence).toBe(0.97);
    expect(fullRow?.date_inferred_from).toBeUndefined();
    expect(fullRow?.ocr_confidence).toBeUndefined();

    expect(
      formatNormalizedDate(parseRawDate("06.92", { birthIso: "1992-03-14", referenceDate: ref })),
    ).toBe("06.1992");
    expect(formatNormalizedDate(parseRawDate("14.6.2004", { referenceDate: ref }))).toBe("14.06.2004");
    expect(formatNormalizedDate(parseRawDate("6.2004", { referenceDate: ref }))).toBe("06.2004");
    expect(formatNormalizedDate(parseRawDate("1977", { referenceDate: ref }))).toBeNull();

    const wire = toWirePayload(b5);
    expect(
      wire.vaccinations_extracted.every(
        (v) => !("ocr_confidence" in v) && !("date_inferred_from" in v),
      ),
    ).toBe(true);
  });
});

describe("Evaluate is blocked until review", () => {
  it("blocks when no vaccines are selected and evaluates only selected vaccines in mockAnalysis", () => {
    const p = demoSession("B5");
    p.vaccinations_extracted = p.vaccinations_extracted.map((v) => ({
      ...v,
      verified_by_pharmacist: true,
    }));
    p.session_context.requested_vaccines = [];
    const blockers = getBlockers(p, "30.09.2007");
    expect(blockers.noVaccines).toBe(true);
    expect(canProceedToTriage(blockers)).toBe(true);
    expect(canEvaluate(blockers)).toBe(false);

    // Missing canton still allows moving from Review to Triage, while blocking final evaluation
    p.session_context.pharmacy_canton = "";
    p.session_context.requested_vaccines = ["herpes_zoster", "rsv"];
    expect(canProceedToTriage(getBlockers(p, "30.09.2007"))).toBe(true);
    expect(canEvaluate(getBlockers(p, "30.09.2007"))).toBe(false);

    p.session_context.pharmacy_canton = "VD";
    expect(canEvaluate(getBlockers(p, "30.09.2007"))).toBe(true);
    expect(mockAnalysis(p).vaccines.map((v) => v.id)).toEqual(["herpes_zoster", "rsv"]);
  });
  it("blocks while a needs-review row is unconfirmed", () => {
    const p = demoSession("B1");
    expect(canEvaluate(getBlockers(p, "14.03.1992"))).toBe(false);
  });
  it("blocks illegible rows even if confirmed, and allows once every review row is fixed/confirmed or ignored", () => {
    const p = demoSession("B1");
    // B1 vac_12 ("19/1.16") is illegible and must remain blocked even if confirmAllEntries is invoked
    const afterConfirmAll = confirmAllEntries(p);
    const vac12 = afterConfirmAll.vaccinations_extracted.find((v) => v.id === "vac_12")!;
    expect(isRowInvalid(vac12)).toBe(true);
    expect(vac12.verified_by_pharmacist).toBe(false);
    expect(hasBlockingValidationError(afterConfirmAll, "14.03.1992")).toBe(true);
    expect(canProceedToTriage(getBlockers(afterConfirmAll, "14.03.1992"))).toBe(false);
    expect(canEvaluate(getBlockers(afterConfirmAll, "14.03.1992"))).toBe(false);

    // Ignoring the illegible row unblocks triage and evaluation
    vac12.ignored = true;
    expect(hasBlockingValidationError(afterConfirmAll, "14.03.1992")).toBe(false);
    expect(canProceedToTriage(getBlockers(afterConfirmAll, "14.03.1992"))).toBe(true);
    expect(canEvaluate(getBlockers(afterConfirmAll, "14.03.1992"))).toBe(true);
  });
  it("treats newly added empty manual rows as neutral drafts, gates adding another row, and distinguishes typed illegible dates", () => {
    const manual = createManualRow();
    expect(isEmptyManualRow(manual)).toBe(true);
    expect(isManualDraft(manual)).toBe(true);
    expect(hasIncompleteManualRow([manual])).toBe(true);

    const session = emptySession("ZH");
    session.vaccinations_extracted = [manual];
    const blockers = getBlockers(session, "14.03.1992");
    expect(blockers.incompleteManualRows).toEqual([manual.id]);
    expect(blockers.invalidRows).toEqual([]);
    expect(canProceedToTriage(blockers)).toBe(false);

    // Filling date + vaccine completes the manual row and re-enables adding another dose
    const filled = {
      ...manual,
      date_raw: "12.03.2022",
      date_parsed: "2022-03-12",
      date_year: 2022,
      date_month: 3,
      date_precision: "full" as const,
      vaccine_raw: "Boostrix",
      mapped_antigens: ["d", "T", "pa"],
    };
    expect(isEmptyManualRow(filled)).toBe(false);
    expect(isManualDraft(filled)).toBe(false);
    expect(hasIncompleteManualRow([filled])).toBe(false);

    // Typing a smudged date into a manual row transitions it from draft to invalid (red error)
    const badManual = { ...manual, date_raw: "19/1.16", date_precision: "illegible" as const };
    expect(isEmptyManualRow(badManual)).toBe(false);
    expect(isManualDraft(badManual)).toBe(false);
    expect(hasIncompleteManualRow([badManual])).toBe(true);
  });
  it("validates Allergies and Remarks as comma-separated lists and blocks malformed values like Penicillin?", () => {
    expect(isValidCommaList(null)).toBe(true);
    expect(isValidCommaList("")).toBe(true);
    expect(isValidCommaList("Penicillin")).toBe(true);
    expect(isValidCommaList("Penicillin, Latex, Hühnereiweiss")).toBe(true);
    expect(isValidCommaList("Diabetes Typ 2, Blutverdünner")).toBe(true);
    expect(isValidCommaList("Penicillin?")).toBe(false);
    expect(isValidCommaList("Penicillin; Latex")).toBe(false);
    expect(isValidCommaList("Penicillin,")).toBe(false);
    expect(isValidCommaList("Penicillin, , Latex")).toBe(false);
    expect(isValidCommaList("Penicillin\nLatex")).toBe(false);
    expect(isValidCommaList("[illegible]")).toBe(false);

    const b3 = demoSession("B3");
    expect(hasBlockingValidationError(b3, "11.06.1948")).toBe(true);
    expect(getBlockers(b3, "11.06.1948").allergiesMalformed).toBe(true);
    expect(canProceedToTriage(getBlockers(b3, "11.06.1948"))).toBe(false);
    // confirmAllEntries must not verify a malformed Allergies field
    expect(confirmAllEntries(b3).patient_extracted.allergies.verified_by_pharmacist).toBe(false);

    // Fixing "Penicillin?" to "Penicillin" clears the malformation
    b3.patient_extracted.allergies.value = "Penicillin";
    const confirmed = confirmAllEntries(b3);
    expect(confirmed.patient_extracted.allergies.verified_by_pharmacist).toBe(true);
    expect(canProceedToTriage(getBlockers(confirmed, "11.06.1948"))).toBe(true);
  });
  it("formats verbose BAG/pharmaSuisse URLs into compact localized references without raw URLs in prose", () => {
    const url =
      "https://www.bag.admin.ch/dam/de/sd-web/Oj0BSN-w-Ggs/Schweizerischer%20Impfplan_2026_DE_Web_final%20(3).pdf#page=22";
    expect(formatSourceReference(url, "en")).toEqual({
      label: "FOPH Vaccination Plan 2026 · p. 22",
      url,
    });
    expect(formatSourceReference(url, "de")).toEqual({
      label: "BAG Impfplan 2026 · S. 22",
      url,
    });
    expect(compactSourceText(`Check ${url}.`, "en")).toBe("Check FOPH Vaccination Plan 2026 · p. 22.");
  });
  it("de-columnizes two-column BAG PDF pages, rejoins wrapped hyphens, and localizes official sources & cantonal workbook rows", () => {
    const p24 = pdfCorpus.documents
      .find((d) => d.source_id === "D01")!
      .pages.find((p) => p.page === 24)!.passage;
    const cleaned = formatPdfPassage(p24);
    expect(cleaned).not.toContain("Bundesamt für Gesundheit");
    expect(cleaned).toContain("erhöhten Erkrankungs- und Komplikationsrisiko");
    expect(cleaned).toContain("Immunschwäche");
    // Left and right columns are separated sequentially rather than interleaved on the same line
    const leftHeadingIdx = cleaned.indexOf("d) Herpes Zoster:");
    const rightHeadingIdx = cleaned.indexOf("Impfschema gegen Herpes Zoster");
    expect(leftHeadingIdx).toBeGreaterThanOrEqual(0);
    expect(rightHeadingIdx).toBeGreaterThan(leftHeadingIdx + 200);

    const workbookPassage = [
      "Key: NE|Herpes zoster (shingles)",
      "Canton: NE",
      "Canton name: Neuchâtel",
      "Vaccine: Herpes zoster (shingles)",
      "Pharmacist may vaccinate: Allowed",
      "Min. age: 65",
      "Prescription needed: No, if the canton's general conditions are met (see Cantons)",
      "Vaccine-specific note: (empty)",
      "Source: Arrêté NE",
      "Source URL: https://www.bag.admin.ch/de/schweizerischer-impfplan",
      "Source date: 05.09.2023",
      "Status: Confirmed",
    ].join("\n");
    const parsedFr = parseCantonalWorkbookPassage(workbookPassage, "fr")!;
    expect(parsedFr.fields).toEqual(
      expect.arrayContaining([
        { label: "Canton", value: "NE · Neuchâtel" },
        { label: "Autorisation pharmacie", value: "Autorisé" },
        { label: "Âge minimal", value: "65 ans" },
        { label: "Ordonnance", value: "Non, si les conditions générales cantonales sont remplies" },
      ]),
    );
    expect(parsedFr.fields.some((f) => f.value.includes("(empty)"))).toBe(false);
    expect(parsedFr.link?.url).toBe("https://www.bag.admin.ch/de/schweizerischer-impfplan");

    const formattedFr = formatOfficialSources(
      [
        {
          document: "Schweizerischer Impfplan 2026",
          version_date: "Stand Februar 2026",
          passage: p24,
        },
        {
          document: "Cantonal table: vaccinations allowed in pharmacies (8 vaccines × 26 cantons)",
          version_date: "Freeze date 02.12.2026",
          passage: workbookPassage,
        },
      ],
      "herpes_zoster",
      "fr",
    );
    expect(formattedFr[0]).toMatchObject({
      title: "Plan de vaccination suisse 2026 (OFSP / CFV)",
      originalTitle: "Schweizerischer Impfplan 2026",
      version: "État février 2026",
      originalLang: "DE",
    });
    expect(formattedFr[0]!.summary).toContain("65 ans");
    expect(formattedFr[1]).toMatchObject({
      title: "Règle cantonale (vaccin en pharmacie)",
      version: "Gel des données 02.12.2026",
      originalLang: "EN",
    });

    // All cantonal workbook Status, General conditions, and Source annotations localize in IT/FR/DE
    const beGeneralPassage = [
      "Canton: BE",
      "Canton name: Bern",
      "General conditions: Healthy persons from 16 (GesV Art. 19). Since 01.01.2026: influenza, TBE, hepatitis A/B, diphtheria, tetanus, pertussis, polio, COVID-19 and further vaccinations per the Swiss vaccination plan.",
      "Source: Gesundheitsverordnung BE (BSG 811.111) Art. 19; summary by Apothekerverband des Kantons Bern",
      "Source URL: https://apobern.ch/dienstleistungen/",
      "Source date: 01.01.2026",
      "Status: Confirmed (cantonal text + pharmaSuisse)",
    ].join("\n");
    const parsedBeIt = parseCantonalWorkbookPassage(beGeneralPassage, "it")!;
    expect(parsedBeIt.fields).toEqual(
      expect.arrayContaining([
        { label: "Stato di verifica", value: "Confermato (testo cantonale + pharmaSuisse)" },
        {
          label: "Fonte cantonale",
          value: "Gesundheitsverordnung BE (BSG 811.111) Art. 19; sintesi: Apothekerverband des Kantons Bern",
        },
      ]),
    );
    expect(
      parsedBeIt.fields.find((f) => f.label === "Condizioni generali")?.value,
    ).toContain("Persone sane dai 16 anni");
    expect(parsedBeIt.link).toEqual({
      label: "Fonte cantonale (apobern.ch)",
      url: "https://apobern.ch/dienstleistungen/",
    });
  });
  it("resolves granular clinical status badges (up to date, not indicated, booster due, catch-up needed, information missing) without altering the API contract", () => {
    const b3 = confirmAllEntries(demoSession("B3"));
    b3.patient_extracted.allergies.value = "Penicillin";
    b3.patient_extracted.allergies.verified_by_pharmacist = true;
    b3.patient_extracted.allergies.needs_review = false;
    b3.patient_extracted.allergies.read_status = "verified";
    b3.session_context.app_language = "en";
    b3.pharmacist_triage = {
      is_pregnant: false,
      is_immunocompromised: false,
      has_autoimmune_disease: false,
      has_chronic_condition: false,
      risk_conditions: [],
      has_severe_vaccine_allergy: false,
      has_acute_severe_illness: false,
      is_post_exposure: false,
      has_medical_prescription: false,
      lives_or_visits_fsme_risk_area: false,
      close_contact_infant_under_6m: false,
      has_confirmed_covid19_infection_last_six_months: false,
    };

    const res = computeAnalysis(b3);
    const byId = (id: string) => res.vaccines.find((v) => v.id === id)!;

    expect(resolveGranularStatus(byId("influenza"), "en")).toBe("booster_due");
    expect(granularStatusLabel("en", "booster_due")).toBe("Booster due");
    expect(resolveGranularStatus(byId("covid19"), "en")).toBe("booster_due");
    expect(resolveGranularStatus(byId("pneumococcal"), "en")).toBe("catch_up_needed");
    expect(granularStatusLabel("en", "catch_up_needed")).toBe("Catch-up needed");
    expect(resolveGranularStatus(byId("rsv"), "en")).toBe("catch_up_needed");
    expect(resolveGranularStatus(byId("herpes_zoster"), "en")).toBe("up_to_date");
    expect(resolveGranularStatus(byId("fsme"), "en")).toBe("not_indicated");
    expect(granularStatusLabel("en", "not_indicated", "pharmacist")).toBe("Not indicated");
    expect(granularStatusLabel("en", "not_indicated", "patient")).toBe("Not needed now");
    expect(resolveGranularStatus(byId("dtp"), "en")).toBe("information_missing");
    expect(granularStatusLabel("en", "information_missing")).toBe("Information missing");

    // Incomplete DTP primary series resolves to catch_up_needed, while overdue post-primary booster resolves to booster_due
    expect(
      resolveGranularStatus(
        {
          id: "dtp",
          status: "action_needed",
          decision: { code: "due_now", headline: "", next_due_date: null, next_due_label: "Immediate", booklet_check_hint: null },
          calculation: { available: true, steps: ["Age: 34 years", "Documented primary series: 2 of 3 doses documented."] },
        },
        "en",
      ),
    ).toBe("catch_up_needed");
    expect(
      resolveGranularStatus(
        {
          id: "dtp",
          status: "action_needed",
          decision: { code: "due_now", headline: "", next_due_date: null, next_due_label: "Immediate", booklet_check_hint: null },
          calculation: { available: true, steps: ["Last documented dose: 01.05.2000", "Interval in the vaccination plan: 20 years"] },
        },
        "en",
      ),
    ).toBe("booster_due");
  });

  it("generates RFC 5545-compliant, privacy-safe .ics calendar reminders with proper date rollover and UTF-8 75-octet folding", () => {
    expect(nextDayCompact("2031-12-31")).toBe("20320101");
    expect(nextDayCompact("2028-02-28")).toBe("20280229");
    expect(escapeIcsText("A; B, C\\D\nE")).toBe("A\\; B\\, C\\\\D\\nE");

    const longUtf8 = `DESCRIPTION:${"Rappel vaccinal\u202f: Diphtérie / tétanos / coqueluche (± polio) ".repeat(3)}`;
    const folded = foldIcsLine(longUtf8);
    const encoder = new TextEncoder();
    for (const part of folded.split("\r\n")) {
      expect(encoder.encode(part).length).toBeLessThanOrEqual(75);
    }

    const single = [{ id: "dtp", name: "Diphtheria / tetanus / pertussis (± polio)", nextDueDate: "2029-06-04", canton: "VD" }];
    const ics = buildCalendarIcs(single, "en", "2026-12-05")!;
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART;VALUE=DATE:20290604\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20290605\r\n");
    expect(ics).toContain("UID:vacctracker-dtp-20290604@vacctracker.local\r\n");
    expect(ics).toContain("TRIGGER:-P14D\r\n");
    expect(ics).toContain("VaccTracker");
    expect(calendarFilename(single, "en", "2026-12-05")).toBe("VaccTracker_Reminder_dtp_2029-06-04.ics");
    expect(calendarFilename(single, "fr", "2026-12-05")).toBe("VaccTracker_Rappel_dtp_2029-06-04.ics");
    expect(calendarFilename(single, "de", "2026-12-05")).toBe("VaccTracker_Erinnerung_dtp_2029-06-04.ics");

    // Multi-event calendar combines all scheduled_future vaccines and rejects invalid dates
    const multi = [
      ...single,
      { id: "fsme", name: "Tick-borne encephalitis (TBE)", nextDueDate: "2032-03-12", canton: "VD" },
    ];
    const multiIcs = buildCalendarIcs(multi, "fr", "2026-12-05")!;
    expect(multiIcs.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(calendarFilename(multi, "fr", "2026-12-05")).toBe("VaccTracker_Rappels_2026-12-05.ics");
    expect(buildCalendarIcs([], "en")).toBeNull();
    expect(buildCalendarIcs([{ id: "dtp", name: "DTP", nextDueDate: "2029-02-30" }], "en")).toBeNull();

    // Only scheduled_future vaccines with valid ISO dates are extracted
    const b5 = confirmAllEntries(demoSession("B5"));
    b5.pharmacist_triage.is_pregnant = false;
    b5.pharmacist_triage.is_immunocompromised = false;
    b5.pharmacist_triage.has_autoimmune_disease = false;
    b5.pharmacist_triage.has_chronic_condition = false;
    b5.pharmacist_triage.has_severe_vaccine_allergy = false;
    b5.pharmacist_triage.has_acute_severe_illness = false;
    b5.pharmacist_triage.is_post_exposure = false;
    b5.pharmacist_triage.lives_or_visits_fsme_risk_area = false;
    b5.pharmacist_triage.close_contact_infant_under_6m = false;
    b5.pharmacist_triage.has_confirmed_covid19_infection_last_six_months = false;
    const b5Res = computeAnalysis(b5);
    expect(scheduledReminderItems(b5Res.vaccines, "VD")).toEqual([
      expect.objectContaining({ id: "dtp", nextDueDate: "2029-06-04", canton: "VD" }),
    ]);
  });
  it("blocks on an invalid birth date", () => {
    const p = demoSession("B1");
    p.vaccinations_extracted = p.vaccinations_extracted.map((v) => ({
      ...v,
      verified_by_pharmacist: true,
    }));
    expect(canEvaluate(getBlockers(p, "14.13.1992"))).toBe(false);
  });
  it("does not send ignored rows, and records has_ignored_entries for status inference", () => {
    const p = demoSession("B1");
    const first = p.vaccinations_extracted[0];
    if (first) first.ignored = true;
    const wire = toWirePayload(p);
    expect(wire.vaccinations_extracted.find((v) => v.id === first?.id)).toBeUndefined();
    expect(wire.has_ignored_entries).toBe(true);
    expect(inferHistoryStatus(wire)).toBe("partial_booklet");
  });
});

describe("Automatic booklet status inference", () => {
  it("infers Full booklet, Missing information, Entered manually, and No booklet from session data", () => {
    // Full booklet (B5 has all full dates once confirmed)
    const b5 = demoSession("B5");
    b5.vaccinations_extracted = b5.vaccinations_extracted.map((v) => ({
      ...v,
      verified_by_pharmacist: true,
    }));
    expect(inferHistoryStatus(b5)).toBe("from_booklet");

    // Missing information from booklet (B2 has a year-only dose)
    const b2 = demoSession("B2");
    b2.vaccinations_extracted = b2.vaccinations_extracted.map((v) => ({
      ...v,
      verified_by_pharmacist: true,
    }));
    expect(inferHistoryStatus(b2)).toBe("partial_booklet");

    // Entered manually (no booklet photos, manually entered doses)
    const manual = emptySession("ZH");
    manual.vaccinations_extracted = [
      {
        id: "man_1",
        source: "manual",
        page_section: "—",
        date_raw: "01.10.2025",
        date_parsed: "2025-10-01",
        date_year: 2025,
        date_month: 10,
        date_precision: "full",
        vaccine_raw: "Boostrix",
        mapped_antigens: ["d", "T", "pa"],
        lot_number: null,
        has_official_stamp: false,
        notes: null,
        confidence: 1,
        read_status: "verified",
        needs_review: false,
        verified_by_pharmacist: true,
        source_region: null,
        field_regions: null,
      },
    ];
    expect(inferHistoryStatus(manual)).toBe("manual_entry");

    // No booklet (no photos, no doses)
    expect(inferHistoryStatus(emptySession("ZH"))).toBe("unknown_no_booklet");
    expect(getHistoryStatusDetails(b5)).toEqual([]);

    // Specific booklet gaps report exact incomplete rows, self-reported notes, ignored rows, and patient notes
    const b3 = demoSession("B3");
    b3.patient_extracted.allergies.value = "Penicillin";
    const b3Gaps = getHistoryStatusDetails(b3);
    expect(b3Gaps.find((g) => g.code === "partial_dates")?.items).toContain("1968 · Tetanus");
    expect(b3Gaps.find((g) => g.code === "unverified_notes")?.items).toContain("1968 · Tetanus (lt. Pat.)");
    expect(b3Gaps.find((g) => g.code === "patient_notes")?.items).toEqual(["Penicillin"]);

    // Localized booklet gaps localize standard notes/generic labels and never emit double parentheses like "((recopié))"
    const b2Localized = demoSession("B2");
    const b2EnGaps = getHistoryStatusDetails(b2Localized, "en");
    expect(b2EnGaps.find((g) => g.code === "partial_dates")?.items).toEqual(["1977 · Tetanus booster"]);
    expect(b2EnGaps.find((g) => g.code === "unverified_notes")?.items).toEqual([
      "1977 · Tetanus booster (copied entry)",
    ]);
    const b2FrGaps = getHistoryStatusDetails(b2Localized, "fr");
    expect(b2FrGaps.find((g) => g.code === "unverified_notes")?.items).toEqual([
      "1977 · rappel Tétanos (recopié)",
    ]);
    const b2DeGaps = getHistoryStatusDetails(b2Localized, "de");
    expect(b2DeGaps.find((g) => g.code === "unverified_notes")?.items).toEqual([
      "1977 · Tetanus-Auffrischung (übertragen)",
    ]);
    const b2ItGaps = getHistoryStatusDetails(b2Localized, "it");
    expect(b2ItGaps.find((g) => g.code === "unverified_notes")?.items).toEqual([
      "1977 · richiamo Tetano (ricopiato)",
    ]);
    const b3EnGaps = getHistoryStatusDetails(b3, "en");
    expect(b3EnGaps.find((g) => g.code === "unverified_notes")?.items).toEqual([
      "1968 · Tetanus (self-reported)",
    ]);

    const b1 = demoSession("B1");
    b1.vaccinations_extracted.find((r) => r.id === "vac_12")!.ignored = true;
    expect(getHistoryStatusDetails(b1).find((g) => g.code === "ignored_rows")?.items).toEqual([
      "19/1.16 · FSME Immun",
    ]);

    // Negative patient notes ("Keine bekannt", "Aucune", "RAS") should not be surfaced as clinical notes to clarify
    const negNote = demoSession("B5");
    negNote.patient_extracted.allergies.value = "Keine bekannt";
    negNote.patient_extracted.remarks.value = "RAS";
    expect(getHistoryStatusDetails(negNote).find((g) => g.code === "patient_notes")).toBeUndefined();
  });
});

describe("Tri-state triage", () => {
  it("starts clinical questions as not asked (null), never false", () => {
    const t = emptyTriage();
    expect(t.is_pregnant).toBeNull();
    expect(t.is_immunocompromised).toBeNull();
    expect(t.has_autoimmune_disease).toBeNull();
    expect(t.has_chronic_condition).toBeNull();
    expect(t.has_severe_vaccine_allergy).toBeNull();
    expect(t.has_acute_severe_illness).toBeNull();
    expect(t.is_post_exposure).toBeNull();
    expect(t.lives_or_visits_fsme_risk_area).toBeNull();
    expect(t.close_contact_infant_under_6m).toBeNull();
    expect(t.has_confirmed_covid19_infection_last_six_months).toBeNull();
    expect(t.has_medical_prescription).toBe(false);
  });
});

describe("Mock vs real analysis parity and row-note filtering", () => {
  it("allows benign administrative dose-sequence notes while failing closed on clinical or copied notes", () => {
    expect(hasUnresolvedRowNote("1re dose")).toBe(false);
    expect(hasUnresolvedRowNote("1/2")).toBe(false);
    expect(hasUnresolvedRowNote("Auffrischung")).toBe(false);
    expect(hasUnresolvedRowNote("1.")).toBe(false);
    expect(hasUnresolvedRowNote("Pneumokokken PPV23")).toBe(false);
    expect(hasUnresolvedRowNote("lt. Pat.")).toBe(true);
    expect(hasUnresolvedRowNote("(recopié)")).toBe(true);
    expect(hasUnresolvedRowNote("Swelling after dose")).toBe(true);
  });

  it("matches mockAnalysis and computeAnalysis verdicts identically across all five fictional booklets (B1–B5)", () => {
    for (const { id } of DEMOS) {
      const s = confirmAllEntries(demoSession(id));
      s.session_context.app_language = "de";
      s.pharmacist_triage = {
        is_pregnant: false,
        is_immunocompromised: false,
        has_autoimmune_disease: false,
        has_chronic_condition: false,
        risk_conditions: [],
        has_severe_vaccine_allergy: false,
        has_acute_severe_illness: false,
        is_post_exposure: false,
        has_medical_prescription: false,
        lives_or_visits_fsme_risk_area: true,
        close_contact_infant_under_6m: false,
        has_confirmed_covid19_infection_last_six_months: false,
      };
      const mock = mockAnalysis(s);
      const real = computeAnalysis(s);
      const project = (r: typeof real) =>
        r.vaccines.map((v) => ({
          id: v.id,
          status: v.status,
          code: v.decision.code,
          next: v.decision.next_due_date,
          label: v.decision.next_due_label,
          perm: v.pharmacy_permission.status,
          okp: v.insurance_okp_2027.covered_without_rx,
        }));
      expect(mock.patient_summary).toEqual(real.patient_summary);
      expect(project(mock)).toEqual(project(real));
      // No raw URLs should leak into headline or patient_explainer prose, and every decided card must include calculation steps
      for (const vaccine of real.vaccines) {
        expect(vaccine.decision.headline).not.toMatch(/https?:\/\//);
        expect(vaccine.patient_explainer).not.toMatch(/https?:\/\//);
        if (vaccine.status !== "unknown") {
          expect(vaccine.calculation.available).toBe(true);
          expect(vaccine.calculation.steps.length).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe("GSK fictional booklets (B1–B5) consistency", () => {
  it("maps each booklet to its official canton and local booklet image path", () => {
    expect(DEMOS.map((d) => [d.id, d.canton])).toEqual([
      ["B1", "ZH"],
      ["B2", "NE"],
      ["B3", "BE"],
      ["B4", "VS"],
      ["B5", "VD"],
    ]);
    for (const d of DEMOS) {
      const s = demoSession(d.id);
      expect(s.session_context.pharmacy_canton).toBe(d.canton);
      expect(s.patient_extracted.inferred_canton_from_zip).toBe(d.canton);
      expect(s.patient_extracted.inferred_canton_region?.page_index).toBe(0);
      expect(s.booklet_pages.length).toBeGreaterThanOrEqual(2);
      for (const pg of s.booklet_pages) {
        expect(pg.src).toMatch(/^\/booklets\/B[1-5]_.*\.jpg$/);
      }
    }
    expect(demoSession("B3").patient_extracted.allergies.value).toBe("Penicillin?");
  });

  it("maps manual Swiss vaccine brand labels and sticker subtitles to canonical antigens", () => {
    expect(inferAntigensFromLabel("Boostrix")).toEqual(["d", "T", "pa"]);
    expect(inferAntigensFromLabel("Boostrix® Polio dTpa-IPV")).toEqual(["d", "T", "pa", "IPV"]);
    expect(inferAntigensFromLabel("Revaxis® dT-IPV")).toEqual(["d", "T", "IPV"]);
    expect(inferAntigensFromLabel("Efluelda® Grippe Hochdosis")).toEqual(["INFLUENZA"]);
    expect(inferAntigensFromLabel("Shingrix® Zona (Herpès zoster)")).toEqual(["HZ"]);
    expect(inferAntigensFromLabel("Bexsero")).toEqual(["MEN_B"]);
    expect(inferAntigensFromLabel("Gardasil 9")).toEqual(["HPV"]);
    expect(inferAntigensFromLabel("Revaxis?")).toBeNull();
  });
});

describe("Cantonal & federal rules matrix (freeze 02.12.2026)", () => {
  it("enforces NE Herpes Zoster min age 65 and NE cantonal conflicts over pharmaSuisse", () => {
    const b2 = demoSession("B2");
    b2.vaccinations_extracted = b2.vaccinations_extracted.map((v) => ({
      ...v,
      verified_by_pharmacist: true,
    }));
    const res67 = mockEvaluate(toWirePayload(b2));
    const hz67 = res67.vaccine_assessments.find((v) => v.vaccine_key === "herpes_zoster");
    const pneumo = res67.vaccine_assessments.find((v) => v.vaccine_key === "pneumococcal");
    const meningo = res67.vaccine_assessments.find((v) => v.vaccine_key === "meningococcal");

    expect(hz67?.pharmacy_permission).toBe("allowed_no_prescription");
    expect(hz67?.cantonal_min_age).toBe(65);
    expect(hz67?.status).toBe("catch_up_needed");
    expect(hz67?.cantonal_conflict_note).toMatch(/NE:/);
    expect(pneumo?.pharmacy_permission).toBe("doctor_only");
    expect(pneumo?.cantonal_conflict_note).toMatch(/NE:/);
    expect(meningo?.pharmacy_permission).toBe("doctor_only");
    expect(meningo?.cantonal_conflict_note).toMatch(/NE:/);

    // Same canton NE with age 60 (< 65) -> doctor_only even with prescription
    b2.patient_extracted.birth_date.value = "1966-01-01";
    b2.pharmacist_triage.has_medical_prescription = true;
    const res60 = mockEvaluate(toWirePayload(b2));
    const hz60 = res60.vaccine_assessments.find((v) => v.vaccine_key === "herpes_zoster");
    expect(hz60?.pharmacy_permission).toBe("doctor_only");
    expect(hz60?.doctor_needed).toBe(true);
  });

  it("enforces VD follow-up-only and no-IPV combo restriction plus MenB catch-up", () => {
    const b5 = demoSession("B5");
    const res = mockEvaluate(toWirePayload(b5));
    const dt = res.vaccine_assessments.find((v) => v.vaccine_key === "dt_dtpa");
    const hz = res.vaccine_assessments.find((v) => v.vaccine_key === "herpes_zoster");
    const meningo = res.vaccine_assessments.find((v) => v.vaccine_key === "meningococcal");

    expect(dt?.status).toBe("up_to_date");
    expect(dt?.pharmacy_permission).toBe("allowed_follow_up_only");
    expect(dt?.combo_restriction).toMatch(/IPV/);
    expect(hz?.pharmacy_permission).toBe("doctor_only");
    expect(meningo?.status).toBe("catch_up_needed");
    expect(meningo?.pharmacy_permission).toBe("doctor_only");
  });

  it("enforces ZH autoimmune exclusion, pregnancy prescription rule, and abstains on unverifiable FSME", () => {
    const b1 = demoSession("B1");
    b1.pharmacist_triage.has_autoimmune_disease = true;
    const resAuto = mockEvaluate(toWirePayload(b1));
    const dtAuto = resAuto.vaccine_assessments.find((v) => v.vaccine_key === "dt_dtpa");
    const fsme = resAuto.vaccine_assessments.find((v) => v.vaccine_key === "fsme");
    expect(dtAuto?.pharmacy_permission).toBe("doctor_only");
    expect(fsme?.status).toBe("unverifiable");
    expect(fsme?.abstained).toBe(true);
    expect(fsme?.where_to_check).toBeTruthy();

    b1.pharmacist_triage.has_autoimmune_disease = false;
    b1.pharmacist_triage.is_pregnant = true;
    b1.pharmacist_triage.has_medical_prescription = false;
    const resPregNoRx = mockEvaluate(toWirePayload(b1));
    expect(
      resPregNoRx.vaccine_assessments.find((v) => v.vaccine_key === "influenza")
        ?.pharmacy_permission,
    ).toBe("doctor_only");

    b1.pharmacist_triage.has_medical_prescription = true;
    const resPregRx = mockEvaluate(toWirePayload(b1));
    expect(
      resPregRx.vaccine_assessments.find((v) => v.vaccine_key === "influenza")?.pharmacy_permission,
    ).toBe("allowed_with_prescription");
  });

  it("enforces RSV self-pay for non-pregnant seniors (D05) and PCV catch-up after PPV23 (B3)", () => {
    const b3 = demoSession("B3");
    b3.vaccinations_extracted = b3.vaccinations_extracted.map((v) => ({
      ...v,
      verified_by_pharmacist: true,
    }));
    const res = mockEvaluate(toWirePayload(b3));
    const rsv = res.vaccine_assessments.find((v) => v.vaccine_key === "rsv");
    const pneumo = res.vaccine_assessments.find((v) => v.vaccine_key === "pneumococcal");
    const hz = res.vaccine_assessments.find((v) => v.vaccine_key === "herpes_zoster");

    expect(rsv?.status).toBe("catch_up_needed");
    expect(rsv?.okp_reimbursed).toBe(false);
    expect(rsv?.franchise_exempt).toBe(false);
    expect(rsv?.citations.some((c) => c.source_id === "D05")).toBe(true);
    expect(pneumo?.status).toBe("catch_up_needed");
    expect(hz?.status).toBe("up_to_date");
  });

  it("maintains strict DE/FR bilingual parity on clinical and legal outputs", () => {
    const dePayload = demoSession("B2");
    dePayload.session_context.app_language = "de";

    const frPayload = demoSession("B2");
    frPayload.session_context.app_language = "fr";

    const deRes = mockEvaluate(toWirePayload(dePayload));
    const frRes = mockEvaluate(toWirePayload(frPayload));

    expect(deRes.history_status).toBe("partial_booklet");
    expect(deRes.patient_explainers.de.headline).not.toBe(deRes.patient_explainers.fr.headline);
    expect(deRes.patient_explainers.en.headline).not.toBe(deRes.patient_explainers.it.headline);

    expect(deRes.computed_age_years).toBe(frRes.computed_age_years);
    expect(deRes.vaccine_assessments.length).toBe(frRes.vaccine_assessments.length);
    for (let i = 0; i < deRes.vaccine_assessments.length; i++) {
      const a = deRes.vaccine_assessments[i];
      const b = frRes.vaccine_assessments[i];
      expect(a?.vaccine_key).toBe(b?.vaccine_key);
      expect(a?.status).toBe(b?.status);
      expect(a?.pharmacy_permission).toBe(b?.pharmacy_permission);
      expect(a?.next_due_date).toBe(b?.next_due_date);
      expect(a?.okp_reimbursed).toBe(b?.okp_reimbursed);
      expect(a?.franchise_exempt).toBe(b?.franchise_exempt);
      expect(a?.doctor_needed).toBe(b?.doctor_needed);
      expect(a?.abstained).toBe(b?.abstained);
      expect(a?.citations.map((c) => c.source_id)).toEqual(b?.citations.map((c) => c.source_id));
    }
  });
});

describe("Contextual triage filtering, ordering, and age > 55 pregnancy rules", () => {
  it("hides autoimmune question only in verified cantons that do not exclude autoimmune disease", () => {
    for (const canton of ["BL", "BS", "GE", "TG", "TI"]) {
      expect(cantonChecksAutoimmune(canton)).toBe(false);
    }
    for (const canton of ["ZH", "AR", "SG", "BE", "LU", "NE", "VS", "VD", "AG", "FR"]) {
      expect(cantonChecksAutoimmune(canton)).toBe(true);
    }
  });

  it("filters non-applicable questions by age, canton, and selected vaccines in clinical conversation order", () => {
    const filtered = getVisibleTriageGroups({
      age: 72,
      canton: "BS",
      requestedVaccines: ["influenza"],
      triage: { is_pregnant: null },
    });
    expect(filtered.groups.map((g) => g.id)).toEqual(["safety", "vaccine", "prescription"]);
    expect(filtered.visibleFields).toEqual([
      "has_severe_vaccine_allergy",
      "has_acute_severe_illness",
      "is_immunocompromised",
      "is_post_exposure",
      "has_chronic_condition",
      "has_medical_prescription",
    ]);
    expect(filtered.hiddenCount).toBe(5);

    const youngZhAll = getVisibleTriageGroups({
      age: 34,
      canton: "ZH",
      requestedVaccines: ["influenza", "covid19", "fsme", "dt_dtpa"],
      triage: { is_pregnant: null },
    });
    expect(youngZhAll.hiddenCount).toBe(0);
    expect(youngZhAll.groups[0]?.fields).toEqual([
      "has_severe_vaccine_allergy",
      "has_acute_severe_illness",
      "is_immunocompromised",
      "is_pregnant",
      "has_autoimmune_disease",
      "is_post_exposure",
    ]);
    expect(youngZhAll.groups[1]?.fields).toEqual([
      "has_chronic_condition",
      "lives_or_visits_fsme_risk_area",
      "has_confirmed_covid19_infection_last_six_months",
      "close_contact_infant_under_6m",
    ]);
    expect(youngZhAll.groups[2]?.fields).toEqual(["has_medical_prescription"]);

    // Explicit is_pregnant=true stays visible even when age > 55 so an active red flag is never hidden
    expect(isPregnancyApplicable(70, null)).toBe(false);
    expect(isPregnancyApplicable(55, null)).toBe(true);
    expect(isPregnancyApplicable(70, true)).toBe(true);
  });

  it("treats unanswered pregnancy as non-applicable above age 55 without asking for it, while preserving RSV self-pay and age <= 55 prompts", () => {
    const senior = confirmAllEntries(demoSession("B3"));
    senior.pharmacist_triage = {
      is_pregnant: null,
      is_immunocompromised: false,
      has_autoimmune_disease: false,
      has_chronic_condition: false,
      risk_conditions: [],
      has_severe_vaccine_allergy: false,
      has_acute_severe_illness: false,
      is_post_exposure: false,
      has_medical_prescription: false,
      lives_or_visits_fsme_risk_area: false,
      close_contact_infant_under_6m: false,
      has_confirmed_covid19_infection_last_six_months: false,
    };
    const seniorEval = mockEvaluate(toWirePayload(senior));
    expect(seniorEval.pending_follow_up_questions.map((q) => q.field)).not.toContain("is_pregnant");
    expect(seniorEval.vaccine_assessments.find((v) => v.vaccine_key === "rsv")?.okp_reimbursed).toBe(false);

    const young = confirmAllEntries(demoSession("B5"));
    young.pharmacist_triage = {
      ...emptyTriage(),
      has_severe_vaccine_allergy: false,
      has_acute_severe_illness: false,
      is_immunocompromised: false,
      has_autoimmune_disease: false,
      is_post_exposure: false,
      has_chronic_condition: false,
      lives_or_visits_fsme_risk_area: null,
      close_contact_infant_under_6m: null,
      has_confirmed_covid19_infection_last_six_months: false,
    };
    const youngEval = mockEvaluate(toWirePayload(young));
    // Mandatory safety blocker (is_pregnant) precedes vaccine-specific qualifier (FSME);
    // close_contact_infant_under_6m is omitted because B5 already received pertussis within 10 years.
    expect(youngEval.pending_follow_up_questions.map((q) => q.field)).toEqual([
      "is_pregnant",
      "lives_or_visits_fsme_risk_area",
    ]);
  });
});
