// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "../../app/api/v1/evaluate/route";
import { computeAnalysis } from "@/server/analysis";
import { applyEditorialCopy, editorialChoices, writeAnalysisCopy } from "@/server/gpt-evaluation";
import { analysisResponseSchema } from "@/lib/analysis-schema";
import type { AnalysisResponse } from "@/types/analysis";
import { copyFromRequest, editorialFixture, reviewedSession, responsesFixture } from "./evaluation-fixture";

function request(session = reviewedSession(), signal?: AbortSignal) {
  return new Request("http://localhost/api/v1/evaluate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(session), signal });
}
function configure() {
  vi.stubEnv("OPENAI_API_KEY", "test-key"); vi.stubEnv("OPENAI_EVALUATION_MODEL", "test-model"); vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "false");
}
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("deterministic decisions and strictly editorial OpenAI integration", () => {
  it("returns the exact contract through the real route and SDK; the LLM receives wording only", async () => {
    configure();
    const fetcher = vi.fn(async (_url: unknown, init: RequestInit) => Response.json(responsesFixture(copyFromRequest(init))));
    vi.stubGlobal("fetch", fetcher);
    const session = reviewedSession();
    const result = await POST(request(session));
    expect(result.status).toBe(200);
    const body = await result.json() as AnalysisResponse;
    expect(analysisResponseSchema.safeParse(body).success).toBe(true);
    expect(Object.keys(body).sort()).toEqual(["language", "patient_summary", "vaccines"]);
    expect(body.vaccines.map((vaccine) => vaccine.id)).toEqual(["influenza", "covid19", "fsme", "herpes_zoster", "dtp", "pneumococcal", "meningococcal", "rsv"]);
    expect(body.vaccines.find((vaccine) => vaccine.id === "dtp")).toMatchObject({
      status: "ok",
      decision: { code: "scheduled_future", next_due_date: "2037-11-29" },
    });
    expect(body.vaccines[0]?.decision.headline).toMatch(/^Next step:/);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0]!;
    expect(String(url)).toBe("https://api.openai.com/v1/responses");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer test-key");
    const sent = JSON.parse(String(init.body));
    expect(sent).toMatchObject({ store: false, model: "test-model", text: { format: { type: "json_schema", strict: true } } });
    const input = JSON.parse(sent.input[0].content);
    expect(Object.keys(input)).toEqual(["language", "approved_wordings"]);
    expect(JSON.stringify(input)).not.toMatch(/patient_session|vaccinations_extracted|pharmacist_triage|source_region|1959-10-01/);
    expect(JSON.stringify(sent.text.format.schema)).not.toMatch(/next_due_date|pharmacy_permission|covered_without_rx|sources/);
    const calculated = computeAnalysis(session);
    body.vaccines.forEach((vaccine, index) => {
      const { decision: { headline: _headline, ...decision }, calculation, patient_explainer: _patient, ...facts } = vaccine;
      const {
        decision: { headline: _originalHeadline, ...originalDecision },
        calculation: originalCalculation,
        patient_explainer: _p,
        ...original
      } = calculated.vaccines[index]!;
      expect(facts).toEqual(original);
      expect(decision).toEqual(originalDecision);
      expect(calculation.available).toBe(originalCalculation.available);
    });
  });

  it.each(["de", "fr"] as const)("retains explicit uncertainty and no next dose for incomplete records in %s", async (language) => {
    configure();
    vi.stubGlobal("fetch", vi.fn(async (_url: unknown, init: RequestInit) => Response.json(responsesFixture(copyFromRequest(init)))));
    const session = reviewedSession(); session.session_context.app_language = language;
    session.extraction_warning_codes = ["page"];
    Object.assign(session.vaccinations_extracted[4]!, { date_parsed: null, date_raw: "2010", date_precision: "year_only", date_month: null });
    const response = await POST(request(session));
    const body = await response.json() as AnalysisResponse;
    expect(response.status).toBe(200);
    for (const id of ["dtp", "fsme"]) {
      const vaccine = body.vaccines.find((entry) => entry.id === id)!;
      expect(vaccine.status).toBe("unknown");
      expect(vaccine.decision.next_due_date).toBeNull();
      expect(vaccine.decision.headline).toContain(language === "de" ? "Ich weiß es nicht." : "Je ne sais pas.");
      expect(vaccine.pharmacy_permission.status).toBe("doctor_needed");
    }
  });

  it("rejects an unreviewed OCR entry before calling the language service", async () => {
    configure(); const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    const session = reviewedSession(); Object.assign(session.vaccinations_extracted[0]!, { needs_review: true, verified_by_pharmacist: false });
    expect((await POST(request(session))).status).toBe(422); expect(fetcher).not.toHaveBeenCalled();
  });

  it.each(["status", "decision", "pharmacy_permission", "sources"])("does not accept model-owned %s", (field) => {
    const analysis = computeAnalysis(reviewedSession()); const output = editorialFixture(analysis);
    Object.assign(output.vaccines[0]!, { [field]: "invented" });
    expect(applyEditorialCopy(analysis, output)).toBeNull();
  });

  it.each(["You can safely vaccinate now.", "Use Shingrix.", "Next dose in 1 year.", "You have cancer."])("rejects unapproved prose: %s", (text) => {
    const analysis = computeAnalysis(reviewedSession()); const output = editorialFixture(analysis);
    output.vaccines[0]!.patient_explainer = text;
    expect(applyEditorialCopy(analysis, output)).toBeNull();
  });

  it("rejects a changed interval, duplicate vaccine or reordered calculation step", () => {
    const analysis = computeAnalysis(reviewedSession());
    const output = editorialFixture(analysis);
    const dtp = output.vaccines.find((vaccine) => vaccine.id === "dtp")!;
    dtp.calculation.steps[0] = "2037-11-29 + 1 month";
    expect(applyEditorialCopy(analysis, output)).toBeNull();
    const duplicates = editorialFixture(analysis); duplicates.vaccines[1] = duplicates.vaccines[0]!;
    expect(applyEditorialCopy(analysis, duplicates)).toBeNull();
  });

  it.each([401, 429, 503])("preserves deterministic output if the language provider returns HTTP %s", async (status) => {
    configure(); const fetcher = vi.fn(async () => Response.json({ error: { message: "Unavailable" } }, { status }));
    vi.stubGlobal("fetch", fetcher);
    const analysis = computeAnalysis(reviewedSession());
    expect(await writeAnalysisCopy(analysis)).toEqual(analysis); expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each(["refusal", "incomplete", "malformed", "invented"])("preserves deterministic output on %s", async (kind) => {
    configure(); const analysis = computeAnalysis(reviewedSession());
    const body = responsesFixture(editorialFixture(analysis), kind === "incomplete" ? "incomplete" : "completed");
    if (kind === "malformed") body.output[0]!.content[0]!.text = "{broken";
    if (kind === "invented") body.output[0]!.content[0]!.text = JSON.stringify({ vaccines: [] });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(kind === "refusal" ? {
      ...body, output: [{ type: "message", role: "assistant", content: [{ type: "refusal", refusal: "No" }] }],
    } : body)));
    expect(await writeAnalysisCopy(analysis)).toEqual(analysis);
  });

  it("works without OpenAI configuration and never contacts a provider", async () => {
    vi.stubEnv("OPENAI_API_KEY", ""); vi.stubEnv("OPENAI_EVALUATION_MODEL", "");
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    const response = await POST(request());
    expect(response.status).toBe(200); expect(await response.json()).toEqual(computeAnalysis(reviewedSession()));
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("preserves excipient warnings, RSV self-pay notes, and uncertainty source references across all editorial patient_explainer choices without robotic prefixes", () => {
    const cleanSession = reviewedSession();
    cleanSession.session_context.pharmacy_canton = "BE";
    cleanSession.session_context.app_language = "en";
    cleanSession.patient_extracted.birth_date.value = "1948-06-11"; // age 78 -> RSV due now & self-pay in BE
    cleanSession.patient_extracted.allergies = {
      ...cleanSession.patient_extracted.allergies,
      value: "Egg protein",
      verified_by_pharmacist: true,
      needs_review: false,
      read_status: "verified",
    };

    const cleanChoices = editorialChoices(computeAnalysis(cleanSession));

    const fluChoices = cleanChoices.find((c) => c.id === "influenza")!.patient_explainer;
    expect(fluChoices.length).toBeGreaterThanOrEqual(2);
    for (const text of fluChoices) {
      expect(text).toContain("Egg protein");
      expect(text).not.toMatch(/^For you, this means:/);
    }

    const rsvChoices = cleanChoices.find((c) => c.id === "rsv")!.patient_explainer;
    expect(rsvChoices.length).toBeGreaterThanOrEqual(2);
    for (const text of rsvChoices) {
      expect(text).toMatch(/self-pay|does not currently cover/i);
      expect(text).not.toMatch(/^For you, this means:/);
    }

    const incompleteSession = reviewedSession();
    incompleteSession.session_context.app_language = "en";
    incompleteSession.extraction_warning_codes = ["page"]; // forces DTP unknown with compact source
    const dtpChoices = editorialChoices(computeAnalysis(incompleteSession)).find((c) => c.id === "dtp")!
      .patient_explainer;
    expect(dtpChoices.length).toBeGreaterThanOrEqual(2);
    for (const text of dtpChoices) {
      expect(text).toContain("I don't know.");
      expect(text).toMatch(/\(source:/);
      expect(text).not.toMatch(/^For you, this means:/);
    }
  });

  it("propagates cancellation to an in-flight language request", async () => {
    configure(); const controller = new AbortController();
    let providerSignal: AbortSignal | undefined; let notify = () => {};
    const started = new Promise<void>((resolve) => { notify = resolve; });
    vi.stubGlobal("fetch", vi.fn((_url: unknown, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      providerSignal = init.signal!; providerSignal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))); notify();
    })));
    const pending = POST(request(reviewedSession(), controller.signal)); await started; controller.abort();
    expect((await pending).status).toBe(504); expect(providerSignal?.aborted).toBe(true);
  });
});
