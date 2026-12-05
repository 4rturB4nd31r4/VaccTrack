import { describe, expect, it } from "vitest";
import { computeAnalysis } from "@/server/analysis";
import { analysisResponseSchema } from "@/lib/analysis-schema";
import { reviewedSession } from "./evaluation-fixture";

describe("simplified Analyse contract", () => {
  it("does not turn empty notes into unknown and applies the 20-year DTP interval", () => {
    const session = reviewedSession();
    session.session_context.reference_date = "2026-12-05";
    session.patient_extracted.birth_date.value = "1975-12-01";
    session.patient_extracted.allergies.value = null;
    session.patient_extracted.remarks.value = null;
    const dose = session.vaccinations_extracted.find((row) => row.id === "dt4")!;
    dose.date_parsed = "2010-03-16";
    dose.date_raw = "16.03.2010";
    dose.date_year = 2010;
    dose.date_month = 3;

    const result = computeAnalysis(session);
    expect(analysisResponseSchema.safeParse(result).success).toBe(true);
    expect(result.vaccines).toHaveLength(8);
    expect(result.vaccines.filter((vaccine) => vaccine.status === "unknown")).toHaveLength(0);
    expect(result.vaccines.find((vaccine) => vaccine.id === "dtp")).toMatchObject({
      status: "ok",
      decision: {
        code: "scheduled_future",
        next_due_date: "2030-03-16",
        next_due_label: "16.03.2030",
      },
    });
  });

  it("keeps incomplete booklet data explicit and routes triage red flags to a doctor", () => {
    const session = reviewedSession();
    session.booklet_pages = [];
    session.vaccinations_extracted = [];
    session.pharmacist_triage.is_immunocompromised = true;
    const result = computeAnalysis(session);
    expect(result.vaccines.find((vaccine) => vaccine.id === "dtp")).toMatchObject({
      status: "unknown",
      decision: { code: "unknown_missing_data", booklet_check_hint: expect.any(String) },
      pharmacy_permission: { status: "doctor_needed" },
    });
    expect(result.patient_summary.has_red_flags).toBe(true);
  });

  it("keeps the same decision facts in German and French", () => {
    const de = computeAnalysis(reviewedSession());
    const frSession = reviewedSession();
    frSession.session_context.app_language = "fr";
    const fr = computeAnalysis(frSession);
    const facts = (result: typeof de) => result.vaccines.map(({ id, status, decision }) => [
      id, status, decision.code, decision.next_due_date,
    ]);
    expect(facts(de)).toEqual(facts(fr));
  });
});
