// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, evaluate, extract } from "@/lib/api";
import { demoSession } from "@/mocks/sampleResponses";
import { computeAnalysis } from "@/server/analysis";
import { inferHistoryStatus, toWirePayload } from "@/lib/review";
import type { VaccineSessionPayload } from "@/types/contract";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("assessment request", () => {
  it("sends reviewed clinical text, triage and uncertain dates while omitting images and ignored rows", async () => {
    const session = demoSession("B3");
    session.patient_extracted.remarks.value = "Specialist follow-up needed";
    const row = session.vaccinations_extracted[0]!;
    Object.assign(row, {
      notes: "Reaction recorded after a previous dose",
      review_note: "Date was reviewed but only the year can be read",
      date_raw: "2022",
      date_parsed: null,
      date_year: 2022,
      date_month: null,
      date_precision: "year_only",
      verified_by_pharmacist: true,
    });
    session.vaccinations_extracted.push({ ...row, id: "ignored-dose", ignored: true });
    session.booklet_pages[0]!.src = "blob:private-image";
    session.extraction_warnings = ["The document is partially unreadable"];
    session.extraction_warning_codes = ["page"];
    const snapshot = structuredClone(session);
    const fetcher = vi.fn(() => Promise.resolve(Response.json(computeAnalysis(session))));
    vi.stubGlobal("fetch", fetcher);

    await evaluate(session);

    const [path, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const wire = JSON.parse(String(init.body)) as VaccineSessionPayload;
    expect(path).toBe("/api/v1/evaluate");
    expect(init.method).toBe("POST");
    expect(wire.patient_extracted).toEqual(session.patient_extracted);
    expect(wire.pharmacist_triage).toEqual(session.pharmacist_triage);
    expect(wire.has_ignored_entries).toBe(true);
    expect(inferHistoryStatus(wire)).toBe("partial_booklet");
    expect(wire.vaccinations_extracted[0]).toMatchObject({
      notes: row.notes, review_note: row.review_note, date_parsed: null, date_precision: "year_only",
      source_region: row.source_region, verified_by_pharmacist: true,
    });
    expect(wire.vaccinations_extracted.some((dose) => dose.id === "ignored-dose")).toBe(false);
    expect(wire.booklet_pages.some((page) => "src" in page)).toBe(false);
    expect(wire.extraction_warnings).toEqual(session.extraction_warnings);
    expect(wire.extraction_warning_codes).toEqual(["page"]);
    expect(session).toEqual(snapshot);
    expect(toWirePayload(session)).toEqual(wire);
  });

  it.each([
    "evaluation_not_configured", "evaluation_provider_failed", "evaluation_invalid_response",
    "evaluation_refused", "evidence_unavailable",
  ] as const)("preserves the server error code %s for translated feedback", async (code) => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ error: code }, { status: 503 }))));
    await expect(evaluate(demoSession("B2"))).rejects.toEqual(new ApiError(code));
  });

  it("allows 120 seconds for evaluation while preserving the 45-second OCR timeout", async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    vi.stubGlobal("fetch", vi.fn((_path: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      const signal = init.signal!;
      signals.push(signal);
      signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    })));
    const session = demoSession("B2");
    const assessment = evaluate(session).catch((error: unknown) => error);
    const extraction = extract([], session.session_context, true).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(45_000);
    expect(signals[0]?.aborted).toBe(false);
    expect(signals[1]?.aborted).toBe(true);
    expect(await extraction).toEqual(new ApiError("request_timeout"));
    await vi.advanceTimersByTimeAsync(74_999);
    expect(signals[0]?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signals[0]?.aborted).toBe(true);
    expect(await assessment).toEqual(new ApiError("request_timeout"));
  });
});
