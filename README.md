# PCM SiteWalk 360 — Capture Points

360° photos at **fixed, numbered capture points** on our mechanical drawings, built for documenting work before it gets covered up. Branded for **Paulson-Cheek Mechanical**. The camera is an **Insta360 X4**. It's a web app (PWA): no native app, no camera SDK, no accounts required.

> Sample projects in the app are fictional demo data. Your own projects are real data, stored on the phone and, if you set up team sync, on your company's Cloudflare account.

## How it works in the field

1. **Office, once per sheet:** create a project and upload the drawing (image, or a PDF where each page becomes a sheet). Then tap the drawing to drop points **L1-01, L1-02…** in walking order. You can drag to move, use Earlier/Later to reorder, delete, change the prefix, or renumber. Optionally put a matching sticker on the floor at each spot.
2. **Walk (works with no signal):** open the sheet and tap **Start walk**. The next point pulses orange on the plan.
   1. Stand on it and tap the huge **"I'm at L1-07"** button. That logs the exact time and moves on to L1-08.
   2. Press the X4 shutter.
   3. Use **Skip** and **Back** as needed. Tapping any point on the plan logs it out of order or makes it next. Re-tapping a point replaces its earlier tap.
   4. The screen stays awake where the phone allows it. If the app is closed or reloaded, the walk resumes where it left off.
3. **Import:** in the Insta360 app, select the photos and tap **Export**, which saves them to Photos. Then in SiteWalk tap **Import photos** and select them all.
   - **How matching works:** each photo is matched to the point you tapped just before it, using its EXIF capture time. The camera/phone clock offset is worked out automatically.
   - **Review screen:** summary chips show placed photos, skipped points, logged points with no photo, extra photos and "check time" warnings. Tap a photo, then a point, to move it. Use ×, or adjust the clock ±1/±10 s or switch to *match by order*. Then **Save**.
4. **View:** tap any point to look around in 360. The screen includes:
   - a mini-map with a view cone
   - prev/next buttons
   - walk-date chips that keep you on the **same point**
   - **Compare**: the same point from two walks, split or swipe, with linked look direction.

### iPhone photo mode (no 360 camera)

When starting a walk, choose **iPhone photos** instead of **360 camera**. At each point the big button opens the phone's rear camera. Each photo is saved to that point instantly: no Insta360 app, no export, no import, no time matching.
- Take as many photos per point as you want (ceiling, wall, a close-up), delete any from the thumbnails, then tap **Next**.
- Photos are stored upright at up to 2560 px on the long side, plus a 640 px preview.
- In the viewer, a point with phone photos opens a pinch-to-zoom gallery. Compare, walk files and team sync all include phone photos.
- **360 walks** also have an **"Add a phone photo here"** button for close-ups. These don't add a tap, so time matching for the 360 photos isn't affected. When the 360s are imported, the phone photos are kept, and the 360 view gets a **Photos** button.
- Trade-off: you only see what you pointed the phone at. For full above-ceiling coverage, the 360 camera is still better.

### Words, screens and signals (2.7)

- **One vocabulary:** **Capture Points** (the numbered spots), **Drawing** (a sheet/plan), **Save** (to OneDrive).
- **One status light:** the cloud icon in the header.
  - Green ✓: every walk saved. Blue, spinning: saving now. Amber with a number: walks only on this phone. Amber !: a problem.
  - Tap it to see what isn't saved and save it.
  - It replaces the old "!" marks, warning banners and per-card warnings.
- **Settings** (menu) holds Microsoft OneDrive, automatic saving, originals and updates. **About** is just version and tips.
- **Walk chooser:** **360 video walk** is the recommended first choice, then iPhone photos. X4 photo-by-photo is under *More options*.
- **Haptic tap** on "I'm at …" and "Camera is recording."
  - Android uses the vibration motor.
  - iPhone has no web vibration, so the app flips a hidden toggle switch, which plays the system haptic on recent iOS (18+).
- **No prototype banner.** The sample jobs stay.

### 360 video walks (X4 timelapse)

