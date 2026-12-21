// Zombie mode: mutants spawn around the player in the real world (anchored with the phone's gyroscope),
// walk/run in and attack. Model + animations: Mutant by mixamo.com.
import * as THREE from 'three';
import { clone as skClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { loader } from './fpsweapon.js';

const EYE = 1.5;             // phone height above the ground (m)
const ANIMS = { walk: 'mutant_walking', run: 'mutant_run', punch: 'mutant_punch', die: 'mutant_dying', idle: 'mutant_breathing_idle' };

export class Zombies {
  constructor(renderer, h) {
    this.renderer = renderer; this.h = h;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.05, 200);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(new THREE.HemisphereLight(0xeef2ff, 0x4a4030, 1.4));
    const sun = new THREE.DirectionalLight(0xfff0dd, 1.6); sun.position.set(3, 8, 2); this.scene.add(sun);
    this.list = []; this.ray = new THREE.Raycaster(); this.tmp = new THREE.Vector3();
    this.active = false; this.yaw0 = null;
    // soft contact shadow
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32); grd.addColorStop(0, 'rgba(0,0,0,.55)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    this.shadowMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
    this.shadowGeo = new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2);
  }

  async load(base = './models/') {
    const g = await loader.loadAsync(base + 'mutant.glb');
    this.proto = g.scene;
    const box = new THREE.Box3().setFromObject(this.proto);
    this.protoScale = 1.95 / Math.max(0.01, box.max.y - box.min.y);
    this.protoMinY = box.min.y;
    this.clips = {};
    await Promise.all(Object.entries(ANIMS).map(async ([k, f]) => {
      const a = await loader.loadAsync(base + f + '.glb');
      const clip = a.animations[0];
      // strip root motion (hips forward drift) so the mutant moves only where we move it
      for (const t of clip.tracks) if (/Hips\.position$/.test(t.name)) {
        const v = t.values; for (let i = 0; i < v.length; i += 3) { v[i] = v[0]; v[i + 2] = v[2]; }
      }
      this.clips[k] = clip;
    }));
    this.loaded = true;
  }

  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }

  // ---------- camera from phone orientation ----------
  orient(e) {
    if (e.alpha == null) return;
    const d = Math.PI / 180, so = (screen.orientation?.angle ?? window.orientation ?? 0) * d;
    const euler = new THREE.Euler(e.beta * d, e.alpha * d, -e.gamma * d, 'YXZ');
    const q = new THREE.Quaternion().setFromEuler(euler);
    q.multiply(new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2));
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -so));
    this.devQ = q; this.hasGyro = true;
  }
  updateCamera() {
    if (!this.devQ) return;
    if (this.yaw0 == null) { const e = new THREE.Euler().setFromQuaternion(this.devQ, 'YXZ'); this.yaw0 = e.y; }
    this.camera.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -this.yaw0)).multiply(this.devQ);
  }
  dragLook(dx, dy) { // fallback when there is no gyroscope (desktop)
    if (this.hasGyro) return;
    this.camera.rotation.y -= dx * 0.004;
    this.camera.rotation.x = Math.max(-1.2, Math.min(1.2, this.camera.rotation.x - dy * 0.004));
  }

  // ---------- game flow ----------
  start() {
    for (const z of this.list) this.scene.remove(z.root);
    this.list = []; this.wave = 0; this.kills = 0; this.active = true; this.yaw0 = null;
    this.nextWave();
  }
  stop() { this.active = false; }

  nextWave() {
    this.wave++; this.toSpawn = 3 + this.wave * 2; this.spawnT = 1.5; this.breakT = 0;
    this.h.onWave?.(this.wave);
  }

  spawn() {
    const root = new THREE.Group();
    const m = skClone(this.proto); m.scale.setScalar(this.protoScale); m.position.y = -this.protoMinY * this.protoScale;
    m.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.material = o.material.clone(); } });
    root.add(m);
    const sh = new THREE.Mesh(this.shadowGeo, this.shadowMat); sh.position.y = 0.01; root.add(sh);
    // spawn mostly in front (within ±80° of where the player is looking), 13–20 m away
    const look = this.camera.rotation.clone(); const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const yaw = Math.atan2(-fwd.x, -fwd.z) + (Math.random() - 0.5) * 2 * 1.4, dist = 13 + Math.random() * 7;
    root.position.set(-Math.sin(yaw) * dist, -EYE, -Math.cos(yaw) * dist);
    this.scene.add(root);
    const mixer = new THREE.AnimationMixer(m);
    const act = (k) => mixer.clipAction(this.clips[k]);
    const runner = this.wave >= 2 && Math.random() < Math.min(0.7, 0.15 * this.wave);
    const z = { root, m, mixer, act, hp: 100, state: 'move', runner, speed: runner ? 3.0 + this.wave * 0.1 : 1.0 + this.wave * 0.08,
      atkT: 0.8, dieT: 0, flashT: 0, bones: {} };
    m.traverse((o) => { if (o.isBone) { if (/Head$/.test(o.name)) z.bones.head = o; if (/Hips$/.test(o.name)) z.bones.hips = o; if (/Neck$/.test(o.name)) z.bones.neck = o; } });
    z.cur = act(runner ? 'run' : 'walk'); z.cur.time = Math.random() * 2; z.cur.play();
    this.list.push(z); this.h.onSpawn?.();
  }

  play(z, k, once = false) {
    const a = z.act(k); if (z.cur === a) return;
    a.reset(); if (once) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; }
    a.play(); z.cur.crossFadeTo(a, 0.25, false); z.cur = a;
  }

  // returns {zone, z, point} for whatever is under the crosshair
  aim() {
    this.ray.setFromCamera({ x: 0, y: 0 }, this.camera);
    const r = this.ray.ray; let best = null;
    for (const z of this.list) {
      if (z.state === 'dead' || !z.bones.head) continue;
      const head = z.bones.head.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.08, 0));
      const hips = z.bones.hips.getWorldPosition(new THREE.Vector3());
      const neck = (z.bones.neck || z.bones.head).getWorldPosition(new THREE.Vector3());
      const dist = head.distanceTo(r.origin);
      let zone = null;
      if (r.distanceSqToPoint(head) < 0.16 * 0.16) zone = 'head';
      else if (r.distanceSqToSegment(hips, neck) < 0.27 * 0.27) zone = 'body';
      else { // legs
        const feet = hips.clone(); feet.y = z.root.position.y + 0.1;
        if (r.distanceSqToSegment(feet, hips) < 0.2 * 0.2) zone = 'body';
      }
      if (zone && (!best || dist < best.dist)) best = { zone, z, dist };
    }
    return best;
  }

  damage(z, dmg) {
    z.hp -= dmg; z.flashT = 0.12;
    if (z.hp <= 0 && z.state !== 'dead') {
      z.state = 'dead'; z.dieT = 0; this.play(z, 'die', true); this.kills++; this.h.onKill?.(this.kills);
    } else if (z.state === 'move') {
      z.root.position.addScaledVector(this.tmp.set(-z.root.position.x, 0, -z.root.position.z).normalize(), -0.25); // stagger back
    }
  }

  update(dt) {
    this.updateCamera();
    for (const z of this.list) z.mixer.update(dt);
    if (!this.active || !this.loaded) return;

    // spawning
    if (this.toSpawn > 0) {
      this.spawnT -= dt;
      const alive = this.list.filter((z) => z.state !== 'dead').length;
      if (this.spawnT <= 0 && alive < 3 + this.wave) { this.spawn(); this.toSpawn--; this.spawnT = Math.max(0.8, 2.6 - this.wave * 0.2); }
    } else if (!this.list.some((z) => z.state !== 'dead')) {
      this.breakT += dt; if (this.breakT > 3) this.nextWave();
    }

    for (let i = this.list.length - 1; i >= 0; i--) {
      const z = this.list[i], p = z.root.position;
      const toMe = this.tmp.set(-p.x, 0, -p.z); const d = toMe.length();
      if (z.state !== 'dead') z.root.rotation.y = Math.atan2(toMe.x, toMe.z);
      if (z.flashT > 0) { z.flashT -= dt; z.m.traverse((o) => o.isMesh && o.material.emissive?.setRGB(z.flashT > 0 ? 0.5 : 0, 0, 0)); }
      if (z.state === 'move') {
        if (d > 1.25) p.addScaledVector(toMe.normalize(), Math.min(d - 1.2, z.speed * dt));
        else { z.state = 'attack'; this.play(z, 'punch'); z.atkT = 0.55; }
      } else if (z.state === 'attack') {
        if (d > 1.7) { z.state = 'move'; this.play(z, z.runner ? 'run' : 'walk'); }
        z.atkT -= dt;
        if (z.atkT <= 0) { z.atkT = 1.15; this.h.onPlayerHit?.(8 + this.wave * 2); }
      } else if (z.state === 'dead') {
        z.dieT += dt;
        if (z.dieT > 3) { const s = Math.max(0, 1 - (z.dieT - 3)); z.root.scale.setScalar(Math.max(0.001, s)); }
        if (z.dieT > 4) { this.scene.remove(z.root); this.list.splice(i, 1); }
      }
    }
  }

  // screen-edge arrows for zombies outside the view (drawn on the 2D fx canvas)
  drawArrows(ctx, W, H) {
    for (const z of this.list) {
      if (z.state === 'dead') continue;
      const v = z.root.position.clone(); v.y += 1; v.project(this.camera);
      const behind = v.z > 1;
      if (!behind && Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95) continue;
      let x = v.x, y = -v.y; if (behind) { x = -x; y = -y; }
      const a = Math.atan2(y, x), m = 34;
      const px = W / 2 + Math.cos(a) * (W / 2 - m), py = H / 2 + Math.sin(a) * (H / 2 - m);
      const cx = Math.max(m, Math.min(W - m, px)), cy = Math.max(m + 40, Math.min(H - m - 70, py));
      const close = z.root.position.length() < 5;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
      ctx.fillStyle = close ? 'rgba(255,40,30,.95)' : 'rgba(255,90,60,.75)';
      ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -11); ctx.lineTo(-3, 0); ctx.lineTo(-8, 11); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  render() { this.renderer.render(this.scene, this.camera); }
}
