# Trusted Vaccine Navigator (`Amazon.ia`)

Pharmacy-counter decision support for Swiss pharmacists (**GSK × START Hack League Zurich 2026**). A pharmacist uploads or photographs a patient's paper vaccination booklet, reviews extracted entries with bounding-box highlighting, completes tri-state clinical triage, and receives per-vaccine clinical, cantonal-legal, and OKP reimbursement verdicts alongside a brand-neutral plain-language Patient Mode (`DE` / `FR` / `EN` / `IT`).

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

1. For live OCR, confirm that the pages contain only fictional data and upload pages from `GSK_Data_Pack/03_Vaccination_booklets`, or photograph a printed sample when using local OCR. Local OCR accepts JPEG and PNG files; OpenAI accepts the 12 original JPEGs only. For temporary UI/UX testing without calling the backend, use **Read a sample booklet (mock)** directly from the start screen to load prepared local mock data and run the mock evaluation engine. To proceed without photos, use the single **Enter manually** button: leaving the list empty evaluates as **No booklet (unknown history)** (`unknown_no_booklet`), while adding doses via **+ Add dose** evaluates as **Entered manually** (`manual_entry`).
2. **Review patient data & vaccinations:** Compare the extracted rows with the side-by-side booklet viewer. The right panel shows only the patient fields and the unified vaccinations table card with an integrated bottom bar displaying any review blockers (e.g., *Before analysing: confirm or ignore X flagged rows*) alongside the **Next** button. Clicking a patient field or table row pans and zooms the booklet image to its bounding box; conversely, hovering any mapped booklet region (including unhighlighted fields and rows as well as orange `needs_review`, green `verified`, red `unverifiable`, and blue active overlays) previews it in blue on both panels, and clicking it pans and zooms the booklet to show the entirety of the region while highlighting and scrolling to the corresponding textbox or vaccine row on the right panel. Clicking outside selectable items (or clicking **Confirm all**, resetting the view, switching pages, or pressing `Escape`) clears active highlights on both panels so the image never shows an orphaned highlight. Correct, confirm (individually or via **Confirm all** for both patient fields and vaccinations), or ignore marked entries, then click **Next**.
3. **Canton, quick triage & vaccines to check:** On the triage step (with **Back to patient & vaccines** to return to the extraction screen), select the **pharmacy's** canton—when the dropdown selects the inferred 📍 postcode suggestion (or hovers the 📍 option in the list), it highlights and pans/zooms to the postcode region (`inferred_canton_region`) on the booklet strictly one-way (clicking or hovering that area on the booklet image never selects the canton dropdown). Complete the clinical triage (all clinical questions default to **Not asked**, with **All Not asked** and **All No** bulk shortcuts). Under **Vaccines to check**, all eight vaccines start selected by default and every vaccine can be freely toggled individually (at least one vaccine must be selected to run the evaluation; the engine evaluates only the selected subset).
4. **Evaluation & patient summary:** Click **Analyse**. The engine automatically infers and reports the booklet status (`from_booklet` — **Full booklet**, `partial_booklet` — **Missing information from booklet**, `manual_entry` — **Entered manually**, or `unknown_no_booklet` — **No booklet (unknown history)**) from the uploaded pages, confirmed entries, ignored rows, and date precision. Use **Back to triage** to adjust triage answers or selected vaccines, open the calculation and source panels, or select **Show to patient** for a printable summary. The single `DE` / `FR` / `EN` / `IT` language selector in the top header controls the interface, the patient report, and the printed summary dynamically without any separate patient-language setting.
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

