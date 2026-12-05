import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VaccineNavigatorApp } from "@/components/VaccineNavigatorApp";
import { demoSession } from "@/mocks/sampleResponses";
import { SessionProvider, useSession } from "@/state/useSessionStore";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { BookletViewer } from "@/components/BookletViewer";
import { ExtractionTable, PatientPanel } from "@/components/ExtractionTable";
import { TriagePanel } from "@/components/TriagePanel";
import { VerdictDashboard } from "@/components/VerdictDashboard";
import { PatientExplainer } from "@/components/PatientExplainer";
import { computeAnalysis } from "@/server/analysis";
import { analysisPermissionLabel, analysisText } from "@/lib/analysis-copy";
import { DICTS } from "@/lib/i18n";
import type { VaccineSessionPayload } from "@/types/contract";

function evaluateRequest(init?: RequestInit) {
  const session = JSON.parse(String(init?.body)) as VaccineSessionPayload;
  return Promise.resolve(Response.json(computeAnalysis(session)));
}

function DemoHarness({ id }: { id: "B1" | "B2" | "B3" | "B4" | "B5" }) {
  const { load, view } = useSession();
  useEffect(() => {
    const s = demoSession(id);
    s.session_context.app_language = "en";
    s.session_context.patient_language = "en";
    s.vaccinations_extracted = s.vaccinations_extracted.map((v) => ({
      ...v,
      verified_by_pharmacist: true,
    }));
    load(s);
  }, [id, load]);

  if (view === "patient") return <PatientExplainer />;
  if (view === "verdict") return <VerdictDashboard />;
  return (
    <>
      <BookletViewer />
      <PatientPanel />
      <ExtractionTable />
      <TriagePanel />
    </>
  );
}

