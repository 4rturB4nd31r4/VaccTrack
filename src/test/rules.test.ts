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
import {
  canEvaluate,
  canProceedToTriage,
  emptyTriage,
  getBlockers,
  inferHistoryStatus,
  isAntigenSelectionValid,
  toWirePayload,
} from "@/lib/review";
import { emptySession } from "@/lib/session";
import { inferAntigensFromLabel, matchesVaccineEntry } from "@/lib/vaccineMap";
import { mockAnalysis, mockEvaluate } from "@/mocks/mockEngine";
import { DEMOS, demoSession } from "@/mocks/sampleResponses";

describe("Swiss date entry", () => {
  it("accepts dd.mm.yyyy and sends ISO", () => {
    expect(parseSwissDate("14.03.1992")).toBe("1992-03-14");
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
  it("allows once every review row is confirmed or ignored", () => {
    const p = demoSession("B1");
    p.vaccinations_extracted = p.vaccinations_extracted.map((v, i) =>
      i % 2 ? { ...v, verified_by_pharmacist: true } : { ...v, ignored: v.needs_review },
    );
    expect(canEvaluate(getBlockers(p, "14.03.1992"))).toBe(true);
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
    expect(t.has_medical_prescription).toBe(false);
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

  it("maps manual Swiss vaccine brand labels to canonical antigens", () => {
    expect(inferAntigensFromLabel("Boostrix")).toEqual(["d", "T", "pa"]);
    expect(inferAntigensFromLabel("Bexsero")).toEqual(["MEN_B"]);
    expect(inferAntigensFromLabel("Gardasil 9")).toEqual(["HPV"]);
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
