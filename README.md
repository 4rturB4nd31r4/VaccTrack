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

1. For live OCR, confirm that the pages contain only fictional data and upload pages from `GSK_Data_Pack/03_Vaccination_booklets`, or photograph a printed sample when using local OCR. Local OCR accepts JPEG and PNG files; OpenAI accepts the 12 original JPEGs only. For temporary UI/UX testing without calling the backend, use **Read a sample booklet (mock)** directly from the start screen to load prepared local mock data and run the mock evaluation engine.
2. Compare the extracted rows with the side-by-side images. All extracted vaccinations appear in a single unified list. Clicking a patient field or table row pans and zooms the booklet image to its bounding box; conversely, hovering any mapped booklet region (including unhighlighted fields and rows as well as orange `needs_review`, green `verified`, red `unverifiable`, and blue active overlays) previews it in blue on both panels, and clicking it pans and zooms the booklet to show the entirety of the region while highlighting and scrolling to the corresponding textbox, vaccine row, or verdict card on the right panel. Correct, confirm (individually or via **Confirm all** for both patient fields and vaccinations), or ignore marked entries, select the **pharmacy's** canton, and complete the clinical triage (all clinical questions default to **Not asked**, with **All Not asked** and **All No** bulk shortcuts, and all eight vaccines selected by default).
3. Run the evaluation, open the calculation and source panels, and select **Show to patient** for a printable summary. The interface and patient language can be set independently.
4. For a production smoke test, start the built app from the repository root.

   ```bash
   npm run build && npm start -- --hostname 127.0.0.1
   ```

   In a second terminal, run `node test-api.mjs`. It uploads the original pages of B1–B5 and prints the extracted vaccine labels, dates, review flags, and timings. Run `LANGUAGE=fr node test-api.mjs` to repeat with French output. The script measures HTTP time and omits human review time.

Set `NEXT_PUBLIC_DEMO_MODE=true` and restart Next.js to use the five prepared demo sessions and the old demo engine explicitly.

## API and verification

| Endpoint | Contract |
| --- | --- |
| `POST /api/v1/extract` | Multipart `images` (1–6), `pharmacy_canton` (may be empty), `app_language`, `patient_language`, `fictional_data_confirmed=true`. Returns a `VaccineSessionPayload` with page dimensions, review flags and locations when available. |
| `POST /api/v1/evaluate` | Validated `VaccineSessionPayload`. Returns vaccine status, pharmacy permission, OKP eligibility, follow-up questions, sources, calculation traces and patient summary. |
| `GET /api/v1/health` | Reports the frozen data date and whether the OCR configuration is valid. |
| `POST /api/validate`, `POST /api/complete` | Retired. Return HTTP 410 and direct callers to the versioned API. |

Extraction has a 25-second provider deadline and a 27-second API deadline. Both API steps report server duration in `Server-Timing`. Model speed, upload time and human review determine the elapsed time at the pharmacy counter.

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

The automated suite covers the real route handlers with controlled vision responses, the OpenAI payload, the original-image restriction, bidirectional booklet-to-panel highlight selection and fit-to-region zoom, bulk confirmation and triage shortcuts, and the local mock sample flow. The 64 tests, lint, typecheck, and production build passed. OCR accuracy and counter timing still require verification with a configured provider and human review.

## CASE coverage

- [What you build](CASE_swiss_pharmacy_vaccination_challenge.md#what-you-build-all-three-parts-are-mandatory-for-every-team): counter assistant, printable patient explanation, and booklet extraction with pharmacist review.
- [Must-have requirements](CASE_swiss_pharmacy_vaccination_challenge.md#must-have-requirements): deterministic assessment for all six core vaccines, explicit uncertainty with verification sources, dose calculations for dT/dTpa and FSME, and German and French output. English and Italian are also available.
- [Speed and live pitch](CASE_swiss_pharmacy_vaccination_challenge.md#pitch): the API exposes upload and preprocessing, OCR, and evaluation timing. Validate the 30-second target and 1-minute limit with a real provider during a timed counter demonstration.

## Rules and privacy

- Clinical indications, canton permissions and OKP criteria are evaluated in TypeScript against the frozen sources. The age and vaccine status reference date is 5 December 2026. The pharmacy billing assessment concerns the changes effective 1 January 2027.
- The cantonal table covers 26 cantons and eight vaccines. The source panels keep official PDF excerpts in their original language and cite the frozen workbook cells for cantonal entries, with links to the underlying source. Complex or unresolved conditions return an explicit verification state and a source to check.
- The browser keeps the session in memory and clears it on **New session**. The stateless API returns `Cache-Control: no-store`. Evaluation omits image blobs, patient free-text notes and lot numbers. Use only the supplied fictional records, including when entering data manually.

``src/server/rules.ts`` orchestrates evaluation, ``src/server/rules-clinical.ts`` applies the clinical schedules, and ``src/server/sources.ts`` attaches the frozen source citations. ``vision_ocr/`` handles transcription and normalization. The shared request and response types live in ``src/types/contract.ts``.
