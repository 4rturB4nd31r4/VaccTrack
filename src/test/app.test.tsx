import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VaccineNavigatorApp } from "@/components/VaccineNavigatorApp";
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

describe("VaccineNavigatorApp UI flow", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn((input: string, init?: RequestInit) => {
      if (input === "/api/v1/evaluate") return evaluateRequest(init);
      throw new Error(`Unexpected request to ${input}`);
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("renders the start screen with reference date 05.12.2026, single manual-entry button, Team Amazon.ia footer, and no OpenAI mention", () => {
    render(<VaccineNavigatorApp />);
    expect(screen.getByText("Impf-Navigator")).toBeInTheDocument();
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
    render(<VaccineNavigatorApp />);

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

    // Allergies field should display Penicillin?
    expect(await screen.findByDisplayValue("Penicillin?")).toBeInTheDocument();

    // Move to Triage and run evaluation
    fireEvent.click(screen.getByRole("button", { name: DICTS.de.next }));
    fireEvent.click(await screen.findByRole("button", { name: /Analys/i }));

    // The dashboard renders the result returned by the API.
    expect(await screen.findByText("78")).toBeInTheDocument();
    expect(screen.getByText("BE")).toBeInTheDocument();

    // Return to triage, update triage, and analyse the updated snapshot.
    fireEvent.click(screen.getByRole("button", { name: DICTS.de.backToTriage }));
    const group = await screen.findByRole("radiogroup", { name: DICTS.de.q_is_pregnant });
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

  it("blocks individual and bulk confirmation when B3 has an IPV mismatch", async () => {
    const qc = new QueryClient();
    const copy = DICTS.de;
    const Wrapper = () => {
      const { load } = useSession();
      useEffect(() => {
        const s = demoSession("B3");
        s.patient_extracted = {
          ...s.patient_extracted,
          birth_date: { ...s.patient_extracted.birth_date, verified_by_pharmacist: true },
          allergies: { ...s.patient_extracted.allergies, verified_by_pharmacist: true },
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
    expect(within(row).getByText(/Antigene passen nicht/i)).toBeInTheDocument();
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

    // Default: all 9 tri-state questions are "Not asked", prescription is "No"
    const allNotAskedBtn = await screen.findByRole("button", { name: copy.allNotAsked });
    const allNoBtn = screen.getByRole("button", { name: copy.allNo });
    expect(allNotAskedBtn).toBeDisabled();
    expect(allNoBtn).toBeEnabled();

    const pregnantGroup = screen.getByRole("radiogroup", { name: copy.q_is_pregnant });
    const covidGroup = screen.getByRole("radiogroup", {
      name: copy.q_has_confirmed_covid19_infection_last_six_months,
    });
    const prescriptionGroup = screen.getByRole("radiogroup", { name: copy.q_has_medical_prescription });
    expect(within(pregnantGroup).getByRole("radio", { name: copy.notAsked })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(covidGroup).getByRole("radio", { name: copy.notAsked })).toHaveAttribute(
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

    // Select Yes on chronic condition + prescription, then click All No -> everything switches to No
    const chronicGroup = screen.getByRole("radiogroup", { name: copy.q_has_chronic_condition });
    fireEvent.click(within(chronicGroup).getByRole("radio", { name: copy.yes }));
    fireEvent.click(within(prescriptionGroup).getByRole("radio", { name: copy.yes }));
    expect(screen.getByText(`${copy.riskConditions}:`)).toBeInTheDocument();

    fireEvent.click(allNoBtn);
    expect(allNoBtn).toBeDisabled();
    expect(allNotAskedBtn).toBeEnabled();
    expect(screen.queryByText(`${copy.riskConditions}:`)).not.toBeInTheDocument();
    expect(within(pregnantGroup).getByRole("radio", { name: copy.no })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(chronicGroup).getByRole("radio", { name: copy.no })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(covidGroup).getByRole("radio", { name: copy.no })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(prescriptionGroup).getByRole("radio", { name: copy.no })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    // Click All Not asked -> restores all tri-state clinical questions to Not asked
    fireEvent.click(allNotAskedBtn);
    expect(allNotAskedBtn).toBeDisabled();
    expect(allNoBtn).toBeEnabled();
    expect(within(pregnantGroup).getByRole("radio", { name: copy.notAsked })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(chronicGroup).getByRole("radio", { name: copy.notAsked })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(covidGroup).getByRole("radio", { name: copy.notAsked })).toHaveAttribute(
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
      // During print(), document lang & title must match the active header language
      expect(document.documentElement.lang).toBe("it");
      expect(document.title).toBe(DICTS.it.appName);
    });
    vi.stubGlobal("print", printSpy);

    const copyDe = DICTS.de;
    const copyFr = DICTS.fr;
    const copyIt = DICTS.it;
    render(<VaccineNavigatorApp />);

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

    // Print prints in the active header language (Italian)
    fireEvent.click(screen.getByRole("button", { name: copyIt.print }));
    expect(printSpy).toHaveBeenCalledTimes(1);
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
    const dobInput = screen.getByPlaceholderText(copy.birthDateHint);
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
    fireEvent.click(screen.getByRole("button", { name: copy.next }));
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

    // Clicking the dropdown while 📍 (ZH) is selected highlights the postcode region; selecting a non-📍 canton (BE) clears it
    fireEvent.click(cantonCombo);
    expect(cantonBox.className).toContain("border-info");
    const bernItem = await screen.findByText(/Bern/);
    fireEvent.click(bernItem);
    expect(cantonBox.className).not.toContain("border-info");

    // When BE (non-📍) is selected, hovering or clicking the dropdown must NOT highlight the booklet postcode region
    fireEvent.mouseEnter(cantonCombo);
    expect(cantonBox.className).not.toContain("border-info");
    fireEvent.click(cantonCombo);
    expect(cantonBox.className).not.toContain("border-info");

    // Hovering the 📍 option (ZH) inside the open list previews the region, and selecting it highlights it again
    const zhItem = (await screen.findByText(/Zürich/)).closest("[cmdk-item]")!;
    fireEvent.mouseEnter(zhItem);
    expect(cantonBox.className).toContain("border-info");
    fireEvent.mouseLeave(zhItem);
    expect(cantonBox.className).not.toContain("border-info");
    fireEvent.click(zhItem);
    expect(cantonBox.className).toContain("border-info");

    // Escape clears the selection highlight
    fireEvent.keyDown(document, { key: "Escape" });
    expect(cantonBox.className).not.toContain("border-info");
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
    fireEvent.change(customInput, { target: { value: "Custom Tick Shot" } });

    // Edit antigens manually via the antigen popover without ignoring the row
    fireEvent.click(within(customRow).getByRole("button", { name: copy.editAntigens }));
    const fsmeOption = await screen.findByRole("button", { name: "FSME" });
    fireEvent.click(fsmeOption);
    expect(within(customRow).getByText("FSME")).toBeInTheDocument();

    // Remove the manual row so B5 evaluates its original entries cleanly
    fireEvent.click(within(customRow).getByRole("button", { name: copy.delete }));

    fireEvent.click(screen.getByRole("button", { name: copy.next }));
    fireEvent.click(await screen.findByRole("button", { name: copy.allNo }));
    fireEvent.click(screen.getByRole("button", { name: copy.evaluate }));

    const dtpCard = (await screen.findByRole("article", { name: VACCINE_NAMES.dt_dtpa.de })) as HTMLElement;
    expect(within(dtpCard).getByText("2029-06-04")).toBeInTheDocument();
    expect(within(dtpCard).getByText(/Nur Folgeimpfungen in der Apotheke/)).toBeInTheDocument();

    const meningoCard = screen.getByRole("article", { name: VACCINE_NAMES.meningococcal.de }) as HTMLElement;
    expect(within(meningoCard).getByText(/Aktion erforderlich/)).toBeInTheDocument();
  });
});
