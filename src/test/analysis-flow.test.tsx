import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VaccTrackerApp } from "@/components/VaccTrackerApp";
import { POST } from "../../app/api/v1/evaluate/route";
import { DICTS } from "@/lib/i18n";
import { analysisPermissionLabel, analysisText } from "@/lib/analysis-copy";
import { copyFromRequest, reviewedSession, responsesFixture } from "./evaluation-fixture";
import type { VaccineSessionPayload } from "@/types/contract";

// Route handlers execute on Node in production. This test runs the real server SDK
// inside jsdom solely to exercise UI -> client -> route -> provider transport together.
vi.mock("openai", async (original) => {
  const module = await original<typeof import("openai")>();
  return { ...module, default: class extends module.default {
    constructor(options: ConstructorParameters<typeof module.default>[0]) { super({ ...options, dangerouslyAllowBrowser: true }); }
  } };
});

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("Analyse full application path", () => {
  it.each([false, true])("reviews OCR, changes triage, calls real analysis route and renders cards (incomplete=%s)", async (incomplete) => {
    vi.stubEnv("OPENAI_API_KEY", "test-key"); vi.stubEnv("OPENAI_EVALUATION_MODEL", "test-model");
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "false");
    const session = reviewedSession();
    session.session_context.app_language = "de";
    session.booklet_pages = [{ page_index: 0, page_id: "page_0", filename: "fictional.jpg", width_px: 100, height_px: 100, rotation_deg: 0 }];
    const row = session.vaccinations_extracted.find((entry) => entry.id === "tbe4")!;
    row.needs_review = true; row.verified_by_pharmacist = false;
    if (incomplete) {
      session.extraction_warning_codes = ["page"];
      Object.assign(row, { date_raw: "2022", date_parsed: null, date_precision: "year_only", date_month: null });
    }
    let submitted: VaccineSessionPayload | undefined;
    const providerCalls: RequestInit[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const path = String(url);
      if (path === "/api/v1/extract") return Response.json(session);
      if (path === "/api/v1/evaluate") {
        submitted = JSON.parse(String(init?.body));
        return POST(new Request("http://localhost/api/v1/evaluate", init));
      }
      if (path === "https://api.openai.com/v1/responses") {
        providerCalls.push(init!);
        return Response.json(responsesFixture(copyFromRequest(init!)));
      }
      throw new Error(`Unexpected fetch: ${path}`);
    }));
    vi.stubGlobal("URL", class extends URL {
      static override createObjectURL() { return "blob:test-ocr-page"; }
    });
    const { container } = render(<VaccTrackerApp />);
    fireEvent.click(screen.getByRole("checkbox", { name: DICTS.de.fictionalConfirmed }));
    fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [new File(["image"], "fictional.jpg", { type: "image/jpeg" })] } });
    const nextBtn = await screen.findByRole("button", { name: DICTS.de.next });
    expect(nextBtn).toBeDisabled();
    expect(screen.getByText(DICTS.de.blockers)).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: DICTS.de.q_is_immunocompromised })).not.toBeInTheDocument();
    const input = screen.getByDisplayValue(incomplete ? "2022" : "12.03.2022");
    fireEvent.click(within(input.closest("tr")!).getByRole("button", { name: DICTS.de.confirm }));
    expect(nextBtn).toBeEnabled();
    fireEvent.click(nextBtn);
    // reviewedSession patient is 67 (> 55), so pregnancy question is hidden while mandatory safety questions remain visible
    const immune = await screen.findByRole("radiogroup", { name: DICTS.de.q_is_immunocompromised });
    expect(screen.queryByRole("radiogroup", { name: DICTS.de.q_is_pregnant })).not.toBeInTheDocument();
    fireEvent.click(within(immune).getByRole("radio", { name: DICTS.de.yes }));
    fireEvent.click(within(immune).getByRole("radio", { name: DICTS.de.no }));
    const analyse = screen.getByRole("button", { name: DICTS.de.evaluate });
    expect(analyse).toBeEnabled();
    fireEvent.click(analyse);
    await screen.findByRole("button", { name: DICTS.de.showPatient });
    expect(submitted?.pharmacist_triage.is_immunocompromised).toBe(false);
    expect(submitted?.vaccinations_extracted.find((entry) => entry.id === "tbe4")?.verified_by_pharmacist).toBe(true);
    expect(screen.getAllByRole("article")).toHaveLength(8);
    expect(providerCalls).toHaveLength(1);
    const card = container.querySelector('[data-vaccine-id="fsme"]')! as HTMLElement;
    expect(within(card).getByText(analysisText("de", "permission"))).toBeInTheDocument();
    if (incomplete) {
      expect(within(card).getByText(/Ich weiß es nicht\./)).toBeInTheDocument();
      expect(within(card).getByText(analysisPermissionLabel("de", "doctor_needed"))).toBeInTheDocument();
      expect(within(card).queryByText("12.03.2032")).not.toBeInTheDocument();
    } else expect(within(card).getByText("12.03.2032")).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: DICTS.de.sources }));
    expect(within(card).getAllByText("Schweizerischer Impfplan 2026").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: DICTS.de.showPatient }));
    expect(screen.getByRole("button", { name: DICTS.de.print })).toBeInTheDocument();
    if (incomplete) expect(screen.getAllByText(/Ich weiß es nicht\./).length).toBeGreaterThan(0);
  });
});
