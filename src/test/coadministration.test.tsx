import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import * as XLSX from "xlsx";
import { CoadministrationTable } from "@/components/CoadministrationTable";
import { COADMINISTRATION_SOURCES, vaccinationPairs } from "@/lib/coadministration";
import type { AnalysisResponse, AnalysisVaccine, AnalysisVaccineId } from "@/types/analysis";
import type { Lang } from "@/types/contract";

function vaccine(id: AnalysisVaccineId): AnalysisVaccine {
  return {
    id, name: id, status: "action_needed",
    decision: { code: "due_now", headline: "Dose due", next_due_date: null, next_due_label: "Immediate", booklet_check_hint: null },
    pharmacy_permission: { status: "allowed", label: "Allowed", reason: "Rule satisfied" },
    insurance_okp_2027: { covered_without_rx: false, text: "To confirm" },
    calculation: { available: true, steps: ["Dose due"] }, sources: [], patient_explainer: "Dose due",
  };
}

function analysis(ids: AnalysisVaccineId[] = ["influenza", "covid19"], language: Lang = "en"): AnalysisResponse {
  return { language, patient_summary: { age: 70, canton: "ZH", has_red_flags: false, red_flag_reasons: [] }, vaccines: ids.map(vaccine) };
}

describe("patient coadministration planning", () => {
  it("compares each pair once and does not change existing dates or decisions", () => {
    const result = analysis(["influenza", "covid19", "dtp"]);
    const original = structuredClone(result);
    const pairs = vaccinationPairs(result);
    expect(pairs).toHaveLength(3);
    expect(pairs.every((pair) => pair.status === "same_visit" && pair.source === 0)).toBe(true);
    expect(result).toEqual(original);
  });

  it("uses the specific adult RSV rule only for influenza and COVID-19", () => {
    const pairs = vaccinationPairs(analysis(["rsv", "influenza", "covid19", "dtp"]));
    expect(pairs.filter((pair) => pair.reason === "rsv")).toHaveLength(2);
    expect(pairs.find((pair) => pair.first.id === "rsv" && pair.second.id === "dtp"))
      .toMatchObject({ status: "confirm", reason: "rule_missing", source: null });
  });

  it.each(["doctor_needed", "not_allowed", "follow_up_only"] as const)("never overrides %s", (permission) => {
    const result = analysis();
    result.vaccines[0]!.pharmacy_permission.status = permission;
    expect(vaccinationPairs(result)[0]).toMatchObject({ status: "confirm", reason: "medical" });
  });

  it("requires professional review with red flags or an unknown/minor age", () => {
    const result = analysis();
    result.patient_summary.has_red_flags = true;
    expect(vaccinationPairs(result)[0]?.reason).toBe("medical");
    result.patient_summary.has_red_flags = false;
    for (const age of [null, 17]) {
      result.patient_summary.age = age;
      expect(vaccinationPairs(result)[0]?.reason).toBe("medical");
    }
  });

  it("preserves future dose dates and does not call different schedules incompatible", () => {
    const result = analysis();
    Object.assign(result.vaccines[1]!.decision, { code: "scheduled_future", next_due_date: "2027-12-01" });
    result.vaccines[1]!.status = "ok";
    expect(vaccinationPairs(result)[0]).toMatchObject({ status: "keep_dates", reason: "different_dates" });
    Object.assign(result.vaccines[0]!.decision, { code: "scheduled_future", next_due_date: "2027-12-01" });
    expect(vaccinationPairs(result)[0]?.status).toBe("same_visit");
    result.vaccines[0]!.decision.next_due_date = "2028-12-01";
    expect(vaccinationPairs(result)[0]?.status).toBe("keep_dates");
  });

  it("does not invent timing for an indicated catch-up dose without a date", () => {
    const result = analysis();
    result.vaccines[0]!.decision.code = "completed_no_booster";
    expect(vaccinationPairs(result)[0]).toMatchObject({ status: "confirm", reason: "timing_unknown" });
  });

  it("excludes unclear indications and vaccines with no dose indicated", () => {
    const result = analysis(["influenza", "covid19", "dtp", "fsme"]);
    Object.assign(result.vaccines[1]!, { status: "unknown" });
    result.vaccines[1]!.decision.code = "unknown_missing_data";
    for (const [i, code] of [[2, "not_indicated"], [3, "completed_no_booster"]] as const) {
      result.vaccines[i]!.status = "ok";
      result.vaccines[i]!.decision.code = code;
    }
    expect(vaccinationPairs(result)).toEqual([]);
    render(<CoadministrationTable analysis={result} />);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText(/Fewer than two doses/)).toBeInTheDocument();
  });

  it.each([
    ["en", "Planning vaccines together", "Generally possible"],
    ["de", "Impfungen gemeinsam planen", "Grundsätzlich möglich"],
    ["fr", "Planifier les vaccinations ensemble", "Généralement possible"],
    ["it", "Pianificare insieme le vaccinazioni", "Generalmente possibile"],
  ] as const)("renders an accessible printable table in %s with official references", (language, title, status) => {
    render(<CoadministrationTable analysis={analysis(undefined, language)} />);
    const table = screen.getByRole("table", { name: title });
    expect(within(table).getByText(status)).toBeInTheDocument();
    expect(within(table).getByRole("rowheader")).toHaveTextContent("influenza + covid19");
    expect(within(table).getByRole("link", { name: "[1]" })).toHaveAttribute("href", COADMINISTRATION_SOURCES[0].url);
    expect(table.closest(".no-print")).toBeNull();
  });

  it("keeps rule references aligned with the frozen PDF corpus and source metadata", () => {
    const corpus = JSON.parse(readFileSync("src/data/gsk_pdf_pages.json", "utf8"));
    const page = (id: string, number: number): string => corpus.documents.find((d: { source_id: string }) => d.source_id === id)
      .pages.find((p: { page: number }) => p.page === number).passage;
    expect(page("D01", 43)).toContain("a) Zeitlicher Abstand zwischen den Impfungen");
    expect(page("D01", 43)).toContain("Bei inaktivierten Impfstoffen");
    expect(page("D05", 7).replace(/\s+/g, " ")).toContain("Die RSV-Impfung kann gleichzeitig mit, vor oder nach einer Grippe- und/oder Covid-19-Impfung erfolgen.");
    const workbook = XLSX.readFile("GSK_Data_Pack/04_Sources_metadata.xlsx");
    const metadata = XLSX.utils.sheet_to_json<Record<string, string>>(workbook.Sheets.Sources!);
    for (const [index, id] of ["D01", "D05"].entries()) {
      const row = metadata.find((entry) => entry.ID === id)!;
      expect(COADMINISTRATION_SOURCES[index]!.url.split("#")[0]).toBe(row["Source URL"]);
      expect(row["Date / version"]).toContain(COADMINISTRATION_SOURCES[index]!.version);
    }
  });
});
