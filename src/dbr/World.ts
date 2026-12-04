import * as THREE from 'three';
import { box, pixelTexture, tree } from './voxel';

export interface Obstacle { x: number; z: number; hx: number; hz: number; h: number; breach?: boolean }
export const L = {
  gardenHX: 16, gardenN: -16, gardenS: 16,
  home: { x: 0, z: -10.5, hx: 5.5, hz: 3.5 },
  door: { x: 0, z: -6.4 },
  respawn: { x: 0, z: -3.5 },
  deliver: { x: 0, z: 4, r: 2.6 },
  treadmill: { x: 9, z: 4 },
  stall: { x: -9, z: 4 },
  security: { x: 11, z: -4 },
  nest: { x: 0, z: -76 },
  grab: { x: 10, z: -14 },
  spawn: { x: 10, z: -42 },
  islandR: 92,
};

export interface WorldObjects {
  group: THREE.Group; obstacles: Obstacle[]; breachGap: THREE.Group; fenceGroup: THREE.Group;
  treadmillBelt: THREE.Mesh; deliverRing: THREE.Mesh; sun: THREE.DirectionalLight; amb: THREE.HemisphereLight;
  nestGroup: THREE.Group; clue: THREE.Group; alarmLight: THREE.Mesh; guardPost: THREE.Group; cameraPost: THREE.Group; doorGlow: THREE.Mesh;
}

