/* PYANUJ RACING - Application server
 * Express + Socket.IO: serves game (/) and mobile controller (/controller)
 * Pairing, authentication, validated control packets, disconnect safety.
 */
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0';
const STALE_TIMEOUT_MS = 1500;      // input older than this is treated as stale
const LOCK_TIMEOUT_MS = 60000;      // controller lock expires after 60s idle
const MAX_SESSIONS = 32;
const GAME_RESUME_GRACE_MS = 10000; // keep a game session alive this long so a
                                    // brief socket blip can resume the same PIN/QR

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingInterval: 10000,
  pingTimeout: 8000,
  maxHttpBufferSize: 1e5
});

app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

// ---------------------------------------------------------------- security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

// ---------------------------------------------------------------- static
const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir, {
  maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0,
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
  }
}));

app.get('/controller', (req, res) => {
  res.sendFile(path.join(publicDir, 'controller.html'));
});

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    name: 'PYANUJ RACING',
    uptime: Math.round(process.uptime()),
    sessions: sessions.size,
    time: new Date().toISOString()
  });
});

// ---------------------------------------------------------------- sessions
/** @type {Map<string, Session>} */
const sessions = new Map();

function makePin() {
  let pin;
  do {
    pin = String(Math.floor(100000 + Math.random() * 900000));
  } while (sessions.has(pin));
  return pin;
}

function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }

function sanitizeInput(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const num = (v, lo, hi) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return clamp(n, lo, hi);
  };
  const bool = (v) => v === true || v === 1 || v === '1';
  return {
    steering: num(raw.steering, -1, 1),
    throttle: num(raw.throttle, 0, 1),
    brake: num(raw.brake, 0, 1),
    nitro: bool(raw.nitro),
    handbrake: bool(raw.handbrake)
  };
}

function safeThrottleReset(reason) {
  return { steering: 0, throttle: 0, brake: 1, nitro: false, handbrake: false, _reset: reason };
}

async function createSession(gameSocket) {
  if (sessions.size >= MAX_SESSIONS) {
    // recycle oldest
    const oldest = sessions.keys().next().value;
    destroySession(oldest, 'recycled');
  }
  const pin = makePin();
  let qr = '';
  try {
    const base = publicBaseUrl(gameSocket);
    qr = await QRCode.toDataURL(base + '/controller?pin=' + pin, { margin: 1, width: 240 });
  } catch (e) {
    qr = '';
  }
  const session = {
    pin,
    qr,
    gameId: gameSocket.id,
    controllerId: null,
    controllerMeta: null,
    lastInput: null,
    lastInputAt: 0,
    lockAt: 0,
    createdAt: Date.now(),
    timer: null
  };
  sessions.set(pin, session);
  session.timer = setInterval(() => {
    if (session._pendingDestroy) return;      // disconnect grace period in progress
    // Only reap if the owning game socket is gone (a live game page keeps its
    // on-screen QR/PIN valid indefinitely; disconnect has its own grace path).
    const gameAlive = io.sockets.sockets.get(session.gameId);
    if (!gameAlive) {
      destroySession(pin, 'expired');
    }
  }, 30000);
  return session;
}

function publicBaseUrl(gameSocket) {
  const host = gameSocket.handshake.headers.host || ('localhost:' + PORT);
  const proto = gameSocket.handshake.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  return proto + '://' + host;
}

function destroySession(pin, reason) {
  const s = sessions.get(pin);
  if (!s) return;
  clearInterval(s.timer);
  if (s._pendingDestroy) { clearTimeout(s._pendingDestroy); s._pendingDestroy = null; }
  console.log('[session] destroy pin=' + pin + ' reason=' + reason);
  sessions.delete(pin);
  if (s.controllerId) {
    const cs = io.sockets.sockets.get(s.controllerId);
    if (cs) cs.emit('unpaired', { reason });
  }
  const gs = io.sockets.sockets.get(s.gameId);
  if (gs) gs.emit('controller_status', { connected: false, reason });
}

function statusFor(session) {
  return {
    connected: Boolean(session.controllerId),
    lockActive: session.controllerId && (Date.now() - session.lockAt) < LOCK_TIMEOUT_MS,
    stale: session.lastInputAt ? (Date.now() - session.lastInputAt) > STALE_TIMEOUT_MS : true,
    lastInputAge: session.lastInputAt ? Date.now() - session.lastInputAt : null,
    controller: session.controllerMeta || null
  };
}

