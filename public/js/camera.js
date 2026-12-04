/* PYANUJ RACING — chase / hood / cinematic camera with speed behaviour,
 * drift offset, FOV scaling and collision shake. */
import * as THREE from 'three';

const MODES = ['chase', 'hood', 'cinematic'];

export class ChaseCamera {
  constructor(camera) {
    this.camera = camera;
    this.mode = 0;
    this.shake = 0;
    this._pos = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._desired = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this._vel = new THREE.Vector3();
    this.initialized = false;
  }

  cycleMode() {
    this.mode = (this.mode + 1) % MODES.length;
    return MODES[this.mode];
  }
  get modeName() { return MODES[this.mode]; }

  addShake(amount) { this.shake = Math.min(1.6, this.shake + amount); }

  /**
   * @param {number} dt
   * @param {{position:THREE.Vector3, yaw:number, velocity:THREE.Vector3, driftAngle:number}} car
   * @param {{shakeEnabled:boolean, speedRatio:number}} opts
   */
  update(dt, car, opts = {}) {
    const cam = this.camera;
    const speed = car.velocity.length();
    const speedRatio = Math.min(1, speed / 60);
    const fwd = this._tmp.set(Math.sin(car.yaw), 0, Math.cos(car.yaw));
    const carPos = car.position;

    if (this.mode === 1) {
      // ---- hood cam ----
      this._desired.copy(carPos)
        .addScaledVector(fwd, 0.35)
        .add(new THREE.Vector3(0, 1.32, 0));
      cam.position.lerp(this._desired, 1 - Math.exp(-dt * 30));
      this._look.copy(carPos).addScaledVector(fwd, 22).add(new THREE.Vector3(0, 1.1, 0));
      cam.lookAt(this._look);
      cam.fov = THREE.MathUtils.lerp(cam.fov, 68 + speedRatio * 14, 1 - Math.exp(-dt * 4));
    } else if (this.mode === 2) {
      // ---- cinematic orbit ----
      const t = performance.now() * 0.00022;
      const r = 9 + speedRatio * 4;
      this._desired.set(
        carPos.x + Math.cos(t) * r,
        carPos.y + 3.2 + Math.sin(t * 1.7) * 1.2,
        carPos.z + Math.sin(t) * r
      );
      cam.position.lerp(this._desired, 1 - Math.exp(-dt * 2.2));
      cam.lookAt(carPos.x, carPos.y + 0.8, carPos.z);
      cam.fov = THREE.MathUtils.lerp(cam.fov, 55, 1 - Math.exp(-dt * 4));
    } else {
      // ---- chase cam ----
      const back = 6.6 + speedRatio * 3.4;
      const height = 2.5 + speedRatio * 0.9;
      // drift: swing camera toward velocity direction
      const drift = THREE.MathUtils.clamp(car.driftAngle || 0, -0.7, 0.7);
      const swing = -drift * 3.2;
      this._desired.copy(carPos)
        .addScaledVector(fwd, -back)
        .add(new THREE.Vector3(
          Math.cos(car.yaw) * swing * -1,  // lateral offset from heading
          height,
          -Math.sin(car.yaw) * swing * -1
        ));

      if (!this.initialized) {
        cam.position.copy(this._desired);
        this.initialized = true;
      } else {
        const k = 1 - Math.exp(-dt * (4.2 + speedRatio * 3.2));
        cam.position.lerp(this._desired, k);
      }
      // keep camera above ground
      if (cam.position.y < 0.6) cam.position.y = 0.6;

      this._look.copy(carPos)
        .addScaledVector(fwd, 4.5 + speedRatio * 5.5)
        .add(new THREE.Vector3(0, 1.1, 0));
      cam.lookAt(this._look);
      cam.fov = THREE.MathUtils.lerp(cam.fov, 62 + speedRatio * 18, 1 - Math.exp(-dt * 5));
    }

    // ---- collision shake ----
    if (this.shake > 0.001) {
      const s = this.shake * this.shake * 0.42;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      cam.position.z += (Math.random() - 0.5) * s;
      cam.rotateZ((Math.random() - 0.5) * s * 0.06);
      this.shake = Math.max(0, this.shake - dt * 2.6);
    }

    cam.updateProjectionMatrix();
  }
}
