// First-person weapons (pistol + assault rifle) with gloved hands, built procedurally.
// Units are metres. Each weapon is modelled along +X (muzzle) then rotated so the muzzle points -Z.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

function noiseTexture(size, base, spread, stipple = false) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); const img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    let v = base + (Math.random() - 0.5) * spread;
    if (stipple && Math.random() < 0.35) v -= spread * 0.8;
    v = Math.max(0, Math.min(255, v));
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function extrude(shape, depth, bevel = 0.0015, segs = 3) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: segs, curveSegments: 16 });
  geo.translate(0, 0, -depth / 2); geo.computeVertexNormals(); return geo;
}
function rrectShape(x0, y0, x1, y1, r) {
  const s = new THREE.Shape();
  s.moveTo(x0 + r, y0); s.lineTo(x1 - r, y0); s.quadraticCurveTo(x1, y0, x1, y0 + r);
  s.lineTo(x1, y1 - r); s.quadraticCurveTo(x1, y1, x1 - r, y1); s.lineTo(x0 + r, y1);
  s.quadraticCurveTo(x0, y1, x0, y1 - r); s.lineTo(x0, y0 + r); s.quadraticCurveTo(x0, y0, x0 + r, y0);
  return s;
}
const poly = (pts) => { const s = new THREE.Shape(); s.moveTo(...pts[0]); for (const p of pts.slice(1)) s.lineTo(...p); s.closePath(); return s; };
const box = (w, h, d, mat, x, y, z, parent) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); parent.add(m); return m; };
const cyl = (r0, r1, len, mat, x, y, z, parent, seg = 24) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, len, seg), mat); m.rotation.z = Math.PI / 2; m.position.set(x, y, z); parent.add(m); return m; };
const capsule = (r, len, mat) => new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 14), mat);

// Pose per weapon and orientation: [px, py, pz, rx, ry, rz]
const POSES = {
  pistol: { portrait: [0.07, -0.22, -0.42, 0.3, 0.25, 0.1], landscape: [0.17, -0.15, -0.36, 0.3, 0.25, 0.1] },
  rifle: { portrait: [0.08, -0.13, -0.36, 0.12, 0.1, 0.05], landscape: [0.16, -0.12, -0.34, 0.12, 0.12, 0.05] },
};

