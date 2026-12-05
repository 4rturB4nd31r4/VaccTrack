import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { VaccineNavigatorApp } from "@/components/VaccineNavigatorApp";
import { demoSession } from "@/mocks/sampleResponses";
import { SessionProvider, useSession } from "@/state/useSessionStore";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { ExtractionTable, PatientPanel } from "@/components/ExtractionTable";
import { TriagePanel } from "@/components/TriagePanel";
import { VerdictDashboard } from "@/components/VerdictDashboard";
import { PatientExplainer } from "@/components/PatientExplainer";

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
      <PatientPanel />
      <ExtractionTable />
      <TriagePanel />
    </>
  );
}

describe("VaccineNavigatorApp UI flow", () => {
  it("renders the start screen with reference date 05.12.2026 and language switcher", () => {
    render(<VaccineNavigatorApp />);
    expect(screen.getByText("Impf-Navigator")).toBeInTheDocument();
    expect(screen.getByText("05.12.2026")).toBeInTheDocument();
    expect(screen.getByText("Impfausweis hinzufügen")).toBeInTheDocument();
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

    // Verdict dashboard renders computed age 78 and RSV self-pay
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
      await screen.findByText(/Ihr Impfstatus im Überblick|Your vaccination status at a glance/),
    ).toBeInTheDocument();
  });
});
