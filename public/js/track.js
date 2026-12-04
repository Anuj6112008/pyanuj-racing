/* PYANUJ RACING — track construction & navigation data
 * A closed circuit built from a Catmull-Rom spline: asphalt road, markings,
 * barriers, grass, trees, buildings, lamps, signs, checkpoints, sky.
 * Also exposes arc-length navigation helpers used by physics, AI and race logic.
 */
import * as THREE from 'three';

// ------------------------------------------------------------ helpers
function canvasTexture(size, draw, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function asphaltTexture() {
  return canvasTexture(256, (ctx, s) => {
    ctx.fillStyle = '#26282c';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 9000; i++) {
      const g = 26 + Math.random() * 34;
      ctx.fillStyle = `rgb(${g},${g + 1},${g + 4})`;
      ctx.fillRect(Math.random() * s, Math.random() * s, 1.4, 1.4);
    }
    for (let i = 0; i < 60; i++) {
      ctx.strokeStyle = `rgba(10,10,12,${0.05 + Math.random() * 0.1})`;
      ctx.beginPath();
      ctx.moveTo(Math.random() * s, Math.random() * s);
      ctx.lineTo(Math.random() * s, Math.random() * s);
      ctx.stroke();
    }
  }, 2, 1);
}

function grassTexture() {
  return canvasTexture(256, (ctx, s) => {
    ctx.fillStyle = '#2c5228';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 7000; i++) {
      const v = Math.random();
      ctx.fillStyle = v > 0.6 ? `rgba(70,120,50,${0.25 + Math.random() * 0.4})`
        : `rgba(24,58,26,${0.25 + Math.random() * 0.45})`;
      ctx.fillRect(Math.random() * s, Math.random() * s, 1.6, 2.6);
    }
  }, 90, 90);
}

function checkerTexture() {
  const tex = canvasTexture(128, (ctx, s) => {
    const n = 8, cell = s / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      ctx.fillStyle = (x + y) % 2 ? '#111' : '#f2f2f2';
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }, 4, 1);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function windowTexture(base = '#1a2436') {
  return canvasTexture(128, (ctx, s) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, s, s);
    for (let y = 8; y < s; y += 20) for (let x = 8; x < s; x += 18) {
      const lit = Math.random() > 0.45;
      ctx.fillStyle = lit ? (Math.random() > 0.5 ? '#ffd98a' : '#9fd8ff') : '#0c1220';
      ctx.fillRect(x, y, 11, 12);
    }
  }, 1, 1);
}

function signTexture(text, bg = '#0a1420', fg = '#00e5ff') {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 160;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = fg; ctx.lineWidth = 8; ctx.strokeRect(6, 6, 500, 148);
  ctx.fillStyle = fg;
  ctx.font = 'bold 74px Arial Black, Arial';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 84);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const CONTROL_POINTS = [
  [0, -170], [110, -172], [172, -132], [182, -60], [150, -6], [158, 58],
  [196, 112], [156, 164], [64, 178], [-6, 146], [-70, 168], [-146, 152],
  [-186, 96], [-152, 34], [-184, -26], [-172, -108], [-118, -158]
];

export class Track {
  constructor(scene, quality = 'medium') {
    this.scene = scene;
    this.quality = quality;
    this.roadHalfWidth = 8;
    this.barrierOffset = 9.4;
    this.group = new THREE.Group();
    this.group.name = 'Track';
    scene.add(this.group);

    // --- spline -------------------------------------------------
    const pts = CONTROL_POINTS.map(([x, z]) => new THREE.Vector3(x, 0, z));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);

    // --- arc-length samples -------------------------------------
    const N = 600;
    this.sampleCount = N;
    this.samples = [];
    const up = new THREE.Vector3(0, 1, 0);
    const raw = this.curve.getSpacedPoints(N); // N+1 points, last == first for closed
    for (let i = 0; i < N; i++) {
      const p = raw[i].clone();
      const t = this.curve.getTangentAt(i / N).normalize();
      const left = new THREE.Vector3().crossVectors(up, t).normalize(); // left side normal
      this.samples.push({ p, t, left });
    }
    this.length = this.curve.getLength();

    this._tmp = new THREE.Vector3();
    this._hint = 0;

    this._buildGround();
    this._buildRoad();
    this._buildMarkings();
    this._buildBarriers();
    this._buildStartLine();
    this._buildCheckpoints();
    this._buildScenery(quality);
    this._buildSky();

