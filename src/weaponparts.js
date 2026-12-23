// Procedural multi-part rifle (modernised AK layout) with PBR materials.
// Authoring frame: +Z = muzzle, +Y = up, +X = the shooter's LEFT. y = 0 is the bore line.
// 1 unit = 1 unit of the arms rig, so every part lines up with the animated hands.
// Parts are grouped by the bone that drives them (gun / slider / trigger / magazine) and merged per
// material, so the whole weapon costs about a dozen draw calls.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const MUZZLE_Z = 8.02;
export const LASER = [0.27, 0.0, 6.36];
export const PORT = [-0.2, 0.14, 3.75];

// ---------------------------------------------------------------- textures
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); // seeded: same look every launch

// tileable value noise, cx * cy cells
function noise(n, cx, cy) {
  const g = new Float32Array(cx * cy); for (let i = 0; i < g.length; i++) g[i] = rnd();
  const out = new Float32Array(n * n), s = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < n; y++) {
    const fy = y / n * cy, y0 = Math.floor(fy), ty = s(fy - y0), a = (y0 % cy) * cx, b = ((y0 + 1) % cy) * cx;
    for (let x = 0; x < n; x++) {
      const fx = x / n * cx, x0 = Math.floor(fx), tx = s(fx - x0), x1 = (x0 + 1) % cx;
      out[y * n + x] = (g[a + x0] * (1 - tx) + g[a + x1] * tx) * (1 - ty) + (g[b + x0] * (1 - tx) + g[b + x1] * tx) * ty;
    }
  }
  return out;
}
function toTexture(n, px, aniso) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), img = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) { const [r, gr, b] = px(i); img.data.set([r, gr, b, 255], i * 4); }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return t;
}
const greyTex = (n, h, lo, hi, an) => toTexture(n, (i) => { const v = 255 * (lo + (hi - lo) * h[i]); return [v, v, v]; }, an);
function normalTex(n, h, k, an) {
  return toTexture(n, (i) => {
    const x = i % n, y = (i / n) | 0;
    const dx = (h[y * n + (x + 1) % n] - h[y * n + (x + n - 1) % n]) * k, dy = (h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]) * k;
    const l = 127.5 / Math.hypot(dx, dy, 1); return [127.5 - dx * l, 127.5 + dy * l, 127.5 + l];
  }, an);
}

