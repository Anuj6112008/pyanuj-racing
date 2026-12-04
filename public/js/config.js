/* PYANUJ RACING — shared configuration, car catalogue, settings store */

export const CARS = [
  {
    id: 'vortex',
    name: 'VORTEX GT',
    tagline: 'Balanced grand tourer',
    color: 0x00e5ff,
    accent: 0x0a1420,
    stats: { speed: 78, accel: 74, handling: 76 },
    phys: {
      maxSpeed: 58,          // m/s (~209 km/h)
      accel: 15.5,           // m/s^2
      brake: 26,
      reverse: 12,
      steerRate: 2.6,        // rad/s at low speed
      grip: 6.2,
      handbrakeGrip: 1.5,
      drag: 0.0016,
      roll: 0.9,
      nitroPower: 1.65,
      nitroSpeed: 1.30
    }
  },
  {
    id: 'inferno',
    name: 'INFERNO X',
    tagline: 'Top speed monster',
    color: 0xff2d78,
    accent: 0x1a0a12,
    stats: { speed: 95, accel: 82, handling: 60 },
    phys: {
      maxSpeed: 66,
      accel: 16.5,
      brake: 24,
      reverse: 11,
      steerRate: 2.25,
      grip: 5.2,
      handbrakeGrip: 1.35,
      drag: 0.0013,
      roll: 0.85,
      nitroPower: 1.8,
      nitroSpeed: 1.34
    }
  },
  {
    id: 'aero',
    name: 'AERO RS',
    tagline: 'Downforce precision weapon',
    color: 0x2dff8a,
    accent: 0x0a1a12,
    stats: { speed: 72, accel: 78, handling: 94 },
    phys: {
      maxSpeed: 55,
      accel: 17.5,
      brake: 28,
      reverse: 12,
      steerRate: 3.0,
      grip: 7.6,
      handbrakeGrip: 1.8,
      drag: 0.0018,
      roll: 1.0,
      nitroPower: 1.6,
      nitroSpeed: 1.28
    }
  }
];

export const AI_DRIVERS = [
  { name: 'BLITZ',  color: 0xffb300, style: { aggression: 0.75, skill: 0.86, lineError: 0.5, nitroUse: 0.7 } },
  { name: 'NOVA',   color: 0x8b5cf6, style: { aggression: 0.6,  skill: 0.92, lineError: 0.3, nitroUse: 0.6 } },
  { name: 'TURBO',  color: 0xff6b35, style: { aggression: 0.9,  skill: 0.78, lineError: 0.8, nitroUse: 0.85 } },
  { name: 'ECHO',   color: 0xf5f5f5, style: { aggression: 0.5,  skill: 0.82, lineError: 0.4, nitroUse: 0.5 } },
  { name: 'VIPER',  color: 0xff2d78, style: { aggression: 0.85, skill: 0.88, lineError: 0.45, nitroUse: 0.8 } }
];

export const DIFFICULTY = {
  easy:   { speedScale: 0.82, skillScale: 0.75, brakeMargin: 1.35 },
  medium: { speedScale: 0.93, skillScale: 0.9,  brakeMargin: 1.1 },
  hard:   { speedScale: 1.0,  skillScale: 1.0,  brakeMargin: 1.0 }
};

export const DEFAULT_SETTINGS = {
  quality: 'medium',      // low | medium | high
  resolutionScale: 100,   // percent
  volume: 70,
  difficulty: 'medium',
  laps: 3,
  showFps: true,
  cameraShake: true,
  showMinimap: true,
  selectedCar: 'vortex'
};

const KEY = 'pyanj_racing_settings_v1';

export function loadSettings() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const s = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    // sanitise numerics (a corrupt/partial save must never break the race)
    if (!Number.isFinite(s.laps) || s.laps < 1) s.laps = DEFAULT_SETTINGS.laps;
    if (!Number.isFinite(s.resolutionScale)) s.resolutionScale = DEFAULT_SETTINGS.resolutionScale;
    if (!Number.isFinite(s.volume)) s.volume = DEFAULT_SETTINGS.volume;
    if (!['low', 'medium', 'high'].includes(s.quality)) s.quality = DEFAULT_SETTINGS.quality;
    if (!CARS.some(c => c.id === s.selectedCar)) s.selectedCar = DEFAULT_SETTINGS.selectedCar;
    return s;
  } catch (e) {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* private mode */ }
}

export function getCar(id) {
  return CARS.find(c => c.id === id) || CARS[0];
}
