/* PYANUJ RACING — main orchestrator
 * Boots the 3D world, builds vehicles, runs the frame loop and wires
 * input, networking, race director, HUD, audio and menus together.
 */
import * as THREE from 'three';
import { loadSettings, getCar, CARS, AI_DRIVERS, DIFFICULTY } from './config.js';
import { SceneManager } from './scene.js';
import { Track } from './track.js';
import { buildCar, syncCarVisual } from './car.js';
import { VehiclePhysics, resolveCarCollisions } from './physics.js';
import { AIDriver } from './ai.js';
import { ChaseCamera } from './camera.js';
import { EffectsManager } from './effects.js';
import { AudioEngine } from './audio.js';
import { HUD } from './hud.js';
import { RaceSystem } from './race.js';
import { InputManager } from './input.js';
import { GameNetwork } from './network.js';
import { UI } from './ui.js';

const app = {
  state: 'loading',        // loading | menu | racing | paused | finished
  settings: loadSettings(),
  vehicles: [],
  track: null,
  sceneMgr: null,
  race: null,
  camera: null,
  effects: null,
  audio: new AudioEngine(),
  hud: new HUD(),
  input: new InputManager(),
  network: null,
  ui: null,
  lastT: 0,
  fps: 60,
  timeScale: 1,          // debug/QA: simulation speed multiplier
  _frames: 0,
  _fpsAcc: 0,
  _wasBoosting: false,
  _menuAngle: 0,
  errors: []
};

// collect fatal client errors for QA
window.addEventListener('error', (e) => {
  app.errors.push(String(e.message || e.error));
  console.error('[PYANUJ]', e.message);
});
window.addEventListener('unhandledrejection', (e) => {
  app.errors.push('unhandledrejection: ' + String(e.reason));
});

const nextFrame = () => new Promise(r => requestAnimationFrame(() => r()));
app._appliedQuality = app.settings.quality;
const loadFill = document.getElementById('load-fill');
const loadText = document.getElementById('load-text');
function loadStep(pct, text) {
  loadFill.style.width = pct + '%';
  loadText.textContent = text;
}