export function makeMaterials(maxAniso = 4) {
  const N = 256, an = Math.min(4, maxAniso);
  const fine = noise(N, 128, 128), mid = noise(N, 24, 24), big = noise(N, 5, 5), brush = noise(N, 6, 200);
  const mix = (f) => { const o = new Float32Array(N * N); for (let i = 0; i < o.length; i++) o[i] = f(i); return o; };
  const smudge = mix((i) => 0.5 * big[i] + 0.35 * mid[i] + 0.15 * fine[i]);
  const smudgeMap = greyTex(N, smudge, 0.8, 1, an), albedo = greyTex(N, smudge, 0.84, 1, an); albedo.colorSpace = THREE.SRGBColorSpace;
  const blast = normalTex(N, mix((i) => fine[i] * 0.7 + mid[i] * 0.3), 0.5, an);
  const brushed = normalTex(N, mix((i) => brush[i]), 0.35, an);
  const grain = normalTex(N, mix((i) => Math.pow(fine[i], 2) * 0.8 + mid[i] * 0.4), 1.3, an);
  // moulded pyramid stipple for the grip
  const stipple = normalTex(N, mix((i) => {
    const x = (i % N) / N * 16, y = ((i / N) | 0) / N * 16;
    const d = Math.max(Math.abs(((x + y) % 2) - 1), Math.abs((((x - y) % 2) + 2) % 2 - 1)); return Math.min(1, d * 1.3) + fine[i] * 0.15;
  }), 2.4, an);
  const mat = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  return {
    // phosphated receiver steel, anodised aluminium, bare machined steel, dark-earth glass-filled polymer, rubberised grip
    steel: mat({ color: 0x3c3c3d, metalness: 0.95, roughness: 0.44, map: albedo, roughnessMap: smudgeMap, normalMap: blast, normalScale: new THREE.Vector2(0.16, 0.16) }),
    alu: mat({ color: 0x373839, metalness: 0.7, roughness: 0.62, map: albedo, roughnessMap: smudgeMap, normalMap: blast, normalScale: new THREE.Vector2(0.22, 0.22) }),
    bare: mat({ color: 0xb4b6ba, metalness: 1, roughness: 0.34, roughnessMap: smudgeMap, normalMap: brushed, normalScale: new THREE.Vector2(0.3, 0.3) }),
    polymer: mat({ color: 0x54452f, metalness: 0, roughness: 0.8, roughnessMap: smudgeMap, normalMap: grain, normalScale: new THREE.Vector2(0.3, 0.3) }),
    grip: mat({ color: 0x1c1d1f, metalness: 0, roughness: 0.92, normalMap: stipple, normalScale: new THREE.Vector2(0.9, 0.9) }),
    brass: mat({ color: 0xc89b45, metalness: 1, roughness: 0.3, roughnessMap: smudgeMap }),
    dark: mat({ color: 0x060607, metalness: 0, roughness: 0.95 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  };
}

// ---------------------------------------------------------------- geometry helpers
const PI = Math.PI;
const poly = (pts) => new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1])));
// Rounded rectangle from explicit points: arcs joined to lines leave near-duplicate points that spike the bevels.
function rrect(x0, y0, x1, y1, r, S = THREE.Shape, n = 5) {
  const pts = [];
  for (const [cx, cy, a] of [[x1 - r, y0 + r, -PI / 2], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, PI / 2], [x0 + r, y0 + r, PI]])
    for (let i = 0; i <= n; i++) pts.push(new THREE.Vector2(cx + r * Math.cos(a + i / n * PI / 2), cy + r * Math.sin(a + i / n * PI / 2)));
  return new S(pts);
}
const hole = (x0, y0, x1, y1, r) => rrect(x0, y0, x1, y1, r, THREE.Path);
const mirror = (half) => [...half, ...half.slice().reverse().filter((p) => p[0] !== 0).map(([x, y]) => [-x, y])];

