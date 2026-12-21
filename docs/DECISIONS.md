# Architecture decisions

Short ADR-style records. New entries are appended as decisions are made; the remaining required
topics (local DB vs live APIs, Tesseract vs vision-LLM, rule-based vs ML, precision vs recall
thresholds, privacy, PWA vs native, template vs LLM explanations) are written up as each is
implemented and finalised in Stage 10.

## ADR-001 Interaction data source
- **Context:** The RxNav interaction API returns HTTP 404 (verified 2026-10-09). We need
  structured, severity-graded drug–drug interactions that can be stored locally.
- **Options:** DDInter 2.0 (CC BY-NC-SA 4.0, 234,981 pairs); TWOSIDES (FAERS signals, no
  severity, last updated 2024); DrugBank (academic-only licence); openFDA label text (CC0, free text).
- **Decision:** DDInter 2.0 as primary; openFDA label text as a lower-confidence supplementary tier.
- **Consequences:** Non-commercial use only; derived data shared under the same licence. No
  "contraindicated" level and no explanation text in the bulk files, so contraindicated comes only
  from labels/MED-RT and explanations are templates.

## ADR-002 Indian brand names
- **Context:** RxNorm lacks Indian brands and produces dangerous false matches
  (Crocin → saffron carotenoid, Glycomet → glycogen).
- **Decision:** A curated, hand-checked brand table where every row cites a verifiable source;
  it is checked before RxNorm, and RxNorm approximate matches are never accepted alone for
  brand-like input. The scraped Kaggle dataset is not used (unclear upstream rights).
- **Consequences:** Smaller coverage at first; unknown brands ask the user for the generic name.

## ADR-003 Background work without a queue
- **Context:** OCR of one photo takes ~1–3 s; ingestion is an operator task.
- **Decision:** Synchronous OCR in FastAPI's thread pool, ingestion as a CLI, FastAPI
  `BackgroundTasks` for small follow-ups. No Celery/RQ/Redis.
- **Consequences:** Two fewer services to run on a modest machine. Revisit if a slow vision-LLM
  OCR adapter becomes the default.

## ADR-004 Offline checks
- **Context:** Users often have poor connectivity; checking medicines is the core task.
- **Decision:** The PWA caches names plus an interaction subset and runs a TypeScript port of the
  engine. The Python engine is the reference; shared JSON test vectors must pass in both.
- **Consequences:** Two implementations to maintain; offline results on uncached pairs are
  labelled "partial check".

## ADR-005 Route-specific DDInter entries are excluded
- **Context:** DDInter lists route-specific entries separately, e.g. "Timolol (ophthalmic)" next to
  "Timolol". 168 of 1,971 DDInter drugs are route-specific. Our model works at ingredient level
  and cannot tell whether a user's timolol is eye drops or tablets.
- **Options:** merge them into the base ingredient; exclude them; model route per medicine.
- **Decision:** Exclude (the systemic entry is still loaded). Non-route qualifiers such as
  "Insulin human (zinc)" or "Salicylic acid (sodium)" do map to the base ingredient.
- **Consequences:** No eye-drop/skin-cream warnings are attributed to tablets (fewer false alarms),
  but interactions specific to topical/ophthalmic forms are missed. Listed in
  `backend/data/reports/ddinter_unmapped.csv`; revisit when dose form is captured per medicine.

## ADR-006 Conservative name mapping between datasets
- **Context:** DDInter, openFDA and the India brand table name drugs differently from RxNorm
  ("Acetylsalicylic acid", "METFORMIN HYDROCHLORIDE").
- **Decision:** Map only by exact normalised name: locally (ingredients, salt forms), then the
  RxNav API restricted to *exact* matches in any source vocabulary (cached on disk). Never
  approximate matching. Names learned this way are saved as synonyms (dataset `rxnorm_api`).
- **Consequences:** Some drugs stay unmapped (reported, not guessed); no warning is ever
  attached to the wrong ingredient by a fuzzy guess.

## ADR-007 Contraindicated pairs from MED-RT
- **Context:** DDInter has no "contraindicated" level. MED-RT lists drug-class contraindications
  (e.g. amiodarone with fluoroquinolones).
- **Decision:** Load MED-RT `CI_ChemClass` as `contraindicated` pairs; a class is expanded to
  ingredients via FDA chemical-structure membership in RxClass. Each pair cites the MED-RT class.
- **Consequences:** Contraindicated warnings are sourced, not invented. MED-RT's licence is not
  yet confirmed (NLM page needs JavaScript); flagged as an open item before public deployment.

