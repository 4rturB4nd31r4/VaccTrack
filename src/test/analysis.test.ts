// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { computeAnalysis } from "@/server/analysis";
import { loadEvaluationEvidence } from "@/server/evidence-pack";
import { analysisResponseSchema } from "@/lib/analysis-schema";
import { demoSession } from "@/mocks/sampleResponses";
import { dose, reviewedSession } from "./evaluation-fixture";
import type { Lang } from "@/types/contract";

const vaccine = (session: ReturnType<typeof reviewedSession>, id: string) => computeAnalysis(session).vaccines.find((entry) => entry.id === id)!;
afterEach(() => vi.restoreAllMocks());

describe("public deterministic analysis contract", () => {
  it("calculates dT from age at last dose and FSME from the latest dose", () => {
    const session = reviewedSession();
    const dt = vaccine(session, "dtp");
    expect(dt).toMatchObject({
      status: "ok",
      decision: { code: "scheduled_future", next_due_date: "2037-11-29" },
      calculation: { available: true },
    });
    expect(dt.calculation.steps.join(" ")).toContain("20 years");
    const tbe = vaccine(session, "fsme");
    expect(tbe).toMatchObject({
      status: "ok",
      decision: { code: "scheduled_future", next_due_date: "2032-03-12" },
      pharmacy_permission: { status: "allowed" },
    });
    session.vaccinations_extracted = session.vaccinations_extracted.filter((row) => row.id !== "tbe4");
    expect(vaccine(session, "fsme")).toMatchObject({
      status: "action_needed",
      decision: { code: "due_now", next_due_date: null, next_due_label: "Immediate" },
    });
  });

  it.each(["de", "fr", "en", "it"] as Lang[])("keeps the same facts, exact keys and neutral text in %s", (language) => {
    const session = reviewedSession(); session.session_context.app_language = language;
    const result = computeAnalysis(session);
    expect(analysisResponseSchema.safeParse(result).success).toBe(true);
    expect(result.language).toBe(language);
    expect(result.vaccines.find((entry) => entry.id === "dtp")?.decision.next_due_date).toBe("2037-11-29");
    const userText = result.vaccines.map((entry) => [entry.name, entry.decision.headline, entry.patient_explainer, ...entry.calculation.steps].join(" ")).join(" ");
    expect(userText).not.toMatch(/Shingrix|Boostrix|Prevenar|Bexsero|FSME-Immun|Abrysvo/i);
  });

  it("evaluates only the vaccines selected by the user and validates subsets against the response schema", () => {
    const session = reviewedSession();
    session.session_context.requested_vaccines = ["dt_dtpa"];
    const single = computeAnalysis(session);
    expect(single.vaccines.map((entry) => entry.id)).toEqual(["dtp"]);
    expect(analysisResponseSchema.safeParse(single).success).toBe(true);

    session.session_context.requested_vaccines = ["rsv", "herpes_zoster"];
    const subset = computeAnalysis(session);
    expect(subset.vaccines.map((entry) => entry.id)).toEqual(["herpes_zoster", "rsv"]);
    expect(analysisResponseSchema.safeParse(subset).success).toBe(true);
  });

  it.each(["is_pregnant", "is_immunocompromised"] as const)("forces doctor_needed for %s even with a prescription", (field) => {
    const session = reviewedSession(); session.pharmacist_triage[field] = true; session.pharmacist_triage.has_medical_prescription = true;
    const result = computeAnalysis(session);
    expect(result.patient_summary.has_red_flags).toBe(true);
    for (const entry of result.vaccines) {
      expect(entry.pharmacy_permission.status).toBe("doctor_needed"); expect(entry.insurance_okp_2027.covered_without_rx).toBe(false);
    }
  });

  it("forces medical review below the pharmacy minimum and when history is unknown", () => {
    const session = reviewedSession(); session.patient_extracted.birth_date.value = "2012-10-01";
    expect(computeAnalysis(session).vaccines.every((entry) => entry.pharmacy_permission.status === "doctor_needed")).toBe(true);
    session.patient_extracted.birth_date.value = "1959-10-01";
    session.booklet_pages = [];
    session.vaccinations_extracted = [];
    const result = computeAnalysis(session);
    expect(result.patient_summary.has_red_flags).toBe(false);
    expect(result.vaccines.every((entry) => entry.pharmacy_permission.status === "doctor_needed")).toBe(true);
    for (const id of ["dtp", "fsme"]) {
      expect(vaccine(session, id)).toMatchObject({
        status: "unknown",
        decision: { code: "unknown_missing_data", next_due_date: null },
        calculation: { available: false, steps: [] },
      });
      expect(vaccine(session, id).decision.headline).toContain("I don't know.");
      expect(vaccine(session, id).decision.headline).toContain("Check");
    }
  });

  it("does not convert confirmation of a year-only reading into an exact future date", () => {
    const session = reviewedSession();
    Object.assign(session.vaccinations_extracted.find((row) => row.id === "tbe4")!, { date_parsed: null, date_raw: "2022", date_precision: "year_only", date_month: null, verified_by_pharmacist: true });
    expect(vaccine(session, "fsme")).toMatchObject({
      status: "unknown",
      decision: { code: "unknown_missing_data", next_due_date: null },
    });
    expect(vaccine(session, "dtp").decision.next_due_date).toBe("2037-11-29");
  });

  it("fails closed on cantonal conflict without treating a national indication as pharmacy permission", () => {
    const session = reviewedSession(); session.session_context.pharmacy_canton = "NE";
    const pcv = vaccine(session, "pneumococcal");
    expect(pcv).toMatchObject({
      status: "action_needed",
      pharmacy_permission: { status: "not_allowed" },
      insurance_okp_2027: { covered_without_rx: false },
    });
    expect(pcv.pharmacy_permission.reason).toContain("cantonal");
  });

  it("returns the metadata version and exact original passages, only for the selected canton", () => {
    const session = reviewedSession(); const result = computeAnalysis(session);
    const evidence = loadEvaluationEvidence("ZH", session.session_context.requested_vaccines);
    for (const entry of result.vaccines) {
      expect(entry.sources.length).toBeGreaterThan(2);
      for (const source of entry.sources) {
        expect(evidence.items.some((item) => item.document === source.document && item.version === source.version_date && item.passage.includes(source.passage))).toBe(true);
      }
    }
    const noRx = result.vaccines.find((entry) => entry.id === "influenza")!;
    expect(noRx.insurance_okp_2027.covered_without_rx).toBe(true);
    expect(noRx.insurance_okp_2027.text).toContain("01.01.2027");
  });

  it("does not invent a recommendation from free-text clinical notes", () => {
    const session = reviewedSession(); session.patient_extracted.allergies.value = "Unreadable allergy note";
    expect(computeAnalysis(session).vaccines.every((entry) =>
      entry.status === "unknown" && entry.decision.next_due_date === null,
    )).toBe(true);
  });

  it("returns info_missing rather than guessed decisions when the rule sources are absent", () => {
    const session = reviewedSession(); vi.spyOn(process, "cwd").mockReturnValue("/tmp/missing-gsk-pack-for-test");
    const result = computeAnalysis(session);
    expect(analysisResponseSchema.safeParse(result).success).toBe(true);
    expect(result.vaccines.every((entry) =>
      entry.status === "unknown" && entry.sources.length === 0 &&
      entry.decision.code === "unknown_missing_data" && entry.decision.next_due_date === null,
    )).toBe(true);
    expect(result.vaccines[0]?.decision.headline).toContain("02_Cantonal_table.xlsx");
  });

  it("evaluates B5 (3+1 infant DTP series and Bexsero 1/2 note) consistently as follow_up_only with 10y interval", () => {
    const session = demoSession("B5");
    session.session_context.app_language = "en";
    session.vaccinations_extracted = session.vaccinations_extracted.map((row) => ({
      ...row,
      verified_by_pharmacist: true,
    }));
    Object.assign(session.pharmacist_triage, {
      is_pregnant: false,
      is_immunocompromised: false,
      has_autoimmune_disease: false,
      has_chronic_condition: false,
      has_severe_vaccine_allergy: false,
      has_acute_severe_illness: false,
      is_post_exposure: false,
      lives_or_visits_fsme_risk_area: false,
      close_contact_infant_under_6m: false,
      has_confirmed_covid19_infection_last_six_months: false,
    });
    const result = computeAnalysis(session);
    expect(result.vaccines.find((entry) => entry.id === "dtp")).toMatchObject({
      status: "ok",
      decision: { code: "scheduled_future", next_due_date: "2029-06-04" },
      pharmacy_permission: { status: "follow_up_only" },
    });
    expect(result.vaccines.find((entry) => entry.id === "meningococcal")).toMatchObject({
      status: "action_needed",
      decision: { code: "due_now", next_due_label: "Immediate" },
      pharmacy_permission: { status: "not_allowed" },
    });
  });

  it("supports Trumenba, MENINGOCOCCAL_C, PCV20/PCV21 before 65, confirmed extra unmapped rows, and negative/confirmed patient notes", () => {
    const session = reviewedSession();
    session.patient_extracted.birth_date.value = "1960-01-01";
    session.patient_extracted.allergies.value = "Keine bekannt";
    session.patient_extracted.remarks = {
      ...session.patient_extracted.remarks,
      value: "Penicillin",
      verified_by_pharmacist: true,
    };
    session.vaccinations_extracted.push(
      dose("pcv20", "2023-05-10", ["PNEUMO"], "Prevenar 20"),
      dose("extra", "2024-06-01", [], "Stamaril"),
    );
    const result = computeAnalysis(session);
    expect(result.vaccines.find((entry) => entry.id === "pneumococcal")).toMatchObject({
      status: "ok",
      decision: { code: "completed_no_booster" },
    });
    expect(result.vaccines.find((entry) => entry.id === "dtp")).toMatchObject({
      status: "ok",
      decision: { code: "scheduled_future", next_due_date: "2037-11-29" },
    });

    // Adolescent MenB with Trumenba (6m interval) and MENINGOCOCCAL_C
    const teen = reviewedSession();
    teen.patient_extracted.birth_date.value = "2008-05-01";
    teen.vaccinations_extracted.push(
      dose("menc", "2020-05-01", ["MENINGOCOCCAL_C"], "MenC"),
      dose("tr1", "2026-09-01", ["MEN_B"], "Trumenba"),
    );
    const teenResult = computeAnalysis(teen);
    expect(teenResult.vaccines.find((entry) => entry.id === "meningococcal")).toMatchObject({
      status: "ok",
      decision: { code: "scheduled_future", next_due_date: "2027-03-01" },
    });
  });
});
