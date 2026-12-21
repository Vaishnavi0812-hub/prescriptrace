# PrescripTrace

A medication **safety and counterfeit-risk checker** for pharmacists, nurses and students in
small pharmacies and rural clinics in India. Staff type the medicines (or photograph a printed prescription), confirm what was
recognised, fill in the required patient details (age, sex, pregnancy, breastfeeding, kidney
and liver, health conditions, allergies), and get **one prioritised,
plain-language safety summary in under a minute**. Every warning shows the dataset record it
came from.

> **Decision support only.** PrescripTrace is not a diagnostic or prescribing tool and never
> tells anyone to stop or change a medicine. The absence of a warning is not proof of safety.
> Consider confirming with the prescriber.
>
> **It does not detect fake pills.** "Counterfeit risk" means matching medicines and batch
> numbers against official recall and quality-alert lists (US FDA, India's CDSCO), plus a
> sourced checklist for inspecting the pack.

## Why use it if a pharmacist already checks?

It is a **second check, not a replacement**. It covers what is hard to do from memory:

| Hard to do by hand | What the app does |
|---|---|
| Remember thousands of official batch alerts | Looks up the batch in your hand (CDSCO, US FDA) |
| Know what another doctor prescribed | Mark medicines "already taking"; warnings between those and today's are labelled |
| Compare every pair (10 medicines = 45 pairs) | Checks every pair, the same way every time |
| Match the list to this patient | Age, pregnancy, kidneys, liver, 43 conditions, allergies |
| Show why, and follow up | A source on every warning, a message for the prescriber, a printed review |

It has **not** been tested in working pharmacies or wards, so we do not claim it reduces errors.
Each user can record "I knew this / New to me" to see whether it adds anything for them.

## What it does

- **Three home screens, one per role** (ADR-028, ADR-029). Each opens with the full check (every medicine
  against the others and against the patient's details); warnings are the same for all. Then:
  - **Pharmacist, shelf watch:** keep the batches on the shelf in a list (type, scan or paste). It
    shows which are named in an official alert, expired, expiring soon, or could not be checked.
  - **Nurse, medicine round:** up to 12 numbered patients, each checked; what is due this round,
    serious warnings beside the medicine, "mark given", and a handover note. No names are stored.
  - **Student, case study helper:** the check written up as a sheet (drug classes, problems ranked,
    numbered references, questions left for the student) to copy or open in Word; three examples.

- **Recognises medicines** as staff write them: Indian brands (Dolo 650, Telma 40), INN/British
  names (paracetamol, frusemide), US names, typos, salts and strengths. Below the confidence
  threshold it never guesses; it asks the user to pick.
- **Reads printed or typed prescriptions only** from a phone photo (Tesseract, on our server).
  Handwritten prescriptions are not accepted: the user confirms the page is printed, a page that
  reads badly gets no suggestions, and an unclear line shows only its photo for the user to
  type. Every line is shown next to its crop and nothing is added without a tap.
- **Checks** pairwise interactions (DDInter 2.0, MED-RT, FDA label text), duplicated ingredients
  and drug classes, and combination risks from a declarative rule table (bleeding, serotonin,
  QT, sedation, potassium, kidney "triple whammy").
- **Flags recalls and alerts**: batch-level, product-level and similar-brand matches against openFDA
  enforcement reports and CDSCO not-of-standard-quality / spurious drug alerts.
- **Patient context**: MED-RT contraindications (pregnancy, kidney, liver) and quoted
  label sections to check.
- **Works on cheap phones**: 360 px layouts, 44 px touch targets, WCAG 2.2 AA (axe-audited),
  installable PWA, **offline checks** (including allergies and patient details) from an opt-in 1.5 MB data pack (clearly labelled as
  partial), print / save as PDF, English plus Hindi and Kannada (machine-translated, marked
  as needing review).
- **Privacy**: no patient names or IDs are asked for; the medicine list lives only in the
  browser tab; photos are processed in memory and never stored.
- **See it at a glance**: a severity overview (tap a level to jump to it) and an interactive
  **interaction map** of the medicine list (tap a medicine or a line to see its warnings; list
  view for screen readers).
- **Compare without a medicine**: see how the results change if one medicine were not in the
  list, with before/after counts, worded as preparation for a talk with the prescriber, never as
  advice to stop anything.
- **Medicine profiles**: look up any medicine: its classes, Indian brands, known interactions by
  severity (tap a bar to filter, search the partners, "check together"), patient-context
  contraindications and its alert history per year.
- **Alert insights**: India (CDSCO, 2019 on) and US (FDA) alerts per month with filters,
  headline numbers and the most-flagged medicines, each chart with a table view.
- **Saved checks** (opt-in, this device only): save a check, reopen it later with today's data,
  delete one or all.
- **Live alert watch**: the server re-checks CDSCO's official alert database every few hours (or
  on request) and pushes new alerts instantly to every open app (Server-Sent Events). Each phone
  matches them against its own medicines and saved checks *on the device*, so the server never
  learns what anyone takes; optional notifications when an alert names your medicine.
- **Scan a pack**: the phone camera (or a photo) reads the pack's barcode/QR code (GS1 DataMatrix
  and Indian QR text formats): batch and expiry are filled in, expired packs are flagged, and the
  batch is checked against official alerts. Falls back to typing the code. Never claims a pack is
  genuine.
