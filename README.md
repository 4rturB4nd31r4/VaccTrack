<img width="1775" height="433" alt="VaccTracker banner" src="https://github.com/user-attachments/assets/2a380505-813d-40ec-80e8-6bf2f97783f9" />

# VaccTracker — *On track with your health*

Pharmacy-counter decision support for Swiss pharmacists built by **Team Amazon.ia** (**GSK × START Hack League Zurich 2026**). A pharmacist uploads or photographs a patient's paper vaccination booklet, reviews extracted entries with bounding-box highlighting, completes tri-state clinical triage, and receives per-vaccine clinical, cantonal-legal, and OKP reimbursement verdicts alongside a brand-neutral plain-language Patient Mode (`DE` / `FR` / `EN` / `IT`). The application slogan **“On track with your health”** is intentionally preserved in English across every language.

## User journey

VaccTracker guides the pharmacist from reviewing a vaccination booklet to explaining the results to the patient. The workflow keeps the original records visible so the pharmacist can check the information before analysing it.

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

For each selected vaccine, the pharmacist can see whether a dose is indicated, when it may be due, and whether it can be administered in a pharmacy in the chosen canton. Coverage information and supporting sources help explain the result. When information is missing, the application highlights what needs clarification rather than presenting an unsupported conclusion.

The pharmacist can return to the records or triage, update the information and run the analysis again. The patient summary uses plain language in the selected language and can be printed or saved for the patient.

## Technical workflow

The Next.js application serves both the React interface and the API routes. The browser holds the active session in memory. The backend performs OCR orchestration, request validation, evidence loading and deterministic evaluation; optional language assistance runs only after the decisions are complete.

### 1. OCR and review

Uploaded images are validated before transcription. The API normalizes dates and antigens while preserving confidence scores and image coordinates for review. Prepared samples and manual entry skip the OCR request.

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

After review and triage, **Analyse** submits the structured session without image blobs or ignored row contents. The backend loads the selected canton and vaccine rules, resolves source metadata and checks approved document revisions. It calculates clinical decisions, supported dates, pharmacy permissions and OKP coverage.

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

The evidence comes from `02_Cantonal_table.xlsx`, `04_Sources_metadata.xlsx` and verified excerpts from `01_Official_documents`. Missing evidence or unresolved information produces explicit uncertainty where a conclusion cannot be supported.

### 3. Wording and results

Optional ChatGPT assistance receives only approved wording alternatives in the selected language. Its output is validated before use. If the service fails or returns unsupported text, the API keeps the deterministic wording.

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

Language assistance is skipped in demo mode or without configuration. Responses use `Cache-Control: no-store`. Editing the session invalidates outdated results so the pharmacist can analyse the updated information.

### Data and responsibility boundaries

| Stage | Main implementation | Responsibility |
| --- | --- | --- |
| Session and navigation | [useSessionStore.tsx](src/state/useSessionStore.tsx), [api.ts](src/lib/api.ts) | Keep reviewed inputs in memory, submit requests, cancel outdated analyses and validate the response before displaying it. |
| OCR | [extract route](app/api/v1/extract/route.ts), [vision_ocr](vision_ocr/), [booklet-session.ts](src/server/booklet-session.ts) | Validate images, request transcription, normalize readings and preserve uncertainty and image coordinates for review. |
| Evaluation entry point | [evaluate route](app/api/v1/evaluate/route.ts), [consultation.ts](consultation.ts) | Validate the session and review state, sanitize inputs and orchestrate analysis followed by optional text assistance. |
| Evidence retrieval | [evidence-pack.ts](src/server/evidence-pack.ts), [rules-manifest.ts](src/server/rules-manifest.ts) | Filter `02_Cantonal_table.xlsx`, resolve `04_Sources_metadata.xlsx`, and verify the extracted PDF evidence against `01_Official_documents` and approved revisions. |
| Decision calculation | [analysis.ts](src/server/analysis.ts), [analysis-core.ts](src/lib/analysis-core.ts), [rules.ts](src/server/rules.ts), [rules-clinical.ts](src/server/rules-clinical.ts) | Apply implemented rules to the reviewed history and triage, keeping clinical indication, pharmacy permission and coverage separate. Attach calculations and exact source references. |
| Optional wording | [gpt-evaluation.ts](src/server/gpt-evaluation.ts) | Use Structured Outputs to select approved wording. Update only the decision headline, calculation text and patient explanation; preserve calculated facts. |
| Presentation | [VerdictDashboard.tsx](src/components/VerdictDashboard.tsx), [PatientExplainer.tsx](src/components/PatientExplainer.tsx) | Display one card per selected vaccine and a localized, printable patient summary. |

**The two model calls have different inputs and authority.** The vision provider receives booklet images for transcription. The optional editorial model receives approved wording alternatives, not the booklet images or the complete evidence pack. It cannot determine vaccine eligibility, calculate dose dates or change cantonal permissions.

**Failure handling preserves the distinction between errors and uncertainty.** Invalid requests or unresolved review blockers return an API error. A valid request with insufficient clinical information or missing approved evidence returns an explicit unknown decision where a conclusion cannot be supported. Editorial failures fall back to deterministic text. The application does not persist patient sessions to a database or write patient data to disk.

## Reference Dates & Scope

