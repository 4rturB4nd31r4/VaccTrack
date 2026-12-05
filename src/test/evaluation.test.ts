import { describe, expect, it } from "vitest";
import { emptySession } from "@/lib/session";
import { evaluateSession } from "@/server/rules";
import type { VaccinationEntry, VaccineKey, VaccineSessionPayload } from "@/types/contract";

const bookletPage = {
  page_index: 0,
  page_id: "page_0",
  filename: "booklet-page-1.jpg",
  width_px: 1920,
  height_px: 1404,
  rotation_deg: 0,
};

function session(canton = "ZH"): VaccineSessionPayload {
  const p = emptySession(canton);
  p.booklet_pages = [bookletPage];
  p.patient_extracted.birth_date.value = "1959-10-01";
  p.vaccinations_extracted = [dose("mmr", "1970-05-01", "MMR", ["MMR"])];
  Object.assign(p.pharmacist_triage, {
    is_pregnant: false,
    is_immunocompromised: false,
    has_autoimmune_disease: false,
    has_chronic_condition: false,
    has_severe_vaccine_allergy: false,
    has_acute_severe_illness: false,
    is_post_exposure: false,
    lives_or_visits_fsme_risk_area: true,
    close_contact_infant_under_6m: false,
    has_confirmed_covid19_infection_last_six_months: false,
  });
  return p;
}

function dose(id: string, date: string, name: string, mapped_antigens: string[]): VaccinationEntry {
  return {
    id, source: "manual", page_section: "", date_raw: date,
    date_parsed: date, date_month: Number(date.slice(5, 7)), date_year: Number(date.slice(0, 4)),
    date_precision: "full", vaccine_raw: name, mapped_antigens, lot_number: null,
    has_official_stamp: false, notes: null, confidence: 1,
    read_status: "verified", needs_review: false, verified_by_pharmacist: true,
    source_region: null, field_regions: null,
  };
}

function assessments(p: VaccineSessionPayload) {
  return Object.fromEntries(evaluateSession(p).vaccine_assessments.map((item) => [item.vaccine_key, item]));
}

const required: VaccineKey[] = ["influenza", "covid19", "fsme", "herpes_zoster", "dt_dtpa", "pneumococcal"];