// ---------------------------------------------------------------- boot
async function boot() {
  loadStep(8, 'Creating renderer…');
  await nextFrame();
  app.sceneMgr = new SceneManager(document.getElementById('app'), app.settings);

  loadStep(24, 'Building racing circuit…');
  await nextFrame();
  app.track = new Track(app.sceneMgr.scene, app.settings.quality);

  loadStep(48, 'Assembling vehicles…');
  await nextFrame();
  buildVehicles();

  loadStep(70, 'Initialising effects & audio…');
  await nextFrame();
  app.effects = new EffectsManager(app.sceneMgr.scene, app.settings.quality);
  app.camera = new ChaseCamera(app.sceneMgr.camera);

  loadStep(84, 'Connecting services…');
  await nextFrame();
  app.network = new GameNetwork({
    onControl: handleRemoteControl,
    onStatus: handleControllerStatus,
    onDisconnect: () => { app.input.clearRemote(); },
    onReconnect: () => { app.toast && app.toast('Reconnected to server'); }
  });
  app.network.connect();

  app.ui = new UI({
    settings: app.settings,
    network: app.network,
    audio: app.audio,
    hooks: {
      onPlay: startRace,
      onResume: resumeRace,
      onRestart: startRace,
      onQuit: quitToMenu,
      onCarSelect: (id) => { app.settings.selectedCar = id; },
      onSettingsChange: applySettings
    }
  });

  loadStep(96, 'Wiring race director…');
  await nextFrame();
  app.race = new RaceSystem({
    track: app.track,
    vehicles: app.vehicles,
    hud: app.hud,
    audio: app.audio,
    laps: app.settings.laps,
    onEvent: handleRaceEvent
  });
  app.hud.bindTrack(app.track);

  // controller status polling
  setInterval(() => {
    if (app.network && app.network.connected) {
      app.network.status((s) => handleControllerStatus(s));
    }
  }, 2500);

  // first user gesture unlocks audio
  const unlock = () => {
    app.audio.init();
    app.audio.resume();
    app.audio.setVolume(app.settings.volume / 100);
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);

  window.addEventListener('resize', () => app.sceneMgr.resize());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && app.state === 'racing') pauseRace();
    app.input.clearKeys && app.input.clearKeys();
  });

  app.input.attach();

  loadStep(100, 'Ready.');
  await new Promise(r => setTimeout(r, 350));
  document.getElementById('loading').classList.add('hidden');
  app.state = 'menu';
  app.ui.showScreen('menu');

  // expose debug/QA hooks (used by automated tests, harmless in production)
  window.__PYANUJ__ = {
    get state() { return app.state; },
    get errors() { return app.errors; },
    get fps() { return app.fps; },
    get vehicleCount() { return app.vehicles.length; },
    get aiCount() { return app.vehicles.filter(v => !v.isPlayer).length; },
    get trackLength() { return app.track ? app.track.length : 0; },
    get controller() { return app.input.remoteActive; },
    get pairingPin() { return app.network ? app.network.pin : null; },
    get remote() { return app.input.remote; },
    getStatus: () => app._ctrlStatus || { connected: false },
    get raceState() { return app.race ? app.race.state : 'none'; },
    get countdown() { return document.getElementById('hud-countdown').textContent; },
    startRace,
    setInput: (obj) => {
      app.input.setRemote(obj);
      clearInterval(app._testInputTimer);
      app._testInputTimer = setInterval(() => app.input.setRemote(obj), 400);
    },
    clearInput: () => { clearInterval(app._testInputTimer); app.input.clearRemote(); },
    raceDebug: () => {
      const p = app.vehicles[0];
      const d = app.race.data.get(p);
      return {
        lap: d.lap, nextCp: d.nextCp, prev: d.prevProgress,
        cps: app.track.checkpoints.length, state: app.race.state,
        aiLaps: app.vehicles.slice(1).map(v => {
          const ad = app.race.data.get(v);
          return ad.lap + '/' + ad.nextCp + '@' + ad.prevProgress.toFixed(2);
        })
      };
    },
    setTimeScale: (x) => { app.timeScale = Math.max(1, Math.min(8, x)); return app.timeScale; },
    resetCar: (progress = 0.02, lateral = 0) => {
      app.vehicles[0].physics.resetTo(progress, lateral);
      app.camera.initialized = false;
      return true;
    },
    wheelRotations: () => app.vehicles[0].group.userData.wheels[0].spinner.rotation.x,
    driftAngle: () => app.vehicles[0].physics.driftAngle,
    cameraInfo: () => {
      const c = app.sceneMgr.camera.position;
      const p = app.vehicles[0].physics.position;
      return { dist: c.distanceTo(p) };
    },
    sceneStats: () => {
      let meshes = 0, instanced = 0, lights = 0, points = 0;
      app.sceneMgr.scene.traverse((o) => {
        if (o.isMesh) meshes++;
        if (o.isInstancedMesh) instanced++;
        if (o.isLight) lights++;
        if (o.isPoints) points++;
      });
      return { meshes, instanced, lights, points };
    },
    autoDrive: (on) => {
      const p = app.vehicles[0];
      if (on && !p.autoAI) {
        p.autoAI = new AIDriver({
          track: app.track, physics: p.physics,
          style: { aggression: 0.7, skill: 0.96, lineError: 0.25, nitroUse: 0.85 },
          difficulty: DIFFICULTY[app.settings.difficulty], name: 'AUTO'
        });
      } else if (!on) p.autoAI = null;
      return Boolean(p.autoAI);
    },
    freezeAI: (on) => {
      app._freezeAI = Boolean(on);
      if (!app._freezeAI) {
        // clear any stuck/reverse state the hold may have built up so the
        // AI drives away normally instead of triggering reverse recovery
        for (const v of app.vehicles) {
          v.physics.stuckTimer = 0;
          if (v.ai) v.ai.reverseTimer = 0;
        }
      }
      return app._freezeAI;
    },
    snapshot: () => ({
      state: app.state,
      raceState: app.race ? app.race.state : 'none',
      player: app.vehicles[0] ? {
        x: app.vehicles[0].physics.position.x,
        z: app.vehicles[0].physics.position.z,
        speed: app.vehicles[0].physics.speed,
        yaw: app.vehicles[0].physics.yaw,
        nitro: app.vehicles[0].physics.nitro,
        // diagnostics (steering sign / input pipeline debugging)
        steer: app.vehicles[0].physics.steerInput,
        long: app.vehicles[0].physics.longSpeed,
        remoteS: app.input.remote ? app.input.remote.steering : null,
        remoteLive: app.input._packetLive()
      } : null,
      ai: app.vehicles.slice(1).map(v => ({
        x: v.physics.position.x, z: v.physics.position.z, speed: v.physics.speed
      })),
      lap: app.race ? app.race.playerLapInfo() : null,
      rawLap: (app.race && app.vehicles[0]) ? app.race.data.get(app.vehicles[0]).lap : null,
      standings: app.race ? app.race.standings().map(s => ({ pos: s.pos, name: s.vehicle.name, lap: s.lap, progress: s.prevProgress })) : [],
      elapsed: app.race ? app.race.elapsed : 0,
      fps: app.fps,
      errors: app.errors
    }),
    webgl: () => Boolean(app.sceneMgr && app.sceneMgr.renderer && app.sceneMgr.renderer.getContext())
  };

  requestAnimationFrame(loop);
}

