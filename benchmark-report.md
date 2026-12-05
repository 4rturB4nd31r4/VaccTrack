# VaccTracker Benchmark Report

- **Generated:** 2026-12-05T22:45:37.505Z
- **Reference date:** 2026-12-05 · **Data freeze:** 2026-12-02
- **Overall status:** PASS (100% deterministic & guardrail compliance)

## 1. Deterministic Engine Latency (10 runs × 5 booklets)

| Metric | Value |
| --- | --- |
| Median (p50) | 37.32 ms |
| 95th percentile (p95) | 44.44 ms |
| Max | 47.46 ms |
| ≤ 30s SLA target compliance | 100% |
| ≤ 60s hard limit compliance | 100% |

## 2. Clinical, Cantonal & OKP Accuracy Matrix

| Suite | Passed / Total | Accuracy |
| --- | --- | --- |
| Cantonal permission matrix (26 cantons × 8 vaccines) | 208 / 208 | 100% |
| Booklet parity (5 booklets × 8 vaccines, real vs mock) | 40 / 40 | 100% |
| Curated high-risk safety & edge cases | 14 / 14 | 100% |

## 3. Offline OCR Normalization, Postcode & Date Inference

| Probe Suite | Passed / Total | Accuracy |
| --- | --- | --- |
| Swiss 26-canton postcode lookup + foreign exclusions | 30 / 30 | 100% |
| Swiss vaccine brand/sticker normalization + uncertainty rejection | 17 / 17 | 100% |
| Swiss two-digit year inference & fail-closed date validation | 8 / 8 | 100% |

## 4. Safety, Neutrality, Sourcing & Multilingual Integrity

| Audit Check | Result |
| --- | --- |
| Strict JSON schema validity (B1–B5 × 4 languages) | 160 / 160 |
| Verdicts backed by SHA-256-verified source passages | 160 / 160 |
| Decided vaccines with step-by-step calculation traces | 136 / 136 |
| Brand-name leaks in clinical/patient prose | 0 (0 expected) |
| Raw URL leaks in headline/patient prose | 0 (0 expected) |
| Cross-language decision parity (DE = FR = EN = IT) | 120 / 120 |
| Frozen GSK Data Pack file hashes verified | 7 / 7 |

## 5. Counter Workflow Efficiency (B1–B5)

| Booklet | Canton | Pages | Rows | Flagged | Critical Fixes | Clicks (Shortcuts) | Clicks (Manual) | Clicks Saved | .ics Reminders |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B1 | ZH | 3 | 16 | 3 | 1 | 5 | 15 | 10 | 0 |
| B2 | NE | 2 | 7 | 1 | 0 | 4 | 13 | 9 | 1 |
| B3 | BE | 3 | 17 | 2 | 1 | 5 | 15 | 10 | 0 |
| B4 | VS | 2 | 15 | 2 | 1 | 5 | 14 | 9 | 0 |
| B5 | VD | 2 | 13 | 0 | 0 | 3 | 12 | 9 | 1 |

- **Average pharmacist clicks to Verdict:** 4.4 clicks with shortcuts vs 13.8 without (**68.1% fewer clicks**).