class Kit {
  constructor() { this.bins = {}; }
  // Box-projects UVs, adds vertex colours (tint) and files the geometry under its bone + material.
  add(bone, mat, geo, { tint = 1, color = null, uv = 3.2, keepColor = false } = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.attributes.position, n = g.attributes.normal, u = new Float32Array(p.count * 2);
    const col = keepColor && g.attributes.color ? g.attributes.color.array : new Float32Array(p.count * 3).fill(1);
    for (let i = 0; i < p.count; i += 3) { // same projection for a whole triangle
      let ax = 0, ay = 0, az = 0; for (let k = i; k < i + 3; k++) { ax += Math.abs(n.getX(k)); ay += Math.abs(n.getY(k)); az += Math.abs(n.getZ(k)); }
      for (let k = i; k < i + 3; k++) {
        const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
        u[k * 2] = (az > ax && az > ay ? x : z) * uv; u[k * 2 + 1] = (ax >= ay && ax >= az ? y : az > ay ? y : x) * uv;
      }
    }
    for (let i = 0; i < col.length; i += 3) for (let k = 0; k < 3; k++) col[i + k] *= color ? color[k] : tint;
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', p); out.setAttribute('normal', n);
    out.setAttribute('uv', new THREE.BufferAttribute(u, 2)); out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    ((this.bins[bone] ??= {})[mat] ??= []).push(out);
  }
  extrude(shape, depth, { bevel = 0.012, segs = 1, smooth = 0, wear = 1.9, curve = 8 } = {}) {
    let g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.0001, depth - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: segs, curveSegments: curve });
    g.translate(0, 0, -depth / 2 + bevel);
    // chamfers are where real finishes rub off: brighten them
    const n = g.attributes.normal, col = new Float32Array(n.count * 3).fill(1);
    for (let i = 0; i < n.count; i++) { const a = Math.abs(n.getZ(i)); if (a > 0.15 && a < 0.96) col.fill(wear, i * 3, i * 3 + 3); }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (smooth) g = toCreasedNormals(g, smooth);
    return g;
  }
  // profile in (z, y), extruded across the weapon
  side(bone, mat, shape, width, x = 0, o = {}) { const g = this.extrude(shape, width, o); g.rotateY(-PI / 2); g.translate(x, 0, 0); this.add(bone, mat, g, { ...o, keepColor: true }); }
  // cross-section in (x, y), extruded along the barrel
  front(bone, mat, shape, z0, z1, o = {}) { const g = this.extrude(shape, z1 - z0, o); g.translate(0, 0, (z0 + z1) / 2); this.add(bone, mat, g, { ...o, keepColor: true }); }
  // turned part along the barrel axis: [[z, radius], ...]
  lathe(bone, mat, pts, x = 0, y = 0, o = {}) {
    // duplicate profile points so machined shoulders stay crisp
    const seg = o.seg || 24;
    for (let i = 0; i < pts.length - 1; i++) {
      const [z0, r0] = pts[i], [z1, r1] = pts[i + 1]; const g = new THREE.CylinderGeometry(r1, r0, 1, seg, 1, true);
      if (z1 === z0) { const ring = new THREE.RingGeometry(Math.min(r0, r1), Math.max(r0, r1), seg); if (r0 < r1) ring.rotateY(PI); ring.translate(x, y, z0); this.add(bone, mat, ring, o); continue; }
      g.scale(1, z1 - z0, 1); g.rotateX(PI / 2); g.translate(x, y, (z0 + z1) / 2); this.add(bone, mat, g, o);
    }
  }
  box(bone, mat, w, h, d, x, y, z, o = {}) { const g = new THREE.BoxGeometry(w, h, d); if (o.rx) g.rotateX(o.rx); if (o.ry) g.rotateY(o.ry); if (o.rz) g.rotateZ(o.rz); g.translate(x, y, z); this.add(bone, mat, g, o); }
  // bolt / pin whose head faces +-X
  pin(bone, mat, r, len, x, y, z, o = {}) {
    const g = new THREE.CylinderGeometry(r * 0.82, r, len, o.seg || 14); g.rotateZ(x > 0 ? -PI / 2 : PI / 2); g.translate(x, y, z); this.add(bone, mat, g, o);
    if (o.hex) { const h = new THREE.CylinderGeometry(r * 0.45, r * 0.45, 0.004, 6); h.rotateZ(PI / 2); h.translate(x + Math.sign(x) * len / 2, y, z); this.add(bone, 'dark', h); }
  }
  // turn the bins into one mesh per material, per bone
  build(materials) {
    const out = {};
    for (const [bone, mats] of Object.entries(this.bins)) {
      const G = (out[bone] = new THREE.Group()); G.name = 'part_' + bone;
      for (const [m, list] of Object.entries(mats)) {
        const mesh = new THREE.Mesh(mergeGeometries(list), materials[m]); mesh.name = `${bone}_${m}`; mesh.frustumCulled = false;
        mesh.castShadow = m !== 'glow' && m !== 'dark'; mesh.receiveShadow = m !== 'glow'; G.add(mesh);
      }
    }
    return out;
  }
}

