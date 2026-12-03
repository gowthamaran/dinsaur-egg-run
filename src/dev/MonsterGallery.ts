import * as THREE from 'three';
import { MONSTERS } from '../monsters/MonsterRegistry';
import { buildMonster } from '../monsters/MonsterModel';
import { MonsterAnimator, type MonsterAnim } from '../monsters/MonsterAnimator';

/** Developer page (?gallery) that shows every monster adult + baby animating. */
export function startGallery(canvas: HTMLCanvasElement): void {
  const params = new URLSearchParams(location.search);
  const anim = (params.get('anim') ?? 'idle') as MonsterAnim;
  const from = Number(params.get('from') ?? 1), to = Number(params.get('to') ?? 60);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.setPixelRatio(1);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xbfe4f8);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6a8a4a, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(3, 6, 8);
  scene.add(sun);
  const list = MONSTERS.filter((m) => m.id >= from && m.id <= to);
  const cols = Math.ceil(Math.sqrt(list.length * 1.6));
  const anims: Array<{ a: MonsterAnimator; t: number }> = [];
  list.forEach((def, i) => {
    const x = (i % cols) * 4.2, z = -Math.floor(i / cols) * 4.2;
    const adult = buildMonster(def, false);
    adult.root.position.set(x, 0, z);
    adult.root.rotation.y = 0.7;
    scene.add(adult.root);
    const baby = buildMonster(def, true);
    baby.root.position.set(x + 1.6, 0, z + 1.2);
    baby.root.rotation.y = 0.7;
    scene.add(baby.root);
    anims.push({ a: new MonsterAnimator(adult), t: 0 }, { a: new MonsterAnimator(baby), t: 0 });
  });
  const rows = Math.ceil(list.length / cols);
  const cam = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.1, 400);
  const cx = (cols - 1) * 2.1, cz = -(rows - 1) * 2.1;
  cam.position.set(cx + 2, 6 + rows * 2.2, cz + rows * 4.2 + 6);
  cam.lookAt(cx, 0.6, cz);
  let last = performance.now();
  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    for (const e of anims) {
      e.t += dt;
      e.a.update(dt, { anim, speed: anim === 'move' || anim === 'treadmill' ? 4 : 0, sprintSpeed: 6, t: e.t, turn: 0 });
    }
    renderer.render(scene, cam);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  (window as unknown as { galleryReady: boolean }).galleryReady = true;
}