// ---------------------------------------------------------------- vehicles
function buildVehicles() {
  const scene = app.sceneMgr.scene;
  const q = app.settings.quality;

  // --- player ---
  const carDef = getCar(app.settings.selectedCar);
  const playerGroup = buildCar({ color: carDef.color, accent: carDef.accent, quality: q });
  scene.add(playerGroup);
  const playerPhys = new VehiclePhysics({
    phys: carDef.phys, position: app.track.startPos, yaw: app.track.startHeading,
    track: app.track, name: 'YOU'
  });
  hookCollisions(playerPhys, true);
  app.vehicles.push({
    name: 'YOU', isPlayer: true, group: playerGroup, physics: playerPhys,
    colorHex: '#' + carDef.color.toString(16).padStart(6, '0'), ai: null
  });

  // --- AI opponents ---
  AI_DRIVERS.forEach((d, i) => {
    const conf = CARS[i % CARS.length];
    const group = buildCar({ color: d.color, accent: conf.accent, quality: q });
    scene.add(group);
    const phys = new VehiclePhysics({
      phys: conf.phys, position: app.track.startPos, yaw: app.track.startHeading,
      track: app.track, name: d.name
    });
    hookCollisions(phys, false);
    const ai = new AIDriver({
      track: app.track, physics: phys, style: d.style,
      difficulty: DIFFICULTY[app.settings.difficulty], name: d.name
    });
    app.vehicles.push({
      name: d.name, isPlayer: false, group, physics: phys, ai,
      colorHex: '#' + d.color.toString(16).padStart(6, '0')
    });
  });
}

function hookCollisions(phys, isPlayer) {
  phys.onCollision = (mag, kind) => {
    app.audio.collision(mag);
    if (app.settings.cameraShake) app.camera.addShake(Math.min(1, mag / 14));
    app.effects.sparks(phys.position, Math.min(2.2, mag / 8));
    if (isPlayer) app.hud.toast(kind === 'barrier' ? '⚠ BARRIER HIT' : '💥 IMPACT', 900);
  };
}

// ---------------------------------------------------------------- race flow
function startRace() {
  app.audio.init();
  app.audio.resume();
  app.audio.setVolume(app.settings.volume / 100);

  app.ui.showScreen(null);
  app.ui.hideResults();
  app.ui.hidePause();
  app.ui.closePairing();
  app.hud.show(true);
  app.hud.reset();

  // rebuild race director if lap count changed (defensive: never allow NaN/0)
  const laps = Number(app.settings.laps);
  const safeLaps = Number.isFinite(laps) && laps >= 1 ? Math.floor(laps) : 3;
  if (app.race.laps !== safeLaps) {
    app.race.laps = safeLaps;
    app.settings.laps = safeLaps;
  }
  // refresh AI difficulty
  for (const v of app.vehicles) {
    if (v.ai) v.ai.difficulty = DIFFICULTY[app.settings.difficulty];
  }

  app.race.begin();
  app.state = 'racing';
  app.camera.initialized = false;
  app.camera.mode = 0;
}

