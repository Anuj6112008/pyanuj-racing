# 🏎️ PYANUJ RACING

A complete, playable **3D browser racing game** built with Three.js + Node.js, featuring a
**mobile tilt-controller** — turn your phone into a steering wheel over Wi-Fi.

![status](https://img.shields.io/badge/status-playable-brightgreen) ![tests](https://img.shields.io/badge/tests-68-green) ![three](https://img.shields.io/badge/Three.js-r171-blue)

---

## ✨ Features

| Area | What's included |
| --- | --- |
| **3D racing** | WebGL circuit (closed loop, barriers, checkpoints), chase cam, particle effects, day lighting |
| **Garage** | Player car + **5 AI opponents** with distinct names, liveries and skill levels |
| **Race loop** | 3-2-1 countdown → laps → checkpoints → results leaderboard → restart |
| **Mobile controller** | `/controller` — **tilt steering** (DeviceOrientation + calibration/dead-zone/smoothing), throttle/brake pedals, nitro, handbrake, fallback D-pad, latency/battery readout |
| **Pairing** | 6-digit PIN + QR code, one-controller lock, disconnect safety (auto brake-to-stop) |
| **UI** | Main menu, garage, settings (laps / graphics preset / resolution scale / volume), controls + about screens, HUD (speed, lap, position, timer, nitro) |
| **Audio** | Procedural WebAudio engine + UI sounds (no external files required) |
| **QA** | Automated Playwright suite (68 checks) + `QA_REPORT.md` |

---

## 🚀 Quick start

```bash
npm install          # express, socket.io, qrcode, three, playwright
npm start            # → http://localhost:3000
```

Open **http://localhost:3000/** on your PC (game) and **http://\<your-ip\>:3000/controller**
on your phone (same Wi-Fi network), or scan the QR code shown on the pairing screen.

```bash
npm test             # full automated QA suite (~3 min) → QA_REPORT.md
npm run dev          # same as start (alias)
```

Requires **Node.js ≥ 18**.

---

## 📱 How the phone controller works

1. On the game screen press **PAIR** — a 6-digit PIN and QR code appear.
2. On your phone open `/controller` (scan the QR, or type the PIN).
3. Tap **Enable motion** and grant the motion-permission prompt (iOS ≥ 13).
4. Hold the phone in **landscape**, tilt to steer, use the on-screen pedals.

**Safety:** if the phone disconnects or stops sending input, the server pushes a
safe "brake" packet to the game within ~1.5 s, so the car never keeps driving on stale input.

---

## 🖥️ Controls (keyboard)

| Key | Action |
| --- | --- |
| `W` / `↑` | Throttle |
| `S` / `↓` | Brake |
| `A` `D` / `←` `→` | Steer |
| `Shift` | Nitro |
| `Space` | Handbrake (drift) |
| `R` | Reset car |
| `C` | Camera |
| `P` / `Esc` | Pause |

---

## ☁️ Deploy on Render

The repo ships with [`render.yaml`](render.yaml) — push to GitHub, create a
**Web Service** from the repo, and Render picks up the blueprint automatically
(build `npm ci`, start `npm start`, health check `/health`).

The server reads `process.env.PORT`, binds `0.0.0.0`, and exposes:

```
GET /health   → {"status":"ok","name":"PYANUJ RACING",...}
```

See [`.env.example`](.env.example) for local environment overrides.

> **Note:** phone pairing over a public HTTPS URL works out of the box (QR encodes the
> request host). For local Wi-Fi testing, use your machine's LAN IP.

---

## 🗂️ Project structure

```
├── server.js              # Express + Socket.IO: pairing, auth, input sanitising
├── render.yaml            # Render deployment blueprint
├── public/
│   ├── index.html         # Game shell (importmap → local Three.js)
│   ├── controller.html    # Mobile tilt controller
│   ├── css/               # game.css + controller.css
│   ├── js/                # main, scene, track, physics, ai, race, hud, ui,
│   │                      # input, network, audio, effects, controller
│   └── vendor/            # Three.js r171 served locally (ES modules)
├── tests/                 # Playwright QA suite + smoke/debug scripts
├── QA_REPORT.md           # generated test report
├── ASSET_MANIFEST.md      # every asset: source, licence, fallback
└── DEVLOG.md              # build log / decisions
```

## 🎨 Assets

All runtime assets are either **generated procedurally** (car mesh, canvas textures,
WebAudio sounds) or vendored **Three.js r171** (MIT). See
[`ASSET_MANIFEST.md`](ASSET_MANIFEST.md) for the full list and licences.

## ✅ Testing

```bash
npm test                 # full suite: 68 checks (~3 min) → QA_REPORT.md
node tests/smoke.js      # quick boot smoke test (~30 s)
```

Headless runs use Chromium with SwiftShader (`--enable-unsafe-swiftshader`);
the report is written to `QA_REPORT.md`.

### Debug scripts (kept as tooling)

| Script | Purpose |
| --- | --- |
| `tests/debug-lap.js` | lap/checkpoint/finish state tracing |
| `tests/debug-flow.js` | race state-machine flow tracing |
| `tests/debug-controller.js` | pairing + control-packet round trip |
| `tests/debug-tilt.js` / `debug-tilt2.js` | motion-permission + synthetic orientation events |
| `tests/debug-steer.js` | steering-sign verification (Right→right, Left→left, AI tracking) |
| `tests/fps-probe.js` | quick FPS-peak probe (checks whether the host can sustain the QA perf bar) |

Run any of them with the server up, e.g. `node tests/debug-tilt2.js`.

## 📄 Licence

MIT — see `package.json`.
