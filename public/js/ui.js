/* PYANUJ RACING — menus, garage (live 3D preview), settings, pairing, results */
import * as THREE from 'three';
import { CARS, getCar, saveSettings } from './config.js';
import { buildCar } from './car.js';

export class UI {
  constructor({ settings, network, audio, hooks }) {
    this.settings = settings;
    this.network = network;
    this.audio = audio;
    this.hooks = hooks;           // { onPlay, onSettingsChange, onCarSelect }
    this.screen = 'loading';
    this.selectedCar = settings.selectedCar;

    this.screens = {
      loading: document.getElementById('loading'),
      menu: document.getElementById('menu'),
      garage: document.getElementById('garage'),
      settings: document.getElementById('settings'),
      controls: document.getElementById('controls'),
      about: document.getElementById('about')
    };
    this.overlays = {
      pairing: document.getElementById('pairing'),
      pause: document.getElementById('pause'),
      results: document.getElementById('results')
    };

    this._preview = null;
    this._bindButtons();
    this._buildGarageCards();
    this._loadSettingsForm();
  }

  // ------------------------------------------------------------ navigation
  showScreen(name) {
    for (const [k, el] of Object.entries(this.screens)) {
      if (k === 'loading') continue;
      el.classList.toggle('hidden', k !== name);
    }
    this.screen = name;
    if (name === 'garage') this._openGarage();
    else this._closeGarage();
    if (name !== 'menu' && name !== 'loading') this.audio.click();
  }

