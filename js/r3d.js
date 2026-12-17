/* SIK ROYAL — 3D battlefield (Three.js). Every tower and unit is a procedurally built, hand-tuned
 * stylized model with its own rig (named pivots) and procedural animation (idle / walk / attack /
 * deploy / hit). The arena floor, effects, health bars and UI stay 2D on canvases above and below.
 *
 * Camera: orthographic, tilted PHI degrees down. A ground point (x, y) in simulation tiles is placed
 * at world (x, 0, y / sin PHI), so it lands on exactly the same screen pixel as the 2D layout
 * (B.wx / B.wy). Height h shows up h * cos PHI tiles above its ground point. */
import * as THREE from '../lib/three.module.min.js';
import { GLTFLoader } from '../lib/GLTFLoader.js';

const SR = window.SR;
const PHI = 42 * Math.PI / 180, SIN = Math.sin(PHI), COS = Math.cos(PHI);
const TAU = Math.PI * 2;

const TEAMC = [
  { main: 0x3d8bff, dark: 0x1d4fb0, light: 0x9fd0ff, glow: 0x7fc4ff },
  { main: 0xf0384a, dark: 0x9c1528, light: 0xffa8b0, glow: 0xff7a86 },
];

// ---------------------------------------------------------------------------------------------
// materials + geometry helpers
// ---------------------------------------------------------------------------------------------
const matCache = new Map();
function M(color, rough = 0.62, metal = 0, emissive = 0, ei = 1) {
  const k = [color, rough, metal, emissive, ei].join(':');
  if (!matCache.has(k)) {
    matCache.set(k, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive, emissiveIntensity: ei }));
  }
  return matCache.get(k);
}
const geoCache = new Map();
function G(key, make) { if (!geoCache.has(key)) geoCache.set(key, make()); return geoCache.get(key); }

function part(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz);
  m.castShadow = true; m.receiveShadow = false;
  return m;
}
function grp(x = 0, y = 0, z = 0) { const g = new THREE.Group(); g.position.set(x, y, z); return g; }
const sphere = (seg = 24) => G('sph' + seg, () => new THREE.SphereGeometry(1, seg, Math.round(seg * 0.75)));
const hemi = () => G('hemi', () => new THREE.SphereGeometry(1, 24, 12, 0, TAU, 0, Math.PI / 2));
const cyl = (rt = 1, rb = 1, seg = 20) => G(`cyl${rt}:${rb}:${seg}`, () => new THREE.CylinderGeometry(rt, rb, 1, seg));
const cone = (seg = 16) => G('cone' + seg, () => new THREE.ConeGeometry(1, 1, seg));
const torus = (tube = 0.25, seg = 28) => G(`tor${tube}:${seg}`, () => new THREE.TorusGeometry(1, tube, 10, seg));
const capsule = (len = 1) => G('cap' + len, () => new THREE.CapsuleGeometry(0.5, len, 6, 16));
function lathe(key, pts, seg = 28) {
  return G('lathe' + key, () => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg));
}
/** Rounded box (bevelled on every edge), centred on the origin. */
function rbox(w, h, d, r) {
  return G(`rbox${w}:${h}:${d}:${r}`, () => {
    r = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3);
    const iw = w - 2 * r, ih = h - 2 * r, c = Math.min(iw, ih) * 0.2;
    const sh = new THREE.Shape();
    sh.moveTo(-iw / 2 + c, -ih / 2);
    sh.lineTo(iw / 2 - c, -ih / 2); sh.quadraticCurveTo(iw / 2, -ih / 2, iw / 2, -ih / 2 + c);
    sh.lineTo(iw / 2, ih / 2 - c); sh.quadraticCurveTo(iw / 2, ih / 2, iw / 2 - c, ih / 2);
    sh.lineTo(-iw / 2 + c, ih / 2); sh.quadraticCurveTo(-iw / 2, ih / 2, -iw / 2, ih / 2 - c);
    sh.lineTo(-iw / 2, -ih / 2 + c); sh.quadraticCurveTo(-iw / 2, -ih / 2, -iw / 2 + c, -ih / 2);
    const g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(1e-3, d - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 4, curveSegments: 4 });
    g.translate(0, 0, -(d - 2 * r) / 2);
    g.computeVertexNormals();
    return g;
  });
}
/** Extruded 2D outline (x, y pairs), bevelled, centred in depth. */
function extrude(key, pts, depth, bevel = 0.02) {
  return G('ext' + key, () => {
    const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3 });
    g.translate(0, 0, -depth / 2); g.computeVertexNormals();
    return g;
  });
}
function curveShape(key, fn, depth, bevel = 0.02) {
  return G('crv' + key, () => {
    const s = new THREE.Shape(); fn(s);
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 12 });
    g.translate(0, 0, -depth / 2); g.computeVertexNormals();
    return g;
  });
}
function eyes(g, T, x, y, z, r, iris = 0x15101c, spread = 1) {
  const white = M(0xffffff, 0.3), pupil = M(iris, 0.25), shine = M(0xffffff, 0.2, 0, 0xffffff, 0.6);
  for (const s of [-1, 1]) {
    g.add(part(sphere(16), white, s * x * spread, y, z, 0, 0, 0, r, r * 1.1, r * 0.7));
    g.add(part(sphere(12), pupil, s * x * spread, y - r * 0.05, z + r * 0.55, 0, 0, 0, r * 0.55, r * 0.62, r * 0.3));
    g.add(part(sphere(8), shine, s * x * spread - r * 0.18, y + r * 0.25, z + r * 0.72, 0, 0, 0, r * 0.16));
  }
}

// ---------------------------------------------------------------------------------------------
// MODELS — each returns { root, P (named pivots), h (model height), hover, anim(P, o) }
// Models face +Z (towards the camera); yaw turns them.
// ---------------------------------------------------------------------------------------------
const STEEL = () => M(0xcdd6e2, 0.32, 0.85), STEEL_DK = () => M(0x6f7a8c, 0.42, 0.8), GOLD = () => M(0xffc53a, 0.3, 0.9);
const LEATHER = () => M(0x6e4424, 0.82), WOOD = () => M(0x9b6334, 0.78), WOOD_DK = () => M(0x5e3a1c, 0.85), SKIN = () => M(0xf2c39c, 0.7);
const STONE = () => M(0xb9b4ab, 0.92), STONE_DK = () => M(0x8a847a, 0.95), STONE_LT = () => M(0xd8d3c9, 0.9);

function bipedAnim(P, o, k = {}) {
  const t = o.t, walk = o.walk || 0;
  const sw = o.moving ? Math.sin(walk * (k.freq || 7)) : 0;
  if (P.legL) { P.legL.rotation.x = sw * 0.75; P.legR.rotation.x = -sw * 0.75; }
  if (P.armL) P.armL.rotation.x = -sw * 0.45 + (k.armRest || 0);
  P.body.position.y = (k.base || 0) + (o.moving ? Math.abs(Math.cos(walk * (k.freq || 7))) * 0.06 : Math.sin(t * 2.4) * 0.015);
  P.body.rotation.z = o.moving ? sw * 0.05 : 0;
  // attack: wind up then strike with the weapon arm
  const p = o.atk < (k.atkDur || 0.45) ? o.atk / (k.atkDur || 0.45) : -1;
  if (P.armR) {
    if (p >= 0) {
      if (p < 0.35) P.armR.rotation.x = -(k.wind || 2.3) * (p / 0.35);
      else P.armR.rotation.x = -(k.wind || 2.3) + Math.min(1, (p - 0.35) / 0.2) * ((k.wind || 2.3) + (k.strike || 0.9)) - Math.max(0, p - 0.55) / 0.45 * (k.strike || 0.9);
      P.body.rotation.x = p > 0.35 && p < 0.7 ? 0.18 : 0;
    } else { P.armR.rotation.x = sw * 0.45 + (k.armRest || 0); P.body.rotation.x = 0; }
  }
  if (P.head) P.head.rotation.y = Math.sin(t * 0.7) * 0.12;
}

const MODELS = {};

