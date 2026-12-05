import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { VerdictDashboard } from "@/components/VerdictDashboard";
import { DICTS } from "@/lib/i18n";
import { computeAnalysis } from "@/server/analysis";
import type { Lang } from "@/types/contract";
import { reviewedSession } from "./evaluation-fixture";

function createStore(language: Lang, pregnant = false) {
  const payload = reviewedSession();
  payload.session_context.app_language = language;
  payload.session_context.requested_vaccines = ["influenza", "dt_dtpa", "rsv"];
  payload.pharmacist_triage.is_pregnant = pregnant;
  return {
    t: DICTS[language], payload, evaluation: computeAnalysis(payload),
    setView: vi.fn(), clearSelection: vi.fn(), isMockSession: false,
    selectedId: null, hoveredId: null, selectionOrigin: "panel", selectionSeq: 0,
  };
}

let store: ReturnType<typeof createStore>;
vi.mock("@/state/useSessionStore", () => ({ useSession: () => store }));

describe("insurance coverage on result cards", () => {
  it.each(["de", "fr", "en", "it"] as Lang[])(
    "distinguishes covered, excluded and unconfirmed coverage in %s using real decisions",
    (language) => {
      store = createStore(language);
      const copy = DICTS[language];
      render(<VerdictDashboard />);

      for (const [id, expectedLabel] of [
        ["influenza", copy.okpCoveredShort],
        ["rsv", copy.okpNotCoveredShort],
        ["dtp", copy.okpNotConfirmedShort],
      ] as const) {
        const vaccine = store.evaluation.vaccines.find((entry) => entry.id === id)!;
        const card = screen.getByRole("article", { name: vaccine.name });
        const insurance = within(card).getByRole("group", { name: copy.insuranceCoverage });
        expect(within(insurance).getByText(expectedLabel)).toBeInTheDocument();
        expect(insurance.textContent).toContain(vaccine.insurance_okp_2027.text);
        if (id !== "rsv") expect(within(insurance).queryByText(copy.okpNotCoveredShort)).not.toBeInTheDocument();
      }
      expect(store.evaluation.vaccines.find((entry) => entry.id === "dtp")?.status).toBe("ok");
    },
  );

  it("does not label a required medical review as an insurance exclusion", () => {
    store = createStore("en", true);
    render(<VerdictDashboard />);
    const vaccine = store.evaluation.vaccines.find((entry) => entry.id === "influenza")!;
    expect(vaccine.pharmacy_permission.status).toBe("doctor_needed");
    const card = screen.getByRole("article", { name: vaccine.name });
    const insurance = within(card).getByRole("group", { name: DICTS.en.insuranceCoverage });
    expect(within(insurance).getByText(DICTS.en.okpNotConfirmedShort)).toBeInTheDocument();
    expect(within(insurance).queryByText(DICTS.en.okpNotCoveredShort)).not.toBeInTheDocument();
  });
});
