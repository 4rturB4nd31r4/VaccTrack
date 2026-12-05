# Trusted Vaccine Navigator (`Amazon.ia`)

Pharmacy-counter decision support for Swiss pharmacists (**GSK × START Hack League Zurich 2026**). A pharmacist uploads or photographs a patient's paper vaccination booklet, reviews extracted entries with bounding-box highlighting, completes tri-state clinical triage, and receives per-vaccine clinical, cantonal-legal, and OKP reimbursement verdicts alongside a brand-neutral plain-language Patient Mode (`DE` / `FR` / `EN` / `IT`).

## Reference Dates & Scope

- **Fixed reference date ("today"):** `2026-12-05`
- **Official data freeze:** `2026-12-02` (`GSK_Data_Pack/`)
- **Core mandatory vaccines (8):** `influenza`, `covid19`, `fsme`, `herpes_zoster`, `dt_dtpa`, `pneumococcal`, `meningococcal`, `rsv`
- **Bonus booklet vaccines** (MMR, Hepatitis A/B, HPV, travel vaccines): extracted with `in_core_scope: false` and shown in a secondary tab.

## Repository Structure

```text
Amazon.ia/
├── app/
│   ├── layout.tsx               # Next.js App Router root layout & metadata
│   ├── globals.css              # Tailwind v4 design tokens (OKLCH) & print styles
│   ├── page.tsx                 # Main workspace entry page
│   └── api/
│       ├── validate/route.ts    # Next.js API route (OCR + cantonal check)
│       └── complete/route.ts    # Next.js API route
├── public/
│   ├── booklets/                # Official fictional GSK booklet photos (B1–B5, 12 JPGs)
│   ├── favicon.svg
│   └── robots.txt
├── src/
│   ├── components/
│   │   ├── VaccineNavigatorApp.tsx
│   │   ├── AppHeader.tsx        # Language toggle (DE/FR/EN/IT), reference date, New session
│   │   ├── BookletViewer.tsx    # Zoom/pan viewer + normalized [0..1] highlight overlays
│   │   ├── ExtractionTable.tsx  # Patient fields, editable review table, duplicate merge
│   │   ├── TriagePanel.tsx      # 26-canton combobox, tri-state clinical triage, history status
│   │   ├── VerdictDashboard.tsx # 8 vaccine cards, cantonal/OKP badges, calculation trace, sources
│   │   ├── PatientExplainer.tsx # Brand-neutral Part A patient view (printable + optional TTS)
│   │   └── ui/                  # Radix + Tailwind UI primitives
│   ├── data/
│   │   └── cantons_2027.json    # Compiled 26 cantons × 8 vaccines table (freeze 02.12.2026)
│   ├── lib/
│   │   ├── api.ts               # API client (uses frozen mocks until NEXT_PUBLIC_API_URL is set)
│   │   ├── cantons.ts           # Typed canton table accessor
│   │   ├── dates.ts             # Swiss dd.mm.yyyy parsing, masking, partial date precision
│   │   ├── i18n.ts              # DE/FR/EN/IT dictionaries & labels
│   │   ├── review.ts            # Evaluation blockers, tri-state defaults, wire payload builder
│   │   ├── utils.ts
│   │   └── vaccineMap.ts        # Swiss vaccine brand → canonical antigen helper for manual edits
│   ├── mocks/
│   │   ├── sampleResponses.ts   # All 5 fictional GSK demo sessions (B1 ZH – B5 VD)
│   │   └── mockEngine.ts        # Stand-in rules engine aligned with frozen 02.12.2026 data
│   ├── state/
│   │   └── useSessionStore.tsx  # In-memory ephemeral session store (no browser persistence)
│   ├── test/
│   │   ├── app.test.tsx         # End-to-end UI flow & follow-up regression tests
│   │   ├── rules.test.ts        # Safety, cantonal matrix, B1–B5, and DE/FR parity tests
│   │   └── i18n.test.ts         # Dictionary completeness, plurals, dates, formal patient tone
│   └── types/
│       └── contract.ts          # 1:1 TypeScript wire contract (VaccineSessionPayload / EvaluationResponse)
├── vision_ocr/                  # Server-side vision transcription & antigen normalizer
├── consultation.ts              # Server-side consultation orchestrator
├── firstValidation.ts           # Cantonal spreadsheet loader & initial validation
└── GSK_Data_Pack/               # Frozen official PDFs, Excel tables, and fictional booklets B1–B5
```

## Local Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Next.js development server on port 3000 |
| `npm run build` | Production build check |
| `npm run start` | Run production server |
| `npm run typecheck` | Strict TypeScript check (`tsc --noEmit`) |
| `npm run lint` | ESLint check across the repository |
| `npm test` | Run Vitest unit and rules-matrix test suite |

## Backend Integration

By default (when `NEXT_PUBLIC_API_URL` is unset), the frontend operates standalone using the frozen GSK demo sessions (`B1`–`B5`) and stand-in rules engine (`src/mocks/mockEngine.ts`).

To connect an external FastAPI backend implementing the team contract, set:

```bash
NEXT_PUBLIC_API_URL=http://localhost:8000
```

Supported contract endpoints in `src/lib/api.ts`:
- `POST /api/v1/extract` — multipart booklet images → `VaccineSessionPayload`
- `POST /api/v1/evaluate` — reviewed `VaccineSessionPayload` → `EvaluationResponse`
- `POST /api/v1/tts` — Part A text + language → audio blob
- `GET /health` — backend status and frozen data date

## Safety & Privacy Guarantees

- **Privacy by design:** Patient names and street addresses are never extracted, transmitted, or stored. Session state lives strictly in memory (no `localStorage` or cookies) and is cleared on **New session**.
- **Tri-state clinical triage:** Clinical questions initialize to `null` (not asked), never `false`; only `has_medical_prescription` initializes to `false`.
- **No silent guessing:** `year_only`, `month_year`, `illegible`, and low-confidence rows block evaluation until explicitly confirmed or ignored by the pharmacist.
- **Cantonal text precedence:** Where cantonal law conflicts with the pharmaSuisse summary (`11.11.2026`), cantonal rules prevail (e.g., NE Herpes Zoster minimum age 65; NE Pneumococcal and Meningococcal excluded; VD/FR dTpa-IPV combination restricted; RSV non-OKP for non-pregnant adults per BAG Bulletin 2026 `D05`).
