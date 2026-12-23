import * as THREE from 'three';
import { Gun } from './gun.js';
import { FPSWeapon } from './fpsweapon.js';
import { Zombies } from './enemies.js';
import { Vision } from './vision.js';
import { Net } from './net.js';
import * as sfx from './audio.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const TEST = params.has('test');      // desktop preview without camera/network
const DEBUG = params.has('debug');    // show tracked body points

// ---- tuning ----
const WEAPONS = {
  pistol: { label: 'PISTOL', mag: 12, reload: 1.6, gap: 0.17, body: 25, head: 50, auto: false },
  rifle:  { label: 'AK-47',  mag: 30, reload: 2.3, gap: 0.1,  body: 14, head: 34, auto: true },
};
const CFG = { maxHp: 100, respawn: 5, win: 10 };

const state = {
  mode: 'menu', weapon: 'rifle', ammo: { pistol: 12, rifle: 30 }, reloading: false, lastShot: 0, trigger: false,
  hp: CFG.maxHp, dead: false, me: 0, them: 0, myName: 'You', rivalName: 'Rival', over: false, solo: false,
};
const W = () => WEAPONS[state.weapon];

// ---------- rendering ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.autoClear = false;
let gun = new Gun(renderer); gun.select('rifle', true);   // fallback until the realistic model loads
const fpw = new FPSWeapon(renderer);
fpw.load('./models/arms.glb').then(() => {
  const old = gun; fpw.resize(innerWidth, innerHeight); gun = fpw;
  old.scene.environment.dispose(); old.scene.traverse((o) => { o.geometry?.dispose(); for (const v of Object.values(o.material || {})) if (v?.isTexture) v.dispose(); o.material?.dispose?.(); }); // free the fallback
  if (TEST) Object.assign(window, { __gun: gun, __renderer: renderer, __quality: quality }); }).catch((e) => console.warn('Rifle model failed, using fallback', e));
const video = $('cam');
const zombies = new Zombies(renderer, {
  onWave(n) { $('sThem').textContent = n; banner(`WAVE ${n}`, 1600); sfx.sfxGrowl?.(); },
  onKill(k) { state.me = k; updateScore(); showHitMarker('kill'); sfx.sfxKill(); },
  onPlayerHit(dmg) { takeHit(dmg, false, 'A mutant'); },
  onSpawn() { if (Math.random() < 0.5) sfx.sfxGrowl?.(); },
});
let zombiesReady = null;
const loadZombies = () => (zombiesReady ??= zombies.load().catch((e) => { console.error(e); feed('Enemies failed to load'); }));
const vision = new Vision(video);
const dbg = $('dbg').getContext('2d');
const fxc = $('fx'), fx = fxc.getContext('2d');
let particles = [];

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); gun.resize(w, h); fpw.resize(w, h); zombies.resize(w, h);
  $('dbg').width = w; $('dbg').height = h;
  const dpr = Math.min(devicePixelRatio, 2); fxc.width = w * dpr; fxc.height = h * dpr; fx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize); resize();

// Keeps the game smooth on slower phones: if frames stay long, render at a lower resolution. If that does not
// help (for example low-power mode caps the phone at 30 fps), the sharper setting is restored and kept.
const quality = {
  steps: [Math.min(devicePixelRatio, 2), 1.5, 1.25, 1].filter((v, i, a) => !i || v < a[0]), i: 0, n: 0, sum: 0, before: 0, done: false,
  set(i) { this.i = i; renderer.setPixelRatio(this.steps[i]); this.n = -20; this.sum = 0; }, // skip the frames around a resize
  tick(ms) {
    if (this.done || ms > 250) return;   // ignore tab switches
    if (this.n++ < 0) return;
    this.sum += ms; if (this.n < 90) return;
    const avg = this.sum / this.n; this.n = 0; this.sum = 0;
    if (this.before && avg > this.before * 0.92) { this.done = true; this.set(this.i - 1); return; }
    this.before = 0;
    if (avg > 21 && this.i < this.steps.length - 1) { this.before = avg; this.set(this.i + 1); }
  },
};

