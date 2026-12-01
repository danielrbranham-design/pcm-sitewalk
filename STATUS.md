# Project status, decisions and open items

The things that matter beyond the code. Kept current so a new chat (or a compacted one) loses nothing.
How the app works is in README.md; how to change, test and ship it is in CLAUDE.md.

## Where things stand (Dec 2026, v2.9.0)
- **Live:** https://danielrbranham-design.github.io/pcm-sitewalk/. Everyone uses the Home Screen app (not a Safari tab: they keep separate storage).
- **Walk types:** 360 video walk (recommended: X4 in **timelapse**, 0.5 s interval, 5.7K, export 4K if offered), iPhone photos, X4 photo-by-photo (under More options).
- **Saving:** finished walks save to the job's OneDrive folder by themselves once Microsoft sign-in works. Until then: Save to Files. The cloud light shows anything not saved.

## Waiting on someone else
1. **IT: admin consent** for the Entra app "PCM SiteWalk 360". A Global Admin opens the consent link, or Entra → App registrations → API permissions → Grant admin consent. Until then, sign-in shows "Need admin approval". The client and tenant IDs are already in `docs/config.js`.
2. **Test copy:** Daniel creates an empty public repo `pcm-sitewalk-test` and adds `https://danielrbranham-design.github.io/pcm-sitewalk-test/` as a second SPA redirect URI in Entra. Then run `tools/publish_test.sh` and turn on Pages (main, root).
3. **Insta360 SDK** (optional, long lead): apply at insta360.com/sdk. A native iPhone app wrapping this one could start and stop the camera and pull files with no Insta360 app. That's weeks of work, and only worth deciding once approved.

## Ideas on the table (not built)
- **Voice commands to the X4:** the X4's own voice control understands "start recording", "stop recording", "take a photo" and "mark that", within about 4 ft, with the camera on its shooting screen. The app could *say* them on Start walk / I'm done / I'm at. Next step: a "Test camera voice" button in Settings to see if the X4 obeys the phone's voice. If not, play clips of Daniel's own voice.
- **Video drop-in:** export the video into the job's OneDrive folder, and the app finds it and offers "Make the photos?" from any device.
- **Raw-file test:** read the X4's raw `.insv` straight off the memory card and stitch it in the app (no Insta360 software). Needs one sample raw file from Daniel to judge seam quality.
- **Full visual polish pass:** fewer accent colors, a tighter type scale, calmer cards, drawing fills the screen, an app icon. Styling only; try it on the test copy first.
- **AI search over frames:** parked. It needs a small server plus IT approval to send photos to an AI service.

## Decided against (don't re-propose)
- QR codes on the phone screen to match photos (Daniel prefers order-based).
- iPhone panorama mode.
- A separate "superintendent mode", checklists, PM reports, office-imports-for-supers hand-off.
- Keeping originals by default (viewing copies only; originals are an opt-in setting).

## Field facts learned the hard way
- The Insta360 **phone app export stamps the export time**, not capture time, so X4 photo walks match by order. The camera's own `.insp` name has the real time.
- iPhone Safari only loads a video that is **on screen** and asked to play. That's why the video is shown during import.
- Deleting the Home Screen icon **erases that phone's data**. The app now updates itself instead.
- X4 video footage can be **direction-locked**. The app detects locked vs turns-with-you footage per walk; Align → Whole walk fixes any offset.
- To keep the walker out of the 360s: mount the camera on a hardhat or hold it high. The logo patch hides what's directly below.