Each recognized vaccine row exposes only its possible antigens in the antigen picker. Individual confirmation and **Confirm all** are blocked when the vaccine is unknown, the antigen set is empty, an antigen is outside the possible set, or the complete expected set is not present. Unknown labels remain editable for pharmacist correction but cannot be confirmed. The B3 regression tests specifically cover missing or incorrectly added IPV and the distinction between `T` and `IPV`.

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
npm run build
```

The automated suite covers the real route handlers with controlled vision responses, the OpenAI payload, the original-image restriction, bidirectional booklet-to-panel highlight selection and fit-to-region zoom, one-way postcode region highlighting from the inferred 📍 canton dropdown, Swiss date normalization (`dd.mm.yyyy` / `mm.yyyy`) and two-digit year inference with confidence capping (including live birth-date re-inference and fail-closed ambiguity/out-of-range checks), free selection of any vaccine subset (1–8 vaccines), bulk confirmation and triage shortcuts, automatic booklet status inference, unified header language switching and localized printing, the local mock sample flow, the Responses SDK with controlled HTTP replies, exact JSON shape, immutable decisions, mandatory medical referral, incomplete dates, all 26 canton filters, source integrity, cancellation, and UI review → Next → triage → Analyse → cards → Patient Mode. Provider accuracy and latency require a separately configured live service; automated tests make no real OpenAI calls.

## CASE coverage

- [What you build](CASE_swiss_pharmacy_vaccination_challenge.md#what-you-build-all-three-parts-are-mandatory-for-every-team): counter assistant, printable patient explanation, and booklet extraction with pharmacist review.
- [Must-have requirements](CASE_swiss_pharmacy_vaccination_challenge.md#must-have-requirements): deterministic assessment for all six core vaccines, explicit uncertainty with verification sources, dose calculations for dT/dTpa and FSME, and German and French output. English and Italian are also available.
- [Speed and live pitch](CASE_swiss_pharmacy_vaccination_challenge.md#pitch): the API exposes upload and preprocessing, OCR, and evaluation timing. Validate the 30-second target and 1-minute limit with a real provider during a timed counter demonstration.

## Rules and privacy

- Clinical indications, canton permissions and OKP criteria are evaluated in TypeScript against the frozen sources. The age and vaccine status reference date is 5 December 2026. The pharmacy billing assessment concerns the changes effective 1 January 2027.
- The cantonal table covers 26 cantons and eight vaccines. The source panels keep exact original-language PDF excerpts (or a complete original page when an excerpt cannot be located) and selected-canton workbook cells. Source titles and `version_date` are taken from `04_Sources_metadata.xlsx`. Complex or unresolved conditions return an explicit verification state and a source to check.
- The browser keeps the session in memory and clears it on **New session**. The stateless API returns `Cache-Control: no-store`. The browser sends reviewed clinical text and triage to the local API, omitting image blobs and ignored row contents (passing only a boolean `has_ignored_entries` flag so ignoring a row marks the inferred booklet status incomplete). The deterministic engine does not interpret free-text medical notes: unresolved notes produce `info_missing` and a request to clarify them. Use only the supplied fictional records, including when entering data manually.

`src/lib/dates.ts` handles Swiss date parsing and two-digit year inference (`dd.mm.yy` and `mm.yy`, without inventing a day or month). `src/lib/review.ts` provides review blockers (including requiring at least one selected vaccine), bulk confirmation (`confirmAllEntries`), wire sanitization (`toWirePayload`, omitting images, ignored rows, and frontend-only `date_inferred_from` / `ocr_confidence`), and automatic booklet status inference (`inferHistoryStatus` / `isHistoryIncomplete`). `src/server/analysis.ts` assembles the public response for the requested vaccines (`1–8`). `src/server/rules.ts` and `src/server/rules-clinical.ts` calculate decisions, using the selected workbook rows. `src/server/evidence-pack.ts` reads the actual workbooks and verifies the PDF text corpus against the original files. `vision_ocr/` handles transcription. Request types remain in `src/types/contract.ts`; the public response is in `src/types/analysis.ts`, validated by `src/lib/analysis-schema.ts`.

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

All status values, dates, calculation facts, cantonal permissions, OKP flags and source metadata are calculated before any LLM call. Pregnancy, immunodeficiency, age below the applicable minimum, and unknown/incomplete history force `pharmacy_permission.status = "doctor_needed"`, even with a prescription. An explicit cantonal prohibition remains `not_allowed` unless a mandatory medical-referral condition takes precedence.

Missing dates, uncertain readings, source conflicts, missing/unreviewed rules and unresolved clinical notes produce `status = "info_missing"`, an explicit “Ich weiß es nicht” / “Je ne sais pas” (also EN/IT), and where to check. Dates are never inferred from a year-only reading. `next_dose_date` is an exact ISO date only when established; `Immediate` means a documented schedule is due now and does **not** grant pharmacy permission. Otherwise it is `null`.

The four-status contract has no separate `not_recommended` value: when the documented criteria establish that no dose is currently indicated, the response uses `up_to_date` and the action text explicitly explains the absence of indication; it does not assert undocumented doses. `insurance_okp_2027.covered_without_rx = false` means coverage **without a prescription is not confirmed**, not that all reimbursement is impossible. The text distinguishes the applicable case and future effective date.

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