    // start transform
    const s0 = this.samples[0];
    this.startPos = s0.p.clone();
    this.startHeading = Math.atan2(s0.t.x, s0.t.z);
  }

  // ------------------------------------------------------------ build
  _buildGround() {
    const tex = grassTexture();
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), mat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    ground.receiveShadow = true;
    this.group.add(ground);
  }

  _buildRoad() {
    const N = this.sampleCount;
    const half = this.roadHalfWidth;
    const pos = new Float32Array((N + 1) * 2 * 3);
    const uv = new Float32Array((N + 1) * 2 * 2);
    const idx = [];
    let dist = 0;
    for (let i = 0; i <= N; i++) {
      const s = this.samples[i % N];
      if (i > 0) dist += s.p.distanceTo(this.samples[(i - 1) % N].p);
      const l = s.p.clone().addScaledVector(s.left, half);
      const r = s.p.clone().addScaledVector(s.left, -half);
      const vi = i * 6;
      pos[vi] = l.x; pos[vi + 1] = 0.02; pos[vi + 2] = l.z;
      pos[vi + 3] = r.x; pos[vi + 4] = 0.02; pos[vi + 5] = r.z;
      const ui = i * 4;
      uv[ui] = 0; uv[ui + 1] = dist / 6;
      uv[ui + 2] = 1; uv[ui + 3] = dist / 6;
      if (i < N) {
        const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
        idx.push(a, b, c, b, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();

    const tex = asphaltTexture();
    const mat = new THREE.MeshStandardMaterial({
      map: tex, roughness: 0.92, metalness: 0.05,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1
    });
    const road = new THREE.Mesh(geo, mat);
    road.receiveShadow = true;
    road.name = 'Road';
    this.group.add(road);

    // asphalt runoff / verge (slightly wider dark strip)
    const verge = new THREE.Mesh(
      (() => {
        const g = geo.clone();
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const v = new THREE.Vector3().fromBufferAttribute(p, i);
          const s = this.samples[i % N];
          const lat = v.clone().sub(s.p).dot(s.left);
          const widen = Math.sign(lat) * 1.6;
          v.addScaledVector(s.left, widen);
          v.y = 0.005;
          p.setXYZ(i, v.x, v.y, v.z);
        }
        return g;
      })(),
      new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 1 })
    );
    verge.receiveShadow = true;
    this.group.add(verge);
  }

  _buildMarkings() {
    const N = this.sampleCount;
    const half = this.roadHalfWidth;
    const white = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.6 });

    // continuous edge lines
    for (const side of [1, -1]) {
      const pos = [];
      const idx = [];
      const w = 0.16;
      for (let i = 0; i <= N; i++) {
        const s = this.samples[i % N];
        const c = s.p.clone().addScaledVector(s.left, side * (half - 0.55));
        const off = s.left.clone().multiplyScalar(w);
        pos.push(c.x + off.x, 0.035, c.z + off.z, c.x - off.x, 0.035, c.z - off.z);
        if (i < N) {
          const a = i * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      this.group.add(new THREE.Mesh(g, white));
    }

    // dashed centre line (every other sample-pair)
    const dashPos = [];
    const dashIdx = [];
    let v = 0;
    const w = 0.12;
    for (let i = 0; i < N; i += 4) {
      const a = this.samples[i];
      const b = this.samples[(i + 2) % N];
      const dir = b.p.clone().sub(a.p).normalize();
      const n = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
      const a1 = a.p.clone().addScaledVector(n, w), a2 = a.p.clone().addScaledVector(n, -w);
      const b1 = b.p.clone().addScaledVector(n, w), b2 = b.p.clone().addScaledVector(n, -w);
      dashPos.push(
        a1.x, 0.035, a1.z, a2.x, 0.035, a2.z,
        b1.x, 0.035, b1.z, b2.x, 0.035, b2.z
      );
      dashIdx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      v += 4;
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute(dashPos, 3));
    dg.setIndex(dashIdx);
    dg.computeVertexNormals();
    this.group.add(new THREE.Mesh(dg, white));
  }

  _buildBarriers() {
    const N = this.sampleCount;
    const off = this.barrierOffset;
    const count = N * 2;
    const geo = new THREE.BoxGeometry(1.6, 0.9, 0.55);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.1 });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.castShadow = this.quality !== 'low';
    mesh.receiveShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const colA = new THREE.Color(0xe63946);
    const colB = new THREE.Color(0xf1f1f1);
    let i = 0;
    for (let s = 0; s < N; s++) {
      const sm = this.samples[s];
      for (const side of [1, -1]) {
        const p = sm.p.clone().addScaledVector(sm.left, side * off);
        const yaw = Math.atan2(sm.t.x, sm.t.z);
        q.setFromAxisAngle(up, yaw);
        m.compose(new THREE.Vector3(p.x, 0.45, p.z), q, new THREE.Vector3(1, 1, 1));
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, (Math.floor(s / 3) % 2) ? colA : colB);
        i++;
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.name = 'Barriers';
    this.group.add(mesh);
  }

  _buildStartLine() {
    const s0 = this.samples[0];
    const half = this.roadHalfWidth;
    const g = new THREE.PlaneGeometry(half * 2, 3);
    const tex = checkerTexture();
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 });
    const mesh = new THREE.Mesh(g, mat);
    mesh.rotation.x = -Math.PI / 2;
    const yaw = Math.atan2(s0.t.x, s0.t.z);
    mesh.rotation.z = -yaw;
    mesh.position.copy(s0.p).setY(0.04);
    this.group.add(mesh);

    // start gantry
    const postMat = new THREE.MeshStandardMaterial({ color: 0x141a26, roughness: 0.5, metalness: 0.6 });
    const gantry = new THREE.Group();
    for (const side of [1, -1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 8, 8), postMat);
      post.position.copy(s0.p).addScaledVector(s0.left, side * (half + 1.4)).setY(4);
      post.castShadow = true;
      gantry.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry((half + 1.4) * 2, 1.4, 0.7), postMat);
    beam.position.copy(s0.p).setY(7.6);
    beam.rotation.y = yaw;
    beam.castShadow = true;
    gantry.add(beam);
    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry((half + 1.2) * 2, 1.1),
      new THREE.MeshStandardMaterial({ map: signTexture('PYANUJ RACING', '#05070d', '#00e5ff'), emissive: 0x003344, emissiveIntensity: 0.6 })
    );
    banner.position.copy(s0.p).addScaledVector(s0.t, 0.36).setY(7.6);
    banner.rotation.y = yaw;
    gantry.add(banner);
    this.group.add(gantry);
  }

  _buildCheckpoints() {
    // 8 checkpoints at even fractions (excluding the start/finish itself)
    this.checkpoints = [];
    const count = 8;
    const pillarGeo = new THREE.CylinderGeometry(0.16, 0.16, 3.4, 6);
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x061018, emissive: 0x00e5ff, emissiveIntensity: 1.4, roughness: 0.4
    });
    for (let i = 1; i <= count; i++) {
      const f = i / (count + 1);
      this.checkpoints.push(f);
      const idx = Math.round(f * this.sampleCount) % this.sampleCount;
      const s = this.samples[idx];
      for (const side of [1, -1]) {
        const p = s.p.clone().addScaledVector(s.left, side * (this.roadHalfWidth + 0.7));
        const mesh = new THREE.Mesh(pillarGeo, pillarMat);
        mesh.position.copy(p).setY(1.7);
        mesh.castShadow = false;
        this.group.add(mesh);
        // small flag plate
        const flag = new THREE.Mesh(
          new THREE.BoxGeometry(0.9, 0.5, 0.06),
          new THREE.MeshStandardMaterial({ color: i % 2 ? 0xff2d78 : 0x00e5ff, emissive: i % 2 ? 0x660022 : 0x003344, emissiveIntensity: 0.8 })
        );
        flag.position.copy(p).setY(3.3);
        flag.rotation.y = Math.atan2(s.t.x, s.t.z);
        this.group.add(flag);
      }
    }
  }

  _buildScenery(quality) {
    const counts = { low: { trees: 70, lamps: 10, rocks: 20 }, medium: { trees: 130, lamps: 18, rocks: 34 }, high: { trees: 210, lamps: 26, rocks: 50 } };
    const cfg = counts[quality] || counts.medium;
    const rng = mulberry32(1337);

    // ---- trees (instanced trunk + foliage) ----
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 3, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4130, roughness: 1 });
    const leafGeo = new THREE.ConeGeometry(2.1, 5.2, 7);
    const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, cfg.trees);
    const leaves = new THREE.InstancedMesh(leafGeo, leafMat, cfg.trees);
    trunks.castShadow = leaves.castShadow = quality !== 'low';
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3();
    const green = new THREE.Color();
    let placed = 0, guard = 0;
    while (placed < cfg.trees && guard++ < cfg.trees * 30) {
      const f = rng();
      const idx = Math.floor(f * this.sampleCount) % this.sampleCount;
      const s = this.samples[idx];
      const side = rng() > 0.5 ? 1 : -1;
      const lat = side * (16 + rng() * 55);
      const p = s.p.clone().addScaledVector(s.left, lat);
      if (Math.abs(p.x) > 700 || Math.abs(p.z) > 700) continue;
      const scale = 0.75 + rng() * 0.7;
      const yaw = rng() * Math.PI * 2;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      sc.set(scale, scale, scale);
      pv.set(p.x, 1.5 * scale, p.z);
      m.compose(pv, q, sc);
      trunks.setMatrixAt(placed, m);
      pv.set(p.x, (3 + 2.6) * scale, p.z);
      m.compose(pv, q, sc);
      leaves.setMatrixAt(placed, m);
      green.setHSL(0.28 + rng() * 0.08, 0.55 + rng() * 0.2, 0.24 + rng() * 0.14);
      leaves.setColorAt(placed, green);
      placed++;
    }
    trunks.count = leaves.count = placed;
    trunks.instanceMatrix.needsUpdate = leaves.instanceMatrix.needsUpdate = true;
    if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    this.group.add(trunks, leaves);

    // ---- street lamps on straights ----
    const poleGeo = new THREE.CylinderGeometry(0.1, 0.14, 6.5, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2c3442, roughness: 0.6, metalness: 0.5 });
    const headGeo = new THREE.BoxGeometry(0.5, 0.22, 1.4);
    const headMat = new THREE.MeshStandardMaterial({ color: 0x222a36, emissive: 0xffd9a0, emissiveIntensity: 1.6 });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, cfg.lamps);
    const heads = new THREE.InstancedMesh(headGeo, headMat, cfg.lamps);
    let li = 0;
    for (let i = 0; i < cfg.lamps; i++) {
      const idx = Math.floor((i / cfg.lamps) * this.sampleCount) % this.sampleCount;
      const s = this.samples[idx];
      const side = i % 2 ? 1 : -1;
      const p = s.p.clone().addScaledVector(s.left, side * (this.roadHalfWidth + 2.6));
      const yaw = Math.atan2(s.t.x, s.t.z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      m.compose(new THREE.Vector3(p.x, 3.25, p.z), q, new THREE.Vector3(1, 1, 1));
      poles.setMatrixAt(li, m);
      const hp = p.clone().addScaledVector(s.left, -side * 0.7).setY(6.4);
      m.compose(hp, q, new THREE.Vector3(1, 1, 1));
      heads.setMatrixAt(li, m);
      li++;
    }
    poles.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = true;
    poles.castShadow = quality === 'high';
    this.group.add(poles, heads);

    // ---- trackside buildings (pit + grandstand) ----
    const s0 = this.samples[0];
    const wallTex = windowTexture('#182234');
    const bldMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.85, metalness: 0.1 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x0d1522, roughness: 0.7, metalness: 0.3 });

    const pit = new THREE.Group();
    const pitBody = new THREE.Mesh(new THREE.BoxGeometry(46, 9, 12), bldMat);
    pitBody.position.y = 4.5;
    pitBody.castShadow = pitBody.receiveShadow = true;
    pit.add(pitBody);
    const pitRoof = new THREE.Mesh(new THREE.BoxGeometry(48, 0.7, 13.4), roofMat);
    pitRoof.position.y = 9.3;
    pit.add(pitRoof);
    const pitSign = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 3),
      new THREE.MeshStandardMaterial({ map: signTexture('PIT LANE', '#0a1420', '#ffb300'), emissive: 0x553300, emissiveIntensity: 0.7 })
    );
    pitSign.position.set(0, 7, 6.3);
    pit.add(pitSign);
    pit.position.copy(s0.p).addScaledVector(s0.left, 20);
    pit.position.y = 0;
    pit.rotation.y = Math.atan2(s0.t.x, s0.t.z);
    this.group.add(pit);

    // grandstand opposite
    const stand = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const tier = new THREE.Mesh(
        new THREE.BoxGeometry(40, 1.4, 3.2),
        new THREE.MeshStandardMaterial({ color: i % 2 ? 0x223047 : 0x1a2436, roughness: 0.9 })
      );
      tier.position.set(0, 0.7 + i * 1.4, -i * 3.2);
      tier.castShadow = true;
      stand.add(tier);
    }
    const standRoof = new THREE.Mesh(new THREE.BoxGeometry(42, 0.5, 17), roofMat);
    standRoof.position.set(0, 8.6, -7);
    standRoof.rotation.x = 0.12;
    stand.add(standRoof);
    stand.position.copy(s0.p).addScaledVector(s0.left, -20);
    stand.rotation.y = Math.atan2(s0.t.x, s0.t.z);
    this.group.add(stand);

    // marshal posts / road signs at a few corners
    const signDefs = [
      { text: 'BRAKE', fg: '#ff2d78' },
      { text: 'PYANUJ', fg: '#00e5ff' },
      { text: '>>>', fg: '#ffb300' },
      { text: 'FINISH', fg: '#2dff8a' }
    ];
    signDefs.forEach((sd, i) => {
      const idx = Math.floor((i / signDefs.length + 0.12) * this.sampleCount) % this.sampleCount;
      const s = this.samples[idx];
      const side = i % 2 ? 1 : -1;
      const p = s.p.clone().addScaledVector(s.left, side * (this.roadHalfWidth + 3.2));
      const board = new THREE.Mesh(
        new THREE.PlaneGeometry(4.4, 1.4),
        new THREE.MeshStandardMaterial({ map: signTexture(sd.text, '#0a1420', sd.fg), side: THREE.DoubleSide, roughness: 0.7 })
      );
      board.position.copy(p).setY(2.4);
      board.rotation.y = Math.atan2(s.t.x, s.t.z) + (side > 0 ? Math.PI * 0.12 : -Math.PI * 0.12);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2, 5),
        new THREE.MeshStandardMaterial({ color: 0x99a3b1 }));
      post.position.copy(p).setY(1);
      this.group.add(board, post);
    });

    // distant hills ring
    const hillMat = new THREE.MeshStandardMaterial({ color: 0x1d3326, roughness: 1 });
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + rng() * 0.2;
      const r = 520 + rng() * 180;
      const h = 40 + rng() * 70;
      const hill = new THREE.Mesh(new THREE.ConeGeometry(70 + rng() * 60, h, 6), hillMat);
      hill.position.set(Math.cos(a) * r, h / 2 - 6, Math.sin(a) * r);
      hill.rotation.y = rng() * Math.PI;
      this.group.add(hill);
    }
  }

  _buildSky() {
    const geo = new THREE.SphereGeometry(900, 24, 14);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(0x0a1a3a) },
        mid: { value: new THREE.Color(0x2a5f9e) },
        bottom: { value: new THREE.Color(0xffb98a) }
      },
      vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 bottom;
        void main(){
          float h = normalize(vP).y;
          vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.55, h)) : mix(mid, bottom, smoothstep(0.0, -0.35, h));
          gl_FragColor = vec4(c, 1.0);
        }`
    });
    const sky = new THREE.Mesh(geo, mat);
    sky.name = 'Sky';
    this.scene.add(sky);
    this.sky = sky;
  }

  // ------------------------------------------------------------ navigation
  /**
   * Progress/lateral lookup. Windowed search around hint for stability.
   * @param {THREE.Vector3} pos
   * @param {number} hintIndex previous sample index (or -1)
   * @returns {{index:number, progress:number, lateral:number, dist2:number, tangent:THREE.Vector3}}
   */
  progressInfo(pos, hintIndex = -1) {
    const N = this.sampleCount;
    let best = -1, bestD = Infinity;
    if (hintIndex >= 0) {
      const win = 60;
      for (let k = -win; k <= win; k++) {
        const i = ((hintIndex + k) % N + N) % N;
        const d = this.samples[i].p.distanceToSquared(pos);
        if (d < bestD) { bestD = d; best = i; }
      }
      // fallback: full scan if we seem lost
      if (bestD > 400) {
        bestD = Infinity; best = -1;
      }
    }
    if (best < 0) {
      for (let i = 0; i < N; i++) {
        const d = this.samples[i].p.distanceToSquared(pos);
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    const s = this.samples[best];
    const lateral = pos.clone().sub(s.p).dot(s.left);
    return {
      index: best,
      progress: best / N,
      lateral,
      dist2: bestD,
      tangent: s.t
    };
  }

  /** world position + frame at a given progress (0..1) */
  frameAt(progress) {
    const N = this.sampleCount;
    const f = ((progress % 1) + 1) % 1;
    const i = Math.floor(f * N) % N;
    const s = this.samples[i];
    return { pos: s.p.clone(), tangent: s.t.clone(), left: s.left.clone() };
  }

  /** average curvature (rad/m) ahead of a progress (0 = straight) */
  curvatureAhead(progress, span = 0.03) {
    const N = this.sampleCount;
    const i0 = Math.floor((((progress % 1) + 1) % 1) * N);
    const i1 = (i0 + Math.round(span * N)) % N;
    const a = this.samples[i0].t;
    const b = this.samples[i1].t;
    const angle = Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1));
    const dist = span * this.length + 1e-3;
    return angle / dist;
  }

  dispose() {
    this.group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
      }
    });
    this.scene.remove(this.group);
    if (this.sky) { this.sky.geometry.dispose(); this.sky.material.dispose(); this.scene.remove(this.sky); }
  }
}

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