- **Pack inspection walkthrough**: the sourced counterfeit checklist as a step-by-step guide with a
  summary ("1 check did not look right: consider keeping the pack aside...").
- **Live safety meter**: the Check screen shows the result while medicines are being added.
- **Voice input**: say a medicine name (Indian English recognition); it only fills the search box,
  after a one-time privacy notice.
- **Share with prescriber**: a link and QR code that carry the list inside the link itself (nothing
  uploaded); patient details only if ticked. Tampered links are rejected.

## Screenshots (360 px phone width)

| Medicine list | Results | Interaction map | Compare without a medicine |
|---|---|---|---|
| ![Medicine list with a name to confirm, a batch number and patient context](docs/screenshots/1-medicine-list.png) | ![Results: headline, severity overview and warning cards with sources](docs/screenshots/2-results.png) | ![Interaction map: medicines as circles, warnings as lines, details of the tapped medicine](docs/screenshots/3-interaction-map.png) | ![Results without one medicine, with before/after counts and a not-advice note](docs/screenshots/4-compare.png) |

| Alert insights | Medicine profile | Saved checks | Offline result |
|---|---|---|---|
| ![Alert insights: totals, monthly alert chart, most-flagged medicines](docs/screenshots/5-insights.png) | ![Medicine profile: classes, interactions by severity (tap to filter), partner list](docs/screenshots/6-medicine-profile.png) | ![Saved checks kept only on this device](docs/screenshots/7-saved.png) | ![Offline partial check banner listing what was not checked](docs/screenshots/8-results-offline.png) |

| Prescription scan | Hindi (needs review) | Live alert watch | Scan a pack | Share with prescriber |
|---|---|---|---|---|
| ![Scanned prescription lines with photo crops](docs/screenshots/9-scan-results.png) | ![Hindi interface with machine-translation notice](docs/screenshots/10-hindi.png) | ![Live alert watch: connection status, your medicines, latest official alerts](docs/screenshots/11-live-alerts.png) | ![Pack scan: code read, expiry checked, batch found in an official alert](docs/screenshots/12-pack-scan.png) | ![Share panel with QR code and link](docs/screenshots/13-share-qr.png) |

## Architecture

```mermaid
flowchart LR
  subgraph Phone["Phone browser (PWA)"]
    UI["React + Vite + TS<br/>React Query, i18n"]
    OFF["Offline engine (TypeScript)<br/>+ saved offline pack"]
    UI -- "no connection" --> OFF
  end
  subgraph Server["Backend (FastAPI, Docker)"]
    API["/api/v1: search, normalise,<br/>check, ocr, datasets, offline-pack"]
    NORM["Normaliser<br/>(pure, rapidfuzz)"]
    ENG["Interaction engine<br/>(pure) + rules.yaml"]
    REC["Recall matcher<br/>(pure) + checklist"]
    OCR["OCR pipeline<br/>OpenCV + Tesseract"]
    API --> NORM & ENG & REC & OCR
  end
  DB[("PostgreSQL + pg_trgm<br/>ingredients, names, interactions,<br/>classes, labels, recalls, datasets")]
  ING["Ingestion CLI<br/>python -m app.ingest"]
  SRC["Public sources: RxNorm, DDInter,<br/>openFDA, RxClass/MED-RT, CDSCO,<br/>curated Indian brands"]
  UI -- "HTTPS JSON" --> API
  Server --> DB
  SRC --> ING --> DB
```

- The **normaliser, engine and recall matcher are pure, deterministic modules** (no web or
  database code inside), tested from plain data. The API layer only validates and serialises.
- **Every finding carries evidence** (dataset, record id, dataset version, link or quote);
  anything without a source is not shown.
- The **offline engine** is a TypeScript port of the Python engine. Shared test vectors generated
  by the Python engine keep the two identical (500/500 identical on random real-data lists).
- Design decisions are recorded as ADRs in [docs/DECISIONS.md](docs/DECISIONS.md); the data
  model and API are in [docs/PLAN.md](docs/PLAN.md).