// ---- Ironguard: chunky knight with tabard, plumed helm, round shield, broad sword ----
MODELS.ironguard = function (team) {
  const T = TEAMC[team], root = grp(), body = grp(); root.add(body);
  const steel = STEEL(), steelDk = STEEL_DK(), cloth = M(T.main, 0.78), clothDk = M(T.dark, 0.8), gold = GOLD(), leather = LEATHER(), dark = M(0x15171f, 0.5);
  const P = { body };
  // legs (pivot at hip)
  for (const s of [-1, 1]) {
    const leg = grp(s * 0.17, 0.62, 0); body.add(leg);
    leg.add(part(capsule(0.22), steelDk, 0, -0.2, 0, 0, 0, 0, 0.26, 0.6, 0.26));
    leg.add(part(sphere(16), steel, 0, -0.27, 0.06, 0, 0, 0, 0.12, 0.1, 0.1)); // knee cop
    leg.add(part(rbox(0.26, 0.16, 0.36, 0.06), steelDk, 0, -0.55, 0.06));
    P[s < 0 ? 'legL' : 'legR'] = leg;
  }
  // armoured chest (lathe) + skirt
  body.add(part(lathe('ig-skirt', [[0.0, 0.42], [0.34, 0.44], [0.38, 0.62], [0.33, 0.7], [0, 0.7]]), clothDk));
  body.add(part(lathe('ig-chest', [[0, 0.62], [0.33, 0.64], [0.43, 0.82], [0.44, 1.0], [0.38, 1.16], [0.22, 1.24], [0, 1.25]]), steel));
  body.add(part(rbox(0.5, 0.66, 0.08, 0.035), cloth, 0, 0.78, 0.36, -0.08));
  body.add(part(rbox(0.5, 0.06, 0.09, 0.02), gold, 0, 1.08, 0.38, -0.08));
  body.add(part(G('octa', () => new THREE.OctahedronGeometry(1)), gold, 0, 0.86, 0.42, 0, 0, 0, 0.08, 0.11, 0.03));
  body.add(part(torus(0.28), leather, 0, 0.64, 0, Math.PI / 2, 0, 0, 0.4, 0.4, 0.4));
  body.add(part(rbox(0.14, 0.12, 0.06, 0.02), gold, 0, 0.64, 0.41));
  for (const s of [-1, 1]) { // pauldrons with rivets
    body.add(part(hemi(), steel, s * 0.42, 1.08, 0, 0, 0, s * 0.35, 0.22, 0.17, 0.22));
    body.add(part(torus(0.3), steelDk, s * 0.42, 1.08, 0, Math.PI / 2, 0, s * 0.35, 0.21, 0.21, 0.21));
  }
  // head: rounded great-helm with visor slit, cheek ridge and a big plume
  const head = grp(0, 1.22, 0.02); body.add(head); P.head = head;
  head.add(part(lathe('ig-helm', [[0, 0], [0.3, 0.02], [0.35, 0.14], [0.36, 0.3], [0.32, 0.44], [0.2, 0.54], [0, 0.57]], 32), steel));
  head.add(part(rbox(0.5, 0.075, 0.12, 0.03), dark, 0, 0.27, 0.3));
  head.add(part(rbox(0.06, 0.34, 0.08, 0.025), steel, 0, 0.3, 0.33));
  head.add(part(torus(0.12), steelDk, 0, 0.05, 0, Math.PI / 2, 0, 0, 0.33, 0.33, 0.33));
  const plume = grp(0, 0.55, -0.02); head.add(plume); P.plume = plume;
  plume.add(part(cyl(0.05, 0.06, 10), gold, 0, 0.02, 0, 0, 0, 0, 1, 0.08, 1));
  for (let i = 0; i < 6; i++) {
    const a = i / 5;
    plume.add(part(sphere(14), i % 2 ? clothDk : cloth, 0, 0.1 + Math.sin(a * 2.2) * 0.22, -a * 0.42, -0.4 - a * 0.7, 0, 0, 0.13 - a * 0.012, 0.2, 0.11));
  }
  // right arm: sword
  const armR = grp(0.46, 1.02, 0.02); body.add(armR); P.armR = armR;
  armR.add(part(capsule(0.2), steelDk, 0, -0.17, 0, 0, 0, 0, 0.2, 0.45, 0.2));
  armR.add(part(sphere(14), leather, 0, -0.4, 0.04, 0, 0, 0, 0.1));
  const sword = grp(0, -0.42, 0.1); armR.add(sword); sword.rotation.set(0.55, 0, -0.25);
  sword.add(part(extrude('blade', [[-0.07, 0], [0.07, 0], [0.065, 0.78], [0, 0.92], [-0.065, 0.78]], 0.03, 0.012), M(0xeef3f8, 0.18, 0.95), 0, 0.08, 0));
  sword.add(part(rbox(0.32, 0.06, 0.08, 0.025), gold, 0, 0.07, 0));
  sword.add(part(cyl(0.035, 0.035, 10), leather, 0, -0.04, 0, 0, 0, 0, 1, 0.18, 1));
  sword.add(part(sphere(10), gold, 0, -0.14, 0, 0, 0, 0, 0.05));
  // left arm: round shield
  const armL = grp(-0.46, 1.02, 0.04); body.add(armL); P.armL = armL;
  armL.add(part(capsule(0.2), steelDk, 0, -0.17, 0, 0, 0, 0, 0.2, 0.45, 0.2));
  const shield = grp(-0.04, -0.3, 0.24); armL.add(shield); shield.rotation.set(0, -0.25, 0);
  shield.add(part(cyl(1, 1, 28), WOOD(), 0, 0, 0, Math.PI / 2, 0, 0, 0.36, 0.08, 0.36));
  for (let i = -1; i <= 1; i++) shield.add(part(rbox(0.012, 0.62, 0.02, 0.005), WOOD_DK(), i * 0.12, 0, 0.042));
  shield.add(part(torus(0.12, 32), steel, 0, 0, 0, 0, 0, 0, 0.36, 0.36, 0.36));
  shield.add(part(sphere(16), cloth, 0, 0, 0.05, 0, 0, 0, 0.12, 0.12, 0.07));
  shield.add(part(torus(0.25), gold, 0, 0, 0.04, 0, 0, 0, 0.13, 0.13, 0.13));
  return { root, P, h: 1.85, anim: (P, o) => { bipedAnim(P, o, { wind: 2.4, strike: 1.0 }); P.plume.rotation.x = o.moving ? Math.sin(o.walk * 7) * 0.12 : Math.sin(o.t * 1.7) * 0.05; } };
};

// ---- Mudlings: squishy swamp blobs with big eyes, moss cap, bandana and an oversized club ----
MODELS.mudlings = function (team) {
  const T = TEAMC[team], root = grp(), body = grp(); root.add(body);
  const mud = M(0x8a6638, 0.9), mudDk = M(0x5c4122, 0.92), moss = M(0x6ea23a, 0.85), cloth = M(T.main, 0.75);
  const P = { body };
  body.add(part(sphere(28), mud, 0, 0.38, 0, 0, 0, 0, 0.42, 0.38, 0.38));
  body.add(part(sphere(20), mudDk, 0, 0.12, 0.02, 0, 0, 0, 0.36, 0.14, 0.32));
  for (const s of [-1, 1]) body.add(part(sphere(14), mudDk, s * 0.2, 0.04, 0.08, 0, 0, 0, 0.12, 0.08, 0.15)); // feet
  body.add(part(sphere(18), moss, -0.06, 0.7, -0.02, 0, 0, 0.2, 0.3, 0.1, 0.28));
  body.add(part(sphere(10), M(0xe95d7a, 0.6), 0.12, 0.79, 0.05, 0, 0, 0, 0.07));
  body.add(part(torus(0.18), cloth, 0, 0.55, 0, Math.PI / 2 - 0.08, 0, 0, 0.39, 0.39, 0.39));
  body.add(part(cone(8), cloth, -0.4, 0.56, -0.12, 0, 0, 1.9, 0.07, 0.2, 0.05));
  eyes(body, T, 0.15, 0.42, 0.3, 0.12);
  body.add(part(G('mouth', () => new THREE.TorusGeometry(1, 0.25, 8, 16, Math.PI)), M(0x3a2112, 0.6), 0, 0.26, 0.36, Math.PI, 0, 0, 0.09, 0.07, 0.07));
  const armR = grp(0.36, 0.36, 0.08); body.add(armR); P.armR = armR;
  armR.add(part(sphere(12), mud, 0, 0, 0, 0, 0, 0, 0.09));
  const club = grp(0.04, 0.02, 0.06); armR.add(club); club.rotation.x = -0.4;
  club.add(part(cyl(0.035, 0.05, 10), WOOD(), 0, 0.18, 0, 0, 0, 0, 1, 0.42, 1));
  club.add(part(sphere(16), WOOD(), 0, 0.44, 0, 0, 0, 0, 0.13, 0.17, 0.13));
  for (let i = 0; i < 4; i++) club.add(part(cone(6), M(0xd8d0bc, 0.5), Math.cos(i * 1.57) * 0.12, 0.46, Math.sin(i * 1.57) * 0.12, Math.sin(i * 1.57) * 1.57, 0, -Math.cos(i * 1.57) * 1.57, 0.03, 0.08, 0.03));
  return {
    root, P, h: 0.85, anim: (P, o) => {
      const hop = o.moving ? Math.abs(Math.sin(o.walk * 8)) : 0;
      P.body.position.y = hop * 0.22;
      const sq = o.moving ? 1 + Math.cos(o.walk * 16) * 0.08 : 1 + Math.sin(o.t * 3) * 0.03;
      P.body.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
      const p = o.atk < 0.4 ? o.atk / 0.4 : -1;
      P.armR.rotation.x = p >= 0 ? (p < 0.4 ? -1.9 * p / 0.4 : -1.9 + Math.min(1, (p - 0.4) / 0.2) * 3.2) : -0.2 + Math.sin(o.t * 2) * 0.1;
    },
  };
};

