// Realistic first-person AK-47 with arms (glTF model with idle / fire / reload animations).
// Model: "AK47" by kursat_sokmen, CC BY 4.0 (arms rig from the three-fps demo by mohsenheydari, MIT).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

// [x, y, z, pitch°, yaw°] for the arms rig
const POSE = { portrait: [0.012, -0.03, 0.0, 4, 186], landscape: [0.04, -0.02, 0.0, 5, 185] };

export class FPSWeapon {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.01, 50);
    this.scene.add(this.camera);
    const pm = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    const key = new THREE.DirectionalLight(0xfff4e6, 2.2); key.position.set(-1, 2, 1); this.scene.add(key);
    this.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3428, 0.9));
    this.flashLight = new THREE.PointLight(0xffb060, 0, 2, 2); this.camera.add(this.flashLight);

    this.holder = new THREE.Group(); this.camera.add(this.holder);
    this.kick = 0; this.kickV = 0; this.t = 0; this.flashT = 0; this.switchT = -1;
    this.sway = { x: 0, y: 0 }; this.swayT = { x: 0, y: 0 };
    this.shells = [];
    this.shellGeo = new THREE.CylinderGeometry(0.0048, 0.0055, 0.039, 10);
    this.shellMat = new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 1, roughness: 0.28 });
    this.buildFlash();
  }

  async load(url) {
    const gltf = await loader.loadAsync(url);
    const m = gltf.scene; this.model = m;
    m.scale.setScalar(0.05);
    m.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; if (o.material) o.material.envMapIntensity = 0.8; } });
    this.holder.add(m);
    this.mixer = new THREE.AnimationMixer(m);
    const clip = (n) => gltf.animations.find((a) => a.name === n);
    this.idle = this.mixer.clipAction(clip('idle')); this.idle.play();
    this.fireA = this.mixer.clipAction(clip('fire')); this.fireA.setLoop(THREE.LoopOnce); this.fireA.clampWhenFinished = false;
    this.reloadA = this.mixer.clipAction(clip('reload_empty')); this.reloadA.setLoop(THREE.LoopOnce); this.reloadA.clampWhenFinished = true;
    this.mixer.addEventListener('finished', (e) => { if (e.action === this.reloadA) { this.reloadA.stop(); this.idle.reset().fadeIn(0.1).play(); } });
    // muzzle + ejection port in model space (model is ~20x real size before the 0.05 scale)
    this.muzzle = new THREE.Object3D(); this.muzzle.position.set(-0.3, -0.5, 8.3); m.add(this.muzzle);
    this.port = new THREE.Object3D(); this.port.position.set(0.3, 0.2, 2.6); m.add(this.port);
    this.layout();
    return this;
  }

  buildFlash() {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 2, 64, 64, 62);
    grd.addColorStop(0, 'rgba(255,255,235,1)'); grd.addColorStop(0.2, 'rgba(255,220,120,.95)');
    grd.addColorStop(0.5, 'rgba(255,130,30,.5)'); grd.addColorStop(1, 'rgba(255,80,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128); g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 7; i++) {
      g.save(); g.translate(64, 64); g.rotate(i / 7 * Math.PI * 2);
      const sg = g.createLinearGradient(0, 0, 60, 0); sg.addColorStop(0, 'rgba(255,240,180,.9)'); sg.addColorStop(1, 'rgba(255,120,0,0)');
      g.fillStyle = sg; g.beginPath(); g.moveTo(0, -4); g.lineTo(60, 0); g.lineTo(0, 4); g.fill(); g.restore();
    }
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true }));
    this.flash.visible = false; this.flash.renderOrder = 10; this.scene.add(this.flash);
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
    this.kickV += 6; this.flashT = 0.045;
    this.fireA.reset().setEffectiveWeight(1).play();
    this.flash.material.rotation = Math.random() * Math.PI;
    this.flash.scale.setScalar(0.12 * (0.85 + Math.random() * 0.4));
    const s = new THREE.Mesh(this.shellGeo, this.shellMat);
    this.port.getWorldPosition(s.position); s.rotation.set(Math.random() * 3, 0, Math.PI / 2); this.scene.add(s);
    this.shells.push({ m: s, v: new THREE.Vector3(0.9 + Math.random() * 0.3, 0.8 + Math.random() * 0.3, 0.15), life: 0.8 });
  }

  startReload(dur) {
    this.idle.fadeOut(0.1);
    this.reloadA.reset(); this.reloadA.timeScale = this.reloadA.getClip().duration / dur; this.reloadA.play();
  }

  update(dt) {
    if (!this.model) return;
    this.t += dt;
    this.mixer.update(dt);
    const k = 260, d = 24;
    this.kickV += (-k * this.kick - d * this.kickV) * dt; this.kick += this.kickV * dt;
    this.sway.x += (this.swayT.x - this.sway.x) * Math.min(1, dt * 10); this.swayT.x *= Math.pow(0.02, dt);
    this.sway.y += (this.swayT.y - this.sway.y) * Math.min(1, dt * 10); this.swayT.y *= Math.pow(0.02, dt);
    const cl = (v) => Math.max(-0.02, Math.min(0.02, v));
    let dropY = 0;
    if (this.switchT >= 0) { this.switchT += dt; dropY = -Math.sin(Math.min(1, this.switchT / 0.45) * Math.PI) * 0.15; if (this.switchT > 0.45) this.switchT = -1; }
    this.holder.position.set(
      this.base.x + Math.sin(this.t * 1.3) * 0.0015 - cl(this.sway.x * 0.15),
      this.base.y + Math.sin(this.t * 2.1) * 0.001 + cl(this.sway.y * 0.15) + dropY,
      this.base.z + this.kick * 0.012);
    this.holder.rotation.set(this.kick * 0.03, -this.sway.x * 0.2, -this.sway.x * 0.15);

    if (this.flashT > 0) {
      this.flashT -= dt; this.flash.visible = true;
      this.muzzle.getWorldPosition(this.flash.position);
      this.flashLight.position.copy(this.camera.worldToLocal(this.flash.position.clone())); this.flashLight.intensity = 5;
    } else { this.flash.visible = false; this.flashLight.intensity = 0; }

    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i]; s.life -= dt; s.v.y -= 3.5 * dt;
      s.m.position.addScaledVector(s.v, dt * 0.35); s.m.rotation.x += 15 * dt; s.m.rotation.z += 22 * dt;
      if (s.life <= 0) { this.scene.remove(s.m); this.shells.splice(i, 1); }
    }
  }

  render() { this.renderer.render(this.scene, this.camera); }
}