## ADR-008 Indian brand sources and verification
- **Context:** No open Indian brand registry exists; most composition pages are pharmacy listings.
- **Decision:** Hand-curated rows (`india_brands.csv`) cite a source page and its type
  (`manufacturer` / `regulator` / `pharmacy_listing`). A script fetches every page and records the
  composition quote and date (`india_brands_verified.csv`). Only verified rows whose ingredients
  all map to RxNorm are loaded; a partially mapped combination is rejected.
- **Consequences:** Small coverage (25 brands at first), but every brand shown can be traced to
  a page anyone can open. Rows still need a pharmacist's review (recorded in `verified_by`).

## ADR-009 Name normalisation: in-memory, layered, confidence-gated
- **Context:** Input is messy ("Crocin 650", "paracetmol", "amox/clav", OCR "Metf0rmin").
  A wrong match silently changes which warnings a pharmacist sees.
- **Options:** Postgres pg_trgm queries; in-memory rapidfuzz; an ML/embedding matcher.
- **Decision:** A pure, deterministic in-memory matcher (`app/core/normalise`) over ~73k names
  (~14.5k short names for fuzzy search), loaded once from the database (<1 s; ~1.6 ms per line).
  Layers, strongest first: exact full line (1.00) → exact without strength/form (0.98) →
  curated abbreviation incl. combinations (0.95) → OCR digit fixes (0.92) → typed combinations
  (min of parts × 0.98) → whole-word prefix (0.85 if one drug, 0.55 if several) → fuzzy
  (similarity-based; ≤4 chars capped at 0.55, 5–6 chars at 0.75) → optional RxNav approximate
  suggestions (capped at 0.75). Thresholds: ≥0.90 resolved, 0.60–0.90 confirm, <0.60 the user
  picks from candidates. India brands rank first on exact ties (Crocin = paracetamol).
  pg_trgm stays indexed for future server-side search, but isn't used by the matcher.
- **Consequences:** Same input → same output, testable without a database, and the same logic
  can be ported to the offline PWA. Thresholds are provisional; Stage 10 calibrates them on the
  ≥200-case evaluation set. A near-tie between different drugs or a prefix shared by several
  drugs is never auto-accepted (e.g. "insulin" lists insulin types instead of guessing "inulin").

## ADR-010 Rule-based, deterministic interaction engine (not ML)
- **Context:** Output is safety-critical and must be explainable to a pharmacist and auditable
  for a research paper.
- **Options:** learned DDI prediction (e.g. embedding/graph models); deterministic lookups plus a
  declarative rule table.
- **Decision:** `app/core/engine` is pure and deterministic. Pairwise findings come only from
  datasets (DDInter, MED-RT, FDA label text); duplicate-therapy and 3+ drug rules come only from
  `app/core/engine/rules.yaml` (groups by FDA EPC, exact WHO ATC level-4 codes, reviewed label
  flags, or named ingredients). Every finding carries its evidence records; the rule table
  itself is cited (`rules.yaml` v1) for rule-based findings.
- **Consequences:** No predictions of unknown interactions (recall is bounded by the sources),
  but every warning is reproducible and traceable, and changes are reviewable diffs. ATC prefix
  matching is deliberately unsupported: ATC lists aspirin under N02AJ ("opioids in combination")
  and glucosamine under M01AX; exact codes avoid both traps (tested).

## ADR-011 Alert-fatigue controls in the engine
- **Decision:** (1) A 2-drug rule or duplicate-class finding about a pair that already has a
  pairwise finding is merged into that card (`related`, `related_rules`), raising its severity if
  the rule is stricter, instead of a second card. (2) Ingredients inside one combination product
  are not paired with each other (the combination is intended). (3) DDInter "Unknown" grades and
  label-text-only mentions are reported with severity `unknown` and are not counted in
  `attention_count`. (4) Patient-context MED-RT contraindications are findings; label excerpts
  for the selected context are separate "check the label" notes, never ranked warnings.
- **Consequences:** Fewer duplicate cards while nothing is dropped. The results screen (Stage 7)
  still needs a headline policy; proposed: headline = contraindicated + major; moderate shown as
  "worth checking"; unknown collapsed. Thresholds are revisited with evaluation data in Stage 10.

## ADR-012 Recall and alert flagging in three tiers
- **Context:** Most recalls concern other products. Flagging every same-ingredient recall as a
  warning would alarm staff about medicines that are fine (alert fatigue), while a listed batch
  in the pharmacist's hand needs immediate attention.
