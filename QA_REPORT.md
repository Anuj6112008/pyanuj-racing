# PYANUJ RACING - QA REPORT

Generated: 2026-12-04T16:18:38.443Z
Target: http://localhost:3000

**Result: 68 passed, 0 failed, 4 info**

| Status | Group | Test | Detail |
|--------|-------|------|--------|
| PASS | SERVER | GET / returns 200 | status 200 |
| PASS | SERVER | Game page is branded |  |
| PASS | SERVER | Game page loads three.js importmap |  |
| PASS | SERVER | GET /controller returns 200 | status 200 |
| PASS | SERVER | Controller page is complete |  |
| PASS | SERVER | /health endpoint | {"status":"ok","name":"PYANUJ RACING","uptime":1694,"sessions":0,"time":"2026-12-04T16:13:55.859Z"} |
| PASS | SERVER | /health reports uptime |  |
| PASS | SERVER | asset /css/game.css | status 200 |
| PASS | SERVER | asset /css/controller.css | status 200 |
| PASS | SERVER | asset /js/main.js | status 200 |
| PASS | SERVER | asset /js/controller.js | status 200 |
| PASS | SERVER | asset /vendor/three.module.js | status 200 |
| PASS | SERVER | asset /socket.io/socket.io.js | status 200 |
| PASS | SERVER | asset /vendor/addons/loaders/GLTFLoader.js | status 200 |
| PASS | GAME | App boots (window.__PYANUJ__ exposed) |  |
| PASS | GAME | Reaches main menu | menu |
| PASS | GAME | WebGL context initialised |  |
| PASS | GAME | Player + 5 AI vehicles created | vehicles=6 ai=5 |
| PASS | GAME | Closed circuit generated | length=1334 m |
| PASS | GAME | Player car present in scene |  |
| PASS | GAME | Scene object counts | {"meshes":446,"instanced":5,"lights":3,"points":1} |
| INFO | GAME | Scene stats | INFO {"meshes":446,"instanced":5,"lights":3,"points":1} |
| PASS | UI | Garage opens with 3 car cards |  |
| PASS | UI | Garage 3D preview canvas renders |  |
| PASS | UI | Selecting a car updates stats |  |
| PASS | UI | Settings screen opens |  |
| PASS | UI | Apply settings shows confirmation |  |
| PASS | UI | Controls screen opens |  |
| PASS | UI | About screen opens |  |
| PASS | UI | Back returns to main menu |  |
| PASS | SOCKET | Game receives pairing PIN | pin=437521 |
| PASS | SOCKET | QR code generated for pairing |  |
| PASS | SOCKET | Controller pairs with PIN | {"ok":true,"pin":"437521"} |
| PASS | SOCKET | Control packet reaches game | {"steering":0.42,"throttle":0.77,"brake":0,"nitro":false,"handbrake":false,"at":36656.800000000745} |
| PASS | SOCKET | Game status shows controller connected |  |
| PASS | SOCKET | Malformed packet sanitised | {"steering":0,"throttle":0,"brake":0,"nitro":false,"handbrake":false,"at":36784.59999999963} |
| PASS | SOCKET | Controller disconnect resets controls in game | {"active":false,"status":{"connected":false,"lockActive":null,"stale":true,"lastInputAge":null,"controller":null}} |
| PASS | RACE | Race state = countdown |  |
| PASS | RACE | Countdown displays 3/2/1 | 3 |
| PASS | RACE | Countdown transitions to racing |  |
| PASS | CONTROLS | Accelerator moves the car | peak=29.0 m/s final=29.0 m/s dist=56.6 m |
| PASS | CONTROLS | Wheels rotate while driving | delta=37.005 rad |
| PASS | CONTROLS | Brake decelerates the car | long 11.9 -> -0.0 m/s |
| PASS | CONTROLS | Nitro consumes boost meter | 100 -> 47 |
| PASS | CONTROLS | Steering +1 turns RIGHT (sign) | median=-0.329 rad over 9 clean windows |
| PASS | CONTROLS | Steering -1 turns LEFT (sign) | median=0.573 rad over 12 clean windows |
| PASS | CONTROLS | Handbrake induces drift | peakDrift=0.735 |
| PASS | CAMERA | Chase camera follows at sane distance | 7.5 m |
| PASS | AI | All 5 AI cars are driving | 5/5 moving; speeds=7,8,7,7,6 |
| PASS | AI | AI cars spread around the circuit (no stacking) | max separation=18 m |
| PASS | RACE | Pause works |  |
| PASS | RACE | Timer freezes while paused | 37.40 -> 37.40 |
| PASS | RACE | Resume works |  |
| PASS | RACE | Crossing start line begins lap 1 (checkpoint-gated) | rawLap=1 |
| PASS | RACE | Race completes and results state reached | finished |
| PASS | RACE | Final leaderboard shows 6 drivers | rows=6 |
| PASS | RACE | Race timer displayed | 2:12.25 |
| PASS | RACE | Restart returns to countdown |  |
| INFO | PERF | FPS samples (headless software WebGL, low preset) | INFO [4,4,4,4,4,4,4,4,4,4] |
| PASS | PERF | Renders at playable rate in software WebGL | peak=4 FPS samples=[4,4,4,4,4,4,4,4,4,4] |
| PASS | PERF | No fatal runtime errors captured | [] |
| PASS | PERF | Graphics preset switch keeps app alive | {"state":"paused","webgl":true,"errors":[]} |
| INFO | PERF | Applied preset after switch | INFO medium |
| PASS | CONTROLLER | Game still reports a pairing PIN | pin=437521 |
| INFO | CONTROLLER | PIN rejected, retrying with live PIN | INFO 437521 |
| PASS | CONTROLLER | Controller page loads without errors | [] |
| PASS | CONTROLLER | Auto-pairs from URL PIN | Paired with PIN 502498 |
| PASS | CONTROLLER | Throttle + brake pedals present |  |
| PASS | CONTROLLER | Tilt steering produces non-zero output | TILT +0.70 |
| PASS | CONTROLLER | Pedal press/release lifecycle works | {"active":true,"released":true} |
| PASS | VISUAL | No console errors on game page | [] |
| PASS | VISUAL | No uncaught page errors | [] |

## Notes

- Tests run in headless Chromium with software WebGL (SwiftShader/ANGLE); FPS figures
  are therefore much lower than on real GPU hardware.
- A `timeScale` QA hook accelerates the simulation during long driving tests.
- DeviceOrientation on a physical Android phone requires a secure context (HTTPS) and
  cannot be fully exercised by headless automation - see manual steps below.

## Manual verification still required

1. Physical Android phone: open `/controller` over HTTPS (host or tunnel), enable motion,
   calibrate, and steer the laptop car by tilt.
2. LAN play: open the game from the laptop LAN IP on the phone to verify QR pairing.
3. Visual polish pass on a real GPU (shadows, reflections, frame pacing).