// ---- Flare Twins: hooded pyromancers in team robes with a burning staff ----
MODELS.flaretwins = function (team) {
  const T = TEAMC[team], root = grp(), body = grp(); root.add(body);
  const robe = M(T.main, 0.8), robeDk = M(T.dark, 0.82), gold = GOLD(), skin = SKIN();
  const fire = M(0xffa53a, 0.4, 0, 0xff7a1a, 2.2), fireCore = M(0xfff1b0, 0.3, 0, 0xffe07a, 2.5);
  const P = { body };
  body.add(part(lathe('ft-robe', [[0, 0.02], [0.4, 0.0], [0.42, 0.06], [0.34, 0.4], [0.25, 0.78], [0.18, 0.92], [0, 0.94]], 28), robe));
  body.add(part(lathe('ft-hem', [[0.39, 0.0], [0.43, 0.04], [0.41, 0.1], [0.37, 0.1]], 28), gold));
  body.add(part(torus(0.22), robeDk, 0, 0.5, 0, Math.PI / 2, 0, 0, 0.31, 0.31, 0.31));
  body.add(part(sphere(10), M(0xff8a2a, 0.4, 0, 0xff5a10, 1.2), 0, 0.5, 0.31, 0, 0, 0, 0.06));
  const head = grp(0, 0.94, 0); body.add(head); P.head = head;
  head.add(part(sphere(24), robeDk, 0, 0.18, -0.03, 0, 0, 0, 0.3, 0.3, 0.3)); // hood
  head.add(part(cone(12), robeDk, 0, 0.42, -0.14, -0.6, 0, 0, 0.12, 0.3, 0.12)); // hood tip
  head.add(part(sphere(20), M(0x24152a, 0.9), 0, 0.16, 0.12, 0, 0, 0, 0.22, 0.22, 0.16)); // hood opening
  head.add(part(sphere(20), skin, 0, 0.14, 0.17, 0, 0, 0, 0.17, 0.16, 0.12));
  for (const s of [-1, 1]) head.add(part(sphere(10), fire, s * 0.07, 0.15, 0.28, 0, 0, 0, 0.035, 0.045, 0.02));
  const armR = grp(0.3, 0.72, 0.05); body.add(armR); P.armR = armR;
  armR.add(part(capsule(0.12), robe, 0, -0.1, 0, 0, 0, 0, 0.16, 0.36, 0.16));
  const staff = grp(0, -0.22, 0.12); armR.add(staff); staff.rotation.x = 0.1;
  staff.add(part(cyl(0.03, 0.04, 10), WOOD(), 0, 0.25, 0, 0, 0, 0, 1, 1.15, 1));
  staff.add(part(torus(0.3), gold, 0, 0.82, 0, Math.PI / 2, 0, 0, 0.07, 0.07, 0.07));
  const flame = grp(0, 0.95, 0); staff.add(flame); P.flame = flame;
  flame.add(part(sphere(14), fire, 0, 0, 0, 0, 0, 0, 0.13, 0.19, 0.13));
  flame.add(part(cone(10), fire, 0, 0.16, 0, 0, 0, 0, 0.09, 0.22, 0.09));
  flame.add(part(sphere(10), fireCore, 0, -0.02, 0, 0, 0, 0, 0.07, 0.1, 0.07));
  const armL = grp(-0.3, 0.72, 0.05); body.add(armL); P.armL = armL;
  armL.add(part(capsule(0.12), robe, 0, -0.1, 0, 0, 0, 0, 0.16, 0.36, 0.16));
  armL.add(part(sphere(10), skin, 0, -0.27, 0.02, 0, 0, 0, 0.07));
  return {
    root, P, h: 1.35, anim: (P, o) => {
      bipedAnim(P, o, { wind: 1.1, strike: 0.6, atkDur: 0.35 });
      const f = 1 + Math.sin(o.t * 22) * 0.1 + (o.atk < 0.3 ? Math.sin(o.atk / 0.3 * Math.PI) * 0.5 : 0);
      P.flame.scale.set(f, f * (1 + Math.sin(o.t * 15) * 0.08), f);
    },
  };
};