let last = performance.now();
function loop(now) {
  if (state.mode === 'play') quality.tick(now - last);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (state.mode === 'play') {
    let hit;
    if (state.zombie) { const a = zombies.aim(); hit = a && { zone: a.zone }; }
    else { vision.update(); hit = vision.test(innerWidth, innerHeight, innerWidth / 2, innerHeight / 2); }
    $('cross').className = hit ? (hit.zone === 'head' ? 'on head' : 'on') : '';
    if (DEBUG) vision.drawDebug(dbg, innerWidth, innerHeight);
    if (state.trigger && W().auto) tryFire();
  }
  renderer.clear();
  if (state.zombie) { zombies.update(dt); zombies.render(); renderer.clearDepth(); }
  gun.update(dt); gun.render(); drawFx(dt);
  if (state.zombie && state.mode === 'play') zombies.drawArrows(fx, innerWidth, innerHeight);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ---------- impact effects ----------
function impact(head) {
  const cx = innerWidth / 2, cy = innerHeight / 2, n = head ? 26 : 16;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 40 + Math.random() * (head ? 260 : 170);
    particles.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, r: 1.5 + Math.random() * 3.5, life: 0.35 + Math.random() * 0.35, max: 0.7, kind: 'drop' });
  }
  particles.push({ x: cx, y: cy, vx: 0, vy: 0, r: head ? 34 : 22, life: 0.4, max: 0.4, kind: 'mist' });
  particles.push({ x: cx + 18, y: cy - 18, vx: 10, vy: -60, r: 0, life: 0.8, max: 0.8, kind: 'num', text: String(head ? W().head : W().body), head });
}
function drawFx(dt) {
  fx.clearRect(0, 0, innerWidth, innerHeight);
  particles = particles.filter((p) => (p.life -= dt) > 0);
  for (const p of particles) {
    const a = Math.max(0, p.life / p.max);
    if (p.kind === 'drop') {
      p.vy += 500 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      fx.fillStyle = `rgba(140,8,8,${a})`; fx.beginPath(); fx.arc(p.x, p.y, p.r, 0, 7); fx.fill();
    } else if (p.kind === 'mist') {
      const r = p.r * (1.8 - a);
      const g = fx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      g.addColorStop(0, `rgba(170,15,15,${0.55 * a})`); g.addColorStop(1, 'rgba(120,0,0,0)');
      fx.fillStyle = g; fx.beginPath(); fx.arc(p.x, p.y, r, 0, 7); fx.fill();
    } else if (p.kind === 'num') {
      p.y += p.vy * dt; p.x += p.vx * dt;
      fx.font = '800 20px system-ui'; fx.lineWidth = 3; fx.strokeStyle = `rgba(0,0,0,${a})`;
      fx.fillStyle = p.head ? `rgba(255,204,0,${a})` : `rgba(255,255,255,${a})`;
      fx.strokeText(p.text, p.x, p.y); fx.fillText(p.text, p.x, p.y);
    }
  }
}

// ---------- camera + motion ----------
async function startCamera() {
  if (TEST) return;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser can’t use the camera here. Open the link in Safari or Chrome (https).');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  video.srcObject = stream; await video.play();
}
let lastOri = null;
function onOrient(e) {
  if (e.alpha == null) return;
  zombies.orient(e);
  const landscape = innerWidth > innerHeight;
  const yaw = e.alpha, pitch = landscape ? e.gamma : e.beta;
  if (lastOri) {
    let dy = yaw - lastOri.yaw; if (dy > 180) dy -= 360; if (dy < -180) dy += 360;
    const dp = pitch - lastOri.pitch;
    if (Math.abs(dy) < 30 && Math.abs(dp) < 30) gun.addSway(dy * Math.PI / 180 * -1, dp * Math.PI / 180 * (landscape ? -1 : 1));
  }
  lastOri = { yaw, pitch };
}
function startMotion() { // must run inside a tap on iPhone
  try {
    const D = window.DeviceOrientationEvent;
    if (D?.requestPermission) D.requestPermission().then((r) => { if (r === 'granted') addEventListener('deviceorientation', onOrient); }).catch(() => {});
    else if (D) addEventListener('deviceorientation', onOrient);
  } catch {}
}

