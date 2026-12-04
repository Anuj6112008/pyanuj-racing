/* PYANUJ RACING — AI drivers
 * Waypoint/racing-line following with curvature-based speed control,
 * vehicle avoidance, different driving styles and stuck recovery.
 * Produces the same input struct as keyboard/phone controllers.
 */
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

export class AIDriver {
  constructor({ track, physics, style, difficulty, name }) {
    this.track = track;
    this.phys = physics;
    this.style = style;
    this.difficulty = difficulty;
    this.name = name;
    this.laneOffset = (Math.random() - 0.5) * 1.4;
    this.reverseTimer = 0;
    this.nitroCooldown = 4 + Math.random() * 4;
    this._target = new THREE.Vector3();
  }

  /**
   * @param {number} dt
   * @param {Array} vehicles  all vehicles ({physics}) for avoidance
   * @param {boolean} racing  false during countdown (hold still)
   */
  update(dt, vehicles, racing = true) {
    const phys = this.phys;
    const track = this.track;
    const st = this.style;
    const diff = this.difficulty;

    const idle = { steering: 0, throttle: 0, brake: racing ? 0 : 1, nitro: false, handbrake: false };
    if (!racing) return idle;

    // ---- stuck recovery: reverse out ----
    if (phys.stuckTimer > 1.1 && this.reverseTimer <= 0) this.reverseTimer = 1.3;
    if (this.reverseTimer > 0) {
      this.reverseTimer -= dt;
      return {
        steering: Math.sin(performance.now() * 0.004) > 0 ? 0.7 : -0.7,
        throttle: 0, brake: 0.85, nitro: false, handbrake: false
      };
    }

    const info = track.progressInfo(phys.position, phys.hintIndex);
    const speed = phys.velocity.length();

    // ---- look ahead ----
    const lookDist = 7 + speed * 0.42;                      // metres
    const ahead = Math.min(0.06, lookDist / track.length);
    const frame = track.frameAt(info.progress + ahead);
    const target = this._target.copy(frame.pos);

    // ---- racing line: cut to inside of the upcoming corner ----
    const t0 = info.tangent;
    const t1 = track.frameAt(info.progress + 0.03).tangent;
    const turn = t0.z * t1.x - t0.x * t1.z;                 // >0 = right turn
    const curvature = Math.acos(THREE.MathUtils.clamp(t0.dot(t1), -1, 1));
    const inside = -Math.sign(turn) * Math.min(2.6, curvature * 34);
    const left = new THREE.Vector3().crossVectors(UP, t0).normalize();
    target.addScaledVector(left, inside + this.laneOffset * st.lineError);

    // ---- avoidance: shift away from cars close ahead ----
    const fwd = new THREE.Vector3(Math.sin(phys.yaw), 0, Math.cos(phys.yaw));
    let blocked = 0;
    for (const v of vehicles) {
      if (v === phys || !v.physics) continue;
      const rel = new THREE.Vector3().subVectors(v.physics.position, phys.position);
      const aheadDist = rel.dot(fwd);
      if (aheadDist < 0 || aheadDist > 15) continue;
      const lat = rel.dot(left);
      if (Math.abs(lat) > 3.0) continue;
      blocked = Math.max(blocked, 1 - aheadDist / 15);
      // move away laterally
      const push = (lat >= 0 ? -1 : 1) * (2.4 - Math.abs(lat)) * 0.9;
      target.addScaledVector(left, push);
    }

    // ---- steering toward target ----
    const rel = new THREE.Vector3().subVectors(target, phys.position);
    const cosY = Math.cos(phys.yaw), sinY = Math.sin(phys.yaw);
    // world -> local (forward = +Z after yaw)
    const localX = rel.x * cosY - rel.z * sinY;
    const localZ = rel.x * sinY + rel.z * cosY;
    const desiredAngle = Math.atan2(localX, localZ);
    // localX points along the physics "right" basis, which is the car's LEFT
    // side, and (after the steering-sign fix) positive steering turns right —
    // so negate desiredAngle to keep the AI tracking its target line.
    let steering = THREE.MathUtils.clamp(-desiredAngle * 2.4, -1, 1);
    // small style-based jitter for personality
    steering += Math.sin(performance.now() * 0.001 * (3 + st.skill * 4)) * (1 - st.skill) * 0.12;
    steering = THREE.MathUtils.clamp(steering, -1, 1);

    // ---- target speed from curvature (grip-limited corner speed) ----
    const curv = track.curvatureAhead(info.progress, 0.045);       // rad/m
    const gripScale = 0.65 + st.skill * 0.35;
    const maxSpeed = phys.phys.maxSpeed * diff.speedScale * (0.9 + st.skill * 0.14) * gripScale;
    const aLat = 13 * (0.6 + st.skill * 0.5) * diff.speedScale;
    const cornerSpeed = curv > 1e-5 ? Math.sqrt(aLat / curv) : Infinity;
    let desired = Math.min(maxSpeed, cornerSpeed * (0.9 + st.skill * 0.12));
    if (blocked > 0.2) desired *= (1 - blocked * 0.45);

    // ---- throttle / brake ----
    let throttle = 0, brake = 0;
    if (speed > desired * 1.02) {
      brake = THREE.MathUtils.clamp((speed - desired) / 7, 0.35, 1);
      throttle = 0;
    } else {
      throttle = THREE.MathUtils.clamp((desired - speed) / 7 + 0.5, 0, 1);
      if (speed > desired * 0.96) throttle *= 0.55;
    }

    // ---- nitro on clear straights ----
    this.nitroCooldown -= dt;
    let nitro = false;
    const onStraight = curv < 0.004;
    if (onStraight && blocked < 0.25 && this.nitroCooldown <= 0 &&
        phys.nitro > 45 && speed > maxSpeed * 0.55 &&
        Math.random() < 0.02 + st.nitroUse * 0.03) {
      nitro = true;
      this.nitroCooldown = 6 + Math.random() * 6;
    }
    // keep boosting while active
    if (phys.boosting && phys.nitro > 8 && onStraight) nitro = true;

    return { steering, throttle, brake, nitro, handbrake: false };
  }
}