describe("deterministic pharmacy evaluation", () => {
  it("returns the six required assessments and applies canton-specific restrictions independently of indication", () => {
    const p = session("ZH");
    p.session_context.requested_vaccines = required;
    const zh = assessments(p);
    expect(Object.keys(zh)).toEqual(required);
    expect(zh.influenza).toMatchObject({ status: "booster_due", okp_reimbursed: true });
    expect(zh.covid19).toMatchObject({ status: "booster_due", okp_reimbursed: true });
    expect(zh.fsme).toMatchObject({ status: "catch_up_needed", okp_reimbursed: true });
    expect(zh.herpes_zoster).toMatchObject({ status: "catch_up_needed", okp_reimbursed: true });
    expect(zh.dt_dtpa).toMatchObject({ status: "catch_up_needed", doctor_needed: true, okp_reimbursed: false });
    expect(zh.pneumococcal).toMatchObject({ status: "catch_up_needed", okp_reimbursed: true });

    p.session_context.pharmacy_canton = "NE";
    const ne = assessments(p);
    expect(ne.pneumococcal).toMatchObject({
      status: zh.pneumococcal?.status, pharmacy_permission: "doctor_only", okp_reimbursed: false,
    });
    expect(ne.pneumococcal?.cantonal_conflict_note).toBeTruthy();
    expect(ne.pneumococcal?.citations.map(({ source_id }) => source_id)).toContain("D04");

    p.session_context.pharmacy_canton = "VD";
    const vd = assessments(p);
    expect(vd.herpes_zoster?.pharmacy_permission).toBe("doctor_only");
    expect(vd.dt_dtpa?.combo_restriction).toMatch(/IPV/);
  });

  it("abstains on unknown records or uncertain data and avoids positive insurance coverage", () => {
    const p = session();
    p.booklet_pages = [];
    p.vaccinations_extracted = [];
    const unknownRecord = evaluateSession(p);
    expect(unknownRecord.history_status).toBe("unknown_no_booklet");
    const dt = unknownRecord.vaccine_assessments.find(({ vaccine_key }) => vaccine_key === "dt_dtpa");
    expect(dt).toMatchObject({ status: "information_missing", abstained: true, doctor_needed: true, okp_reimbursed: false });
    expect(dt?.where_to_check).toMatch(/bag\.admin\.ch/);

    p.booklet_pages = [bookletPage];
    p.vaccinations_extracted = [{
      ...dose("a", "2013-12-03", "FSME", ["FSME"]),
      date_parsed: null, date_precision: "year_only",
      read_status: "needs_review", needs_review: true,
    }];
    const partialRecord = evaluateSession(p);
    expect(partialRecord.history_status).toBe("partial_booklet");
    expect(assessments(p).fsme).toMatchObject({ status: "unverifiable", abstained: true, okp_reimbursed: null });
    expect(assessments(p).fsme?.where_to_check).toMatch(/#page=22/);

    p.vaccinations_extracted = [dose("mmr", "1970-05-01", "MMR", ["MMR"])];
    p.pharmacist_triage.has_confirmed_covid19_infection_last_six_months = null;
    const unknown = evaluateSession(p);
    expect(unknown.history_status).toBe("from_booklet");
    expect(unknown.pending_follow_up_questions.map(({ field }) => field)).toContain("has_confirmed_covid19_infection_last_six_months");
    expect(unknown.vaccine_assessments.find(({ vaccine_key }) => vaccine_key === "covid19"))
      .toMatchObject({ status: "information_missing", okp_reimbursed: null });
  });

  it("applies the federal order requirement and the canton exclusion for pregnancy and immunodeficiency", () => {
    const p = session("ZH");
    p.pharmacist_triage.is_pregnant = true;
    expect(assessments(p).influenza).toMatchObject({ doctor_needed: true, okp_reimbursed: false });
    p.pharmacist_triage.has_medical_prescription = true;
    expect(assessments(p).influenza).toMatchObject({ pharmacy_permission: "allowed_with_prescription", okp_reimbursed: true });
    p.session_context.pharmacy_canton = "AG";
    expect(assessments(p).influenza).toMatchObject({ doctor_needed: true, okp_reimbursed: false });
    p.pharmacist_triage.is_pregnant = false;
    p.pharmacist_triage.is_immunocompromised = true;
    p.session_context.pharmacy_canton = "ZH";
    expect(assessments(p).influenza).toMatchObject({ doctor_needed: true, okp_reimbursed: false });
  });

  it("keeps OKP uncertain when PPV23 follows a conjugate dose outside the PCV13/15 coverage window", () => {
    const p = session();
    p.session_context.requested_vaccines = ["pneumococcal"];
    p.vaccinations_extracted = [
      dose("pcv", "2022-11-01", "PCV13", ["PNEUMO"]),
      dose("ppv", "2023-11-01", "PPV23", ["PNEUMO"]),
    ];
    expect(assessments(p).pneumococcal).toMatchObject({
      status: "catch_up_needed", okp_reimbursed: null, abstained: true,
    });
  });

  it("uses age at the last dT dose and documents FSME calculation in both languages", () => {
    const p = session();
    p.session_context.requested_vaccines = ["dt_dtpa", "fsme"];
    p.vaccinations_extracted = [
      dose("dt1", "1980-01-01", "dT", ["d", "T"]),
      dose("dt2", "1980-03-01", "dT", ["d", "T"]),
      dose("dt3", "1980-09-01", "dT", ["d", "T"]),
      dose("dt4", "2017-11-29", "dTpa", ["d", "T", "pa"]),
      dose("tbe1", "2010-02-27", "FSME", ["FSME"]),
      dose("tbe2", "2010-03-27", "FSME", ["FSME"]),
      dose("tbe3", "2010-08-27", "FSME", ["FSME"]),
    ];
    const de = evaluateSession(p);
    p.session_context.app_language = "fr";
    const fr = evaluateSession(p);
    expect(de.vaccine_assessments.map(({ status, next_due_date }) => [status, next_due_date]))
      .toEqual([["up_to_date", "2037-11-29"], ["booster_due", "2020-08-27"]]);
    const stable = ({ status, pharmacy_permission, okp_reimbursed, next_due_date }: (typeof de.vaccine_assessments)[number]) =>
      ({ status, pharmacy_permission, okp_reimbursed, next_due_date });
    expect(fr.vaccine_assessments.map(stable)).toEqual(de.vaccine_assessments.map(stable));
    expect(de.vaccine_assessments[0]?.calculation_trace.map(({ detail }) => detail)).toContain("20 Jahre");
    expect(fr.vaccine_assessments[0]?.calculation_trace.map(({ detail }) => detail)).toContain("20 ans");
    expect(de.vaccine_assessments[1]?.calculation_trace.map(({ detail }) => detail)).toContain("10 Jahre");
    expect(fr.vaccine_assessments[1]?.calculation_trace.map(({ detail }) => detail)).toContain("10 ans");
    expect(de.patient_explainers.fr.headline).not.toBe(de.patient_explainers.de.headline);
    expect(de.patient_explainers.it.headline).not.toBe(de.patient_explainers.en.headline);
  });
});
