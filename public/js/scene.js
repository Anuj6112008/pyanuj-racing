/* PYANUJ RACING — renderer / scene / lighting / quality presets */
import * as THREE from 'three';

export const QUALITY = {
  low: { pixelRatio: 1.0, shadows: false, shadowMap: 1024, antialias: false, exposure: 1.0 },
  medium: { pixelRatio: 1.4, shadows: true, shadowMap: 2048, antialias: true, exposure: 1.02 },
  high: { pixelRatio: 2.0, shadows: true, shadowMap: 3072, antialias: true, exposure: 1.06 }
};

export class SceneManager {
  constructor(container, settings) {
    this.container = container;
    this.settings = settings;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.3, 1600);
    this.camera.position.set(0, 6, -14);
    this.canvas = null;
    this.renderer = null;

    this._buildLights();
    this.scene.fog = new THREE.FogExp2(0x8fb3d9, 0.0016);

    this._createRenderer();

    this._sunFollow = new THREE.Vector3();
    this.resize();
  }

  _buildLights() {
    const hemi = new THREE.HemisphereLight(0x9ec9ff, 0x3b5a34, 0.75);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1dd, 2.1);
    sun.position.set(140, 190, 80);
    sun.castShadow = true;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    const d = 90;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 520;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sun = sun;

    // subtle rim light for automotive highlights
    const rim = new THREE.DirectionalLight(0x66ccff, 0.5);
    rim.position.set(-120, 80, -140);
    this.scene.add(rim);
  }

  _createRenderer() {
    const q = QUALITY[this.settings.quality] || QUALITY.medium;
    const canvas = document.createElement('canvas');
    canvas.id = 'game-canvas';
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
    // swap canvas element (a fresh canvas is required for a fresh GL context)
    const old = document.getElementById('game-canvas');
    if (old && old.parentNode) old.parentNode.replaceChild(canvas, old);
    else this.container.appendChild(canvas);
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: q.antialias,
      powerPreference: 'high-performance',
      stencil: false
    });
    this.renderer.shadowMap.enabled = q.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = q.exposure;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.applyResolutionScale(this.settings.resolutionScale);
  }

  applyResolutionScale(percent) {
    const q = QUALITY[this.settings.quality] || QUALITY.medium;
    const dpr = Math.min(window.devicePixelRatio || 1, q.pixelRatio);
    this.renderer.setPixelRatio(dpr * (percent / 100));
    this.resize();
  }

  /** full preset change (recreates GL context on a fresh canvas) */
  setQuality(settings) {
    const prevAA = (QUALITY[this.settings.quality] || QUALITY.medium).antialias;
    const nextAA = (QUALITY[settings.quality] || QUALITY.medium).antialias;
    this.settings = settings;
    const q = QUALITY[settings.quality] || QUALITY.medium;

    if (prevAA !== nextAA) {
      // recreate renderer on a new canvas
      this.renderer.dispose();
      this.renderer.forceContextLoss?.();
      this._createRenderer();
    } else {
      this.renderer.shadowMap.enabled = q.shadows;
      this.renderer.toneMappingExposure = q.exposure;
      this.applyResolutionScale(settings.resolutionScale);
    }
    // shadow map size
    if (this.sun) {
      this.sun.castShadow = q.shadows;
      this.sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
      if (this.sun.shadow.map) {
        this.sun.shadow.map.dispose();
        this.sun.shadow.map = null;
      }
    }
  }

  /** keep the sun's shadow frustum tight around the player */
  followTarget(pos) {
    if (!this.sun) return;
    this._sunFollow.lerp(pos, 0.12);
    this.sun.position.set(this._sunFollow.x + 140, 190, this._sunFollow.z + 80);
    this.sun.target.position.copy(this._sunFollow);
    this.sun.target.updateMatrixWorld();
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.renderer) this.renderer.setSize(w, h, false);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.forceContextLoss?.();
    }
  }
}