describe("VaccineNavigatorApp UI flow", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn((input: string, init?: RequestInit) => {
      if (input === "/api/v1/evaluate") return evaluateRequest(init);
      throw new Error(`Unexpected request to ${input}`);
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("renders the start screen with reference date 05.12.2026 and language switcher", () => {
    render(<VaccineNavigatorApp />);
    expect(screen.getByText("Impf-Navigator")).toBeInTheDocument();
    expect(screen.getByText("05.12.2026")).toBeInTheDocument();
    expect(screen.getByText("Impfausweis hinzufügen")).toBeInTheDocument();
  });

  it("loads B3 allergies field, evaluates B3, updates triage without stale state, and opens Patient Mode", async () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <SessionProvider>
          <TooltipProvider>
            <DemoHarness id="B3" />
          </TooltipProvider>
        </SessionProvider>
      </QueryClientProvider>,
    );

    // Allergies field should display Penicillin?
    expect(await screen.findByDisplayValue("Penicillin?")).toBeInTheDocument();

    // Run evaluation
    fireEvent.click(screen.getByRole("button", { name: /Analys/i }));

    // The dashboard renders the result returned by the API.
    expect(await screen.findByText("78")).toBeInTheDocument();
    expect(screen.getByText("BE")).toBeInTheDocument();

    // Return to the form, update triage, and analyse the updated snapshot.
    fireEvent.click(screen.getByRole("button", { name: DICTS.de.backToReview }));
    const group = screen.getByRole("radiogroup", { name: DICTS.de.q_is_pregnant });
    fireEvent.click(within(group).getByRole("radio", { name: DICTS.de.no }));
    fireEvent.click(screen.getByRole("button", { name: DICTS.de.evaluate }));
    await screen.findByRole("button", { name: DICTS.de.showPatient });
    const calls = vi.mocked(fetch).mock.calls;
    const after = JSON.parse(String(calls[1]?.[1]?.body)) as VaccineSessionPayload;
    expect(after.pharmacist_triage.is_pregnant).toBe(false);
    expect(after.patient_extracted.allergies.value).toBe("Penicillin?");

    // Switch to Patient Mode (Part A)
    fireEvent.click(screen.getByRole("button", { name: /Der Person zeigen|Show to patient/i }));
    expect(
      await screen.findByRole("heading", { level: 1, name: /Impf/ }),
    ).toBeInTheDocument();
  });

  it("uploads with consent, requires OCR review, and renders the evaluation and printable patient view", async () => {
    const copy = DICTS.de;
    const session = demoSession("B2");
    session.booklet_pages = session.booklet_pages.slice(0, 1);
    const row = session.vaccinations_extracted.find((entry) => entry.source_region?.page_index === 0)!;
    session.vaccinations_extracted = [{ ...row, needs_review: true, verified_by_pharmacist: false }];
    const fetcher = vi.fn((input: string, init?: RequestInit) => {
      if (input === "/api/v1/extract") {
        const body = init?.body as FormData;
        expect(body.get("fictional_data_confirmed")).toBe("true");
        expect(body.getAll("images")).toHaveLength(1);
        return Promise.resolve(Response.json(session));
      }
      return evaluateRequest(init);
    });
    vi.stubGlobal("fetch", fetcher);
    vi.stubGlobal("URL", class extends URL {
      static override createObjectURL() { return "blob:fictional-booklet"; }
    });

    const { container } = render(<VaccineNavigatorApp />);
    const upload = screen.getByRole("button", { name: copy.chooseButton });
    expect(upload).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: copy.fictionalConfirmed }));
    expect(upload).toBeEnabled();
    fireEvent.change(container.querySelector("input[type=file]")!, {
      target: { files: [new File(["example"], "fictional.jpg", { type: "image/jpeg" })] },
    });

    expect(await screen.findByAltText(`${copy.page} 1`)).toHaveAttribute("src", "blob:fictional-booklet");
    const analyse = screen.getByRole("button", { name: copy.evaluate });
    expect(analyse).toBeDisabled();
    const vaccine = screen.getByDisplayValue(row.vaccine_raw);
    fireEvent.click(within(vaccine.closest("tr")!).getByRole("button", { name: copy.confirm }));
    expect(analyse).toBeEnabled();
    fireEvent.click(analyse);
    fireEvent.click(await screen.findByRole("button", { name: copy.showPatient }));
    expect(screen.getByRole("button", { name: copy.print })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/Impf/);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(["/api/v1/extract", "/api/v1/evaluate"]);
  });

  it("highlights at most one active blue region on the booklet when hovering another row after selecting Allergies", async () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <SessionProvider>
          <TooltipProvider>
            <DemoHarness id="B2" />
          </TooltipProvider>
        </SessionProvider>
      </QueryClientProvider>,
    );

    const tdInput = await screen.findByDisplayValue("Td-pur");
    const allergiesBox = document.getElementById("box-patient_allergies");
    const tdPurBox = document.getElementById("box-b2_vac_03");
    expect(allergiesBox).not.toBeNull();
    expect(tdPurBox).not.toBeNull();

    // Focus Allergies -> only Allergies is highlighted in blue
    const textareas = document.querySelectorAll("textarea");
    const allergiesTextarea = textareas[0];
    expect(allergiesTextarea).toBeDefined();
    if (allergiesTextarea) fireEvent.focus(allergiesTextarea);

    expect(allergiesBox?.className).toContain("border-info");
    expect(tdPurBox?.className).not.toContain("border-info");

    // Hover Td-pur row -> only Td-pur is highlighted in blue (not both Allergies and Td-pur)
    const tdRow = tdInput.closest("tr");
    expect(tdRow).not.toBeNull();
    if (tdRow) fireEvent.mouseEnter(tdRow);

    expect(tdPurBox?.className).toContain("border-info");
    expect(allergiesBox?.className).not.toContain("border-info");

    // Focus Td-pur input -> selection moves from Allergies to Td-pur
    fireEvent.focus(tdInput);
    if (tdRow) fireEvent.mouseLeave(tdRow);

    expect(tdPurBox?.className).toContain("border-info");
    expect(allergiesBox?.className).not.toContain("border-info");
  });

  it("renders the returned pharmacy decision and date reasoning for every vaccine, including uncertainty", async () => {
    const response = computeAnalysis(demoSession("B2"));
    response.vaccines = response.vaccines.map((vaccine, index) => ({
      ...vaccine,
      action_summary: `Clinical reason ${index}`,
      next_dose_date: index === 0 ? "2027-04-12" : null,
      pharmacy_permission: {
        status: index === 0 ? "allowed" : index === 1 ? "not_allowed" : "doctor_needed",
        label: analysisPermissionLabel("de", index === 0 ? "allowed" : index === 1 ? "not_allowed" : "doctor_needed"),
        reason: `Administration reason ${index}`,
      },
      patient_explainer: `Patient explanation ${index}`,
    }));
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json(response))));
    render(<SessionProvider><TooltipProvider><DemoHarness id="B2" /></TooltipProvider></SessionProvider>);
    fireEvent.click(await screen.findByRole("button", { name: DICTS.de.evaluate }));
    expect(await screen.findByText(analysisText("de", "neutralNote"))).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(response.vaccines.length);
    expect(screen.getByText(analysisPermissionLabel("de", "allowed"))).toBeInTheDocument();
    expect(screen.getByText(analysisPermissionLabel("de", "not_allowed"))).toBeInTheDocument();
    expect(screen.getByText("12.04.2027")).toBeInTheDocument();
    expect(screen.getAllByText(analysisText("de", "noDate"))).toHaveLength(response.vaccines.length - 1);
    for (let index = 0; index < response.vaccines.length; index++) {
      expect(screen.getByText(`Administration reason ${index}`)).toBeInTheDocument();
      expect(screen.getByText(`Clinical reason ${index}`)).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("button", { name: DICTS.de.showPatient }));
    expect(screen.getByText("Patient explanation 0")).toBeInTheDocument();
  });

  it("retains reviewed inputs after an evaluation failure and permits a retry from the results screen", async () => {
    const session = demoSession("B2");
    session.booklet_pages = session.booklet_pages.slice(0, 1);
    session.vaccinations_extracted = [];
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve(url === "/api/v1/extract"
      ? Response.json(session)
      : Response.json({ error: "evaluation_not_configured" }, { status: 503 }))));
    vi.stubGlobal("URL", class extends URL {
      static override createObjectURL() { return "blob:reviewed-page"; }
    });
    const { container } = render(<VaccineNavigatorApp />);
    fireEvent.click(screen.getByRole("checkbox", { name: DICTS.de.fictionalConfirmed }));
    fireEvent.change(container.querySelector("input[type=file]")!, {
      target: { files: [new File(["page"], "page.jpg", { type: "image/jpeg" })] },
    });
    await screen.findByRole("button", { name: DICTS.de.evaluate });
    const allergy = document.querySelectorAll("textarea")[0]!;
    fireEvent.change(allergy, { target: { value: "Confirmed allergy detail" } });
    fireEvent.click(screen.getByRole("button", { name: DICTS.de.evaluate }));
    expect(await screen.findByRole("alert")).toHaveTextContent(DICTS.de.api_evaluation_not_configured);
    expect(screen.getByRole("button", { name: DICTS.de.evaluate })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: DICTS.de.backToReview }));
    expect(screen.getByDisplayValue("Confirmed allergy detail")).toBeInTheDocument();
  });

  it("aborts an outdated assessment when inputs change and ignores a late response", async () => {
    let resolve!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((done) => { resolve = done; })));
    const { result } = renderHook(() => useSession(), { wrapper: SessionProvider });
    const session = demoSession("B2");
    act(() => result.current.load(session));
    let pending!: Promise<void>;
    act(() => { pending = result.current.runEvaluation(); });
    expect(result.current.view).toBe("verdict");
    expect(result.current.evaluationPending).toBe(true);
    const signal = vi.mocked(fetch).mock.calls[0]?.[1]?.signal;
    act(() => result.current.setPayload((old) => ({
      ...old,
      session_context: { ...old.session_context, pharmacy_canton: "GE" },
    })));
    expect(signal?.aborted).toBe(true);
    await act(async () => {
      resolve(Response.json(computeAnalysis(session)));
      await pending;
    });
    expect(result.current.view).toBe("review");
    expect(result.current.evaluation).toBeNull();
    expect(result.current.payload.session_context.pharmacy_canton).toBe("GE");
  });

  it("invalidates results when adding OCR pages and preserves conflicting patient text for review", async () => {
    const initial = demoSession("B3");
    const incoming = demoSession("B2");
    incoming.booklet_pages = incoming.booklet_pages.slice(0, 1);
    incoming.patient_extracted.allergies.value = "Additional allergy from new page";
    incoming.patient_extracted.remarks.value = "Additional clinical remark";
    initial.patient_extracted.remarks.value = "Original clinical remark";
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => url === "/api/v1/extract"
      ? Promise.resolve(Response.json(incoming)) : evaluateRequest(init)));
    vi.stubGlobal("URL", class extends URL {
      static override createObjectURL() { return "blob:added-page"; }
    });
    const { result } = renderHook(() => useSession(), { wrapper: SessionProvider });
    act(() => { result.current.load(initial); result.current.setFictionalDataConfirmed(true); });
    await act(() => result.current.runEvaluation());
    expect(result.current.evaluation).not.toBeNull();
    await act(() => result.current.importBooklet([new File(["page"], "page.jpg", { type: "image/jpeg" })], true));
    expect(result.current.evaluation).toBeNull();
    expect(result.current.view).toBe("review");
    expect(result.current.payload.patient_extracted.allergies).toMatchObject({
      value: "Penicillin?\nAdditional allergy from new page", needs_review: true, verified_by_pharmacist: false,
    });
    expect(result.current.payload.patient_extracted.remarks.value).toBe("Original clinical remark\nAdditional clinical remark");
  });
});