export class Gun {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
    const pm = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    const key = new THREE.DirectionalLight(0xfff2e0, 1.6); key.position.set(-0.5, 1, 0.6); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xbcd4ff, 0.8); rim.position.set(1, 0.3, -1); this.scene.add(rim);
    this.scene.add(new THREE.HemisphereLight(0xdde6ff, 0x2a2620, 0.5));
    this.flashLight = new THREE.PointLight(0xffb060, 0, 1.2, 2); this.scene.add(this.flashLight);

    const gripTex = noiseTexture(256, 170, 90, true); gripTex.repeat.set(6, 6);
    this.m = {
      steel: new THREE.MeshStandardMaterial({ color: 0x2b2d31, metalness: 0.85, roughness: 0.38, roughnessMap: noiseTexture(128, 150, 60) }),
      anod: new THREE.MeshStandardMaterial({ color: 0x24262a, metalness: 0.55, roughness: 0.55, roughnessMap: noiseTexture(128, 170, 50) }),
      polymer: new THREE.MeshStandardMaterial({ color: 0x1b1c1f, metalness: 0.05, roughness: 0.72, roughnessMap: noiseTexture(128, 200, 40) }),
      grip: new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.9, bumpMap: gripTex, bumpScale: 0.0006 }),
      black: new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.6 }),
      brass: new THREE.MeshStandardMaterial({ color: 0xb08d3c, metalness: 1, roughness: 0.3 }),
      bolt: new THREE.MeshStandardMaterial({ color: 0x8a8d92, metalness: 1, roughness: 0.3 }),
      tritium: new THREE.MeshBasicMaterial({ color: 0x9bff5a }),
      glass: new THREE.MeshStandardMaterial({ color: 0x6a8fa8, metalness: 0.9, roughness: 0.05, transparent: true, opacity: 0.35 }),
      reddot: new THREE.MeshBasicMaterial({ color: 0xff2a1a }),
      glove: new THREE.MeshStandardMaterial({ color: 0x26251f, roughness: 0.85, roughnessMap: noiseTexture(128, 220, 40) }),
      knuckle: new THREE.MeshStandardMaterial({ color: 0x1d1c19, roughness: 0.7 }),
      sleeve: new THREE.MeshStandardMaterial({ color: 0x4a5140, roughness: 0.95, roughnessMap: noiseTexture(256, 230, 30) }),
    };

    this.rig = new THREE.Group(); this.model = new THREE.Group(); this.rig.add(this.model); this.scene.add(this.rig);
    this.weapons = { pistol: this.buildPistol(), rifle: this.buildRifle() };
    this.buildFlash();

    this.kick = 0; this.kickV = 0; this.slideBack = 0; this.reloadT = -1; this.t = 0;
    this.sway = { x: 0, y: 0 }; this.swayT = { x: 0, y: 0 }; this.bob = 0;
    this.shells = [];
    this.shellGeo = { pistol: new THREE.CylinderGeometry(0.0048, 0.0048, 0.019, 12), rifle: new THREE.CylinderGeometry(0.0048, 0.0052, 0.045, 12) };
    this.shellMat = new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 1, roughness: 0.28 });
    this.switchT = -1; this.select('pistol', true);
  }

  // ---------------- PISTOL ----------------
  buildPistol() {
    const { steel, polymer, grip, black, brass, tritium } = this.m;
    const P = new THREE.Group(); P.rotation.y = Math.PI / 2; this.model.add(P);
    const slide = new THREE.Group(); P.add(slide);
    const sl = new THREE.Shape();
    sl.moveTo(0, 0.096); sl.lineTo(0.186, 0.096); sl.lineTo(0.186, 0.124); sl.quadraticCurveTo(0.186, 0.131, 0.178, 0.131);
    sl.lineTo(0.006, 0.131); sl.quadraticCurveTo(-0.001, 0.131, -0.001, 0.124); sl.lineTo(0, 0.096);
    slide.add(new THREE.Mesh(extrude(sl, 0.0235, 0.0022, 4), steel));
    for (let i = 0; i < 8; i++) for (const side of [-1, 1]) {
      box(0.0016, 0.026, 0.002, black, 0.012 + i * 0.0045, 0.112, side * 0.0136, slide);
      if (i < 5) box(0.0016, 0.026, 0.002, black, 0.15 + i * 0.0045, 0.112, side * 0.0136, slide);
    }
    box(0.03, 0.011, 0.004, black, 0.085, 0.124, 0.0115, slide);
    box(0.018, 0.006, 0.003, brass, 0.087, 0.123, 0.012, slide);
    slide.add(new THREE.Mesh(extrude(rrectShape(0.004, 0.129, 0.014, 0.139, 0.002), 0.017, 0.0008, 2), steel));
    box(0.011, 0.006, 0.0035, black, 0.009, 0.138, 0, slide);
    for (const z of [-0.0055, 0.0055]) { const d = new THREE.Mesh(new THREE.CircleGeometry(0.0011, 12), tritium); d.position.set(0.0035, 0.135, z); d.rotation.y = -Math.PI / 2; slide.add(d); }
    box(0.006, 0.007, 0.0034, steel, 0.176, 0.1345, 0, slide);
    const fd = new THREE.Mesh(new THREE.CircleGeometry(0.0012, 12), tritium); fd.position.set(0.1728, 0.136, 0); fd.rotation.y = -Math.PI / 2; slide.add(fd);
    cyl(0.0072, 0.0072, 0.006, steel, 0.1855, 0.1135, 0, slide);
    cyl(0.0046, 0.0046, 0.004, black, 0.189, 0.1135, 0, slide);

    const fr = new THREE.Shape();
    fr.moveTo(0.012, 0.096); fr.lineTo(0.18, 0.096); fr.lineTo(0.18, 0.083); fr.quadraticCurveTo(0.178, 0.075, 0.168, 0.075);
    fr.lineTo(0.115, 0.075); fr.lineTo(0.06, 0.078); fr.lineTo(0.03, 0.082); fr.lineTo(0.012, 0.096);
    P.add(new THREE.Mesh(extrude(fr, 0.022, 0.0018), polymer));
    for (let i = 0; i < 3; i++) box(0.004, 0.003, 0.024, black, 0.13 + i * 0.013, 0.0755, 0, P);
    box(0.018, 0.004, 0.003, polymer, 0.07, 0.092, -0.0125, P);
    const trigger = this.addGripParts(P, 0, polymer, grip, black);
    P.add(new THREE.Mesh(extrude(rrectShape(-0.016, -0.024, 0.044, -0.015, 0.003), 0.026, 0.0012, 2), polymer));
    box(0.058, 0.0008, 0.029, black, 0.014, -0.0155, 0, P);
    this.addRightHand(P, 0);
    return { root: P, slide, trigger, travel: 0.028, muzzle: new THREE.Vector3(0.198, 0.1135, 0), port: new THREE.Vector3(0.087, 0.128, 0.014),
      kick: 1, flashScale: 0.1 };
  }

  // Shared pistol-style grip, trigger guard and trigger (dy shifts it down for the rifle)
  addGripParts(P, dy, polymer, gripMat, black, gripW = 0.027) {
    const gr = poly([[0.06, 0.08], [0.052, 0.04], [0.054, 0.022], [0.046, 0.0], [0.04, -0.016], [-0.012, -0.016], [-0.006, 0.02], [-0.004, 0.06], [-0.012, 0.088], [0.014, 0.096]]);
    const g = new THREE.Mesh(extrude(gr, gripW, 0.003, 4), gripMat); g.position.y = dy; P.add(g);
    const tg = poly([[0.058, 0.079], [0.114, 0.077], [0.118, 0.06], [0.114, 0.046], [0.09, 0.04], [0.062, 0.044]]);
    const hole = new THREE.Path(); hole.moveTo(0.064, 0.076); hole.lineTo(0.108, 0.075); hole.lineTo(0.11, 0.054); hole.lineTo(0.09, 0.047); hole.lineTo(0.067, 0.05); hole.closePath();
    tg.holes.push(hole);
    const t = new THREE.Mesh(extrude(tg, 0.012, 0.0012), polymer); t.position.y = dy; P.add(t);
    const tr = new THREE.Shape();
    tr.moveTo(0.074, 0.076); tr.quadraticCurveTo(0.082, 0.064, 0.077, 0.052); tr.lineTo(0.081, 0.051);
    tr.quadraticCurveTo(0.087, 0.065, 0.079, 0.076); tr.lineTo(0.074, 0.076);
    const trig = new THREE.Mesh(extrude(tr, 0.0055, 0.0007), polymer); trig.position.y = dy; P.add(trig);
    return trig;
  }

  addRightHand(P, dy) {
    const { glove, knuckle, sleeve } = this.m;
    const H = new THREE.Group(); H.position.y = dy; P.add(H);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), glove);
    palm.scale.set(0.03, 0.05, 0.03); palm.position.set(-0.014, 0.04, 0.008); palm.rotation.z = -0.25; H.add(palm);
    const kn = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), knuckle);
    kn.scale.set(0.01, 0.026, 0.02); kn.position.set(-0.03, 0.045, 0.012); kn.rotation.z = -0.25; H.add(kn);
    [0.062, 0.04, 0.019].forEach((y, i) => {
      const r = 0.0098 - i * 0.0008;
      const f1 = capsule(r, 0.03, glove); f1.rotation.x = Math.PI / 2; f1.position.set(0.058 - i * 0.004, y, -0.005); H.add(f1);
      const tip = capsule(r * 0.95, 0.012, glove); tip.rotation.set(Math.PI / 2, 0, 0.6); tip.position.set(0.05 - i * 0.004, y, -0.026); H.add(tip);
      const back = capsule(r, 0.02, glove); back.rotation.set(0, 0, 1.2); back.position.set(0.046 - i * 0.004, y, 0.018); H.add(back);
    });
    const idx1 = capsule(0.0092, 0.03, glove); idx1.rotation.set(0.15, 0, Math.PI / 2 - 0.1); idx1.position.set(0.058, 0.08, -0.016); H.add(idx1);
    const idx2 = capsule(0.0088, 0.016, glove); idx2.rotation.set(0.5, 0, 0.4); idx2.position.set(0.08, 0.072, -0.012); H.add(idx2);
    const th1 = capsule(0.011, 0.028, glove); th1.rotation.set(0, 0.25, Math.PI / 2 - 0.25); th1.position.set(0.012, 0.075, -0.022); H.add(th1);
    const th2 = capsule(0.0102, 0.02, glove); th2.rotation.set(0, 0.15, Math.PI / 2); th2.position.set(0.045, 0.084, -0.024); H.add(th2);
    const A = new THREE.Group(); A.position.set(-0.015, 0.03, 0.012); A.rotation.set(0, 0.45, 0); H.add(A);
    const at = (m, x, y) => { m.position.set(x, y, 0); A.add(m); return m; };
    const wrist = capsule(0.026, 0.04, glove); wrist.rotation.z = 1.15; at(wrist, -0.04, -0.03);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.035, 0.03, 24), knuckle); cuff.rotation.z = 1.15; at(cuff, -0.073, -0.048);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.36, 24), sleeve); arm.rotation.z = 1.15; at(arm, -0.24, -0.125);
  }

  // ---------------- RIFLE ----------------
  buildRifle() {
    const { steel, anod, polymer, grip, black, bolt, glass, reddot, glove, knuckle, sleeve } = this.m;
    const R = new THREE.Group(); R.rotation.y = Math.PI / 2; this.model.add(R);
    const dy = -0.125; // grip/trigger shifted below the receiver
    const trigger = this.addGripParts(R, dy, polymer, grip, black, 0.026);

    // lower receiver + magwell
    R.add(new THREE.Mesh(extrude(poly([[-0.03, -0.005], [0.205, -0.005], [0.205, -0.03], [0.19, -0.05], [0.125, -0.05], [0.11, -0.04], [0.0, -0.04], [-0.03, -0.025]]), 0.026, 0.0025, 3), anod));
    // upper receiver
    R.add(new THREE.Mesh(extrude(rrectShape(-0.035, -0.006, 0.235, 0.042, 0.004), 0.029, 0.0025, 3), anod));
    // top picatinny rail
    R.add(new THREE.Mesh(extrude(rrectShape(-0.035, 0.042, 0.53, 0.05, 0.001), 0.021, 0.001, 1), anod));
    for (let i = 0; i < 52; i++) box(0.0035, 0.0045, 0.022, black, -0.03 + i * 0.0108, 0.049, 0, R);
    // handguard (free-float, with M-LOK slots)
    R.add(new THREE.Mesh(extrude(rrectShape(0.235, -0.014, 0.535, 0.043, 0.012), 0.044, 0.003, 4), anod));
    for (let i = 0; i < 5; i++) for (const z of [-0.0236, 0.0236]) {
      box(0.032, 0.008, 0.002, black, 0.27 + i * 0.052, 0.02, z, R);
      box(0.032, 0.008, 0.002, black, 0.27 + i * 0.052, 0.0, z, R);
    }
    // barrel + gas block + muzzle brake
    cyl(0.0085, 0.0085, 0.2, steel, 0.62, 0.016, 0, R);
    cyl(0.013, 0.013, 0.055, steel, 0.745, 0.016, 0, R);
    for (let i = 0; i < 3; i++) for (const z of [-0.0125, 0.0125]) box(0.006, 0.01, 0.003, black, 0.73 + i * 0.011, 0.016, z, R);
    cyl(0.006, 0.006, 0.004, black, 0.774, 0.016, 0, R);
    // folding front sight
    R.add(new THREE.Mesh(extrude(poly([[0.49, 0.05], [0.522, 0.05], [0.516, 0.078], [0.498, 0.078]]), 0.012, 0.001, 1), anod));
    // charging handle, forward assist, dust cover / ejection port, bolt carrier
    box(0.012, 0.01, 0.042, anod, -0.035, 0.034, 0, R);
    cyl(0.006, 0.006, 0.02, anod, 0.02, 0.028, 0.019, R).rotation.set(0, 0.6, Math.PI / 2);
    box(0.07, 0.022, 0.003, black, 0.115, 0.017, 0.0148, R);
    const carrier = new THREE.Group(); R.add(carrier);
    box(0.062, 0.018, 0.002, bolt, 0.115, 0.017, 0.0152, carrier);
    // magazine (curved)
    const mag = new THREE.Shape();
    mag.moveTo(0.128, -0.045); mag.lineTo(0.188, -0.045); mag.quadraticCurveTo(0.2, -0.13, 0.222, -0.2);
    mag.lineTo(0.166, -0.212); mag.quadraticCurveTo(0.146, -0.13, 0.128, -0.045);
    R.add(new THREE.Mesh(extrude(mag, 0.022, 0.002, 3), polymer));
    R.add(new THREE.Mesh(extrude(poly([[0.162, -0.212], [0.226, -0.2], [0.229, -0.21], [0.164, -0.223]]), 0.026, 0.0015, 2), polymer));
    // buffer tube + stock
    cyl(0.016, 0.016, 0.2, anod, -0.13, 0.02, 0, R);
    R.add(new THREE.Mesh(extrude(poly([[-0.33, -0.06], [-0.27, -0.06], [-0.14, 0.0], [-0.14, 0.045], [-0.33, 0.05]]), 0.036, 0.004, 3), polymer));
    // red-dot sight on the rail
    box(0.05, 0.012, 0.02, anod, 0.09, 0.056, 0, R);
    cyl(0.019, 0.019, 0.075, anod, 0.09, 0.08, 0, R, 32);
    const lensF = new THREE.Mesh(new THREE.CircleGeometry(0.016, 32), glass); lensF.position.set(0.128, 0.08, 0); lensF.rotation.y = Math.PI / 2; R.add(lensF);
    const lensB = lensF.clone(); lensB.position.x = 0.052; lensB.rotation.y = -Math.PI / 2; R.add(lensB);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0016, 16), reddot); dot.position.set(0.0525, 0.08, 0); dot.rotation.y = -Math.PI / 2; R.add(dot);
    box(0.02, 0.012, 0.012, anod, 0.09, 0.1, 0, R);
    cyl(0.009, 0.009, 0.014, anod, 0.09, 0.08, 0.021, R).rotation.set(Math.PI / 2, 0, 0);

    // right hand on the pistol grip
    this.addRightHand(R, dy);
    // left (support) hand under the handguard
    const L = new THREE.Group(); L.position.set(0.4, 0.01, 0); R.add(L);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), glove);
    palm.scale.set(0.05, 0.026, 0.034); palm.position.set(0, -0.032, -0.006); L.add(palm);
    for (let i = 0; i < 4; i++) { // fingers curl up the far (right) side
      const r = 0.0095 - (i === 3 ? 0.0015 : 0);
      const f = capsule(r, 0.032, glove); f.rotation.x = 0.35; f.position.set(0.03 - i * 0.02, 0.0, 0.03); L.add(f);
      const tip = capsule(r * 0.95, 0.01, glove); tip.rotation.x = 1.1; tip.position.set(0.03 - i * 0.02, 0.027, 0.022); L.add(tip);
    }
    const th = capsule(0.011, 0.036, glove); th.rotation.set(0, -0.4, Math.PI / 2); th.position.set(0.025, 0.012, -0.03); L.add(th);
    const kl = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), knuckle); kl.scale.set(0.035, 0.01, 0.016); kl.position.set(0, -0.052, -0.01); L.add(kl);
    const LA = new THREE.Group(); LA.position.set(-0.02, -0.04, -0.01); LA.quaternion.setFromUnitVectors(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(-0.7, -0.55, -0.45).normalize()); L.add(LA);
    const lw = capsule(0.026, 0.05, glove); lw.rotation.z = Math.PI / 2; lw.position.set(-0.03, 0, 0); LA.add(lw);
    const lc = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.035, 0.03, 24), knuckle); lc.rotation.z = Math.PI / 2; lc.position.set(-0.07, 0, 0); LA.add(lc);
    const la = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.052, 0.4, 24), sleeve); la.rotation.z = Math.PI / 2; la.position.set(-0.28, 0, 0); LA.add(la);

    return { root: R, slide: carrier, trigger, travel: 0.03, muzzle: new THREE.Vector3(0.79, 0.016, 0), port: new THREE.Vector3(0.12, 0.02, 0.02),
      kick: 0.55, flashScale: 0.14 };
  }

  buildFlash() {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 2, 64, 64, 62);
    grd.addColorStop(0, 'rgba(255,255,235,1)'); grd.addColorStop(0.2, 'rgba(255,220,120,.95)');
    grd.addColorStop(0.5, 'rgba(255,130,30,.5)'); grd.addColorStop(1, 'rgba(255,80,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 7; i++) {
      g.save(); g.translate(64, 64); g.rotate(i / 7 * Math.PI * 2);
      const sg = g.createLinearGradient(0, 0, 60, 0); sg.addColorStop(0, 'rgba(255,240,180,.9)'); sg.addColorStop(1, 'rgba(255,120,0,0)');
      g.fillStyle = sg; g.beginPath(); g.moveTo(0, -4); g.lineTo(60, 0); g.lineTo(0, 4); g.fill(); g.restore();
    }
    const tex = new THREE.CanvasTexture(c);
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.flash.visible = false; this.scene.add(this.flash);
  }

  select(name, instant = false) {
    if (instant) { this.apply(name); return; }
    this.pending = name; this.switchT = 0;
  }
  apply(name) {
    this.name = name; this.w = this.weapons[name];
    for (const [k, w] of Object.entries(this.weapons)) w.root.visible = k === name;
    this.layout();
  }

  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.portrait = h > w; this.layout(); }
  layout() {
    if (!this.name) return;
    const q = new URLSearchParams(location.search), n = (k, d) => (q.has(k) ? parseFloat(q.get(k)) : d);
    const p = POSES[this.name][this.portrait ? 'portrait' : 'landscape'];
    this.rig.position.set(n('px', p[0]), n('py', p[1]), n('pz', p[2]));
    this.rig.rotation.set(n('rx', p[3]), n('ry', p[4]), n('rz', p[5]));
  }

  // dx, dy: phone rotation since last frame (radians) for weapon lag
  addSway(dx, dy) { this.swayT.x += dx; this.swayT.y += dy; }

  fire() {
    const w = this.w;
    this.kickV += 9 * w.kick; this.slideBack = 1; this.flashT = 0.05;
    this.flash.material.rotation = Math.random() * Math.PI;
    this.flash.scale.setScalar(w.flashScale * (0.85 + Math.random() * 0.4));
    const m = new THREE.Mesh(this.shellGeo[this.name], this.shellMat);
    const p = w.port.clone(); w.root.localToWorld(p); m.position.copy(p);
    m.rotation.set(Math.random() * 3, 0, Math.PI / 2); this.scene.add(m);
    this.shells.push({ m, v: new THREE.Vector3(0.55 + Math.random() * 0.2, 0.75 + Math.random() * 0.2, 0.1), spin: new THREE.Vector3(14, 3, 20), life: 0.9 });
  }

  startReload(dur) { this.reloadT = 0; this.reloadDur = dur; }

  update(dt) {
    this.t += dt;
    const w = this.w;
    const k = 220, d = 22;
    this.kickV += (-k * this.kick - d * this.kickV) * dt; this.kick += this.kickV * dt;
    this.slideBack = Math.max(0, this.slideBack - dt * 14);
    w.slide.position.x = -w.travel * Math.min(1, this.slideBack * 1.4);
    // weapon lag: sway follows phone rotation, then springs back
    this.sway.x += (this.swayT.x - this.sway.x) * Math.min(1, dt * 10); this.swayT.x *= Math.pow(0.02, dt);
    this.sway.y += (this.swayT.y - this.sway.y) * Math.min(1, dt * 10); this.swayT.y *= Math.pow(0.02, dt);
    const sx = Math.sin(this.t * 1.3) * 0.0025 - Math.max(-0.03, Math.min(0.03, this.sway.x * 0.25));
    const sy = Math.sin(this.t * 2.1) * 0.0018 + Math.max(-0.03, Math.min(0.03, this.sway.y * 0.25)) - Math.abs(Math.sin(this.bob)) * 0.008;
    let rx = this.kick * 0.035 * (this.name === 'rifle' ? 0.6 : 1), pz = this.kick * 0.006 * (this.name === 'rifle' ? 2.2 : 1), rr = 0, py = 0;
    if (this.reloadT >= 0) {
      this.reloadT += dt; const u = this.reloadT / this.reloadDur, e = Math.sin(Math.min(1, u) * Math.PI);
      rr = e * 0.7; py = -e * 0.06; rx += e * 0.25;
      if (u >= 1) this.reloadT = -1;
    }
    if (this.switchT >= 0) { // lower, swap, raise
      this.switchT += dt; const u = this.switchT / 0.45;
      if (u >= 0.5 && this.pending) { this.apply(this.pending); this.pending = null; }
      py -= Math.sin(Math.min(1, u) * Math.PI) * 0.2; if (u >= 1) this.switchT = -1;
    }
    this.model.position.set(sx, sy + py, pz);
    this.model.rotation.set(rx, -this.sway.x * 0.3, rr - this.sway.x * 0.2);
    w.trigger.rotation.z = this.slideBack > 0.5 ? -0.08 : 0;

    const muz = w.muzzle.clone(); w.root.localToWorld(muz);
    if (this.flashT > 0) {
      this.flashT -= dt; this.flash.visible = true; this.flash.position.copy(muz);
      this.flashLight.position.copy(muz); this.flashLight.intensity = 4;
    } else { this.flash.visible = false; this.flashLight.intensity = 0; }

    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i]; s.life -= dt;
      s.v.y -= 3.2 * dt; s.m.position.addScaledVector(s.v, dt * 0.35);
      s.m.rotation.x += s.spin.x * dt; s.m.rotation.z += s.spin.z * dt;
      if (s.life <= 0) { this.scene.remove(s.m); this.shells.splice(i, 1); }
    }
  }

  render() { this.renderer.render(this.scene, this.camera); }
}