- **Decision:** `app/core/recalls` matches each medicine against recall/alert records in tiers:
  **batch** (the batch number the user enters is listed; always "serious"), **product** (same
  brand or RxNorm product; level from the alert: CDSCO spurious / US Class I = serious, CDSCO
  NSQ / US Class II = warning, Class III = info), and **ingredient** (different product, same
  ingredient; information only, summarised per medicine and region, 3 most recent shown).
  Brand matching is exact or prefix-with-space on strength-free names ("telma" matches
  "Telma 40" and "Telma H", not "Telmax"). Batches shorter than 5 characters are ignored.
  A physical-verification checklist accompanies every result; each item names its source (CDSCO
  QR-code guidance and FAQ, US FDA counterfeit-medicine page) or says "general good practice".
- **Consequences:** The app never claims to detect fakes; it points to official alerts and an
  inspection checklist. Batch matching only works if staff type the batch number.

## ADR-013 CDSCO alerts: partial coverage, strict validation
- **Context:** CDSCO's NSQ/spurious lists are monthly PDF tables. The listing page stops in
  mid-2025; an Aug-2025 scanned notice (OCR'd with our Tesseract) points to a "new searchable
  link" at the same URL, but no newer machine-readable alerts could be found (the alternative
  `cdsco.mohfw.gov.in` host has a certificate mismatch; its consumer page is a 2018 archive).
- **Decision:** Load the alert PDFs published since 2023-07 that pass validation (serial numbers
  1..N with section restarts allowed, product + batch on every record, column counts match the
  header); reject whole files otherwise; keep only unexpired batches; link ingredients only when
  the Stage 3 normaliser resolves the generic name; keep brand names from parentheses.
- **Consequences:** India alerts are incomplete and end in mid-2025; this is stated in the
  dataset limitations and must be shown in the UI. WHO Medical Product Alerts were assessed and
  deferred: the list exposes only ~10 alerts without JavaScript, and affected batches are in
  narrative text or images, so extraction would be unreliable (future work).

## ADR-014 API shape: one check call, never guess, compact responses
- **Context:** Cheap phones on slow networks; staff need one answer, and unclear items must not
  silently change the result.
- **Decision:** `POST /api/v1/check` returns everything for one screen (headline, findings,
  check-the-label notes, recall flags, checklist, data versions, disclaimer). Items that are not
  "resolved" (≥0.90) and have no user selection are returned in `unresolved` with candidates and
  are excluded until the user picks one. A selection must name known RxCUIs (422 otherwise).
  Headline (`app/core/summary.py`): needs attention = contraindicated/major findings + medicines
  with a serious recall flag (counted once per medicine); worth checking = moderate findings +
  medicines with recall warnings. Recall brand matching applies only to medicines identified as
  a brand (generics would otherwise match US records whose "brand" field is the generic name);
  same brand name = "product", same brand family (e.g. Telma H for Telma 40) = "related", capped
  at warning. Responses are gzip-compressed (5-drug check: 71 KB → 12 KB). Per-IP rate limits
  (slowapi; search 120/min, normalise 60/min, check 30/min). Invalid input is always 422, even
  before data is loaded (the normaliser is fetched inside handlers, not as a dependency).
- **Consequences:** Measured on this machine: 5-drug check p50 ~130 ms, p95 ~190 ms. No accounts,
  no request bodies stored or logged.

## ADR-015 Accessible colour use of the brief's palette
- **Context:** Measured WCAG 2.1 contrast on white: moderate amber #E3A72F 2.1:1 (fails even for
  icons, which need 3:1), accent #E07A5F 2.95:1, major #D9622B 3.7:1 and minor #7A9A3A 3.2:1
  (fail for text, which needs 4.5:1), border #E6DCCB 1.4:1 (too faint for form fields).