// ---- Stonehorn: granite-plated war beast with a team saddle cloth ----
MODELS.stonehorn = function (team) {
  const T = TEAMC[team], root = grp(), body = grp(); root.add(body);
  const hide = M(0x8f97a3, 0.88), hideDk = M(0x5e6572, 0.9), plate = M(0xb8bfc8, 0.8, 0.1), horn = M(0xf1e6c8, 0.5), cloth = M(T.main, 0.8), gold = GOLD();
  const P = { body };
  body.add(part(sphere(32), hide, 0, 0.95, -0.05, 0, 0, 0, 0.78, 0.62, 0.95));
  body.add(part(sphere(24), hideDk, 0, 0.62, -0.05, 0, 0, 0, 0.66, 0.3, 0.82));
  for (let i = 0; i < 4; i++) body.add(part(rbox(0.9 - i * 0.06, 0.12, 0.34, 0.06), plate, 0, 1.45 - i * 0.02, -0.55 + i * 0.32, -0.15 + i * 0.1)); // back plates
  body.add(part(rbox(1.62, 0.08, 0.86, 0.04), cloth, 0, 1.3, -0.1, 0, 0, 0, 1, 1, 1)); // saddle cloth
  for (const s of [-1, 1]) {
    body.add(part(rbox(0.06, 0.5, 0.86, 0.03), cloth, s * 0.81, 1.08, -0.1));
    body.add(part(rbox(0.07, 0.08, 0.86, 0.03), gold, s * 0.82, 0.86, -0.1));
  }
  const legs = [];
  for (const [x, z] of [[-0.45, 0.48], [0.45, 0.48], [-0.45, -0.6], [0.45, -0.6]]) {
    const leg = grp(x, 0.7, z); body.add(leg); legs.push(leg);
    leg.add(part(capsule(0.3), hideDk, 0, -0.32, 0, 0, 0, 0, 0.36, 0.55, 0.36));
    leg.add(part(cyl(1, 1.1, 16), M(0x3d3f46, 0.8), 0, -0.64, 0.02, 0, 0, 0, 0.2, 0.12, 0.2));
  }
  P.legs = legs;
  const head = grp(0, 1.05, 0.85); body.add(head); P.head = head;
  head.add(part(sphere(28), hide, 0, 0, 0.12, 0, 0, 0, 0.5, 0.42, 0.55));
  head.add(part(sphere(20), hideDk, 0, -0.14, 0.5, 0, 0, 0, 0.34, 0.24, 0.28)); // snout
  head.add(part(G('horn', () => { const g = new THREE.ConeGeometry(1, 1, 16); g.translate(0, 0.5, 0); return g; }), horn, 0, 0.05, 0.62, 0.75, 0, 0, 0.14, 0.62, 0.14));
  head.add(part(G('horn', () => null), horn, 0, 0.24, 0.42, 0.6, 0, 0, 0.08, 0.28, 0.08));
  for (const s of [-1, 1]) {
    head.add(part(G('horn', () => null), horn, s * 0.38, 0.2, 0.0, -0.3, 0, -s * 1.1, 0.09, 0.42, 0.09));
    head.add(part(sphere(12), M(0xffd23a, 0.3, 0, 0xffa000, 0.6), s * 0.24, 0.12, 0.5, 0, 0, 0, 0.06, 0.045, 0.04));
    head.add(part(sphere(10), plate, s * 0.36, 0.3, 0.2, 0, 0, 0, 0.14, 0.1, 0.14));
  }
  return {
    root, P, h: 1.75, anim: (P, o) => {
      const w = o.walk || 0;
      P.legs.forEach((l, i) => (l.rotation.x = o.moving ? Math.sin(w * 5 + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.45 : 0));
      P.body.position.y = o.moving ? Math.abs(Math.sin(w * 5)) * 0.05 : Math.sin(o.t * 1.8) * 0.015;
      const p = o.atk < 0.5 ? o.atk / 0.5 : -1;
      P.head.rotation.x = p >= 0 ? (p < 0.4 ? -0.35 * p / 0.4 : -0.35 + Math.min(1, (p - 0.4) / 0.15) * 0.75 - Math.max(0, p - 0.55) * 0.9) : Math.sin(o.t * 1.3) * 0.04;
      P.body.position.z = p > 0.4 && p < 0.75 ? 0.15 : 0;
    },
  };
};

// ---- Gearwing: clockwork brass owl with lens eyes and a spinning chest gear ----
MODELS.gearwing = function (team) {
  const T = TEAMC[team], root = grp(), body = grp(); root.add(body);
  const brass = M(0xd9a54a, 0.32, 0.85), brassDk = M(0x8d5a1e, 0.45, 0.8), copper = M(0xc76b35, 0.35, 0.8), cream = M(0xf3e2b6, 0.7), lens = M(T.main, 0.25, 0.3), glow = M(0xe9fbff, 0.2, 0, T.glow, 1.4);
  const P = { body };
  body.add(part(sphere(30), brass, 0, 0, 0, 0, 0, 0, 0.42, 0.5, 0.4));
  body.add(part(sphere(24), cream, 0, -0.06, 0.16, 0, 0, 0, 0.27, 0.33, 0.27));
  const gear = grp(0, -0.06, 0.4); body.add(gear); P.gear = gear;
  gear.add(part(cyl(1, 1, 10), copper, 0, 0, 0, Math.PI / 2, 0, 0, 0.13, 0.04, 0.13));
  for (let i = 0; i < 8; i++) gear.add(part(rbox(0.05, 0.06, 0.04, 0.012), copper, Math.cos(i * TAU / 8) * 0.15, Math.sin(i * TAU / 8) * 0.15, 0, 0, 0, i * TAU / 8));
  gear.add(part(sphere(8), brassDk, 0, 0, 0.03, 0, 0, 0, 0.04));
  for (const s of [-1, 1]) {
    body.add(part(cone(8), brassDk, s * 0.2, 0.5, -0.02, 0, 0, -s * 0.35, 0.08, 0.22, 0.06)); // ear tufts
    body.add(part(cyl(1, 1, 24), lens, s * 0.16, 0.17, 0.33, Math.PI / 2, 0, 0, 0.14, 0.08, 0.14));
    body.add(part(torus(0.22), brassDk, s * 0.16, 0.17, 0.37, 0, 0, 0, 0.14, 0.14, 0.14));
    body.add(part(sphere(14), glow, s * 0.16, 0.17, 0.38, 0, 0, 0, 0.08, 0.08, 0.04));
    const wing = grp(s * 0.36, 0.08, -0.04); body.add(wing); P[s < 0 ? 'wingL' : 'wingR'] = wing;
    const wg = curveShape('gw-wing', sh => { sh.moveTo(0, 0.1); sh.quadraticCurveTo(0.5, 0.42, 0.9, 0.12); sh.lineTo(0.78, 0.0); sh.lineTo(0.88, -0.12); sh.lineTo(0.62, -0.12); sh.lineTo(0.68, -0.26); sh.quadraticCurveTo(0.3, -0.2, 0, -0.12); sh.closePath(); }, 0.05, 0.015);
    const wm = part(wg, brass, 0, 0, 0, 0, s < 0 ? Math.PI : 0, 0); wing.add(wm);
    for (let i = 0; i < 3; i++) wing.add(part(rbox(0.5 - i * 0.1, 0.025, 0.07, 0.01), brassDk, s * (0.32 + i * 0.05), 0.08 - i * 0.09, 0.0, 0, 0, s * (0.1 + i * 0.12)));
  }
  body.add(part(cone(10), M(0xe89a2a, 0.4, 0.3), 0, 0.02, 0.42, Math.PI / 2 + 0.3, 0, 0, 0.05, 0.12, 0.05));
  for (const s of [-1, 1]) body.add(part(cone(6), brassDk, s * 0.1, -0.5, 0.05, Math.PI, 0, 0, 0.05, 0.12, 0.05)); // talons
  return {
    root, P, h: 1.0, hover: 1.35, anim: (P, o) => {
      const f = Math.sin(o.t * 14);
      P.wingL.rotation.z = -0.25 + f * 0.55; P.wingR.rotation.z = 0.25 - f * 0.55;
      P.gear.rotation.z = o.t * 3;
      P.body.position.y = Math.sin(o.t * 3.5) * 0.08;
      P.body.rotation.x = o.moving ? 0.25 : 0.05;
      if (o.atk < 0.3) P.body.position.z = -Math.sin(o.atk / 0.3 * Math.PI) * 0.15; else P.body.position.z = 0;
    },
  };
};

// ---- Glimmerbats: glowing violet cave bats ----
MODELS.glimmerbats = function (team) {
  const T = TEAMC[team], root = grp(), body = grp(); root.add(body);
  const fur = M(0x6b4cc0, 0.8), furDk = M(0x3a2672, 0.85), mem = M(0x8c6ae0, 0.7), glow = M(T.light, 0.3, 0, T.glow, 1.8), fang = M(0xffffff, 0.4);
  const P = { body };
  body.add(part(sphere(24), fur, 0, 0, 0, 0, 0, 0, 0.27, 0.3, 0.26));
  body.add(part(sphere(16), furDk, 0, -0.12, 0.08, 0, 0, 0, 0.17, 0.14, 0.16));
  for (const s of [-1, 1]) {
    body.add(part(cone(10), furDk, s * 0.13, 0.32, 0, 0, 0, -s * 0.3, 0.08, 0.2, 0.05));
    body.add(part(cone(8), M(0xd9a6ff, 0.6), s * 0.13, 0.3, 0.025, 0, 0, -s * 0.3, 0.045, 0.13, 0.02));
    body.add(part(sphere(12), glow, s * 0.1, 0.06, 0.22, 0, 0, 0, 0.065, 0.075, 0.04));
    body.add(part(cone(6), fang, s * 0.04, -0.09, 0.23, Math.PI, 0, 0, 0.022, 0.06, 0.02));
    const wing = grp(s * 0.22, 0.04, 0); body.add(wing); P[s < 0 ? 'wingL' : 'wingR'] = wing;
    const wg = curveShape('bat-wing', sh => { sh.moveTo(0, 0.08); sh.quadraticCurveTo(0.35, 0.42, 0.72, 0.22); sh.quadraticCurveTo(0.62, 0.05, 0.66, -0.12); sh.quadraticCurveTo(0.5, -0.02, 0.42, -0.16); sh.quadraticCurveTo(0.3, -0.04, 0.2, -0.14); sh.quadraticCurveTo(0.12, -0.02, 0, -0.08); sh.closePath(); }, 0.025, 0.008);
    wing.add(part(wg, mem, 0, 0, 0, 0, s < 0 ? Math.PI : 0, 0));
  }
  root.add(part(sphere(14), M(T.glow, 0.5, 0, T.glow, 0.6), 0, 0, 0, 0, 0, 0, 0.001)); // keeps bounding sane
  return {
    root, P, h: 0.65, hover: 1.5, anim: (P, o) => {
      const f = Math.sin(o.t * 24);
      P.wingL.rotation.z = -0.1 + f * 0.8; P.wingR.rotation.z = 0.1 - f * 0.8;
      P.body.position.y = Math.sin(o.t * 6) * 0.12;
      if (o.atk < 0.3) { const k = Math.sin(o.atk / 0.3 * Math.PI); P.body.position.z = k * 0.35; P.body.position.y -= k * 0.3; } else P.body.position.z = 0;
    },
  };
};

// ---- Thorn Spire: enchanted bramble tower with a turning thorn-spitting bloom ----
MODELS.thornspire = function (team) {
  const T = TEAMC[team], root = grp(), body = grp(); root.add(body);
  const bark = M(0x6b4a2a, 0.9), vine = M(0x3f8a3a, 0.8), vineLt = M(0x6cc24f, 0.75), thorn = M(0xeee2c0, 0.5), stone = STONE(), petal = M(T.main, 0.6), core = M(0xfff2a0, 0.4, 0, 0xffd84a, 1.0);
  const P = { body };
  body.add(part(lathe('ts-base', [[0, 0], [0.95, 0], [1.0, 0.08], [0.9, 0.26], [0.75, 0.3], [0, 0.3]], 10), stone));
  for (let i = 0; i < 10; i++) body.add(part(rbox(0.34, 0.2, 0.2, 0.05), STONE_DK(), Math.cos(i * TAU / 10) * 0.88, 0.12, Math.sin(i * TAU / 10) * 0.88, 0, -i * TAU / 10, 0));
  body.add(part(lathe('ts-trunk', [[0, 0.25], [0.55, 0.28], [0.38, 0.7], [0.3, 1.2], [0.36, 1.7], [0.3, 1.95], [0, 2.0]], 14), bark));
  for (let i = 0; i < 3; i++) { // spiralling vines
    const tk = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 12 }, (_, k) => { const a = i * TAU / 3 + k * 0.6, y = 0.3 + k * 0.15, r = 0.42 - Math.sin(k / 11 * Math.PI) * 0.06; return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r); })), 40, 0.06, 8);
    body.add(part(tk, i % 2 ? vineLt : vine));
  }
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4, y = 0.45 + (i % 8) * 0.18, r = 0.42;
    body.add(part(cone(6), thorn, Math.cos(a) * r, y, Math.sin(a) * r, Math.PI / 2, -a + Math.PI / 2, 0, 0.05, 0.22, 0.05));
  }
  for (const [a, y] of [[0.5, 0.8], [2.6, 1.15], [4.4, 1.5]]) body.add(part(sphere(10), vineLt, Math.cos(a) * 0.48, y, Math.sin(a) * 0.48, 0, a, 0.6, 0.16, 0.05, 0.1)); // leaves
  const head = grp(0, 2.0, 0); body.add(head); P.head = head;
  head.add(part(sphere(20), vine, 0, 0.08, 0, 0, 0, 0, 0.3, 0.22, 0.3));
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6;
    head.add(part(sphere(16), petal, Math.cos(a) * 0.32, 0.2, Math.sin(a) * 0.32, 0, -a, 0.9, 0.26, 0.07, 0.16));
  }
  head.add(part(sphere(16), core, 0, 0.26, 0.05, 0, 0, 0, 0.17));
  head.add(part(cyl(0.07, 0.1, 10), bark, 0, 0.24, 0.26, Math.PI / 2, 0, 0, 1, 0.3, 1)); // spitter
  return {
    root, P, h: 2.55, building: true, anim: (P, o) => {
      P.head.rotation.y = o.aim3 != null ? o.aim3 : Math.sin(o.t * 0.6) * 0.5;
      const p = o.atk < 0.25 ? o.atk / 0.25 : -1;
      const sc = p >= 0 ? 1 + Math.sin(p * Math.PI) * 0.15 : 1 + Math.sin(o.t * 2) * 0.02;
      P.head.scale.set(sc, 1 / sc, sc);
      P.body.scale.y = o.lifeK != null ? 0.75 + 0.25 * o.lifeK : 1;
    },
  };
};