export function buildWorld(): WorldObjects {
  const group = new THREE.Group();
  const obstacles: Obstacle[] = [];
  // ground, dirt trail, water
  const grass = pixelTexture(0x5aa83c, [0x4a9a30, 0x6ab84a, 0x8ad060], 7, 60);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(L.islandR + 6, 48), new THREE.MeshLambertMaterial({ map: grass }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);
  const water = new THREE.Mesh(new THREE.CircleGeometry(400, 32), new THREE.MeshLambertMaterial({ color: 0x3a8ad0 }));
  water.rotation.x = -Math.PI / 2; water.position.y = -0.4;
  group.add(water);
  const dirt = pixelTexture(0xb07a45, [0x9a6a3a, 0xc08a50, 0x8a5a30], 3, 1);
  const tdx = L.nest.x - L.grab.x, tdz = L.nest.z - L.grab.z, tlen = Math.hypot(tdx, tdz);
  const trail = new THREE.Mesh(new THREE.PlaneGeometry(3.2, tlen), new THREE.MeshLambertMaterial({ map: dirt }));
  trail.rotation.x = -Math.PI / 2;
  const trailG = new THREE.Group(); trailG.position.set((L.grab.x + L.nest.x) / 2, 0.02, (L.grab.z + L.nest.z) / 2); trailG.rotation.y = Math.atan2(tdx, tdz);
  trail.receiveShadow = true;
  (trail.material as THREE.MeshLambertMaterial).map!.repeat.set(1, 20);
  trailG.add(trail); group.add(trailG);
  for (const sx of [-1, 1]) { // two side trails: the nest always has two ways out
    const t = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 22), new THREE.MeshLambertMaterial({ map: dirt }));
    t.rotation.x = -Math.PI / 2; t.rotation.z = sx * 0.9; t.position.set(sx * 10, 0.021, -70);
    group.add(t);
  }
  const path = new THREE.Mesh(new THREE.PlaneGeometry(3, 30), new THREE.MeshLambertMaterial({ color: 0xc9b9a0 }));
  path.rotation.x = -Math.PI / 2; path.position.set(0, 0.03, 2);
  group.add(path);

  // home cottage
  const hm = L.home;
  box(hm.hx * 2, 4, hm.hz * 2, 0xe8dcc0, hm.x, 2, hm.z, group);
  box(hm.hx * 2 + 1.4, 0.5, hm.hz * 2 + 1.4, 0xb23a3a, hm.x, 4.3, hm.z, group);
  box(hm.hx * 2 - 1, 1.2, hm.hz * 2 - 1, 0xb23a3a, hm.x, 5.0, hm.z, group);
  box(hm.hx * 2 - 4, 1, hm.hz * 2 - 3, 0xb23a3a, hm.x, 5.9, hm.z, group);
  box(1.6, 2.6, 0.3, 0x7a5230, L.door.x, 1.3, L.door.z + 0.1, group);
  const doorGlow = box(1.0, 0.1, 1.0, 0xffe9a0, L.door.x, 0.06, L.door.z + 1.2, group);
  (doorGlow.material as THREE.MeshLambertMaterial) = new THREE.MeshLambertMaterial({ color: 0xffe9a0, emissive: 0xffd060, emissiveIntensity: 0.6, transparent: true, opacity: 0.0 });
  for (const wx of [-3.5, 3.5]) box(1.4, 1.4, 0.2, 0xffd878, wx, 2.3, L.door.z + 0.05, group);
  box(0.9, 0.9, 0.9, 0x8a8a8a, 3.5, 6.5, hm.z, group); // chimney
  obstacles.push({ x: hm.x, z: hm.z, hx: hm.hx, hz: hm.hz, h: 6 });
  // flower boxes
  for (const wx of [-3.5, 3.5]) { box(1.8, 0.4, 0.5, 0x7a5230, wx, 1.4, L.door.z + 0.5, group); box(1.6, 0.4, 0.4, 0xe85a9a, wx, 1.8, L.door.z + 0.5, group); }

  // fences (wood posts + rails). The north fence has a removable breach gap.
  const fenceGroup = new THREE.Group(); group.add(fenceGroup);
  const breachGap = new THREE.Group(); group.add(breachGap);
  const post = (x: number, z: number, p: THREE.Object3D) => { box(0.3, 1.3, 0.3, 0x8a5a30, x, 0.65, z, p); };
  const rail = (x: number, z: number, w: number, d: number, p: THREE.Object3D) => { box(w, 0.18, d, 0xd8b078, x, 0.5, z, p); box(w, 0.18, d, 0xd8b078, x, 0.95, z, p); };
  const wallZ = (z: number, x0: number, x1: number, p: THREE.Object3D) => { for (let x = x0; x <= x1; x += 2) post(x, z, p); rail((x0 + x1) / 2, z, x1 - x0, 0.14, p); };
  const wallX = (x: number, z0: number, z1: number) => { for (let z = z0; z <= z1; z += 2) post(x, z, fenceGroup); rail(x, (z0 + z1) / 2, 0.14, z1 - z0, fenceGroup); };
  wallZ(L.gardenN, -16, 6, fenceGroup); wallZ(L.gardenN, 14, 16, fenceGroup); wallZ(L.gardenN, 6, 14, breachGap);
  wallZ(L.gardenS, -16, -3, fenceGroup); wallZ(L.gardenS, 3, 16, fenceGroup);
  wallX(-L.gardenHX, L.gardenN, L.gardenS); wallX(L.gardenHX, L.gardenN, L.gardenS);
  const th = 0.3;
  obstacles.push({ x: -5, z: L.gardenN, hx: 11, hz: th, h: 1.3 }, { x: 15, z: L.gardenN, hx: 1, hz: th, h: 1.3 }, { x: 10, z: L.gardenN, hx: 4, hz: th, h: 1.3, breach: true });
  obstacles.push({ x: -9.5, z: L.gardenS, hx: 6.5, hz: th, h: 1.3 }, { x: 9.5, z: L.gardenS, hx: 6.5, hz: th, h: 1.3 });
  obstacles.push({ x: -L.gardenHX, z: 0, hx: th, hz: 16, h: 1.3 }, { x: L.gardenHX, z: 0, hx: th, hz: 16, h: 1.3 });
  // gate posts + lanterns
  for (const gx of [-3, 3]) { box(0.6, 2.2, 0.6, 0x8a5a30, gx, 1.1, L.gardenS, group); box(0.4, 0.4, 0.4, 0xffd060, gx, 2.4, L.gardenS, group).material = new THREE.MeshLambertMaterial({ color: 0xffd060, emissive: 0xffb030, emissiveIntensity: 0.8 }); }

  // business stall
  const st = L.stall;
  box(4, 1, 2, 0x9a6a3a, st.x, 0.5, st.z, group);
  box(4.6, 0.3, 2.6, 0xe85a5a, st.x, 3, st.z, group);
  box(4.6, 0.3, 0.4, 0xffffff, st.x, 2.75, st.z + 1.1, group);
  for (const sx of [-2, 2]) box(0.2, 2.8, 0.2, 0x7a5230, st.x + sx, 1.4, st.z + 0.9, group);
  box(0.9, 0.4, 0.9, 0xf0c030, st.x - 1, 1.2, st.z, group); box(0.7, 0.4, 0.7, 0xe85a9a, st.x + 0.6, 1.2, st.z, group);
  obstacles.push({ x: st.x, z: st.z, hx: 2, hz: 1, h: 1 });

  // treadmill shed
  const tm = L.treadmill;
  box(2.4, 0.3, 4.4, 0x3a3a46, tm.x, 0.15, tm.z, group);
  const treadmillBelt = box(1.8, 0.1, 4, 0x1a1a22, tm.x, 0.34, tm.z, group);
  for (const sx of [-1.4, 1.4]) box(0.15, 2.6, 0.15, 0x7a5230, tm.x + sx, 1.3, tm.z - 2, group);
  box(3.2, 0.3, 5, 0x3a6ac8, tm.x, 2.7, tm.z, group);
  box(1.6, 0.9, 0.12, 0x2a8ae8, tm.x, 1.5, tm.z - 2.1, group);

  // security station + camera/guard posts (shown when purchased)
  const sc = L.security;
  box(1.6, 2.2, 1.6, 0x6a6a76, sc.x, 1.1, sc.z, group);
  box(2.0, 0.3, 2.0, 0xc83a3a, sc.x, 2.4, sc.z, group);
  const alarmLight = box(0.5, 0.5, 0.5, 0xff3030, sc.x, 2.9, sc.z, group);
  alarmLight.material = new THREE.MeshLambertMaterial({ color: 0x552222, emissive: 0x000000 });
  obstacles.push({ x: sc.x, z: sc.z, hx: 0.9, hz: 0.9, h: 2.5 });
  const guardPost = new THREE.Group(); guardPost.position.set(5, 0, L.gardenN + 2); guardPost.visible = false; group.add(guardPost);
  box(1.2, 1.6, 1.2, 0x3a5a9a, 0, 0.8, 0, guardPost); box(0.7, 0.7, 0.7, 0xf1c9a5, 0, 2.0, 0, guardPost); box(0.9, 0.35, 0.9, 0x3a5a9a, 0, 2.5, 0, guardPost);
  const cameraPost = new THREE.Group(); cameraPost.position.set(-8, 0, L.gardenN + 1.2); cameraPost.visible = false; group.add(cameraPost);
  box(0.25, 3, 0.25, 0x6a6a76, 0, 1.5, 0, cameraPost); box(0.8, 0.5, 0.6, 0xeeeeee, 0, 3.1, 0.2, cameraPost); box(0.3, 0.3, 0.2, 0x4ad8ff, 0, 3.1, 0.55, cameraPost);

  // play area + companion rest
  box(3, 0.3, 3, 0xe8d090, -9, 0.15, 11, group); box(0.8, 0.8, 0.8, 0xe85a5a, -9.6, 0.7, 11, group); box(0.8, 0.8, 0.8, 0x4a8ae0, -8.5, 0.7, 11.4, group);
  box(0.5, 2.4, 0.5, 0x7a5230, 9, 1.2, 11, group); box(2.8, 0.2, 0.3, 0x7a5230, 9, 2.4, 11, group); box(0.7, 0.2, 0.7, 0xf08a3a, 9, 1.0, 11, group);
  box(2.4, 0.5, 1.4, 0xe86a8a, -11.5, 0.3, -4, group); // companion rest cushion

  // delivery marker
  const deliverRing = new THREE.Mesh(new THREE.RingGeometry(L.deliver.r - 0.35, L.deliver.r, 40), new THREE.MeshBasicMaterial({ color: 0x5aff9a, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
  deliverRing.rotation.x = -Math.PI / 2; deliverRing.position.set(L.deliver.x, 0.06, L.deliver.z);
  group.add(deliverRing);

  // nest: ring of twigs and cave rocks behind, plus soft lights
  const nestGroup = new THREE.Group(); nestGroup.position.set(L.nest.x, 0, L.nest.z); group.add(nestGroup);
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; box(1.6, 0.5 + (i % 3) * 0.15, 0.5, 0x8a6a3a, Math.cos(a) * 3.2, 0.3, Math.sin(a) * 3.2, nestGroup).rotation.y = -a; }
  box(5.6, 0.2, 5.6, 0xc8a860, 0, 0.1, 0, nestGroup);
  for (const [rx, rz, s] of [[-6, -9, 6], [0, -11, 8], [6, -9, 6], [-11, -4, 4], [11, -4, 4]] as const) box(s, s * 0.9, s, 0x7a7a86, rx, s * 0.45, rz, nestGroup);

  // route clue (footprints) is toggled after discovery
  const clue = new THREE.Group(); clue.visible = false; group.add(clue);
  for (let i = 0; i < 24; i++) {
    const u = (4 + i * 2.4) / Math.hypot(L.nest.x - L.grab.x, L.nest.z - L.grab.z), z = L.gardenN + (L.nest.z - L.gardenN) * u, cx = L.grab.x + (L.nest.x - L.grab.x) * u;
    for (const sx of [-0.5, 0.5]) { const f = box(0.45, 0.06, 0.6, 0xffe27a, cx + sx, 0.08, z + (sx > 0 ? 0.6 : 0), clue); f.castShadow = false; (f.material as THREE.MeshLambertMaterial) = new THREE.MeshLambertMaterial({ color: 0xffe27a, emissive: 0xffc030, emissiveIntensity: 0.7 }); }
  }

  // trees and bushes outside the garden (decor with routes kept clear)
  const spots: [number, number][] = [[-24, 8], [-26, -10], [26, 6], [24, -14], [-22, 26], [22, 28], [-34, 0], [34, -4], [-18, -30], [18, -34], [-30, -50], [30, -52], [-20, -64], [20, -66], [-40, -20], [40, -24], [-12, 38], [14, 40]];
  for (const [x, z] of spots) { tree(x, z, 3.5 + ((x * 7 + z * 3) % 3), group); obstacles.push({ x, z, hx: 0.5, hz: 0.5, h: 5 }); }
  for (let i = 0; i < 40; i++) { const x = ((i * 53) % 70) - 35, z = ((i * 37) % 120) - 90; if (Math.abs(x) < 4 && z < -14) continue; if (Math.abs(x) < 17 && z > -17 && z < 17) continue; box(0.35, 0.35, 0.35, [0xe85a9a, 0xf0c030, 0xb070f0, 0xffffff][i % 4], x, 0.2, z, group).castShadow = false; }

  const sun = new THREE.DirectionalLight(0xfff2d0, 1.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -30; sun.shadow.camera.right = 30; sun.shadow.camera.top = 30; sun.shadow.camera.bottom = -30;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 90;
  const amb = new THREE.HemisphereLight(0xcfe8ff, 0x7a9a50, 0.9);
  return { group, obstacles, breachGap, fenceGroup, treadmillBelt, deliverRing, sun, amb, nestGroup, clue, alarmLight, guardPost, cameraPost, doorGlow };
}

/** Circle-vs-AABB push-out (breach obstacles are skipped when `breached`). */
export function collide(x: number, z: number, r: number, obs: Obstacle[], breached: boolean): { x: number; z: number } {
  for (const o of obs) {
    if (o.breach && breached) continue;
    const cx = Math.max(o.x - o.hx, Math.min(x, o.x + o.hx));
    const cz = Math.max(o.z - o.hz, Math.min(z, o.z + o.hz));
    const dx = x - cx, dz = z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      if (d2 > 1e-8) { const d = Math.sqrt(d2); x = cx + (dx / d) * r; z = cz + (dz / d) * r; }
      else { // centre inside the box: push out along the shallowest axis
        const px = o.hx - Math.abs(x - o.x), pz = o.hz - Math.abs(z - o.z);
        if (px < pz) x += (x >= o.x ? 1 : -1) * (px + r); else z += (z >= o.z ? 1 : -1) * (pz + r);
      }
    }
  }
  const d = Math.hypot(x, z);
  if (d > L.islandR) { x *= L.islandR / d; z *= L.islandR / d; }
  return { x, z };
}
