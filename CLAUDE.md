# TWF Dashboard

Watershed Foundation (TWF) dashboard. React + Vite + TypeScript, Supabase, react-router.
Deployed as static files to twf.ecologik.net on Jon's GreenGeeks cPanel VPS (vps.ecologik.net), behind Sucuri. Repo: ecologik/twf.

## Commands
- `npm run dev` — dev server at http://localhost:5173
- `npm run build` — outputs `dist/`

## Env
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` go in `.env.local` (never committed; see `.env.example`).
- Only the anon key in frontend code. The service_role key never goes in React or any `VITE_` variable, only in Edge Function secrets.

## Supabase
- Project URL: https://jhowpquqdmdjwviqnjll.supabase.co (separate project from Reliance).
- Every table gets RLS plus at least one policy (RLS with zero policies silently returns empty results).
- Schema changes live as SQL files in `supabase/migrations/`.
- Edge Functions deploy with `npx -y supabase functions deploy <name>`.

## Fonts
Montserrat (headings, top bar) and Source Sans 3 (body, tables, forms), self-hosted via `@fontsource-variable/*` imported in `src/main.tsx`. Use `var(--font-heading)` / `var(--font-body)` from `src/index.css`.

## Routing
Client-side routes rely on `public/.htaccess` (SPA rewrite). Don't remove it. It also sends `Cache-Control: no-cache` for `index.html`, so Sucuri and browsers pick up each deploy. Hashed `assets/` files stay cacheable.

## Deploy
- Deploy with `.\deploy.ps1` (PowerShell, from Jon's PC). It refuses to run with uncommitted changes, since a local build ships the working tree, not git. Then it runs `git push`, builds, and uploads `dist/` to `~/public_html` over SSH with `~/.ssh/twf_deploy`. It never touches `.well-known` (AutoSSL) or `cgi-bin`, or `public_html`'s own permissions (750).
- `.github/workflows/deploy.yml` is a manual-only (`workflow_dispatch`) backup. The VPS firewall only allows SSH from Jon's IP, so GitHub's runners can't connect. Don't re-enable the push trigger unless that changes.

## Auth and roles
- Sign-in with Google or email + password (Supabase Auth, email must be confirmed). New users get a `profiles` row with role `pending` and see nothing until an admin picks `admin` (whole dashboard), `board` (Board section only) or `denied` on `/admin/users`.
- Nothing happens until the email is confirmed (Google sign-ins arrive confirmed). Then emails in `signup_approvers` become admin, and anyone else triggers a SendGrid email from the `notify-signup` Edge Function to approvers with `receives_emails`. Supabase Auth's own emails go through SendGrid SMTP. Deploy `notify-signup` with `--no-verify-jwt` (the database trigger calls it).
- Roles are enforced in RLS. Every new table's policies use `public.is_admin()` or `public.is_board_or_admin()`, never a bare `to authenticated` (pending users are authenticated). Frontend `RequireRole` is only for the UI.
- Setup steps (Google Cloud, Supabase, SendGrid): `docs/auth-setup.md`.
- Browse Drive: one Google service account that TWF's projects folder is shared with, read-only. The `drive-folders` Edge Function (admins only, JWT checks on) holds its key in the `GOOGLE_SERVICE_ACCOUNT` secret and lists folders under `DRIVE_ROOT_FOLDER_ID`. Staff never sign in to Google for it. Setup: `docs/drive-setup.md`.
- Cover image: "Choose from Drive" opens the project's Drive folder (images only, its sub-folders allowed). The same function copies the picked image (a 1600px Drive thumbnail) into the private `project-covers` Storage bucket and sets `projects.cover_path` with the service role; admins read it through signed URLs. Staff can't write the cover columns directly.

## Maps
Leaflet via react-leaflet (`src/map/`), no API key: OpenStreetMap streets plus Esri World Imagery satellite. The Projects pages are lazy-loaded so the map library stays out of the main bundle. A project's Map tab draws shapes with Leaflet-Geoman and stores them as GeoJSON in `projects.map_shapes`; `src/map/exportPng.ts` turns the current view into a PNG Blob (tiles load with `crossOrigin` so the canvas can be exported). Each shape's `properties.practice` is an id from the `practice_types` table (admins edit it at `/admin/practices`, with a colour each); `/map` shows every project's shapes filtered by practice. Faint HUC watershed outlines (USGS WBD service, no key; HUC-10, or HUC-8 when zoomed out) are an overlay in `BaseLayers` (`src/map/HucLayer.tsx`). A project's HUC-10 (`projects.huc10`, names, generated `huc8`) is looked up from its pin in the browser (`src/map/huc.ts`) when the project is saved; Projects and `/map` filter by watershed. Fake sample projects live in `supabase/seed/fake_projects.sql`, with fake stages in `supabase/seed/fake_stages.sql` (run by hand, never a migration).

## Projects list
Each project has a `stage` (seven steps in `src/pages/projects/stages.ts`, mirrored by a check in the database; the project page's stage rail saves on click). The Projects list shows Stage, Watershed and Project type (the practice types of the project's map shapes and load model entries), filters by watershed and by stage and type pills, and keeps its map hidden until "Show map".

## Load model
A project's Load model tab imports results from an EPA Region 5 load-reduction workbook (.xlsm), parsed in the browser by `src/loadModel/` (its own small zip/XML reader on `fflate`; never runs formulas or macros). It reads the values Excel saved, at fixed cell addresses checked against each tab's labels, and saves one `load_model_entries` row per BMP. Practice and life span aren't in the workbook: staff pick them from `src/loadModel/practices.ts` (state guidance list, copied from the prototype). The model itself is not built (TWF's contract dropped it). Workbook sources are pluggable (`src/loadModel/sources.ts`) so Drive can be added later. Each entry also carries a map `practice_type` (suggested from the practice); the Map section shows a banner with sediment/P/N totals for the practice types shown, totals per type in the filter list, and per-project totals on pins.

## Public map
`/public` is the only page open without signing in (route outside `RequireRole`). It shows one pin per project with `projects.is_public` (the "Show on public site" checkbox on the project page and the Projects list's Public column) and a card per project below the map (description cut to 160 characters); a pin or card opens a drawer fixed to the browser's right edge (full width on phones). Anonymous visitors never read `projects` directly: their only access is the `security definer` function `public.public_projects()`, which returns a fixed list of safe columns plus practice types and load totals. To show a new field publicly, add it to that function (new migration) and to `PublicProject` in `src/pages/public/PublicMap.tsx`. Never add an `anon` policy to `projects` or other private tables. Public photos: when "Show on public site" is ticked, the project page lets admins pick several photos from the project's Drive folder (`PublicImages.tsx`); `drive-folders` copies each into the private `project-images` bucket and adds a `project_public_images` row (admins can only edit caption and order). On `/public` they show as thumbnails under the cover in the drawer (a third of the window wide) and open a carousel with captions; `public_projects()` returns them as `photos`, and a Storage policy (via `public.is_public_image()`) lets anyone sign URLs only for photos of `is_public` projects. Cover images: the function returns `cover_path`, and a Storage policy (via `public.is_public_cover()`) lets anyone sign URLs only for the current cover of an `is_public` project.

## People
`/people` (`src/pages/people/`, admin only) lists `public.people`: one row per person with a `record_type` (staff, farmer, landowner, contractor; mirrored by a check in the database and `RECORD_TYPES` in `types.ts`), title, organization, email, phone and a split address. Type pills and a search box filter it; clicking a row opens a side panel fixed to the right edge to edit. W-9: "Choose from Drive…" opens `DriveDialog` in `file` mode (the `drive-folders` function lists any files with `files: true`) and stores only `w9_drive_file_id` and `w9_file_name`; the W-9 stays in Drive. Staff show "n/a" for W-9. Fake people live in `supabase/seed/fake_people.sql` (run by hand). People are put on projects through `public.project_people` (one row per person per role: lead, farmer, landowner, contractor, contact, `ROLES` in `src/pages/people/links.ts`, mirrored by a check; plus a `note` on why they're on it). The project page's People tab (`PeopleTab.tsx`) adds, re-roles and removes them (and can create a bare new person from a search); the person's side panel lists their projects (`PersonProjects.tsx`) and can add them to one; the People list shows Projects and Roles held. `/people?person=<id>` opens a person's panel. Fake links: `supabase/seed/fake_project_people.sql`. Photos: the panel uploads a photo from the computer (shrunk in the browser to a 600px JPEG, `src/pages/people/photos.tsx`) into the private `people-photos` bucket and sets `people.photo_path` straight away (not part of Save); admins read and write the bucket through Storage policies and see photos via signed URLs. `Avatar` shows initials until there is a photo.

## Contractors
`/contractors` (`src/pages/contractors/`, admin only) lists `public.contractors`, the contracting companies. A contractor person (`people.record_type = 'contractor'`) belongs to one through `people.contractor_id`; unmatched ones get a warning with Match buttons on People and Contractors, and the person panel swaps Organization for a "Contractor company" picker (saving sets `organization` to the company's name). Per company: insurance expiry (expired blocks federal reimbursement; flagged within 60 days), certificate of insurance and company W-9 picked from Drive like a person's W-9 (only Drive file id and name stored), vendor rating (preferred/approved/watch, with a suggestion from the numbers in `types.ts`). Invoice days, on-time %, change orders and contracted-this-FY are typed in by staff until invoices and contracts exist. Thresholds (85% on time, 28 days to invoice) live in `types.ts`. A company's project book and practice types come from projects where its people have the Contractor role. Fake companies: `supabase/seed/fake_contractors.sql` (run by hand after `fake_people.sql`). Logos: the panel uploads a logo from the computer (shrunk in the browser to a 400px PNG so transparency survives, `src/pages/contractors/logos.tsx`) into the private `contractor-logos` bucket and sets `contractors.logo_path` straight away (not part of Save); admins only, signed URLs. `Logo` shows initials until there is one.

## Overview
`/` is the admin landing dashboard (`src/pages/overview/Overview.tsx`, "Overview" first in the grey row). Live tiles come only from existing data: acres and feet measured from `projects.map_shapes` (`src/lib/geo.ts`, spherical, no map library), load model totals, HUC-10 counts, stage counts, data gaps and recent activity. Funding tiles and the expenditure chart are "Not tracked yet" placeholders until the Funding section exists; never put sample numbers on them.
