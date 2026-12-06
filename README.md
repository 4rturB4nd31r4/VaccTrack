<p align="center">
  <img width="680" alt="VaccTracker — On track with your health" src="docs/vacctracker-banner.png" />
</p>

<p align="center">
  Pharmacy-counter vaccination decision support for Swiss pharmacists · <strong>Team Amazon.ia</strong> · <strong>GSK × START Hack League Zurich 2026</strong>
</p>

<p align="center">
  <a href="https://youtu.be/BbMSUehDp08">
    <img alt="Watch 5:04 Demo" src="https://img.shields.io/badge/▶_Watch_Demo-5%3A04_YouTube-ea580c?style=for-the-badge&logo=youtube&logoColor=white" />
  </a>
  <img alt="Tests" src="https://img.shields.io/badge/Tests-208_passing_(18_suites)-16a34a?style=for-the-badge" />
  <img alt="Cantons" src="https://img.shields.io/badge/Swiss_Cantons-26_(208_rules)-0f172a?style=for-the-badge" />
  <img alt="Languages" src="https://img.shields.io/badge/Languages-DE_·_FR_·_EN_·_IT-2563eb?style=for-the-badge" />
  <img alt="Privacy" src="https://img.shields.io/badge/Storage-Zero_Persistence-475569?style=for-the-badge" />
</p>

---

A pharmacist uploads or photographs a paper vaccination booklet, reviews extracted entries side by side with bounding-box highlights, completes only the applicable clinical triage questions, and receives deterministic clinical, cantonal-legal, and OKP 2027 reimbursement verdicts—alongside a brand-neutral, printable plain-language Patient Mode (`DE` / `FR` / `EN` / `IT`). The brand slogan **“On track with your health”** is intentionally preserved in English across every language.

| Specification | Value |
| --- | --- |
| **Reference date ("today")** | `2026-12-05` (evaluating the **1 January 2027** Swiss pharmacy vaccination reform) |
| **Official data freeze** | `2026-12-02` (`GSK_Data_Pack/`) |
| **Evaluated vaccines (8)** | `influenza`, `covid19`, `fsme`, `herpes_zoster`, `dt_dtpa`, `pneumococcal`, `meningococcal`, `rsv` |
| **Additional booklet vaccines** | MMR, Hepatitis A/B, HPV, and travel vaccines (`Stamaril`, `Rabipur`, etc.) shown in the unified vaccination list and confirmable as **Other (not evaluated)** (`OTHER`) |
| **Cantonal coverage** | All 26 Swiss cantons (`26 × 8 = 208` rules, SHA-256 verified) |
| **Languages** | German (`DE`), French (`FR`), English (`EN`), Italian (`IT`) via one header selector |
| **Privacy & storage** | Ephemeral browser memory only; stateless API (`Cache-Control: no-store`); nothing persisted to disk |

## Contents