// ---------- networking ----------
let net = new Net(handlers());
function handlers() {
  return {
    onOpen() {
      setStatus('Connected', true);
      net.send({ t: 'hello', name: state.myName });
      if (state.mode === 'lobby') beginPlay();
    },
    onLost() { feed('Connection weak — hits may be delayed'); },
    onStatus: setStatus,
    onMessage(m) {
      switch (m.t) {
        case 'hello':
          state.rivalName = (String(m.name || 'Rival')).slice(0, 12);
          $('rivalName').textContent = state.rivalName.toUpperCase(); $('rivalLbl').textContent = state.rivalName.toUpperCase();
          feed(`${state.rivalName} is in`); break;
        case 'hit': takeHit(+m.dmg || 0, !!m.head); break;
        case 'hp': setRivalHp(+m.hp); break;
        case 'died': state.me++; updateScore(); setRivalHp(0); feed(`You eliminated ${state.rivalName}`); showHitMarker('kill'); sfx.sfxKill(); checkWin(); break;
        case 'win': endMatch(false); break;
        case 'rematch': resetMatch(); break;
      }
    },
  };
}
function setStatus(text, ok) { const s = $('status'); s.textContent = text; s.className = ok ? 'ok' : ok === false ? 'bad' : ''; }
function setRivalHp(hp) { $('rivalFill').style.width = Math.max(0, Math.min(100, hp)) + '%'; }

// ---------- menu ----------
function startCommon() {
  sfx.initAudio(); startMotion();
  state.myName = ($('name').value.trim() || 'Player').slice(0, 12);
  net.name = state.myName;
  try { localStorage.setItem('rt-name', state.myName); } catch {}
}
try { $('name').value = localStorage.getItem('rt-name') || ''; } catch {}
const msg = (t) => ($('menuMsg').textContent = t);

async function prepare() {
  await startCamera();
  if (state.zombie) { msg('Loading enemies…'); await loadZombies(); return; }
  if (!vision.ready && !TEST && !vision.loading) {
    vision.loading = true;
    vision.init().then(() => feed('Body tracking ready')).catch((e) => { console.error(e); feed('Body tracking failed to load — reload the page'); vision.loading = false; });
  }
}

$('btnHost').onclick = async () => {
  startCommon(); msg('Starting…');
  try {
    await prepare();
    let code, ok = false;
    for (let i = 0; i < 4 && !ok; i++) {
      code = String(1000 + Math.floor(Math.random() * 9000));
      try { await net.host(code); ok = true; }
      catch (e) { net.close(); net = new Net(handlers()); net.name = state.myName; if (e?.type !== 'unavailable-id') throw e; }
    }
    if (!ok) throw new Error('Could not create a game, try again');
    msg(''); $('lobbyCode').textContent = code; $('menu').hidden = true; $('lobby').hidden = false; state.mode = 'lobby';
  } catch (e) { msg(errText(e)); }
};

$('btnJoin').onclick = async () => {
  const code = $('code').value.trim();
  if (!/^\d{4}$/.test(code)) return msg('Enter the 4-digit code from the other phone');
  startCommon(); msg('Connecting…');
  try { await prepare(); await net.join(code); msg(''); beginPlay(); }
  catch (e) { net.close(); net = new Net(handlers()); msg(errText(e)); }
};

$('btnSolo').onclick = async () => {
  startCommon(); msg('');
  state.solo = true; state.zombie = true;
  try { await prepare(); msg(''); beginPlay(); }
  catch (e) { msg(errText(e)); }
};
$('btnCancel').onclick = () => { net.close(); net = new Net(handlers()); $('lobby').hidden = true; $('menu').hidden = false; state.mode = 'menu'; };

function errText(e) {
  if (e?.name === 'NotAllowedError') return 'Camera blocked. Allow camera access in your browser settings and reload.';
  if (e?.name === 'NotFoundError') return 'No camera found.';
  return e?.message || String(e);
}

function beginPlay() {
  state.mode = 'play'; $('menu').hidden = true; $('lobby').hidden = true; $('hud').hidden = false;
  $('rival').hidden = state.solo;
  if (!state.solo) setStatus(net.statusText(), true);
  if (state.zombie) { setStatus('Zombie mode'); $('meLbl').textContent = 'KILLS'; $('rivalName').textContent = 'WAVE'; }
  resetMatch();
}

// ---------- gameplay ----------
function resetMatch() {
  Object.assign(state, { reloading: false, hp: CFG.maxHp, dead: false, me: 0, them: 0, over: false, trigger: false });
  state.ammo = { pistol: WEAPONS.pistol.mag, rifle: WEAPONS.rifle.mag };
  $('banner').hidden = true; $('dead').hidden = true; setRivalHp(100); updateHud(); updateScore();
  if (state.zombie) { zombies.start(); }
}