  _bindButtons() {
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      this.audio.click();
      switch (action) {
        case 'play': this.hooks.onPlay(); break;
        case 'garage': this.showScreen('garage'); break;
        case 'settings': this.showScreen('settings'); break;
        case 'controls': this.showScreen('controls'); break;
        case 'about': this.showScreen('about'); break;
        case 'back-menu': this.showScreen('menu'); break;
        case 'pair': this.openPairing(); break;
        case 'close-pair': this.closePairing(); break;
        case 'new-pin': this.requestPairing(true); break;
        case 'copy-url': this._copyUrl(); break;
        case 'apply-settings': this._applySettings(); break;
        case 'select-car': this._selectCar(); break;
        case 'resume': this.hooks.onResume(); break;
        case 'restart': this.hooks.onRestart(); break;
        case 'quit-menu': this.hooks.onQuit(); break;
      }
    });
  }

  // ------------------------------------------------------------ garage
  _buildGarageCards() {
    const wrap = document.getElementById('car-cards');
    wrap.innerHTML = '';
    for (const c of CARS) {
      const card = document.createElement('div');
      card.className = 'car-card' + (c.id === this.selectedCar ? ' selected' : '');
      card.dataset.car = c.id;
      card.innerHTML = `
        <h4>${c.name}</h4>
        <div class="swatch" style="background:#${c.color.toString(16).padStart(6, '0')}"></div>
        <p>${c.tagline}</p>`;
      card.addEventListener('click', () => {
        this.audio.click();
        this.selectedCar = c.id;
        document.querySelectorAll('.car-card').forEach(el =>
          el.classList.toggle('selected', el.dataset.car === c.id));
        this._showStats(c);
        this._previewSetCar(c);
      });
      wrap.appendChild(card);
    }
    this._showStats(getCar(this.selectedCar));
  }

  _showStats(car) {
    const rows = [
      ['TOP SPEED', car.stats.speed],
      ['ACCELERATION', car.stats.accel],
      ['HANDLING', car.stats.handling]
    ];
    document.getElementById('car-stats').innerHTML = rows.map(([label, v]) => `
      <div class="stat-row">
        <span>${label}</span>
        <div class="stat-track"><div class="stat-fill" style="width:${v}%"></div></div>
        <span>${v}</span>
      </div>`).join('');
  }

  _openGarage() {
    if (!this._preview) this._initPreview();
    this._previewSetCar(getCar(this.selectedCar));
    this._preview.active = true;
  }

  _closeGarage() {
    if (this._preview) this._preview.active = false;
  }

  _initPreview() {
    const canvas = document.getElementById('garage-canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    camera.position.set(6.5, 2.6, 7.5);
    camera.lookAt(0, 0.7, 0);

    scene.add(new THREE.HemisphereLight(0x9ec9ff, 0x223311, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(5, 8, 4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x00e5ff, 2.0);
    rim.position.set(-6, 3, -6);
    scene.add(rim);
    const fill = new THREE.DirectionalLight(0xff2d78, 1.1);
    fill.position.set(6, 2, -5);
    scene.add(fill);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(7, 48),
      new THREE.MeshStandardMaterial({ color: 0x0b1322, roughness: 0.35, metalness: 0.6 })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(5.4, 5.6, 64),
      new THREE.MeshBasicMaterial({ color: 0x00e5ff, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.01;
    scene.add(ring);

    const pivot = new THREE.Group();
    scene.add(pivot);
    let carModel = null;

    // drag to rotate
    let dragging = false, lastX = 0, autoRotate = true;
    canvas.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; autoRotate = false; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      pivot.rotation.y += (e.clientX - lastX) * 0.012;
      lastX = e.clientX;
    });
    const stop = () => { dragging = false; setTimeout(() => { autoRotate = true; }, 2500); };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);

    this._preview = {
      active: false,
      renderer, scene, camera, pivot,
      setCar(carDef) {
        if (carModel) { pivot.remove(carModel); }
        carModel = buildCar({ color: carDef.color, accent: carDef.accent });
        carModel.scale.setScalar(1.15);
        pivot.add(carModel);
      },
      render(dt) {
        if (autoRotate) pivot.rotation.y += dt * 0.45;
        const rect = canvas.getBoundingClientRect();
        if (rect.width && (canvas.width !== Math.floor(rect.width * renderer.getPixelRatio()))) {
          renderer.setSize(rect.width, rect.height, false);
          camera.aspect = rect.width / Math.max(1, rect.height);
          camera.updateProjectionMatrix();
        }
        renderer.render(scene, camera);
      },
      dispose() {
        renderer.dispose();
      }
    };
  }

  _previewSetCar(carDef) {
    if (this._preview) this._preview.setCar(carDef);
  }

  renderPreview(dt) {
    if (this._preview && this._preview.active) this._preview.render(dt);
  }

  _selectCar() {
    this.settings.selectedCar = this.selectedCar;
    saveSettings(this.settings);
    this.hooks.onCarSelect(this.selectedCar);
    document.getElementById('garage-msg').textContent =
      `${getCar(this.selectedCar).name} selected — ready to race!`;
    this.audio.jingle(true);
    setTimeout(() => this.showScreen('menu'), 550);
  }

  // ------------------------------------------------------------ settings
  _loadSettingsForm() {
    const s = this.settings;
    document.getElementById('set-quality').value = s.quality;
    document.getElementById('set-res').value = s.resolutionScale;
    document.getElementById('set-res-val').textContent = s.resolutionScale + '%';
    document.getElementById('set-vol').value = s.volume;
    document.getElementById('set-vol-val').textContent = s.volume + '%';
    document.getElementById('set-difficulty').value = s.difficulty;
    document.getElementById('set-laps').value = String(s.laps);
    document.getElementById('set-fps').checked = s.showFps;
    document.getElementById('set-shake').checked = s.cameraShake;
    document.getElementById('set-minimap').checked = s.showMinimap;

    const bindRange = (id, label, suffix = '%') => {
      const el = document.getElementById(id);
      el.addEventListener('input', () => {
        document.getElementById(label).textContent = el.value + suffix;
      });
    };
    bindRange('set-res', 'set-res-val');
    bindRange('set-vol', 'set-vol-val');
  }

  _applySettings() {
    const s = this.settings;
    const int = (v, fallback) => (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : fallback);
    s.quality = document.getElementById('set-quality').value;
    s.resolutionScale = Math.min(100, Math.max(50, int(document.getElementById('set-res').value, 100)));
    s.volume = Math.min(100, Math.max(0, int(document.getElementById('set-vol').value, 70)));
    s.difficulty = document.getElementById('set-difficulty').value;
    s.laps = Math.min(10, Math.max(1, int(document.getElementById('set-laps').value, 3)));
    s.showFps = document.getElementById('set-fps').checked;
    s.cameraShake = document.getElementById('set-shake').checked;
    s.showMinimap = document.getElementById('set-minimap').checked;
    saveSettings(s);
    this.hooks.onSettingsChange(s);
    const msg = document.getElementById('settings-msg');
    msg.textContent = 'Settings applied & saved.';
    setTimeout(() => { msg.textContent = ''; }, 2200);
  }

  // ------------------------------------------------------------ pairing
  openPairing() {
    this.overlays.pairing.classList.remove('hidden');
    this.requestPairing(false);
  }

  closePairing() {
    this.overlays.pairing.classList.add('hidden');
  }

  requestPairing(refresh) {
    const doShow = (res) => {
      if (!res || !res.ok) {
        document.getElementById('pair-status').textContent = 'Pairing service unavailable — retry.';
        return;
      }
      document.getElementById('pair-pin').textContent = res.pin;
      const url = `${location.origin}/controller?pin=${res.pin}`;
      document.getElementById('pair-url').textContent = url;
      const img = document.getElementById('pair-qr-img');
      const fb = document.getElementById('pair-qr-fallback');
      if (res.qr) {
        img.src = res.qr;
        img.style.display = '';
        fb.style.display = 'none';
      } else {
        img.style.display = 'none';
        fb.style.display = '';
        fb.textContent = url;
      }
      this._pairUrl = url;
      this._pairPin = res.pin;
      this.updateControllerStatus({ connected: false });
    };
    if (refresh) this.network.newPin(doShow);
    else this.network.requestPairing(doShow);
  }

  updateControllerStatus(status) {
    // self-heal: a socket reconnect can rotate the session PIN server-side —
    // if the pairing screen is open and showing an older PIN, re-fetch so the
    // on-screen QR/PIN never goes stale.
    if (status && status.pin && this._pairPin && status.pin !== this._pairPin &&
      this.overlays.pairing && !this.overlays.pairing.classList.contains('hidden')) {
      this._pairPin = status.pin;
      this.requestPairing(false);
    }
    const el = document.getElementById('pair-status');
    const lat = document.getElementById('pair-latency');
    if (!el) return;
    if (status && status.connected) {
      el.textContent = '✅ CONTROLLER CONNECTED — tilt to steer!';
      el.classList.add('on');
      lat.textContent = status.stale
        ? '⚠ no input received recently'
        : (status.lastInputAge != null ? `last input ${status.lastInputAge} ms ago` : 'live');
    } else {
      el.textContent = 'Waiting for controller…';
      el.classList.remove('on');
      lat.textContent = '';
    }
  }

  _copyUrl() {
    const url = this._pairUrl || `${location.origin}/controller?pin=${this.network.pin || ''}`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(() => this.toast('Controller URL copied ✓'));
    } else {
      this.toast(url);
    }
  }

  // ------------------------------------------------------------ pause / results
  showPause() { this.overlays.pause.classList.remove('hidden'); }
  hidePause() { this.overlays.pause.classList.add('hidden'); }

  showResults(title, rows) {
    if (!Array.isArray(rows)) rows = [];
    document.getElementById('results-title').textContent = title;
    const tb = document.getElementById('results-rows');
    tb.innerHTML = rows.map(r => `
      <tr class="${r.me ? 'me' : ''}">
        <td>${r.pos}</td>
        <td>${r.name}${r.me ? ' (YOU)' : ''}</td>
        <td>${fmtTime(r.time)}</td>
        <td>${r.pos === 1 ? '—' : (r.gap != null ? '+' + (r.gap / 1000).toFixed(1) + 's' : '+—')}</td>
      </tr>`).join('');
    this.overlays.results.classList.remove('hidden');
    this.audio.jingle(rows[0] && rows[0].me);
  }

  hideResults() { this.overlays.results.classList.add('hidden'); }

  toast(text, ms = 2400) {
    const el = document.getElementById('toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => el.classList.remove('show'), ms);
  }
}

function fmtTime(ms) {
  if (ms == null || !isFinite(ms)) return '—';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const c = Math.floor((ms % 1000) / 10);
  return `${m}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
}
