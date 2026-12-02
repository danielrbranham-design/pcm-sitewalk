# PCM SiteWalk 360 — notes for Claude

Live app: https://danielrbranham-design.github.io/pcm-sitewalk/ (GitHub Pages, branch `main`, folder `/docs`).
**Pushing to `main` deploys to everyone within ~2 minutes.** Run the tests before pushing.

## What it is
Static PWA (no build step, no server). Plain JS in `docs/js/`, styles in `docs/css/app.css`, brand in `docs/theme.css`,
text/IDs in `docs/config.js`. Libraries are vendored in `docs/vendor/` (Pannellum, PDF.js, MSAL).
README.md explains the field workflow and the design decisions in detail.
**Read STATUS.md first**: what is waiting on IT/Daniel, ideas on the table, and what was decided against (don't re-propose).

- `app.js` screens/router · `store.js` IndexedDB on the phone · `ms.js` Microsoft sign-in + Graph (OneDrive) · `shared.js` team job setup
  in the job folder (`SiteWalk 360/_setup/project.json`) · `match.js`/`exif.js` photo↔point matching · `zip.js` walk files · `video.js` video walks (frames from X4 timelapse)
- Microsoft: Entra app "PCM SiteWalk 360" (SPA, single tenant, delegated User.Read + Files.ReadWrite.All). IDs in config.js (not secrets).

## Every change
1. Bump `version` in `docs/config.js` (phones only pick up new files when it changes).
2. If you add a JS/CSS file, add it to `docs/index.html` and the precache list in `docs/sw.js`.
3. Test (from `tools/`): `node devserver.mjs 8771 &` then `node smoke.js http://localhost:8771/ <out>` (strict: any error fails), and
   `node e2e.js http://localhost:8771/ <out> 390 844`, `node e2e_photo.js … 390 844`, `node e2e_backup.js …`,
   `node e2e_onedrive.js …`, `node e2e_team.js …`, `node e2e_video.js …`, `node e2e_path.js …`, `node e2e_desktop.js …` (computer viewing: mouse, keys, Esc), `node test_match.js`, `node test_scale.js`.
   OneDrive tests use a fake Microsoft Graph — real tenant behavior can still differ.
4. Bigger or riskier changes: `tools/publish_test.sh` first → Daniel tries the test copy
   (https://danielrbranham-design.github.io/pcm-sitewalk-test/ — own storage, red TEST COPY label) → then push to `main`.
5. Push to `main`. The app updates itself on the next open (About shows the version; About → Check for updates).
6. Test on a real iPhone when possible — the tests run in Chrome, and iPhone Safari behaves differently (video, storage, updates).

## Rules
- Repo is public: no personal names/emails, real job data, or secrets in code, tests or docs.
- Keep it simple and field-proof ("idiot proof"); plain-English UI text.
- The old claude.ai artifact copy is frozen — don't update it unless asked. (Its Cloudflare/Claude-storage sync code was removed from this repo in 2.8.)
- Words in the UI: **Capture Points**, **Drawing**, **Save** (to OneDrive). One status signal: the cloud light.
