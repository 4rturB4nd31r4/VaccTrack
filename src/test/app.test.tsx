import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VaccTrackerApp } from "@/components/VaccTrackerApp";
import { demoSession } from "@/mocks/sampleResponses";
import { SessionProvider, useSession } from "@/state/useSessionStore";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { BookletViewer, computeFitZoomScale } from "@/components/BookletViewer";
import { ExtractionTable, PatientPanel } from "@/components/ExtractionTable";
import { TriagePanel } from "@/components/TriagePanel";
import { VerdictDashboard } from "@/components/VerdictDashboard";
import { PatientExplainer } from "@/components/PatientExplainer";
import { computeAnalysis } from "@/server/analysis";
import { DICTS, VACCINE_NAMES } from "@/lib/i18n";
import { CORE_VACCINES, type VaccineSessionPayload } from "@/types/contract";

function evaluateRequest(init?: RequestInit) {
  const session = JSON.parse(String(init?.body)) as VaccineSessionPayload;
  return Promise.resolve(Response.json(computeAnalysis(session)));
}

function DemoHarness({ id }: { id: "B1" | "B2" | "B3" | "B4" | "B5" }) {
  const { load, view } = useSession();
  useEffect(() => {
    const s = demoSession(id);
    s.session_context.app_language = "en";
    s.vaccinations_extracted = s.vaccinations_extracted.map((v) => ({
      ...v,
      verified_by_pharmacist: true,
    }));
    load(s);
  }, [id, load]);

  if (view === "patient") return <PatientExplainer />;
  if (view === "verdict") return <VerdictDashboard />;
  if (view === "triage") {
    return (
      <>
        <BookletViewer />
        <TriagePanel />
      </>
    );
  }
  return (
    <>
      <BookletViewer />
      <PatientPanel />
      <ExtractionTable />
    </>
  );
}

