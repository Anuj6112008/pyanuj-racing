/* PYANUJ RACING — HUD: speed, gear, RPM, lap, position, timer, nitro,
 * FPS, standings, minimap, countdown, messages, controller status. */

export class HUD {
  constructor() {
    this.el = {
      hud: document.getElementById('hud'),
      pos: document.getElementById('hud-pos-num'),
      lap: document.getElementById('hud-lap'),
      laps: document.getElementById('hud-laps'),
      timer: document.getElementById('hud-timer'),
      best: document.getElementById('hud-best'),
      fps: document.getElementById('hud-fps'),
      ctrl: document.getElementById('hud-ctrl'),
      speed: document.getElementById('hud-speed'),
      gear: document.getElementById('hud-gear'),
      rpm: document.getElementById('hud-rpm'),
      nitro: document.getElementById('hud-nitro'),
      countdown: document.getElementById('hud-countdown'),
      centerMsg: document.getElementById('hud-center-msg'),
      standings: document.getElementById('hud-standings'),
      minimap: document.getElementById('minimap'),
      toast: document.getElementById('toast')
    };
    this.mmCtx = this.el.minimap.getContext('2d');
    this._toastTimer = 0;
    this._msgTimer = 0;
    this.track = null;
    this.mmScale = 1;
    this.mmOff = { x: 0, y: 0 };
  }

  show(v) { this.el.hud.classList.toggle('hidden', !v); }

  bindTrack(track) {
    this.track = track;
    // compute minimap projection once
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const s of track.samples) {
      minX = Math.min(minX, s.p.x); maxX = Math.max(maxX, s.p.x);
      minZ = Math.min(minZ, s.p.z); maxZ = Math.max(maxZ, s.p.z);
    }
    const pad = 22;
    const w = this.el.minimap.width, h = this.el.minimap.height;
    this.mmScale = Math.min((w - pad * 2) / (maxX - minX), (h - pad * 2) / (maxZ - minZ));
    this.mmOff.x = pad + ((w - pad * 2) - (maxX - minX) * this.mmScale) / 2 - minX * this.mmScale;
    this.mmOff.y = pad + ((h - pad * 2) - (maxZ - minZ) * this.mmScale) / 2 - minZ * this.mmScale;
  }

  _px(x) { return x * this.mmScale + this.mmOff.x; }
  _py(z) { return z * this.mmScale + this.mmOff.y; }

  /** format ms as M:SS.mm */
  static fmt(ms) {
    if (ms == null || !isFinite(ms)) return '—';
    const t = Math.max(0, ms);
    const m = Math.floor(t / 60000);
    const s = Math.floor((t % 60000) / 1000);
    const c = Math.floor((t % 1000) / 10);
    return `${m}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
  }

  update(s) {
    const e = this.el;
    e.speed.textContent = Math.round(s.speedKmh);
    e.gear.textContent = s.gear;
    e.rpm.style.width = `${Math.round(s.rpm01 * 100)}%`;
    e.lap.textContent = String(s.lap);
    e.laps.textContent = String(s.laps);
    e.pos.textContent = String(s.position);
    e.timer.textContent = HUD.fmt(s.timeMs);
    e.best.textContent = s.bestMs ? 'BEST ' + HUD.fmt(s.bestMs) : 'BEST —';
    e.nitro.style.width = `${Math.round(s.nitro01 * 100)}%`;
    e.nitro.style.background = s.nitro01 < 0.2
      ? 'linear-gradient(90deg,#ff2d78,#ff8a5c)' : 'linear-gradient(90deg,#0466ff,#00e5ff)';

    if (s.showFps) {
      e.fps.style.display = '';
      e.fps.textContent = `${s.fps} FPS`;
      e.fps.style.color = s.fps >= 50 ? '#2dff8a' : s.fps >= 30 ? '#ffb300' : '#ff2d78';
    } else e.fps.style.display = 'none';

    e.minimap.style.display = s.showMinimap ? '' : 'none';

    if (s.controller) {
      const c = s.controller;
      e.ctrl.textContent = c.connected ? '📱 ' + (c.label || 'PHONE CONNECTED') : '⌨ KEYBOARD';
      e.ctrl.classList.toggle('ctrl-on', !!c.connected);
    }

    if (s.standings) {
      e.standings.innerHTML = s.standings.map(row =>
        `<div class="row${row.me ? ' me' : ''}"><span class="pos">${row.pos}</span><span>${row.name}</span><span>${row.time}</span></div>`
      ).join('');
    }

    if (s.showMinimap && this.track) this._drawMinimap(s);
  }

  _drawMinimap(s) {
    const ctx = this.mmCtx;
    const W = this.el.minimap.width, H = this.el.minimap.height;
    ctx.clearRect(0, 0, W, H);

    // track outline
    ctx.beginPath();
    const pts = this.track.samples;
    for (let i = 0; i <= pts.length; i += 4) {
      const p = pts[i % pts.length].p;
      const x = this._px(p.x), y = this._py(p.z);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.strokeStyle = 'rgba(140,170,200,0.35)';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // start line
    const sp = pts[0].p;
    ctx.fillStyle = '#ffb300';
    ctx.fillRect(this._px(sp.x) - 3, this._py(sp.z) - 3, 6, 6);

    // cars
    for (const car of s.cars || []) {
      const x = this._px(car.x), y = this._py(car.z);
      if (car.me) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(car.yaw);
        ctx.fillStyle = '#00e5ff';
        ctx.shadowColor = '#00e5ff';
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.moveTo(0, -7); ctx.lineTo(4.6, 5); ctx.lineTo(-4.6, 5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, 4.4, 0, Math.PI * 2);
        ctx.fillStyle = car.color;
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
  }

  setCountdown(text) {
    this.el.countdown.textContent = text || '';
    this.el.countdown.style.display = text ? '' : 'none';
  }

  message(text, ms = 1500) {
    const el = this.el.centerMsg;
    el.textContent = text;
    el.classList.remove('pop');
    void el.offsetWidth;          // restart animation
    el.classList.add('pop');
    clearTimeout(this._msgTimer);
    this._msgTimer = setTimeout(() => el.classList.remove('pop'), ms);
  }

  toast(text, ms = 2400) {
    const el = this.el.toast;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(this._toastTimer);
    this._msgToast = 0;
    this._toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  reset() {
    this.setCountdown('');
    this.el.centerMsg.classList.remove('pop');
    this.el.centerMsg.textContent = '';
    this.el.standings.innerHTML = '';
  }
}
