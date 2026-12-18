# Project status, decisions and open items

The things that matter beyond the code. Kept current so a new chat (or a compacted one) loses nothing.
How the app works is in README.md; how to change, test and ship it is in CLAUDE.md.

## Where things stand (Dec 2026, v2.12.0)
- **Live:** https://danielrbranham-design.github.io/pcm-sitewalk/. Everyone uses the Home Screen app (not a Safari tab: they keep separate storage).
- **Walk types:** 360 video walk (recommended: X4 in **timelapse**, 0.5 s interval, 5.7K, export 4K if offered), iPhone photos, X4 photo-by-photo (under More options).
- **Saving:** finished walks save to the job's OneDrive folder by themselves once Microsoft sign-in works. Until then: Save to Files. The cloud light shows anything not saved.

## Waiting on someone else
1. **IT: admin consent** for the Entra app "PCM SiteWalk 360". A Global Admin opens the consent link, or Entra → App registrations → API permissions → Grant admin consent. Until then, sign-in shows "Need admin approval". The client and tenant IDs are already in `docs/config.js`.
2. **Test copy:** Daniel creates an empty public repo `pcm-sitewalk-test` and adds `https://danielrbranham-design.github.io/pcm-sitewalk-test/` as a second SPA redirect URI in Entra. Then run `tools/publish_test.sh` and turn on Pages (main, root).
3. **Security review (Dec 18): declined until fixed.** Code fixes done in 2.21 (PDF.js 6, MSAL 5, security policy, link check). Still needed from IT: move the code to a PCM-owned GitHub org (or Azure Static Web Apps) with a permanent PCM web address, branch protection and a second reviewer; Entra: assignment required + SiteWalk security group, Conditional Access (MFA, managed device), IT as app owners, only the production redirect URI. Then a real-tenant re-test. Moving to a new web address loses what's stored on each phone: save every walk first. The report is a Claude doc ("PCM SiteWalk 360 — Security Review for IT Approval"). Daniel: turn on GitHub "Keep my email address private".
4. **Insta360 SDK** (optional, long lead): apply at insta360.com/sdk. A native iPhone app wrapping this one could start and stop the camera and pull files with no Insta360 app. That's weeks of work, and only worth deciding once approved.

## Being tested
- **Path walk (v2.10, labeled Test):** no capture points. Tap start → record → walk → Stop → tap end. The path comes from steps + the gyro, fitted to the tapped spots, and you tap anywhere on the path for the 360. Next: Daniel walks the office and judges the drift. If it's good, consider making it the main walk and adding "tap a spot → every date" comparison. If it's not, the precise version is ARKit in a native app.

- **First office test (Dec 1):** the shape was right (out, over, back) but squashed to about half the real north-south distance. Suspects: steps missed with the phone held steady, and no "I'm here" at the far point. Walk file analysis: only 30 of ~50 steps counted (nothing from 5–10 s, the first leg), while gyro and compass agreed on the turns. v2.10.2 replaces the fixed-threshold step counter with an adaptive one on the vertical bounce (hand-held 14/14, pocket 14/14, still 0). Path walks now record the raw bounce (25/s) in the walk file. Next: another office walk with one "I'm here" at the far point, then send the walk file.
- **Start + stop only (v2.11, Dec 1):** Daniel won't tap "I'm here" mid-walk, and the stop is almost never the start. The drawing scale is now read off the PDF at upload (confirm/pick; picture drawings: measure two points). Simulation: with the stop well away from the start, the old stretch-between-spots fit is already ~1 m off, the same as real-size tracing, so it's kept there. Real size (scale × learned stride) is used only when the walk doubles back (~1 m vs 3 m off). The first office walk's squash was the missed steps (fixed in 2.10.2), not the method. Next: a fresh office walk on an architectural PDF, start and stop only, then send the walk file.
- **Second office walk (v2.11, Dec 1): still off. Decision: capture-point video walks are the main method; path walk moved under More options (Test).** The walk file showed gyro and compass agreeing, but the phone (held while carrying the X4) read ~30° off on north/south legs, and ~10 steps were counted while moving around at the desk. Over 40 steps the sensors put the stop ~20 m from the start vs ~7 m real, so the fit squashed the walk ~3×. Phone-only start/stop tracking can't reliably get the right room. Ideas if path walks come back: drag-a-photo-to-fix after the walk, wall-constrained matching from PDF walls, or ARKit in a native app.
- **On-the-fly changes in a capture-point walk (v2.12):** blocked area → Skip (or tap a dot → "Make it the next capture point" to go out of order); extra spot not on the plan → tap the drawing there → "Add it — I'm here now" (added to the drawing for future walks, and logged).
- **Capture-point video walk, office (Dec 2, v2.13):** photos at capture points right; in-between photos cut through walls (L4-04 → L4-05). Walk file: sensors recorded fine, but the gyro read turns at ~half size (compass and drawing agree on −125°/−128°, gyro −60°). v2.14 corrects the gyro's turn size per walk against the compass (fixes re-imports of old walks too), and records iPhone's own orientation-based heading (`orient` in the walk file) to compare. Next walk file: check whether `orient` matches the drawing better; if so, use it first. Habit that always works: tap the doorway capture point again when walking back out of a room.
- **Office trailer field test (Dec 7, v2.14):** tapping the doorway in and out by hand was awkward (after the room, "next" jumped past the door, so the door had to be found on the drawing). v2.15 adds **Doorway** capture points: a "Back out" button after the room, and automatic door routing at import if it was missed. Also reported: the first in-between photo landed on the doorway dot before the walker got there, and in-between dots went to areas not walked. Walk file analysed: the X4 started ~2.4 s before "Camera is recording" was tapped (doorway in/out photo pairs match best at +2.4 s, and the video ran 2.4 s longer than the taps). Speed from taps alone (14.67×) spread that error over the walk, worst at the start. v2.15.1 snaps to the standard timelapse speed (15×) and treats the leftover as the camera's head start (shown on import as "(auto)"; nudges still override).
- **Drawings for path walks:** use clear **architectural** plans, not mechanical. On the 5th-floor CD interiors sheet the walls are cleanly the heaviest lines (1.02 pt), and the furniture is light gray. Wall snapping looks feasible on that kind of sheet.

