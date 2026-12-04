/* PYANUJ RACING — particle effects: tyre smoke, exhaust, collision sparks.
 * Single Points draw call with a custom soft-sprite shader. */
import * as THREE from 'three';

const VERT = `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vAlpha = aAlpha;
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (420.0 / max(1.0, -mv.z));
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = `
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d);
  float a = smoothstep(0.5, 0.12, r) * vAlpha;
  if (a < 0.012) discard;
  gl_FragColor = vec4(vColor, a);
}`;

export class ParticleField {
  constructor(scene, max = 900) {
    this.max = max;
    this.cursor = 0;
    this.positions = new Float32Array(max * 3);
    this.colors = new Float32Array(max * 3);
    this.sizes = new Float32Array(max);
    this.alphas = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grow = new Float32Array(max);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    geo.setDrawRange(0, max);
    this.geo = geo;

    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false,
      blending: THREE.NormalBlending
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this._c = new THREE.Color();
  }

  spawn(x, y, z, vx, vy, vz, life, size, color, grow = 1.6) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.positions[i * 3] = x; this.positions[i * 3 + 1] = y; this.positions[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = life; this.maxLife[i] = life;
    this.sizes[i] = size; this.grow[i] = grow;
    this._c.set(color);
    this.colors[i * 3] = this._c.r; this.colors[i * 3 + 1] = this._c.g; this.colors[i * 3 + 2] = this._c.b;
    this.alphas[i] = 0.85;
  }

  update(dt) {
    const { positions, vel, life, maxLife, alphas, sizes, grow } = this;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) { if (alphas[i] !== 0) alphas[i] = 0; continue; }
      life[i] -= dt;
      const t = Math.max(0, life[i] / maxLife[i]);
      positions[i * 3] += vel[i * 3] * dt;
      positions[i * 3 + 1] += vel[i * 3 + 1] * dt;
      positions[i * 3 + 2] += vel[i * 3 + 2] * dt;
      vel[i * 3] *= (1 - 1.6 * dt);
      vel[i * 3 + 2] *= (1 - 1.6 * dt);
      vel[i * 3 + 1] *= (1 - 0.6 * dt);
      sizes[i] += grow[i] * dt;
      alphas[i] = 0.85 * t * t;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
  }

  dispose() {
    this.points.parent && this.points.parent.remove(this.points);
    this.geo.dispose();
    this.points.material.dispose();
  }
}

export class EffectsManager {
  constructor(scene, quality = 'medium') {
    const caps = { low: 350, medium: 900, high: 1600 };
    this.field = new ParticleField(scene, caps[quality] || 900);
    this.quality = quality;
    this._acc = 0;
    this._tmp = new THREE.Vector3();
  }

  /** called each frame for each car */
  carEffects(dt, carState, physics) {
    const speed = physics.speed;
    const drift = Math.abs(physics.driftAngle);
    const st = physics.stuckTimer > 0.5 && speed < 2;

    // tyre smoke when drifting, braking hard or spinning
    const smokeIntensity =
      (drift > 0.2 && speed > 5 ? (drift - 0.2) * 3 : 0) +
      (physics.brakeVisual > 0.6 && speed > 14 ? 0.5 : 0) +
      (st ? 0.8 : 0);

    if (smokeIntensity > 0.05) {
      const n = Math.min(4, Math.ceil(smokeIntensity * 3 * (this.quality === 'low' ? 1 : 2)));
      for (let k = 0; k < n; k++) {
        if (Math.random() > 0.55) continue;
        // rear wheels world positions
        const yaw = physics.yaw;
        const back = this._tmp.set(-Math.sin(yaw), 0, -Math.cos(yaw));
        const side = (Math.random() > 0.5 ? 1 : -1) * 0.95;
        const x = physics.position.x + back.x * 1.45 + Math.cos(yaw) * side;
        const z = physics.position.z + back.z * 1.45 - Math.sin(yaw) * side;
        this.field.spawn(
          x, 0.22, z,
          (Math.random() - 0.5) * 1.6 + back.x * 2,
          0.7 + Math.random() * 1.1,
          (Math.random() - 0.5) * 1.6 + back.z * 2,
          0.7 + Math.random() * 0.5,
          1.1,
          smokeIntensity > 1.1 ? 0xdfe6ee : 0x9aa3ad,
          2.6
        );
      }
    }

    // exhaust puffs under load
    if (physics.brakeVisual >= 0 && carState.longSpeed > -1 && Math.random() < 0.14 + physics.accelLong * 0.004) {
      const yaw = physics.yaw;
      const back = this._tmp.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      const x = physics.position.x + back.x * 2.3;
      const z = physics.position.z + back.z * 2.3;
      this.field.spawn(
        x, 0.34, z,
        back.x * 3 + (Math.random() - 0.5), 0.4, back.z * 3 + (Math.random() - 0.5),
        0.4, 0.6, 0x666c75, 1.8
      );
    }
  }

  sparks(pos, strength = 1) {
    const n = Math.min(22, Math.round(8 * strength));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 3 + Math.random() * 7 * strength;
      this.field.spawn(
        pos.x, pos.y + 0.4, pos.z,
        Math.cos(a) * s, 1.5 + Math.random() * 3.5, Math.sin(a) * s,
        0.35 + Math.random() * 0.3, 0.5, Math.random() > 0.4 ? 0xffcc55 : 0xff8833, -0.4
      );
    }
  }

  nitroBurst(pos, yaw) {
    const back = this._tmp.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    for (let i = 0; i < 4; i++) {
      this.field.spawn(
        pos.x + back.x * 2.4 + (Math.random() - 0.5) * 0.4, 0.36, pos.z + back.z * 2.4 + (Math.random() - 0.5) * 0.4,
        back.x * 9 + (Math.random() - 0.5) * 2, 0.6, back.z * 9 + (Math.random() - 0.5) * 2,
        0.3, 1.0, 0x66d9ff, 1.2
      );
    }
  }

  update(dt) { this.field.update(dt); }
  dispose() { this.field.dispose(); }
}
