/* PYANUJ RACING — arcade-realistic vehicle physics
 * Longitudinal engine/brake model, speed-dependent steering, lateral grip with
 * drift/handbrake, nitro, drag, barrier collision response and car-to-car hits.
 * All integration is delta-time based.
 */
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

export class VehiclePhysics {
  constructor({ phys, position, yaw = 0, track, name = 'CAR' }) {
    this.phys = phys;
    this.track = track;
    this.name = name;

    this.position = position.clone();
    this.yaw = yaw;
    this.velocity = new THREE.Vector3();
    this.steerInput = 0;
    this.steerVisual = 0;
    this.hintIndex = -1;
    this.justReset = false;       // set by resetTo(), consumed by the race director

    this.nitro = 100;
    this.boosting = false;
    this.driftAngle = 0;
    this.latG = 0;
    this.accelLong = 0;
    this.lastSpeed = 0;
    this.brakeVisual = 0;
    this.nitroVisual = 0;
    this.onCollision = null;   // (magnitude, kind) => void
    this.stuckTimer = 0;
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this._prevLong = 0;
  }

  get speed() { return this.velocity.length(); }
  get forwardSpeed() { return this.velocity.dot(this._fwd.lengthSq() ? this._fwd : this.forwardVec()); }

  forwardVec() {
    this._fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    return this._fwd;
  }
  rightVec() {
    this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    return this._right;
  }

  /** signed speed along heading (m/s) */
  get longSpeed() {
    const f = this.forwardVec();
    return this.velocity.dot(f);
  }

  /**
   * @param {number} dt
   * @param {{steering:number, throttle:number, brake:number, nitro:boolean, handbrake:boolean}} input
   */
  update(dt, input) {
    const p = this.phys;
    const f = this.forwardVec();
    const r = this.rightVec();

    let vLong = this.velocity.dot(f);
    let vLat = this.velocity.dot(r);
    const prevLong = vLong;

    // ---- steering (smoothed, speed dependent) ----
    const targetSteer = THREE.MathUtils.clamp(input.steering || 0, -1, 1);
    this.steerInput += (targetSteer - this.steerInput) * (1 - Math.exp(-dt * 9));

    const speedAbs = Math.abs(vLong);
    const steerAuth = 1 / (1 + speedAbs * 0.032);                 // less angle at speed
    const motionGate = THREE.MathUtils.clamp(speedAbs / 5, 0, 1);  // can't turn when parked
    const dir = vLong >= -0.1 ? 1 : -1;
    // Sign convention: positive steering = turn RIGHT (matches keyboard D/→,
    // gamepad right stick, and phone tilt-right). forward=(sin,cos) means a
    // positive yaw increment rotates the nose toward +X, which is the car's
    // LEFT side — so steering must subtract from yaw.
    this.yaw -= this.steerInput * p.steerRate * steerAuth * motionGate * dir * dt;

    // ---- longitudinal forces ----
    let force = 0;
    const throttle = THREE.MathUtils.clamp(input.throttle || 0, 0, 1);
    const brake = THREE.MathUtils.clamp(input.brake || 0, 0, 1);
    this.boosting = Boolean(input.nitro) && this.nitro > 0.5 && throttle > 0.05;

    const boostPower = this.boosting ? p.nitroPower : 1;
    const boostSpeed = this.boosting ? p.nitroSpeed : 1;
    if (throttle > 0) {
      const headroom = 1 - THREE.MathUtils.clamp(vLong / (p.maxSpeed * boostSpeed), 0, 1);
      force += throttle * p.accel * boostPower * headroom;
    }
    if (brake > 0) {
      if (vLong > 0.35) force -= brake * p.brake;
      else force -= brake * p.reverse;                 // reverse gear
      if (vLong < -p.maxSpeed * 0.28) force += brake * p.reverse * 0.8; // reverse limiter
    }
    vLong += force * dt;

    // drag + rolling resistance
    vLong -= vLong * Math.abs(vLong) * p.drag * dt;
    vLong -= Math.sign(vLong) * Math.min(Math.abs(vLong), 1.6) * dt * p.roll;

    // ---- lateral grip / drift ----
    const gripCoef = input.handbrake ? p.handbrakeGrip : p.grip;
    // handbrake also bleeds a little speed
    if (input.handbrake) vLong *= Math.exp(-0.55 * dt);
    vLat *= Math.exp(-gripCoef * dt);

    this.driftAngle = Math.atan2(vLat, Math.abs(vLong) + 0.4);
    this.latG = (this.latG || 0) + ((Math.abs(vLat) * 0.06) - this.latG) * Math.min(1, dt * 5);

    // ---- reassemble with updated basis ----
    const f2 = this.forwardVec();
    const r2 = this.rightVec();
    this.velocity.set(f2.x * vLong + r2.x * vLat, 0, f2.z * vLong + r2.z * vLat);
    this.position.addScaledVector(this.velocity, dt);
    this.position.y = this.track ? 0.02 : this.position.y;

    // ---- nitro tank ----
    if (this.boosting) this.nitro = Math.max(0, this.nitro - 32 * dt);
    else this.nitro = Math.min(100, this.nitro + 5.5 * dt);

    // ---- derived visuals ----
    this.accelLong = (vLong - prevLong) / Math.max(dt, 1e-4);
    this.lastSpeed = vLong;
    this.steerVisual = this.steerInput * 0.42;
    this.brakeVisual = brake;
    this.nitroVisual = this.boosting ? 1 : 0;

    // ---- track boundary collision ----
    if (this.track) this._collideWithTrack();

    // stuck detection (for AI recovery)
    if (speedAbs < 1.2) this.stuckTimer += dt;
    else this.stuckTimer = 0;
  }