// ---- Towers ----
function crenellations(g, r, y, n, mat, h = 0.32) {
  for (let i = 0; i < n; i++) {
    const a = i * TAU / n;
    g.add(part(rbox(0.3, h, 0.26, 0.07), mat, Math.cos(a) * r, y + h / 2, Math.sin(a) * r, 0, -a + Math.PI / 2, 0));
  }
}
function banner(team, w, h) {
  const T = TEAMC[team], g = grp();
  g.add(part(extrude(`banner${w}:${h}`, [[-w / 2, 0], [w / 2, 0], [w / 2, -h], [0, -h * 0.82], [-w / 2, -h]], 0.04, 0.012), M(T.main, 0.8)));
  g.add(part(rbox(w + 0.12, 0.08, 0.08, 0.03), GOLD(), 0, 0.02, 0));
  g.add(part(extrude('crest', [[0, 0.16], [0.13, 0.08], [0.13, -0.06], [0, -0.17], [-0.13, -0.06], [-0.13, 0.08]], 0.03, 0.01), GOLD(), 0, -h * 0.42, 0.04));
  return g;
}
function towerBase(team, r, h, oct) {
  const g = grp(), stone = STONE(), dk = STONE_DK(), lt = STONE_LT();
  g.add(part(lathe(`tw-plinth${r}`, [[0, 0], [r + 0.22, 0], [r + 0.26, 0.1], [r + 0.12, 0.26], [0, 0.26]], oct), dk));
  g.add(part(lathe(`tw-wall${r}:${h}`, [[0, 0.2], [r, 0.2], [r * 0.93, h * 0.55], [r * 0.95, h], [0, h]], oct), stone));
  // stone block courses
  for (let row = 0; row < 3; row++) {
    const y = 0.45 + row * (h - 0.6) / 3, rr = r * (1 - row * 0.02) + 0.01;
    g.add(part(lathe(`tw-course${r}:${row}`, [[rr, y], [rr + 0.04, y + 0.03], [rr + 0.04, y + 0.09], [rr, y + 0.12]], oct), row % 2 ? lt : dk));
  }
  // upper rampart
  g.add(part(lathe(`tw-ramp${r}:${h}`, [[0, h - 0.05], [r * 1.12, h - 0.05], [r * 1.16, h + 0.08], [r * 1.12, h + 0.2], [0, h + 0.2]], oct), lt));
  crenellations(g, r * 1.04, h + 0.18, oct + 2, stone, 0.3);
  // team trim under the rampart + arrow slits
  const T = TEAMC[team];
  g.add(part(lathe(`tw-trim${r}:${h}`, [[r * 0.97, h - 0.2], [r * 1.02, h - 0.17], [r * 1.02, h - 0.07], [r * 0.97, h - 0.05]], oct), M(T.main, 0.7)));
  for (const a of [-0.9, 0.9, Math.PI]) {
    g.add(part(rbox(0.1, 0.3, 0.08, 0.03), M(0x2a2420, 0.9), Math.sin(a) * r * 0.95, h * 0.62, Math.cos(a) * r * 0.95, 0, a, 0));
    g.add(part(rbox(0.18, 0.06, 0.1, 0.02), STONE_LT(), Math.sin(a) * r * 0.96, h * 0.62 + 0.19, Math.cos(a) * r * 0.96, 0, a, 0));
  }
  return g;
}
MODELS.princess = function (team) {
  const T = TEAMC[team], root = grp(), body = grp(); root.add(body);
  const P = { body };
  const base = towerBase(team, 1.05, 1.55, 8); body.add(base);
  const door = part(rbox(0.5, 0.62, 0.12, 0.08), WOOD_DK(), 0, 0.5, 1.0); body.add(door);
  body.add(part(torus(0.12, 20), STONE_DK(), 0, 0.7, 1.02, 0, 0, 0, 0.27, 0.27, 0.27));
  const b = banner(team, 0.6, 0.85); b.position.set(0, 1.5, 1.04); body.add(b);
  // defender on top: hooded archer with a bow
  const archer = grp(0, 1.73, 0); body.add(archer); P.head = archer; archer.scale.setScalar(1.45);
  archer.add(part(cone(12), M(T.dark, 0.8), 0, 0.92, -0.08, -0.5, 0, 0, 0.1, 0.22, 0.1));
  archer.add(part(cyl(0.07, 0.06, 10), LEATHER(), -0.14, 0.42, -0.18, 0.4, 0, 0.3, 1, 0.38, 1));
  for (let i = 0; i < 3; i++) archer.add(part(cone(6), M(0xf2f2f2, 0.6), -0.18 + i * 0.03, 0.66, -0.26 + i * 0.02, 0.4, 0, 0.3, 0.025, 0.08, 0.01));
  archer.add(part(lathe('pa-robe', [[0, 0], [0.28, 0], [0.22, 0.4], [0.12, 0.55], [0, 0.56]]), M(T.main, 0.8)));
  archer.add(part(sphere(20), M(T.dark, 0.8), 0, 0.68, -0.02, 0, 0, 0, 0.2, 0.2, 0.2));
  archer.add(part(sphere(16), SKIN(), 0, 0.66, 0.08, 0, 0, 0, 0.13, 0.13, 0.1));
  eyes(archer, T, 0.05, 0.68, 0.17, 0.035);
  const bow = grp(0.18, 0.4, 0.2); archer.add(bow); P.bow = bow;
  bow.add(part(G('bow', () => new THREE.TorusGeometry(0.32, 0.025, 8, 24, Math.PI * 0.9)), WOOD(), 0, 0, 0, 0, Math.PI / 2, -Math.PI * 0.45));
  bow.add(part(cyl(0.006, 0.006, 4), M(0xffffff, 0.5), 0, 0, -0.05, 0, 0, 0, 1, 0.6, 1));
  return {
    root, P, h: 2.4 * 1.3, scale: 1.3, tower: true, anim: (P, o) => {
      P.head.rotation.y = o.aim3 != null ? o.aim3 : 0;
      const p = o.atk < 0.3 ? o.atk / 0.3 : -1;
      P.bow.position.z = 0.2 - (p >= 0 ? Math.sin(p * Math.PI) * 0.06 : 0);
    },
  };
};
MODELS.king = function (team) {
  const T = TEAMC[team], root = grp(), body = grp(); root.add(body);
  const P = { body };
  const base = towerBase(team, 1.45, 1.75, 8); body.add(base);
  for (const s of [-1, 1]) { const b = banner(team, 0.55, 0.95); b.position.set(s * 0.62, 1.7, 1.33); b.rotation.y = s * 0.15; body.add(b); }
  body.add(part(rbox(0.7, 0.85, 0.14, 0.1), WOOD_DK(), 0, 0.55, 1.38));
  body.add(part(rbox(0.8, 0.1, 0.18, 0.04), GOLD(), 0, 1.0, 1.38));
  // the king and his cannon
  const king = grp(0, 1.95, -0.1); body.add(king); P.head = king; king.scale.setScalar(1.4);
  king.add(part(lathe('kg-cape', [[0, 0.02], [0.47, 0.0], [0.44, 0.35], [0.3, 0.6], [0, 0.62]]), M(T.dark, 0.85), 0, 0, -0.06));
  king.add(part(lathe('kg-robe', [[0, 0], [0.42, 0], [0.36, 0.42], [0.2, 0.62], [0, 0.63]]), M(T.main, 0.75)));
  king.add(part(lathe('kg-fur', [[0.2, 0.5], [0.4, 0.42], [0.42, 0.5], [0.22, 0.62]]), M(0xf4f0e6, 0.95)));
  king.add(part(sphere(24), SKIN(), 0, 0.82, 0.02, 0, 0, 0, 0.24, 0.24, 0.22));
  king.add(part(sphere(16), M(0x7a4a26, 0.9), 0, 0.68, 0.16, 0, 0, 0, 0.2, 0.12, 0.1)); // beard
  eyes(king, T, 0.08, 0.86, 0.19, 0.045);
  const crown = grp(0, 1.02, 0.02); king.add(crown);
  crown.add(part(cyl(1, 1, 20), GOLD(), 0, 0, 0, 0, 0, 0, 0.2, 0.1, 0.2));
  for (let i = 0; i < 5; i++) { const a = i * TAU / 5; crown.add(part(cone(6), GOLD(), Math.cos(a) * 0.17, 0.1, Math.sin(a) * 0.17, 0, 0, 0, 0.05, 0.14, 0.05)); }
  crown.add(part(sphere(10), M(T.main, 0.2, 0.3, T.glow, 0.4), 0, 0.03, 0.2, 0, 0, 0, 0.045));
  const cannon = grp(0, 0.3, 0.55); king.add(cannon); P.cannon = cannon;
  cannon.add(part(cyl(0.18, 0.22, 20), M(0x2a2d36, 0.4, 0.7), 0, 0, 0.25, Math.PI / 2 - 0.25, 0, 0, 1, 0.75, 1));
  cannon.add(part(torus(0.25), GOLD(), 0, 0.1, 0.6, Math.PI / 2 - 0.25, 0, 0, 0.2, 0.2, 0.2));
  for (const s of [-1, 1]) cannon.add(part(cyl(1, 1, 14), WOOD(), s * 0.24, -0.08, 0.15, 0, 0, Math.PI / 2, 0.14, 0.06, 0.14));
  return {
    root, P, h: 3.0 * 1.25, scale: 1.25, tower: true, anim: (P, o) => {
      P.head.rotation.y = o.aim3 != null ? o.aim3 : 0;
      P.head.position.y = 1.95 + (o.active ? 0 : -0.1);
      P.head.rotation.x = o.active ? 0 : 0.25; // dozing
      const p = o.atk < 0.35 ? o.atk / 0.35 : -1;
      P.cannon.position.z = 0.55 - (p >= 0 ? Math.sin(p * Math.PI) * 0.18 : 0);
    },
  };
};

