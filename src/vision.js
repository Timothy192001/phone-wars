// Body tracking with Google MediaPipe Pose. Decides if the crosshair is on a person.
import { PoseLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task';

export class Vision {
  constructor(video) { this.video = video; this.ready = false; this.poses = []; this.lastT = -1; this.stamp = 0; }

  async init() {
    const fs = await FilesetResolver.forVisionTasks(new URL('wasm', document.baseURI).href);
    const opts = (delegate) => ({ baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numPoses: 3,
      minPoseDetectionConfidence: 0.45, minPosePresenceConfidence: 0.45, minTrackingConfidence: 0.45 });
    try { this.lm = await PoseLandmarker.createFromOptions(fs, opts('GPU')); }
    catch (e) { console.warn('GPU delegate failed, using CPU', e); this.lm = await PoseLandmarker.createFromOptions(fs, opts('CPU')); }
    this.ready = true;
  }

  update() {
    const v = this.video;
    if (!this.ready || v.readyState < 2 || v.currentTime === this.lastT) return;
    this.lastT = v.currentTime;
    const res = this.lm.detectForVideo(v, performance.now());
    this.poses = res.landmarks || []; this.stamp = performance.now();
  }

  // map normalized video coords -> screen px (video uses object-fit: cover)
  mapper(W, H) {
    const vw = this.video.videoWidth || W, vh = this.video.videoHeight || H;
    const s = Math.max(W / vw, H / vh), ox = (W - vw * s) / 2, oy = (H - vh * s) / 2;
    return (p) => ({ x: ox + p.x * vw * s, y: oy + p.y * vh * s, v: p.visibility ?? 1 });
  }

  // returns null | {zone:'head'|'body'}
  test(W, H, cx, cy) {
    if (performance.now() - this.stamp > 400) return null;
    const map = this.mapper(W, H);
    let best = null;
    for (const lms of this.poses) {
      const P = lms.map(map);
      const ok = (i) => P[i] && P[i].v > 0.35;
      if (!ok(11) && !ok(12) && !ok(0)) continue;
      const sw = (ok(11) && ok(12)) ? Math.hypot(P[11].x - P[12].x, P[11].y - P[12].y) : 60;
      const unit = Math.max(sw, 40);
      // head: centre of nose/eyes/ears
      const hp = [0, 2, 5, 7, 8].filter(ok).map((i) => P[i]);
      if (hp.length) {
        const hx = hp.reduce((a, p) => a + p.x, 0) / hp.length, hy = hp.reduce((a, p) => a + p.y, 0) / hp.length;
        if (Math.hypot(cx - hx, (cy - hy) * 0.85) < unit * 0.42) return { zone: 'head' };
      }
      // torso polygon (shoulders + hips, hips estimated if off-screen)
      if (ok(11) && ok(12)) {
        const down = { x: 0, y: unit * 1.4 };
        const lh = ok(23) ? P[23] : { x: P[11].x + down.x, y: P[11].y + down.y };
        const rh = ok(24) ? P[24] : { x: P[12].x + down.x, y: P[12].y + down.y };
        const pad = unit * 0.12;
        const poly = [P[11], P[12], rh, lh].map((p, i, a) => {
          const c = { x: (a[0].x + a[1].x + a[2].x + a[3].x) / 4, y: (a[0].y + a[1].y + a[2].y + a[3].y) / 4 };
          const dx = p.x - c.x, dy = p.y - c.y, L = Math.hypot(dx, dy) || 1;
          return { x: p.x + dx / L * pad, y: p.y + dy / L * pad };
        });
        if (inPoly(cx, cy, poly)) best = { zone: 'body' };
      }
      // limbs + neck
      const segs = [[11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28]];
      for (const [a, b] of segs) if (ok(a) && ok(b) && segDist(cx, cy, P[a], P[b]) < unit * 0.17) best = best || { zone: 'body' };
    }
    return best;
  }

  drawDebug(g, W, H) {
    g.clearRect(0, 0, W, H);
    const map = this.mapper(W, H);
    g.fillStyle = '#00e5ff';
    for (const lms of this.poses) for (const p of lms.map(map)) if (p.v > 0.35) { g.beginPath(); g.arc(p.x, p.y, 4, 0, 7); g.fill(); }
  }
}

function inPoly(x, y, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
function segDist(x, y, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / L));
  return Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy));
}
