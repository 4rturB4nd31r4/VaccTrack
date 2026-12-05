// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { computeAnalysis } from "@/server/analysis";
import { loadEvaluationEvidence } from "@/server/evidence-pack";
import { analysisResponseSchema } from "@/lib/analysis-schema";
import { confirmAllEntries } from "@/lib/review";
import { mockAnalysis } from "@/mocks/mockEngine";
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

  it("validates historic Swiss 3+1 infant DTP series and benign dose-sequence notes on B5 and B2", () => {
    const b5 = confirmAllEntries(demoSession("B5"));
    b5.session_context.app_language = "en";
    b5.pharmacist_triage = {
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
    const b5Result = computeAnalysis(b5);
    expect(b5Result.vaccines.find((v) => v.id === "dtp")).toMatchObject({
      status: "ok",
      decision: { code: "scheduled_future", next_due_date: "2029-06-04" },
      pharmacy_permission: { status: "follow_up_only" },
    });
    expect(b5Result.vaccines.find((v) => v.id === "meningococcal")).toMatchObject({
      status: "action_needed",
      decision: { code: "due_now", next_due_label: "Immediate" },
      pharmacy_permission: { status: "not_allowed" },
    });

    const b2 = confirmAllEntries(demoSession("B2"));
    b2.pharmacist_triage = { ...b5.pharmacist_triage, lives_or_visits_fsme_risk_area: true };
    const b2Result = computeAnalysis(b2);
    expect(b2Result.vaccines.find((v) => v.id === "herpes_zoster")).toMatchObject({
      status: "ok",
      decision: { code: "scheduled_future", next_due_date: "2026-12-15" },
      pharmacy_permission: { status: "allowed" },
    });
    expect(b2Result.vaccines.find((v) => v.id === "covid19")).toMatchObject({
      status: "action_needed",
      decision: { code: "due_now", next_due_label: "Sofort" },
      pharmacy_permission: { status: "allowed" },
      insurance_okp_2027: { covered_without_rx: true },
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
      dose("pcv20", "2023-05-10", ["PNEUMO"], "Prevenar® 20"),
      dose("extra", "2024-06-01", [], "Stamaril"),
    );
    const result = computeAnalysis(session);
    const mockResult = mockAnalysis(session);
    expect(result.vaccines.find((entry) => entry.id === "pneumococcal")).toMatchObject({
      status: "ok",
      decision: { code: "completed_no_booster" },
      calculation: { available: true },
    });
    expect(mockResult.vaccines.find((entry) => entry.id === "pneumococcal")).toMatchObject({
      status: "ok",
      decision: { code: "completed_no_booster" },
      calculation: { available: true },
    });
    expect(result.vaccines.find((entry) => entry.id === "dtp")).toMatchObject({
      status: "ok",
      decision: { code: "scheduled_future", next_due_date: "2037-11-29" },
    });
    expect(mockResult.vaccines.find((entry) => entry.id === "dtp")).toMatchObject({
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
      calculation: { available: true },
    });
  });

  it("handles accelerated 3+1 infant DTP vs invalid primary intervals, PCV20 under 18, and mixed MenB brands", () => {
    // Accelerated 3+1 infant schedule (2m, 3m, 4m, 12m) + 5th dose -> valid DTP schedule
    const accelerated = reviewedSession();
    accelerated.patient_extracted.birth_date.value = "2007-01-01";
    accelerated.vaccinations_extracted = [
      dose("d1", "2007-03-01", ["d", "T", "pa", "IPV"], "Infanrix hexa"),
      dose("d2", "2007-04-01", ["d", "T", "pa", "IPV"], "Infanrix hexa"),
      dose("d3", "2007-05-01", ["d", "T", "pa", "IPV"], "Infanrix hexa"),
      dose("d4", "2008-01-10", ["d", "T", "pa", "IPV"], "Infanrix hexa"),
      dose("d5", "2019-06-01", ["d", "T", "pa"], "Boostrix"),
    ];
    expect(vaccine(accelerated, "dtp")).toMatchObject({
      status: "ok",
      decision: { code: "scheduled_future", next_due_date: "2029-06-01" },
      calculation: { available: true },
    });

    // Infant doses < 28 days apart fail closed
    const tooClose = reviewedSession();
    tooClose.patient_extracted.birth_date.value = "2007-01-01";
    tooClose.vaccinations_extracted = [
      dose("d1", "2007-03-01", ["d", "T", "pa", "IPV"], "Infanrix hexa"),
      dose("d2", "2007-03-20", ["d", "T", "pa", "IPV"], "Infanrix hexa"),
      dose("d3", "2007-05-01", ["d", "T", "pa", "IPV"], "Infanrix hexa"),
      dose("d4", "2008-01-10", ["d", "T", "pa", "IPV"], "Infanrix hexa"),
      dose("d5", "2019-06-01", ["d", "T", "pa"], "Boostrix"),
    ];
    expect(vaccine(tooClose, "dtp")).toMatchObject({
      status: "unknown",
      decision: { code: "unknown_missing_data", next_due_date: null },
      calculation: { available: false, steps: [] },
    });

    // Dose 4 given < 5 months after dose 3 fails closed
    const earlyFourth = reviewedSession();
    earlyFourth.patient_extracted.birth_date.value = "2007-01-01";
    earlyFourth.vaccinations_extracted = [
      dose("d1", "2007-03-01", ["d", "T", "pa", "IPV"], "Infanrix hexa"),
      dose("d2", "2007-05-01", ["d", "T", "pa", "IPV"], "Infanrix hexa"),
      dose("d3", "2007-08-15", ["d", "T", "pa", "IPV"], "Infanrix hexa"),
      dose("d4", "2007-12-01", ["d", "T", "pa", "IPV"], "Infanrix hexa"),
      dose("d5", "2019-06-01", ["d", "T", "pa"], "Boostrix"),
    ];
    expect(vaccine(earlyFourth, "dtp")).toMatchObject({
      status: "unknown",
      decision: { code: "unknown_missing_data", next_due_date: null },
    });

    // PCV20 given before age 18 routes to doctor_needed instead of completing adult protection
    const childPcv20 = reviewedSession();
    childPcv20.patient_extracted.birth_date.value = "1960-01-01";
    childPcv20.vaccinations_extracted.push(
      dose("pcv_young", "1975-06-01", ["PNEUMO"], "Prevenar® 20"),
    );
    expect(vaccine(childPcv20, "pneumococcal")).toMatchObject({
      status: "unknown",
      pharmacy_permission: { status: "doctor_needed" },
    });

    // Mixed Bexsero + Trumenba fails closed; completed 2-dose Trumenba (6m apart) + MenC completes
    const mixedMenB = reviewedSession();
    mixedMenB.patient_extracted.birth_date.value = "2008-05-01";
    mixedMenB.vaccinations_extracted.push(
      dose("menc", "2020-05-01", ["MENINGOCOCCAL_C"], "MenC"),
      dose("bex1", "2025-09-01", ["MEN_B"], "Bexsero"),
      dose("tr2", "2026-04-01", ["MEN_B"], "Trumenba"),
    );
    expect(vaccine(mixedMenB, "meningococcal")).toMatchObject({
      status: "unknown",
      decision: { code: "unknown_missing_data", next_due_date: null },
    });

    const completeTrumenba = reviewedSession();
    completeTrumenba.patient_extracted.birth_date.value = "2008-05-01";
    completeTrumenba.vaccinations_extracted.push(
      dose("menc", "2020-05-01", ["MENINGOCOCCAL_C"], "MenC"),
      dose("tr1", "2025-09-01", ["MEN_B"], "Trumenba"),
      dose("tr2", "2026-03-15", ["MEN_B"], "Trumenba"),
    );
    expect(vaccine(completeTrumenba, "meningococcal")).toMatchObject({
      status: "ok",
      decision: { code: "completed_no_booster" },
      calculation: { available: true },
    });
  });

  it("distinguishes negative, confirmed, unverified, and clinically uncertain patient and row notes in both live and mock engines", () => {
    for (const neg of ["Keine bekannt", "Aucune", "RAS", "None", "Nessuna"]) {
      const s = reviewedSession();
      s.patient_extracted.allergies = {
        ...s.patient_extracted.allergies,
        value: neg,
        verified_by_pharmacist: false,
      };
      expect(vaccine(s, "dtp").status).toBe("ok");
      expect(mockAnalysis(s).vaccines.find((v) => v.id === "dtp")?.status).toBe("ok");
    }

    // Unverified non-negative patient note fails closed; confirming clean text unblocks; uncertain text still fails closed
    const noteSession = reviewedSession();
    noteSession.patient_extracted.allergies = {
      ...noteSession.patient_extracted.allergies,
      value: "Penicillin",
      verified_by_pharmacist: false,
    };
    expect(vaccine(noteSession, "dtp").status).toBe("unknown");
    expect(mockAnalysis(noteSession).vaccines.find((v) => v.id === "dtp")?.status).toBe("unknown");

    noteSession.patient_extracted.allergies.verified_by_pharmacist = true;
    expect(vaccine(noteSession, "dtp").status).toBe("ok");
    expect(mockAnalysis(noteSession).vaccines.find((v) => v.id === "dtp")?.status).toBe("ok");

    noteSession.patient_extracted.remarks = {
      ...noteSession.patient_extracted.remarks,
      value: "Anaphylaxis after vaccine",
      verified_by_pharmacist: true,
    };
    expect(vaccine(noteSession, "dtp").status).toBe("unknown");
    expect(mockAnalysis(noteSession).vaccines.find((v) => v.id === "dtp")?.status).toBe("unknown");

    // Unverified extra unmapped row or uncertain extra label still poisons core vaccines
    const extraSession = reviewedSession();
    extraSession.vaccinations_extracted.push({
      ...dose("yf", "2024-06-01", [], "Stamaril"),
      verified_by_pharmacist: false,
    });
    expect(vaccine(extraSession, "dtp").status).toBe("unknown");

    extraSession.vaccinations_extracted.at(-1)!.verified_by_pharmacist = true;
    expect(vaccine(extraSession, "dtp").status).toBe("ok");

    extraSession.vaccinations_extracted.at(-1)!.vaccine_raw = "Stamaril?";
    expect(vaccine(extraSession, "dtp").status).toBe("unknown");
  });

  it("localizes next_due_label and produces plain-language patient explanations across DE, FR, EN, and IT", () => {
    const expectedDueNow = { de: "Sofort", fr: "Immédiatement", en: "Immediate", it: "Subito" } as const;
    const expectedNone = { de: "Keine", fr: "Aucune", en: "None", it: "Nessuna" } as const;
    const expectedConfirm = { de: "Zu klären", fr: "À confirmer", en: "To be confirmed", it: "Da confermare" } as const;

    for (const lang of ["de", "fr", "en", "it"] as const) {
      const session = reviewedSession();
      session.session_context.app_language = lang;
      const result = computeAnalysis(session);
      const dtp = result.vaccines.find((v) => v.id === "dtp")!;
      const flu = result.vaccines.find((v) => v.id === "influenza")!;
      const men = result.vaccines.find((v) => v.id === "meningococcal")!;

      expect(dtp.decision.next_due_date).toBe("2037-11-29");
      expect(dtp.decision.next_due_label).toBe("29.11.2037");
      expect(flu.decision.next_due_label).toBe(expectedDueNow[lang]);
      expect(men.decision.next_due_label).toBe(expectedNone[lang]);
      // Patient explainer uses simplified everyday wording rather than echoing the technical headline verbatim
      expect(dtp.patient_explainer).toContain("29.11.2037");
      expect(dtp.patient_explainer).not.toBe(`${dtp.decision.headline} ${dtp.pharmacy_permission.label}.`);

      // Unknown case returns localized To be confirmed label + explicit uncertainty phrasing
      const unknownSession = reviewedSession();
      unknownSession.session_context.app_language = lang;
      unknownSession.booklet_pages = [];
      unknownSession.vaccinations_extracted = [];
      const unknownDtp = computeAnalysis(unknownSession).vaccines.find((v) => v.id === "dtp")!;
      expect(unknownDtp.decision.next_due_label).toBe(expectedConfirm[lang]);
    }
  });

  it("applies vaccine-specific excipient contraindications only to affected vaccines in both live and mock engines", () => {
    const eggSession = reviewedSession();
    eggSession.patient_extracted.allergies = {
      ...eggSession.patient_extracted.allergies,
      value: "Hühnereiweiss",
      read_status: "verified",
      needs_review: false,
      verified_by_pharmacist: true,
    };
    const liveEgg = computeAnalysis(eggSession);
    const mockEgg = mockAnalysis(eggSession);

    for (const res of [liveEgg, mockEgg]) {
      // Egg protein affects influenza & fsme only -> doctor_needed + not covered without Rx + excipient reason
      for (const id of ["influenza", "fsme"]) {
        const card = res.vaccines.find((v) => v.id === id)!;
        expect(card.pharmacy_permission.status).toBe("doctor_needed");
        expect(card.pharmacy_permission.reason).toContain("Hühnereiweiss");
        expect(card.insurance_okp_2027.covered_without_rx).toBe(false);
        expect(card.patient_explainer).toContain("Hühnereiweiss");
      }
      // Unrelated vaccines remain unaffected
      expect(res.vaccines.find((v) => v.id === "dtp")?.pharmacy_permission.status).toBe("allowed");
      expect(res.vaccines.find((v) => v.id === "covid19")?.pharmacy_permission.status).toBe("allowed");
      expect(res.vaccines.find((v) => v.id === "herpes_zoster")?.pharmacy_permission.status).toBe("allowed");
    }

    // PEG / Polysorbat 80 affects covid19, herpes_zoster, pneumococcal, rsv — NOT dtp/fsme/influenza
    const pegSession = reviewedSession();
    pegSession.patient_extracted.allergies = {
      ...pegSession.patient_extracted.allergies,
      value: "Polysorbat 80",
      read_status: "verified",
      needs_review: false,
      verified_by_pharmacist: true,
    };
    const pegResult = computeAnalysis(pegSession);
    for (const id of ["covid19", "herpes_zoster", "pneumococcal", "rsv"]) {
      expect(pegResult.vaccines.find((v) => v.id === id)?.pharmacy_permission.status).toBe("doctor_needed");
    }
    expect(pegResult.vaccines.find((v) => v.id === "influenza")?.pharmacy_permission.status).toBe("allowed");
    expect(pegResult.vaccines.find((v) => v.id === "fsme")?.pharmacy_permission.status).toBe("allowed");
    expect(pegResult.vaccines.find((v) => v.id === "dtp")?.pharmacy_permission.status).toBe("allowed");
  });

  it("evaluates DTP cleanly when a confirmed historical year-only dose is superseded by full-date boosters, while failing closed on ambiguous or controlling partial dates", () => {
    // B4 has 1996 (year_only) superseded by 14.09.2006 (Boostrix Polio); remove smudged Dukor.. row so history is complete
    const b4 = confirmAllEntries(demoSession("B4"));
    b4.session_context.app_language = "en";
    b4.vaccinations_extracted = b4.vaccinations_extracted.filter((r) => r.id !== "b4_vac_13");
    b4.pharmacist_triage = {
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
    const b4Live = computeAnalysis(b4);
    const b4Mock = mockAnalysis(b4);
    expect(b4Live.vaccines.find((v) => v.id === "dtp")).toMatchObject({
      status: "action_needed",
      decision: { code: "due_now", next_due_label: "Immediate" },
      calculation: { available: true },
    });
    expect(b4Mock.vaccines.find((v) => v.id === "dtp")?.decision.code).toBe("due_now");

    // Historical confirmed year-only first dose (1968 Td, no lt. Pat.) + 1990-07-02 Td + 2010-03-16 Revaxis
    const histDtp = reviewedSession();
    histDtp.patient_extracted.birth_date.value = "1948-06-11";
    histDtp.vaccinations_extracted = [
      {
        ...dose("h1", "1968-01-01", ["d", "T"], "Td"),
        date_raw: "1968",
        date_parsed: null,
        date_year: 1968,
        date_month: null,
        date_precision: "year_only",
        verified_by_pharmacist: true,
      },
      dose("h2", "1990-07-02", ["d", "T"], "Td"),
      dose("h3", "2010-03-16", ["d", "T", "IPV"], "Revaxis"),
    ];
    expect(vaccine(histDtp, "dtp")).toMatchObject({
      status: "ok",
      decision: { code: "scheduled_future", next_due_date: "2030-03-16", next_due_label: "16.03.2030" },
      calculation: { available: true },
    });

    // Ambiguous adjacent year-only dose (1989 followed by 15.01.1990 -> 1989-12-31 violates 2-month interval) MUST fail closed
    const ambiguousHist = reviewedSession();
    ambiguousHist.patient_extracted.birth_date.value = "1970-01-01";
    ambiguousHist.vaccinations_extracted = [
      {
        ...dose("a1", "1989-01-01", ["d", "T"], "Td"),
        date_raw: "1989",
        date_parsed: null,
        date_year: 1989,
        date_month: null,
        date_precision: "year_only",
        verified_by_pharmacist: true,
      },
      dose("a2", "1990-01-15", ["d", "T"], "Td"),
      dose("a3", "2010-03-16", ["d", "T", "IPV"], "Revaxis"),
    ];
    expect(vaccine(ambiguousHist, "dtp")).toMatchObject({
      status: "unknown",
      decision: { code: "unknown_missing_data", next_due_date: null },
    });

    // Confirmed OTHER vaccine row (Stamaril) does not poison core vaccines
    const withOther = reviewedSession();
    withOther.vaccinations_extracted.push(dose("yf", "2024-06-01", ["OTHER"], "Stamaril"));
    expect(vaccine(withOther, "dtp")).toMatchObject({
      status: "ok",
      decision: { code: "scheduled_future", next_due_date: "2037-11-29" },
    });
  });

  it("supports MEN_C contract code alongside MENINGOCOCCAL_C in meningococcal evaluation", () => {
    const teen = reviewedSession();
    teen.patient_extracted.birth_date.value = "2008-05-01";
    teen.vaccinations_extracted.push(
      dose("menc", "2020-05-01", ["MEN_C"], "NeisVac-C"),
      dose("tr1", "2026-09-01", ["MEN_B"], "Trumenba"),
    );
    expect(vaccine(teen, "meningococcal")).toMatchObject({
      status: "ok",
      decision: { code: "scheduled_future", next_due_date: "2027-03-01", next_due_label: "01.03.2027" },
    });
  });

  it("maps incomplete primary catch-up to due_now (never completed_no_booster) so Patient Mode never claims protection is complete", () => {
    const incompletePrimary = reviewedSession();
    // Only 2 full dT doses (requires 3) -> primary catch-up needed without a future date
    incompletePrimary.vaccinations_extracted = [
      dose("dt1", "1984-05-14", ["d", "T"], "Td"),
      dose("dt2", "2004-09-07", ["d", "T"], "Td-pur"),
    ];
    const dtp = vaccine(incompletePrimary, "dtp");
    expect(dtp.status).toBe("action_needed");
    expect(dtp.decision.code).toBe("due_now");
    expect(dtp.decision.next_due_label).toBe("Immediate");
    expect(dtp.patient_explainer).not.toContain("Your protection is complete");
    expect(dtp.patient_explainer).toContain("recommended for you now");
  });
});