// ---------------------------------------------------------------------------------------------
// renderer
// ---------------------------------------------------------------------------------------------
const R = { ok: false, PHI, SIN, COS };
let renderer, scene, camera, world, sun, shadowPlane;
const live = new Map(); // entity id -> { m, card }
let ghost = null, ghostCard = null;

R.init = function (canvas) {
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (e) { console.warn('WebGL unavailable', e); return false; }
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  scene = new THREE.Scene();
  // soft sky/ground environment so metal, gold and gloss pick up reflections
  const envScene = new THREE.Scene();
  const eg = new THREE.SphereGeometry(10, 32, 16), cols = [], pos = eg.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 10, c = new THREE.Color();
    if (y > 0.15) c.setRGB(0.75 + y * 0.25, 0.86 + y * 0.14, 1.0); else if (y > -0.1) c.setRGB(1.0, 0.95, 0.85); else c.setRGB(0.32, 0.48, 0.24);
    cols.push(c.r, c.g, c.b);
  }
  eg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  envScene.add(new THREE.Mesh(eg, new THREE.MeshBasicMaterial({ side: THREE.BackSide, vertexColors: true })));
  const sunBlob = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  sunBlob.position.set(-4, 7, 5); envScene.add(sunBlob);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.04).texture;
  scene.environmentIntensity = 0.6;
  R.env = scene.environment;
  world = new THREE.Group(); scene.add(world);
  scene.add(new THREE.HemisphereLight(0xeaf4ff, 0x5d7a3a, 1.0));
  sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
  sun.position.set(-6, 14, 30); sun.target.position.set(9, 0, 20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -16; sc.right = 16; sc.top = 26; sc.bottom = -26; sc.near = 1; sc.far = 80;
  sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.02; sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  const rim = new THREE.DirectionalLight(0xa9d4ff, 1.1); rim.position.set(10, 8, -10); scene.add(rim);
  shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(60, 80), new THREE.ShadowMaterial({ opacity: 0.3 }));
  shadowPlane.rotation.x = -Math.PI / 2; shadowPlane.position.set(9, 0.001, 20); shadowPlane.receiveShadow = true;
  scene.add(shadowPlane);
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  R.ok = true;
  R.loadModels();
  return true;
};

