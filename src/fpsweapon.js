// First-person rifle: skinned arms (glTF, idle + reload clips) holding the procedural PBR weapon from weaponparts.js.
// Arms, rig and animations: "AK47" by kursat_sokmen, CC BY 4.0 (arms rig from the three-fps demo by mohsenheydari, MIT).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { makeMaterials, buildRifle, MUZZLE_Z, LASER, PORT } from './weaponparts.js';

export const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

// [x, y, z, pitch°, yaw°] for the arms rig
const POSE = { portrait: [0.012, -0.03, 0.0, 4, 186], landscape: [0.04, -0.02, 0.0, 5, 185] };
const SCALE = 0.05;
// Bore line of the weapon in rig space: the authoring frame of weaponparts.js is placed here.
const FORWARD = new THREE.Vector3(0.042, 0.0147, 0.999).normalize(), ORIGIN = new THREE.Vector3(-0.62, -0.64, 0);

// Section of the 7 s reload clip that is played, and when its key moments happen (clip seconds).
const RELOAD = { from: 0.2, tactical: 4.0, empty: 5.9, out: 1.15, in: 3.6, rack: 5.25, settle: 0.22 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

class Spring { // damped spring, sub-stepped so it feels the same at 30 and 120 fps
  constructor(k, d) { this.k = k; this.d = d; this.x = 0; this.v = 0; }
  step(dt) {
    const n = Math.ceil(dt / 0.005), h = dt / n;
    for (let i = 0; i < n; i++) { this.v += (-this.k * this.x - this.d * this.v) * h; this.x += this.v * h; }
    return this.x;
  }
}

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Outdoor-style lighting for reflections: bright sky, dark ground, a warm sun panel and long strips that
// draw clean highlights along the barrel and rails.
function makeEnvironment(renderer) {
  const s = new THREE.Scene(), geo = new THREE.SphereGeometry(10, 24, 16), p = geo.attributes.position, col = new Float32Array(p.count * 3);
  const ground = new THREE.Color(0.1, 0.096, 0.09), horizon = new THREE.Color(0.7, 0.7, 0.68), sky = new THREE.Color(0.82, 0.93, 1.1), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / 10; c.copy(horizon).lerp(y > 0 ? sky : ground, Math.min(1, Math.abs(y) * (y > 0 ? 1.6 : 4))); c.toArray(col, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  s.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const panel = (r, g, b, w, h, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  panel(16, 13, 9, 3, 3, -4, 6, 2); panel(6, 6.2, 6.5, 1, 9, 6, 3.5, -1); panel(4, 4.4, 5, 7, 1, 0, 5, -6); panel(2.6, 2.4, 2.2, 1, 8, -7, 1, -1);
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromScene(s, 0.02).texture; pm.dispose();
  s.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return env;
}

export class FPSWeapon {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.01, 50);
    this.scene.add(this.camera);
    this.scene.environment = makeEnvironment(renderer);
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    const key = new THREE.DirectionalLight(0xfff1de, 2.6); key.position.set(-0.55, 1.1, 0.15); key.target.position.set(0, -0.06, -0.2);
    key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.0012; key.shadow.radius = 2;
    Object.assign(key.shadow.camera, { left: -0.26, right: 0.26, top: 0.26, bottom: -0.26, near: 0.6, far: 1.7 });
    this.scene.add(key, key.target);
    const rim = new THREE.DirectionalLight(0xdbe6ff, 0.8); rim.position.set(1, 0.5, -0.8); this.scene.add(rim);
    this.flashLight = new THREE.PointLight(0xffa850, 0, 2, 2); this.camera.add(this.flashLight);

    this.holder = new THREE.Group(); this.camera.add(this.holder);
    this.t = 0; this.flashT = 0; this.switchT = -1; this.boltT = 1; this.trig = 0; this.calm = 1; this.reloadT = -1;
    this.kick = new Spring(460, 27); this.twist = new Spring(300, 20); this.drift = new Spring(300, 22);
    this.sway = { x: 0, y: 0 }; this.swayT = { x: 0, y: 0 };
    this.tmp = new THREE.Vector3(); this.tmp2 = new THREE.Vector3(); this.tmp3 = new THREE.Vector3(); this.basis = new THREE.Matrix4();
    this.buildEffects();
  }

  async load(url) {
    const gltf = await loader.loadAsync(url);
    const m = gltf.scene;
    m.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.receiveShadow = true; /* no castShadow: a second skinned pass is not worth it on phones */ o.material.envMapIntensity = 0.55; o.material.metalness = 0; o.material.roughness = 0.82; } });

    // hang each weapon group on its bone, using the rest pose
    const rifle = buildRifle(makeMaterials(this.renderer.capabilities.getMaxAnisotropy())); this.dot = rifle.dot;
    const x = new THREE.Vector3(0, 1, 0).cross(FORWARD).normalize(), y = FORWARD.clone().cross(x);
    const frame = new THREE.Matrix4().makeBasis(x, y, FORWARD).setPosition(ORIGIN);
    m.updateMatrixWorld(true);
    this.parts = {};
    for (const [name, group] of Object.entries(rifle.groups)) {
      const bone = m.getObjectByName(name); if (!bone) throw new Error('Weapon bone missing: ' + name);
      const mount = new THREE.Group(); mount.applyMatrix4(bone.matrixWorld.clone().invert().multiply(frame));
      mount.add(group); bone.add(mount); this.parts[name] = group;
    }
    const mark = (p) => { const o = new THREE.Object3D(); o.position.set(...p); this.parts.gun.add(o); return o; };
    this.muzzle = mark([0, 0, MUZZLE_Z]); this.port = mark(PORT); this.laser = mark(LASER);
    this.muzzle.add(this.flash);

    m.scale.setScalar(SCALE); this.model = m; this.holder.add(m);
    this.mixer = new THREE.AnimationMixer(m);
    const clip = (n) => gltf.animations.find((a) => a.name === n);
    this.idle = this.mixer.clipAction(clip('idle')); this.idle.play();
    this.reloadA = this.mixer.clipAction(clip('reload_empty')); this.reloadA.setLoop(THREE.LoopOnce); this.reloadA.clampWhenFinished = true;
    this.layout(); this.prewarm();
    return this;
  }

  // Upload textures and compile every shader now, so the first shot does not stutter.
  prewarm() {
    const r = this.renderer;
    this.scene.traverse((o) => { const m = o.material; if (m) for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k]) r.initTexture(m[k]); });
    r.compile(this.scene, this.camera);
  }

  // ---------- effects: flash, tracer, smoke, brass (all pooled, nothing is allocated while firing) ----------
  buildEffects() {
    const add = { blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false };
    // star seen from behind the muzzle: hot core + uneven gas jets through the four prongs
    const star = canvasTexture(256, 256, (g) => {
      g.translate(128, 128); g.globalCompositeOperation = 'lighter';
      const glow = g.createRadialGradient(0, 0, 2, 0, 0, 120);
      for (const [o, c] of [[0, 'rgba(255,252,235,1)'], [0.12, 'rgba(255,226,150,.9)'], [0.32, 'rgba(255,140,45,.32)'], [1, 'rgba(255,70,0,0)']]) glow.addColorStop(o, c);
      g.fillStyle = glow; g.fillRect(-128, -128, 256, 256);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) {
        const len = (j ? 60 : 118) + Math.random() * 28 - 24, w = j ? 5 : 12;
        g.save(); g.rotate(i * Math.PI / 2 + (j ? (Math.random() - 0.5) * 0.8 : (Math.random() - 0.5) * 0.12));
        const l = g.createLinearGradient(0, 0, len, 0); l.addColorStop(0, 'rgba(255,240,200,.75)'); l.addColorStop(0.45, 'rgba(255,170,70,.4)'); l.addColorStop(1, 'rgba(255,90,10,0)');
        g.fillStyle = l; g.beginPath(); g.moveTo(0, -w * 0.4); g.quadraticCurveTo(len * 0.35, -w, len, 0); g.quadraticCurveTo(len * 0.35, w, 0, w * 0.4); g.fill(); g.restore();
      }
    });
    // side view of the gas plume, root on the left
    const plume = canvasTexture(256, 128, (g, w, h) => {
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 26; i++) {
        const u = Math.pow(Math.random(), 1.5), r = 9 + 24 * Math.sin(Math.PI * (0.15 + u * 0.75)), x = 14 + u * 185, y = h / 2 + (Math.random() - 0.5) * 26 * u;
        const c = g.createRadialGradient(x, y, 0, x, y, r); c.addColorStop(0, `rgba(255,${225 - u * 110 | 0},${150 - u * 130 | 0},${0.42 - u * 0.24})`); c.addColorStop(1, 'rgba(255,80,0,0)');
        g.fillStyle = c; g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    });
    const smoke = canvasTexture(128, 128, (g) => {
      for (let i = 0; i < 22; i++) {
        const a = Math.random() * 7, d = Math.random() * 30, r = 14 + Math.random() * 18, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d;
        const c = g.createRadialGradient(x, y, 0, x, y, r); c.addColorStop(0, 'rgba(215,215,212,.16)'); c.addColorStop(1, 'rgba(200,200,200,0)'); g.fillStyle = c; g.fillRect(0, 0, 128, 128);
      }
    });
    const beam = canvasTexture(64, 32, (g, w, h) => {
      const c = g.createLinearGradient(0, 0, 0, h);
      for (const [o, k] of [[0, 'rgba(255,20,0,0)'], [0.3, 'rgba(255,40,20,.5)'], [0.42, 'rgba(255,120,80,1)'], [0.5, 'rgba(255,245,235,1)'], [0.58, 'rgba(255,120,80,1)'], [0.7, 'rgba(255,40,20,.5)'], [1, 'rgba(255,20,0,0)']]) c.addColorStop(o, k);
      g.fillStyle = c; g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'destination-in'; const e = g.createLinearGradient(0, 0, w, 0); e.addColorStop(0, 'rgba(0,0,0,1)'); e.addColorStop(0.5, 'rgba(0,0,0,.9)'); e.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = e; g.fillRect(0, 0, w, h);
    });

    this.flash = new THREE.Group(); this.flash.visible = false; // lives on the muzzle, in weapon units
    this.star = new THREE.Sprite(new THREE.SpriteMaterial({ map: star, ...add })); this.star.position.z = 0.05; this.star.renderOrder = 10;
    this.plumeMat = new THREE.MeshBasicMaterial({ map: plume, side: THREE.DoubleSide, ...add });
    const pg = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0).rotateY(-Math.PI / 2);
    this.plumes = [0, 1].map((i) => { const m = new THREE.Mesh(pg, this.plumeMat); m.rotation.z = i * Math.PI / 2 + 0.6; m.renderOrder = 9; m.frustumCulled = false; this.flash.add(m); return m; });
    this.flash.add(this.star);

    this.tracer = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: beam, side: THREE.DoubleSide, ...add }));
    this.tracer.visible = false; this.tracer.matrixAutoUpdate = false; this.tracer.frustumCulled = false; this.tracer.renderOrder = 8; this.tracerT = 1; this.scene.add(this.tracer);
    const glint = canvasTexture(64, 64, (g) => { const c = g.createRadialGradient(32, 32, 0, 32, 32, 32); c.addColorStop(0, 'rgba(255,240,230,1)'); c.addColorStop(0.2, 'rgba(255,70,40,.8)'); c.addColorStop(1, 'rgba(255,20,0,0)'); g.fillStyle = c; g.fillRect(0, 0, 64, 64); });
    this.glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: glint, ...add })); this.glint.position.set(0, 0, -14); this.glint.visible = false; this.glint.renderOrder = 8; this.scene.add(this.glint); // where the pulse lands

    this.smokes = Array.from({ length: 8 }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smoke, transparent: true, depthWrite: false, opacity: 0 })); s.visible = false; s.renderOrder = 7; this.scene.add(s);
      return { s, v: new THREE.Vector3(), life: 0 };
    });
    const shellGeo = new THREE.LatheGeometry([[0.0001, 0], [0.0034, 0], [0.0034, 0.0012], [0.0028, 0.0018], [0.0033, 0.0026], [0.003, 0.0205], [0.0021, 0.024], [0.0021, 0.027], [0.0015, 0.027], [0.0015, 0.02]].map((p) => new THREE.Vector2(...p)), 12).translate(0, -0.013, 0).scale(0.62, 0.62, 0.62);
    const shellMat = new THREE.MeshStandardMaterial({ color: 0xc9a04a, metalness: 1, roughness: 0.25, side: THREE.DoubleSide });
    this.shells = Array.from({ length: 10 }, () => { const m = new THREE.Mesh(shellGeo, shellMat); m.visible = false; this.scene.add(m); return { m, v: new THREE.Vector3(), life: 0 }; });
    this.nextShell = 0; this.nextSmoke = 0;
  }

  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.portrait = h > w; this.layout(); }
  layout() {
    if (!this.model) return;
    const q = new URLSearchParams(location.search), n = (k, d) => (q.has(k) ? parseFloat(q.get(k)) : d);
    const p = POSE[this.portrait ? 'portrait' : 'landscape'];
    this.base = { x: n('px', p[0]), y: n('py', p[1]), z: n('pz', p[2]) };
    this.model.rotation.set(THREE.MathUtils.degToRad(n('rx', p[3])), THREE.MathUtils.degToRad(n('ry', p[4])), 0);
  }

  addSway(dx, dy) { this.swayT.x += dx; this.swayT.y += dy; }

  fire() {
    // sharp impulse back and up, plus a little random twist so bursts never look mechanical
    this.kick.v = Math.min(this.kick.v + 40, 48); this.twist.v += (Math.random() - 0.35) * 22; this.drift.v += (Math.random() - 0.5) * 24;
    this.boltT = 0; this.trig = 1; this.calm = 0; this.flashT = this.flashDur = 0.05; this.tracerT = 0;

    const k = 0.85 + Math.random() * 0.4;
    this.star.material.rotation = Math.PI / 4 + (Math.random() - 0.5) * 0.5 + Math.floor(Math.random() * 4) * Math.PI / 2; this.star.scale.setScalar(2.1 * k);
    const len = 2.1 * (0.8 + Math.random() * 0.5); for (const p of this.plumes) p.scale.set(1.0 * k, 1.0 * k, len);

    const sh = this.shells[this.nextShell++ % this.shells.length]; sh.m.visible = true; sh.life = 0.75;
    this.port.getWorldPosition(sh.m.position); sh.m.rotation.set(Math.PI / 2, 0, Math.random() * 0.5);
    sh.v.set(0.5 + Math.random() * 0.2, 0.42 + Math.random() * 0.16, 0.1 + Math.random() * 0.1);
    const sm = this.smokes[this.nextSmoke++ % this.smokes.length]; sm.s.visible = true; sm.life = 1; sm.s.material.rotation = Math.random() * 6;
    this.muzzle.getWorldPosition(sm.s.position); sm.v.set((Math.random() - 0.3) * 0.05, 0.05 + Math.random() * 0.04, -0.12);
  }

  // Plays the reload in `dur` seconds and returns when its sounds should land. The bolt is only racked on an empty gun.
  startReload(dur, empty = true) {
    const R = RELOAD, end = empty ? R.empty : R.tactical, rate = (end - R.from) / (dur - R.settle);
    this.reloadEnd = end; this.reloadT = 0; this.reloadDur = dur;
    this.reloadA.stop(); this.reloadA.reset(); this.reloadA.time = R.from; this.reloadA.timeScale = rate;
    this.idle.crossFadeTo(this.reloadA.play(), 0.12, false);
    const at = (t) => (t - R.from) / rate;
    return { out: at(R.out), in: at(R.in), rack: empty ? at(R.rack) : null };
  }

  update(dt) {
    if (!this.model) return;
    this.t += dt;
    if (this.reloadT >= 0) {
      this.reloadT += dt;
      if (this.reloadA.time >= this.reloadEnd || this.reloadT > this.reloadDur) { this.reloadT = -1; this.idle.reset().play(); this.reloadA.crossFadeTo(this.idle, RELOAD.settle, false); }
    }
    this.mixer.update(dt);

    // bolt: slams back in ~25 ms and returns in ~45 ms; trigger follows the shot
    this.boltT = Math.min(1, this.boltT + dt / 0.075); const b = this.boltT;
    this.parts.slider.position.z = -0.95 * (b < 0.35 ? b / 0.35 : (1 - b) / 0.65);
    this.trig = Math.max(0, this.trig - dt * 9); this.parts.trigger.position.z = -0.05 * Math.min(1, this.trig * 2);

    const ease = Math.min(1, dt * 10), fade = Math.pow(0.02, dt);
    this.sway.x += (this.swayT.x - this.sway.x) * ease; this.swayT.x *= fade;
    this.sway.y += (this.swayT.y - this.sway.y) * ease; this.swayT.y *= fade;
    const swX = clamp(this.sway.x * 0.15, -0.02, 0.02), swY = clamp(this.sway.y * 0.15, -0.02, 0.02);
    let dropY = 0;
    if (this.switchT >= 0) { this.switchT += dt; dropY = -Math.sin(Math.min(1, this.switchT / 0.45) * Math.PI) * 0.15; if (this.switchT > 0.45) this.switchT = -1; }

    // breathing: one slow chest cycle (~4 s) with a smaller hand tremor on top; steadies while firing
    this.calm = Math.min(1, this.calm + dt * 0.9);
    const w = this.t * 1.55, br = Math.sin(w) + 0.25 * Math.sin(w * 2 + 0.6), side = Math.sin(w * 0.5 + 0.8), tr = Math.sin(this.t * 7.3) * Math.sin(this.t * 3.1), a = 0.25 + 0.75 * this.calm;
    const k = clamp(this.kick.step(dt), -0.4, 1.7), tw = this.twist.step(dt), dr = this.drift.step(dt);
    this.holder.position.set(this.base.x + side * 0.0013 * a - swX + dr * 0.0012, this.base.y + br * 0.0017 * a + swY + dropY - k * 0.0012, this.base.z + k * 0.017);
    this.holder.rotation.set(k * 0.024 + br * 0.0028 * a + tr * 0.0005, -clamp(this.sway.x * 0.2, -0.12, 0.12) + side * 0.002 * a + dr * 0.006, -clamp(this.sway.x * 0.15, -0.1, 0.1) + side * 0.0025 * a + tw * 0.022);
    this.dot.position.x = clamp(this.sway.x * 0.5 + side * 0.012 * a + dr * 0.03, -0.1, 0.1); this.dot.position.y = 0.72 + clamp(br * 0.01 * a - k * 0.05, -0.1, 0.1);
    this.holder.updateMatrixWorld(true);

    if (this.flashT > 0) {
      const f = clamp(this.flashT / this.flashDur, 0, 1); this.flashT -= dt; this.flash.visible = true;
      this.star.material.opacity = 0.35 + 0.65 * f; this.plumeMat.opacity = f * 0.9;
      this.flashLight.position.copy(this.camera.worldToLocal(this.muzzle.getWorldPosition(this.tmp))); this.flashLight.intensity = 0.8 * f;
    } else { this.flash.visible = false; this.flashLight.intensity = 0; }
    this.updateTracer(dt);

    for (const s of this.smokes) if (s.life > 0) {
      s.life -= dt * 2.1; s.s.position.addScaledVector(s.v, dt); s.v.multiplyScalar(Math.pow(0.12, dt));
      const u = 1 - s.life; s.s.scale.setScalar(0.03 + u * 0.12); s.s.material.opacity = 0.42 * Math.min(1, u * 8) * Math.max(0, s.life); s.s.visible = s.life > 0;
    }
    for (const s of this.shells) if (s.life > 0) {
      s.life -= dt; s.v.y -= 2.2 * dt; s.m.position.addScaledVector(s.v, dt); s.m.rotation.x += 17 * dt; s.m.rotation.z += 26 * dt; s.m.visible = s.life > 0;
    }
  }

  // Laser pulse from the emitter to the point under the crosshair.
  updateTracer(dt) {
    if (this.tracerT >= 1) { this.tracer.visible = this.glint.visible = false; return; }
    const u = this.tracerT; this.tracerT += dt / 0.12;
    const a = this.laser.getWorldPosition(this.tmp), dir = this.tmp2.set(0, 0, -14).sub(a), L = dir.length(); dir.divideScalar(L);
    const s0 = u * u * L * 0.5, s1 = Math.min(L, L * (0.35 + u * 1.6)), mid = a.addScaledVector(dir, (s0 + s1) / 2);
    const up = this.tmp3.crossVectors(dir, mid).normalize().multiplyScalar(0.014 * (1 - u * 0.4)); // faces the camera (at the origin)
    this.tracer.matrix.makeBasis(dir.clone().multiplyScalar(s1 - s0), up, dir.clone().cross(up)).setPosition(mid);
    this.tracer.matrixWorldNeedsUpdate = true; this.tracer.material.opacity = 1 - u; this.tracer.visible = this.glint.visible = true;
    this.glint.material.opacity = (1 - u) * (1 - u); this.glint.scale.setScalar(0.5 + u * 0.5);
  }

  render() { this.renderer.render(this.scene, this.camera); }
}