- **iPhone storage (v2.15.2):** Safari can refuse to re-save pictures it read back from IndexedDB ("Error preparing Blob/File data…"); capture point edits re-saved the drawing's pictures each time, so on iPhone only the first doorway marking stuck. Drawings' pictures now live in their own store (`sheetfiles`, DB version 2); capture point/scale edits never re-save them. Older drawings move their pictures over on their first save (fresh-copy retry; falls back to the old layout if that fails).

- **iPad (v2.18):** works as the same Home Screen app. Checked at iPad (gen 11) portrait/landscape and iPad mini: no errors; the walk screen in landscape was cramped (fixed: big button left, Back/Skip/End right).
- **Field notes (Dec 8):** tasks/Fieldwire-style → recommended no (use the GC's system); "pin a note to a spot in a 360" offered as a middle ground, undecided. OneDrive "job files": recommended "add a drawing straight from the job folder" first; a pinned-folders tab only if supers won't leave the app. Both wait on IT consent.

## Ideas on the table (not built)
- **Video drop-in:** export the video into the job's OneDrive folder, and the app finds it and offers "Make the photos?" from any device.
- **Raw-file test:** read the X4's raw `.insv` straight off the memory card and stitch it in the app (no Insta360 software). Needs one sample raw file from Daniel to judge seam quality.
- **Full visual polish pass:** fewer accent colors, a tighter type scale, calmer cards, drawing fills the screen, an app icon. Styling only; try it on the test copy first.
- **AI search over frames:** parked. It needs a small server plus IT approval to send photos to an AI service.

## Decided against (don't re-propose)
- QR codes on the phone screen to match photos (Daniel prefers order-based).
- Speaking voice commands to the X4 (unreliable on a noisy jobsite).
- Controlling the X4 from the web app over Wi-Fi/Bluetooth (impossible in Safari; only a native app with the Insta360 SDK can).
- iPhone panorama mode.
- A separate "superintendent mode", checklists, PM reports, office-imports-for-supers hand-off.
- Keeping originals by default (viewing copies only; originals are an opt-in setting).
- A PC mark on screen in the 360 viewer (tried faint corner mark 2.17–2.19; Daniel chose none: shared pictures carry the PCM strip).
- Floor arrows in the 360 toward the next/previous photo (built 2.17, removed 2.18.2: didn't add anything; ‹ › does the job).
- The PCM logo patch over the spot under the camera (built in 2.9, removed in 2.16.2: didn't look good).
- Auto-placing capture points: from room tags (not reliable across drawings) or from wall line weights (glass fronts and partitions are drawn like furniture, so rooms can't be told apart). Capture points stay hand-placed.
- "Draw your route" to place capture points by tracing.
- Start-at-any-dot / follow-your-direction walk order. The walk stays in capture-point order (Skip, Back, tap a dot to log it out of order).

## Field facts learned the hard way
- The Insta360 **phone app export stamps the export time**, not capture time, so X4 photo walks match by order. The camera's own `.insp` name has the real time.
- iPhone Safari only loads a video that is **on screen** and asked to play. That's why the video is shown during import.
- Deleting the Home Screen icon **erases that phone's data**. The app now updates itself instead.
- X4 video footage can be **direction-locked**. The app detects locked vs turns-with-you footage per walk; Align → Whole walk fixes any offset.
- To keep the walker out of the 360s: mount the camera on a hardhat or hold it high.