function onDown(e) {
  if (state.mode !== 'play' || e.target.closest('button')) return;
  e.preventDefault();
  state.trigger = true; tryFire(true);
}
function onUp() { state.trigger = false; }
addEventListener('pointerdown', onDown, { passive: false });
addEventListener('pointermove', (e) => { if (state.zombie && e.buttons) zombies.dragLook(e.movementX || 0, e.movementY || 0); });
addEventListener('pointerup', onUp); addEventListener('pointercancel', onUp);

function tryFire(fromTap = false) {
  if (state.dead || state.over || gun.switchT >= 0) return;
  const w = W(), now = performance.now() / 1000;
  if (state.reloading || now - state.lastShot < w.gap) return;
  if (state.ammo[state.weapon] <= 0) { if (fromTap) { sfx.sfxDry(); reload(); } return; }
  state.lastShot = now; state.ammo[state.weapon]--;
  gun.fire(); sfx.sfxShot(state.weapon === 'rifle'); kickScreen();
  if (state.zombie) {
    const a = zombies.aim();
    if (a) {
      const head = a.zone === 'head';
      showHitMarker(head ? 'head' : ''); sfx.sfxHitMarker(head); impact(head);
      zombies.damage(a.z, head ? 100 : 34);
    }
  } else {
    const hit = TEST ? (params.has('hit') ? { zone: params.get('hit') } : null) : vision.test(innerWidth, innerHeight, innerWidth / 2, innerHeight / 2);
    if (hit) {
      const head = hit.zone === 'head';
      showHitMarker(head ? 'head' : ''); sfx.sfxHitMarker(head); impact(head);
      if (state.solo) { state.me++; updateScore(); }
      else net.send({ t: 'hit', dmg: head ? w.head : w.body, head });
    }
  }
  if (state.ammo[state.weapon] === 0) setTimeout(reload, 250);
  updateHud();
}

function reload() {
  const w = W();
  if (state.reloading || state.ammo[state.weapon] === w.mag || state.dead) return;
  state.reloading = true; sfx.sfxReload(gun.startReload(w.reload, state.ammo[state.weapon] === 0)); updateHud();
  const which = state.weapon;
  setTimeout(() => { state.reloading = false; state.ammo[which] = WEAPONS[which].mag; updateHud(); }, w.reload * 1000);
}
$('reload').onclick = reload;

if ($('swap')) $('swap').onclick = () => {
  if (state.reloading || gun.switchT >= 0) return;
  state.weapon = state.weapon === 'pistol' ? 'rifle' : 'pistol';
  gun.select(state.weapon); sfx.sfxDry(); updateHud();
};

function takeHit(dmg, head, who = state.rivalName) {
  if (state.dead || state.over) return;
  state.hp = Math.max(0, state.hp - dmg);
  net.send({ t: 'hp', hp: state.hp });
  sfx.sfxHurt(); navigator.vibrate?.(head ? [80, 40, 120] : 90);
  const f = $('flash'); f.classList.add('on'); requestAnimationFrame(() => setTimeout(() => f.classList.remove('on'), 60));
  feed(head ? `HEADSHOT from ${who}` : `Hit by ${who}`);
  if (state.hp <= 0) die();
  updateHud();
}

function die() {
  if (state.zombie) {
    state.dead = true; state.trigger = false; zombies.stop();
    endScreen(`OVERRUN`, `Wave ${zombies.wave} · ${zombies.kills} kills`, 'PLAY AGAIN', () => { resetMatch(); });
    return;
  }
  state.dead = true; state.trigger = false; state.them++; updateScore();
  net.send({ t: 'died' });
  $('deadBy').textContent = `by ${state.rivalName}`; $('dead').hidden = false;
  let t = CFG.respawn; $('respawnT').textContent = t;
  const iv = setInterval(() => {
    t--; $('respawnT').textContent = t;
    if (t <= 0) {
      clearInterval(iv); if (state.over) return;
      state.dead = false; state.hp = CFG.maxHp; state.ammo = { pistol: WEAPONS.pistol.mag, rifle: WEAPONS.rifle.mag };
      $('dead').hidden = true; net.send({ t: 'hp', hp: state.hp }); updateHud();
    }
  }, 1000);
  if (state.them >= CFG.win) endMatch(false);
}

