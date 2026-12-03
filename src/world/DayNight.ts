import * as THREE from 'three';
import { DAYNIGHT } from '../config/Phase3Config';

const DAY = { hemiSky: new THREE.Color(0xdff2ff), hemiGround: new THREE.Color(0x6a8a4a), sun: new THREE.Color(0xfff4e0), top: new THREE.Color(0x4a9ae8), horizon: new THREE.Color(0xcdeeff), fog: new THREE.Color(0xcdeeff) };
const DUSK = { hemiSky: new THREE.Color(0xf0c8a8), hemiGround: new THREE.Color(0x6a5a4a), sun: new THREE.Color(0xffa860), top: new THREE.Color(0x5a5aa8), horizon: new THREE.Color(0xf0a070), fog: new THREE.Color(0xe0a888) };
const NIGHT = { hemiSky: new THREE.Color(0x6a7ac8), hemiGround: new THREE.Color(0x2a3048), sun: new THREE.Color(0xa8c0ff), top: new THREE.Color(0x0e1638), horizon: new THREE.Color(0x2a3a6a), fog: new THREE.Color(0x26345e) };

/**
 * Day/night cycle driven by simulation time (pauses with the game). Lighting is
 * adjusted through the existing hemisphere/ambient/directional lights and sky
 * uniforms only — no extra per-pixel lights over the world.
 */
export class DayNight {
  t = 30; // start in the morning
  readonly total = DAYNIGHT.day + DAYNIGHT.sunset + DAYNIGHT.night + DAYNIGHT.sunrise;
  /** 0 = full day, 1 = full night. */
  night = 0;
  phase: 'day' | 'sunset' | 'night' | 'sunrise' = 'day';
  private fireflies: THREE.Points;
  private tmp = { a: new THREE.Color(), b: new THREE.Color() };

  constructor(
    private scene: THREE.Scene,
    private hemi: THREE.HemisphereLight,
    private ambient: THREE.AmbientLight,
    private sun: THREE.DirectionalLight,
    private sky: THREE.ShaderMaterial,
    private lanterns: THREE.MeshBasicMaterial[],
  ) {
    // Fireflies: one Points cloud around the meadow/jungle, visible at night.
    const n = 160;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 110;
      pos[i * 3 + 1] = 0.6 + Math.random() * 2.4;
      pos[i * 3 + 2] = -20 + Math.random() * 70;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.fireflies = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xf8ff8a, size: 0.22, transparent: true, opacity: 0, depthWrite: false }));
    this.fireflies.frustumCulled = false;
    scene.add(this.fireflies);
  }

  update(dt: number, time: number): void {
    this.t = (this.t + dt) % this.total;
    const { day, sunset, night } = DAYNIGHT;
    let n: number, dusk: number;
    if (this.t < day) { this.phase = 'day'; n = 0; dusk = 0; }
    else if (this.t < day + sunset) { this.phase = 'sunset'; const k = (this.t - day) / sunset; n = k; dusk = Math.sin(k * Math.PI); }
    else if (this.t < day + sunset + night) { this.phase = 'night'; n = 1; dusk = 0; }
    else { this.phase = 'sunrise'; const k = (this.t - day - sunset - night) / DAYNIGHT.sunrise; n = 1 - k; dusk = Math.sin(k * Math.PI); }
    this.night = n;
    const mix = (key: keyof typeof DAY, out: THREE.Color) => out.copy(DAY[key]).lerp(NIGHT[key], n).lerp(DUSK[key], dusk * 0.7);
    mix('hemiSky', this.hemi.color);
    mix('hemiGround', this.hemi.groundColor);
    mix('sun', this.sun.color);
    // Keep night bright enough for mobile navigation.
    this.hemi.intensity = 1.35 - n * 0.55;
    this.ambient.intensity = 0.35 - n * 0.1;
    this.sun.intensity = 2.1 - n * 1.45;
    mix('top', this.sky.uniforms.top.value as THREE.Color);
    mix('horizon', this.sky.uniforms.horizon.value as THREE.Color);
    mix('horizon', this.sky.uniforms.bottom.value as THREE.Color);
    if (this.scene.fog) mix('fog', (this.scene.fog as THREE.Fog).color);
    (this.fireflies.material as THREE.PointsMaterial).opacity = n * (0.6 + Math.sin(time * 3) * 0.3);
    this.fireflies.visible = n > 0.05;
    for (const m of this.lanterns) m.color.setRGB(0.6 + n * 0.4, 0.45 + n * 0.4, 0.2 + n * 0.15);
    void this.tmp;
  }

  /** Seconds until the next phase change (for the HUD indicator). */
  get isNight(): boolean { return this.night > 0.5; }
}
