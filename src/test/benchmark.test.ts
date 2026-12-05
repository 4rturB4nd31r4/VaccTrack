// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  computeLatencyStats,
  formatBenchmarkMarkdown,
  parseServerTiming,
  runOfflineBenchmark,
  scoreLiveOcrSession,
} from "@/server/benchmark";
import { demoSession } from "@/mocks/sampleResponses";

describe("VaccTracker 5-pillar benchmark engine", () => {
  it("computes latency percentiles and parses Server-Timing headers accurately", () => {
    expect(computeLatencyStats([])).toEqual({
      samples: 0,
      min_ms: 0,
      p50_ms: 0,
      p95_ms: 0,
      max_ms: 0,
      mean_ms: 0,
    });
    expect(computeLatencyStats([10, 20, 30, 40, 100])).toEqual({
      samples: 5,
      min_ms: 10,
      p50_ms: 30,
      p95_ms: 100,
      max_ms: 100,
      mean_ms: 40,
    });
    expect(parseServerTiming("upload_preprocess;dur=12.4, ocr;dur=4821.5")).toEqual({
      upload_preprocess: 12.4,
      ocr: 4821.5,
    });
    expect(parseServerTiming(null)).toEqual({});
  });

  it("passes all 5 offline deterministic, accuracy, safety, parity, and workflow pillars at 100%", () => {
    const report = runOfflineBenchmark({ runsPerBooklet: 1 });
    expect(report.overall_pass).toBe(true);
    expect(report.pillar_2_accuracy.cantonal_matrix).toMatchObject({
      passed: 208,
      total: 208,
      accuracy_pct: 100,
    });
    expect(report.pillar_2_accuracy.booklet_parity).toMatchObject({
      passed: 40,
      total: 40,
      accuracy_pct: 100,
    });
    expect(report.pillar_2_accuracy.safety_edge_cases).toMatchObject({
      passed: 14,
      total: 14,
      accuracy_pct: 100,
    });
    expect(report.pillar_3_ocr_offline.postcode_lookup.accuracy_pct).toBe(100);
    expect(report.pillar_3_ocr_offline.vaccine_normalization.accuracy_pct).toBe(100);
    expect(report.pillar_3_ocr_offline.date_inference.accuracy_pct).toBe(100);
    expect(report.pillar_4_safety_integrity.brand_leak_count).toBe(0);
    expect(report.pillar_4_safety_integrity.raw_url_leak_count).toBe(0);
    expect(report.pillar_4_safety_integrity.language_parity_passed).toBe(
      report.pillar_4_safety_integrity.language_parity_total,
    );
    expect(report.pillar_4_safety_integrity.evidence_hashes_verified).toBe(
      report.pillar_4_safety_integrity.evidence_hashes_total,
    );
    expect(report.pillar_5_workflow_efficiency.avg_clicks_saved_pct).toBeGreaterThan(50);

    const md = formatBenchmarkMarkdown(report);
    expect(md).toContain("# VaccTracker Benchmark Report");
    expect(md).toContain("208 / 208");
    expect(md).toContain("PASS");
  }, 30_000);

  it("scores live OCR extraction sessions accurately for precision, recall, F1, and fail-closed safety", () => {
    const expected = demoSession("B1");
    const perfect = scoreLiveOcrSession(demoSession("B1"), expected);
    expect(perfect.birth_date_match).toBe(true);
    expect(perfect.canton_match).toBe(true);
    expect(perfect.row_precision).toBe(100);
    expect(perfect.row_recall).toBe(100);
    expect(perfect.row_f1).toBe(100);
    expect(perfect.flagged_safety_matches).toBe(perfect.flagged_safety_total);

    // Dropping half the rows reduces recall while preserving precision
    const partial = demoSession("B1");
    partial.vaccinations_extracted = partial.vaccinations_extracted.slice(0, 8);
    const partialScore = scoreLiveOcrSession(partial, expected);
    expect(partialScore.row_precision).toBe(100);
    expect(partialScore.row_recall).toBe(50);
  });
});
