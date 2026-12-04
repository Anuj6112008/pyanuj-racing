/* PYANUJ RACING — vehicle model factory
 * Builds a detailed procedural sports coupe: chassis, cabin, aero parts,
 * four wheels (front two steer, all four spin), lights, exhausts, nitro flames.
 * A downloaded GLB can be substituted later via loadExternalCar().
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export function buildCar({ color = 0x00e5ff, accent = 0x0a1420, quality = 'medium' } = {}) {
  const group = new THREE.Group();
  group.name = 'Car';

  const bodyMat = new THREE.MeshStandardMaterial({
    color, metalness: 0.65, roughness: 0.32
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accent, metalness: 0.5, roughness: 0.5
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0a1622, metalness: 0.9, roughness: 0.12
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x12151a, metalness: 0.4, roughness: 0.6
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xcfd6de, metalness: 1, roughness: 0.18
  });

  // ---------- main body ----------
  const body = new THREE.Mesh(new RoundedBoxGeometry(1.9, 0.62, 4.3, 4, 0.22), bodyMat);
  body.position.y = 0.52;
  group.add(body);

  // nose wedge
  const nose = new THREE.Mesh(new RoundedBoxGeometry(1.78, 0.34, 1.1, 3, 0.14), bodyMat);
  nose.position.set(0, 0.4, 1.95);
  nose.rotation.x = -0.09;
  group.add(nose);

  // side skirts
  for (const side of [1, -1]) {
    const skirt = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.22, 3.1, 2, 0.06), carbonMat);
    skirt.position.set(side * 0.97, 0.3, -0.1);
    group.add(skirt);
  }

  // ---------- cabin ----------
  const cabin = new THREE.Mesh(new RoundedBoxGeometry(1.5, 0.52, 1.9, 4, 0.18), glassMat);
  cabin.position.set(0, 1.0, -0.35);
  group.add(cabin);
  const roof = new THREE.Mesh(new RoundedBoxGeometry(1.36, 0.16, 1.5, 3, 0.08), bodyMat);
  roof.position.set(0, 1.26, -0.42);
  group.add(roof);

  // rear haunches
  for (const side of [1, -1]) {
    const h = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.4, 1.5, 3, 0.14), bodyMat);
    h.position.set(side * 0.86, 0.68, -1.35);
    group.add(h);
  }

  // ---------- aero ----------
  const wing = new THREE.Mesh(new RoundedBoxGeometry(1.86, 0.09, 0.5, 2, 0.03), carbonMat);
  wing.position.set(0, 1.16, -2.05);
  wing.rotation.x = 0.16;
  group.add(wing);
  for (const side of [1, -1]) {
    const stay = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.34, 0.2), carbonMat);
    stay.position.set(side * 0.72, 0.98, -2.0);
    group.add(stay);
  }
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.06, 0.5), carbonMat);
  splitter.position.set(0, 0.2, 2.35);
  group.add(splitter);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.16, 0.4), carbonMat);
  diffuser.position.set(0, 0.24, -2.15);
  diffuser.rotation.x = 0.35;
  group.add(diffuser);

  // ---------- mirrors ----------
  for (const side of [1, -1]) {
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 0.05), carbonMat);
    stalk.position.set(side * 1.0, 0.98, 0.55);
    group.add(stalk);
    const mirror = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.13, 0.1, 2, 0.04), bodyMat);
    mirror.position.set(side * 1.14, 1.0, 0.55);
    group.add(mirror);
  }

  // ---------- lights ----------
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, emissive: 0xfff3d0, emissiveIntensity: 2.2, roughness: 0.2
  });
  const headlights = [];
  for (const side of [1, -1]) {
    const hl = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.16, 0.1, 2, 0.05), headMat);
    hl.position.set(side * 0.6, 0.58, 2.42);
    hl.rotation.x = -0.1;
    group.add(hl);
    headlights.push(hl);
  }
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x330000, emissive: 0xff1111, emissiveIntensity: 0.35, roughness: 0.35
  });
  const brakeLights = [];
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 0.08), brakeMat);
  tailBar.position.set(0, 0.72, -2.2);
  group.add(tailBar);
  brakeLights.push(tailBar);
  for (const side of [1, -1]) {
    const bl = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.2, 0.08, 2, 0.05), brakeMat);
    bl.position.set(side * 0.72, 0.72, -2.2);
    group.add(bl);
    brakeLights.push(bl);
  }

  // ---------- exhausts + nitro flames ----------
  const exhausts = [];
  const flames = [];
  for (const side of [1, -1]) {
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.22, 10), chromeMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(side * 0.45, 0.34, -2.22);
    group.add(tip);
    exhausts.push(tip);

    const flameMat = new THREE.MeshBasicMaterial({
      color: 0x66ccff, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.85, 8), flameMat);
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(side * 0.45, 0.34, -2.7);
    flame.visible = false;
    group.add(flame);
    flames.push(flame);
  }

  // ---------- wheels ----------
  const wheelDef = { radius: 0.37, width: 0.3 };
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.92 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xb9c2cc, metalness: 0.95, roughness: 0.25 });
  const caliperMat = new THREE.MeshStandardMaterial({ color: 0xff3b30, roughness: 0.4, metalness: 0.3 });

  const wheels = [];
  const frontWheels = [];
  const positions = [
    [0.92, 0.37, 1.42, true],
    [-0.92, 0.37, 1.42, true],
    [0.95, 0.37, -1.42, false],
    [-0.95, 0.37, -1.42, false]
  ];
  for (const [x, y, z, isFront] of positions) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(x, y, z);
    const spinner = new THREE.Group();
    steerPivot.add(spinner);

    const tire = new THREE.Mesh(
      new THREE.CylinderGeometry(wheelDef.radius, wheelDef.radius, wheelDef.width, 20),
      tireMat
    );
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    spinner.add(tire);

    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(wheelDef.radius * 0.62, wheelDef.radius * 0.62, wheelDef.width + 0.02, 16),
      rimMat
    );
    rim.rotation.z = Math.PI / 2;
    spinner.add(rim);

    // 5 spokes
    for (let i = 0; i < 5; i++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(wheelDef.width + 0.04, 0.07, wheelDef.radius * 1.1), rimMat);
      spoke.rotation.x = (i / 5) * Math.PI * 2;
      spinner.add(spoke);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, wheelDef.width + 0.06, 8), caliperMat);
    hub.rotation.z = Math.PI / 2;
    spinner.add(hub);

    group.add(steerPivot);
    wheels.push({ steerPivot, spinner, isFront });
    if (isFront) frontWheels.push(steerPivot);
  }

  // shadow blob (cheap, always on)
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 5.0),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false })
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.04;
  group.add(blob);

  // cast shadows (quality gated by caller)
  group.traverse(o => {
    if (o.isMesh && o !== blob) { o.castShadow = true; o.receiveShadow = false; }
  });

  group.userData = {
    wheels, frontWheels, brakeLights, headlights, flames, exhausts,
    bodyMat, brakeMat, headMat, blob,
    wheelRadius: wheelDef.radius,
    dimensions: { length: 4.4, width: 1.95, height: 1.35 }
  };
  return group;
}

/** Per-frame visual sync for a car group driven by physics state. */
export function syncCarVisual(car, state, dt) {
  car.position.set(state.position.x, state.position.y, state.position.z);
  car.rotation.y = state.yaw;

  // body lean & squat
  const lean = THREE.MathUtils.clamp(-state.latG * 0.02, -0.09, 0.09);
  const squat = THREE.MathUtils.clamp(-state.accelLong * 0.006, -0.05, 0.05);
  car.rotation.z = THREE.MathUtils.lerp(car.rotation.z, lean, Math.min(1, dt * 8));
  car.rotation.x = THREE.MathUtils.lerp(car.rotation.x, squat, Math.min(1, dt * 8));

  // wheels
  const spin = (state.speed * dt) / car.userData.wheelRadius;
  for (const w of car.userData.wheels) {
    w.spinner.rotation.x += spin;
    if (w.isFront) w.steerPivot.rotation.y = state.steerVisual || 0;
  }

  // lights
  const braking = state.brakeVisual > 0.01 || state.speed < -0.5;
  const target = braking ? 3.2 : 0.35;
  car.userData.brakeMat.emissiveIntensity =
    THREE.MathUtils.lerp(car.userData.brakeMat.emissiveIntensity, target, Math.min(1, dt * 14));

  // nitro flames
  const boosting = state.nitroVisual > 0.01;
  for (const f of car.userData.flames) {
    f.visible = boosting;
    if (boosting) {
      const flick = 0.75 + Math.random() * 0.5;
      f.scale.set(flick, flick * (0.8 + state.nitroVisual * 0.9), flick);
      f.material.opacity = 0.55 + Math.random() * 0.4;
    }
  }

  // shadow blob fades when airborne/offroad handled by caller via state.blobOpacity
  if (state.blobOpacity !== undefined) {
    car.userData.blob.material.opacity = state.blobOpacity;
  }
}
