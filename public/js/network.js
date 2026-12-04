/* PYANUJ RACING — game-side networking (Socket.IO client).
 * Pairing PIN + QR, controller status, validated control packet stream. */

export class GameNetwork {
  constructor({ onControl, onStatus, onDisconnect, onReconnect }) {
    this.onControl = onControl;
    this.onStatus = onStatus;
    this.onDisconnect = onDisconnect;
    this.onReconnect = onReconnect;
    this.socket = null;
    this.pin = null;
    this.qr = null;
    this.connected = false;
  }

  connect() {
    if (this.socket) return;
    this.socket = io({ reconnection: true, reconnectionDelay: 800, reconnectionDelayMax: 4000 });

    this.socket.on('connect', () => {
      const was = this.connected;
      this.connected = true;
      if (was && this.onReconnect) this.onReconnect();
      this._hello();
    });
    this.socket.on('disconnect', () => {
      this.connected = false;
      if (this.onDisconnect) this.onDisconnect();
    });
    this.socket.on('connect_error', () => { this.connected = false; });

    this.socket.on('control', (input) => { if (this.onControl) this.onControl(input); });
    this.socket.on('controller_status', (s) => { if (this.onStatus) this.onStatus(s); });
  }

  _hello() {
    return new Promise((resolve) => {
      // pass the PIN we already hold so the server can resume the same session
      // (keeps the on-screen QR/PIN valid across reconnects)
      this.socket.emit('game_hello', this.pin ? { pin: this.pin } : {}, (res) => {
        if (res && res.ok) {
          this.pin = res.pin;
          this.qr = res.qr;
          if (this.onStatus) this.onStatus({ connected: false, pin: res.pin });
        }
        resolve(res);
      });
    });
  }

  /** fetch (or refresh) the pairing PIN + QR data-url */
  requestPairing(cb) {
    if (!this.socket || !this.connected) {
      this.connect();
      setTimeout(() => this.requestPairing(cb), 400);
      return;
    }
    this.socket.emit('game_hello', this.pin ? { pin: this.pin } : {}, (res) => {
      if (res && res.ok) { this.pin = res.pin; this.qr = res.qr; }
      if (cb) cb(res);
    });
  }

  newPin(cb) {
    if (!this.socket) return;
    this.socket.emit('new_pin', (res) => {
      if (res && res.ok) { this.pin = res.pin; this.qr = res.qr; }
      if (cb) cb(res);
    });
  }

  status(cb) {
    if (!this.socket) return cb && cb({ connected: false });
    this.socket.emit('controller_status_request', cb);
  }
}
