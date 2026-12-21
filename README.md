# Reality Tag — phone camera laser tag

Two phones, real-world camera view, a first-person pistol on screen. Point your phone at the other
player and tap to fire. Body tracking (Google MediaPipe) decides whether you hit (body or headshot),
and the hit is sent to the other phone over a direct phone-to-phone link (PeerJS / WebRTC).

## Play it now
Live on GitHub Pages: https://timothy192001.github.io/phone-wars/ (built files are in docs/; rebuild with `npx vite build --outDir docs`).

## Put it online elsewhere (optional)
1. Go to https://app.netlify.com/drop on your Mac.
2. Drag the **dist** folder (or the unzipped "Reality-Tag-site" folder) onto the page.
3. Netlify gives you an https link. Open it on both phones. (The camera only works on https links.)

## What's new in version 2
- **Rifle** with full-auto (hold to fire), red-dot sight, two-handed grip. Switch with the RIFLE/PISTOL button.
- **Backup connection**: hits travel over a direct phone-to-phone link *and* a free public relay at the same time,
  so the game still works when phones are on cellular data. The top-right badge shows "Direct" or "Relay" and the ping.
- **Hit effects**: red impact puff and floating damage numbers on the crosshair; your rival's health bar is shown at the top.
- **Gun sway**: the gun lags slightly as you turn your phone (iPhone asks for "motion" permission on start, tap Allow).

## Play
- Phone 1: type a name, tap **Create game**, allow the camera. A 4-digit code appears.
- Phone 2: type the code, tap **Join**.
- Tap anywhere to fire (hold for the rifle). It auto-reloads when empty.
- Pistol: 12 rounds, body 25 / head 50. Rifle: 30 rounds, body 14 / head 34. 100 health. Respawn after 5 s. First to 10 eliminations wins.
- Crosshair turns red when it's on a body, yellow on a head.
- **Solo practice** lets you test the aiming and hit markers with one phone.
- Add `?debug` to the link to see the tracked body points.

## Developing
npm install, npm run dev, npm run build (output in dist/).
Code: src/gun.js (3D pistol + hand), src/vision.js (hit detection), src/net.js (phone link),
src/main.js (game rules + HUD), src/audio.js (synth sounds). Tuning numbers are in CFG at the top of main.js.

## Optional: even faster connection on cellular
The relay already covers most networks. For the lowest lag, make a free account at metered.ca, copy the
TURN "ICE servers" list and paste it into the ICE list at the top of src/net.js, then rebuild.