- **Decision:** Keep the brief's colours for fills, tints and card stripes; add "-ink" shades of
  the same hues for text, icons and focus rings (major #B04A18 5.5:1, moderate #8A5B00 5.9:1,
  minor #56702A 5.6:1, accent #B5523A 4.7:1 on cream) and a form-field border #9C866D (≥3.2:1).
  Severity is always icon + text label + colour.
- **Consequences:** The warm character is preserved and every text/icon pairing meets AA.

## ADR-016 Results screen built for small phones
- **Decision:** Order = headline → needs attention → recalls/alerts (+ checklist) → duplicates →
  worth checking → check-the-label notes → other (collapsed) → careful "no known issues" →
  sources. One recall card per medicine (its most serious alert), further alerts for that
  medicine collapsed; label quotes collapsed to one line each; Simple/Professional toggle (a
  per-device preference in localStorage, not patient data); medicine list in sessionStorage only.
  Verified in a real browser at 360 px: no horizontal overflow, interactive targets ≥44 px.

## ADR-017 Prescription OCR: Tesseract by default, vision-LLM optional (vision-LLM removed by ADR-025)
- **Context:** Staff photograph prescriptions on cheap phones; many are handwritten. Misread
  names would produce wrong safety results.
- **Options:** Tesseract (free, runs on our server, private, weak on handwriting); a vision-LLM
  (better on handwriting, costs money per image, sends the image to a third party).
- **Decision:** `app/core/ocr` with a pluggable `OcrEngine`. Default `TesseractEngine` (psm 4)
  after pre-processing: 3x3 median (speckle, before upscaling), upscale to ~1800 px, non-local-means
  denoise, CLAHE, deskew (median angle of line blobs, ±15°), adaptive threshold. Optional
  `VisionLLMEngine` (Claude, `claude-opus-5-5`, low effort, strict JSON schema, server-side refusal
  fallback) only with `OCR_ENGINE=vision_llm` + key + `pip install -e ".[llm]"`; the API reports
  `sends_image_off_device`. Safety: a line is "resolved" only if the name resolves AND Tesseract's
  confidence is ≥75 and the name has ≥4 letters; vision-LLM lines are never auto-resolved; a line
  is a medicine candidate only if it looks like an order ("Tab…", "1.") or fully resolves; header
  lines (patient, doctor, clinic, phone) are never cropped; nothing is added without a tap. Images
  are processed in memory (8 MB cap, type checked by decoding) and never stored.
- **Consequences:** Printed prescriptions work well in tests (clean, rotated ±7°, speckled, serif,
  small photos). Handwriting will often fail: the UI says so and shows each crop beside its
  reading. Accuracy by printed/handwritten is measured in Stage 10.

## ADR-018 Offline pack: contents, format and parity with the Python engine
- **Context:** ADR-004 chose an offline subset plus a TypeScript engine. The full interaction
  table (215k DDInter rows + MED-RT) is too big for a cheap phone, and every offline warning must
  still cite its source records (honesty rule 3).
- **Decision:** `GET /api/v1/offline-pack` (built by the pure `app/core/offline_pack.py`, cached
  gzipped in memory, prebuilt in the background at startup, ETag = content hash) holds:
  every ingredient name; the searchable names (India brands, generics, synonyms, US brands);
  pairs whose overall severity is contraindicated or major, plus moderate pairs where both
  ingredients are "common" (in an RxNorm prescribable product or a curated Indian brand); each
  pair with ALL its source records (dataset, record id, URL; URLs stored as per-dataset prefix +
  rest, lossless); rule-group membership with the evidence the engine itself cites (computed by
  calling the engine, not re-implemented); the rule table, pair wording, disclaimer, absence note
  and the pack-verification checklist. Real data: 130,615 pairs, 16,828 names, 8.6 MB JSON,
  1.43 MB gzipped. It is downloaded only when the user taps "Save for offline use" and kept in
  Cache Storage (status record in localStorage; drug data only, nothing about patients).
- **Not offline (said on screen, never silently):** minor/ungraded pairs, label-text mentions,
  patient-context checks, label notes, recalls and alerts (the checklist is still shown), OCR.
  Typed names resolve offline only on an exact name match; otherwise the user picks (rule 8).
- **Parity:** `src/lib/offline/engine.ts` is a line-by-line port of `engine.py`. Shared vectors
  (`backend/tests/vectors/offline_engine.json`, 17 cases covering every finding type and merging)
  are generated by the Python engine from facts decoded out of the pack; pytest fails if they are
  stale, Vitest requires identical output. A real-data check (`backend/scripts/offline_parity.py`
  + `parity.test.ts`) gave identical results on 500/500 random medicine lists (381 with findings).
- **Consequences:** Two engines to keep in step, enforced by tests. Offline results are clearly
  labelled partial and recommend re-checking online. Distributing the pack distributes DDInter
  data: the pack carries the CC BY-NC-SA notice.

## ADR-019 PWA, printing and languages
- **PWA:** vite-plugin-pwa (generateSW, autoUpdate) precaches the app shell only; API responses
  are never cached by the service worker (stale safety answers are worse than none). Queries
  with an offline path use React Query `networkMode: "always"`, otherwise they pause while the
  phone reports no network (found by the browser audit; regression-tested).
- **Print / save as PDF:** print CSS (white page, link URLs written out, controls hidden), every
  collapsed section opened on `beforeprint` and restored after; the printout lists the medicines
  checked (names only) and the print time.
- **Languages:** English is the source. Hindi and Kannada cover all interface text and are
  machine translations not yet reviewed by native speakers; whenever one is selected a banner
  says so and that medicine warnings and sources stay in English (finding text is generated by
  the server from English templates; translating it safely needs reviewed templates). Keys and
  placeholders are tested to match English. Choice stored per device; `<html lang>` follows it.
- **Accessibility:** `scripts/a11y_audit.py` runs axe-core (WCAG 2.0/2.1/2.2 A+AA) in Chromium at
  360 px on 13 screens/states (incl. offline result, print, OCR results, Hindi, Kannada) and
  checks overflow and 44 px targets: 0 problems after fixes (small About-page links; a malformed
  dataset source URL now shown as a repository path).

## ADR-020 Evaluation harness
- **Decision:** `/evaluation` (mounted into the backend container) measures the real modules
  against the loaded data: name recognition (222 cases, hand-written + seeded typos, references
  resolved by exact name only), interactions against CRESCENDDI (independent BNF/ANSM/Micromedex
  reference set, CC0), OCR on synthetic printed pages and handwriting-style fonts (explicitly an
  upper bound; no real handwriting was available), and server latency. Results are JSON;
  `REPORT.md` is generated from them, never typed by hand. Safety metrics come first: wrong
  auto-accepts (names and OCR) and "needs attention" false alarms.
- **Rules for ourselves:** no tuning of the matcher on the evaluation cases; reference errors and
  bugs found by the evaluation are fixed only with a regression test and disclosed in
  METHODOLOGY.md with before/after numbers (one parser fix: instruction phrases such as "empty
  stomach").
- **Consequences:** The numbers are reproducible (seeded) but not blinded (the same team wrote
  the cases). Usability with real staff and real handwritten prescriptions remain unmeasured
  and are listed as such.

## ADR-021 CDSCO alerts from the official alert database (supersedes ADR-013's coverage)
- **Context:** ADR-013 concluded that alerts after mid-2025 were not machine-readable. Re-checked
  2026-10-11: the NSQ page embeds an iframe from `https://cdscoonline.gov.in/CDSCO/viewPublicNSQDrug`,
  CDSCO's official searchable alert database, whose page calls public JSON endpoints
  (`reportingYears`, `publicReportingMonths`, `filteredNsqDrugTable`, `filteredSpuriousDrugTable`).
  It holds NSQ records from Jan 2019 and spurious records from Jun 2025, to Aug 2026 (6,674 rows).
  Our earlier scraper only read the page's own PDF list, so it missed the iframe.
- **Decision:** The database is the primary CDSCO source (same publisher, structured fields; one
  cached JSON file per month, the last 3 months re-fetched on every run for late State reports).
  PDFs are still parsed only for spurious lists covering months before the database's spurious
  coverage (a list is published the month after the one it reports on). Placeholder values
  ("Not applicable", "-", firm "Spurious") are dropped; records without a batch stay as
  product-level alerts; spurious manufacturers are labelled "as claimed on the label". Record ids
  are hashes of month, product, batch and lab (the database exposes none for NSQ rows). Evidence
  links point to the public database page.
- **Consequences:** 2,496 current alerts instead of 439, up to Aug 2026. Matching is still by
  product-name text and batch; State lab submissions can arrive late, so recent months grow.

## ADR-022 Interactive views: overview, interaction map, compare, profiles, insights, saved checks
- **Context:** Users asked for a more interactive app with visualisations that stay easy to use
  on cheap phones.
- **Decision:** Hand-written SVG/HTML charts (no chart library: small bundle, no slow install)
  following the dataviz method: one y-axis, thin marks with 4px rounded data ends and 2px
  surface gaps, hairline warm grid, a legend for 2+ series, hover/tap/arrow-key readouts, and a
  table view for every chart. Colours were run through the palette validator: India series
  #2A8C6B / #C4553A and a single-hue US ramp pass all checks; severity keeps its status tokens and
  always carries an icon and text label (the map also encodes severity by line width and dash).
  New endpoints: `/insights/alerts` (monthly counts, most-flagged ingredients, with a caveat that
  counts are reports, not quality rates) and `/ingredients/{rxcui}` (classes, interactions by most
  severe level per partner, rule groups, contexts, alert history). Counting lives in the pure
  `app/core/insights.py`. CDSCO expired batches are now kept (`recall.expires_on`) for the
  history; matching still ignores them. "Compare without a medicine" re-runs the check on a
  subset and states it is not advice to stop or change anything. Saved checks are opt-in,
  localStorage only, medicine names and optional patient details only.
- **Consequences:** Browser audit covers 21 screens (axe WCAG 2.2 AA, 44 px targets, no overflow,
  no JavaScript errors): 0 problems. The interaction map gets crowded past ~8 medicines; the list
  view stays readable at any size.

## ADR-023 Live features: alert watch, pack scanning, sharing
- **Live alert watch:** a background task re-runs the CDSCO ingest every `LIVE_REFRESH_HOURS`
  (default 6; first run 2 minutes after start; also on request, rate-limited 3/hour). A record's
  `first_seen_at` is carried across re-ingests (`FirstSeen`), so "new" means newly published since
  we last looked; a first-ever load marks nothing new. New alerts are pushed over Server-Sent Events
  (`/api/v1/live/stream`; gzip skips event streams; keep-alive every 20 s; works through the
  single-address proxy). The browser matches alerts to its own medicines and saved checks: brand
  name in the alert = "names your medicine"; same ingredient = "another product". The server is
  never told what anyone takes. Notifications are opt-in. US recalls are not refreshed live (the
  openFDA bulk file is large); the page says so.
- **Pack scanning:** the browser's BarcodeDetector (camera or photo) or typed text; a pure parser
  reads GS1 element strings ((01) GTIN, (17) expiry, (10) batch, (11), (21)) and the text/URL
  formats of Indian QR codes, never inventing a field. Expiry is judged by month; the batch is
  checked with the normal `/check` call. Copy everywhere: a readable code is not proof a pack is
  genuine.
- **Sharing:** the list is base64url JSON in the URL fragment (never sent to a server), patient
  details only if ticked, strictly validated on open. QR codes come from a small built-in encoder
  (byte mode, level M, automatic version and mask), checked by decoding its output with OpenCV.
- **Voice input:** Web Speech API in en-IN (medicine names are written in Latin script), after a
  one-time notice that the browser may send audio to its speech service; text only fills the box.
- **Consequences:** Browser audit: 27 screens, 0 problems. Camera scanning depends on browser
  support (Chrome on Android, Safari 17+); elsewhere the typed path is shown.

## ADR-024 Closing gaps: allergies, "no data" notes, live US recalls, more brands
- **Allergies** (patient details): the user picks the allergy as a medicine, so it maps to
  RxNorm ingredients. Rule table v2 adds `allergy`: same ingredient → contraindicated
  (`ALLERGY_INGREDIENT`); same group → major (`ALLERGY_GROUP`) for penicillin, cephalosporin,
  sulfonamide antibacterial and NSAID groups only. Combination ATC codes (J01CR, J01EE) are left
  out because they also list sulbactam and trimethoprim. Evidence: the class records of both
  ingredients plus the rule. No penicillin–cephalosporin cross-group flag (low cross-reactivity;
  it would add noise). Allergies travel in shared links (validated) and saved checks; offline
  checks ignore them and say so.
- **"No interaction data"**: ingredients with no interaction record in any dataset are listed
  in `no_interaction_data` and named on the results screen, so silence about them is not read as
  safety. Computed on the server from the interaction table and offline from the pack.
- **Live US recalls**: the live refresh also asks the openFDA enforcement API for reports from
  the last 90 days and adds only recall numbers we do not have (nothing is changed or deleted;
  each is stamped first-seen now and pushed like CDSCO alerts). One source failing does not stop
  the other. The bulk file stays the source of the full history.
- **More brands**: 22 brands added (48 total), each with a pharmacy-listing source fetched and
  checked by `india_brands verify`. Rows whose source disappears fail verification and are not
  loaded (Storvas CV 10 moved to a MediBuddy listing when its Apollo page returned 404).
- **Two bugs found while adding brands:** (1) the CDSCO "BRAND (Generic)" split treated any
  name the normaliser recognised as the generic, so once Telma H became a curated brand its alert
  stored the generic text as the brand; the split now asks whether the recognised name is a brand
  or an ingredient. (2) The CDSCO loader deleted its old rows before downloading and parsing, so
  a stalled download in a live refresh held those locks open (seen once: 40 minutes, blocking
  nothing visible because the delete was uncommitted); the delete now runs just before the
  inserts. `india_brands verify` retries timeouts (not 404s).
- **Not done**: a JavaScript barcode decoder for browsers without BarcodeDetector (adding a new
  third-party package was not approved in this session); dose checks (no trustworthy free dose
  dataset); recall checks offline (would need a second recall matcher and roughly double the
  pack).

## ADR-025 Printed or typed prescriptions only (no handwriting)
- **Context:** handwritten prescriptions are often illegible even to people; a misread medicine
  name gives a wrong safety answer. The project owner decided the app must not read them.
- **Decision:** only printed or typed prescriptions are scanned.
  1. The Scan screen states this, links to typing instead, and the photo button appears only
     after the user ticks "This prescription is printed or typed, not handwritten."
  2. Page gate: if the median OCR line confidence is below 75, the server returns no lines at all
     (`not_printed`); the screen says nothing was read and offers typing.
  3. Line gate: a line below 80 is returned with no text and no name match (`unreadable`); a
     possible medicine line keeps only its photo crop and a box to type it; unclear header lines
     (patient, doctor, clinic) are dropped without a warning. This covers a medicine added by hand
     to a printed form.
  4. A name match needs OCR confidence 85 (was 75) to be offered as a one-tap add.
  5. The optional vision-LLM engine (ADR-017) is removed: its only advantage was handwriting,
     and its fixed per-line confidence would be refused by the gates anyway.
- **Evidence (evaluation/eval_ocr.py, synthetic pages):** printed pages had page medians of 94.0+
  and every printed medicine line scored 84.8+, so the gates refused 0% of printed lines (100%
  still found, 0 wrong). Handwriting-style fonts: 17.7% refused, 0 wrong. The fonts are far
  neater than real handwriting and overlap with print, so **confidence alone cannot detect
  handwriting**; the user's confirmation and per-line photo check remain the main safeguard.
  The evaluation now pairs lines by raw OCR text (scoring only), because refused lines carry no
  text; pairing by the returned text had produced false "wrong auto-accept" counts.
- **Consequences:** handwritten prescriptions must be typed (voice input still works). Real
  phone photos of printed prescriptions may score lower than synthetic pages; if real use shows
  printed pages refused, lower the page gate only with new evidence.

## ADR-026 Required, detailed patient profile; no trained outcome model
- **Context:** the project owner asked for patient details to be required and hospital-level
  detailed, and suggested training a model on patient details to predict how medicines will react
  in a particular patient.
- **Decision (profile):** the Check page now requires: age (years), sex, pregnancy (women 10-55:
  yes/no/not sure), breastfeeding (women 12-55), kidney problems and liver problems
  (no/yes/don't know), health conditions (from a list, or "no other known conditions") and
  allergies (or "no known medicine allergies"). Optional: serum creatinine. "Not sure"/"don't
  know" is checked as if present (the safer side) and the answer says so. No names, ID numbers,
  addresses or free text are collected (rule 5), and nothing is collected that the check does not
  use (weight and height would only matter for dosing, which is not checked).
- **Data:** VA MED-RT "contraindicated with" diseases were already fetched (RxClass) but only the
  pregnancy/kidney/liver ones were kept. All are now stored (`context_note.context =
  "disease:<MED-RT id>"`, migration c4e1d2a7b9f3): 3,323 drug-disease records over 571 diseases
  for our ingredients. `app/core/patient/conditions.yaml` maps 43 plain-language conditions (8
  groups) to MED-RT disease names; age bands and breastfeeding map to MED-RT's age and lactation
  concepts. `tests/db/test_patient_real.py` checks every name exists. Generic "drug
  hypersensitivity" entries are skipped (the allergy check covers them).
- **Kidney function:** with creatinine, age and sex (female/male, adults only) the race-free
  CKD-EPI 2021 equation (Inker et al., NEJM 2021) gives an eGFR; below 60 is checked as reduced
  kidney function. It is shown with its formula, never used for dosing.
- **Output:** each match is a "listed as not suitable ..." card citing the MED-RT record; the
  results page lists what was checked for this patient and any assumption. Wording template fixed
  ("not suitable during pregnancy", not "for people with pregnancy").
- **Not done: a trained model.** Predicting how a particular patient will react needs
  patient-level outcome data (who took what, with which conditions, and what happened). No such
  data is freely and lawfully available to this project (hospital records need ethics approval
  and data agreements; MIMIC-style datasets are US ICU data under credentialed licences). Training
  on invented data would break rule 6, and a model's prediction cannot cite a source record (rule
  3). A model that tells a pharmacist "this patient will react badly" would also be a medical
  device needing clinical validation. The profile therefore selects which *sourced* warnings apply;
  it does not predict outcomes, and the results page says so.
- **Consequences:** a check takes longer (the form must be completed); offline checks still ignore
  patient details and say so. Old share links and saved checks open with the profile incomplete,
  and the user is asked to complete it. Condition labels come from the server in English.

## ADR-027 Roles, already-taking medicines, review record, and patient checks offline
- **Context:** the project owner raised two objections: the app read as if only pharmacists could
  use it (nurses give medicines too), and pharmacists already check medicines, so what does it add?
  Reviewing the app against them also showed a safety gap: offline checks ignored allergies and
  every patient detail the form requires.
- **Answer to "what does it add":** it is a second check, not a replacement. It helps where memory
  and a single prescription cannot: batch numbers in thousands of official alerts, medicines
  prescribed elsewhere, every pair in a long list, patient-specific contraindications, and a
  sourced record. The About page says this and also says that it has not been tested in working
  pharmacies or wards, so no claim is made that it reduces errors.
- **Decision:**
  1. **Role** (pharmacist, nurse, student): a per-device display preference. The checks, warnings
     and severities are identical for every role. Nurses also get a bedside checklist (patient,
     medicine, dose, route, time, reason, record) that the app states it cannot check for them;
     students see the sources opened. Warning wording is now "given or dispensed" for everyone.
  2. **New today / already taking** on each medicine. Warnings joining the two are labelled and
     counted. Nothing is hidden, reordered or downgraded because of it.
  3. **Message for the prescriber**, in situation-background-assessment-request order, built from
     templates and the sourced findings only. It recommends nothing and leaves the patient's name
     for the user to add outside the app (rule 5).
  4. **Review record**: per warning, "I knew this / New to me" and what will be done. Answers stay
     in the tab and appear on the printout. "Finish review" adds four counts (no medicines, no
     patient details) to totals on the device, so a pilot can measure honestly whether the app
     tells professionals anything new, instead of us assuming it does.
  5. **Offline patient checks**: the pack now holds the MED-RT contraindications the form can
     trigger, the condition list and the allergy rules. The TypeScript port is held to the Python
     engine by 13 shared patient cases and by 500 random real-data cases (`offline_parity.py`).
     Packs saved earlier still work and say that patient details were not checked.
- **Checklist source:** "The nine rights of medication administration: an overview", British
  Journal of Nursing, 2010 (PubMed 20335899). Its abstract, which is what we read, names the five
  traditional rights plus documentation and reason; those seven are used.
- **Still open:** no study with real pharmacists or nurses; no dose checks (no trustworthy free
  dataset); recalls are not checked offline; 48 Indian brands; Hindi/Kannada need a native
  speaker; the name evaluation predates the larger brand table.

## ADR-028 A different home screen for each role
- **Context:** after ADR-027 the role changed only small details; everybody still landed on the same
  check form. The project owner asked for three dashboards that each solve a practical problem.
- **Decision:** `/` shows a home screen for the chosen role; the check tool moved to `/check` and is
  one tap away for everyone. Checks, warnings and severities remain identical for every role.
  1. **Pharmacist, shelf watch.** Problem: alerts are published after stock has been bought. The
     batches on the shelf are kept on the device and compared with the alert data by
     `POST /api/v1/stock/check` (at most 100 packs, stores nothing), again when alerts refresh.
     States: listed, expired, expiring within 3 months, not checked, not listed. A batch under 5
     characters, or any batch while offline, is shown as not checked, never as clear. Pasted lines
     whose name is not recognised with confidence are handed back, not guessed (rule 8).
  2. **Nurse, medicine round.** Problem: several patients, several medicines, one person. Each
     patient is a checked list with a number. The nurse copies due times from the order; the app
     suggests no time or dose. Serious warnings appear beside the medicine that is due. Marks and a
     handover note help memory; they do not replace the medicine chart, and the screen says so.
     Data is kept in the browser tab only and has no field for a name or bed (rule 5).
  3. **Student, practice cases.** Problem: reading lists does not train recognition. Questions are
     built on each start from a live check of common medicines, so every answer is a current,
     sourced finding. Minor and ungraded pairs, and medicines without data, are not asked. "Nothing
     listed" always carries the not-proof-of-safety note (rule 7).
- **Consequences:** shelf watch and practice need a connection; expiry dates still work offline. The
  round is lost if the tab closes, which is the price of storing no patient data. There is no
  shared ward or shop account. None of the three has been tried by working pharmacists or nurses.

## ADR-029 The check on every home screen; a case study sheet instead of the quiz
- **Context:** ADR-028 moved the check behind a tab. The project owner read that as the main feature
  having been removed, and asked what a student would do with ten questions. Both were fair.
- **Decision:** (replaces the "check tool is one tap away" and "student, practice cases" parts of
  ADR-028)
  1. Medicines, patient details and "Check safety" are at the top of every role's home screen, as one
     shared component. The shelf and the medicine round follow, with a link to them at the top. The
     Check tab is gone; `/check` remains for lists arriving from a photo, pack, profile or round.
  2. The quiz is removed. Pharmacy and nursing courses ask for case presentations, so the student's
     result can be opened as a **case study sheet**: patient, medicines with FDA/ATC class, problems
     ranked by severity with numbered references, and a list of what the student must work out
     (indication, dose, monitoring, advice, plan). It is built only from the check and its sources and
     can be copied or downloaded as an HTML page that Word opens. Three example patients are made up
     and labelled so; their answers come from the normal check.
- **Found while checking the output:** the badge "Do not combine" also appeared on a single medicine
  unsuitable for a condition or allergy; it now reads "Not suitable for this patient". MED-RT does not
  list NSAIDs against peptic ulcer, so no such warning appears; the results page and the sheet now say
  that a missing warning does not rule out a problem.
