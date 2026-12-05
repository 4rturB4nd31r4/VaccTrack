import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
import { POST as evaluateRoute } from "../../app/api/v1/evaluate/route";
import { DICTS } from "@/lib/i18n";

function evaluateRequest(init?: RequestInit) {
  return evaluateRoute(new Request("http://localhost/api/v1/evaluate", {
    method: "POST",
    headers: init?.headers,
    body: init?.body,
  }));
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

  it("renders the start screen with reference date 05.12.2026, Team Amazon.ia footer, and no OpenAI mention", () => {
    render(<VaccineNavigatorApp />);
    expect(screen.getByText("Impf-Navigator")).toBeInTheDocument();
    expect(screen.getByText("05.12.2026")).toBeInTheDocument();
    expect(screen.getByText("Impfausweis hinzufügen")).toBeInTheDocument();
    expect(screen.getByText(/© 2026 Team Amazon\.ia/)).toBeInTheDocument();
    expect(screen.getByText(/Artur, Henrique, PLL/)).toBeInTheDocument();
    expect(screen.queryByText(/openai/i)).not.toBeInTheDocument();
  });

  it("loads a sample booklet locally with mock data without calling any backend API", async () => {
    const fetcher = vi.fn(() => {
      throw new Error("Backend should not be called in sample mock mode");
    });
    vi.stubGlobal("fetch", fetcher);

    const copy = DICTS.de;
    render(<VaccineNavigatorApp />);

    // Sample button is enabled immediately without checking upload consent
    const sampleBtn = screen.getByRole("button", { name: copy.loadSample });
    expect(sampleBtn).toBeEnabled();
    fireEvent.keyDown(sampleBtn, { key: "ArrowDown" });

    const b2Item = await screen.findByRole("menuitem", { name: "B2 · NE" });
    fireEvent.click(b2Item);

    // Loaded B2 mock rows locally
    expect(await screen.findByDisplayValue("Td-pur")).toBeInTheDocument();
    for (const btn of screen.getAllByRole("button", { name: copy.confirm })) {
      fireEvent.click(btn);
    }

    // Evaluate locally with mockEngine (zero fetch calls)
    fireEvent.click(screen.getByRole("button", { name: copy.evaluate }));
    expect(await screen.findByText("67")).toBeInTheDocument();
    expect(screen.getByText(copy.mockNote)).toBeInTheDocument();

    // Switch to Patient Mode locally
    fireEvent.click(screen.getByRole("button", { name: copy.showPatient }));
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(/Impfstatus/);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("loads B3 allergies field, evaluates B3, updates follow-up without stale state, and opens Patient Mode", async () => {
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

    // The dashboard renders the result returned by the evaluation route.
    expect(await screen.findByText("78")).toBeInTheDocument();
    expect(screen.getByText("BE")).toBeInTheDocument();

    // Clicking a follow-up question recalculates and removes that follow-up (regression check for stale closure)
    const followUpGroups = screen.getAllByRole("radiogroup");
    expect(followUpGroups.length).toBeGreaterThan(0);
    const firstNoButton = followUpGroups[0]?.querySelectorAll("button")[0];
    expect(firstNoButton).toBeDefined();
    if (firstNoButton) fireEvent.click(firstNoButton);

    await waitFor(() => {
      expect(screen.getAllByRole("radiogroup").length).toBeLessThan(followUpGroups.length);
    });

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
});
