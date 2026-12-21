// Phone-to-phone link with two paths used at the same time:
//  1. Direct WebRTC via PeerJS (fastest, but can fail on some cellular networks)
//  2. Public MQTT message brokers over secure WebSocket (no account; works almost anywhere)
// Every message goes over every open path; the receiver ignores duplicates.
import Peer from 'peerjs';
import mqtt from 'mqtt';

const PEER_PREFIX = 'realitytag-v2-';
const TOPIC = (code) => `realitytag/v2/${code}`;
const BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
const ICE = { config: { iceServers: [
  { urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
  // Optional: paste TURN credentials here (e.g. a free metered.ca account) for even better cellular play.
] } };

const rid = () => Math.random().toString(36).slice(2, 10);

export class Net {
  constructor(h) {
    this.h = h; this.me = rid(); this.rival = null; this.paired = false;
    this.seen = new Set(); this.seenQ = []; this.brokers = []; this.peer = null; this.conn = null;
    this.lastHeard = 0; this.rtt = 0; this.lost = false;
  }

  // ---------- setup ----------
  connectBrokers(code) {
    this.topic = TOPIC(code);
    return new Promise((resolve) => {
      let pending = BROKERS.length, done = false;
      const finish = () => { if (!done && (this.brokers.length || --pending <= 0)) { done = true; resolve(this.brokers.length > 0); } };
      for (const url of BROKERS) {
        let c;
        try { c = mqtt.connect(url, { clientId: 'rt_' + this.me + '_' + rid().slice(0, 3), clean: true, connectTimeout: 6000, reconnectPeriod: 3000, keepalive: 20 }); }
        catch { finish(); continue; }
        let counted = false;
        const myTopic = this.topic;
        c.on('connect', () => {
          if (this.topic !== myTopic || this.closed) { c.end(true); return; }
          c.subscribe(this.topic, { qos: 0 });
          if (!this.brokers.includes(c)) this.brokers.push(c);
          if (!counted) { counted = true; finish(); }
        });
        c.on('message', (_t, buf) => { try { this.receive(JSON.parse(buf.toString())); } catch {} });
        c.on('error', () => { if (!counted) { counted = true; c.end(true); finish(); } });
        setTimeout(() => { if (!counted) { counted = true; c.end(true); finish(); } }, 7000);
      }
    });
  }

  async host(code) {
    this.role = 'host'; this.code = code;
    const peerOk = new Promise((resolve, reject) => {
      this.peer = new Peer(PEER_PREFIX + code, ICE);
      this.peer.on('open', () => resolve(true));
      this.peer.on('error', (e) => { if (e?.type === 'unavailable-id') reject(e); else resolve(false); });
      this.peer.on('connection', (c) => { if (this.conn?.open) { c.close(); return; } this.bindConn(c); });
      setTimeout(() => resolve(false), 8000);
    });
    const [p, b] = await Promise.all([peerOk, this.connectBrokers(code)]);
    if (!p && !b) throw new Error('Could not reach the game servers. Check your internet connection.');
    this.startHeartbeat();
  }

  async join(code) {
    this.role = 'join'; this.code = code;
    // direct path (best effort, in background)
    try {
      this.peer = new Peer(undefined, ICE);
      this.peer.on('open', () => { try { this.bindConn(this.peer.connect(PEER_PREFIX + code, { reliable: true })); } catch {} });
      this.peer.on('error', () => {});
    } catch {}
    await this.connectBrokers(code);
    return new Promise((resolve, reject) => {
      this.onPaired = resolve;
      let tries = 0;
      const knock = setInterval(() => {
        if (this.paired) { clearInterval(knock); return; }
        if (++tries > 16) { clearInterval(knock); const e = new Error('No game with that code (or the other phone is offline)'); e.type = 'peer-unavailable'; reject(e); return; }
        this.raw({ t: 'join', name: this.name });
      }, 1000);
      this.raw({ t: 'join', name: this.name });
      this.startHeartbeat();
    });
  }

  bindConn(c) {
    this.conn = c;
    c.on('open', () => { if (this.role === 'join' && !this.paired) this.raw({ t: 'join', name: this.name }); this.h.onStatus?.(this.statusText(), true); });
    c.on('data', (env) => this.receive(env));
    c.on('close', () => { if (this.conn === c) this.conn = null; this.h.onStatus?.(this.statusText(), !this.lost); });
    c.on('error', () => {});
  }

  // ---------- messaging ----------
  raw(m) {
    const env = { id: rid(), from: this.me, to: this.rival, m };
    this.mark(env.id);
    if (this.conn?.open) { try { this.conn.send(env); } catch {} }
    const s = JSON.stringify(env);
    for (const c of this.brokers) if (c.connected) c.publish(this.topic, s, { qos: 0 });
  }
  send(m) { if (this.paired) this.raw(m); }

  mark(id) { this.seen.add(id); this.seenQ.push(id); if (this.seenQ.length > 600) this.seen.delete(this.seenQ.shift()); }

  receive(env) {
    if (!env || !env.id || env.from === this.me || this.seen.has(env.id)) return;
    if (env.to && env.to !== this.me) return;                      // meant for someone else
    if (this.paired && env.from !== this.rival) return;            // a stranger on the same code
    this.mark(env.id);
    this.lastHeard = performance.now();
    if (this.lost) { this.lost = false; this.h.onStatus?.(this.statusText(), true); }
    const m = env.m;
    if (m.t === 'join' && this.role === 'host') {
      if (!this.paired) { this.rival = env.from; this.paired = true; this.raw({ t: 'welcome', name: this.name }); this.h.onOpen?.(); }
      else this.raw({ t: 'welcome', name: this.name });             // repeat in case the first was lost
      return;
    }
    if (m.t === 'welcome' && this.role === 'join') {
      if (!this.paired) { this.rival = env.from; this.paired = true; this.h.onOpen?.(); this.onPaired?.(); }
      return;
    }
    if (m.t === 'ping') { this.raw({ t: 'pong', ts: m.ts }); return; }
    if (m.t === 'pong') { this.rtt = Math.round(performance.now() - m.ts); this.h.onStatus?.(this.statusText(), true); return; }
    this.h.onMessage?.(m);
  }

  startHeartbeat() {
    clearInterval(this.hb);
    this.hb = setInterval(() => {
      if (!this.paired) return;
      this.raw({ t: 'ping', ts: performance.now() });
      if (this.lastHeard && performance.now() - this.lastHeard > 6000 && !this.lost) {
        this.lost = true; this.h.onStatus?.('Signal lost…', false); this.h.onLost?.();
      }
    }, 1500);
  }

  statusText() {
    if (!this.paired) return 'Waiting…';
    const path = this.conn?.open ? 'Direct' : 'Relay';
    return `${path} · ${this.rtt ? this.rtt + ' ms' : 'connected'}`;
  }

  close() {
    this.closed = true; setTimeout(() => (this.closed = false), 0);
    clearInterval(this.hb); this.topic = null;
    try { this.conn?.close(); } catch {} try { this.peer?.destroy(); } catch {}
    for (const c of this.brokers) { try { c.end(true); } catch {} }
    this.brokers = []; this.conn = this.peer = null; this.paired = false; this.rival = null;
  }
}