describe("VaccTrackerApp UI flow", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn((input: string, init?: RequestInit) => {
      if (input === "/api/v1/evaluate") return evaluateRequest(init);
      throw new Error(`Unexpected request to ${input}`);
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("renders the start screen with reference date 05.12.2026, single manual-entry button, Team Amazon.ia footer, and no OpenAI mention", () => {
    render(<VaccTrackerApp />);
    expect(screen.getByText("VaccTracker")).toBeInTheDocument();
    expect(screen.getByText("On track with your health")).toBeInTheDocument();
    expect(screen.getByText("05.12.2026")).toBeInTheDocument();
    expect(screen.getByText("Impfausweis hinzufügen")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: DICTS.de.manual })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Kein Ausweis/i })).not.toBeInTheDocument();
    expect(screen.getByText(/© 2026 Team Amazon\.ia/)).toBeInTheDocument();
    expect(screen.getByText(DICTS.de.footerAuthors)).toBeInTheDocument();
    expect(screen.queryByText(/openai/i)).not.toBeInTheDocument();
  });

  it("loads a sample booklet and evaluates it through the real deterministic backend API without OCR", async () => {
    const fetcher = vi.fn((input: string, init?: RequestInit) => {
      if (input === "/api/v1/evaluate") return evaluateRequest(init);
      throw new Error(`Unexpected request to ${input}`);
    });
    vi.stubGlobal("fetch", fetcher);

    const copy = DICTS.de;
    render(<VaccTrackerApp />);

    // Sample button is enabled immediately without checking upload consent
    const sampleBtn = screen.getByRole("button", { name: copy.loadSample });
    expect(sampleBtn).toBeEnabled();
    fireEvent.keyDown(sampleBtn, { key: "ArrowDown" });

    const b2Item = await screen.findByRole("menuitem", { name: "B2 · NE" });
    fireEvent.click(b2Item);

    // Loaded B2 sample rows on the patient & vaccinations screen (triage hidden until Next)
    expect(await screen.findByDisplayValue("Td-pur")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: copy.evaluate })).not.toBeInTheDocument();
    expect(screen.getByText(copy.blockers)).toBeInTheDocument();
    const nextBtn = screen.getByRole("button", { name: copy.next });
    expect(nextBtn).toBeDisabled();
    for (const btn of screen.getAllByRole("button", { name: copy.confirm })) {
      fireEvent.click(btn);
    }
    expect(nextBtn).toBeEnabled();

    // Advance to Triage, verify back navigation works, then return and evaluate via /api/v1/evaluate
    fireEvent.click(nextBtn);
    const backToExtraction = await screen.findByRole("button", { name: copy.backToExtraction });
    fireEvent.click(backToExtraction);
    expect(await screen.findByDisplayValue("Td-pur")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: copy.next }));

    fireEvent.click(await screen.findByRole("button", { name: copy.evaluate }));
    expect(await screen.findByText("67")).toBeInTheDocument();
    expect(screen.getByText(copy.mockNote)).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toBe("/api/v1/evaluate");

    // Switch to Patient Mode and verify report heading
    fireEvent.click(screen.getByRole("button", { name: copy.showPatient }));
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(copy.appName);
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

    // Allergies field should display Penicillin? and flag it as malformed, blocking Next and Confirm all
    const allergiesInput = await screen.findByDisplayValue("Penicillin?");
    expect(allergiesInput).toBeInTheDocument();
    expect(screen.getByText(DICTS.de.commaListInvalid)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: DICTS.de.next })).toBeDisabled();
    expect(screen.getByRole("button", { name: DICTS.de.confirmAll })).toBeDisabled();

    // Fix malformed "Penicillin?" to clean comma-separated entry -> Next enables
    fireEvent.change(allergiesInput, { target: { value: "Penicillin" } });
    expect(screen.queryByText(DICTS.de.commaListInvalid)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: DICTS.de.next })).toBeEnabled();

    // Move to Triage and run evaluation
    fireEvent.click(screen.getByRole("button", { name: DICTS.de.next }));
    fireEvent.click(await screen.findByRole("button", { name: /Analys/i }));

    // The dashboard renders the result returned by the API, including concrete missing-booklet details.
    expect(await screen.findByText("78")).toBeInTheDocument();
    expect(screen.getByText("BE")).toBeInTheDocument();
    const statusBanner = screen.getByRole("status");
    expect(statusBanner.textContent).toContain("1968 · Tetanus");
    expect(statusBanner.textContent).toContain("lt. Patient/in");
    expect(statusBanner.textContent).toContain("Penicillin");

    // Return to triage, update triage, and analyse the updated snapshot.
    // B3 patient is 78 (> 55), so pregnancy question is hidden while mandatory safety questions remain visible.
    fireEvent.click(screen.getByRole("button", { name: DICTS.de.backToTriage }));
    const group = await screen.findByRole("radiogroup", { name: DICTS.de.q_is_immunocompromised });
    expect(screen.queryByRole("radiogroup", { name: DICTS.de.q_is_pregnant })).not.toBeInTheDocument();
    fireEvent.click(within(group).getByRole("radio", { name: DICTS.de.no }));
    fireEvent.click(screen.getByRole("button", { name: DICTS.de.evaluate }));
    await screen.findByRole("button", { name: DICTS.de.showPatient });
    const calls = vi.mocked(fetch).mock.calls;
    const after = JSON.parse(String(calls[1]?.[1]?.body)) as VaccineSessionPayload;
    expect(after.pharmacist_triage.is_immunocompromised).toBe(false);
    expect(after.patient_extracted.allergies.value).toBe("Penicillin");

    // Switch to Patient Mode (Part A)
    fireEvent.click(screen.getByRole("button", { name: /Der Person zeigen|Show to patient/i }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "VaccTracker" }),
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

    const { container } = render(<VaccTrackerApp />);
    const upload = screen.getByRole("button", { name: copy.chooseButton });
    expect(upload).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: copy.fictionalConfirmed }));
    expect(upload).toBeEnabled();
    fireEvent.change(container.querySelector("input[type=file]")!, {
      target: { files: [new File(["example"], "fictional.jpg", { type: "image/jpeg" })] },
    });

    expect(await screen.findByAltText(`${copy.page} 1`)).toHaveAttribute("src", "blob:fictional-booklet");
    // Once pages are loaded, the redundant fictional-data confirmation checkbox is no longer shown below thumbnails
    expect(screen.queryByRole("checkbox", { name: copy.fictionalConfirmed })).not.toBeInTheDocument();
    const nextBtn = screen.getByRole("button", { name: copy.next });
    expect(nextBtn).toBeDisabled();
    expect(screen.getByText(copy.blockers)).toBeInTheDocument();
    const vaccine = screen.getByDisplayValue(row.vaccine_raw);
    fireEvent.click(within(vaccine.closest("tr")!).getByRole("button", { name: copy.confirm }));
    expect(nextBtn).toBeEnabled();
    fireEvent.click(nextBtn);
    const analyse = await screen.findByRole("button", { name: copy.evaluate });
    expect(analyse).toBeEnabled();
    fireEvent.click(analyse);
    fireEvent.click(await screen.findByRole("button", { name: copy.showPatient }));
    expect(screen.getByRole("button", { name: copy.print })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("VaccTracker");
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

    // Focus Td-pur input -> selection moves from Allergies to Td-pur and highlights its vaccine cell
    fireEvent.focus(tdInput);
    if (tdRow) fireEvent.mouseLeave(tdRow);

    expect(tdPurBox?.className).toContain("border-info");
    expect(allergiesBox?.className).not.toContain("border-info");
    expect(document.querySelector('[data-active-cell="vaccine"]')).not.toBeNull();

    // Focus Td-pur date input -> cell highlight switches to date
    const tdDateInput = within(tdRow!).getByLabelText(DICTS.de.date);
    fireEvent.focus(tdDateInput);
    expect(document.querySelector('[data-active-cell="date"]')).not.toBeNull();
  });

  it("renders all extracted vaccines in a single list without tabs and highlights rows or patient textboxes when clicking booklet regions", async () => {
    const qc = new QueryClient();
    const Wrapper = () => {
      const { load, setActivePage } = useSession();
      useEffect(() => {
        const s = demoSession("B1");
        s.session_context.app_language = "en";
        // Make vac_02 green (confirmed) and vac_08 (bonus MMR-II on page 1) green, keep vac_01 orange (needs_review) and vac_12 red (unverifiable)
        s.vaccinations_extracted = s.vaccinations_extracted.map((v) =>
          v.id === "vac_02" || v.id === "vac_08" ? { ...v, verified_by_pharmacist: true } : v,
        );
        // Make allergies orange (needs_review) on page 0
        s.patient_extracted.allergies = {
          ...s.patient_extracted.allergies,
          value: "Penicillin?",
          needs_review: true,
          read_status: "needs_review",
          verified_by_pharmacist: false,
        };
        load(s);
      }, [load]);
      return (
        <>
          <button type="button" onClick={() => setActivePage(1)}>
            go-page-2
          </button>
          <BookletViewer />
          <PatientPanel />
          <ExtractionTable />
          <TriagePanel />
        </>
      );
    };

    render(
      <QueryClientProvider client={qc}>
        <SessionProvider>
          <TooltipProvider>
            <Wrapper />
          </TooltipProvider>
        </SessionProvider>
      </QueryClientProvider>,
    );

    // 1. Single unified table (no tablist) includes both core and non-core vaccines (e.g. MMR-II)
    const orangeVacBox = await screen.findByRole("button", { name: "16.06.1992 · DiTePer + Polio" });
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(document.getElementById("panel-vac_08")).not.toBeNull();
    fireEvent.mouseDown(orangeVacBox, { clientX: 10, clientY: 10 });
    fireEvent.click(orangeVacBox, { clientX: 10, clientY: 10 });
    expect(document.getElementById("panel-vac_01")?.className).toContain("bg-info-soft");

    // 2. Dragging across green box (> 6px) must NOT change selection
    const greenVacBox = screen.getByRole("button", { name: "20.08.1992 · DiTePer + Polio" });
    fireEvent.mouseDown(greenVacBox, { clientX: 10, clientY: 10 });
    fireEvent.click(greenVacBox, { clientX: 40, clientY: 10 });
    expect(document.getElementById("panel-vac_01")?.className).toContain("bg-info-soft");
    expect(document.getElementById("panel-vac_02")?.className).not.toContain("bg-info-soft");

    // 3. Genuine click on green verified box (vac_02) -> highlights vac_02 row on right panel
    fireEvent.mouseDown(greenVacBox, { clientX: 10, clientY: 10 });
    fireEvent.click(greenVacBox, { clientX: 12, clientY: 11 });
    expect(document.getElementById("panel-vac_02")?.className).toContain("bg-info-soft");
    expect(document.getElementById("panel-vac_01")?.className).not.toContain("bg-info-soft");

    // 4. Hover & click neutral (non-permanently highlighted) Remarks field -> previews blue on hover and selects on click
    const remarksBox = screen.getByRole("button", { name: DICTS.de.remarks });
    fireEvent.mouseEnter(remarksBox);
    expect(remarksBox.className).toContain("border-info");
    expect(document.getElementById("panel-patient_remarks")?.className).toContain("bg-info-soft");
    fireEvent.mouseDown(remarksBox, { clientX: 5, clientY: 5 });
    fireEvent.click(remarksBox, { clientX: 5, clientY: 5 });
    fireEvent.mouseLeave(remarksBox);
    expect(document.getElementById("panel-patient_remarks")?.className).toContain("bg-info-soft");

    // 4b. Hover & click neutral (non-permanently highlighted) vaccination row (vac_03) -> previews blue and selects row on right panel
    const neutralVacBox = screen.getByRole("button", { name: "22.10.1992 · DiTePer + Polio" });
    expect(neutralVacBox.className).toContain("border-transparent");
    fireEvent.mouseEnter(neutralVacBox);
    expect(neutralVacBox.className).toContain("border-info");
    expect(document.getElementById("panel-vac_03")?.className).toContain("bg-info-soft");
    fireEvent.mouseDown(neutralVacBox, { clientX: 8, clientY: 8 });
    fireEvent.click(neutralVacBox, { clientX: 8, clientY: 8 });
    fireEvent.mouseLeave(neutralVacBox);
    expect(document.getElementById("panel-vac_03")?.className).toContain("bg-info-soft");

    // 5. Click orange patient field box (Allergies) -> highlights Allergies card on right panel
    const allergiesBox = screen.getByRole("button", { name: DICTS.de.allergies });
    fireEvent.mouseDown(allergiesBox, { clientX: 5, clientY: 5 });
    fireEvent.click(allergiesBox, { clientX: 5, clientY: 5 });
    expect(document.getElementById("panel-patient_allergies")?.className).toContain("bg-info-soft");

    // 6. Switch to page 2: click red unverifiable box (vac_12) -> highlights vac_12 row
    fireEvent.click(screen.getByRole("button", { name: "go-page-2" }));
    const redBox = await screen.findByRole("button", { name: "19/1.16 · FSME Immun" });
    fireEvent.mouseDown(redBox, { clientX: 10, clientY: 10 });
    fireEvent.click(redBox, { clientX: 10, clientY: 10 });
    expect(document.getElementById("panel-vac_12")?.className).toContain("bg-info-soft");

    // 7. Click green non-core vaccine box (vac_08, MMR-II) -> highlights row directly in the unified table
    const bonusBox = screen.getByRole("button", { name: "28.05.1993 · MMR-II" });
    fireEvent.mouseDown(bonusBox, { clientX: 10, clientY: 10 });
    fireEvent.click(bonusBox, { clientX: 10, clientY: 10 });
    expect(document.getElementById("panel-vac_08")?.className).toContain("bg-info-soft");
  });

  it("computes a fit zoom scale that keeps the entire clicked region inside the viewport", () => {
    // Wide Allergies box when viewport is already zoomed to 2.5x: unscaled element is 210x51 inside 500x500
    const allergiesScale = computeFitZoomScale(
      { width: 0.42, height: 0.14 },
      { wrapperWidth: 500, wrapperHeight: 500, elWidth: 525, elHeight: 127.5, currentScale: 2.5 },
    );
    expect(210 * allergiesScale).toBeLessThanOrEqual(500 * 0.85 + 0.01);
    expect(51 * allergiesScale).toBeLessThanOrEqual(500 * 0.85 + 0.01);
    expect(allergiesScale).toBeGreaterThanOrEqual(1.5);

    // Tall region inside a shorter viewport: unscaled element is 225x260 inside 500x320
    const tallScale = computeFitZoomScale(
      { width: 0.45, height: 0.7 },
      { wrapperWidth: 500, wrapperHeight: 320, elWidth: 225, elHeight: 260, currentScale: 1 },
    );
    expect(225 * tallScale).toBeLessThanOrEqual(500 * 0.85 + 0.01);
    expect(260 * tallScale).toBeLessThanOrEqual(320 * 0.85 + 0.01);

    // Compact field (Date of birth) zooms in cleanly without exceeding max 3x
    const dobScale = computeFitZoomScale(
      { width: 0.2, height: 0.05 },
      { wrapperWidth: 500, wrapperHeight: 500, elWidth: 100, elHeight: 18, currentScale: 1 },
    );
    expect(dobScale).toBeGreaterThan(2);
    expect(dobScale).toBeLessThanOrEqual(3);
  });

  it("confirms both patient fields and vaccinations with Confirm all, while preserving ignored rows", async () => {
    const qc = new QueryClient();
    const copy = DICTS.de;
    const Wrapper = () => {
      const { load } = useSession();
      useEffect(() => {
        const s = demoSession("B3");
        s.patient_extracted.birth_date = {
          ...s.patient_extracted.birth_date,
          needs_review: true,
          read_status: "needs_review",
          verified_by_pharmacist: false,
        };
        s.patient_extracted.allergies = {
          ...s.patient_extracted.allergies,
          needs_review: true,
          read_status: "needs_review",
          verified_by_pharmacist: false,
        };
        // Ignore the first row to verify Confirm all does not un-ignore it
        s.vaccinations_extracted = s.vaccinations_extracted.map((v, i) =>
          i === 0 ? { ...v, ignored: true } : v,
        );
        load(s);
      }, [load]);
      return (
        <>
          <PatientPanel />
          <ExtractionTable />
        </>
      );
    };

    render(
      <QueryClientProvider client={qc}>
        <SessionProvider>
          <TooltipProvider>
            <Wrapper />
          </TooltipProvider>
        </SessionProvider>
      </QueryClientProvider>,
    );

    const confirmAllBtn = await screen.findByRole("button", { name: copy.confirmAll });
    const nextBtn = screen.getByRole("button", { name: copy.next });
    // Malformed "Penicillin?" blocks Confirm all and Next until corrected to a valid comma-separated list
    expect(confirmAllBtn).toBeDisabled();
    expect(nextBtn).toBeDisabled();
    fireEvent.change(screen.getByDisplayValue("Penicillin?"), { target: { value: "Penicillin" } });

    expect(confirmAllBtn).toBeEnabled();
    expect(nextBtn).toBeDisabled();
    expect(screen.getAllByRole("button", { name: copy.confirm }).length).toBeGreaterThan(2);

    fireEvent.click(confirmAllBtn);

    expect(confirmAllBtn).toBeDisabled();
    expect(screen.queryByRole("button", { name: copy.confirm })).not.toBeInTheDocument();
    // Ignored row stays ignored (Restore button still shown)
    expect(screen.getByRole("button", { name: copy.restore })).toBeInTheDocument();
    expect(nextBtn).toBeEnabled();
  });

  it("blocks individual and bulk confirmation when B3 has an IPV mismatch, and unblocks after removing IPV via antigen popover", async () => {
    const qc = new QueryClient();
    const copy = DICTS.de;
    const Wrapper = () => {
      const { load } = useSession();
      useEffect(() => {
        const s = demoSession("B3");
        s.patient_extracted = {
          ...s.patient_extracted,
          birth_date: { ...s.patient_extracted.birth_date, verified_by_pharmacist: true },
          allergies: {
            ...s.patient_extracted.allergies,
            value: "Penicillin",
            read_status: "verified",
            needs_review: false,
            verified_by_pharmacist: true,
          },
          remarks: { ...s.patient_extracted.remarks, verified_by_pharmacist: true },
        };
        s.vaccinations_extracted = s.vaccinations_extracted.map((v) =>
          v.id === "b3_vac_03"
            ? {
                ...v,
                vaccine_raw: "Boostrix® dTpa",
                mapped_antigens: ["d", "T", "pa", "IPV"],
                verified_by_pharmacist: false,
              }
            : { ...v, verified_by_pharmacist: true },
        );
        load(s);
      }, [load]);
      return <ExtractionTable />;
    };

    render(
      <QueryClientProvider client={qc}>
        <SessionProvider>
          <TooltipProvider>
            <Wrapper />
          </TooltipProvider>
        </SessionProvider>
      </QueryClientProvider>,
    );

    const row = (await screen.findByDisplayValue("Boostrix® dTpa")).closest("tr")!;
    expect(within(row).queryByRole("button", { name: copy.confirm })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: copy.confirmAll })).toBeDisabled();
    expect(screen.getByRole("button", { name: copy.next })).toBeDisabled();
    expect(within(row).getByText(/Antigene passen nicht/i)).toBeInTheDocument();

    // Remove the spurious IPV antigen via the vaccine's own input normalization or antigen popover
    fireEvent.click(within(row).getByRole("button", { name: copy.editAntigens }));
    // Possible antigens for "Boostrix® dTpa" are d, T, pa — switching vaccine to "Boostrix® dTpa" or re-typing resets antigens cleanly
    fireEvent.change(within(row).getByLabelText(copy.vaccine), { target: { value: "Boostrix" } });
    expect(within(row).queryByText(/Antigene passen nicht/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: copy.confirmAll })).toBeEnabled();
    const confirmBtn = within(row).getByRole("button", { name: copy.confirm });
    fireEvent.click(confirmBtn);
    expect(screen.getByRole("button", { name: copy.next })).toBeEnabled();
  });

  it("keeps triage defaults as Not asked and vaccines all selected, and switches triage with All No / All Not asked", async () => {
    const qc = new QueryClient();
    const copy = DICTS.de;
    render(
      <QueryClientProvider client={qc}>
        <SessionProvider>
          <TooltipProvider>
            <DemoHarness id="B2" />
          </TooltipProvider>
        </SessionProvider>
      </QueryClientProvider>,
    );

    await screen.findByDisplayValue("Td-pur");
    fireEvent.click(screen.getByRole("button", { name: copy.next }));

    // Default: B2 patient is 67 (> 55) so pregnancy is hidden; visible tri-state questions are "Not asked", prescription is "No"
    const allNotAskedBtn = await screen.findByRole("button", { name: copy.allNotAsked });
    const allNoBtn = screen.getByRole("button", { name: copy.allNo });
    expect(allNotAskedBtn).toBeDisabled();
    expect(allNoBtn).toBeEnabled();
    expect(screen.queryByRole("radiogroup", { name: copy.q_is_pregnant })).not.toBeInTheDocument();

    const immuneGroup = screen.getByRole("radiogroup", { name: copy.q_is_immunocompromised });
    const covidInfectionGroup = screen.getByRole("radiogroup", {
      name: copy.q_has_confirmed_covid19_infection_last_six_months,
    });
    const prescriptionGroup = screen.getByRole("radiogroup", { name: copy.q_has_medical_prescription });
    expect(within(immuneGroup).getByRole("radio", { name: copy.notAsked })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(covidInfectionGroup).getByRole("radio", { name: copy.notAsked })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(prescriptionGroup).getByRole("radio", { name: copy.no })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    // Default: all 8 core vaccines to check remain selected
    const requestedHeading = screen.getByText(copy.requested);
    const vaccineChips = requestedHeading.parentElement?.querySelectorAll("button") ?? [];
    expect(vaccineChips).toHaveLength(8);
    for (const chip of vaccineChips) {
      expect(chip.className).toContain("bg-ink");
    }

    // Select Yes on chronic condition + prescription, then click All No -> everything visible switches to No
    const chronicGroup = screen.getByRole("radiogroup", { name: copy.q_has_chronic_condition });
    fireEvent.click(within(chronicGroup).getByRole("radio", { name: copy.yes }));
    fireEvent.click(within(prescriptionGroup).getByRole("radio", { name: copy.yes }));
    expect(screen.getByText(`${copy.riskConditions}:`)).toBeInTheDocument();

    fireEvent.click(allNoBtn);
    expect(allNoBtn).toBeDisabled();
    expect(allNotAskedBtn).toBeEnabled();
    expect(screen.queryByText(`${copy.riskConditions}:`)).not.toBeInTheDocument();
    expect(within(immuneGroup).getByRole("radio", { name: copy.no })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(chronicGroup).getByRole("radio", { name: copy.no })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(prescriptionGroup).getByRole("radio", { name: copy.no })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(covidInfectionGroup).getByRole("radio", { name: copy.no })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    // Click All Not asked -> restores all visible tri-state clinical questions to Not asked
    fireEvent.click(allNotAskedBtn);
    expect(allNotAskedBtn).toBeDisabled();
    expect(allNoBtn).toBeEnabled();
    expect(within(immuneGroup).getByRole("radio", { name: copy.notAsked })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(chronicGroup).getByRole("radio", { name: copy.notAsked })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(covidInfectionGroup).getByRole("radio", { name: copy.notAsked })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("clears booklet highlights when no right-panel option is highlighted (Confirm all, click outside, Escape, ignore, or verdict toggle)", async () => {
    const qc = new QueryClient();
    const copy = DICTS.de;
    render(
      <QueryClientProvider client={qc}>
        <SessionProvider>
          <TooltipProvider>
            <DemoHarness id="B4" />
          </TooltipProvider>
        </SessionProvider>
      </QueryClientProvider>,
    );

    // Select Boostrix Polio (b4_vac_06) -> both row and booklet box highlight blue
    const boostrixInput = await screen.findByDisplayValue("Boostrix Polio");
    const boostrixRow = boostrixInput.closest("tr")!;
    const boostrixBox = document.getElementById("box-b4_vac_06")!;
    fireEvent.click(boostrixRow);
    expect(boostrixRow.className).toContain("bg-info-soft");
    expect(boostrixBox.className).toContain("border-info");

    // Clicking outside onto the table header clears highlight on BOTH right panel and booklet image
    const tableHeader = screen.getByRole("button", { name: copy.vaccine });
    fireEvent.mouseDown(tableHeader);
    expect(boostrixRow.className).not.toContain("bg-info-soft");
    expect(boostrixBox.className).not.toContain("border-info");

    // Select again, then press Escape -> clears highlight on both panels
    fireEvent.click(boostrixRow);
    expect(boostrixBox.className).toContain("border-info");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(boostrixRow.className).not.toContain("bg-info-soft");
    expect(boostrixBox.className).not.toContain("border-info");

    // Select again, then click Ignore -> removes booklet box and clears highlight
    fireEvent.click(boostrixRow);
    expect(boostrixBox.className).toContain("border-info");
    fireEvent.click(within(boostrixRow).getByRole("button", { name: copy.ignore }));
    expect(boostrixRow.className).not.toContain("bg-info-soft");
    expect(document.getElementById("box-b4_vac_06")).toBeNull();
  });

  it("removes Booklet status and Patient language selectors, displays inferred booklet status on verdict, and dynamically switches and prints the patient report via the header language toggle", async () => {
    const printSpy = vi.fn(() => {
      // During print(), document lang & localized PDF filename must match the active header language, canton, and date
      expect(document.documentElement.lang).toBe("it");
      expect(document.title).toBe("VaccTracker_Riepilogo_vaccinale_VD_2026-12-05");
    });
    vi.stubGlobal("print", printSpy);

    const copyDe = DICTS.de;
    const copyFr = DICTS.fr;
    const copyIt = DICTS.it;
    render(<VaccTrackerApp />);

    // Load B5 mock (complete full-date booklet)
    const sampleBtn = screen.getByRole("button", { name: copyDe.loadSample });
    fireEvent.keyDown(sampleBtn, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "B5 · VD" }));
    await screen.findByDisplayValue("Bexsero");

    // Confirm all, advance to triage (no manual Booklet status or secondary language toggle), and evaluate
    fireEvent.click(screen.getByRole("button", { name: copyDe.confirmAll }));
    fireEvent.click(screen.getByRole("button", { name: copyDe.next }));
    expect(await screen.findByRole("button", { name: copyDe.evaluate })).toBeInTheDocument();
    expect(screen.queryByText(copyDe.history)).not.toBeInTheDocument();
    expect(screen.getAllByRole("group")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: copyDe.evaluate }));
    expect(await screen.findByText(new RegExp(copyDe.hist_from_booklet))).toBeInTheDocument();
    expect(screen.getByText(copyDe.hist_desc_from_booklet)).toBeInTheDocument();

    // Open Patient Mode -> only the header language toggle exists, no Patient language toggle
    fireEvent.click(screen.getByRole("button", { name: copyDe.showPatient }));
    const heading = await screen.findByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent(copyDe.appName);
    expect(heading.closest("article")).toHaveAttribute("lang", "de");
    expect(screen.getAllByRole("group")).toHaveLength(1);

    // Switch general header language to French -> fixed UI AND patient report both switch to French
    const headerLangGroup = screen.getByRole("group", { name: copyDe.interface });
    fireEvent.click(within(headerLangGroup).getByRole("button", { name: "fr" }));
    expect(await screen.findByRole("button", { name: copyFr.print })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { level: 1, name: copyFr.appName })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 }).closest("article")).toHaveAttribute("lang", "fr");

    // Switch general header language to Italian -> fixed UI AND patient report both switch to Italian
    fireEvent.click(within(headerLangGroup).getByRole("button", { name: "it" }));
    expect(await screen.findByRole("button", { name: copyIt.print })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { level: 1, name: copyIt.appName })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 }).closest("article")).toHaveAttribute("lang", "it");

    // Print prints in the active header language (Italian) and keeps localized PDF title while open
    fireEvent.click(screen.getByRole("button", { name: copyIt.print }));
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(document.title).toBe("VaccTracker_Riepilogo_vaccinale_VD_2026-12-05");

    // Returning to pharmacist view restores the previous document title
    fireEvent.click(screen.getByRole("button", { name: copyIt.back }));
    expect(document.title).not.toBe("VaccTracker_Riepilogo_vaccinale_VD_2026-12-05");
  });

  it("normalizes inferred two-digit dates to dd.mm.yyyy in inputs, updates confidence when birth date changes, and flags out-of-range dates", async () => {
    const qc = new QueryClient();
    const copy = DICTS.de;
    const ManualHarness = () => {
      const { load } = useSession();
      useEffect(() => {
        const s = demoSession("B1");
        // Strip birth date and keep a single unconfirmed inferred OCR row with high raw confidence to test live re-inference
        s.patient_extracted.birth_date = {
          ...s.patient_extracted.birth_date,
          value: null,
          needs_review: true,
          read_status: "needs_review",
          verified_by_pharmacist: false,
        };
        s.vaccinations_extracted = [
          {
            ...s.vaccinations_extracted[0]!,
            id: "ocr_short",
            date_raw: "03.04.2015",
            date_inferred_from: "3.4.15",
            date_parsed: "2015-04-03",
            date_year: 2015,
            date_month: 4,
            date_precision: "full",
            confidence: 0.75,
            ocr_confidence: 0.96,
            read_status: "needs_review",
            needs_review: true,
            verified_by_pharmacist: false,
          },
        ];
        load(s);
      }, [load]);
      return (
        <>
          <PatientPanel />
          <ExtractionTable />
        </>
      );
    };

    render(
      <QueryClientProvider client={qc}>
        <SessionProvider>
          <TooltipProvider>
            <ManualHarness />
          </TooltipProvider>
        </SessionProvider>
      </QueryClientProvider>,
    );

    // 1. Existing inferred OCR row displays dd.mm.yyyy inside the input, original shorthand + inferred badge underneath, and 75%
    const ocrRow = (await screen.findByDisplayValue("03.04.2015")).closest("tr")!;
    expect(within(ocrRow).getByText("3.4.15")).toBeInTheDocument();
    expect(within(ocrRow).getByText(copy.inferredYear)).toBeInTheDocument();
    expect(within(ocrRow).getByText("75%")).toBeInTheDocument();

    // 2. Add a manual row and type 16.6.92 without birth date -> input normalizes to 16.06.1992 with 16.6.92 + inferred badge (85%)
    fireEvent.click(screen.getByRole("button", { name: copy.addRow }));
    const dateInputs = screen.getAllByLabelText(copy.date);
    const manualDateInput = dateInputs[1]!;
    const manualRow = manualDateInput.closest("tr")!;
    fireEvent.change(manualDateInput, { target: { value: "16.6.92" } });
    fireEvent.blur(manualDateInput);
    expect(manualDateInput).toHaveValue("16.06.1992");
    expect(within(manualRow).getByText("16.6.92")).toBeInTheDocument();
    expect(within(manualRow).getByText(copy.inferredYear)).toBeInTheDocument();
    expect(within(manualRow).getByText("85%")).toBeInTheDocument();

    // 3. Enter patient birth date 14.03.1992 -> BOTH unconfirmed two-digit rows upgrade to 92% (birth_date)
    const dobInput = within(document.getElementById("panel-patient_birth_date")!).getByPlaceholderText(
      copy.birthDateHint,
    );
    fireEvent.change(dobInput, { target: { value: "14031992" } });
    expect(within(ocrRow).getByText("92%")).toBeInTheDocument();
    expect(within(manualRow).getByText("92%")).toBeInTheDocument();

    // 4. Enter a 4-digit year with single-digit month (14.6.2004) -> normalizes to 14.06.2004 with NO inferred badge
    fireEvent.change(manualDateInput, { target: { value: "14.6.2004" } });
    fireEvent.blur(manualDateInput);
    expect(manualDateInput).toHaveValue("14.06.2004");
    expect(within(manualRow).queryByText(copy.inferredYear)).not.toBeInTheDocument();

    // 5. Enter a two-digit date before birth (14.5.84) -> fails closed as unverifiable (30%) keeping raw input and red warning
    fireEvent.change(manualDateInput, { target: { value: "14.5.84" } });
    fireEvent.blur(manualDateInput);
    expect(manualDateInput).toHaveValue("14.5.84");
    expect(within(manualRow).getByText("30%")).toBeInTheDocument();
    expect(within(manualRow).getByText(new RegExp(copy.inferredYear_out_of_range))).toBeInTheDocument();
  });

  it("allows toggling every vaccine to check freely, blocks when none selected, and evaluates only the chosen subset", async () => {
    const qc = new QueryClient();
    const copy = DICTS.de;
    render(
      <QueryClientProvider client={qc}>
        <SessionProvider>
          <TooltipProvider>
            <DemoHarness id="B5" />
          </TooltipProvider>
        </SessionProvider>
      </QueryClientProvider>,
    );

    await screen.findByDisplayValue("Bexsero");
    fireEvent.click(screen.getByRole("button", { name: copy.next }));

    // All 8 vaccine chips are enabled and pressed by default
    const chips = await Promise.all(
      CORE_VACCINES.map((key) => screen.findByRole("button", { name: VACCINE_NAMES[key].de })),
    );
    for (const chip of chips) {
      expect(chip).toBeEnabled();
      expect(chip).toHaveAttribute("aria-pressed", "true");
    }

    // Uncheck every vaccine -> Analyse disables and displays the vaccine blocker
    for (const chip of chips) fireEvent.click(chip);
    const analyseBtn = screen.getByRole("button", { name: copy.evaluate });
    expect(analyseBtn).toBeDisabled();
    expect(screen.getByText(new RegExp(copy.b_vaccines))).toBeInTheDocument();

    // Re-select only Herpes zoster and RSV -> Analyse re-enables and returns ONLY those 2 vaccine cards
    fireEvent.click(screen.getByRole("button", { name: VACCINE_NAMES.herpes_zoster.de }));
    fireEvent.click(screen.getByRole("button", { name: VACCINE_NAMES.rsv.de }));
    expect(analyseBtn).toBeEnabled();
    fireEvent.click(analyseBtn);

    expect(
      await screen.findByRole("article", { name: VACCINE_NAMES.herpes_zoster.de }),
    ).toBeInTheDocument();
    expect(screen.getByRole("article", { name: VACCINE_NAMES.rsv.de })).toBeInTheDocument();
    expect(screen.queryByRole("article", { name: VACCINE_NAMES.influenza.de })).not.toBeInTheDocument();
    expect(screen.queryByRole("article", { name: VACCINE_NAMES.fsme.de })).not.toBeInTheDocument();
  });

  it("highlights the booklet postcode region one-way from the canton dropdown only for the inferred option, never from clicking the image", async () => {
    const qc = new QueryClient();
    const copy = DICTS.de;
    render(
      <QueryClientProvider client={qc}>
        <SessionProvider>
          <TooltipProvider>
            <DemoHarness id="B1" />
          </TooltipProvider>
        </SessionProvider>
      </QueryClientProvider>,
    );

    await screen.findByDisplayValue("14.06.2004");
    // B1's illegible FSME row ("19/1.16") blocks Next and Confirm all until ignored or fixed
    const nextBtn = screen.getByRole("button", { name: copy.next });
    expect(nextBtn).toBeDisabled();
    expect(screen.getByRole("button", { name: copy.confirmAll })).toBeDisabled();
    const illegibleRow = screen.getByDisplayValue("19/1.16").closest("tr")!;
    expect(within(illegibleRow).queryByRole("button", { name: copy.confirm })).not.toBeInTheDocument();
    fireEvent.click(within(illegibleRow).getByRole("button", { name: copy.ignore }));
    expect(nextBtn).toBeEnabled();
    fireEvent.click(nextBtn);
    const cantonCombo = await screen.findByRole("combobox", { name: copy.canton });
    const cantonBox = document.getElementById("box-patient_canton")!;
    expect(cantonBox).not.toBeNull();

    // Postcode box on booklet is strictly non-interactive (cannot be clicked/hovered on the image)
    expect(cantonBox).not.toHaveAttribute("role", "button");
    expect(cantonBox.className).toContain("pointer-events-none");
    expect(cantonBox.className).not.toContain("border-info");
    fireEvent.mouseEnter(cantonBox);
    fireEvent.click(cantonBox);
    expect(cantonBox.className).not.toContain("border-info");

    // Hovering the dropdown when 📍 (ZH) is selected highlights the postcode region in blue, and mouseLeave clears it
    fireEvent.mouseEnter(cantonCombo);
    expect(cantonBox.className).toContain("border-info");
    expect(cantonCombo.className).toContain("border-info");
    fireEvent.mouseLeave(cantonCombo);
    expect(cantonBox.className).not.toContain("border-info");

    // Switch booklet thumbnail to Page 2, then hover the CLOSED canton dropdown (with 📍 ZH selected, without clicking) -> auto-switches back to Page 1 and highlights postcode
    fireEvent.click(screen.getByRole("button", { name: `${copy.page} 2` }));
    expect(screen.getByAltText(`${copy.page} 2`)).toBeInTheDocument();
    fireEvent.mouseEnter(cantonCombo);
    expect(screen.getByAltText(`${copy.page} 1`)).toBeInTheDocument();
    expect(document.getElementById("box-patient_canton")?.className).toContain("border-info");
    fireEvent.mouseLeave(cantonCombo);

    // Clicking the dropdown while 📍 (ZH) is selected highlights the postcode region; selecting a non-📍 canton (BE) clears it
    fireEvent.click(cantonCombo);
    expect(document.getElementById("box-patient_canton")?.className).toContain("border-info");
    const bernItem = await screen.findByText(/Bern/);
    fireEvent.click(bernItem);
    expect(document.getElementById("box-patient_canton")?.className).not.toContain("border-info");

    // When BE (non-📍) is selected, hovering or clicking the dropdown must NOT highlight the booklet postcode region
    fireEvent.mouseEnter(cantonCombo);
    expect(document.getElementById("box-patient_canton")?.className).not.toContain("border-info");
    // Switch booklet to Page 2, open dropdown, and hover the 📍 option (ZH) inside the open list -> auto-switches to Page 1 and highlights postcode
    fireEvent.click(screen.getByRole("button", { name: `${copy.page} 2` }));
    expect(screen.getByAltText(`${copy.page} 2`)).toBeInTheDocument();
    // Open canton dropdown and verify items expose pointer cursor rather than cursor-default
    fireEvent.click(cantonCombo);
    const zhItem = (await screen.findByText(/Zürich/)).closest("[cmdk-item]")!;
    expect(zhItem.className).toContain("cursor-pointer");
    expect(zhItem.className).not.toContain("cursor-default");
    fireEvent.mouseEnter(zhItem);
    expect(screen.getByAltText(`${copy.page} 1`)).toBeInTheDocument();
    expect(document.getElementById("box-patient_canton")?.className).toContain("border-info");
    fireEvent.mouseLeave(zhItem);
    expect(document.getElementById("box-patient_canton")?.className).not.toContain("border-info");
    fireEvent.click(zhItem);
    expect(document.getElementById("box-patient_canton")?.className).toContain("border-info");

    // Escape clears the selection highlight
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.getElementById("box-patient_canton")?.className).not.toContain("border-info");
  });

  it("automatically switches booklet pages when hovering vaccination rows or patient fields on another page", async () => {
    const qc = new QueryClient();
    const copy = DICTS.de;
    render(
      <QueryClientProvider client={qc}>
        <SessionProvider>
          <TooltipProvider>
            <DemoHarness id="B3" />
          </TooltipProvider>
        </SessionProvider>
      </QueryClientProvider>,
    );

    // Starts on Page 1 (DTP + patient cover fields)
    await screen.findByDisplayValue("Revaxis");
    expect(screen.getByAltText(`${copy.page} 1`)).toBeInTheDocument();

    // Hover a Page 2 vaccination row (Encepur N, b3_vac_04) -> auto-switches to Page 2 and highlights its box
    const fsmeRow = screen.getByDisplayValue("12.04.1999").closest("tr")!;
    fireEvent.mouseEnter(fsmeRow);
    expect(screen.getByAltText(`${copy.page} 2`)).toBeInTheDocument();
    expect(document.getElementById("box-b3_vac_04")?.className).toContain("border-info");

    // Hover a Page 3 vaccination row (Pneumovax 23, b3_vac_12) -> auto-switches to Page 3 and highlights its box
    const pneumoRow = screen.getByDisplayValue("Pneumovax 23").closest("tr")!;
    fireEvent.mouseEnter(pneumoRow);
    expect(screen.getByAltText(`${copy.page} 3`)).toBeInTheDocument();
    expect(document.getElementById("box-b3_vac_12")?.className).toContain("border-info");

    // Hover Allergies (on Page 1) -> auto-switches back to Page 1 and highlights Allergies box
    const allergiesPanel = document.getElementById("panel-patient_allergies")!;
    fireEvent.mouseEnter(allergiesPanel);
    expect(screen.getByAltText(`${copy.page} 1`)).toBeInTheDocument();
    expect(document.getElementById("box-patient_allergies")?.className).toContain("border-info");
    fireEvent.mouseLeave(allergiesPanel);
    expect(document.getElementById("box-patient_allergies")?.className).not.toContain("border-info");
  });

  it("renders localized, formatted official sources with expandable de-columnized original excerpts in French", async () => {
    const copyFr = DICTS.fr;
    render(<VaccTrackerApp />);

    // Switch interface to French before evaluating B2
    const headerLangGroup = screen.getByRole("group", { name: DICTS.de.interface });
    fireEvent.click(within(headerLangGroup).getByRole("button", { name: "fr" }));

    const sampleBtn = screen.getByRole("button", { name: copyFr.loadSample });
    fireEvent.keyDown(sampleBtn, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "B2 · NE" }));
    await screen.findByDisplayValue("Td-pur");

    fireEvent.click(screen.getByRole("button", { name: copyFr.confirmAll }));
    fireEvent.click(screen.getByRole("button", { name: copyFr.next }));
    fireEvent.click(await screen.findByRole("button", { name: copyFr.allNo }));
    fireEvent.click(screen.getByRole("button", { name: copyFr.evaluate }));

    const hzCard = await screen.findByRole("article", { name: VACCINE_NAMES.herpes_zoster.fr });

    // Verify B2 booklet status banner uses singular grammar, localized note/label, and zero double parentheses
    const statusBanner = screen.getByRole("status");
    expect(statusBanner.textContent).toContain("Date vaccinale incomplète (1)");
    expect(statusBanner.textContent).toContain("1977 · rappel Tétanos (recopié)");
    expect(statusBanner.textContent).not.toContain("((");
    fireEvent.click(within(hzCard).getByRole("button", { name: copyFr.sources }));

    expect(within(hzCard).getByText("Plan de vaccination suisse 2026 (OFSP / CFV)")).toBeInTheDocument();
    expect(within(hzCard).getByText("Règle cantonale (vaccin en pharmacie)")).toBeInTheDocument();
    expect(within(hzCard).getByText("Conditions générales cantonales (pharmacie)")).toBeInTheDocument();
    expect(within(hzCard).getByText(/Recommandé dès 65 ans/)).toBeInTheDocument();
    expect(within(hzCard).getAllByText("Extrait original (DE)").length).toBeGreaterThan(0);
    expect(hzCard.textContent).not.toMatch(/https?:\/\//);
  });

  it("allows editing antigens manually for an unrecognized vaccine row and evaluates B5 consistently via sample flow", async () => {
    const qc = new QueryClient();
    const copy = DICTS.de;
    render(
      <QueryClientProvider client={qc}>
        <SessionProvider>
          <TooltipProvider>
            <DemoHarness id="B5" />
          </TooltipProvider>
        </SessionProvider>
      </QueryClientProvider>,
    );

    await screen.findByDisplayValue("Bexsero");
    fireEvent.click(screen.getByRole("button", { name: copy.addRow }));
    const vaccineInputs = screen.getAllByLabelText(copy.vaccine);
    const customInput = vaccineInputs.at(-1)!;
    const customRow = customInput.closest("tr")!;
    // Empty manual draft must not display an antigen-mismatch warning before a vaccine is entered
    expect(within(customRow).queryByText(copy.antigenMismatch)).not.toBeInTheDocument();
    fireEvent.change(customInput, { target: { value: "Custom Tick Shot" } });
    expect(within(customRow).getByText(copy.antigenMismatch)).toBeInTheDocument();

    // Edit antigens manually via the antigen popover without ignoring the row
    fireEvent.click(within(customRow).getByRole("button", { name: copy.editAntigens }));
    const fsmeOption = await screen.findByRole("button", { name: "FSME" });
    fireEvent.click(fsmeOption);
    expect(within(customRow).getByText("FSME")).toBeInTheDocument();

    // Mark a readable non-evaluated travel vaccine (Stamaril) as Other vaccine, confirm, and keep it through Next
    fireEvent.change(customInput, { target: { value: "Stamaril" } });
    const customDate = within(customRow).getByLabelText(copy.date);
    fireEvent.change(customDate, { target: { value: "10.06.2024" } });
    fireEvent.click(within(customRow).getByRole("button", { name: copy.markOtherVaccine }));
    expect(within(customRow).getByText(copy.otherVaccineShort)).toBeInTheDocument();
    expect(within(customRow).queryByText(copy.antigenMismatch)).not.toBeInTheDocument();
    fireEvent.click(within(customRow).getByRole("button", { name: copy.confirm }));

    fireEvent.click(screen.getByRole("button", { name: copy.next }));
    fireEvent.click(await screen.findByRole("button", { name: copy.allNo }));
    fireEvent.click(screen.getByRole("button", { name: copy.evaluate }));

    const dtpCard = (await screen.findByRole("article", { name: VACCINE_NAMES.dt_dtpa.de })) as HTMLElement;
    expect(within(dtpCard).getByText("04.06.2029")).toBeInTheDocument();
    expect(within(dtpCard).getByText(/Nur Folgeimpfungen in der Apotheke/)).toBeInTheDocument();

    const meningoCard = screen.getByRole("article", { name: VACCINE_NAMES.meningococcal.de }) as HTMLElement;
    expect(within(meningoCard).getByText(/Nachholen nötig/)).toBeInTheDocument();
    expect(within(meningoCard).getByText("Sofort")).toBeInTheDocument();
  });

  it("displays an explicit localized Cancel button on the New session confirmation modal", async () => {
    const copy = DICTS.de;
    render(<VaccTrackerApp />);
    fireEvent.click(screen.getByRole("button", { name: copy.manual }));
    expect(await screen.findByText(copy.emptyRows)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: copy.newSession }));
    const cancelBtn = await screen.findByRole("button", { name: copy.cancel });
    expect(cancelBtn).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "✕" })).not.toBeInTheDocument();

    // Clicking Cancel keeps the current session open
    fireEvent.click(cancelBtn);
    expect(screen.getByText(copy.emptyRows)).toBeInTheDocument();
  });

  it("shows calculation drawers on verdict cards and renders compact reference links without raw URLs in both pharmacist and patient views", async () => {
    const copy = DICTS.de;
    render(<VaccTrackerApp />);

    // Load B5 sample, confirm all, mark All No in triage, and evaluate
    const sampleBtn = screen.getByRole("button", { name: copy.loadSample });
    fireEvent.keyDown(sampleBtn, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "B5 · VD" }));
    await screen.findByDisplayValue("Bexsero");

    fireEvent.click(screen.getByRole("button", { name: copy.confirmAll }));
    fireEvent.click(screen.getByRole("button", { name: copy.next }));
    fireEvent.click(await screen.findByRole("button", { name: copy.allNo }));
    fireEvent.click(screen.getByRole("button", { name: copy.evaluate }));

    // Every card displays a Show calculation accordion trigger and zero raw URLs leak into visible text
    const cards = await screen.findAllByRole("article");
    expect(cards).toHaveLength(8);
    for (const card of cards) {
      expect(within(card).getByRole("button", { name: copy.showCalc })).toBeInTheDocument();
      expect(card.textContent).not.toMatch(/https?:\/\//);
    }

    // Opening Show calculation on DTP displays the computed steps (04.06.2029 appears in both the Next due chip and calculation trace)
    const dtpCard = screen.getByRole("article", { name: VACCINE_NAMES.dt_dtpa.de });
    fireEvent.click(within(dtpCard).getByRole("button", { name: copy.showCalc }));
    expect(within(dtpCard).getAllByText("04.06.2029").length).toBeGreaterThanOrEqual(2);

    // Switch to Patient view: displays summary badges, Next due pills, co-administration table, patient footer, .ics reminder button, and zero raw URLs
    const createdBlobs: Blob[] = [];
    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    const origAnchorClick = HTMLAnchorElement.prototype.click;
    const downloadClicks: { download: string; href: string }[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => {
      createdBlobs.push(blob);
      return "blob:vacctracker-ics";
    });
    URL.revokeObjectURL = vi.fn();
    HTMLAnchorElement.prototype.click = function clickSpy(this: HTMLAnchorElement) {
      downloadClicks.push({ download: this.download, href: this.href });
    };
    try {
      fireEvent.click(screen.getByRole("button", { name: copy.showPatient }));
      const patientHeading = await screen.findByRole("heading", { level: 1, name: copy.appName });
      const reportArticle = patientHeading.closest("article")!;
      const planning = within(reportArticle).getByRole("region", { name: "Impfungen gemeinsam planen" });
      expect(planning.closest(".no-print")).toBeNull();
      expect(reportArticle.textContent).toContain(copy.patientReportTitle);
      expect(reportArticle.textContent).toContain(copy.patientReportFooter);
      expect(reportArticle.textContent).not.toContain("Sprachhilfe");
      expect(reportArticle.textContent).not.toMatch(/https?:\/\//);
      expect(document.title).toBe("VaccTracker_Impfuebersicht_VD_2026-12-05");

      // B5 has a scheduled_future DTP dose on 04.06.2029 -> clicking Add reminder (.ics) exports a valid .ics file
      const icsBtn = within(reportArticle).getByRole("button", { name: copy.addToCalendar });
      fireEvent.click(icsBtn);
      expect(downloadClicks).toEqual([
        { download: "VaccTracker_Erinnerung_dtp_2029-06-04.ics", href: "blob:vacctracker-ics" },
      ]);
      expect(createdBlobs).toHaveLength(1);
      expect(createdBlobs[0]!.type).toBe("text/calendar;charset=utf-8");
    } finally {
      URL.createObjectURL = origCreateObjectUrl;
      URL.revokeObjectURL = origRevokeObjectUrl;
      HTMLAnchorElement.prototype.click = origAnchorClick;
    }

    // Check B3 patient report specifics: granular badges (Booster due / Catch-up needed / Information missing / Up to date / Not needed now), RSV self-pay, no duplicate source, print-safe icon
    fireEvent.click(screen.getByRole("button", { name: copy.newSession }));
    fireEvent.click(await screen.findByRole("button", { name: copy.newSession }));
    const headerLang = screen.getByRole("group", { name: copy.interface });
    fireEvent.click(within(headerLang).getByRole("button", { name: "en" }));
    const enCopy = DICTS.en;
    const sampleBtnEn = screen.getByRole("button", { name: enCopy.loadSample });
    fireEvent.keyDown(sampleBtnEn, { key: "ArrowDown" });
    const b3MenuItem = await screen.findByRole("menuitem", { name: "B3 · BE" });
    expect(b3MenuItem.className).toContain("cursor-pointer");
    fireEvent.click(b3MenuItem);
    await screen.findByDisplayValue("Revaxis");

    // Fix malformed "Penicillin?" -> Confirm all sits beside Next in the bottom bar and confirms both patient + vaccinations
    const confirmAllBtn = screen.getByRole("button", { name: enCopy.confirmAll });
    const nextBtnEn = screen.getByRole("button", { name: enCopy.next });
    expect(confirmAllBtn).toBeDisabled();
    expect(confirmAllBtn.parentElement).toBe(nextBtnEn.parentElement);
    const allergiesInput = within(document.getElementById("panel-patient_allergies")!).getByRole("textbox");
    fireEvent.change(allergiesInput, { target: { value: "Penicillin" } });
    expect(confirmAllBtn).toBeEnabled();
    fireEvent.click(confirmAllBtn);
    expect(nextBtnEn).toBeEnabled();
    fireEvent.click(nextBtnEn);
    fireEvent.click(await screen.findByRole("button", { name: enCopy.allNo }));
    fireEvent.click(screen.getByRole("button", { name: enCopy.evaluate }));

    // Pharmacist verdict view displays granular badges: Booster due (Influenza), Catch-up needed (RSV), Not indicated (TBE), Information missing (DTP)
    const fluVerdict = await screen.findByRole("article", { name: VACCINE_NAMES.influenza.en });
    expect(within(fluVerdict).getByText("Booster due")).toBeInTheDocument();
    const rsvVerdict = screen.getByRole("article", { name: VACCINE_NAMES.rsv.en });
    expect(within(rsvVerdict).getByText("Catch-up needed")).toBeInTheDocument();
    const tbeVerdict = screen.getByRole("article", { name: VACCINE_NAMES.fsme.en });
    expect(within(tbeVerdict).getByText("Not indicated")).toBeInTheDocument();
    const dtpVerdict = screen.getByRole("article", { name: VACCINE_NAMES.dt_dtpa.en });
    expect(within(dtpVerdict).getByText("Information missing")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: enCopy.showPatient }));

    const enArticle = (await screen.findByRole("heading", { level: 1, name: enCopy.appName })).closest("article")!;
    expect(document.title).toBe("VaccTracker_Summary_BE_2026-12-05");
    const fluPatientCard = within(enArticle).getByRole("heading", { level: 2, name: "Influenza" }).parentElement!;
    expect(fluPatientCard.textContent).toContain("Booster due");
    const rsvHeading = within(enArticle).getByRole("heading", { level: 2, name: "RSV" });
    const rsvCard = rsvHeading.parentElement!;
    expect(rsvCard.textContent).toContain("Catch-up needed");
    expect(rsvCard.textContent).toContain(enCopy.selfPay);
    expect(rsvCard.textContent).toMatch(/does not currently cover/i);
    expect(rsvCard.textContent).not.toContain(enCopy.okpNotConfirmedShort);
    // Print-safe Action icon keeps dark-on-tint print styling so it never vanishes on print
    expect(rsvCard.querySelector(".print\\:text-primary")).not.toBeNull();

    // Unknown DTP card displays "Information missing" and the Reference link once in the footer without repeating "(source: ...)" in the body
    const dtpHeading = within(enArticle).getByRole("heading", {
      level: 2,
      name: VACCINE_NAMES.dt_dtpa.en,
    });
    const dtpPatientCard = dtpHeading.parentElement!;
    expect(dtpPatientCard.textContent).toContain("Information missing");
    expect(dtpPatientCard.textContent).toContain(`${enCopy.openSource}:`);
    expect(dtpPatientCard.textContent).not.toMatch(/\(source:/i);

    // Not-indicated TBE card shows "Not needed now" and omits noisy "OKP 2027 to confirm" pill
    const tbeHeading = within(enArticle).getByRole("heading", {
      level: 2,
      name: VACCINE_NAMES.fsme.en,
    });
    const tbeCard = tbeHeading.parentElement!;
    expect(tbeCard.textContent).toContain(enCopy.notNeeded);
    expect(tbeCard.textContent).not.toContain(enCopy.okpNotConfirmedShort);
  });

  it("renders a new manual row neutrally, disables adding a second empty row until filled, drops empty manual rows on photo upload, and clears patient hover when leaving", async () => {
    const copy = DICTS.de;
    const ocrSession = demoSession("B2");
    ocrSession.booklet_pages = ocrSession.booklet_pages.slice(0, 1);
    const ocrRow = ocrSession.vaccinations_extracted.find((entry) => entry.source_region?.page_index === 0)!;
    ocrSession.patient_extracted.birth_date = {
      ...ocrSession.patient_extracted.birth_date,
      needs_review: true,
      read_status: "needs_review",
      verified_by_pharmacist: false,
    };
    ocrSession.vaccinations_extracted = [{ ...ocrRow, verified_by_pharmacist: false }];

    vi.stubGlobal(
      "fetch",
      vi.fn((input: string) => {
        if (input === "/api/v1/extract") return Promise.resolve(Response.json(ocrSession));
        throw new Error(`Unexpected request to ${input}`);
      }),
    );
    vi.stubGlobal(
      "URL",
      class extends URL {
        static override createObjectURL() {
          return "blob:uploaded-cover";
        }
      },
    );

    const { container } = render(<VaccTrackerApp />);
    fireEvent.click(screen.getByRole("button", { name: copy.manual }));
    expect(await screen.findByText(copy.emptyRows)).toBeInTheDocument();

    // 1. Adding a manual dose starts neutrally (no red background / no "illegible" / no antigen mismatch) and disables "+ Add dose"
    const addBtn = screen.getByRole("button", { name: copy.addRow });
    expect(addBtn).toBeEnabled();
    fireEvent.click(addBtn);

    expect(addBtn).toBeDisabled();
    const dateInput = screen.getByLabelText(copy.date);
    const vaccineInput = screen.getByLabelText(copy.vaccine);
    const manualRow = dateInput.closest("tr")!;
    expect(manualRow.className).not.toContain("bg-danger-soft");
    expect(within(manualRow).queryByText(new RegExp(copy.illegible, "i"))).not.toBeInTheDocument();
    expect(within(manualRow).queryByText(copy.antigenMismatch)).not.toBeInTheDocument();
    expect(within(manualRow).getByText(copy.newEntry)).toBeInTheDocument();
    expect(dateInput).toHaveAttribute("aria-invalid", "false");
    expect(vaccineInput).toHaveAttribute("aria-invalid", "false");

    // 2. Filling both a valid date and a vaccine immediately re-enables "+ Add dose"
    fireEvent.change(vaccineInput, { target: { value: "Boostrix" } });
    expect(addBtn).toBeDisabled();
    fireEvent.change(dateInput, { target: { value: "12.03.2022" } });
    expect(addBtn).toBeEnabled();

    // Add a second empty manual row (now 1 filled manual row + 1 empty manual row)
    fireEvent.click(addBtn);
    expect(addBtn).toBeDisabled();
    expect(screen.getAllByLabelText(copy.date)).toHaveLength(2);

    // 3. Upload a booklet photo via "+ Add page" -> empty manual row is dropped, filled manual row + OCR row remain
    fireEvent.click(screen.getByRole("checkbox", { name: copy.fictionalConfirmed }));
    fireEvent.change(container.querySelector("input[type=file]")!, {
      target: { files: [new File(["cover"], "B2_Rochat_p1-2.jpg", { type: "image/jpeg" })] },
    });

    expect(await screen.findByDisplayValue(ocrRow.vaccine_raw)).toBeInTheDocument();
    expect(screen.getByDisplayValue("Boostrix")).toBeInTheDocument();
    expect(screen.getAllByLabelText(copy.date)).toHaveLength(2);
    expect(screen.getByRole("button", { name: copy.addRow })).toBeEnabled();

    // 4. Rapid hover enter + leave on Remarks (same frame / pointer moving outside) must not leave Remarks highlighted
    const remarksPanel = document.getElementById("panel-patient_remarks")!;
    const remarksBox = document.getElementById("box-patient_remarks")!;
    fireEvent.mouseEnter(remarksPanel);
    expect(remarksPanel.className).toContain("bg-info-soft");
    expect(remarksBox.className).toContain("border-info");

    fireEvent.mouseLeave(remarksPanel);
    expect(remarksPanel.className).not.toContain("bg-info-soft");
    expect(remarksBox.className).not.toContain("border-info");

    // Also verify pointer moving onto non-selectable whitespace clears hover even if mouseLeave was skipped
    fireEvent.mouseEnter(remarksPanel);
    expect(remarksBox.className).toContain("border-info");
    fireEvent(document.body, new Event("pointermove", { bubbles: true }));
    expect(remarksPanel.className).not.toContain("bg-info-soft");
    expect(remarksBox.className).not.toContain("border-info");

    // 5. Clicking "Confirm reading" on a patient field or vaccination row (which focuses the button) must NOT stick a blue highlight
    const birthPanel = document.getElementById("panel-patient_birth_date")!;
    const birthBox = document.getElementById("box-patient_birth_date")!;
    const confirmBirthBtn = within(birthPanel).getByRole("button", { name: copy.confirm });
    fireEvent.mouseEnter(birthPanel);
    fireEvent.focus(confirmBirthBtn);
    fireEvent.click(confirmBirthBtn);
    fireEvent.mouseLeave(birthPanel);
    expect(birthPanel.className).not.toContain("bg-info-soft");
    expect(birthBox.className).not.toContain("border-info");

    const ocrTr = screen.getByDisplayValue(ocrRow.vaccine_raw).closest("tr")!;
    const ocrBox = document.getElementById(`box-${ocrTr.dataset.selectableId}`)!;
    const confirmRowBtn = within(ocrTr).getByRole("button", { name: copy.confirm });
    fireEvent.mouseEnter(ocrTr);
    fireEvent.focus(confirmRowBtn);
    fireEvent.click(confirmRowBtn);
    fireEvent.mouseLeave(ocrTr);
    expect(ocrTr.className).not.toContain("bg-info-soft");
    expect(ocrBox.className).not.toContain("border-info");
  });

  it("filters and orders triage questions contextually by age, canton, and selected vaccines without mutating hidden answers", async () => {
    const copy = DICTS.en;
    const { container } = render(<VaccTrackerApp />);
    const headerLang = screen.getByRole("group", { name: DICTS.de.interface });
    fireEvent.click(within(headerLang).getByRole("button", { name: "en" }));

    // Load B5 (age 18 <= 55, canton VD -> checks autoimmune)
    const sampleBtn = screen.getByRole("button", { name: copy.loadSample });
    fireEvent.keyDown(sampleBtn, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "B5 · VD" }));
    await screen.findByDisplayValue("Bexsero");
    fireEvent.click(screen.getByRole("button", { name: copy.confirmAll }));
    fireEvent.click(screen.getByRole("button", { name: copy.next }));

    // All 11 questions visible in logical order: safety -> vaccine -> prescription
    expect(await screen.findByRole("radiogroup", { name: copy.q_is_pregnant })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: copy.q_has_autoimmune_disease })).toBeInTheDocument();
    const groups = [...container.querySelectorAll("[data-triage-group]")].map((el) =>
      el.getAttribute("data-triage-group"),
    );
    expect(groups).toEqual(["safety", "vaccine", "prescription"]);

    // Switch canton to BS (verified canton that does not exclude autoimmune disease) -> Autoimmune disease hides
    fireEvent.click(screen.getByRole("combobox", { name: copy.canton }));
    fireEvent.click(await screen.findByText(/Basel-Stadt/));
    expect(screen.queryByRole("radiogroup", { name: copy.q_has_autoimmune_disease })).not.toBeInTheDocument();

    // Deselect TBE, COVID-19, and DTP -> their 3 vaccine-specific questions hide
    const requestedBox = screen.getByText(copy.requested).parentElement!;
    fireEvent.click(within(requestedBox).getByRole("button", { name: VACCINE_NAMES.fsme.en }));
    fireEvent.click(within(requestedBox).getByRole("button", { name: VACCINE_NAMES.covid19.en }));
    fireEvent.click(within(requestedBox).getByRole("button", { name: VACCINE_NAMES.dt_dtpa.en }));
    expect(
      screen.queryByRole("radiogroup", { name: copy.q_lives_or_visits_fsme_risk_area }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("radiogroup", { name: copy.q_has_confirmed_covid19_infection_last_six_months }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("radiogroup", { name: copy.q_close_contact_infant_under_6m }),
    ).not.toBeInTheDocument();

    // Clicking All No must NOT silently answer hidden questions: re-enabling TBE keeps it as Not asked
    fireEvent.click(screen.getByRole("button", { name: copy.allNo }));
    fireEvent.click(within(requestedBox).getByRole("button", { name: VACCINE_NAMES.fsme.en }));
    const tbeGroup = screen.getByRole("radiogroup", { name: copy.q_lives_or_visits_fsme_risk_area });
    expect(within(tbeGroup).getByRole("radio", { name: copy.notAsked })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("shows inline blocking follow-up questions on VerdictDashboard and resolves affected vaccines immediately without returning to triage", async () => {
    const copy = DICTS.en;
    const fetcher = vi.fn((_input: string, init?: RequestInit) => evaluateRequest(init));
    vi.stubGlobal("fetch", fetcher);

    render(<VaccTrackerApp />);
    const headerLang = screen.getByRole("group", { name: DICTS.de.interface });
    fireEvent.click(within(headerLang).getByRole("button", { name: "en" }));

    // Load B5 (age 18, VD), confirm all, answer All No then leave Pregnant? & TBE area as Not asked
    const sampleBtn = screen.getByRole("button", { name: copy.loadSample });
    fireEvent.keyDown(sampleBtn, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "B5 · VD" }));
    await screen.findByDisplayValue("Bexsero");
    fireEvent.click(screen.getByRole("button", { name: copy.confirmAll }));
    fireEvent.click(screen.getByRole("button", { name: copy.next }));

    fireEvent.click(await screen.findByRole("button", { name: copy.allNo }));
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: copy.q_is_pregnant })).getByRole("radio", {
        name: copy.notAsked,
      }),
    );
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: copy.q_lives_or_visits_fsme_risk_area })).getByRole(
        "radio",
        { name: copy.notAsked },
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: copy.evaluate }));

    // VerdictDashboard displays the inline "Questions that change the result" card with only the 2 blocking questions and their vaccine tags
    const followUpRegion = await screen.findByRole("region", { name: copy.followUpTitle });
    const pregnantRow = within(followUpRegion).getByRole("group", { name: copy.q_is_pregnant });
    const tbeRow = within(followUpRegion).getByRole("group", {
      name: copy.q_lives_or_visits_fsme_risk_area,
    });
    const pregnantItem = pregnantRow.closest("li")!;
    const tbeItem = tbeRow.closest("li")!;
    expect(within(pregnantItem).getByText(VACCINE_NAMES.influenza.en)).toBeInTheDocument();
    expect(within(tbeItem).getByText(VACCINE_NAMES.fsme.en)).toBeInTheDocument();
    expect(within(followUpRegion).queryByText(VACCINE_NAMES.dt_dtpa.en)).not.toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Answer TBE risk area = No inline -> re-evaluates in place and resolves FSME without leaving VerdictDashboard
    const fsmeCard = screen.getByRole("article", { name: VACCINE_NAMES.fsme.en });
    expect(within(fsmeCard).getByText("Information missing")).toBeInTheDocument();
    fireEvent.click(within(tbeRow).getByRole("button", { name: copy.no }));
    expect(await within(fsmeCard).findByText("Not indicated")).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(
      within(screen.getByRole("region", { name: copy.followUpTitle })).queryByRole("group", {
        name: copy.q_lives_or_visits_fsme_risk_area,
      }),
    ).not.toBeInTheDocument();

    // Answer Pregnant? = No inline -> resolves Influenza/COVID-19/RSV and hides the follow-up card completely
    const fluCard = screen.getByRole("article", { name: VACCINE_NAMES.influenza.en });
    expect(within(fluCard).getByText("Information missing")).toBeInTheDocument();
    fireEvent.click(within(pregnantRow).getByRole("button", { name: copy.no }));
    expect(await within(fluCard).findByText("Not indicated")).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole("region", { name: copy.followUpTitle })).not.toBeInTheDocument();
  });

  it("supports clicking patient cards, balances Patient Mode cards in two masonry columns, and styles the co-administration table consistently", async () => {
    const copy = DICTS.en;
    const origMatchMedia = window.matchMedia;
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query.includes("768px") || query.includes("1280px"),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    try {
      render(<VaccTrackerApp />);
      const headerLang = screen.getByRole("group", { name: DICTS.de.interface });
      fireEvent.click(within(headerLang).getByRole("button", { name: "en" }));

      // Load B5 and click the Allergies card header (outside textarea) -> selects & highlights the booklet region
      const sampleBtn = screen.getByRole("button", { name: copy.loadSample });
      fireEvent.keyDown(sampleBtn, { key: "ArrowDown" });
      fireEvent.click(await screen.findByRole("menuitem", { name: "B5 · VD" }));
      await screen.findByDisplayValue("Bexsero");

      const allergiesCard = document.getElementById("panel-patient_allergies")!;
      const allergiesBox = document.getElementById("box-patient_allergies")!;
      expect(allergiesCard.className).toContain("cursor-pointer");
      fireEvent.click(within(allergiesCard).getByText(copy.allergies));
      expect(allergiesCard.className).toContain("bg-info-soft");
      expect(allergiesBox.className).toContain("border-info");

      // Proceed to Patient Mode on a 2-column viewport -> cards render in balanced two-column masonry with Up to date ahead of Not needed now
      fireEvent.click(screen.getByRole("button", { name: copy.confirmAll }));
      fireEvent.click(screen.getByRole("button", { name: copy.next }));
      fireEvent.click(await screen.findByRole("button", { name: copy.allNo }));
      fireEvent.click(screen.getByRole("button", { name: copy.evaluate }));
      fireEvent.click(await screen.findByRole("button", { name: copy.showPatient }));

      const patientHeading = await screen.findByRole("heading", { level: 1, name: copy.appName });
      const reportArticle = patientHeading.closest("article")!;
      // Two independent flex columns eliminate locked-row gaps between short and tall cards
      const masonryWrapper = reportArticle.querySelector(".grid.grid-cols-2.items-start")!;
      expect(masonryWrapper).not.toBeNull();
      const columns = masonryWrapper.querySelectorAll(":scope > .flex.flex-col");
      expect(columns).toHaveLength(2);
      expect(columns[0]!.children.length).toBeGreaterThan(0);
      expect(columns[1]!.children.length).toBeGreaterThan(0);

      // Co-administration section renders inside the printable report with rounded card styling
      const planning = within(reportArticle).getByRole("region", { name: "Planning vaccines together" });
      expect(planning.closest(".no-print")).toBeNull();
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });
});