// ---------------------------------------------------------------- socket routing
io.on('connection', (socket) => {
  let role = null;      // 'game' | 'controller'
  let myPin = null;

  // ---- GAME side -------------------------------------------------
  socket.on('game_hello', async (a, b) => {
    // signature: (cb) or (payload, cb) — payload may carry the PIN we already had
    const cb = typeof a === 'function' ? a : b;
    const payload = (a && typeof a === 'object') ? a : {};
    role = 'game';

    // Resume: if the client already knows a live PIN (e.g. after a socket
    // blip/reconnect), keep that session so the QR/PIN on screen stays valid.
    const wanted = String(payload.pin || '').replace(/\D/g, '');
    let s = wanted ? sessions.get(wanted) : null;
    if (s) {
      const owner = io.sockets.sockets.get(s.gameId);
      if (owner && owner.id !== socket.id) {
        s = null;                    // another live game instance owns it
      } else {
        if (s._pendingDestroy) { clearTimeout(s._pendingDestroy); s._pendingDestroy = null; }
        s.gameId = socket.id;        // rebind to this (possibly new) socket
        myPin = s.pin;
        console.log('[session] resumed pin=' + s.pin);
      }
    }
    if (!s) {
      if (myPin) destroySession(myPin, 'replaced');
      s = await createSession(socket);
      myPin = s.pin;
    }
    if (typeof cb === 'function') cb({ ok: true, pin: s.pin, qr: s.qr });
    socket.emit('controller_status', statusFor(s));
  });

  socket.on('new_pin', async (cb) => {
    if (role !== 'game') return typeof cb === 'function' && cb({ ok: false });
    if (myPin) destroySession(myPin, 'rotated');
    const s = await createSession(socket);
    myPin = s.pin;
    if (typeof cb === 'function') cb({ ok: true, pin: s.pin, qr: s.qr });
  });

  socket.on('controller_status_request', (cb) => {
    const s = myPin && sessions.get(myPin);
    const status = s ? statusFor(s) : { connected: false };
    if (typeof cb === 'function') cb(status);
    else socket.emit('controller_status', status);
  });

  // ---- CONTROLLER side -------------------------------------------
  socket.on('controller_hello', (payload, cb) => {
    const pin = String((payload && payload.pin) || '').replace(/\D/g, '');
    const s = sessions.get(pin);
    if (!s) return typeof cb === 'function' && cb({ ok: false, error: 'invalid_pin' });
    if (s.controllerId && s.controllerId !== socket.id) {
      // lock: only one controller per session, but allow reclaim after lock expiry
      if (Date.now() - s.lockAt < LOCK_TIMEOUT_MS) {
        return typeof cb === 'function' && cb({ ok: false, error: 'locked' });
      }
      const old = io.sockets.sockets.get(s.controllerId);
      if (old) old.emit('unpaired', { reason: 'reclaimed' });
    }
    role = 'controller';
    myPin = pin;
    s.controllerId = socket.id;
    s.lockAt = Date.now();
    s.controllerMeta = {
      userAgent: String((socket.handshake.headers['user-agent'] || '').slice(0, 120)),
      connectedAt: Date.now()
    };
    const gs = io.sockets.sockets.get(s.gameId);
    if (gs) gs.emit('controller_status', statusFor(s));
    if (typeof cb === 'function') cb({ ok: true, pin });
    socket.emit('paired', { pin });
  });

  // control packet from phone -> game
  socket.on('control', (raw) => {
    if (role !== 'controller' || !myPin) return;
    const s = sessions.get(myPin);
    if (!s || s.controllerId !== socket.id) return;              // never control an unrelated session
    const input = sanitizeInput(raw);
    if (!input) return;                                          // reject malformed packets
    s.lastInput = input;
    s.lastInputAt = Date.now();
    s.lockAt = Date.now();
    const gs = io.sockets.sockets.get(s.gameId);
    if (gs) gs.emit('control', input);
  });

  // ---- shared ----------------------------------------------------
  socket.on('ping_latency', (t, cb) => { if (typeof cb === 'function') cb(t); });

  socket.on('disconnect', () => {
    if (role === 'game' && myPin) {
      const pin = myPin;
      const s = sessions.get(pin);
      // Grace period: don't kill the session instantly — a reconnecting game
      // page resumes the same PIN/QR (see game_hello). Controllers keep working.
      if (s && s.gameId === socket.id && !s._pendingDestroy) {
        s._pendingDestroy = setTimeout(() => {
          const cur = sessions.get(pin);
          if (cur && cur.gameId === socket.id) destroySession(pin, 'game_disconnected');
        }, GAME_RESUME_GRACE_MS);
      }
    } else if (role === 'controller' && myPin) {
      const s = sessions.get(myPin);
      if (s && s.controllerId === socket.id) {
        s.controllerId = null;
        s.controllerMeta = null;
        s.lastInput = null;
        s.lastInputAt = 0;
        const gs = io.sockets.sockets.get(s.gameId);
        if (gs) {
          gs.emit('control', safeThrottleReset('controller_disconnected'));
          gs.emit('controller_status', statusFor(s));
        }
      }
    }
  });
});

// stale-input watchdog: if controller goes quiet, force safe state to game
setInterval(() => {
  const now = Date.now();
  for (const s of sessions.values()) {
    if (!s.controllerId) continue;
    if (now - s.lockAt > LOCK_TIMEOUT_MS) {
      // lock expired -> release controller
      const cs = io.sockets.sockets.get(s.controllerId);
      if (cs) cs.emit('unpaired', { reason: 'lock_expired' });
      s.controllerId = null;
      s.controllerMeta = null;
      s.lastInput = null;
      s.lastInputAt = 0;
      const gs = io.sockets.sockets.get(s.gameId);
      if (gs) gs.emit('controller_status', statusFor(s));
      continue;
    }
    if (s.lastInputAt && now - s.lastInputAt > STALE_TIMEOUT_MS && !s._staleSent) {
      s._staleSent = true;
      const gs = io.sockets.sockets.get(s.gameId);
      if (gs) gs.emit('control', safeThrottleReset('stale_input'));
    }
    if (s.lastInputAt && now - s.lastInputAt <= STALE_TIMEOUT_MS) s._staleSent = false;
  }
}, 500);

// ---------------------------------------------------------------- errors
process.on('uncaughtException', (err) => {
  console.error('[PYANUJ] uncaughtException:', err && err.stack ? err.stack : err);
});
process.on('unhandledRejection', (err) => {
  console.error('[PYANUJ] unhandledRejection:', err && err.stack ? err.stack : err);
});
server.on('error', (err) => {
  console.error('[PYANUJ] server error:', err.message);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('==================================================');
  console.log('  PYANUJ RACING server running');
  console.log('  Game:       http://localhost:' + PORT + '/');
  console.log('  Controller: http://localhost:' + PORT + '/controller');
  console.log('  Health:     http://localhost:' + PORT + '/health');
  console.log('==================================================');
});