## Run it on Windows

**Prerequisites:** Docker Desktop (WSL 2 backend) and Git. Node 22 is only needed to run the
frontend tests and tools outside Docker. Tesseract is installed inside the backend image.

```powershell
git clone <repo-url> prescriptrace; cd prescriptrace
.\scripts\dev.ps1 up        # builds and starts everything, waits until ready, opens the browser
```

The whole app is one website: **http://localhost:5173** (the web server forwards `/api` to the
backend; API docs at http://localhost:5173/api/docs). On first run `.env` is created from
`.env.example`. If PowerShell says scripts are disabled, run
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once (or use `docker compose up -d --build`).

**Load the data** (first run 1–2 hours, mostly public API calls; re-runs reuse the cache and are
idempotent):

```powershell
docker compose run --rm backend python -m app.ingest all
docker compose restart backend      # reloads the name vocabulary
```

**Other tasks:** `.\scripts\dev.ps1 test | lint | fmt | migrate | logs | down | shell-db`;
`.\scripts\dev.ps1 dev` runs the frontend with hot reload on your machine (after `cd frontend; npm ci`)
(`make <target>` from bash).

**Configuration:** every setting is documented in [.env.example](.env.example) (thresholds,
rate limits, optional LLM). Secrets go only in `.env`, which is never committed.
Optional LLM rephrasing is **off by default**; the app works fully without any API key.

If Docker Desktop says "unable to start", quitting and relaunching it usually fixes it.

## Tests and quality

| | Command | Latest result |
|---|---|---|
| Backend (pytest, real Postgres) | `.\scripts\dev.ps1 test-backend` | 308 passed |
| Frontend (Vitest + Testing Library) | `.\scripts\dev.ps1 test-frontend` | 117 passed |
| Lint / types | `.\scripts\dev.ps1 lint` | ruff, mypy (strict), eslint, tsc clean |
| Accessibility | `python scripts/a11y_audit.py` (app running; host Playwright) | 33 screens, 0 axe WCAG 2.2 AA problems, no JavaScript errors |

CI (GitHub Actions) runs lint, types and tests on an empty database; data-dependent tests skip
there and run locally against the loaded data.

## Evaluation (summary)

Full numbers: [evaluation/results/REPORT.md](evaluation/results/REPORT.md). Method and caveats:
[evaluation/METHODOLOGY.md](evaluation/METHODOLOGY.md). Run:
`docker compose run --rm backend python /evaluation/run.py`.

| Area | Result |
|---|---|
| Name recognition (222 cases) | Top-1 95.1%, top-3 95.6%; **0 wrong auto-accepts**; 0 of 12 non-medicine lines accepted. Misses are uncurated Indian brands, "HCQ", two combination phrasings. |
| Interactions vs CRESCENDDI (BNF/ANSM/Micromedex; 4,276 interacting, 3,888 control pairs) | 88% of reference interactions warned; 55% of serious ones at "needs attention" (DDInter often grades them moderate). On negative controls: 1.2% at "needs attention", 14% at "worth checking" or higher. |
| Prescription reading (printed only) | Printed pages (6 degradations): 100% of medicine lines found, 96.1% added in one tap, 0 wrong, 0% refused by the printed-only gate. Handwriting-style **fonts** (much neater than real handwriting): 17.7% refused by the gate, 0 wrong; the rest are caught by the required "printed" confirmation and per-line review. |
| Speed (server, excluding network) | Search p50 7 ms; check of 5 medicines p50 30 ms, p95 72 ms (7.7 kB gzipped); OCR ~0.7–1.2 s per page. |

## Data sources and licences