One video per walk instead of exporting photos one at a time, and no dependence on camera timestamps.
1. **Start walk → 360 video.** Press record on the X4, then tap **● Camera is recording** right away.
2. **Walk.** Tap **I'm at L1-07** as you pass each dot. No need to stop. Passing a dot again (a doorway in and back out)? Tap that dot on the map → **I'm at … now**. Every pass counts as a checkpoint, and the dot's 360 comes from the last pass.
3. **End walk.** Press stop on the camera, then tap **Camera stopped — end walk**.
4. **Import video.** Export the timelapse from the Insta360 app as a **360° video (MP4)**. Don't trim it; on a phone use **4K or 5.7K**. Then pick it.
5. **Line it up.**
   - The app works out the timelapse speed itself: real walk time ÷ video length.
   - It shows the frame at the first dot. Nudge −/+ seconds if it's off (most walks need none), and you can check any other dot.
6. **Make the photos.** A 360 photo at every dot, plus frames every 2, 3 or 5 seconds of walking along the route (or none). The route frames sit on straight lines between the dots and show as small dots on the plan.
   - In the viewer, **‹ ›** steps through the walk frame by frame, and each step faces the way you were walking.
   - **Which way the picture faces:** some X4 footage turns with you; some is direction-locked (it keeps facing one way however you turn). On import the app compares frames before and after each turn on the route to tell which. Direction-locked is the default when it can't tell; the picture's front is assumed to face the way you started walking. If views are off, **Align → Whole walk** on any photo fixes the whole walk.
   - Frames are made on the device (phone or laptop). The video itself isn't stored or uploaded.