function pauseRace() {
  if (app.state !== 'racing') return;
  app.state = 'paused';
  app.race.paused = true;
  app.ui.showPause();
  app.audio.muteEngine();
}

function resumeRace() {
  if (app.state !== 'paused') return;
  app.state = 'racing';
  app.race.paused = false;
  app.ui.hidePause();
  app.lastT = performance.now();
}

function quitToMenu() {
  app.state = 'menu';
  app.race.state = 'idle';
  app.race.paused = false;
  app.ui.hidePause();
  app.ui.hideResults();
  app.hud.show(false);
  app.hud.reset();
  app.input.clearRemote();
  app.audio.muteEngine();
  app.ui.showScreen('menu');
}

function applySettings(s) {
  app.audio.setVolume(s.volume / 100);
  if (s.quality !== app._appliedQuality) {
    app._appliedQuality = s.quality;
    app.sceneMgr.setQuality(s);
    // rebuild scenery-dependent instancing counts
    app.track.dispose();
    app.track = new Track(app.sceneMgr.scene, s.quality);
    app.race.track = app.track;
    app.hud.bindTrack(app.track);
    // re-anchor hint indices
    for (const v of app.vehicles) v.physics.hintIndex = -1;
    app.effects.dispose();
    app.effects = new EffectsManager(app.sceneMgr.scene, s.quality);
    app.ui.toast('Graphics preset applied: ' + s.quality.toUpperCase());
  } else {
    app.sceneMgr.applyResolutionScale(s.resolutionScale);
  }
  app.sceneMgr.settings = s;
}

// ---------------------------------------------------------------- events
function handleRaceEvent(type, a, b) {
  if (type === 'go') {
    app.hud.message('GO!', 900);
  } else if (type === 'finish') {
    if (!a.isPlayer) app.hud.toast(`🏁 ${a.name} finished P${b}`, 2200);
  } else if (type === 'race_over') {
    app.state = 'finished';
    setTimeout(() => {
      app.ui.showResults('RACE COMPLETE', a);
      app.audio.muteEngine();
    }, 900);
  } else if (type === 'invalid_lap') {
    app.hud.toast('Invalid lap — hit every checkpoint', 2400);
  }
}

function handleRemoteControl(input) {
  if (input && input._reset) {
    // server-side safety reset (disconnect / stale input)
    app.input.setRemote(input);
    setTimeout(() => app.input.clearRemote(), 900);
    if (input._reset === 'controller_disconnected') {
      app.hud.toast('📱 Controller disconnected — keyboard takeover', 2600);
    }
    return;
  }
  app.input.setRemote(input);
}

function handleControllerStatus(status) {
  if (app.ui) app.ui.updateControllerStatus(status);
  app._ctrlStatus = status;
}

// ---------------------------------------------------------------- helpers
function gearAndRpm(longSpeed) {
  const kmh = Math.abs(longSpeed) * 3.6;
  if (longSpeed < -0.3) return { gear: 'R', rpm: THREE.MathUtils.clamp(kmh / 26, 0.16, 1) };
  if (kmh < 0.7) return { gear: 'N', rpm: 0.1 };
  const bands = [0, 42, 78, 116, 156, 198, 245];
  let g = 1;
  for (let i = 1; i < bands.length; i++) if (kmh >= bands[i]) g = i + 1;
  g = Math.min(g, 6);
  const lo = bands[g - 1];
  const hi = bands[g] || 290;
  return {
    gear: String(g),
    rpm: THREE.MathUtils.clamp(0.22 + ((kmh - lo) / (hi - lo)) * 0.78, 0.1, 1)
  };
}