| Source | Used for | Licence |
|---|---|---|
| [RxNorm Current Prescribable Content](https://www.nlm.nih.gov/research/umls/rxnorm/docs/prescribe.html) (NLM) | Ingredients, products, US brands | Public domain |
| [DDInter 2.0](https://ddinter2.scbdd.com/download/) | Drug-drug interactions (215,168 records) | **CC BY-NC-SA 4.0: non-commercial use only**; derived data (incl. the offline pack) shared alike |
| [openFDA drug labels](https://open.fda.gov/apis/drug/label/) | Label interaction text, patient-context notes, class flags | CC0 / public domain |
| [openFDA drug enforcement](https://open.fda.gov/apis/drug/enforcement/) | US recalls | CC0 / public domain |
| [CDSCO NSQ / spurious drug alerts](https://cdsco.gov.in/opencms/opencms/en/Notifications/nsq-drugs/) | Indian quality alerts (NSQ since 2019, spurious; to Aug 2026) | Government of India public notices; no licence stated |
| [NLM RxClass](https://lhncbc.nlm.nih.gov/RxNav/applications/RxClassIntro.html): FDA EPC classes, MED-RT, WHO ATC | Drug classes, contraindications | FDA: public domain; MED-RT: no licence needed per [RxNav terms](https://lhncbc.nlm.nih.gov/RxNav/TermsofService.html) (NLM attribution); ATC: © [WHOCC](https://atcddd.fhi.no/copyright_disclaimer/), non-commercial use with attribution, codes cited unchanged |
| Curated Indian brands (`backend/data/curated/`) | 25 common brands | Facts compiled by the project; every row cites its public source |
| [CRESCENDDI](https://doi.org/10.6084/m9.figshare.c.5481408) | Evaluation only | CC0 |

This product uses publicly available data from the U.S. National Library of Medicine (NLM),
National Institutes of Health, Department of Health and Human Services; NLM is not responsible
for the product and does not endorse or recommend this or any other product. ATC codes:
WHO Collaborating Centre for Drug Statistics Methodology.

Details, alternatives considered and exclusions (DrugBank, TWOSIDES, RxNav interaction API) are
in [docs/DATA_FEASIBILITY.md](docs/DATA_FEASIBILITY.md). Because of DDInter's licence, **this
project as a whole is for non-commercial use**.

## Known limitations

- **Coverage is not completeness.** Interactions come from DDInter, MED-RT and FDA labels; many
  real interactions are missing or graded differently from other references (see the
  evaluation). "No known issues" is always worded as "found in our data", and a medicine with no
  interaction record at all is named on the results screen ("its combinations could not be
  checked").
- **Indian brands**: 48 curated brands are recognised by brand name, each verified against a
  fetched source page. Others must be entered by generic name; the app asks rather than guesses.
  A pharmacist should review the brand table.
- **Allergies** are checked by ingredient and within four groups (penicillins, cephalosporins,
  sulfonamide antibiotics, NSAIDs) from FDA/ATC classes. Other cross-reactions (for example
  penicillin to cephalosporin) are not flagged.
- **Patient details select sourced warnings; they do not predict reactions.** Conditions are
  checked against VA MED-RT contraindications (43 conditions; 571 MED-RT diseases in the data).
  No model was trained to predict how a patient will react: there is no lawful patient outcome
  data to train on, and a prediction could not cite a source (ADR-026).
- **No dose checking**: there is no free, trustworthy dose dataset, so doses are not checked.
- **Indian alerts** come from CDSCO's public alert database (monthly; State lab reports can lag)
  and are matched by product name and batch text. Only tested samples appear, so an untested bad
  batch is not on any list. WHO alerts are not included.
- **US recalls** update live from the openFDA API (last 90 days, every 6 hours); the full
  history comes from the bulk file at ingest time.
- **Handwritten prescriptions are not supported.** The confidence gate cannot detect neat
  handwriting reliably (it refused 17.7% of handwriting-style font lines), so the main safeguard
  is the user's "printed or typed" confirmation plus checking every line against its photo.
- **Camera barcode scanning** needs the browser's BarcodeDetector (Chrome on Android, Safari
  17+); elsewhere the code text can be typed.
- **Offline checks are partial**: no recalls, label notes, patient context or allergies. The
  screen says so.
- **Hindi and Kannada** cover the interface only and are unreviewed machine translations. The
  warnings themselves stay in English.
- **Reviews done by the AI assistant, not a pharmacist**: the metoclopramide class flag
  (rejected), the curated brand table (each row checked against its cited source) and the allergy
  groups. A pharmacist should confirm these before real use.
- **Not tested with real users** and not a certified medical device.

## Project layout

```
backend/            FastAPI app, ingestion CLI, pure core modules, tests (pytest)
  app/core/         normalise/, engine/ (rules.yaml), recalls/, ocr/, offline_pack.py, summary.py
  data/curated/     hand-curated, sourced tables (Indian brands, INN synonyms, flag review)
frontend/           React PWA (src/lib/offline = offline engine), tests (Vitest)
evaluation/         harness, METHODOLOGY.md, results/
docs/               PLAN, DATA_FEASIBILITY, DECISIONS (ADRs), screenshots
scripts/            dev.ps1 (Windows tasks), a11y_audit.py
data/               raw downloads and caches (git-ignored)
```

## Disclaimer

PrescripTrace provides decision support for trained pharmacy and clinic staff. It is not a
medical device, does not diagnose, prescribe or replace professional judgement, and does not
detect counterfeit medicines. Data may be incomplete or out of date; check the dataset dates
shown in the app. Consider confirming with the prescriber.