  _collideWithTrack() {
    const info = this.track.progressInfo(this.position, this.hintIndex);
    this.hintIndex = info.index;
    const limit = this.track.barrierOffset - 1.05; // car half-width + margin
    const lat = info.lateral;
    if (Math.abs(lat) > limit) {
      const sign = Math.sign(lat);
      const over = Math.abs(lat) - limit;
      // push back onto track
      const left = new THREE.Vector3().crossVectors(UP, info.tangent).normalize();
      this.position.addScaledVector(left, -sign * over);

      // outward normal
      const n = left.clone().multiplyScalar(sign);
      const vn = this.velocity.dot(n);
      if (vn > 0) {
        this.velocity.addScaledVector(n, -vn * 1.55);   // reflect (restitution .55)
        this.velocity.multiplyScalar(0.72);              // energy loss
        if (this.onCollision && vn > 2.5) this.onCollision(vn, 'barrier');
      }
    }
  }

  /** place the car on the racing line at a progress fraction */
  resetTo(progress, lateral = 0) {
    const frame = this.track.frameAt(progress);
    this.position.copy(frame.pos).addScaledVector(frame.left, lateral);
    this.yaw = Math.atan2(frame.tangent.x, frame.tangent.z);
    this.velocity.set(0, 0, 0);
    this.steerInput = 0;
    this.steerVisual = 0;
    this.hintIndex = Math.floor((((progress % 1) + 1) % 1) * this.track.sampleCount);
    this.stuckTimer = 0;
    this.latG = 0;
    this.accelLong = 0;
    // flag consumed by the race director so a respawn across the start/finish
    // line never counts as a lap or checkpoint crossing
    this.justReset = true;
  }

  /** current race-facing state snapshot for HUD/visuals */
  getVisualState() {
    return {
      position: this.position,
      yaw: this.yaw,
      speed: Math.abs(this.lastSpeed),
      longSpeed: this.lastSpeed,
      latG: this.latG,
      accelLong: this.accelLong,
      steerVisual: this.steerVisual,
      brakeVisual: this.brakeVisual,
      nitroVisual: this.nitroVisual,
      nitro: this.nitro,
      driftAngle: this.driftAngle
    };
  }
}

/** Resolve elastic-ish collisions between all vehicle physics bodies. */
export function resolveCarCollisions(vehicles, onHit) {
  const minDist = 2.25;
  for (let i = 0; i < vehicles.length; i++) {
    for (let j = i + 1; j < vehicles.length; j++) {
      const a = vehicles[i], b = vehicles[j];
      const dx = a.position.x - b.position.x;
      const dz = a.position.z - b.position.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > minDist * minDist || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d, nz = dz / d;
      const overlap = (minDist - d) * 0.5;

      // separate
      a.position.x += nx * overlap; a.position.z += nz * overlap;
      b.position.x -= nx * overlap; b.position.z -= nz * overlap;

      // relative velocity along normal
      const rvx = a.velocity.x - b.velocity.x;
      const rvz = a.velocity.z - b.velocity.z;
      const vn = rvx * nx + rvz * nz;
      if (vn < 0) {
        const e = 0.45;
        const impulse = -(1 + e) * vn * 0.5;
        a.velocity.x += nx * impulse; a.velocity.z += nz * impulse;
        b.velocity.x -= nx * impulse; b.velocity.z -= nz * impulse;
        if (onHit && -vn > 2) onHit(-vn, a, b);
      }
    }
  }
}
