/* PYANUJ RACING — mobile controller client
 * Pairing PIN, Socket.IO control streaming, DeviceOrientation tilt steering
 * with calibration/dead-zone/smoothing, large touch pedals, fallback steering
 * pads, and disconnect-safe input resets.
 */
(function () {
  'use strict';

  // ------------------------------------------------------------ state
  const state = {
    pin: null,
    socket: null,
    connected: false,
    // control values
    steering: 0,        // -1..1 (target after deadzone/normalisation)
    steerRaw: 0,        // smoothed -1..1
    throttle: 0,
    brake: 0,
    nitro: false,
    handbrake: false,
    padLeft: false,
    padRight: false,
    // motion
    motionOn: false,
    rawGamma: 0,
    neutralGamma: 0,
    neutralBeta: 0,
    hasCalibration: false,
    sensitivity: parseFloat(localStorage.getItem('pyanj_sens') || '1.2'),
    deadzone: 0.08,
    smoothing: 0.28,
    // stats
    sent: 0,
    lastPing: null,
    rtt: null,
    battery: null
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    pairScreen: $('pair-screen'),
    padScreen: $('pad-screen'),
    pinInput: $('pin-input'),
    btnConnect: $('btn-connect'),
    pairStatus: $('pair-status'),
    connPill: $('conn-pill'),
    connText: $('conn-text'),
    latPill: $('lat-pill'),
    tiltReadout: $('tilt-readout'),
    steerMarker: $('steer-marker'),
    steerStrip: $('steer-strip'),
    pedalThrottle: $('pedal-throttle'),
    pedalBrake: $('pedal-brake'),
    btnNitro: $('btn-nitro'),
    btnHand: $('btn-hand'),
    btnCal: $('btn-cal'),
    btnMotion: $('btn-motion'),
    padLeft: $('pad-left'),
    padRight: $('pad-right'),
    stPair: $('st-pair'),
    stSend: $('st-send'),
    stMotion: $('st-motion'),
    stBattery: $('st-battery'),
    rotateHint: $('rotate-hint'),
    toast: $('toast')
  };

  function toast(msg, ms = 2200) {
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => els.toast.classList.remove('show'), ms);
  }

  function setPairStatus(msg, cls) {
    els.pairStatus.textContent = msg;
    els.pairStatus.className = 'status' + (cls ? ' ' + cls : '');
  }

  // ------------------------------------------------------------ pairing + socket
  function connectSocket() {
    if (state.socket) return state.socket;
    state.socket = io({ reconnection: true, reconnectionDelay: 600, reconnectionDelayMax: 3000 });

    state.socket.on('connect', () => {
      setPairStatus('Connected to server, pairing…');
      if (state.pin) pair(state.pin);
    });
    state.socket.on('disconnect', () => {
      setConnected(false, 'Server link lost — retrying…');
      resetControls();
    });
    state.socket.on('paired', (d) => {
      setConnected(true);
      setPairStatus('Paired with PIN ' + d.pin, 'ok');
      showPad();
      toast('🎮 Controller paired — have fun!');
    });
    state.socket.on('unpaired', (d) => {
      setConnected(false, 'Unpaired (' + (d && d.reason || 'unknown') + ')');
      resetControls();
      toast('Controller released: ' + (d && d.reason || ''), 2600);
      // return to pairing screen if lock expired / reclaimed
      if (d && (d.reason === 'lock_expired' || d.reason === 'reclaimed' || d.reason === 'game_disconnected')) {
        els.padScreen.classList.add('hidden');
        els.pairScreen.classList.remove('hidden');
      }
    });
    state.socket.on('connect_error', () => setPairStatus('Cannot reach server', 'err'));

    // latency probe
    setInterval(() => {
      if (state.socket && state.socket.connected) {
        const t0 = performance.now();
        state.socket.emit('ping_latency', t0, (t) => {
          state.rtt = Math.round(performance.now() - t);
          els.latPill.textContent = state.rtt + ' ms';
        });
      }
    }, 2000);

    return state.socket;
  }

  function pair(pin) {
    const s = connectSocket();
    if (!s.connected) {
      setPairStatus('Waiting for server…');
      return;
    }
    s.emit('controller_hello', { pin }, (res) => {
      if (res && res.ok) {
        setConnected(true);
        showPad();
        els.stPair.textContent = 'PIN ' + pin;
      } else {
        setConnected(false);
        setPairStatus(
          res && res.error === 'invalid_pin' ? 'Invalid PIN — check the game screen'
            : res && res.error === 'locked' ? 'This PIN is locked to another controller'
              : 'Pairing failed', 'err');
      }
    });
  }

  function setConnected(on, text) {
    state.connected = on;
    els.connPill.className = 'pill ' + (on ? 'on' : 'off');
    els.connText.textContent = text || (on ? 'CONNECTED' : 'OFFLINE');
    if (on) els.stPair.textContent = 'PIN ' + (state.pin || '');
  }

  function showPad() {
    els.pairScreen.classList.add('hidden');
    els.padScreen.classList.remove('hidden');
    updateMotionLabel();
  }

  // ------------------------------------------------------------ control streaming
  function buildPacket() {
    return {
      steering: Math.max(-1, Math.min(1, state.steering)),
      throttle: Math.max(0, Math.min(1, state.throttle)),
      brake: Math.max(0, Math.min(1, state.brake)),
      nitro: !!state.nitro,
      handbrake: !!state.handbrake
    };
  }

  let lastSentJson = '';
  function sendNow(force) {
    if (!state.socket || !state.socket.connected || !state.connected) return;
    const pkt = buildPacket();
    const json = JSON.stringify(pkt);
    if (!force && json === lastSentJson) return;
    lastSentJson = json;
    state.socket.emit('control', pkt);
    state.sent++;
    els.stSend.textContent = 'sent ' + state.sent;
  }

  // stream at 40 Hz while active, 4 Hz heartbeat otherwise
  setInterval(() => {
    const active = state.throttle > 0 || state.brake > 0 || Math.abs(state.steering) > 0.01 ||
      state.nitro || state.handbrake || state.padLeft || state.padRight;
    sendNow(active);
  }, 50);

  // ------------------------------------------------------------ input safety
  function resetControls() {
    state.throttle = 0;
    state.brake = 0;
    state.nitro = false;
    state.handbrake = false;
    state.padLeft = false;
    state.padRight = false;
    state.steering = 0;
    state.steerRaw = 0;
    clearPedalVisuals();
    updateSteerVisual(0);
    sendNow(true);
  }

  function clearPedalVisuals() {
    els.pedalThrottle.classList.remove('active');
    els.pedalBrake.classList.remove('active');
    els.btnNitro.classList.remove('active');
    els.btnHand.classList.remove('active');
    els.padLeft.classList.remove('pressed');
    els.padRight.classList.remove('pressed');
  }

  // never leave throttle on when the page loses focus / is hidden
  document.addEventListener('visibilitychange', () => { if (document.hidden) resetControls(); });
  window.addEventListener('blur', resetControls);
  window.addEventListener('pagehide', resetControls);
  window.addEventListener('contextmenu', (e) => e.preventDefault());

  // ------------------------------------------------------------ pedals (Pointer Events)
  function bindHold(el, onDown, onUp) {
    const activePointers = new Set();
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      activePointers.add(e.pointerId);
      try { el.setPointerCapture(e.pointerId); } catch (_) { }
      el.classList.add('active', 'pressed');
      onDown(e);
    });
    const release = (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.delete(e.pointerId);
      if (activePointers.size === 0) {
        el.classList.remove('active', 'pressed');
        onUp(e);
      }
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('lostpointercapture', release);
    // safety: pointer leaving the element without capture (older browsers)
    el.addEventListener('pointerleave', (e) => { if (e.buttons === 0) release(e); });
  }

  bindHold(els.pedalThrottle,
    () => { state.throttle = 1; sendNow(true); },
    () => { state.throttle = 0; sendNow(true); });

  bindHold(els.pedalBrake,
    () => { state.brake = 1; sendNow(true); },
    () => { state.brake = 0; sendNow(true); });

  bindHold(els.btnNitro,
    () => { state.nitro = true; sendNow(true); },
    () => { state.nitro = false; sendNow(true); });

  bindHold(els.btnHand,
    () => { state.handbrake = true; sendNow(true); },
    () => { state.handbrake = false; sendNow(true); });

  bindHold(els.padLeft,
    () => { state.padLeft = true; },
    () => { state.padLeft = false; });
  bindHold(els.padRight,
    () => { state.padRight = true; },
    () => { state.padRight = false; });

  // ------------------------------------------------------------ motion steering
  function updateMotionLabel() {
    els.btnMotion.textContent = '📳 MOTION: ' + (state.motionOn ? 'ON' : 'OFF');
    els.btnMotion.classList.toggle('active', state.motionOn);
    els.stMotion.textContent = 'motion: ' + (state.motionOn ? 'live' : (motionSupported() ? 'off' : 'unavailable'));
  }

  function motionSupported() {
    return typeof window.DeviceOrientationEvent !== 'undefined';
  }

  async function enableMotion() {
    if (!motionSupported()) {
      toast('Motion sensors not available — use ◀ ▶ pads or tilt via touch');
      els.stMotion.textContent = 'motion: unsupported';
      return;
    }
    // iOS Safari requires an explicit permission grant inside a user gesture.
    // Desktop/Android Chromium expose requestPermission() too but resolve it to
    // 'prompt' — so only an explicit denial should stop us; anything else
    // ('granted', 'prompt', missing API) proceeds, since orientation events
    // fire regardless on those platforms.
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      let res = 'prompt';
      try {
        res = await DeviceOrientationEvent.requestPermission();
      } catch (err) {
        res = 'prompt';            // API present but unusable → try anyway
      }
      if (res === 'denied') {
        toast('Motion permission denied — use ◀ ▶ pads instead');
        els.stMotion.textContent = 'motion: denied';
        return;
      }
    }
    window.addEventListener('deviceorientation', onOrientation);
    state.motionOn = true;
    updateMotionLabel();
    calibrate();
    toast('Motion enabled — hold phone landscape & tap ⌖ to re-calibrate');
  }

  function disableMotion() {
    window.removeEventListener('deviceorientation', onOrientation);
    state.motionOn = false;
    updateMotionLabel();
  }

  function onOrientation(e) {
    if (e.gamma == null) return;
    state.rawGamma = e.gamma;
    // auto-establish neutral on first reading
    if (!state.hasCalibration) {
      state.neutralGamma = e.gamma;
      state.neutralBeta = e.beta || 0;
      state.hasCalibration = true;
    }
  }

  function calibrate() {
    state.neutralGamma = state.rawGamma;
    state.hasCalibration = true;
    toast('Steering calibrated to current position ✓');
  }

  /** map raw tilt to steering with neutral, dead-zone, sensitivity, smoothing */
  function updateSteering(dt) {
    let target = 0;
    if (state.motionOn && state.hasCalibration) {
      let delta = state.rawGamma - state.neutralGamma;
      // wrap-around at ±180
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      // normalise: ~±32° full lock, scaled by sensitivity
      let v = (delta / 32) * state.sensitivity;
      // dead zone
      const dz = state.deadzone;
      if (Math.abs(v) < dz) v = 0;
      else v = Math.sign(v) * ((Math.abs(v) - dz) / (1 - dz));
      target = Math.max(-1, Math.min(1, v));
    }
    if (state.padLeft) target = -1;
    if (state.padRight) target = 1;

    // smooth (frame-rate independent-ish)
    const k = 1 - Math.pow(1 - state.smoothing, dt * 60);
    state.steerRaw += (target - state.steerRaw) * Math.max(0.15, k);
    if (Math.abs(state.steerRaw) < 0.004) state.steerRaw = 0;
    state.steering = state.steerRaw;
    updateSteerVisual(state.steering);
    els.tiltReadout.textContent = 'TILT ' + (state.steerRaw >= 0 ? '+' : '') + state.steerRaw.toFixed(2);
  }

  function updateSteerVisual(v) {
    const pct = 50 + v * 46;
    els.steerMarker.style.left = pct + '%';
    els.steerMarker.classList.toggle('right', v > 0.03);
  }

  // sensitivity controls
  function bumpSens(dir) {
    const steps = [0.5, 0.7, 0.9, 1.1, 1.2, 1.4, 1.7, 2.0];
    let i = steps.findIndex(s => Math.abs(s - state.sensitivity) < 0.01);
    if (i < 0) i = 4;
    i = Math.max(0, Math.min(steps.length - 1, i + dir));
    state.sensitivity = steps[i];
    localStorage.setItem('pyanj_sens', String(state.sensitivity));
    toast('Steering sensitivity ×' + state.sensitivity);
  }

  // ------------------------------------------------------------ UI wiring
  els.btnConnect.addEventListener('click', () => {
    const pin = els.pinInput.value.replace(/\D/g, '');
    if (pin.length !== 6) { setPairStatus('Enter the 6-digit PIN', 'err'); return; }
    state.pin = pin;
    setPairStatus('Connecting…');
    pair(pin);
  });
  els.pinInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') els.btnConnect.click();
  });
  els.pinInput.addEventListener('input', () => {
    els.pinInput.value = els.pinInput.value.replace(/\D/g, '').slice(0, 6);
  });

  els.btnCal.addEventListener('click', calibrate);
  els.btnMotion.addEventListener('click', () => {
    if (state.motionOn) disableMotion(); else enableMotion();
  });

  // sensitivity: dedicated buttons injected into the top bar
  const sensDown = document.createElement('button');
  sensDown.className = 'tool'; sensDown.id = 'btn-sens-down'; sensDown.textContent = 'S−';
  const sensUp = document.createElement('button');
  sensUp.className = 'tool'; sensUp.id = 'btn-sens-up'; sensUp.textContent = 'S+';
  sensDown.style.marginLeft = '10px';
  els.btnMotion.after(sensUp, sensDown);
  sensDown.addEventListener('click', () => bumpSens(-1));
  sensUp.addEventListener('click', () => bumpSens(1));

  // battery (optional, purely informational)
  if (navigator.getBattery) {
    navigator.getBattery().then((b) => {
      const update = () => {
        els.stBattery.textContent = 'battery ' + Math.round(b.level * 100) + '%' + (b.charging ? ' ⚡' : '');
      };
      update();
      b.addEventListener('levelchange', update);
      b.addEventListener('chargingchange', update);
    }).catch(() => { els.stBattery.textContent = 'battery n/a'; });
  } else {
    els.stBattery.textContent = 'battery n/a';
  }

  // orientation hint
  function checkOrientation() {
    const portrait = window.innerHeight > window.innerWidth;
    els.rotateHint.classList.toggle('hidden', !portrait || els.pairScreen.classList.contains('hidden') === false);
  }
  window.addEventListener('resize', checkOrientation);
  window.addEventListener('orientationchange', () => setTimeout(checkOrientation, 250));

  // ------------------------------------------------------------ main loop
  let lastT = performance.now();
  function frame(t) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (t - lastT) / 1000);
    lastT = t;
    if (!els.padScreen.classList.contains('hidden')) {
      updateSteering(dt);
      checkOrientation();
    }
  }
  requestAnimationFrame(frame);

  // ------------------------------------------------------------ init
  (function init() {
    const params = new URLSearchParams(location.search);
    const urlPin = (params.get('pin') || '').replace(/\D/g, '');
    if (urlPin.length === 6) {
      els.pinInput.value = urlPin;
      state.pin = urlPin;
      connectSocket();
      setPairStatus('Connecting with PIN ' + urlPin + '…');
      // slight delay so the socket can open
      setTimeout(() => pair(urlPin), 350);
    } else {
      setPairStatus('Enter the PIN shown on the game screen');
    }
    updateMotionLabel();
    checkOrientation();
    els.stMotion.textContent = 'motion: ' + (motionSupported() ? 'tap 📳 to enable' : 'unsupported');
  })();
})();
