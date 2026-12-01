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

A standalone prototype page (its own look, not linked from the nav) that turns a spreadsheet of trips into a year-in-travel recap and an animated map video.

- Entry: `travel/index.html`, code in `src/travel/` (registered as a second Vite input in `vite.config.ts`).
- Import `.xlsx` or `.csv`; only **Date**, **From** and **To** are required. Download the template from the page.
- From/To accept IATA (`ELP`), ICAO (`KELP`), cities (`Cusco, Peru`, `Santa Fe, NM`) or explicit lat/lon columns.
- Modes: flight, bus, car, train, boat, other.
- Video renders on a canvas and encodes to H.264 MP4 with WebCodecs (`mediabunny`), with a real-time MediaRecorder fallback.
- Nothing is stored server-side; “Save trips to Excel” exports what you entered so you can re-import later.
- `/travel/?sample` loads the sample itinerary on open.
- **Version B** (`/travel/v2/`, “Travel Journal”) is a second full interface for comparison: light paper/journal look, ticket ledger, phone preview with chapters, a magazine-style recap, and its own video style (flat map, boarding passes, passport stamps, departure board). Page: `travel/v2/index.html` + `src/travel/journal.ts`; video: `src/travel/renderer-journal.ts`. It shares the importer, stats, template and exporter with Version A.
- **Version C** (`/travel/v3/`) combines A and B: A's dark neon look with every component from both. Video style picker (Fusion A+B, Globe A, Journal B); the Fusion video (`src/travel/renderer-c.ts`) puts B's boarding passes, odometer, stamps, departure board, receipt and luggage tag on A's globe and gradient slides, and ends with A's summary plus a passport page. The page (`src/travel/fusion.ts`) has ticket/table trip views, search and mode filters, an add-trip dialog, chapters, a recap with A's highlight cards and B's route map, board, calendar, stamps and receipt, and optional “remember my trips in this browser”.
- Airport data in `public/travel/places.json` comes from OurAirports (public domain); regenerate with `scripts/build-travel-places.mjs`.

## Hosting (Vercel)

Connect the repo in Vercel. `vercel.json` sets **framework** to Vite, **build command** to `npm run build`, and **output directory** to `dist`. Leave **Root Directory** as the repo root.

After the first deploy, optionally attach a custom domain in the Vercel dashboard. Then set absolute `og:url`, `og:image`, `canonical`, and JSON-LD URLs in `index.html` to that origin (social crawlers prefer absolute URLs).