/** Match the 2D layout: device-pixel canvas size, arena origin (ox, oy) and tile size S (device px). */
R.resize = function (cw, ch, ox, oy, S, dpr) {
  if (!R.ok) return;
  renderer.setPixelRatio(1);
  renderer.setSize(cw, ch, false);
  // Camera looks along d = (0, -sin, -cos) through the origin; its up axis is (0, cos, -sin).
  // A ground point at z = y / sin has camera-up coordinate -y, so the vertical extent is in tiles.
  camera.left = -ox / S; camera.right = (cw - ox) / S;
  camera.top = oy / S; camera.bottom = -(ch - oy) / S;
  const D = 60;
  camera.position.set(0, D * SIN, D * COS);
  camera.up.set(0, 1, 0);
  camera.lookAt(0, 0, 0);
  camera.near = 0.1; camera.far = 200;
  camera.updateProjectionMatrix();
  R.base = camera.position.clone();
  R.S = S;
};

function place(obj, x, y, me) {
  if (me === 1) { x = 18 - x; y = 32 - y; }
  obj.position.x = x; obj.position.z = y / SIN;
}
function yawTo(dx, dy, me) { if (me === 1) { dx = -dx; dy = -dy; } return Math.atan2(dx, dy / SIN); }

// ---------------------------------------------------------------------------------------------
// Sculpted models (GLB, generated from the concept art). They replace the procedural model of the
// same key once loaded. Each is one connected textured mesh; the red team gets a hue-shifted texture.
// h = height in tiles, yaw = turn needed so the model faces +Z, kind = anim style.
// ---------------------------------------------------------------------------------------------
const GLB = {
  mudlings:   { url: 'models/mudlings.glb',   h: 1.35, yaw: 0, kind: 'hop' },
  ironguard:  { url: 'models/ironguard.glb',  h: 2.45, yaw: Math.PI, kind: 'walk', tint: 0xe6e6e6 },
  flaretwins: { url: 'models/flaretwins.glb', h: 1.9,  yaw: Math.PI, kind: 'walk', tint: 0xcfcfcf, sat: 1.35 },
  stonehorn:  { url: 'models/stonehorn.glb',  h: 2.2,  yaw: Math.PI, kind: 'beast', tint: 0xbdbdbd, sat: 1.3 },
  gearwing:   { url: 'models/gearwing.glb',   h: 1.4,  yaw: Math.PI, kind: 'fly', hover: 1.5, tint: 0xd2d2d2, sat: 1.35 },
  glimmerbats:{ url: 'models/glimmerbats.glb',h: 0.95, yaw: Math.PI, kind: 'fly', hover: 1.7, tint: 0xd8d8d8, sat: 1.2 },
  thornspire: { url: 'models/thornspire.glb', h: 2.6,  yaw: Math.PI, kind: 'building', building: true, tint: 0xc8c8c8, sat: 1.35 },
  princess:   { url: 'models/princess.glb',   h: 3.3,  yaw: 0, kind: 'tower', tower: true },
  king:       { url: 'models/king.glb',       h: 4.3,  yaw: 0.384, kind: 'tower', tower: true, tint: 0xf0f0f0 },
};
const glbReady = {};
function recolorTexture(tex, red, satK) {
  const img = tex.image, w = img.width, h = img.height;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, w, h), a = d.data;
  for (let i = 0; i < a.length; i += 4) {
    const r = a[i] / 255, gg = a[i + 1] / 255, b = a[i + 2] / 255;
    const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), dl = mx - mn;
    if (satK !== 1 && dl > 0.02) {                       // richer colours for washed-out scans
      const avg = (r + gg + b) / 3;
      a[i] = Math.max(0, Math.min(255, (avg + (r - avg) * satK) * 255));
      a[i + 1] = Math.max(0, Math.min(255, (avg + (gg - avg) * satK) * 255));
      a[i + 2] = Math.max(0, Math.min(255, (avg + (b - avg) * satK) * 255));
    }
    if (!red) continue;
    { const r2 = a[i] / 255, g2 = a[i + 1] / 255, b2 = a[i + 2] / 255; const mx2 = Math.max(r2, g2, b2), mn2 = Math.min(r2, g2, b2); if (mx2 - mn2 < 0.08 || mx2 < 0.08 || (mx2 - mn2) / mx2 < 0.22) continue; }
    if (dl < 0.08 || mx < 0.08 || dl / mx < 0.22) continue;   // skip greys / steel highlights
    let hh; if (mx === r) hh = ((gg - b) / dl) % 6; else if (mx === gg) hh = (b - r) / dl + 2; else hh = (r - gg) / dl + 4;
    hh *= 60; if (hh < 0) hh += 360;
    if (hh < 185 || hh > 255) continue;               // only the blue team colour
    const nh = (hh + 140) % 360 / 60, sat = dl, v = mx;  // blue -> red
    const x = sat * (1 - Math.abs(nh % 2 - 1)), m = v - sat;
    const [r1, g1, b1] = nh < 1 ? [sat, x, 0] : nh < 2 ? [x, sat, 0] : nh < 3 ? [0, sat, x] : nh < 4 ? [0, x, sat] : nh < 5 ? [x, 0, sat] : [sat, 0, x];
    a[i] = (r1 + m) * 255; a[i + 1] = (g1 + m) * 255; a[i + 2] = (b1 + m) * 255;
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = tex.flipY; t.colorSpace = tex.colorSpace; t.wrapS = tex.wrapS; t.wrapT = tex.wrapT; t.anisotropy = 4;
  return t;
}
function prepGlb(key, scene) {
  const d = GLB[key];
  const box = new THREE.Box3().setFromObject(scene), size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  const k = d.h / size.y;
  const inner = new THREE.Group(); inner.add(scene);
  scene.position.set(-ctr.x, -box.min.y, -ctr.z);
  inner.scale.setScalar(k); inner.rotation.y = d.yaw;
  const mats = [new Map(), new Map()];
  scene.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = false;
    if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    const src = o.material;
    for (const team of [0, 1]) if (!mats[team].has(src)) {
      const m = new THREE.MeshStandardMaterial({ map: src.map || null, color: d.teamTint ? d.teamTint[team] : d.tint != null ? d.tint : 0xffffff, roughness: d.rough || 0.78, metalness: 0.0, envMapIntensity: 0.7 });
      if (src.map && src.map.image && (team === 1 || d.sat)) m.map = recolorTexture(src.map, team === 1, d.sat || 1);
      mats[team].set(src, m);
    }
  });
  glbReady[key] = { inner, mats };
}
R.loadModels = function () {
  const loader = new GLTFLoader();
  return Promise.all(Object.keys(GLB).map(key => loader.loadAsync(GLB[key].url).then(g => prepGlb(key, g.scene)).catch(() => {})))
    .then(() => { R.clear(); R._h = {}; });
};
function glbModel(key, team) {
  const d = GLB[key], src = glbReady[key];
  const root = grp(), body = grp(); root.add(body);
  const inner = src.inner.clone(true);
  inner.traverse(o => { if (o.isMesh) { const m = src.mats[team].get(o.material) || o.material; o.material = m; } });
  // clone() copied the original material references; remap from the source materials
  const srcMeshes = []; src.inner.traverse(o => { if (o.isMesh) srcMeshes.push(o); });
  let i = 0; inner.traverse(o => { if (o.isMesh) { o.material = src.mats[team].get(srcMeshes[i++].material); o.castShadow = true; } });
  body.add(inner);
  const P = { body };
  const anim = (P, o) => {
    const b = P.body, t = o.t, w = o.walk || 0;
    const p = o.atk < 0.45 ? o.atk / 0.45 : -1;                 // attack phase 0..1
    const strike = p < 0 ? 0 : p < 0.35 ? -0.4 * p / 0.35 : p < 0.55 ? -0.4 + 1.4 * (p - 0.35) / 0.2 : 1 - (p - 0.55) / 0.45;
    b.position.set(0, 0, 0); b.rotation.set(0, 0, 0); b.scale.set(1, 1, 1);
    if (d.kind === 'tower') { const k = p >= 0 ? Math.sin(p * Math.PI) * 0.02 : 0; b.scale.set(1 + k, 1 - k, 1 + k); return; }
    if (d.kind === 'building') { const k = p >= 0 ? Math.sin(p * Math.PI) * 0.06 : Math.sin(t * 2) * 0.01; b.scale.set(1 + k, 1 - k, 1 + k); if (o.lifeK != null) b.scale.y *= 0.8 + 0.2 * o.lifeK; return; }
    if (d.kind === 'fly') {
      b.position.y = Math.sin(t * 3.5) * 0.1;
      b.rotation.x = o.moving ? 0.22 : 0.04; b.rotation.z = Math.sin(t * 1.7) * 0.08;
      if (p >= 0) { b.position.z = strike * 0.35; b.rotation.x += strike * 0.3; }
      return;
    }
    if (o.moving) {
      if (d.kind === 'hop') { const hp = Math.abs(Math.sin(w * 8)); b.position.y = hp * 0.22; const sq = 1 + Math.cos(w * 16) * 0.07; b.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq)); }
      else if (d.kind === 'beast') { b.position.y = Math.abs(Math.sin(w * 5)) * 0.06; b.rotation.x = 0.04 + Math.sin(w * 10) * 0.03; b.rotation.z = Math.sin(w * 5) * 0.04; }
      else { b.position.y = Math.abs(Math.sin(w * 7)) * 0.08; b.rotation.z = Math.sin(w * 7) * 0.09; b.rotation.x = 0.08; }
    } else {
      const br = 1 + Math.sin(t * 2.4) * 0.018; b.scale.set(1 / Math.sqrt(br), br, 1 / Math.sqrt(br));
    }
    if (p >= 0) {                                               // wind up, lunge, recover
      b.position.z += strike * (d.kind === 'beast' ? 0.35 : 0.22);
      b.rotation.x += strike * (d.kind === 'beast' ? 0.18 : 0.32);
      const sq = 1 - Math.max(0, strike) * 0.06; b.scale.y *= sq;
    }
  };
  return { root, P, h: d.h, hover: d.hover || 0, tower: !!d.tower, building: !!d.building, anim };
}