// ---------------------------------------------------------------- the rifle
export function buildRifle(materials) {
  const K = new Kit(), G = 'gun';

  // ---- receiver: stamped lower with trunnions, rivets, mag well dimple, selector
  K.side(G, 'steel', poly([[2.02, -0.29], [2.62, -0.285], [3.18, -0.275], [4.0, -0.25], [4.3, -0.2], [4.42, -0.12], [4.42, 0.06], [2.02, 0.06], [1.98, 0.0], [1.98, -0.24]]), 0.3, 0, { bevel: 0.016 });
  for (const s of [1, -1]) {
    K.side(G, 'steel', rrect(3.2, -0.22, 3.98, -0.02, 0.05), 0.02, s * 0.156, { bevel: 0.008 });          // front trunnion plate
    K.side(G, 'steel', rrect(3.36, -0.17, 3.72, -0.09, 0.035), 0.014, s * 0.17, { bevel: 0.006, tint: 0.8 }); // mag well dimple
    for (const [z, y] of [[2.12, -0.02], [2.14, -0.2], [2.4, -0.12], [3.26, -0.16], [3.9, -0.05], [3.92, -0.17], [4.14, -0.06], [4.14, -0.15]]) K.pin(G, 'steel', 0.026, 0.02, s * 0.162, y, z, { tint: 1.5 });
    K.pin(G, 'bare', 0.03, 0.014, s * 0.156, -0.14, 2.78, { hex: true, tint: 0.6 });
    K.pin(G, 'bare', 0.03, 0.014, s * 0.156, -0.14, 3.02, { hex: true, tint: 0.6 });
  }
  // selector lever (right side) with finger shelf
  K.side(G, 'steel', poly([[2.6, -0.12], [2.66, -0.06], [2.76, -0.05], [3.3, -0.13], [3.52, -0.2], [3.52, -0.235], [3.3, -0.19], [2.74, -0.17], [2.64, -0.18]]), 0.02, -0.18, { bevel: 0.007, tint: 1.25 });
  K.box(G, 'steel', 0.05, 0.018, 0.12, -0.205, -0.21, 3.44, { tint: 1.4 });
  // optic side plate (left side, facing the shooter)
  K.side(G, 'steel', rrect(2.42, -0.1, 3.2, 0.03, 0.02), 0.035, 0.165, { bevel: 0.01, tint: 1.1 });
  for (const z of [2.55, 2.8, 3.06]) K.pin(G, 'steel', 0.03, 0.016, 0.186, -0.035, z, { hex: true, tint: 1.4 });
  // magazine release paddle
  K.side(G, 'steel', poly([[3.12, -0.26], [3.22, -0.26], [3.24, -0.4], [3.2, -0.56], [3.13, -0.55], [3.17, -0.4]]), 0.1, 0, { bevel: 0.01, tint: 1.2 });

  // ---- dust cover with stiffening ribs, latch, and ejection port
  const dome = (w, y0, y1) => poly(mirror([[0, y0], [w, y0], [w, y1 - 0.12], [w - 0.03, y1 - 0.055], [w - 0.08, y1 - 0.01], [0, y1]]).slice(1).concat([[0, y0]]).reverse());
  K.front(G, 'steel', dome(0.15, 0.05, 0.3), 2.12, 4.08, { bevel: 0.012, tint: 1.05 });
  for (const z of [2.42, 2.68, 2.94]) K.front(G, 'steel', dome(0.158, 0.09, 0.308), z, z + 0.07, { bevel: 0.01 });
  K.side(G, 'steel', poly([[2.0, 0.05], [2.14, 0.05], [2.14, 0.27], [2.08, 0.24]]), 0.27, 0, { bevel: 0.012 });
  K.lathe(G, 'bare', [[1.94, 0], [1.94, 0.045], [1.955, 0.052], [2.06, 0.052]], 0, 0.13, { tint: 0.55, seg: 16 });
  K.box(G, 'dark', 0.01, 0.05, 1.3, -0.153, 0.1, 3.42);            // charging-handle slot
  K.box(G, 'dark', 0.012, 0.12, 0.56, -0.1525, 0.15, 3.76);        // ejection port

  // ---- continuous top rail (dust cover + handguard)
  const rail = poly(mirror([[0, 0.29], [0.07, 0.29], [0.07, 0.325], [0.105, 0.355], [0.105, 0.37], [0.085, 0.392], [0, 0.392]]).slice(1).concat([[0, 0.29]]));
  const lug = poly([[-0.085, 0.385], [-0.105, 0.368], [-0.105, 0.35], [-0.07, 0.325], [0.07, 0.325], [0.105, 0.35], [0.105, 0.368], [0.085, 0.385], [0.076, 0.43], [-0.076, 0.43]]);
  K.front(G, 'alu', rail, 2.2, 4.12, { bevel: 0.006 }); K.front(G, 'alu', rail, 4.2, 6.42, { bevel: 0.006 });
  for (let z = 2.24; z < 6.36; z += 0.134) if (z < 4.02 || z > 4.2) K.front(G, 'alu', lug, z, z + 0.072, { bevel: 0.007, wear: 2.3 });

  // ---- free-float handguard: real M-LOK cut-outs, barrel and gas tube visible inside
  const HG0 = 4.36, HG1 = 6.42;
  K.front(G, 'alu', poly([[-0.165, 0.2], [0.165, 0.2], [0.165, 0.225], [0.1, 0.305], [-0.1, 0.305], [-0.165, 0.225]]), HG0, HG1, { bevel: 0.01, wear: 2.2 });
  K.front(G, 'alu', poly([[-0.165, -0.1], [-0.165, -0.13], [-0.1, -0.205], [0.1, -0.205], [0.165, -0.13], [0.165, -0.1]]), HG0, HG1, { bevel: 0.01, wear: 2.2 });
  for (const s of [1, -1]) {
    const plate = rrect(HG0, -0.13, HG1, 0.225, 0.004);
    for (let i = 0; i < 5; i++) plate.holes.push(hole(HG0 + 0.12 + i * 0.4, 0.015, HG0 + 0.4 + i * 0.4, 0.085, 0.034));
    K.side(G, 'alu', plate, 0.03, s * 0.162, { bevel: 0.007, wear: 2.2 });
    for (let i = 0; i < 4; i++) K.pin(G, 'steel', 0.017, 0.008, s * 0.178, -0.075, HG0 + 0.46 + i * 0.4, { tint: 1.3, seg: 10 });
  }
  K.front(G, 'alu', rrect(-0.182, -0.215, 0.182, 0.3, 0.05), 4.2, 4.4, { bevel: 0.014, smooth: 0.5 });     // barrel-nut clamp
  for (const y of [-0.1, 0.12]) for (const s of [1, -1]) K.pin(G, 'bare', 0.032, 0.02, s * 0.188, y, 4.3, { hex: true, tint: 0.5 });
  K.front(G, 'alu', (() => { const s = rrect(-0.172, -0.21, 0.172, 0.3, 0.05); s.holes.push(hole(-0.13, -0.15, 0.13, 0.25, 0.04)); return s; })(), 6.36, 6.45, { bevel: 0.012, smooth: 0.5 });

  // ---- barrel, gas system, muzzle device
  K.lathe(G, 'steel', [[4.3, 0.075], [6.3, 0.07], [6.62, 0.066], [6.62, 0.082], [6.95, 0.082], [6.95, 0.062], [7.36, 0.058], [7.36, 0.074], [7.42, 0.08]], 0, 0, { tint: 1.1 });
  K.lathe(G, 'steel', [[4.3, 0.06], [6.55, 0.06]], 0, 0.17, { tint: 0.9, seg: 18 });
  K.side(G, 'steel', poly([[6.58, -0.09], [6.98, -0.09], [6.98, 0.07], [6.86, 0.14], [6.8, 0.25], [6.5, 0.25], [6.5, 0.1], [6.58, 0.05]]), 0.15, 0, { bevel: 0.02 }); // gas block
  K.lathe(G, 'bare', [[6.78, 0.05], [6.86, 0.05], [6.88, 0.036], [6.88, 0]], 0, 0.185, { tint: 0.6, seg: 16 });
  for (const z of [6.68, 6.88]) K.pin(G, 'bare', 0.02, 0.012, 0.079, -0.03, z, { tint: 0.7 });
  // four-prong flash hider with an open bore
  K.lathe(G, 'steel', [[7.42, 0.08], [7.44, 0.1], [7.5, 0.1], [7.5, 0.092], [7.53, 0.092], [7.53, 0.104], [7.64, 0.104]], 0, 0, { tint: 1.2 });
  for (let i = 0; i < 4; i++) {
    const a0 = i * PI / 2 + 0.24, a1 = (i + 1) * PI / 2 - 0.24, s = new THREE.Shape(); s.absarc(0, 0, 0.104, a0, a1, false); s.absarc(0, 0, 0.056, a1, a0, true);
    K.front(G, 'steel', s, 7.62, MUZZLE_Z - 0.02, { bevel: 0.008, smooth: 0.45, tint: 1.2, wear: 2.2 });
  }
  K.lathe(G, 'dark', [[7.98, 0.035], [7.635, 0.05], [7.635, 0.1]], 0, 0, { seg: 16 });
  K.lathe(G, 'dark', [[7.66, 0.001], [7.66, 0.05]], 0, 0, { seg: 16 });

  // ---- iron sights: winged front post on the gas block, folded rear aperture
  K.side(G, 'steel', poly([[6.56, 0.24], [6.84, 0.24], [6.78, 0.38], [6.62, 0.38]]), 0.13, 0, { bevel: 0.012 });
  for (const s of [1, -1]) K.side(G, 'steel', poly([[6.6, 0.34], [6.8, 0.34], [6.77, 0.5], [6.735, 0.61], [6.67, 0.61], [6.64, 0.5]]), 0.026, s * 0.066, { bevel: 0.007, wear: 2.3 });
  K.box(G, 'steel', 0.018, 0.2, 0.02, 0, 0.46, 6.7, { tint: 1.1 });
  K.box(G, 'glow', 0.012, 0.022, 0.002, 0, 0.535, 6.688, { color: [0.35, 1.0, 0.3] });
  K.front(G, 'alu', rrect(-0.12, 0.33, 0.12, 0.45, 0.02), 2.28, 2.42, { bevel: 0.01 });
  K.side(G, 'alu', rrect(2.3, 0.44, 2.62, 0.485, 0.02), 0.15, 0, { bevel: 0.008 });
  K.pin(G, 'bare', 0.03, 0.05, 0.14, 0.4, 2.35, { hex: true, tint: 0.6 });

  // ---- open reflex sight on a QD riser
  const S0 = 3.14;
  K.front(G, 'alu', poly([[-0.125, 0.345], [0.125, 0.345], [0.14, 0.38], [0.14, 0.43], [0.105, 0.49], [-0.105, 0.49], [-0.14, 0.43], [-0.14, 0.38]]), S0, S0 + 0.56, { bevel: 0.012, wear: 2.3 });
  K.side(G, 'alu', rrect(S0 + 0.12, 0.35, S0 + 0.44, 0.415, 0.03), 0.03, 0.152, { bevel: 0.008, tint: 1.2 });
  K.pin(G, 'bare', 0.034, 0.03, 0.172, 0.383, S0 + 0.2, { hex: true, tint: 0.6 });
  K.side(G, 'alu', poly([[S0 + 0.01, 0.485], [S0 + 0.55, 0.485], [S0 + 0.55, 0.56], [S0 + 0.36, 0.56], [S0 + 0.3, 0.6], [S0 + 0.05, 0.585], [S0 + 0.01, 0.54]]), 0.3, 0, { bevel: 0.016 });
  const hood = rrect(-0.185, 0.5, 0.185, 0.9, 0.07); hood.holes.push(hole(-0.142, 0.56, 0.142, 0.862, 0.05));
  K.front(G, 'alu', hood, S0 + 0.38, S0 + 0.54, { bevel: 0.012, smooth: 0.5, wear: 2.4 });
  for (const s of [1, -1]) K.side(G, 'alu', poly([[S0 + 0.12, 0.54], [S0 + 0.42, 0.54], [S0 + 0.42, 0.72], [S0 + 0.36, 0.7]]), 0.03, s * 0.166, { bevel: 0.008 });
  for (const z of [S0 + 0.12, S0 + 0.2]) K.box(G, 'polymer', 0.02, 0.035, 0.05, 0.155, 0.535, z, { tint: 1.6 });
  K.lathe(G, 'dark', [[S0 + 0.3, 0.03], [S0 + 0.3, 0.001]], 0, 0.575, { seg: 12 });

  // ---- laser module, left side of the handguard
  K.front(G, 'polymer', (() => { const s = rrect(0.176, -0.075, 0.345, 0.115, 0.03); return s; })(), 5.84, 6.3, { bevel: 0.014, smooth: 0.4, tint: 1.25 });
  K.lathe(G, 'alu', [[6.28, 0.05], [6.35, 0.05], [6.35, 0.036], [6.32, 0.03], [6.32, 0]], LASER[0], LASER[1], { seg: 18, tint: 1.2 });
  K.lathe(G, 'alu', [[6.28, 0.03], [6.33, 0.03], [6.33, 0]], LASER[0], 0.077, { seg: 14 });
  K.box(G, 'polymer', 0.09, 0.02, 0.14, 0.262, 0.122, 5.98, { tint: 0.8 });
  K.box(G, 'glow', 0.02, 0.004, 0.02, 0.262, 0.12, 6.12, { color: [1, 0.08, 0.05] });
  for (const z of [5.92, 6.2]) K.pin(G, 'bare', 0.022, 0.012, 0.348, 0.02, z, { hex: true, tint: 0.6 });

  // ---- pistol grip + trigger guard
  K.side(G, 'grip', poly([[2.24, -0.28], [2.6, -0.28], [2.56, -0.4], [2.58, -0.5], [2.52, -0.7], [2.5, -0.9], [2.46, -1.13], [2.18, -1.13], [2.15, -1.08], [2.24, -0.8], [2.26, -0.55], [2.2, -0.38]]), 0.21, 0, { bevel: 0.045, segs: 3, smooth: 0.8, wear: 1.05, uv: 3 });
  K.side(G, 'polymer', rrect(2.17, -1.16, 2.475, -1.115, 0.015), 0.2, 0, { bevel: 0.012 });
  const guard = poly([[2.54, -0.28], [3.2, -0.27], [3.2, -0.46], [3.13, -0.53], [2.68, -0.55], [2.57, -0.5]]);
  const gh = new THREE.Path(); [[2.6, -0.25], [2.6, -0.48], [2.7, -0.52], [3.11, -0.5], [3.165, -0.45], [3.165, -0.25]].forEach((p, i) => (i ? gh.lineTo(...p) : gh.moveTo(...p))); gh.closePath();
  guard.holes.push(gh); K.side(G, 'steel', guard, 0.12, 0, { bevel: 0.007, tint: 1.15 });

  // ---- buffer tube + polymer stock
  K.lathe(G, 'alu', [[0.2, 0.1], [1.86, 0.1], [1.86, 0.13], [1.99, 0.13]], 0, -0.1);
  K.side(G, 'polymer', poly([[-0.2, -0.86], [0.02, -0.86], [0.85, -0.36], [1.45, -0.27], [1.45, 0.02], [1.3, 0.08], [-0.2, 0.06]]), 0.26, 0, { bevel: 0.04, segs: 2, smooth: 0.7, wear: 1.05 });
  K.side(G, 'grip', rrect(-0.26, -0.88, -0.18, 0.07, 0.03), 0.26, 0, { bevel: 0.02 });

  // ---- bolt carrier + charging handle (slider bone)
  K.box('slider', 'bare', 0.012, 0.095, 0.54, -0.158, 0.15, 3.76, { tint: 0.85 });
  K.box('slider', 'dark', 0.014, 0.012, 0.3, -0.159, 0.135, 3.72);
  K.front('slider', 'bare', poly([[-0.14, 0.075], [-0.25, 0.08], [-0.39, 0.1], [-0.405, 0.125], [-0.38, 0.145], [-0.25, 0.135], [-0.14, 0.13]]), 3.98, 4.07, { bevel: 0.014, tint: 0.7, wear: 1.3 });
  // ---- trigger
  K.side('trigger', 'steel', poly([[2.72, -0.26], [2.84, -0.26], [2.86, -0.34], [2.845, -0.42], [2.87, -0.48], [2.835, -0.485], [2.8, -0.42], [2.79, -0.34]]), 0.055, 0, { bevel: 0.01, tint: 1.6 });

  // ---- magazine: curved ribbed polymer body, witness window, floor plate, visible rounds
  const M = 'magazine';
  const curve = (u) => { const a = u * 0.56; return { z: 3.58 + 2.55 * (1 - Math.cos(a)) + 0.02 * u, y: -0.14 - 2.55 * Math.sin(a), a }; }; // centre line
  const strip = (u0, u1, front, back, n = 10) => {
    const A = [], B = []; for (let i = 0; i <= n; i++) { const c = curve(u0 + (u1 - u0) * i / n), s = Math.sin(c.a), k = Math.cos(c.a); A.push([c.z + k * front, c.y + s * front]); B.push([c.z + k * back, c.y + s * back]); }
    return poly([...A, ...B.reverse()]);
  };
  K.side(M, 'polymer', strip(0.02, 1, 0.33, -0.31), 0.2, 0, { bevel: 0.03, segs: 2, smooth: 0.5, wear: 1.15 });
  for (let i = 0; i < 7; i++) K.side(M, 'polymer', strip(0.28 + i * 0.1, 0.325 + i * 0.1, 0.24, -0.3, 2), 0.226, 0, { bevel: 0.01, wear: 1.5 });
  K.side(M, 'polymer', strip(0.24, 0.99, 0.3, 0.26), 0.226, 0, { bevel: 0.01, wear: 1.5 });
  K.side(M, 'polymer', strip(0.985, 1.045, 0.36, -0.34, 2), 0.25, 0, { bevel: 0.014, wear: 1.6, tint: 1.15 });
  // witness window: rounds seen through a dark slot
  K.side(M, 'dark', strip(0.185, 0.27, 0.14, -0.22, 2), 0.206, 0, { bevel: 0.002, wear: 1 });
  for (const s of [1, -1]) for (let i = 0; i < 3; i++) {
    const c = curve(0.2 + i * 0.027), g = new THREE.CylinderGeometry(0.028, 0.03, 0.31, 12); g.rotateX(PI / 2 - c.a); g.translate(s * 0.084, c.y - 0.04 * Math.sin(c.a), c.z - 0.04); K.add(M, 'brass', g, { tint: 0.7 });
  }
  // feed lips and the top round
  for (const s of [1, -1]) K.side(M, 'steel', poly([[3.3, -0.2], [3.88, -0.2], [3.84, -0.085], [3.36, -0.085]]), 0.03, s * 0.066, { bevel: 0.008 });
  K.lathe(M, 'brass', [[3.32, 0.001], [3.32, 0.046], [3.335, 0.04], [3.35, 0.048], [3.64, 0.045], [3.69, 0.033], [3.73, 0.033]], 0, -0.125, { seg: 14, tint: 0.85 });
  K.lathe(M, 'bare', [[3.73, 0.031], [3.8, 0.022], [3.85, 0.004]], 0, -0.125, { seg: 12, color: [0.75, 0.42, 0.28] });

  const groups = K.build(materials);

  // ---- engraved markings on the left of the receiver
  const c = document.createElement('canvas'); c.width = 512; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = 'rgba(205,205,200,.85)'; g.font = '700 30px ui-monospace,Menlo,monospace'; g.fillText('PW-47M CAL 7.62x39 004718', 4, 42);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.09), new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: 0.6, metalness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 }));
  decal.rotation.y = PI / 2; decal.position.set(0.169, -0.195, 3.58); decal.frustumCulled = false; groups.gun.add(decal);

  // ---- reflex lens (coated glass) and its red dot
  const glass = new THREE.Mesh(new THREE.ShapeGeometry(rrect(-0.142, 0.56, 0.142, 0.862, 0.05), 6),
    new THREE.MeshStandardMaterial({ color: 0x7fa6c8, metalness: 1, roughness: 0.04, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }));
  glass.position.z = S0 + 0.46; glass.renderOrder = 3; groups.gun.add(glass);
  const dc = document.createElement('canvas'); dc.width = dc.height = 64; const d = dc.getContext('2d');
  const rg = d.createRadialGradient(32, 32, 0, 32, 32, 32); rg.addColorStop(0, 'rgba(255,235,225,1)'); rg.addColorStop(0.16, 'rgba(255,60,40,1)'); rg.addColorStop(0.3, 'rgba(255,20,10,.35)'); rg.addColorStop(1, 'rgba(255,0,0,0)');
  d.fillStyle = rg; d.fillRect(0, 0, 64, 64);
  const dotT = new THREE.CanvasTexture(dc); dotT.colorSpace = THREE.SRGBColorSpace;
  const dot = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), new THREE.MeshBasicMaterial({ map: dotT, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  dot.position.set(0, 0.72, S0 + 0.455); dot.renderOrder = 4; groups.gun.add(dot);

  return { groups, dot };
}