function banner(text, ms) {
  const b = $('banner'); b.hidden = false; b.textContent = text; clearTimeout(banner.t);
  banner.t = setTimeout(() => { if (!state.over && !state.dead) b.hidden = true; }, ms);
}
function endScreen(title, sub, btnText, onClick) {
  state.over = true; state.trigger = false; $('dead').hidden = true;
  const b = $('banner'); clearTimeout(banner.t); b.hidden = false; b.innerHTML = '';
  const h = document.createElement('div'); h.textContent = title;
  const p = document.createElement('div'); p.textContent = sub; p.style.cssText = 'font-size:16px;font-weight:600;opacity:.8;margin-top:6px';
  const btn = document.createElement('button'); btn.className = 'pill'; btn.style.marginTop = '14px'; btn.textContent = btnText; btn.onclick = onClick;
  b.append(h, p, btn);
}

function checkWin() { if (state.me >= CFG.win) { net.send({ t: 'win' }); endMatch(true); } }

function endMatch(won) {
  if (state.over) return;
  state.over = true; state.trigger = false; $('dead').hidden = true;
  const b = $('banner'); b.hidden = false; b.innerHTML = '';
  const h = document.createElement('div'); h.textContent = won ? 'YOU WIN' : `${state.rivalName.toUpperCase()} WINS`;
  const btn = document.createElement('button'); btn.className = 'pill'; btn.style.marginTop = '12px'; btn.textContent = 'REMATCH';
  btn.onclick = () => { net.send({ t: 'rematch' }); resetMatch(); };
  b.append(h, btn);
}

// ---------- HUD ----------
function updateHud() {
  const w = W();
  $('wname').textContent = w.label;
  $('ammoN').textContent = state.reloading ? '–' : state.ammo[state.weapon];
  $('ammoMax').textContent = '/ ' + w.mag;
  $('ammo').className = state.ammo[state.weapon] === 0 ? 'empty' : '';
  if ($('swap')) $('swap').textContent = state.weapon === 'pistol' ? 'RIFLE' : 'PISTOL';
  $('hpFill').style.width = (state.hp / CFG.maxHp * 100) + '%';
  $('hpFill').className = state.hp <= 35 ? 'low' : '';
}
function updateScore() { $('sMe').textContent = state.me; $('sThem').textContent = state.them; }
function showHitMarker(kind) { const h = $('hm'); h.className = ''; void h.offsetWidth; h.className = 'show ' + kind; }
function feed(text) {
  const d = document.createElement('div'); d.textContent = text; $('feed').prepend(d);
  setTimeout(() => d.remove(), 3100);
}
function kickScreen() {
  const s = state.weapon === 'rifle' ? 3 : 5;
  video.animate([{ transform: 'translate(0,0)' }, { transform: `translate(${(Math.random() - 0.5) * s}px,-${s}px)` }, { transform: 'translate(0,0)' }], { duration: 110 });
}

async function wake() { try { await navigator.wakeLock?.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.mode === 'play') wake(); });
addEventListener('pointerdown', () => { if (state.mode === 'play') wake(); }, { once: true });

// ---------- desktop preview (?test) ----------
if (TEST) {
  $('menu').hidden = true; $('hud').hidden = false; state.mode = 'play'; state.solo = true;
  video.style.background = 'linear-gradient(#8aa7c4,#6f7f69 60%,#4d5a44)';
  if (params.has('zombies')) {
    state.zombie = true; $('meLbl').textContent = 'KILLS'; $('rivalName').textContent = 'WAVE'; setStatus('Zombie mode');
    loadZombies().then(() => {
      resetMatch(); zombies.wave = 3;
      const spots = [[0, -4.5, 'walk'], [-2.2, -8, 'run'], [3, -11, 'walk'], [-9, -2, 'walk']];
      for (const [x, z2, k] of spots) { zombies.spawn(); const zz = zombies.list.at(-1); zz.root.position.set(x, -1.5, z2); zombies.play(zz, k); zz.speed = 0; }
      zombies.toSpawn = 0;
      if (params.has('fire')) setTimeout(() => { tryFire(true); }, 900);
    });
  }
  updateHud();
  window.__gun = gun;
  if (params.has('fire')) setTimeout(() => { tryFire(true); gun.flashT = 99; gun.shells.forEach((s) => (s.life = 99)); particles.forEach((p) => (p.life = p.max = 99)); }, 500);
}