function build(card, team) {
  if (glbReady[card]) return glbModel(card, team);
  const mk = MODELS[card];
  if (!mk) return null;
  const m = mk(team);
  m.root.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
  return m;
}

/** Sync models to the simulation state and draw. o(e) returns the per-entity animation inputs. */
R.render = function (s, me, rt, info, shake) {
  if (!R.ok) return;
  const seen = new Set();
  for (const e of s.entities) {
    if (e.hp <= 0) continue;
    const key = e.kind === 'tower' ? e.sub : e.card;
    if (!MODELS[key]) continue;
    seen.add(e.id);
    let L = live.get(e.id);
    if (!L) {
      const m = build(key, info.side(e.team));
      world.add(m.root);
      L = { m, yaw: info.side(e.team) === 0 ? Math.PI : 0, px: e.x, py: e.y };
      if (m.tower) { L.yaw = 0; m.root.scale.setScalar(m.scale || 1); }
      live.set(e.id, L);
    }
    const m = L.m, o = info.anim(e);
    place(m.root, e.x, e.y, me);
    // facing: towards the target when attacking/aiming, otherwise along the movement
    let want = null;
    const tg = e.target != null ? info.byId(e.target) : null;
    if (tg && (o.atk < 1.2 || m.tower || m.building)) want = yawTo(tg.x - e.x, tg.y - e.y, me);
    else if (Math.hypot(e.x - L.px, e.y - L.py) > 0.004) want = yawTo(e.x - L.px, e.y - L.py, me);
    L.px = e.x; L.py = e.y;
    if (m.tower || m.building) { if (m.building && L.aim == null) L.yaw = 0; o.aim3 = want != null ? (L.aim = lerpAng(L.aim == null ? Math.PI : L.aim, want, 0.15)) - L.yaw : (L.aim != null ? L.aim - L.yaw : null); m.root.rotation.y = L.yaw; }
    else { if (want != null) L.yaw = lerpAng(L.yaw, want, 0.2); m.root.rotation.y = L.yaw; }
    // deploy: drop in from above; hit: quick squash
    const drop = o.deploy > 0 ? Math.pow(o.deploy, 2) * 4 : 0;
    m.root.position.y = (m.hover || 0) + drop;
    const hit = o.hit < 0.12 ? 1 - o.hit / 0.12 : 0;
    const land = o.sinceLand < 0.25 ? Math.sin(o.sinceLand / 0.25 * Math.PI) * 0.18 : 0;
    const sq = 1 - hit * 0.08 - land;
    if (!m.tower) m.root.scale.set(1 + (1 - sq) * 0.6, sq, 1 + (1 - sq) * 0.6);
    m.anim && m.anim(m.P, o);
  }
  for (const [id, L] of live) if (!seen.has(id)) { world.remove(L.m.root); live.delete(id); }
  // drag ghost
  if (info.ghost) {
    if (ghostCard !== info.ghost.card) {
      if (ghost) world.remove(ghost.root);
      ghost = build(info.ghost.card, 0); ghostCard = info.ghost.card;
      if (ghost) { ghost.root.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.55; o.castShadow = false; } }); world.add(ghost.root); }
    }
    if (ghost) {
      ghost.root.visible = true;
      const offs = info.ghost.offs;
      place(ghost.root, info.ghost.x + offs[0][0], info.ghost.y + offs[0][1], me);
      ghost.root.position.y = ghost.hover || 0;
      ghost.root.rotation.y = Math.PI;
      ghost.root.traverse(o => { if (o.isMesh) o.material.color.setHex(info.ghost.valid ? 0xffffff : 0xff6060); });
      ghost.anim && ghost.anim(ghost.P, { t: rt, walk: 0, moving: false, atk: 9, hit: 9, deploy: 0, sinceLand: 9 });
    }
  } else if (ghost) ghost.root.visible = false;
  camera.position.copy(R.base);
  if (shake) { camera.position.x += shake[0]; camera.position.y += shake[1]; }
  renderer.render(scene, camera);
};
R.clear = function () { for (const [, L] of live) world.remove(L.m.root); live.clear(); if (ghost) { world.remove(ghost.root); ghost = null; ghostCard = null; } };
/** On-screen height (tiles) of a model's top above its ground point, for health bars. */
R.topOf = function (key) { if (glbReady[key]) { const d = GLB[key]; return ((d.hover || 0) + d.h) * COS; } const mk = MODELS[key]; if (!mk) return null; if (!R._h) R._h = {}; if (R._h[key] == null) { const m = mk(0); R._h[key] = ((m.hover || 0) + m.h) * COS; } return R._h[key]; };
R.has = key => !!MODELS[key];

/** Renders a model portrait into a 2D canvas (used for splash art / fallback card art). */
R.snapshot = function (key, w, h, team = 0) {
  if (!R.ok) return null;
  const m = build(key, team); if (!m) return null;
  const sc2 = new THREE.Scene(); sc2.environment = R.env; sc2.environmentIntensity = 0.75;
  sc2.add(new THREE.HemisphereLight(0xeaf4ff, 0x5d7a3a, 1.4));
  const l = new THREE.DirectionalLight(0xfff0d8, 2.6); l.position.set(-3, 6, 8); sc2.add(l);
  const rl = new THREE.DirectionalLight(0xa9d4ff, 1.2); rl.position.set(4, 3, -6); sc2.add(rl);
  sc2.add(m.root);
  m.root.rotation.y = 0.45;
  m.anim && m.anim(m.P, { t: 0.4, walk: 0, moving: false, atk: 9, hit: 9, deploy: 0, sinceLand: 9 });
  const box = new THREE.Box3().setFromObject(m.root), size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  const ext = Math.max(size.x, size.y * (w / h), size.z) * 0.62;
  const cam = new THREE.OrthographicCamera(-ext, ext, ext * h / w, -ext * h / w, 0.1, 100);
  cam.position.set(ctr.x, ctr.y + 3, ctr.z + 8); cam.lookAt(ctr);
  const old = renderer.getSize(new THREE.Vector2());
  renderer.setSize(w, h, false); renderer.render(sc2, cam);
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(renderer.domElement, 0, 0);
  renderer.setSize(old.x, old.y, false);
  return c;
};

function lerpAng(a, b, k) { let d = b - a; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return a + d * k; }

SR.R3D = R;
window.dispatchEvent(new Event('sr-3d-ready'));
