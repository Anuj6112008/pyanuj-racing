/* PYANUJ RACING — input manager: keyboard, gamepad and remote (phone) merge. */

const KEYMAP = {
  throttle: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  nitro: ['ShiftLeft', 'ShiftRight'],
  handbrake: ['Space']
};

/** how long a server safe-reset packet (disconnect/stale) keeps braking the car */
const SAFE_RESET_MS = 900;

export class InputManager {
  constructor() {
    this.keys = new Set();
    this.remote = null;            // {steering, throttle, brake, nitro, handbrake, at}
    this.remoteTimeoutMs = 1500;
    this.actions = [];             // one-shot action queue
    this._down = this._down.bind(this);
    this._up = this._up.bind(this);
    this._blur = this._blur.bind(this);
  }

  attach() {
    window.addEventListener('keydown', this._down);
    window.addEventListener('keyup', this._up);
    window.addEventListener('blur', this._blur);
  }

  detach() {
    window.removeEventListener('keydown', this._down);
    window.removeEventListener('keyup', this._up);
    window.removeEventListener('blur', this._blur);
  }

  _down(e) {
    if (e.repeat) return;
    this.keys.add(e.code);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    switch (e.code) {
      case 'KeyR': this.actions.push('reset'); break;
      case 'KeyC': this.actions.push('camera'); break;
      case 'KeyP': case 'Escape': this.actions.push('pause'); break;
      case 'Enter': this.actions.push('enter'); break;
    }
  }

  _up(e) { this.keys.delete(e.code); }

  _blur() { this.keys.clear(); }   // never leave throttle stuck on window blur

  drainActions() {
    const a = this.actions;
    this.actions = [];
    return a;
  }

  /** control packet received from the phone controller */
  setRemote(input) {
    this.remote = { ...input, at: performance.now() };
  }

  clearRemote() { this.remote = null; }

  /** true while a live (non-reset) controller packet is driving the car */
  get remoteActive() {
    if (!this.remote || this.remote._reset) return false;
    return performance.now() - this.remote.at < this.remoteTimeoutMs;
  }

  /** packets are applied for their own window: safe-resets briefly, rest normally */
  _packetLive() {
    if (!this.remote) return false;
    const win = this.remote._reset ? SAFE_RESET_MS : this.remoteTimeoutMs;
    return performance.now() - this.remote.at < win;
  }

  _gamepad() {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    for (const p of pads) {
      if (p && p.connected) return p;
    }
    return null;
  }

  getFrameInput() {
    const k = this.keys;
    let steering = 0, throttle = 0, brake = 0, nitro = false, handbrake = false;

    if (k.has('KeyA') || k.has('ArrowLeft')) steering -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) steering += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) throttle = 1;
    if (k.has('KeyS') || k.has('ArrowDown')) brake = 1;
    if (k.has('ShiftLeft') || k.has('ShiftRight')) nitro = true;
    if (k.has('Space')) handbrake = true;

    // gamepad
    const pad = this._gamepad();
    if (pad) {
      const ax = pad.axes[0] || 0;
      if (Math.abs(ax) > 0.14) steering = ax;
      const rt = pad.buttons[7] ? pad.buttons[7].value : 0;
      const lt = pad.buttons[6] ? pad.buttons[6].value : 0;
      if (rt > 0.05) throttle = Math.max(throttle, rt);
      if (lt > 0.05) brake = Math.max(brake, lt);
      if (pad.buttons[0] && pad.buttons[0].pressed) nitro = true;
      if (pad.buttons[2] && pad.buttons[2].pressed) handbrake = true;
    }

    // remote (phone) — authoritative steering, additive everything else
    if (this._packetLive()) {
      const r = this.remote;
      if (Math.abs(r.steering) > 0.02) steering = r.steering;
      throttle = Math.max(throttle, r.throttle);
      brake = Math.max(brake, r.brake);
      nitro = nitro || r.nitro;
      handbrake = handbrake || r.handbrake;
    }

    return {
      steering: Math.max(-1, Math.min(1, steering)),
      throttle: Math.max(0, Math.min(1, throttle)),
      brake: Math.max(0, Math.min(1, brake)),
      nitro, handbrake
    };
  }
}