function resetPlayerToTrack() {
  const p = app.vehicles[0];
  const info = app.track.progressInfo(p.physics.position, -1);
  const lat = THREE.MathUtils.clamp(info.lateral, -4.5, 4.5);
  p.physics.resetTo(info.progress, lat * 0.3);
  app.camera.initialized = false;
  app.hud.toast('Car reset to track', 1400);
}

// ---------------------------------------------------------------- loop
function loop(t) {
  requestAnimationFrame(loop);
  const rawDt = Math.min(0.5, Math.max(0.0005, (t - app.lastT) / 1000));
  const dt = Math.min(0.05, rawDt) * (app.timeScale || 1);
  app.lastT = t;

  // fps meter (real time, unscaled)
  app._frames++;
  app._fpsAcc += rawDt;
  if (app._fpsAcc >= 0.5) {
    app.fps = Math.round(app._frames / app._fpsAcc);
    app._frames = 0;
    app._fpsAcc = 0;
  }

  // one-shot actions
  for (const action of app.input.drainActions()) {
    if (action === 'pause') {
      if (app.state === 'racing') pauseRace();
      else if (app.state === 'paused') resumeRace();
    } else if (action === 'reset' && (app.state === 'racing')) {
      resetPlayerToTrack();
    } else if (action === 'camera' && (app.state === 'racing' || app.state === 'paused')) {
      app.hud.toast('Camera: ' + app.camera.cycleMode().toUpperCase(), 1200);
    } else if (action === 'enter') {
      if (app.state === 'menu') startRace();
      else if (app.state === 'paused') resumeRace();
    }
  }

  const player = app.vehicles[0];

  if (app.state === 'racing' || app.state === 'finished') {
    const raceActive = app.state === 'racing' && app.race.racing;
    const inCountdown = app.race.state === 'countdown';

    // ---- inputs ----
    let playerInput;
    if (inCountdown || app.state === 'finished') {
      playerInput = { steering: 0, throttle: 0, brake: app.state === 'finished' ? 0.35 : 1, nitro: false, handbrake: false };
    } else {
      playerInput = app.input.getFrameInput();
    }

    // ---- simulate ----
    const freezeAI = Boolean(app._freezeAI);   // QA mode: hold AI in place
    for (const v of app.vehicles) {
      let inp;
      if (v.isPlayer) {
        inp = v.autoAI ? v.autoAI.update(dt, app.vehicles, app.race.racing) : playerInput;
      } else if (freezeAI) {
        inp = { steering: 0, throttle: 0, brake: 1, nitro: false, handbrake: false };
        v.physics.stuckTimer = 0;   // a QA hold must not count as "stuck"
      } else {
        inp = v.ai.update(dt, app.vehicles, app.race.racing);
      }
      v.physics.update(dt, inp);
    }
    // car-car resolution is skipped while frozen so control measurements
    // aren't polluted by traffic rams (barrier physics stay active inside
    // physics.update)
    if (!freezeAI) {
      resolveCarCollisions(app.vehicles.map(v => v.physics), (mag, a, b) => {
        if (a === player.physics || b === player.physics) {
          app.audio.collision(mag * 0.8);
          if (app.settings.cameraShake) app.camera.addShake(Math.min(1, mag / 16));
          app.effects.sparks(player.physics.position, Math.min(2, mag / 9));
        }
      });
    }

    // ---- race director ----
    app.race.update(dt);

    // ---- effects ----
    for (const v of app.vehicles) {
      const st = v.physics.getVisualState();
      app.effects.carEffects(dt, st, v.physics);
      syncCarVisual(v.group, st, dt);
      if (v.physics.boosting && !app._wasBoosting && v.isPlayer) app.audio.nitroStart();
    }
    app._wasBoosting = player.physics.boosting;
    if (player.physics.boosting) app.effects.nitroBurst(player.physics.position, player.physics.yaw);
    app.effects.update(dt);

    // ---- camera ----
    app.camera.update(dt, {
      position: player.physics.position,
      yaw: player.physics.yaw,
      velocity: player.physics.velocity,
      driftAngle: player.physics.driftAngle
    }, { shakeEnabled: app.settings.cameraShake });
    app.sceneMgr.followTarget(player.physics.position);

    // ---- HUD ----
    updateHud(dt, playerInput);

    // ---- audio ----
    const gr = gearAndRpm(player.physics.lastSpeed);
    const drifting = Math.abs(player.physics.driftAngle) > 0.24 && player.physics.speed > 5
      ? Math.min(1, Math.abs(player.physics.driftAngle) * 2.2) : 0;
    if (app.race.state === 'racing' || app.race.state === 'countdown') {
      app.audio.update(dt, {
        rpm: gr.gear === 'N' ? 0.12 : Number(gr.gear) === 0 ? 0.12 : gr.rpm,
        throttle: playerInput.throttle,
        speedRatio: Math.min(1, player.physics.speed / 60),
        drifting,
        boosting: player.physics.boosting
      });
    } else {
      app.audio.muteEngine();
    }
  } else if (app.state === 'menu') {
    // cinematic idle camera orbiting the grid
    app._menuAngle += dt * 0.16;
    const c = app.track.startPos;
    const cam = app.sceneMgr.camera;
    cam.position.set(
      c.x + Math.cos(app._menuAngle) * 34,
      11 + Math.sin(app._menuAngle * 0.7) * 3,
      c.z + Math.sin(app._menuAngle) * 34
    );
    cam.lookAt(c.x, 1.4, c.z);
    cam.fov = 55;
    cam.updateProjectionMatrix();
    // idle visual sync (parked cars)
    for (const v of app.vehicles) syncCarVisual(v.group, v.physics.getVisualState(), dt);
    app.effects.update(dt);
    app.audio.muteEngine();
  }

  // garage preview renders on demand
  if (app.ui) app.ui.renderPreview(dt);

  app.sceneMgr.render();
}

