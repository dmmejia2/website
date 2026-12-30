# Daniel M. Mejia | Personal Website (Vite)

Static site with **Vite 6**, **TypeScript**, and vanilla HTML/CSS. Hybrid multipage layout: brand-led Home plus deep pages for About, Teaching, Research, Impact, CV, and Contact. Content lives in `src/data/` so you can update copy without touching layout code.

## Commands

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
npm run preview
```

Artifacts go to `dist/`.

## Data files

| File | Purpose |
|------|---------|
| `src/data/courses.ts` | Course cards on Teaching |
| `src/data/impact.ts` | Impact initiatives: tier, role, summary, outcomes, optional link |
| `src/data/studies.ts` | Active IRB / sponsored studies on Research |
| `src/data/publications.ts` | Publications list: optional `href` per row for DOI / ACM DL |
| `src/data/research.ts` | Research areas: agenda question + description + tags |
| `src/data/cv.ts` | Education, skills, positions, grants; `cvPdfHref` for PDF |
| `src/data/now.ts` | Dated updates (home preview + `#updates`) |
| `src/data/students.ts` | Office hours + advising pathways |
| `src/data/contact.ts` | Contact rows and form audiences |

## Assets

- Headshot: `public/daniel-mejia-headshot.png`
- CV PDF: `public/cv-daniel-mejia.pdf`

## Contact

Links render from `src/data/contact.ts` (email, LinkedIn, GitHub, Google Scholar).

## Travel Wrap-Up (`/travel/`)

Prototype pages that turn a spreadsheet of trips into a year-in-travel recap and an animated map video. The nav bar's “Travel” link, the home hero's “Travel Wrap-Up” button and a footer link open `/travel/`, a picker with a thumbnail for each version:

| URL | Version | Page |
|-----|---------|------|
| `/travel/a/` | A · Neon Globe | `travel/a/index.html` + `src/travel/main.ts` |
| `/travel/b/` | B · Travel Journal | `travel/b/index.html` + `src/travel/journal.ts` |
| `/travel/c/` | C · Fusion (A + B) | `travel/c/index.html` + `src/travel/fusion.ts` |

- The picker is `travel/index.html` + `src/travel/hub.css`; thumbnails live in `public/travel/thumbs/` (1200×750 screenshots of each version with sample data).
- Folder URLs without a trailing slash (`/travel`, `/travel/c`) and the old `/travel/v2/`, `/travel/v3/` redirect to the right page: via `vercel.json` in production and a small plugin in `vite.config.ts` for `npm run dev`/`preview`. Without it those URLs fell back to the main site, whose router jumped to `#home`.
- All pages are Vite inputs in `vite.config.ts`; shared code is in `src/travel/`.
- Import `.xlsx`, `.csv`, or a **session file** (`.json`). Only **Date**, **From** and **To** are required on a spreadsheet. Download the template from the page. Optional columns are picked up when the headers match: gate and scheduled times, airborne and taxi minutes, delays and their causes, aircraft type, registration, tracked miles, filed altitude and speed, award miles, and loyalty totals. A workbook can keep those on later sheets; rows are joined by an ID column or by date plus flight number. Gate time is preferred over takeoff, and a gate-to-gate duration is kept as the time in transit.
- From/To accept IATA (`ELP`), ICAO (`KELP`), cities (`Cusco, Peru`, `Santa Fe, NM`) or explicit lat/lon columns.
- Modes: flight, bus, car, train, boat, other.
- Video renders on a canvas and encodes to H.264 MP4 with WebCodecs (`mediabunny`), with a real-time MediaRecorder fallback.
- Nothing is stored in the browser or on the server. Older “remember my trips” data is deleted on the next visit. **Download session** writes one JSON file: a short note, a CSV copy of the trips, the resolved trips, your settings, and the recap numbers already computed. Drop that file back onto any version later and the same recap comes back without resolving places or recalculating. **Save to Excel** writes the trips and the current choices, including Customize checkboxes. Importing that workbook brings the trips and those choices back, then calculates the recap again.
- Every version has **Plane speed** (¼× to 2×, default ½×; longer trips always take longer than short ones) and **Camera** (Frame each trip, Follow plane, No zoom). Both are `pace` and `camera` options on the renderers.
- Version C has a **Customize** panel: pick fast facts (catalog of ~80 in `src/travel/facts.ts`) for the receipt, the Highlights cards and the video's receipt slide, reorder the receipt, choose video chapters, intro title and overlays, include/exclude travel modes, set the home base, switch miles/kilometers, sort the trip list and show/hide recap sections. Those choices last for the visit, and they travel with both the session file and **Save to Excel**. **Save settings** updates the preview. **Make now** renders the video; **Download video** saves the file. **Download receipt image** saves the Fast facts receipt as a PNG.
- Add `?sample` to any version's URL (e.g. `/travel/c/?sample`) to load the sample itinerary on open.
- **Version B** (`/travel/b/`, “Travel Journal”) is a second full interface for comparison: light paper/journal look, ticket ledger, phone preview with chapters, a magazine-style recap, and its own video style (flat map, boarding passes, passport stamps, departure board). Page: `travel/b/index.html` + `src/travel/journal.ts`; video: `src/travel/renderer-journal.ts`. It shares the importer, stats, template and exporter with Version A.
- **Version C** (`/travel/c/`) combines A and B: A's dark neon look with every component from both. Video style picker (Fusion A+B, Globe A, Journal B). Globe A keeps its route headline and running miles, legs, and countries, and shows the airline mark and name for the flight under way. The Fusion video (`src/travel/renderer-c.ts`) puts B's boarding passes, odometer, stamps, departure board, receipt and luggage tag on A's globe and gradient slides, and ends with A's summary plus a passport page. The page (`src/travel/fusion.ts`) has ticket/table trip views, search and mode filters, an add-trip dialog, chapters, a recap with A's highlight cards and B's route map, board, calendar, stamps and receipt.
- Airport data in `public/travel/places.json` comes from OurAirports (public domain); regenerate with `scripts/build-travel-places.mjs`.

## Hosting (Vercel)

Connect the repo in Vercel. `vercel.json` sets **framework** to Vite, **build command** to `npm run build`, and **output directory** to `dist`. Leave **Root Directory** as the repo root.

After the first deploy, optionally attach a custom domain in the Vercel dashboard. Then set absolute `og:url`, `og:image`, `canonical`, and JSON-LD URLs in `index.html` to that origin (social crawlers prefer absolute URLs).