**Smarter frames (2.6):**
- **Phone motion sensors.** During a video walk the phone counts your steps and reads its compass (it asks permission once). Between two dot taps, route frames are placed by your steps (stops don't smear frames along the line) and the compass shape of your path (it bends where you turned). Each stretch is then fitted to start and end exactly on the two dots, which cancels compass errors from steel and ductwork.
- **Standing still is skipped.** No steps since the last frame means it's dropped. Without step data, a frame that looks the same as the last one is dropped instead, and the rest are spaced evenly between the dots.
- **Clearest frame.** Each photo is the sharpest, best-exposed of the neighbouring video frames.

Tested with a generated video whose color encodes time: every dot frame came from the exact expected moment. **Not yet tested:** real X4 exports, and how fast iPhone Safari pulls frames from 5.7K/8K 360 video. A laptop is the fallback for big files.

### Auto-upload and the timeline

- **Auto-upload.** When you're signed in to Microsoft and the job folder is set, every finished walk uploads to the job folder by itself. There's no backup screen; a small banner shows progress. Anything not uploaded yet (no signal, or not signed in) is retried when the app opens, comes back to the front, or gets signal. It never opens a sign-in page in the background. Turn it off in **Settings → Saving to OneDrive**.
- **Timeline at a dot.** In the 360 viewer, the clock button lists every date's photo at that dot, newest first. Tap one to jump there, keeping your view direction.

### Full-size originals and backing up (the OneDrive workflow)

**Viewing copies only, by default.** Every photo is stored as a **viewing copy** (4096 px for 360s, 2560 px for phone photos, plus a small preview). That keeps phones and OneDrive small: about 100–150 MB per X4 walk instead of 1–1.5 GB.

**Originals are opt-in:** **Settings → Keep full-size originals** (off by default) also keeps the untouched camera file, byte for byte, and puts it in the walk file. Either way the originals stay on the camera's memory card. If the phone runs out of space, the photo is still placed and the app says the original wasn't kept.

**Originals don't pile up on phones:**
- **X4 originals** stay on the phone only until the walk is saved to OneDrive with originals included. Then they're removed from the phone automatically: they're in that file, and still on the camera card.
- **Opening a walk file** doesn't copy X4 originals onto that phone either.
- **iPhone-photo originals** stay on the phone. They're a few MB each, and the app plus OneDrive are their only copies.

**Backing up is built into the walk:**
1. **The app asks.** Ending a phone-photo walk, or saving imported X4 photos, pops up **"Last step: back up this walk."**
2. **One file.** **Save walk file** builds one `.zip` named after the job, sheet and date (e.g. `250134_M-101_2026-11-30_with-originals_walk.zip`).
3. **Saved to OneDrive.** On iPhone the share sheet opens: tap **Save to Files → OneDrive → the job folder**.
4. **Originals.** When the originals setting is on, **"Include full-size originals"** is checked in the backup dialog, which shows the file size with and without them.
5. **Warnings until it's done.** A walk that isn't backed up shows a **!** on its date, a **"Not backed up yet"** banner with **Back up now**, and a "walks not backed up" count on the home screen. They go away once it's backed up.
6. **Freeing space.** Once a walk is backed up, the sheet's ⋯ menu offers **Free up space: remove originals** (viewing photos stay) and **remove walk from this phone**. Neither is offered for a walk that isn't backed up.
7. **Opening on another phone.** **Open a walk file** (home screen and menu) explains where to look (OneDrive → job folder → `_walk.zip`) and restores the walk, including originals. A walk opened from a backup file counts as backed up.
8. **Saving one original.** The viewer has **Save full-size original** for any single photo.
9. **Large files.** Walk files are written and read in pieces, so a ~1 GB file with originals isn't loaded into memory all at once (a 300 MB entry was tested).

When team sync or the claude.ai online storage is on, walks are already saved online, so the warnings don't show. Backing up is still available from ⋯.
- **Cloudflare sync:** originals upload too.
- **claude.ai link:** originals up to 20 MB (JPEG/PNG) upload. Larger ones stay on the phone and in walk files. On the claude.ai link, **Save walk file** uses the app's own save dialog.

### Direct upload to OneDrive (Microsoft sign-in)

On the hosted app (its own https link, not the claude.ai preview), the backup dialog's main button is **Upload to OneDrive**:
- **First time:** sign in with your work Microsoft account.
- **Every time after:** one tap uploads the walk file. Big files go up in 10 MB pieces with a progress bar, and failed pieces retry automatically.
- **Where it goes:** the project's **job folder › SiteWalk 360**. Every job's walks land in its own job file.

**Job folder at project setup (required):**
1. **Job # is required.** New project asks for the name and **job #**, then goes straight to **Pick the job folder**.
2. **The app searches.** It looks through OneDrive and SharePoint/Teams (Microsoft Search) for folders matching the job # and name, and shows each with where it lives (e.g. *Jobs › Active › 250134 - Riverside Medical Office*). If search can't find it, **paste the folder's link** instead.
3. **Sniff test.** The folder passes if its name or path contains the job #, or at least half the job name's words.
   - **Passes:** you see "✓ Looks right."
   - **Fails:** you see "⚠ This folder doesn't look like …" with the reasons, and must tap **Use it anyway**. The project is then marked "⚠ Confirmed by hand."
4. **Folder created.** The app makes **SiteWalk 360** inside the job folder; that's where walk files upload.
5. **Enforced.** Until the folder is set, the project page shows **Job folder required**. **Start walk** and **Upload** go to the folder picker first.
- **Fallback:** **Save to Files instead** is always there.
- **Checking it:** Settings → Microsoft OneDrive shows the signed-in account and has a **Test connection** button.

**The job folder is the project (team setup, no user accounts):**
- **One job folder = one project.** The first person to set up a job makes the setup. The app writes it into the job folder:

  ```
  <Job folder>/SiteWalk 360/
      _setup/project.json             project info, every sheet, every capture point (who set it up / last changed it)
      _setup/<sheet>-plan.jpg, -md.jpg, -thumb.jpg   the drawings
      250134_M-101_2026-11-30_walk.zip   the walks
  ```
- **Everyone else taps Join a job** on the home screen and types the job #. They tap the folder and see "✓ This job is already set up — by Alex on Nov 30 · 3 drawings · 41 capture points", then tap **Join this job**. They get the same project, drawings and dots, with the same IDs.
  - **New project → same folder** lands on the same "already set up — Join" screen, so nobody can make a second setup of a job by accident.
  - If you'd already added drawings on your phone, joining replaces them. It refuses until any of your walks that aren't backed up are saved.
- **Who can join:** anyone who can open the job folder in OneDrive/Teams. IT's folder permissions are the access control. No app accounts or user list.
- **Edits are shared automatically** (drawings, dots, project info) a moment after you make them.
  - Opening a project or sheet checks for teammates' changes, and the point editor pulls the latest dots before you edit.
  - **Merging:** the newest edit of each sheet wins. Writes use OneDrive eTags, so if two people save at the same moment, the second one merges and retries instead of overwriting.
  - **Offline:** edits are marked "not shared yet" and go up when the phone is back online.
- **Moving a dot that already has photos asks first** ("L1-07 has photos from 3 walks…"). Cancel puts it back. Adding dots never asks.
- **Team walks:** a sheet shows "☁ 2 team walks in OneDrive not on this phone" → **Show** → tap one.
  - The app reads only the viewing copies out of the walk file in OneDrive (HTTP Range requests). A 1 GB walk with originals typically means ~50–100 MB to view. **Originals stay in OneDrive.**
- **Wrong-job protection:**
  - Walk files remember their job folder. Opening one for a job you haven't joined asks **"This walk is for Riverside Clinic (Job # 250134). Join that job?"** instead of making a stray copy.
  - Walks only upload to their own project's folder. If the folder changed mid-walk, the app asks before uploading.
  - The walk screen shows **Job 250134 · Name** across the top.
- **Removing a shared project** from a phone ("Remove project from this phone") never touches the team setup or uploaded walks.

**One-time setup (IT or anyone allowed to register apps in Entra):**
1. Host the app at a real https address (e.g. GitHub Pages: `https://<account>.github.io/pcm-sitewalk/`).
2. Go to Microsoft Entra admin center → **App registrations → New registration**:
   - **Name:** PCM SiteWalk 360
   - **Supported account types:** this organization only
   - **Redirect URI:** platform **Single-page application (SPA)**, set to the exact app address from step 1, trailing slash included. Settings → Microsoft OneDrive shows the exact value to use.
3. Go to **API permissions → Add → Microsoft Graph → Delegated** and add `User.Read` and `Files.ReadWrite.All`, then **Grant admin consent**. No client secret is needed. `Files.ReadWrite.All` also covers searching for the job folder.
4. Copy the **Application (client) ID** and **Directory (tenant) ID** into `docs/config.js` (`msClientId`, `msTenantId`) so everyone gets them. Or enter them once per phone in Settings → Microsoft OneDrive.

These are delegated permissions, so the app acts as the signed-in person and can only reach folders that person can already open.

### Decisions worth knowing

- **Moving a dot that has photos** asks: **Add a new dot here instead** (recommended, keeps comparisons honest) or **Move it** (it was in the wrong place). Each walk remembers where the dots were when it was shot, so moving a dot later doesn't drag old photos to the new spot. New dots always go at the end of the walk order. Dot edits save immediately, and **Done** waits for the save.

- **Clock offset ≈ ±5 s.** Timestamps can't separate the camera clock offset from your tap-to-shutter delay, so the displayed offset includes your usual delay. Matching doesn't depend on it. The test with a true 47 s offset showed **48 s**, and **all 24 photos were placed correctly**.
- **Fallback to order.** If photos have no capture time, or the times are bunched together (which means the Insta360 app wrote the export time instead of the capture time), the app matches by order. It explains why and flags each row for review.
- **One photo per point per walk.** Re-importing replaces that point's photo. Extra photos are only kept if you move them onto a point.
- **Big X4 photos are shrunk on the phone.** 72 MP (11904×5952) photos are downscaled to 4096×2048 on the phone itself, using `createImageBitmap` resize so the full 72 MP bitmap isn't held in memory, with a canvas fallback. A 1024×512 preview is also made. 4096 px is the safe texture size for iPhone WebGL. Non-2:1 images are rejected with a message.
- **View direction ("align").**
  - Each photo's direction defaults to **"camera faced the direction of travel"**: yaw 0 points toward the next capture point.
  - If a view is off, tap **Align** in the 360 viewer, center the crosshair on the reference point, and apply it to **this photo** or the **whole walk**.
  - A whole-walk alignment is remembered as the sheet's default for future walks.
  - Compare links views by plan heading, so walks with different camera orientations still line up.
- **Sample projects are read-only**, but you can run real walks on sample sheets to try the field flow.
- **Team sync is optional and auto-detected.** If `/api/health` answers, sync turns on. Otherwise the app is 100% local, which is the case on GitHub Pages, the claude.ai preview and local servers.

## Where data is saved

| How the app is opened | Where your projects live |
|---|---|
| claude.ai link (the preview) | **Online, with the app.** The page's built-in claude.ai storage holds records (`db`) and photos and drawings (`assets`). Projects come back after the app is closed and show on any phone that opens the link signed in. Read/write needs **Contributor** or **Editor** access; Viewers and outside visitors see no job data. |
| GitHub Pages / any static host | On the phone only (IndexedDB). Use walk files to share. |
| Cloudflare Pages with the sync Function | On the phone, synced to your R2 bucket (see below). |

In every mode, changes queue on the phone first and upload in the background, and a walk in progress is saved as you go.

## Sharing walks

- **Export walk file** (⋯ menu on a sheet): one `.zip` containing `walk.json` (project, sheet, points, taps, alignment), the drawing and the photos. On iPhone it opens the share sheet (AirDrop, Mail, Files).
- **Open a walk file** (menu): imports it, creating the project and sheet if they're missing, or adding the walk to the existing sheet. It's a standard zip that any unzip tool can open.
- **Team sync (optional):** see below.

## Test copy

A second copy of the app runs at `https://danielrbranham-design.github.io/pcm-sitewalk-test/` (repo `pcm-sitewalk-test`, GitHub Pages from `main` / root).
- It keeps **its own storage** on the phone, separate from the real app, shows a red **TEST COPY** label, and is "SiteWalk TEST" on the Home Screen.
- Publish the current code to it with `tools/publish_test.sh`, try it, then push to `main` for everyone.
- For Microsoft sign-in there, the test address is also listed as a **Single-page application** redirect URI on the Entra app.
- It uses real OneDrive, so test on test jobs and folders.

## Branding

| What | Where |
|---|---|
| Colors, fonts, logo file paths | `docs/theme.css` |
| Product name, company name, prototype label, version | `docs/config.js` (bump `version` to update installed phones) |
| Home-screen name | `docs/manifest.webmanifest` |

## Deploy

### Option A: GitHub Pages (local-only mode, free)

1. Create an empty repo on github.com and push: `git remote add origin https://github.com/<you>/pcm-sitewalk.git && git push -u origin main`.
2. Repo **Settings → Pages → Deploy from a branch → `main` / `/docs` → Save**.
3. About a minute later, open `https://<you>.github.io/pcm-sitewalk/` on the iPhone in Safari and tap **Share → Add to Home Screen**.

### Option B: Cloudflare Pages + team sync (recommended for real use)

This adds shared storage so everyone sees every walk, with company-email sign-in. Menu names in Cloudflare's dashboard change from time to time; the steps below were current when written.

1. **Account:** sign up at dash.cloudflare.com (free). R2 asks for a payment method even when usage stays inside the free tier.
2. **Storage:** **R2 Object Storage → Create bucket**, named `pcm-sitewalk`. Use the default location and Standard storage.
3. **Site:** **Workers & Pages → Create → Pages → Connect to Git**, then pick this repo.
   - Framework preset: **None**
   - Build command: *(blank)*
   - Build output directory: **`docs`**
   - Root directory: *(blank)*

   Save and deploy. The `functions/` folder (the sync API) is picked up automatically.
4. **Connect storage to the site:** Pages project → **Settings → Bindings → Add → R2 bucket**, with variable name **`BUCKET`** and bucket `pcm-sitewalk`.
5. **Require sign-in:** Pages project → **Settings → Variables and Secrets → Add**: `REQUIRE_ACCESS` = `1`.
6. **Redeploy:** go to **Deployments → ⋯ → Retry deployment** so the binding takes effect.
7. **Company-only sign-in (Cloudflare Access):**
   1. Open **Zero Trust**, pick a team name and choose the **Free** plan (up to 50 users).
   2. Go to **Access → Applications → Add an application → Self-hosted**.
   3. Domain: `<your-project>.pages.dev`.
   4. Policy: **Allow**, Include **Emails ending in** `@<your company domain>`.
   5. Login method: **One-time PIN** (an emailed code; nothing to set up).
8. **Check it:** open the site, sign in with your work email, then go to **About**. It should say **Synced** and show your email. Optional: add a custom domain in Pages → Custom domains, and add that domain to the Access application too.

**How sync behaves:**
- Changes queue on the phone and upload in the background. They resume after signal loss, retrying with backoff every time the phone comes back online.
- Other phones pull updates when the app opens and every 5 minutes.
- A walk in progress is never overwritten by a pull.
- Conflicts resolve last-write-wins per project, sheet or walk.

### Monthly cost estimate

Assumptions: 5 active projects, about 3 floors each, ~30 points per floor, weekly walks. That's ~450 photos a week at about 2.5 MB each (full + preview), roughly 1.1 GB/week or ~58 GB after a year.

| Item | Pricing (checked Nov 2026) | Estimate |
|---|---|---|
| R2 storage | $0.015/GB-month, first 10 GB free; no download (egress) fees | ~$0 for the first ~2 months, ~$0.70/mo by month 12, ~$1.60/mo by year 2 if nothing is deleted |
| R2 uploads/reads | Class A $4.50/M (1M free), Class B $0.36/M (10M free) | ~4–5k uploads/month, so **$0** |
| Pages + Functions | Static files free; Functions use the Workers free plan (100k requests/day) | **$0** |
| Cloudflare Access | Free plan up to 50 users; $7/user/month above that | **$0** up to 50 people |
| **Total** | | **About $0–2 per month** |

The real costs are someone's time to set it up (about 30–60 minutes following the steps above) and an owner to keep it running.

## Testing (what was run)

Run from `tools/` (needs Python 3 with Pillow, Node 18+ and Playwright):

```bash
python3 make_testset.py                       # synthetic X4-style photos + tap log
node test_match.js                            # 22 unit checks: EXIF, matching, zip
node devserver.mjs 8771 --no-api &            # local-only server
node e2e.js http://localhost:8771/ <outdir> 390 844     # phone
node e2e.js http://localhost:8771/ <outdir> 1440 900    # desktop
node devserver.mjs 8772 &                     # server running the real sync Function + in-memory R2
node e2e_sync.js http://localhost:8772/ <outdir>
node e2e_photo.js http://localhost:8771/ <outdir> 390 844   # iPhone photo mode (also 1440 900)
node e2e_artifact.js http://localhost:8771/ <outdir>        # claude.ai storage: survives closing the app
node e2e_backup.js http://localhost:8771/ <outdir>          # originals + OneDrive backup workflow (24 checks)
node test_zipblob.js                                        # walk files with 300 MB entries
node e2e_onedrive.js http://localhost:8771/ <outdir>        # OneDrive upload, auto-upload + job folder vs a fake Microsoft Graph (40 checks)
node e2e_team.js http://localhost:8771/ <outdir>            # two/three people sharing one job setup (31 checks)
node e2e_video.js http://localhost:8771/ <outdir>           # 360 video walks: line-up, frames, still/clearest, steps+compass, viewer, timeline, walk file (39 checks)
```

**Results (headless Chromium):**
- **Unit tests: 22/22.**
  - 25 photos with EXIF DateTimeOriginal, camera clock +47 s, one skipped point, one extra photo: offset estimated at 48 s, **24/24 placed correctly**, the skip and the extra both flagged, no false "check time" warnings.
  - Duplicate re-tap, forced offset, a 3 h clock error, no-EXIF order fallback, export-time detection, zip round trip (verified with the standard `unzip`) and reading other tools' compressed zips all passed.
- **E2E: 36/36 at 390×844 and 36/36 at 1440×900**, no page errors. Covered:
  - Project creation and a 2-page PDF split into sheets.
  - Adding 25 points, plus drag, reorder and auto-labels.
  - Field capture: taps, skip, back, out-of-order logging from the map, **offline** tapping, and a **reload mid-walk** that resumes in the right place.
  - Import of the 25-photo test set: correct matching verified per photo after saving, rejection of the non-360 file, the ±10 s adjust, and tap-to-reassign and remove.
  - The no-EXIF fallback, and a **11904×5952 (72 MP)** import downscaled to 4096×2048.
  - Viewer, prev/next, align-whole-walk saved and remembered, and compare showing the same point.
  - **Export walk file → import in a fresh browser** with all 24 photos restored.
  - The sample demo.
- **iPhone photo mode: 18/18 at 390×844 and 18/18 at 1440×900.** Covered:
  - Choosing a mode at walk start, and the rear-camera input.
  - Several photos per point, deleting one, Next, a reload mid-walk, and ending straight to the plan.
  - A 12 MP photo downsized to 2560×1920.
  - The gallery viewer, a phone photo inside a 360 walk (no extra tap, kept after the 360 import, opened from the Photos button), and compare showing phone photos next to a 360.
  - Exporting a walk file and importing it in a fresh browser.
- **Sync: 10/10** with two browsers against the real Function code:
  - Upload of project, sheet, walk and photos.
  - Uploader email recorded.
  - An offline change queued, then sent automatically when back online.
  - A second device pulling the project and streaming the 360 from the server.
- **Team setup: 31/31** with three separate browsers (Alex, Jordan, Sam) against a fake OneDrive with real files, eTags and Range downloads. Covered:
  - The first person's setup is written to `_setup/`.
  - Join a job gives the same project ID, drawing and dots, with no duplicate.
  - A teammate's walk viewed by reading 2.1 MB of a 21.5 MB walk file.
  - Edits flowing both ways.
  - Simultaneous edits merging, with a forced eTag conflict retried.
  - The move-a-dot warning and its cancel.
  - Opening a walk file for an un-joined job → join.
  - The job banner on the walk screen.
  - The no-Microsoft duplicate-job warning.
- **PWA:** Chrome reports no installability errors. After the first visit the app, drawings and previews load **offline**, and uncached 360s fall back to a low-res copy.

### Not tested on real hardware (check these first)

- **Real Insta360 X4 exports.**
  - **Confirmed on a real X4:** the Insta360 *phone app* export stamps the **export** time (file name and EXIF), not the capture time, so the app falls back to order. The camera's own `.insp` name (`IMG_YYYYMMDD_HHMMSS_00_NNN`) has the real time. Next: test Insta360 Studio batch export, then an automatic fix.
  - Whether exports are exactly 2:1.
  - Real file sizes.
- **iPhone Safari behavior:**
  - decoding 72 MP JPEGs, and memory use when importing 30+ photos at once
  - Wake Lock in a Home Screen app (if it isn't granted, the app shows "Screen may sleep" and suggests setting Auto-Lock to Never)
  - the share sheet for walk files
  - pinch and drag feel
- **A real Microsoft 365 tenant.** Sign-in, search, eTag behavior and Range reads of SharePoint download links are written to Microsoft's documented API but were only tested against a fake. If a tenant's download links refuse Range requests, viewing a team walk downloads the whole file instead (up to 400 MB; bigger ones say to use "Open a walk file").
- **A real Cloudflare deployment.** The Function was tested with an R2 mock using the same API, not on Cloudflare itself, and Access login wasn't tested.
  - The Function trusts the `Cf-Access-Authenticated-User-Email` header that Access adds. For stricter security, also verify the `Cf-Access-Jwt-Assertion` token.

## Repo layout

- `docs/` is the whole static site (GitHub Pages / Cloudflare Pages output):
  - `js/app.js`: screens
  - `planview.js`: drawing pan/zoom/points
  - `pano.js`: 360 viewer wrapper
  - `store.js`: IndexedDB plus sample data
  - `sync.js`: optional team sync
  - `imageio.js`: photo and drawing import
  - `exif.js`, `match.js`, `zip.js`: pure modules, unit-tested in Node
- `functions/api/[[path]].js` is the optional Cloudflare Pages Function (R2-backed sync API).
- `tools/` holds the sample-data generators (`scene.py`, `plan.py`, `render360.py`, `build.py`), the test set generator, unit, E2E and sync tests, and `devserver.mjs`.
- Vendored libraries: Pannellum 2.5.6 (MIT) and PDF.js 3.11 (Apache-2.0). Nothing loads from a CDN.
