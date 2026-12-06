import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { viewport } from "../../app/layout";
import { VaccTrackerApp } from "@/components/VaccTrackerApp";
import { CoadministrationTable } from "@/components/CoadministrationTable";
import { DICTS, VACCINE_NAMES } from "@/lib/i18n";
import { computeAnalysis } from "@/server/analysis";
import type { VaccineSessionPayload } from "@/types/contract";
import { reviewedSession } from "./evaluation-fixture";

/** Evaluate standard `(min-width: Npx)` / `(max-width: Npx)` / `print` media queries against a virtual viewport width. */
function evalMediaQuery(query: string, widthPx: number, isPrint = false): boolean {
  return query.split(",").some((branch) => {
    const trimmed = branch.trim();
    if (trimmed === "print") return isPrint;
    const parts = trimmed.split(/\s+and\s+/i);
    return parts.every((part) => {
      const p = part.trim();
      if (p === "print") return isPrint;
      const min = /^\(min-width:\s*(\d+)px\)$/i.exec(p);
      if (min) return widthPx >= Number(min[1]);
      const max = /^\(max-width:\s*(\d+)px\)$/i.exec(p);
      if (max) return widthPx <= Number(max[1]);
      return false;
    });
  });
}

function createViewportController(initialWidth: number) {
  let width = initialWidth;
  const listeners = new Set<() => void>();
  const matchMedia = vi.fn((query: string) => ({
    get matches() {
      return evalMediaQuery(query, width);
    },
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: (_event: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_event: string, fn: () => void) => listeners.delete(fn),
    dispatchEvent: vi.fn(),
  }));
  vi.stubGlobal("matchMedia", matchMedia);
  return {
    setWidth(nextWidth: number) {
      width = nextWidth;
      act(() => {
        for (const fn of listeners) fn();
      });
    },
  };
}

function stubEvaluateApi() {
  vi.stubGlobal(
    "fetch",
    vi.fn((_input: string, init?: RequestInit) => {
      const session = JSON.parse(String(init?.body)) as VaccineSessionPayload;
      return Promise.resolve(Response.json(computeAnalysis(session)));
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Mobile and tablet responsiveness", () => {
  it("exports mobile-safe viewport metadata in app/layout.tsx", () => {
    expect(viewport).toMatchObject({
      width: "device-width",
      initialScale: 1,
      viewportFit: "cover",
    });
  });

  it("adapts VerdictDashboard and PatientExplainer masonry columns across mobile (375px), tablet portrait (768px), tablet landscape (1024px), and desktop (1440px)", async () => {
    const vp = createViewportController(375);
    stubEvaluateApi();
    const copy = DICTS.en;

    const { container } = render(<VaccTrackerApp />);
    fireEvent.click(within(screen.getByRole("group", { name: DICTS.de.interface })).getByRole("button", { name: "en" }));

    // Load B5 sample on mobile (375px)
    const sampleBtn = screen.getByRole("button", { name: copy.loadSample });
    fireEvent.keyDown(sampleBtn, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "B5 · VD" }));
    await screen.findByDisplayValue("Bexsero");

    // Header keeps accessible New session button label even when text is hidden on mobile
    const newSessionBtn = screen.getByRole("button", { name: copy.newSession });
    expect(newSessionBtn).toHaveAttribute("aria-label", copy.newSession);

    // ExtractionTable uses @container responsive table-to-card classes while keeping semantic <tr>/<td> DOM
    const tableCard = container.querySelector(".\\@container");
    expect(tableCard).not.toBeNull();
    const table = tableCard!.querySelector("table")!;
    expect(table.className).toContain("@[740px]:table");
    const firstRow = table.querySelector("tbody tr")!;
    expect(firstRow.className).toContain("@[740px]:table-row");
    // Mobile field labels stay aria-hidden so accessible input queries remain unique
    expect(screen.getAllByLabelText(copy.date).length).toBeGreaterThan(0);

    // Proceed through Triage (stacks questions vertically on phones, single-col in 1024px split pane)
    fireEvent.click(screen.getByRole("button", { name: copy.confirmAll }));
    fireEvent.click(screen.getByRole("button", { name: copy.next }));
    const safetyGroup = container.querySelector('[data-triage-group="safety"]')!;
    expect(safetyGroup.querySelector(".grid")?.className).toContain("md:grid-cols-2");
    expect(safetyGroup.querySelector(".grid")?.className).toContain("lg:grid-cols-1");
    expect(safetyGroup.querySelector(".grid")?.className).toContain("xl:grid-cols-2");

    fireEvent.click(await screen.findByRole("button", { name: copy.allNo }));
    fireEvent.click(screen.getByRole("button", { name: copy.evaluate }));
    await screen.findByRole("article", { name: VACCINE_NAMES.dt_dtpa.en });

    // VerdictDashboard column count adapts across all 4 device classes:
    // 375px mobile -> 1 col
    expect(container.querySelector(".grid.grid-cols-2.items-start")).toBeNull();
    // 768px tablet portrait (full-width stacked panel) -> 2 cols
    vp.setWidth(768);
    expect(container.querySelector(".grid.grid-cols-2.items-start")).not.toBeNull();
    // 1024px tablet landscape (narrower 7/12 split pane) -> 1 col
    vp.setWidth(1024);
    expect(container.querySelector(".grid.grid-cols-2.items-start")).toBeNull();
    // 1440px desktop (wide 7/12 split pane) -> 2 cols
    vp.setWidth(1440);
    expect(container.querySelector(".grid.grid-cols-2.items-start")).not.toBeNull();

    // Switch to Patient Mode and verify responsive 1-col mobile vs 2-col tablet/desktop masonry
    fireEvent.click(screen.getByRole("button", { name: copy.showPatient }));
    const patientHeading = await screen.findByRole("heading", { level: 1, name: copy.appName });
    const reportArticle = patientHeading.closest("article")!;
    expect(reportArticle.querySelector(".grid.grid-cols-2.items-start")).not.toBeNull();

    vp.setWidth(375);
    expect(reportArticle.querySelector(".grid.grid-cols-2.items-start")).toBeNull();
    // .ics calendar reminder button spans full width on narrow mobile viewports
    const icsBtn = within(reportArticle).getByRole("button", { name: copy.addToCalendar });
    expect(icsBtn.className).toContain("w-full");
    expect(icsBtn.className).toContain("sm:w-auto");

    vp.setWidth(768);
    expect(reportArticle.querySelector(".grid.grid-cols-2.items-start")).not.toBeNull();
  });

  it("renders CoadministrationTable as stacked cards on mobile while preserving table and print semantics", () => {
    const session = reviewedSession();
    session.session_context.app_language = "en";
    const analysis = computeAnalysis(session);
    render(<CoadministrationTable analysis={analysis} />);

    const table = screen.getByRole("table", { name: "Planning vaccines together" });
    expect(table.className).toContain("block");
    expect(table.className).toContain("md:table");
    expect(table.className).toContain("print:table");
    const thead = table.querySelector("thead")!;
    expect(thead.className).toContain("max-md:sr-only");
    expect(thead.className).toContain("print:table-header-group");
    const firstRow = table.querySelector("tbody tr")!;
    expect(firstRow.className).toContain("block");
    expect(firstRow.className).toContain("md:table-row");
    expect(firstRow.className).toContain("print:table-row");
  });
});