- [Demo Walkthrough](#demo-walkthrough)
- [User Journey](#user-journey)
- [Technical Workflow & Architecture](#technical-workflow--architecture)
- [Counter Workflow & UI Capabilities](#counter-workflow--ui-capabilities)
- [Responsive Design (Mobile, Tablet & Desktop)](#responsive-design-mobile-tablet--desktop)
- [Clinical, Legal & Data Rules](#clinical-legal--data-rules)
- [Local Setup & Configuration](#local-setup--configuration)
- [API Reference](#api-reference)
- [Testing & Benchmark Testbench](#testing--benchmark-testbench)
- [Codebase Architecture Map](#codebase-architecture-map)
- [CASE Coverage](#case-coverage)
- [Maintaining the Frozen Sources](#maintaining-the-frozen-sources)

---

## Demo Walkthrough

<p align="center">
  <a href="https://youtu.be/BbMSUehDp08">
    <img width="760" alt="Watch the full VaccTracker 5:04 walkthrough on YouTube" src="https://img.youtube.com/vi/BbMSUehDp08/maxresdefault.jpg" />
  </a>
  <br />
  <a href="https://youtu.be/BbMSUehDp08"><strong>▶ Watch the full VaccTracker walkthrough on YouTube (5:04)</strong></a>
</p>

The walkthrough covers the complete pharmacy-counter flow—from live paper booklet upload and interactive bounding-box verification through contextual triage, deterministic per-vaccine verdicts, inline follow-up resolution, transparent dose calculations, verbatim official Swiss sources, printable Patient Mode with `.ics` reminders and pairwise co-administration planning, live 4-language switching, and mobile/tablet adaptation.

---

## User Journey

VaccTracker guides the pharmacist from booklet transcription to patient communication while keeping original booklet scans visible for verification before any decision is calculated.

```mermaid
flowchart TD
    START["Start a consultation and choose the language"] --> BOOKLET["Add a vaccination booklet, load a sample or enter records manually"]
    BOOKLET --> REVIEW["Review and confirm patient details and vaccination records"]
    REVIEW -->|Next| TRIAGE["Confirm the pharmacy canton and answer health questions"]
    TRIAGE --> SELECT["Choose which vaccines to check"]
    SELECT -->|Analyse| RESULTS["Review the results for each vaccine"]
    RESULTS --> DETAILS["Check dose timing, pharmacy eligibility, coverage and supporting sources"]
    DETAILS -->|Information needs clarification| REVIEW
    DETAILS -->|Show to patient| PATIENT["Explain the results using the patient summary"]
    PATIENT --> PRINT["Print or save the summary as a PDF"]
```

For each selected vaccine, VaccTracker separates three independent answers:

1. **Clinical indication & timing** — due now, scheduled for a future date, complete, not indicated, or missing information.
2. **Cantonal pharmacy permission** — allowed without prescription, follow-up doses only, not allowed in this canton, or medical assessment required.
3. **OKP 2027 reimbursement** — covered without prescription from 1 January 2027, self-pay (e.g., adult RSV), or coverage to confirm.

> [!NOTE]
> Whenever required evidence or patient data is missing, the engine abstains explicitly (`Information missing`) and cites the exact document or follow-up question needed rather than guessing.

---

## Technical Workflow & Architecture

The Next.js application serves both the React interface and the stateless API routes. The browser keeps the active session in memory, while the server handles OCR orchestration, schema validation, evidence verification, deterministic rule evaluation, and optional wording assistance.

### 1. OCR and review

Uploaded images are validated before transcription. The API normalizes dates and antigens while preserving confidence scores and bounding-box coordinates for review. Prepared samples and manual entry bypass the OCR endpoint.

```mermaid
sequenceDiagram
    participant UI as Browser
    participant API as API
    participant OCR as Vision model

    UI->>API: POST /api/v1/extract
    API->>API: Validate images and consent
    API->>OCR: Request transcription
    OCR-->>API: Readings and image regions
    API->>API: Normalize extracted data
    API-->>UI: VaccineSessionPayload
    UI->>UI: Pharmacist reviews records
```

### 2. Deterministic evaluation

After review and triage, **Analyse** posts the structured session without image blobs or ignored row contents. The server loads the selected canton and vaccine rules, verifies source revisions against the frozen data pack, and computes all decisions, dates, permissions, and coverage flags deterministically.

```mermaid
sequenceDiagram
    participant UI as Browser
    participant API as API
    participant Rules as Rules engine

    UI->>API: POST /api/v1/evaluate
    API->>API: Validate session and review
    alt Invalid input
        API-->>UI: Error with inputs preserved
    else Valid input
        API->>Rules: computeAnalysis(session)
        Rules->>Rules: Load and verify evidence
        Rules->>Rules: Apply clinical and canton rules
        Rules-->>API: Decisions and sources
    end
```

All evidence derives from `02_Cantonal_table.xlsx`, `04_Sources_metadata.xlsx`, and SHA-256-verified excerpts from `01_Official_documents`.

### 3. Wording and results

Optional ChatGPT wording assistance receives only pre-approved, localized wording alternatives. Its Structured Output is validated against the approved set before use; any failure, timeout, or mismatch falls back to the deterministic text without altering a single decision fact.

```mermaid
sequenceDiagram
    participant UI as Browser
    participant API as API
    participant LLM as ChatGPT

    opt Language assistance enabled
        API->>LLM: Approved wording choices
        LLM-->>API: Structured text selections
        API->>API: Validate or keep original text
    end
    API-->>UI: AnalysisResponse
    UI->>UI: Validate response schema
    UI->>UI: Display vaccine cards
    UI->>UI: Patient summary and print
```

Language assistance is skipped in demo mode or when unconfigured. Editing session inputs cancels in-flight requests and invalidates stale results.

### Data and responsibility boundaries

| Stage | Main implementation | Responsibility |
| --- | --- | --- |
| Session & navigation | [useSessionStore.tsx](src/state/useSessionStore.tsx), [api.ts](src/lib/api.ts) | Hold reviewed inputs in memory, submit requests, cancel stale evaluations, run in-place follow-up updates (`answerFollowUp`), and validate responses against `analysisResponseSchema`. |
| OCR extraction | [extract route](app/api/v1/extract/route.ts), [vision_ocr/](vision_ocr/), [booklet-session.ts](src/server/booklet-session.ts) | Validate uploads, run transcription, normalize dates/antigens/regions, and preserve uncertainty for pharmacist review. |
| Evaluation entry point | [evaluate route](app/api/v1/evaluate/route.ts), [consultation.ts](consultation.ts) | Validate session schema and review gates (`422 review_required`), sanitize inputs, and orchestrate evaluation plus optional text selection. |
| Evidence retrieval | [evidence-pack.ts](src/server/evidence-pack.ts), [rules-manifest.ts](src/server/rules-manifest.ts) | Load cantonal workbook rows (`02_Cantonal_table.xlsx`), resolve `04_Sources_metadata.xlsx`, and verify PDF hashes against pinned approved revisions. |
| Decision calculation | [analysis.ts](src/server/analysis.ts), [analysis-core.ts](src/lib/analysis-core.ts), [rules.ts](src/server/rules.ts), [rules-clinical.ts](src/server/rules-clinical.ts) | Compute clinical status, dates, cantonal permissions, OKP 2027 coverage, excipient checks, calculation traces, and exact citations. |
| Optional wording | [gpt-evaluation.ts](src/server/gpt-evaluation.ts) | Select only among approved wording variants for `action_summary`, `calculation.steps`, and `patient_explainer`; never alters clinical or legal decisions. |
| Presentation | [BookletViewer.tsx](src/components/BookletViewer.tsx), [CameraCaptureDialog.tsx](src/components/CameraCaptureDialog.tsx), [ExtractionTable.tsx](src/components/ExtractionTable.tsx), [TriagePanel.tsx](src/components/TriagePanel.tsx), [VerdictDashboard.tsx](src/components/VerdictDashboard.tsx), [PatientExplainer.tsx](src/components/PatientExplainer.tsx), [CoadministrationTable.tsx](src/components/CoadministrationTable.tsx) | Provide the interactive booklet review workspace, cross-device live camera capture dialog, contextual triage, verdict masonry cards with inline follow-ups, printable Patient Mode, `.ics` reminders, and co-administration table. |

> [!IMPORTANT]
> **Strict model authority & failure boundaries**
> - **Two isolated model roles:** The vision provider receives booklet images strictly for transcription. The optional editorial model never sees booklet images or the evidence pack—only pre-approved localized wording choices—and cannot alter eligibility, intervals, permissions, or coverage.
> - **Errors vs. clinical uncertainty:** Invalid payloads or unconfirmed review blockers return HTTP `400` / `422`. Valid requests with incomplete histories, unresolved notes, unanswered blocking triage questions, or unverified evidence return explicit `unknown` (`unknown_missing_data`) verdicts citing where to verify.

---

## Counter Workflow & UI Capabilities

### Step 1 — Start & Booklet Import

- **Live OCR upload or cross-device camera capture:** Upload 1–6 `JPEG`/`PNG` booklet pages directly, or click **Take photo** on any device with a functional camera (desktop webcam, external USB document camera, tablet, or phone) to open the in-app live viewfinder (`CameraCaptureDialog.tsx` + `camera.ts`) with camera switching, multi-page capture, instant preview/retake, and automatic mobile capture fallback over non-HTTPS connections. Additional pages can also be photographed mid-session from the booklet viewer strip.
- **Prepared samples:** Use **Read a sample booklet** (`B1`–`B5`) to load prepared fictional extraction sessions and evaluate them through the real deterministic `POST /api/v1/evaluate` endpoint.
- **Manual entry:** Click **Enter manually**—leaving the table empty evaluates as **No booklet (unknown history)** (`unknown_no_booklet`), while adding doses via **+ Add dose** evaluates as **Entered manually** (`manual_entry`).

### Step 2 — Review Patient Data & Vaccinations

- **Interactive booklet viewer:**
  - Clicking any patient field card (**Date of birth**, **Allergies**, **Remarks**), vaccination row, or mapped booklet box pans and zooms to fit the full region (and highlights focused `date` / `vaccine` cells via `field_regions`).
  - Hovering any patient field or vaccination row previews its region in blue on both panels, automatically switches pages if the item lives on another page, and resets a zoomed viewport if the hovered box is clipped or off-screen.
  - Clicking outside selectable items, confirming a reading, switching pages, resetting zoom, or pressing `Escape` clears active highlights with zero sticky hover states.
- **Strict validation & bulk confirmation:**
  - **Confirm all** confirms all valid patient fields and vaccination rows in one click once no critical mistakes remain, while **+ Add dose** stays scoped to the vaccinations header.
  - Manual rows start as neutral drafts, block creating a second empty row until completed or deleted, and clean up automatically if booklet photos are uploaded via **+ Add page**.
  - Red blockers—illegible/missing dates or vaccine labels, missing/invalid birth date, antigen mismatches, unrecognized non-`OTHER` labels, and malformed **Allergies** / **Remarks** (anything other than a comma-separated list, such as `"Penicillin?"`)—prevent confirmation, **Next**, and `POST /api/v1/evaluate` (`422`) until fixed or (for rows) explicitly ignored.
  - Readable non-evaluated vaccines (such as `Stamaril` or `Rabipur`) can be marked **Other (not evaluated)** (`OTHER`) via the one-click **Other vaccine** button or antigen popover without degrading booklet status.

### Step 3 — Canton, Vaccines to Check & Contextual Quick Triage

- **Auto-suggested pharmacy canton:** Valid Swiss postcodes extracted from the booklet cover pre-select the pharmacy canton with a 📍 indicator. Hovering or clicking the inferred 📍 suggestion (closed or inside the open dropdown) switches to the cover page and highlights the postcode region strictly one-way.
- **Vaccines to check:** Positioned directly above Quick triage with all eight core vaccines selected by default; every vaccine toggles individually (at least one required).
- **Contextual filtering & logical ordering** ([triageRules.ts](src/lib/triageRules.ts), shared with [rules.ts](src/server/rules.ts)):
  - Hides questions that cannot affect the current consultation (with a localized count badge):
    - **Pregnant?** hidden when patient age > 55 (unless explicitly answered **Yes**; unanswered pregnancy above age 55 is treated as non-applicable in the engine so seniors are never blocked and adult RSV remains self-pay).
    - **Autoimmune disease?** hidden in verified cantons whose rules do not exclude autoimmune disease (`BL`, `BS`, `GE`, `TG`, `TI`).
    - **Lives in or visits a tick (TBE) area?** hidden unless `fsme` is selected.
    - **Confirmed COVID-19 infection in the last 6 months?** hidden unless `covid19` is selected.
    - **Close contact with an infant under 6 months?** hidden unless `dt_dtpa` is selected.
  - Orders remaining questions for natural counter conversation: **(1) Safety & contraindications** → **(2) Vaccine-specific questions** (with chronic risk-condition chips when **Yes**) → **(3) Prescription**.
  - Visible tri-state questions default to **Not asked**; **All Not asked** and **All No** act strictly on visible questions so enabling another vaccine later never silently inherits an unasked **No**.

### Step 4 — Verdicts, Inline Follow-Ups & Patient Mode

- **Inferred booklet status banner:** Classifies history (`from_booklet`, `partial_booklet`, `manual_entry`, `unknown_no_booklet`) and lists localized concrete gaps (ignored rows, incomplete dates, unrecognized vaccines, localized self-reported/copied notes without double parentheses, unclear page warnings, and patient notes).
- **Inline follow-up resolution:** Whenever one or more vaccines are **Information missing** due to unanswered triage questions, a **Questions that change the result** card appears directly above the verdict cards with only those blocking questions (`pending_follow_up_questions`), their affected vaccine tags, and inline **No / Yes** toggles that re-evaluate immediately in place (`answerFollowUp`) without returning to triage.
- **Verdict cards:** Responsive two-column masonry layout showing granular 5-state badges (**Up to date**, **Not indicated**, **Booster due**, **Catch-up needed**, **Information missing**), localized **Next due** chip, compact clickable reference links (zero raw URLs in prose), pharmacy permission panel, 3-state OKP 2027 coverage badge (**Covered without Rx · OKP 2027**, **Not covered · OKP 2027**, **Coverage to confirm · OKP 2027**), expandable **Show calculation** trace, and localized **Official sources** with distinct **Cantonal Vaccine Rule** / **Cantonal General Conditions** cards and expandable de-columnized PDF excerpts.
- **Printable Patient Mode (`Show to patient`):**
  - Priority-ordered, height-balanced two-column `MasonryGrid` (**action needed → clarify → up to date / upcoming → not needed now**) so every card adapts to its own content with zero mid-grid vertical gaps.
  - Plain-language patient explanations, explicit **Self-pay** labels for non-OKP vaccines, print-safe icons, and client-side RFC 5545 `.ics` calendar reminders (14-day advance alert, zero PII) for single or combined scheduled future doses.
  - Cohesive printable **Planning vaccines together** co-administration table ([CoadministrationTable.tsx](src/components/CoadministrationTable.tsx)) with semantic status pills and cited BAG / RSV Bulletin sources.
  - Automatic localized PDF filenames (`VaccTracker_Impfuebersicht_<CANTON>_<DATE>`, `VaccTracker_Resume_vaccinal_<CANTON>_<DATE>`, `VaccTracker_Summary_<CANTON>_<DATE>`, `VaccTracker_Riepilogo_vaccinale_<CANTON>_<DATE>`) synced to the single header language switch.

---

## Responsive Design (Mobile, Tablet & Desktop)

VaccTracker adapts across phones, tablets, widescreen monitors, and A4 print while keeping semantic accessibility intact:

| Viewport / Device | Layout & Adaptive Behavior |
| --- | --- |
| **Mobile (`< 768px`)** | Single-column stacked workspace (`p-3`), viewport-capped booklet viewer (`44vh`, `240–360px`), compact header with accessible icon-only **New session** button, single-column patient fields, container-responsive (`@container`, `< 740px`) vaccination cards with inline sort chips and full-width **Confirm all / Next** bar, vertically stacked triage question + `TriState` controls, full-width inline follow-up **No / Yes** toggles, 1-column verdict & patient cards, full-width `.ics` buttons, and stacked-card co-administration rows (`max-md:sr-only` header). |
| **Tablet Portrait (`768px–1023px`)** | Stacked workspace giving full width to both booklet (`400–460px` height) and review/results panels: 3-column patient fields, full 7-column vaccinations table (`@[740px]:table`), 2-column triage questions, 2-column verdict & patient masonry cards, and full 3-column co-administration table. |
| **Tablet Landscape (`1024px–1279px`)** | Sticky side-by-side split pane (`5fr / 7fr`). Because the right pane is ~`570–720px` wide, `@container` automatically renders vaccinations as zero-scroll cards, triage stays single-column (`lg:grid-cols-1`), and verdict cards stay single-column (`max-width: 1023px` / `min-width: 1280px`) to prevent cramped text. |
| **Desktop (`>= 1280px`)** | Full sticky side-by-side split pane with the 7-column vaccinations table (`>= 740px` container), 2-column triage groups (`xl:grid-cols-2`), and 2-column masonry verdict and patient cards. |
| **A4 Print (`@media print`)** | Hides `.no-print` chrome and `.ics` buttons, enforces exact color rendering (`print-color-adjust: exact`), keeps balanced 2-column patient cards (`break-inside-avoid`), and prints the full 3-column co-administration table (`print:table`, `print:table-header-group`). |

Global CSS uses `overflow-x: clip` (preserving `position: sticky`), `touch-action: manipulation`, `viewport-fit=cover`, and viewport-clamped dialogs/popovers (`calc(100vw - 2rem)`).

---

## Clinical, Legal & Data Rules

### Antigen normalization and confirmation safety

Vaccination labels normalize without mutating the original `vaccine_raw` transcription. Antigen codes stay strictly distinct:

- `d` = diphtheria · `T` = tetanus · `pa` = pertussis · `IPV` = inactivated poliovirus (`POLIO` in `vision_ocr` converts to `IPV` at `src/server/booklet-session.ts`; `T` is never treated as polio).
- Formulations remain separate: `dT` (`d`, `T`), `dTpa` (`d`, `T`, `pa`), `dT-IPV` (`d`, `T`, `IPV`), `dTpa-IPV` (`d`, `T`, `pa`, `IPV`). Compound Swiss stickers (`Boostrix® dTpa`, `Revaxis® dT-IPV`, `Efluelda® Grippe Hochdosis`, `Shingrix® Zona (Herpès zoster)`, `Pneumovax® 23 Pneumokokken PPV23`) normalize directly without implicit `IPV` addition.
- `MenC` / `Menjugate` / `NeisVac-C` / `Meningitec` map strictly to `MEN_C` (never `MEN_ACWY`).
- Uncertain labels containing `?`, `…`, or `[illegible]` fail closed and block confirmation.

### Swiss date normalization & two-digit year inference

Full dates (`14.6.2004`, `2.7.1990`) and month-year dates (`6.2004`) normalize canonically to `dd.mm.yyyy` / `mm.yyyy` via `formatNormalizedDate` ([dates.ts](src/lib/dates.ts)). Two-digit booklet years (`16.6.92`, `3.4.15`, `06.92`) resolve deterministically without inventing missing days/months, preserve the original shorthand underneath with a localized `inferred` badge, and cap confidence:

| Inference basis | Condition | Confidence cap | Behavior |
| --- | --- | --- | --- |
| `birth_date` | Birth date known; unique century inside `[birth_date, reference_date]` | `92%` | Normalizes to `dd.mm.yyyy` / `mm.yyyy`, shows shorthand + `inferred` tooltip, requires review |
| `max_lifespan` | Birth date unknown; unique century inside 122-year max human lifespan | `85%` | Normalizes to `dd.mm.yyyy` / `mm.yyyy`, shows shorthand + `inferred` tooltip |
| `rolling_century` | Birth date unknown; two centuries fit 122y; unique match inside 100-year rolling window | `75%` | Normalizes as educated guess with verification tooltip |
| `ambiguous` | Centenarian lifetime spans two valid centuries | `40%` | Fails closed as `illegible` / `unverifiable`; prompts 4-digit entry |
| `out_of_range` | Neither century falls inside `[birth_date, reference_date]` | `30%` | Fails closed as `illegible` / `unverifiable`; prompts 4-digit entry |

Updating or clearing the patient's birth date re-infers all unconfirmed inferred rows from `date_inferred_from` automatically. Typing a 4-digit year clears `date_inferred_from` and removes the badge.

### Deterministic decisions, excipients & optional editorial assistance

- **Pre-LLM determinism:** All statuses (`ok`, `action_needed`, `unknown`), decision codes (`due_now`, `scheduled_future`, `completed_no_booster`, `not_indicated`, `unknown_missing_data`), next-due dates, calculation traces, cantonal permissions, OKP flags, and citations are computed before any LLM call. Incomplete primary catch-up series map to `due_now` (never `completed_no_booster`).
- **Mandatory medical referral:** Pregnancy (`is_pregnant === true`), immunodeficiency, and age below the cantonal/federal minimum force `pharmacy_permission.status = "doctor_needed"` even with a prescription.
- **Vaccine-specific excipient screening ([excipients.ts](src/lib/excipients.ts)):** Confirmed Allergies/Remarks matching Swiss SmPC excipient classes (egg protein, PEG/polysorbate, aminoglycosides/polymyxin, formaldehyde, latex, aluminium) route only the affected vaccine(s) to medical verification while unaffected vaccines evaluate normally.
- **Schedule precision:** Validates classic and accelerated `3+1` and post-2019 `2+1` DTP primary schedules, interval-invariant evaluation of confirmed superseded historical `year_only`/`month_year` DTP doses (accepted only when earliest `YYYY-01-01` and latest `YYYY-12-31` bounds yield identical verdicts), `PCV20`/`PCV21` (`>= 18` vs `< 18` doctor referral), and `Bexsero`/`Trumenba` MenB schedules (rejecting mixed products).
- **Fail-closed uncertainty:** Missing dates, uncertain readings, unverified/uncertain clinical notes (`?`, `reaction`, `anaphylaxis`, `(recopié)`, `lt. Pat.`), missing/unreviewed rules, and unanswered triage questions return `unknown_missing_data` with localized “Ich weiß es nicht.” / “Je ne sais pas.” / “I don't know.” / “Non lo so.” copy and verification links. Negative patient notes (`Keine bekannt`, `Aucune`, `RAS`, `None`, `Nessuna`), confirmed non-uncertain notes (`"Penicillin"`), confirmed `OTHER` rows, and administrative sequence annotations (`1re dose`, `1/2`, `Auffrischung`) do not trigger false unknowns.
- **Optional ChatGPT wording assistance:** Uses the [OpenAI Responses API with Structured Outputs](https://developers.openai.com/api/docs/structured-outputs) (`store: false`, no tools, no retries, 20-second deadline). Configure `OPENAI_API_KEY` and `OPENAI_EVALUATION_MODEL` in `.env.local` (see `.env.example`).

---

## Local Setup & Configuration

Requires **Node.js 22+**.

```bash
npm ci --legacy-peer-deps
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Manual entry, prepared sample booklets, and deterministic evaluation work immediately without configuring an OCR provider.

### Vision OCR & optional editorial configuration (`.env.local`)

```dotenv
NEXT_PUBLIC_DEMO_MODE=false
VISION_OCR_API_URL=https://api.openai.com/v1/chat/completions
VISION_OCR_MODEL=gpt-5.6-sol
VISION_OCR_API_KEY=

# Optional post-decision wording assistance
OPENAI_API_KEY=
OPENAI_EVALUATION_MODEL=
```

- **OpenAI Vision:** Sends validated `JPEG` or `PNG` booklet images (file uploads or live camera photos) directly to OpenAI Chat Completions with `store: false` and strict JSON-schema transcription.
- **Local Vision OCR:** Set `VISION_OCR_API_URL=http://127.0.0.1:8080/v1/chat/completions` and leave `VISION_OCR_API_KEY` blank if unauthenticated. Local OCR accepts both `JPEG` and `PNG` pages.
- **Demo mode:** Set `NEXT_PUBLIC_DEMO_MODE=true` to use the five prepared fictional sessions while still running the same deterministic server rule engine (no external LLM calls).

### Production smoke test

```bash
npm run build && npm start -- --hostname 127.0.0.1
```

In a second terminal, run `node test-api.mjs` (or `LANGUAGE=fr node test-api.mjs`) to upload B1–B5 and inspect extracted labels, dates, review flags, and HTTP timings.

---

## API Reference

| Endpoint | Contract |
| --- | --- |
| `POST /api/v1/extract` | Multipart `images` (1–6), `pharmacy_canton` (optional), `app_language`. Returns `VaccineSessionPayload` with dimensions, normalized readings, review flags, and bounding-box regions (25s provider / 27s API deadline). |
| `POST /api/v1/evaluate` | Validated `VaccineSessionPayload` (with optional `has_ignored_entries`, `extraction_warnings`, `extraction_warning_codes`). Returns strict `AnalysisResponse` (`language`, `patient_summary`, `vaccines`) validated by `analysisResponseSchema`. |
| `GET /api/v1/health` | Returns frozen data date, `ocr_configured`, `evaluation_engine: "deterministic"`, and `editorial_configured`. |
| `POST /api/validate`, `POST /api/complete` | Retired; return HTTP `410` directing callers to `/api/v1/*`. |

Both `/api/v1/extract` and `/api/v1/evaluate` emit `Cache-Control: no-store` and `Server-Timing` metrics (`api`, `upload_preprocess`, `ocr`, `evaluation`).

---

## Testing & Benchmark Testbench

```bash
npm test               # Vitest unit, API, rule, UI flow, co-administration & responsive suite
npm run typecheck      # Strict TypeScript check (tsc --noEmit)
npm run lint           # ESLint zero-warning check
npm run evidence:check # Verify checked-in PDF corpus matches GSK_Data_Pack sources
npm run benchmark      # Offline 5-pillar deterministic benchmark
npm run build          # Production webpack build
```

### Verified Offline Benchmark Snapshot ([docs/benchmark-report.md](docs/benchmark-report.md))

| Benchmark Pillar | Verified Result |
| --- | --- |
| Deterministic evaluation latency (5 runs × 5 booklets, full evidence verification) | **40.82 ms** median (`p50`) · **51.04 ms** `p95` · **100%** ≤ 30s SLA |
| Cantonal permission matrix (26 cantons × 8 vaccines) | **208 / 208 (100%)** |
| Real-vs-mock booklet parity (B1–B5 × 8 vaccines) | **40 / 40 (100%)** |
| High-risk clinical & legal safety edge cases | **14 / 14 (100%)** |
| Strict schema validity & SHA-256-backed source passages (B1–B5 × 4 languages) | **160 / 160 (100%)** |
| Cross-language decision parity (`DE = FR = EN = IT`) | **120 / 120 (100%)** |
| Brand-name leaks / raw URL leaks in clinical & patient prose | **0 / 0** |
| Counter workflow efficiency (`Confirm all` + `All No` vs manual) | **4.4 vs 13.8 clicks (68.1% fewer clicks)** |

Export fresh benchmark reports anytime (see also historical live OCR run in [docs/live-benchmark.md](docs/live-benchmark.md)):

```bash
node scripts/benchmark.mjs --md --out docs/benchmark-report.md
node scripts/benchmark.mjs --json --out docs/benchmark-report.json
npm run benchmark:live
node scripts/benchmark.mjs --live --base http://127.0.0.1:3000 --lang fr --runs 10
```

### Automated test suite (18 files, 208 tests — zero real OpenAI calls)

- **API & OCR (`api.test.ts`, `visionEngine.test.ts`, `client-api.test.ts`):** Controlled vision responses, OpenAI/local endpoint & key validation, 2-digit birth-date inference, multi-page header merging, future `month_year` rejection, HTTP `422` review enforcement, request cancellation, and `Server-Timing`.
- **Clinical, cantonal & safety rules (`rules.test.ts`, `analysis.test.ts`, `evaluation.test.ts`, `analyse-contract.test.ts`, `evidence-pack.test.ts`, `sources.test.ts`, `gpt-evaluation.test.ts`):** All 26 cantons, B1–B5 real-vs-mock parity, `3+1`/`2+1` DTP schedules, superseded partial doses, `PCV20`/`PCV21`, `MEN_C`/`Trumenba`, excipient contraindications, incomplete catch-up `due_now` mapping, 4-language parity, localized Official Sources & de-columnized excerpts, RFC 5545 `.ics` export, and Responses API editorial immutability.
- **UI, camera capture, clinical UX & responsiveness (`app.test.tsx`, `camera.test.tsx`, `analysis-flow.test.tsx`, `insurance-display.test.tsx`, `coadministration.test.tsx`, `i18n.test.ts`, `responsive.test.tsx`, `benchmark.test.ts`):** Cross-device `getUserMedia` camera capture, multi-page/retake/switch flows, track & blob URL cleanup, mobile native fallback, bidirectional booklet highlight/zoom (including clipped hover reset), contextual triage filtering & ordering, inline `VerdictDashboard` follow-up resolution, 3-state OKP coverage badges, balanced `MasonryGrid` Patient Mode, printable `CoadministrationTable`, localized PDF titles, and mobile/tablet/desktop adaptation (`375px` / `768px` / `1024px` / `1440px`).

---

## Codebase Architecture Map

```text
.
├── app/                   # Next.js App Router pages, layout, global CSS, and /api/v1/* routes
├── consultation.ts        # Top-level evaluation orchestrator (computeAnalysis + optional wording)
├── docs/                  # README banner and verified benchmark reports
├── GSK_Data_Pack/         # Frozen 2026-12-02 Swiss official documents, cantonal table & booklets
├── public/booklets/       # Fictional sample booklet spreads served for sample mode
├── scripts/               # Evidence corpus verifier/generator & 5-pillar benchmark CLI
├── src/
│   ├── components/        # React UI workspace, masonry grid, co-administration table & Radix UI
│   ├── data/              # Checked-in cantonal JSON & verified PDF text corpus
│   ├── lib/               # Shared pure domain logic (rules, dates, postcodes, i18n, ICS, sources)
│   ├── mocks/             # Prepared sample sessions & legacy parity fixtures
│   ├── server/            # Deterministic rules engine, evidence loader, OCR wiring & benchmark
│   ├── state/             # In-memory React session store (useSessionStore.tsx)
│   ├── test/              # 18 Vitest suites (208 automated tests)
│   └── types/             # Request contract (contract.ts) & strict API response (analysis.ts)
├── test-api.mjs           # Production HTTP smoke test uploading B1–B5
└── vision_ocr/            # Vision OCR HTTP client, schemas & vaccine/date normalizer
```

| Path | Role |
| --- | --- |
| `app/layout.tsx`, `app/globals.css` | Root Next.js layout, mobile `Viewport` export, theme tokens, cursor/touch ergonomics, and A4 print CSS. |
| `app/api/v1/{extract,evaluate,health}/route.ts` | Stateless API route handlers (`Cache-Control: no-store`, `Server-Timing`, request size/time limits). |
| `consultation.ts` | Top-level server orchestrator connecting `computeAnalysis` and optional `gpt-evaluation`. |
| `src/types/contract.ts`, `src/types/analysis.ts`, `src/lib/analysis-schema.ts` | Request/session types (`VaccineSessionPayload`), public response types (`AnalysisResponse`), and strict Zod response validator. |
| `src/state/useSessionStore.tsx` | In-memory React session store (`payload`, `evaluation`, `answerFollowUp`, `importBooklet`, hover/selection sync, cancellation). |
| `src/lib/triageRules.ts` | Shared source of truth for cantonal safety profiles (`NO_PREGNANCY`, `NO_IMMUNODEFICIENCY`, `NO_AUTOIMMUNE`, `WITHOUT_PARTICULAR_RISK`), `PREGNANCY_MAX_AGE = 55`, contextual question visibility, and counter-conversation ordering. |
| `src/lib/dates.ts` | Swiss `dd.mm.yyyy` / `mm.yyyy` parsing, normalization, and 5-tier two-digit year inference with confidence capping. |
| `src/lib/swissPostcodes.ts` | Nationwide 4-digit Swiss postal code (`1000`–`9658`) to 26-canton mapper (excluding FL and foreign enclaves). |
| `src/lib/vaccineMap.ts`, `vision_ocr/normalizer.ts` | Brand/generic Swiss vaccine normalization, canonical antigen mapping, and valid antigen-picker options. |
| `src/lib/clinicalNotes.ts`, `src/lib/excipients.ts` | Uncertain/negative note patterns, `OTHER` non-evaluated vaccine rules, and vaccine-specific Swiss SmPC excipient screening. |
| `src/lib/review.ts` | Review validation, `confirmAllEntries`, `toWirePayload` sanitization, inferred `HistoryStatus`, and localized booklet gap details (`getHistoryStatusDetails`). |
| `src/lib/analysis-core.ts`, `src/lib/analysis-copy.ts` | Shared deterministic `AnalysisResponse` assembler, shared `ANALYSIS_STATUS_PRIORITY`, granular 5-state status resolver (`resolveGranularStatus`), `next_due_label` formatting, and plain-language patient explanations. |
| `src/lib/coadministration.ts`, `src/components/CoadministrationTable.tsx` | Pairwise non-live vaccine co-administration guidance (BAG `D01 §5a p.43`, RSV Bulletin `D05 p.7`) and responsive printable table. |
| `src/lib/calendarReminder.ts` | Client-side RFC 5545 `.ics` generator (UTF-8 75-octet folding, all-day `DTEND` rollover, 14-day `VALARM`, zero PII). |
| `src/lib/sourceLinks.ts`, `src/lib/sourceDisplay.ts`, `src/lib/cantonalTextL10n.ts` | Compact localized source links, structured cantonal rule formatting, 4-language localization, and two-column PDF excerpt de-columnizer. |
| `src/lib/i18n.ts` | Complete `DE` / `FR` / `EN` / `IT` UI dictionaries (`DICTS`), `VACCINE_NAMES`, `STATUS_LABELS`, `colonFor`, and `fmt` interpolation. |
| `src/server/rules.ts`, `src/server/rules-clinical.ts`, `src/server/rules-copy.ts` | Deterministic Swiss vaccination plan (2026), KLV Art. 12a (2027), cantonal permission engine, and ordered `pending_follow_up_questions`. |
| `src/server/evidence-pack.ts`, `src/server/rules-manifest.ts`, `src/server/sources.ts` | Runtime workbook loader, SHA-256 PDF provenance verifier, and pinned approved source hashes. |
| `src/server/booklet-session.ts`, `vision_ocr/` | Vision OCR HTTP client, prompt/schema, multi-page header merging, per-cell `field_regions`, and cover bounding-box normalization. |
| `src/server/gpt-evaluation.ts` | Optional OpenAI Responses API Structured Output selector strictly constrained to pre-approved wording choices. |
| `src/server/benchmark.ts`, `scripts/benchmark.mjs` | 5-pillar offline & live benchmark runner with console, Markdown, and JSON reporting. |
| `src/components/MasonryGrid.tsx` | Adaptive two-column masonry layout supporting both row-first mode (`VerdictDashboard`) and height-balanced shortest-column mode (`PatientExplainer`). |

---

## CASE Coverage

- **[What you build](CASE_swiss_pharmacy_vaccination_challenge.md#what-you-build-all-three-parts-are-mandatory-for-every-team):** Counter assistant with contextual triage and inline follow-ups, printable Patient Mode with `.ics` reminders and co-administration planning, and interactive booklet OCR with pharmacist review.
- **[Must-have requirements](CASE_swiss_pharmacy_vaccination_challenge.md#must-have-requirements):** Deterministic assessment across all 6 core vaccines (+ meningococcal & RSV), explicit “I don't know” abstention with exact source locators, transparent dose-calculation traces, strict neutrality, zero data storage, and full `DE` / `FR` / `EN` / `IT` parity.
- **[Speed & live pitch](CASE_swiss_pharmacy_vaccination_challenge.md#pitch):** Deterministic evaluation runs in ~41 ms median latency (100% under the 30-second target); `/api/v1/*` exposes `Server-Timing` across upload preprocessing, OCR, and evaluation for live counter verification.

---

## Maintaining the Frozen Sources

> [!TIP]
> Production builds do **not** require Poppler (`pdftotext`) because the verified PDF text corpus (`src/data/gsk_pdf_pages.json`) is checked in. Runtime reads `02_Cantonal_table.xlsx` and `04_Sources_metadata.xlsx` and verifies hashes against `01_Official_documents`.

```bash
npm run evidence:check
npm run evidence:generate
```

Running `evidence:generate` requires `pdftotext` (Poppler). After replacing any official document, review the extracted pages and deterministic rules before updating the pinned hashes in [rules-manifest.ts](src/server/rules-manifest.ts) (which is intentionally never auto-updated). Unreviewed revisions fail closed to `info_missing`.