function updateHud(dt, playerInput) {
  const player = app.vehicles[0];
  const gr = gearAndRpm(player.physics.lastSpeed);
  const lapInfo = app.race.playerLapInfo();
  const standings = app.race.standings();
  const myIdx = standings.findIndex(s => s.vehicle.isPlayer);
  const leaderTotal = standings.length
    ? (standings[0].lap - 1) + (standings[0].prevProgress || 0) : 0;

  const rows = standings.map(s => {
    const total = (s.lap - 1) + (s.prevProgress || 0);
    const gapSec = Math.max(0, (leaderTotal - total) * app.track.length / 34);
    return {
      pos: s.pos,
      name: s.vehicle.name,
      me: s.vehicle.isPlayer,
      time: s.pos === 1 ? 'LEAD' : '+' + gapSec.toFixed(1)
    };
  });

  const bestLap = lapInfo.best;
  app.hud.update({
    speedKmh: Math.abs(player.physics.lastSpeed) * 3.6,
    gear: gr.gear,
    rpm01: gr.rpm,
    lap: lapInfo.lap,
    laps: lapInfo.laps,
    position: myIdx >= 0 ? myIdx + 1 : 1,
    total: app.vehicles.length,
    timeMs: app.race.elapsed * 1000,
    bestMs: bestLap ? bestLap * 1000 : null,
    nitro01: player.physics.nitro / 100,
    fps: app.fps,
    showFps: app.settings.showFps,
    showMinimap: app.settings.showMinimap,
    standings: rows,
    controller: app._ctrlStatus && app._ctrlStatus.connected
      ? { connected: true, label: 'PHONE' }
      : { connected: false },
    cars: app.vehicles.map(v => ({
      x: v.physics.position.x,
      z: v.physics.position.z,
      yaw: v.physics.yaw,
      me: v.isPlayer,
      color: v.colorHex
    }))
  });
}

// ---------------------------------------------------------------- go
boot().catch(err => {
  console.error('[PYANUJ] boot failed:', err);
  app.errors.push('boot: ' + (err && err.message ? err.message : err));
  loadText.textContent = 'Boot error: ' + (err && err.message ? err.message : err);
});