- **Fixed reference date ("today"):** `2026-12-05`
- **Official data freeze:** `2026-12-02` (`GSK_Data_Pack/`)
- **Vaccines evaluated (8):** `influenza`, `covid19`, `fsme`, `herpes_zoster`, `dt_dtpa`, `pneumococcal`, `meningococcal`, `rsv`
- **Additional booklet vaccines** (MMR, Hepatitis A/B, HPV, travel vaccines): extracted and displayed alongside the evaluated vaccines in a single unified vaccinations list.

## Local setup

Use Node.js 22 or later. Install dependencies with the frozen lockfile and start Next.js.

```bash
npm ci --legacy-peer-deps
npm run dev
```

Open [localhost:3000](http://localhost:3000). The default mode calls the local Next.js API. Manual entry and evaluation work without an OCR service.

For booklet reading, configure the official OpenAI Chat Completions API or a loopback vision endpoint in `.env.local`. For OpenAI, use a model with image inputs and Structured Outputs and supply your API key.

```dotenv
NEXT_PUBLIC_DEMO_MODE=false
VISION_OCR_API_URL=https://api.openai.com/v1/chat/completions
VISION_OCR_MODEL=gpt-5.6-sol
VISION_OCR_API_KEY=
```

With OpenAI, the server checks every image against the SHA-256 hashes of the original fictional JPEGs before sending a batch. Use these files externally only when the pack owner has authorized that use. For a local model, set `VISION_OCR_API_URL=http://127.0.0.1:8080/v1/chat/completions`, set the local model ID and leave the key blank if the service requires no authentication. Local OCR also supports photos of the fictional pages with explicit confirmation. Requests include `store: false`.

1. For live OCR, confirm that the pages contain only fictional data and upload pages from `GSK_Data_Pack/03_Vaccination_booklets`, or photograph a printed sample when using local OCR. Local OCR accepts JPEG and PNG files; OpenAI accepts the 12 original JPEGs only. To test the workflow without OCR, use **Read a sample booklet** directly from the start screen to load prepared fictional booklet extraction fixtures and evaluate them through the real deterministic `POST /api/v1/evaluate` endpoint. To proceed without photos, use the single **Enter manually** button: leaving the list empty evaluates as **No booklet (unknown history)** (`unknown_no_booklet`), while adding doses via **+ Add dose** evaluates as **Entered manually** (`manual_entry`).
2. **Review patient data & vaccinations:** Compare the extracted rows with the side-by-side booklet viewer (once booklet pages are uploaded, the fictional-data confirmation checkbox is not repeated below the page thumbnails). The right panel shows only the patient fields and the unified vaccinations table card with an integrated bottom bar displaying any review blockers alongside **Confirm all** (confirming all valid patient fields and vaccinations in one step once no critical mistakes remain, while keeping **+ Add dose** scoped to the vaccinations header) and **Next**. Newly added manual rows via **+ Add dose** start as neutral drafts with date/vaccine placeholders (never flagged red, `illegible`, or antigen-mismatched while empty); **+ Add dose** stays disabled until the active manual row has both a valid date and vaccine (or is deleted) to prevent multiple blank entries, and any untouched empty manual rows are automatically discarded when uploading booklet photos via **+ Add page**. Each vaccination row exposes an **Edit antigens** picker constrained to the vaccine's valid antigen set. Rows with red validation errors (such as typed `illegible` / `unverifiable` dates like `19/1.16` or missing OCR date/vaccine text), unverifiable missing birth dates, antigen mismatches (such as `Boostrix® dTpa` carrying `IPV`, missing expected antigens, or unrecognized labels), and malformed **Allergies** or **Remarks** entries (anything other than a clean comma-separated list of items—for example `"Penicillin?"`, semicolons, or stray punctuation) cannot be confirmed individually or via **Confirm all** and block **Next** (and `POST /api/v1/evaluate` with HTTP `422`) until corrected or, for vaccination rows, explicitly ignored. Clean partial dates (such as year-only `1968` or month/year `06.2004`) stay confirmable `needs_review` entries rather than being downgraded to `illegible`, and Swiss vaccine stickers carrying brand + composition/subtitle lines (e.g., `Boostrix® dTpa`, `Revaxis® dT-IPV`, `Efluelda® Grippe Hochdosis`, `Shingrix® Zona (Herpès zoster)`, `Pneumovax® 23 Pneumokokken PPV23`) normalize directly to their canonical antigens without spurious review flags or implicit `IPV` addition (while uncertain labels containing `?`, `…`, or `[illegible]` fail closed). Clicking a patient field or table row pans and zooms the booklet image to its bounding box (and highlights the focused `date` or `vaccine` cell inside the row via `field_regions`; header cover regions normalize collapsed Allergies/Remarks text boxes to the full printed rectangles and derive an empty sibling box when omitted by Vision OCR). Hovering any patient field or vaccination row on another page automatically switches the booklet viewer to that item's page and previews its region in blue (resetting zoom cleanly when switching pages via hover, and automatically resetting zoom back to the full page if hovering a right-panel item whose region is clipped or off-screen inside a zoomed viewport); conversely, hovering any mapped booklet region (including unhighlighted fields and rows as well as orange `needs_review`, green `verified`, red `unverifiable`, and blue active overlays) previews it in blue on both panels, and moving the pointer off the box immediately clears the preview without sticky hover highlights. Clicking anywhere on a patient field card (Date of birth, Allergies, Remarks) or booklet region pans and zooms the booklet to show the entirety of the region while highlighting and scrolling to the corresponding textbox or vaccine row on the right panel. Clicking outside selectable items (or clicking **Confirm reading** / **Confirm all**, resetting the view, switching pages, or pressing `Escape`) clears active highlights on both panels so the image never shows an orphaned highlight. All interactive controls—including dropdown items (`CommandItem`, `DropdownMenuItem`), buttons, checkboxes and their labels, tooltip badges (`cursor-help`), disabled controls (`cursor-not-allowed`), and the pannable booklet canvas (`cursor-grab` / `cursor-grabbing`)—expose explicit pointer feedback. Correct, confirm (individually or via **Confirm all** for both valid patient fields and vaccinations), or ignore marked entries, then click **Next**.
3. **Canton, vaccines to check & contextual quick triage:** On the triage step (with **Back to patient & vaccines** to return to the extraction screen), the **pharmacy's** canton is automatically pre-selected when live OCR (or a sample booklet) identifies a valid Swiss postcode on the cover (marked with 📍 as a postcode suggestion so the pharmacist can change it if needed). When the dropdown selects the inferred 📍 postcode suggestion and is hovered (without needing to click) or clicked—or when hovering the 📍 option inside the open dropdown list—it automatically switches the booklet viewer to the cover page and highlights (and on click pans/zooms to) the postcode + locality region (`inferred_canton_region`) strictly one-way (clicking or hovering that area on the booklet image never selects the canton dropdown). Under **Vaccines to check**, all eight vaccines start selected by default and every vaccine can be freely toggled individually (at least one vaccine must be selected to run the evaluation; the engine evaluates only the selected subset). Directly beneath, **Quick triage** uses shared rules (`src/lib/triageRules.ts`, aligned with `src/server/rules.ts`) to hide non-applicable questions—hiding **Pregnant?** above age 55 (unless explicitly answered **Yes**, and treating unanswered pregnancy above age 55 as non-applicable in the engine so seniors are never blocked), **Autoimmune disease?** in verified cantons whose general conditions do not exclude autoimmune disease (`BL`, `BS`, `GE`, `TG`, `TI`), **Lives in or visits a tick (TBE) area?** unless `fsme` is selected, **Confirmed COVID-19 infection in the last 6 months?** unless `covid19` is selected, and **Close contact with an infant under 6 months?** unless `dt_dtpa` is selected—while showing a count of hidden questions. Remaining questions are grouped in counter-conversation order: **(1) Safety & contraindications** → **(2) Vaccine-specific questions** (with chronic risk-condition chips) → **(3) Prescription**. Visible tri-state clinical questions default to **Not asked**, with **All Not asked** and **All No** bulk shortcuts scoped strictly to visible questions (so enabling another vaccine later never silently inherits an unasked **No**), and prescription defaults to **No**.
4. **Evaluation & patient summary:** Click **Analyse**. The engine automatically infers and reports the booklet status (`from_booklet` — **Full booklet**, `partial_booklet` — **Missing information from booklet**, `manual_entry` — **Entered manually**, or `unknown_no_booklet` — **No booklet (unknown history)**) from the uploaded pages, confirmed entries, ignored rows, and date precision, and lists the exact actionable gaps (`getHistoryStatusDetails`) inside the banner—identifying specific ignored rows, incomplete/partial-date entries, unrecognized vaccines, unverified self-reported/copied notes (localized across `DE`/`FR`/`EN`/`IT` without double parentheses and with singular/plural labels), unclear page warnings, and patient Allergies/Remarks notes requiring clarification. Whenever one or more vaccines are **Information missing** because of unanswered triage questions, an inline **Questions that change the result** card appears directly above the verdict cards showing only those blocking questions (`pending_follow_up_questions` from `src/server/rules.ts`), their affected vaccine tags, and inline **No / Yes** toggles that re-evaluate immediately in place (`answerFollowUp`) without returning to the triage screen. Verdict cards render in a responsive two-column row-first masonry layout (`src/components/MasonryGrid.tsx`) so each card adapts vertically to its own content without blank internal voids or column jumping when collapsible drawers open. Every card shows status icon and granular clinical status badge (**Up to date**, **Not indicated**, **Booster due**, **Catch-up needed**, or **Information missing**, resolved deterministically via `resolveGranularStatus` without altering the strict wire API contract), accent **Next due** date chip, concise clinical prose with compact clickable reference links (never raw percent-encoded URLs), pharmacy permission panel, three-state OKP 2027 coverage badge (**Covered without Rx · OKP 2027**, **Not covered · OKP 2027**, or **Coverage to confirm · OKP 2027**), **Show calculation** drawer (numbered brand-neutral calculation steps for every decided vaccine, or an explicit explanation when calculation is withheld due to missing data), and **Official sources** (localized Swiss document titles, version dates, original-language badges, concise localized takeaways in `DE`/`FR`/`EN`/`IT`, distinct localized **Cantonal Vaccine Rule** and **Cantonal General Conditions** cards with fully localized status/conditions/notes/links via `src/lib/sourceDisplay.ts` and `src/lib/cantonalTextL10n.ts`, and expandable de-columnized verbatim original excerpts). Use **Back to triage** to adjust triage answers or selected vaccines, or select **Show to patient** for a printable A4 patient summary featuring status overview badges, height-balanced two-column masonry vaccine cards (`MasonryGrid` with priority ordering: action needed → clarify → up to date / upcoming → not needed now, eliminating mid-grid vertical gaps while letting every card size naturally to its content, with print-visible icons, granular status pills including **Not needed now** without irrelevant coverage pills, explicit **Self-pay** wording and badge for non-OKP vaccines such as adult RSV, single non-duplicated source references on `unknown` cards, and privacy-safe client-side `.ics` calendar reminders with a 14-day advance alert for every scheduled future dose via `src/lib/calendarReminder.ts`), a cohesive rounded printable **Planning vaccines together** co-administration table with semantic status pills (`src/components/CoadministrationTable.tsx`), and a patient-appropriate footer, and automatic localized PDF/print filenames (`VaccTracker_Impfuebersicht_<CANTON>_<DATE>`, `VaccTracker_Resume_vaccinal_<CANTON>_<DATE>`, `VaccTracker_Summary_<CANTON>_<DATE>`, `VaccTracker_Riepilogo_vaccinale_<CANTON>_<DATE>`). The single `DE` / `FR` / `EN` / `IT` language selector in the top header controls the interface, the patient report, and the printed summary dynamically without any separate patient-language setting. Clicking **New session** in the header opens a confirmation modal with explicit localized **Cancel** / **New session** actions.
5. For a production smoke test, start the built app from the repository root.

   ```bash
   npm run build && npm start -- --hostname 127.0.0.1
   ```

   In a second terminal, run `node test-api.mjs`. It uploads the original pages of B1–B5 and prints the extracted vaccine labels, dates, review flags, and timings. Run `LANGUAGE=fr node test-api.mjs` to repeat with French output. The script measures HTTP time and omits human review time.

Set `NEXT_PUBLIC_DEMO_MODE=true` and restart Next.js to use the five prepared fictional sessions. Evaluation still calls the same deterministic server engine, with no ChatGPT call. The legacy mock engine is retained only for its existing regression fixtures.

### Antigen normalization and confirmation safety

Vaccination labels are normalized without changing the original `vaccine_raw` transcription. The antigen codes are intentionally distinct:

- `d` = diphtheria
- `T` = tetanus
- `pa` = pertussis (whooping cough)
- `IPV` = inactivated poliovirus

The OCR normalizer uses `POLIO` for the same poliovirus antigen; `src/server/booklet-session.ts` converts it to `IPV` at the session boundary. Therefore `T` is never treated as polio, and `POLIO`/`IPV` are not an additional tetanus or diphtheria antigen.

The formulations remain separate: `dT` is diphtheria + tetanus, `dTpa` adds pertussis, `dT-IPV` adds polio, and `dTpa-IPV` contains all four. Compound OCR labels such as `Boostrix® dTpa` are recognized as dTpa, while `Boostrix Polio`, `Boostrix IPV`, `dTpa-IPV`, `Revaxis dT-IPV`, and `dT-IPV` retain IPV. Plain `dTpa` never receives IPV implicitly.

Each recognized vaccine row exposes only its possible antigens in the antigen picker (`MenC` / `Menjugate` / `NeisVac-C` / `Meningitec` map strictly to `MEN_C`, never `MEN_ACWY`). Readable non-evaluated vaccines (such as travel vaccines like `Stamaril` or `Rabipur`) can be explicitly marked **Other (not evaluated)** (`OTHER`) via the one-click **Other vaccine** button or the antigen picker and confirmed without degrading the booklet status or tainting the eight core vaccines. Individual confirmation and **Confirm all** remain blocked when a recognized vaccine has missing or extra antigens (such as `Boostrix® dTpa` with `IPV`), when an unrecognized vaccine has not been marked **Other**, or when a label contains uncertainty markers (`?`, `…`, `[illegible]`). The B3 regression tests specifically cover missing or incorrectly added IPV and the distinction between `T` and `IPV`.

## API and verification

| Endpoint | Contract |
| --- | --- |
| `POST /api/v1/extract` | Multipart `images` (1–6), `pharmacy_canton` (may be empty), `app_language`, `fictional_data_confirmed=true`. Returns a `VaccineSessionPayload` with page dimensions, review flags and locations when available. |
| `POST /api/v1/evaluate` | Validated `VaccineSessionPayload` (with optional `has_ignored_entries`, `extraction_warnings`, and `extraction_warning_codes` metadata; no manual `history_status` or `patient_language` fields). Returns the exact `AnalysisResponse`: `language`, `patient_summary` and `vaccines`. Each vaccine has separate clinical and pharmacy decisions, OKP 2027 coverage, calculation steps, exact source excerpts and its patient explanation. |
| `GET /api/v1/health` | Reports the frozen data date, `ocr_configured`, `evaluation_engine: "deterministic"` and `editorial_configured`. |
| `POST /api/validate`, `POST /api/complete` | Retired. Return HTTP 410 and direct callers to the versioned API. |

Extraction has a 25-second provider deadline and a 27-second API deadline. Both API steps report server duration in `Server-Timing`. Model speed, upload time and human review determine the elapsed time at the pharmacy counter.

```bash
npm test
npm run typecheck
npm run lint
npm run benchmark
npm run build
```

### Benchmark & presentation metrics testbench

Run the built-in 5-pillar testbench (`src/server/benchmark.ts` + `scripts/benchmark.mjs`) to generate verifiable presentation numbers (Markdown or JSON):

```bash
# Offline 5-pillar benchmark (latency p50/p95/max, 208 cantonal cells, 40 booklet parity checks,
# 14 high-risk safety edge cases, postcode/vaccine/date probes, brand/URL/4-language parity audit, workflow clicks)
npm run benchmark

# Export a Markdown or JSON report to disk
node scripts/benchmark.mjs --md --out benchmark-report.md
node scripts/benchmark.mjs --json --out benchmark-report.json

# Live end-to-end HTTP + Vision OCR benchmark (requires a running server with OCR configured)
npm run benchmark:live
node scripts/benchmark.mjs --live --base http://127.0.0.1:3000 --lang fr --runs 10
```

The automated suite covers the real route handlers with controlled vision responses, the OpenAI payload, the original-image restriction, OCR two-digit birth-date inference (`30.09.07` → `2007-09-30`), multi-page header merging (comma-joined Allergies/Remarks with non-zero confidence), future `month_year` rejection (`01.2027` → `illegible`), full 26-canton Swiss postal code lookup (excluding Liechtenstein and foreign enclaves) with canton auto-selection, cover/postcode region normalization and per-cell `field_regions` highlighting (`date` / `vaccine`), strict antigen normalization and confirmation safety (compound labels, `T`/`IPV` separation, `MenC` → `MEN_C`, **Other / non-evaluated** travel-vaccine confirmation, uncertainty rejection, antigen picker popover, and HTTP `422` enforcement on mismatches), strict review validation blocking **Confirm**, **Confirm all**, **Next**, and `/api/v1/evaluate` on illegible rows and malformed Allergies/Remarks (enforcing comma-separated lists), neutral manual-draft UX and empty-row cleanup on photo upload, bidirectional booklet-to-panel highlight selection (with non-sticky hover/confirm behavior and hover-driven automatic page switching across vaccination rows, patient fields, and both closed and open inferred 📍 canton dropdown states) and fit-to-region zoom, one-way postcode region highlighting from the inferred 📍 canton dropdown, localized/deduplicated Official Sources formatting with structured cantonal rule fields and de-columnized two-column BAG PDF excerpts, granular 5-state clinical status badge resolution (`Up to date`, `Not indicated` / `Not needed now`, `Booster due`, `Catch-up needed`, `Information missing`), RFC 5545 client-side `.ics` calendar reminder generation (date rollover, UTF-8 75-octet line folding, zero PII, single & combined downloads), Swiss date normalization (`dd.mm.yyyy` / `mm.yyyy`, including OCR spacing around dots) and two-digit year inference with confidence capping (including live birth-date re-inference and fail-closed ambiguity/out-of-range checks), free selection of any vaccine subset (1–8 vaccines), bulk confirmation and triage shortcuts (including the 6-month COVID-19 infection question), mock-vs-real evaluation parity across all five booklets (`B1`–`B5`), localized `next_due_label` values (`dd.mm.yyyy` and localized `Immediate`/`To be confirmed`/`None` across DE/FR/EN/IT), vaccine-specific excipient contraindications (egg protein, PEG/polysorbate, neomycin/kanamycin/polymyxin, formaldehyde, latex, aluminium) routing only affected vaccines to medical assessment, simplified plain-language patient explanations, full calculation traces on all decided vaccines and compact localized reference links with zero raw URLs in prose, historic classic/accelerated `3+1` and post-2019 `2+1` DTP schedules (plus fail-closed interval checks and interval-invariant evaluation of confirmed superseded `year_only` DTP doses), `PCV20`/`PCV21` (`>= 18` vs `< 18` doctor referral), `MEN_C`/`MENINGOCOCCAL_C` and `Trumenba` 6-month MenB intervals (rejecting mixed `Bexsero` + `Trumenba`), negative/confirmed/uncertain patient notes and confirmed extra unmapped vaccines, automatic booklet status inference with localized actionable gap details (singular/plural grammar, outer-parenthesis cleanup preventing double parentheses such as `((recopié))`, and localized standard booklet caveat notes and generic vaccine descriptors across DE/FR/EN/IT), unified header language switching and localized printing, sample booklet evaluation via `POST /api/v1/evaluate`, the Responses SDK with controlled HTTP replies, exact JSON shape, immutable decisions, mandatory medical referral, incomplete dates, all 26 canton filters, source integrity, cancellation, and UI review → Next → triage → Analyse → adaptive masonry cards → Patient Mode. Provider accuracy and latency require a separately configured live service; automated tests make no real OpenAI calls.

## CASE coverage

- [What you build](CASE_swiss_pharmacy_vaccination_challenge.md#what-you-build-all-three-parts-are-mandatory-for-every-team): counter assistant, printable patient explanation, and booklet extraction with pharmacist review.
- [Must-have requirements](CASE_swiss_pharmacy_vaccination_challenge.md#must-have-requirements): deterministic assessment for all six core vaccines, explicit uncertainty with verification sources, dose calculations for dT/dTpa and FSME, and German and French output. English and Italian are also available.
- [Speed and live pitch](CASE_swiss_pharmacy_vaccination_challenge.md#pitch): the API exposes upload and preprocessing, OCR, and evaluation timing. Validate the 30-second target and 1-minute limit with a real provider during a timed counter demonstration.

## Rules and privacy

- Clinical indications, canton permissions and OKP criteria are evaluated in TypeScript against the frozen sources. The age and vaccine status reference date is 5 December 2026. The pharmacy billing assessment concerns the changes effective 1 January 2027.
- The cantonal table covers 26 cantons and eight vaccines. The source panels keep exact original-language PDF excerpts (or a complete original page when an excerpt cannot be located) and selected-canton workbook cells. Source titles and `version_date` are taken from `04_Sources_metadata.xlsx`. Complex or unresolved conditions return an explicit verification state and a source to check.
- The browser keeps the session in memory and clears it on **New session**. The stateless API returns `Cache-Control: no-store`. The browser sends reviewed clinical text and triage to the local API, omitting image blobs and ignored row contents (passing only a boolean `has_ignored_entries` flag so ignoring a row marks the inferred booklet status incomplete). The deterministic engine does not interpret free-text medical notes: unresolved notes produce `info_missing` and a request to clarify them. Use only the supplied fictional records, including when entering data manually.

`src/lib/dates.ts` handles Swiss date parsing (including optional OCR spacing around dots) and two-digit year inference (`dd.mm.yy` and `mm.yy`, without inventing a day or month). `src/lib/swissPostcodes.ts` resolves 4-digit Swiss postal codes (`1000`–`9658`) across all 26 cantons (excluding Liechtenstein and foreign enclaves) for cover postcode canton suggestions. `src/lib/excipients.ts` cross-checks confirmed patient allergies/remarks against Swiss SmPC excipient classes (egg protein, PEG/polysorbate, aminoglycosides/polymyxin, formaldehyde, latex, aluminium) per vaccine so only affected vaccines route to medical verification. `src/lib/clinicalNotes.ts` centralizes uncertain clinical note patterns, negative patient-note detection (`Keine bekannt`, `Aucune`, `RAS`, `None`, `Nessuna`), **Other / non-evaluated** (`OTHER`) vaccine checks, confirmed extra-row checks, and row-note uncertainty checks shared by the clinical rules, analysis core, and review helpers. `src/lib/review.ts` provides strict review validation (`isValidCommaList`, `canMarkAsOtherVaccine`, `isAntigenSelectionValid`, `isRowInvalid`, `isEmptyManualRow`, `isManualDraft`, `hasIncompleteManualRow`, `hasBlockingValidationError`, `canConfirmAllEntries`), review blockers (requiring valid comma-separated Allergies/Remarks, completed manual rows, valid antigen mappings or explicit `OTHER` selection, no un-ignored illegible/incomplete rows, and at least one selected vaccine), bulk confirmation (`confirmAllEntries`), wire sanitization (`toWirePayload`, omitting images, ignored rows, and frontend-only `date_inferred_from` / `ocr_confidence`), and automatic booklet status inference with localized concrete gap details (`inferHistoryStatus` / `isHistoryIncomplete` / `getHistoryStatusDetails`, `localizeBookletNote`, `localizeBookletVaccineLabel`). `src/lib/sourceLinks.ts` maps official Swiss URLs (BAG, KLV, pharmaSuisse, Swissmedicinfo, InfoVac, and cantonal portals) into compact localized reference labels so raw URLs never leak into card prose or overflow containers. `src/lib/sourceDisplay.ts` and `src/lib/cantonalTextL10n.ts` localize official document titles, version labels, rule takeaways, and all cantonal workbook fields (`Status`, `General conditions`, `Vaccine-specific note`, and embedded `Source` connectors) into DE/FR/EN/IT, split `T01` into distinct vaccine-rule and general-conditions cards with compact links, merge duplicate same-document citations, and de-columnize/reflow two-column `pdftotext -layout` excerpts for readable on-demand inspection while preserving the verbatim hash-verified API provenance untouched. `src/lib/calendarReminder.ts` generates RFC 5545-compliant, privacy-safe client-side `.ics` next-dose calendar reminders (with UTF-8 75-octet folding, exclusive all-day `DTEND` rollover, localized summaries/descriptions, 14-day `VALARM` triggers, and zero patient PII) for single or combined scheduled future doses. `src/lib/analysis-copy.ts` resolves granular 5-state clinical status badges (`resolveGranularStatus` / `granularStatusLabel`), formats localized `next_due_label` values (Swiss `dd.mm.yyyy` dates and localized immediate/confirm/none tags), and builds direct, plain-language patient explanations (including explicit self-pay notes for non-OKP vaccines and natural alternate editorial wordings that preserve excipient, coverage, and source facts via `src/server/gpt-evaluation.ts`). `src/lib/analysis-core.ts` provides the shared pure deterministic response assembler (`buildAnalysisResponse`) used by both `src/server/analysis.ts` (`computeAnalysis`, backed by hash-verified workbooks and PDF excerpts) and `src/mocks/mockEngine.ts` (`mockAnalysis`, matching the frozen cantonal matrix so deterministic tests and offline fixtures produce identical clinical, legal, OKP, excipient, calculation, and 4-language verdicts to live `POST /api/v1/evaluate`). `src/server/rules.ts` and `src/server/rules-clinical.ts` calculate decisions and brand-neutral calculation traces across all eight vaccines (validating classic and accelerated `3+1` infant DTP, `2+1` infant/adult catch-up DTP, interval-invariant evaluation of confirmed superseded historical `year_only`/`month_year` DTP doses, `PCV20`/`PCV21` age thresholds, `MEN_C`/`MENINGOCOCCAL_C`, and `Bexsero`/`Trumenba` MenB schedules). `src/server/booklet-session.ts` maps OCR results into a session (mapping standalone `MENINGOCOCCAL_C` to `MEN_C`), merges multi-page Allergies/Remarks with `, ` and non-zero confidence, rejects future `month_year` dates, pre-selects the inferred Swiss canton when `pharmacy_canton` is empty, wires explicit or proportionally derived per-cell `field_regions` (`date` / `vaccine`), and normalizes cover header bounding boxes (expanding narrow postcode/birth-date slivers and text-only Allergies/Remarks boxes to their printed rectangles and deriving an empty sibling box when omitted by Vision OCR). `src/server/benchmark.ts` and `scripts/benchmark.mjs` implement the 5-pillar offline and live benchmark testbench (deterministic `p50`/`p95`/`max` latency, 26 × 8 = 208 cantonal permission matrix, 40 real-vs-mock booklet verdicts, 14 safety edge cases, offline OCR/postcode/date probes, brand/URL/4-language parity & SHA-256 hash audit, counter workflow click efficiency, and optional `--live` HTTP `Server-Timing` + OCR precision/recall/F1/fail-closed scoring). `src/server/evidence-pack.ts` reads the actual workbooks and verifies the PDF text corpus against the original files. `vision_ocr/` handles transcription (with full-image normalized coordinate instructions, row and cell `date_region`/`vaccine_region` capture, two-digit birth-date year inference, and explicit cover-box/partial-date rules), preserves clean `year_only` / `month_year` dates as confirmable partial dates rather than `illegible`, normalizes Swiss brands and compound composition labels (aligned with `src/lib/vaccineMap.ts` and `rules-clinical.ts` while rejecting uncertain `?`/`…`/`[illegible]` strings), and resolves nationwide Swiss postal codes. `src/components/MasonryGrid.tsx` provides the adaptive-height two-column masonry layout used in `src/components/VerdictDashboard.tsx` and `src/components/PatientExplainer.tsx`. Request types remain in `src/types/contract.ts`; the public response is in `src/types/analysis.ts`, validated by `src/lib/analysis-schema.ts`.

Antigen normalization is implemented in `vision_ocr/normalizer.ts` and `src/lib/vaccineMap.ts`; confirmation compatibility is centralized in `src/lib/review.ts`. Regression coverage is in `src/test/api.test.ts`, `src/test/rules.test.ts`, and `src/test/app.test.tsx`.

### Swiss date normalization and two-digit year inference (`dd.mm.yyyy`, `dd.mm.yy`, `mm.yy`)

All parsed full dates (including single-digit day/month forms such as `14.6.2004`, `2.7.1990`, and `6.3.2000`) and month-year dates (`6.2004`) are normalized directly into canonical `dd.mm.yyyy` / `mm.yyyy` via `formatNormalizedDate` (`src/lib/dates.ts`) across OCR session wiring (`src/server/booklet-session.ts`), mock fixtures (`src/mocks/sampleResponses.ts`), and table edits (`src/components/ExtractionTable.tsx`), without tagging four-digit years as inferred.

Handwritten Swiss booklets also record two-digit years (e.g., `16.6.92`, `3.4.15`, `06.92`). These resolve deterministically through `parseRawDate` / `resolveTwoDigitYear`, normalize directly to `dd.mm.yyyy` (or `mm.yyyy`) inside the date input while preserving the original shorthand underneath alongside the `inferred` badge, and cap the displayed confidence percentage to reflect the inference certainty:

| Inference basis | Condition | Confidence cap | Behavior |
| --- | --- | --- | --- |
| `birth_date` | Patient date of birth is known and exactly one century falls in `[birth_date, reference_date]` | `92%` | Normalizes input to `dd.mm.yyyy` / `mm.yyyy`, shows original shorthand + localized `inferred` badge + tooltip, requires review on OCR/edit |
| `max_lifespan` | Date of birth unknown; exactly one century fits within the 122-year verified global maximum human lifespan `[reference_date - 122y, reference_date]` (e.g., `.92` → `1992`, `.02` → `2002`) | `85%` | Normalizes input to `dd.mm.yyyy` / `mm.yyyy`, shows original shorthand + localized `inferred` badge + tooltip |
| `rolling_century` | Date of birth unknown; two centuries fit within 122 years (e.g., `3.4.15` → `1915` vs `2015`); picks the unique match inside the 100-year rolling window `(reference_date - 100y, reference_date]` | `75%` | Normalizes input as an educated guess, shows original shorthand + localized `inferred` badge + verification tooltip |
| `ambiguous` | Centenarian lifetime spans two valid centuries (e.g., born `1920` with `3.4.22` → `1922` or `2022`) | `40%` | Fails closed as `illegible` / `unverifiable` (keeps raw input); prompts pharmacist to enter 4 digits |
| `out_of_range` | Neither century falls within `[birth_date, reference_date]` (e.g., `14.5.84` for a patient born in `1992`) | `30%` | Fails closed as `illegible` / `unverifiable` (keeps raw input); prompts pharmacist to enter 4 digits |

Invalid calendar dates (e.g., `31.02.92`, `29.2.93`) and smudged mixed-separator entries (e.g., `19/1.16`) remain plain `illegible`. Updating or clearing the patient's date of birth automatically re-infers all unconfirmed, non-ignored inferred rows from their preserved shorthand (`date_inferred_from`) and recalculates their confidence from `ocr_confidence` (or `100%` for manual rows). Explicitly typing a four-digit year clears `date_inferred_from` and removes the `inferred` badge.

## Deterministic analysis and language assistance

All status values (`ok`, `action_needed`, `unknown`), structured decisions (`due_now`, `scheduled_future`, `completed_no_booster`, `not_indicated`, `unknown_missing_data`), dates, calculation facts, cantonal permissions, OKP flags and source metadata are calculated before any LLM call. Pregnancy, immunodeficiency, and age below the applicable minimum force `pharmacy_permission.status = "doctor_needed"`, even with a prescription. An explicit cantonal prohibition remains `not_allowed` unless a mandatory medical-referral condition takes precedence.

Missing dates, uncertain readings, unverified or clinically uncertain notes (unverified allergies/remarks, uncertain wording such as `?`, `reaction`, `anaphylaxis`, copied entries such as `(recopié)`, or self-reports such as `lt. Pat.`), missing/unreviewed rules and unanswered clinical triage questions produce `status = "unknown"` (`decision.code = "unknown_missing_data"`), an explicit “Ich weiß es nicht.” / “Je ne sais pas.” (also EN/IT) citing a compact localized source title, `calculation = { available: false, steps: [] }`, and the official verification URL in `booklet_check_hint`. Negative patient notes (`Keine bekannt`, `Aucune`, `RAS`, `None`, `Nessuna`), pharmacist-confirmed non-uncertain patient notes (such as `"Penicillin"` after resolving `"Penicillin?"`), confirmed extra non-evaluated rows (`OTHER`), and pharmacist-confirmed administrative dose-sequence/booster annotations (`1re dose`, `1/2`, `Auffrischung`, `1.`, `2.`, `Pneumokokken PPV23`) do not force vaccines to `unknown`. When confirmed Allergies or Remarks match a vaccine-specific excipient class (e.g., egg protein for Influenza/TBE, PEG/polysorbate for COVID-19/Zoster/Pneumococcal/RSV, neomycin/kanamycin/polymyxin, formaldehyde, latex, or aluminium), only the affected vaccine(s) are routed to `doctor_needed` with an explicit excipient precaution while unaffected vaccines evaluate normally. Every decided vaccine (`status = "ok"` or `"action_needed"`) includes brand-neutral, localized calculation steps (`calculation.available = true`) across both mock and live API responses. Dates are never invented from a year-only reading; a confirmed historical `year_only`/`month_year` DTP dose superseded by later full-date boosters is accepted only when both its earliest (`YYYY-01-01`) and latest (`YYYY-12-31`) calendar bounds yield the exact same schedule verdict. `decision.next_due_date` is an exact ISO date only for `scheduled_future`; `decision.next_due_label` is localized to the active language (`Sofort` / `Immédiatement` / `Immediate` / `Subito`, `Zu klären` / `À confirmer` / `To be confirmed` / `Da confermare`, `Keine` / `Aucune` / `None` / `Nessuna`, or Swiss `dd.mm.yyyy` for scheduled dates). `patient_explainer` uses direct, plain-language sentences tailored to the patient in all four languages.

When documented criteria establish that no dose is currently indicated, the response uses `status = "ok"` with `decision.code = "not_indicated"` and explains the absence of indication without asserting undocumented doses. `insurance_okp_2027.covered_without_rx = false` means coverage **without a prescription is not confirmed**, not that all reimbursement is impossible. The text distinguishes the applicable case and future effective date.

Optional ChatGPT assistance uses the [Responses API with Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs), `store: false`, no tools, and no retries. Set server-only variables in `.env.local` (see `.env.example`):

```dotenv
OPENAI_API_KEY=
OPENAI_EVALUATION_MODEL=
```

Choose a model available to your account that supports Responses and Structured Outputs. The model receives only approved, already-localized wording alternatives for `action_summary`, `calculation.steps` and `patient_explainer`. Its schema contains no decision fields; returned prose must exactly match an approved alternative. This prevents changed intervals, diagnoses, brands or contradictory reassurance from entering through text. The server copies these three text fields explicitly and keeps all other data immutable. Missing configuration, refusal, invalid wording or service failure preserves the localized deterministic response. The optional language request has a 20-second deadline.

## Maintaining the frozen sources

The PDF corpus is checked in; production does not need Poppler. Runtime reads `02_Cantonal_table.xlsx` and `04_Sources_metadata.xlsx`, filters the selected canton, resolves source metadata, and verifies hashes of the corresponding PDFs in `01_Official_documents`. Images and presentation slides are not clinical rule sources.

```bash
npm run evidence:check
npm run evidence:generate
```

These maintenance commands require `pdftotext` (Poppler). After replacing a source, review the extraction, page selection and deterministic rules. `src/server/rules-manifest.ts` pins the source revisions approved for those rules and is intentionally **not** updated by the generator. New or missing revisions produce `info_missing` until the rules and manifest are reviewed together. No patient information is written to disk or persisted by the application.
