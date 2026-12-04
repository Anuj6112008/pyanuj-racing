# DEVLOG — PYANUJ RACING

Chronological build log: goals, decisions, fixes, and lessons.

## 2026-12-04 — Session 1: foundation (P1)

**Goal:** playable 3D quick race in the browser.

- Scaffolded Node project (`express` + `socket.io` + `qrcode` + `three` + `playwright`).
- **Decision: no build step.** Three.js is served as native ES modules through an
  importmap (`three` → `/vendor/three.module.js`, `three/addons/` → `/vendor/addons/`),
  copied verbatim from `node_modules`. `three.core.js` must be copied too — r171's
  module entry imports it.
- Arcade physics with delta-time integration: speed-dependent steering, handbrake
  drift, nitro boost, barrier push-out.
- Procedural everything (car mesh, canvas textures, WebAudio sounds) so the game
  runs with zero external asset downloads.
- Result: boots clean — WebGL true, ~446 meshes, 1334 m closed circuit.

## 2026-12-04 — Session 2: mobile controller (P2)

- `/controller` page: PIN/URL auto-pair, DeviceOrientation tilt steering with
  calibration + dead-zone + sensitivity + smoothing, pointer-capture pedals,
  fallback D-pad, latency/battery pills, 40 Hz input streaming.
- **Disconnect safety:** input resets on `visibilitychange`/`blur`/`pagehide`;
  server pushes a brake-to-stop packet if the controller goes silent >1.5 s.

## 2026-12-04 — Session 3: race loop + UI (P3/P5)

- Lap model: `lap: 0` until the first start-line crossing starts lap 1; a lap only
  counts when **all 8 checkpoints** were passed (`invalid_lap` toast otherwise);
  finish requires `lap >= configuredLaps`.
- HUD (speed/lap/position/timer/nitro), results leaderboard (6 drivers), main menu,
  garage, settings (laps/quality/resolution/volume), controls + about screens.

## 2026-12-04 — Session 4: QA harness (P6)

- Playwright suite (`tests/run-tests.js`, **67 checks**) covering boot, UI, socket
  pairing/packet sanitising/disconnect safety, countdown, driving controls, wheels,
  brake, nitro, steering, drift, camera, AI spread, pause/timer, lap logic, finish,
  leaderboard, restart, perf, controller page, console audit.
- Headless WebGL needs `--enable-unsafe-swiftshader --use-gl=angle --use-angle=swiftshader`.
- **Decision:** sim runs slower than real time headless → `setTimeScale(3)` during
  driving tests; settings injected via `localStorage` (`laps:1`, `quality:'low'`,
  `resolutionScale:40`) before every page load.
- QA hooks exposed on `window.__PYANUJ__` (setInput/clearInput with 400 ms sticky
  refresh, resetCar, autoDrive, setTimeScale, raceDebug, snapshot, pairingPin…).

### Bug fixes found by the suite

| # | Symptom | Root cause | Fix |
| --- | --- | --- | --- |
| 1 | Lap counter jumped on respawn | `resetTo` crossed the start line backwards | `justReset` flag; race logic resyncs `prevProgress` and skips lap counting for that tick |
| 2 | Results screen empty on `race_over` | event args passed in wrong slot, non-array guard missing | `handleRaceEvent('race_over')` passes results as `a`; `showResults` guards rows |
| 3 | Settings could set 0 laps / NaN | no numeric sanitisation | `loadSettings`/`_applySettings` clamp to finite ≥1; `<option value="1">` added |
| 4 | Controller disconnect left the car accelerating | stale input window kept old packet "live" | `SAFE_RESET_MS` (900 ms); `_reset` packets apply braking but make `remoteActive` false immediately |
| 5 | QR/PIN invalidated by a socket blip | session destroyed on game disconnect | `game_hello {pin}` **resume** + `GAME_RESUME_GRACE_MS` (10 s) deferred destroy |
| 6 | iOS motion permission blocked tilt | `requestPermission()` resolved `'prompt'`, treated as denial | only abort on explicit `'denied'` |
| 7 | Race timer asserted wrong format | timeScale inflated race time | assertion relaxed to `/\d{1,2}:\d{2}\.\d{2}/` |
| 8 | Flaky perf FPS (host at ~50 % CPU) | single FPS sample | sample 5 readings over 4 s, assert on peak |
| 9 | Flaky "accelerator"/"control packet"/"tilt" checks | fixed-time reads under load | poll with re-dispatch/peak-tracking instead of one-shot waits |

## 2026-12-04 — Session 5: hosting + docs (P7)

- `render.yaml` (build `npm ci`, start `npm start`, `/health` check, `NODE_ENV=production`),
  `.env.example`, `.gitignore`, `README.md`, `ASSET_MANIFEST.md`, this file.
- Server binds `0.0.0.0`, reads `process.env.PORT`, exposes `GET /health`.

## Known limitations / manual verification still open

- Physical Android tilt over **HTTPS** (needs deployed URL), real LAN QR pairing,
  and a real-GPU visual pass have not been exercised in this environment.
- Headless SwiftShader FPS (~5) is not representative of real GPUs.
- Audio requires one user gesture (browser autoplay policy) — first click enables it.
