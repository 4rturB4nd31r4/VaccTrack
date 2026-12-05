import { describe, expect, it } from "vitest";
import { ageOn, maskSwissDate, parseRawDate, parseSwissDate } from "@/lib/dates";
import { canEvaluate, emptyTriage, getBlockers, toWirePayload } from "@/lib/review";
import { inferAntigensFromLabel } from "@/lib/vaccineMap";
import { mockEvaluate } from "@/mocks/mockEngine";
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

describe("Evaluate is blocked until review", () => {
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
  it("does not send ignored rows", () => {
    const p = demoSession("B1");
    const first = p.vaccinations_extracted[0];
    if (first) first.ignored = true;
    expect(
      toWirePayload(p).vaccinations_extracted.find((v) => v.id === first?.id),
    ).toBeUndefined();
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
      expect(s.booklet_pages.length).toBeGreaterThanOrEqual(2);
      for (const pg of s.booklet_pages) {
        expect(pg.src).toMatch(/^\/booklets\/B[1-5]_.*\.jpg$/);
      }
    }
    expect(demoSession("B3").patient_extracted.allergies.value).toBe("Penicillin?");
  });

  it("maps manual Swiss vaccine brand labels to canonical antigens", () => {
    expect(inferAntigensFromLabel("Boostrix")).toEqual({
      mapped_antigens: ["d", "T", "pa"],
      in_core_scope: true,
    });
    expect(inferAntigensFromLabel("Bexsero")).toEqual({
      mapped_antigens: ["MEN_B"],
      in_core_scope: true,
    });
    expect(inferAntigensFromLabel("Gardasil 9")).toEqual({
      mapped_antigens: ["HPV"],
      in_core_scope: false,
    });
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
    dePayload.session_context.patient_language = "de";

    const frPayload = demoSession("B2");
    frPayload.session_context.app_language = "fr";
    frPayload.session_context.patient_language = "fr";

    const deRes = mockEvaluate(toWirePayload(dePayload));
    const frRes = mockEvaluate(toWirePayload(frPayload));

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
