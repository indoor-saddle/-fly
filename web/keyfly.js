// キーボードを打つハエ（3D）
//
// 体は NeuroMechFly v2（flygym, Apache-2.0）の骨格で、satorunet/hae（MIT）の body3d.js と
// suji/flag.js の作り方をそのまま使っている:
//   - 歩行: flygym の CPG が 6 本の脚を動かし、体の速度は MuJoCo で測った値（LocoMap）
//   - キーを押す: 前脚の先を逆運動学（IK）でキーの上に持っていき、押し下げる
//   - 手をこする・頭をぬぐう: 前脚の IK（待っている間の仕草）
// どのキーを押すかは、このファイルは決めない。脳（brain-worker.js）が決めたキーを
// press() で受け取り、そこまで歩いて押すだけ。
//
// 座標は z が上（MuJoCo・flygym と同じ）。単位は mm。
import * as THREE from './vendor/three.module.min.js';
import { loadFlyData, FlyBody, CPG, LocoMap, LEGS } from './body3d.js';
import { HeadJerk } from './headjerk.js';

const NMF = new URL('./nmf/', import.meta.url).href;
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- キーボード
// 奥から手前へ。END は横 3 つ分
export const LAYOUT = [
  ['7', '8', '9', '^'],
  ['4', '5', '6', '*'],
  ['1', '2', '3', 'x'],
  ['0', 'END'],
];
const PITCH = 1.55;         // キーの間隔 mm（ハエの体長は約 2.5 mm）
const KEY = 1.38;           // キーの大きさ mm
const KEY_H = 0.05;         // キーの厚み
const BASE_TOP = 0.03;      // 台の上面
const REACH = 1.3;          // 前脚でキーを押すときの、胸からキーまでの距離
const WALK_DRIVE = 0.45;    // まっすぐ歩くときの下降信号（1 で全速。0.4 で約 5.5 mm/s）
// その場で回る: 片側の脚を後ろ向きに動かす（MuJoCo で測った値で約 5.4 rad/s、ほとんど進まない）
const SPIN = { left: [-0.6, 0.7], right: [0.7, -0.6] };

// 押す動作の時間割（秒）: 持ち上げ → 下ろす → 押したまま → 上げる → 戻す
const PRESS = { up: 0.22, down: 0.16, hold: 0.16, lift: 0.16, back: 0.22 };

// 待っている間の脚の目標（胸の座標系）。flag.js と同じ
const POSE_TARGETS = {
  groom: { f: [0.62, 0.28, 0.16] },
  rub: { f: [0.9, 0.02, -0.68] },
};

export class KeyFly {
  constructor(canvas) {
    this.canvas = canvas;
    this.ready = false;
    this.speed = 1;                // 再生速度（1 = 実時間）
    this.t = 0;
    this.queue = [];               // [{ key, onPressed, unsure }]
    this.state = 'idle';           // idle | turn | walk | aim | press
    this.stateT = 0;
    this.x = 0; this.y = -PITCH * 2.4; this.yaw = Math.PI / 2;   // 手前の端で、奥を向いて立つ
    this.dL = 0; this.dR = 0; this.turn = 0;
    this.act = 'stand'; this.actT = 1.5;
    this.w = { groom: 0, rub: 0 };
    this.groomPh = 0; this.groomSlow = 0; this.rubPh = 0;
    this.jerk = new HeadJerk();
    this.look = new THREE.Vector3(0, 0, 0.6);
    this.keys = {};
  }

  /** 脳が決めたキーを押す。押した瞬間に onPressed() が呼ばれる */
  press(key, { onPressed, unsure = false } = {}) {
    this.queue.push({ key, onPressed, unsure });
  }
  /** まだ押していないキーを捨てる */
  clear() { this.queue.length = 0; }
  isBusy() { return this.queue.length > 0 || this.state !== 'idle'; }
  /** 迷った時の首かしげ */
  hesitate() { if (!this.jerk.active) this.jerk.start(Math.random() < 0.5 ? 1 : 2, 0.55); }

  async load() {
    const [{ J, bin }, L] = await Promise.all([
      loadFlyData(NMF),
      fetch(NMF + 'locomotion.json').then((r) => r.json()),
    ]);
    this.loco = new LocoMap(L);

    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.15;

    const scene = this.scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xe6eeff, 0x1c2128, 1.35));
    const sun = this.sun = new THREE.DirectionalLight(0xfff3e2, 2.3);
    sun.position.set(-4, -7, 10);
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x8fb4ff, 0.6);
    rim.position.set(6, 6, 3);
    scene.add(rim);

    this.camera = new THREE.PerspectiveCamera(30, 1.6, 0.05, 200);
    this.camera.up.set(0, 0, 1);

    // 床と、キーボードの台
    scene.add(new THREE.Mesh(new THREE.CircleGeometry(40, 64),
      new THREE.MeshStandardMaterial({ color: 0x161b22, roughness: 0.97 })));
    const base = new THREE.Mesh(roundedSlab(PITCH * 4 + 3.2, PITCH * 4 + 3.2, BASE_TOP, 0.6),
      new THREE.MeshStandardMaterial({ color: 0x232a33, roughness: 0.8 }));
    scene.add(base);
    this.makeKeys();

    this.body = new FlyBody(J, bin, { ghosts: 0 });
    scene.add(this.body.root);
    this.cpg = new CPG(J);
    this.neutral = LEGS.map((_, i) => this.cpg.neutral(i));
    this.poses = solvePoses(this.body, this.cpg);
    this.ikGroom = {}; this.ikRub = {};
    LEGS.forEach((leg, i) => this.body.setLeg(leg, this.neutral[i]));
    this.downTip = {};
    for (const leg of ['lf', 'rf']) this.downTip[leg] = this.body.legTip(leg).slice();
    this.tars = {};
    for (const leg of LEGS) this.tars[leg] = {
      z0: this.body.legTip(leg)[2], lift: 0, ph: Math.random() * TAU,
      seg: [1, 2, 3, 4].map((k) => this.body.joints[`${leg}_tarsus${k}-${leg}_tarsus${k + 1}-pitch`]),
    };
    this.z0 = -this.body.legTip('lm')[2] + BASE_TOP + KEY_H;   // キーの上に立ったときの胸の高さ

    this.body.root.position.set(this.x, this.y, this.z0);
    this.body.update();
    this.ready = true;
    this.resize();
    this.loop();
    return this;
  }

  makeKeys() {
    const side = new THREE.MeshStandardMaterial({ color: 0x3a4452, roughness: 0.7 });
    LAYOUT.forEach((row, ri) => {
      let col = 0;
      for (const k of row) {
        const span = k === 'END' ? 3 : 1;
        const cx = (col + (span - 1) / 2 - 1.5) * PITCH, cy = (1.5 - ri) * PITCH;
        const w = KEY + (span - 1) * PITCH, h = KEY;
        const cvs = document.createElement('canvas');
        cvs.width = 128 * span; cvs.height = 128;
        const tex = new THREE.CanvasTexture(cvs);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, emissive: 0x58c4ff, emissiveIntensity: 0 });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, KEY_H), [side, side, side, side, top, side]);
        mesh.position.set(cx, cy, BASE_TOP + KEY_H / 2);
        this.scene.add(mesh);
        this.keys[k] = { k, x: cx, y: cy, w, h, mesh, top, cvs, tex, glow: 0, down: 0 };
        this.drawKey(this.keys[k], false);
        col += span;
      }
    });
  }
  drawKey(K, lit) {
    const g = K.cvs.getContext('2d'), W = K.cvs.width, H = K.cvs.height;
    g.fillStyle = lit ? '#e8f6ff' : '#d9dee6';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = lit ? '#58c4ff' : '#aeb7c3'; g.lineWidth = 8;
    g.strokeRect(4, 4, W - 8, H - 8);
    g.fillStyle = '#141a21';
    const label = K.k === '*' ? '×' : K.k;
    g.font = `700 ${K.k === 'END' ? 58 : 76}px system-ui, "Segoe UI", "Hiragino Sans", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(label, W / 2, H / 2 + 4);
    K.tex.needsUpdate = true;
  }

  // ---------------------------------------------------------------- キーまで歩いて押す
  // 胸の座標系での、あるキーの位置（地面の高さ）
  keyLocal(K) {
    const dx = K.x - this.x, dy = K.y - this.y, c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return [c * dx + s * dy, -s * dx + c * dy];
  }
  reachable(K) {
    const [lx, ly] = this.keyLocal(K);
    return lx > REACH - 0.4 && lx < REACH + 0.45 && Math.abs(ly) < 0.6;
  }
  // キーの手前、REACH だけ離れた立ち位置（今いる側から近づく）
  standPoint(K) {
    let ux = K.x - this.x, uy = K.y - this.y;
    const d = Math.hypot(ux, uy);
    if (d < 0.4) { ux = Math.cos(this.yaw); uy = Math.sin(this.yaw); } else { ux /= d; uy /= d; }
    return [K.x - ux * REACH, K.y - uy * REACH];
  }
  startNext() {
    const job = this.queue[0];
    const K = this.keys[job.key];
    if (!K) { this.queue.shift(); job.onPressed?.(); return; }
    this.job = job; this.K = K; this.walkT = 0;
    if (job.unsure) this.hesitate();
    this.w.groom = this.w.rub = 0; this.act = 'stand';
    if (this.reachable(K)) this.beginPress();
    else this.plan();
  }
  // 立ち位置まで: まずその場で向きを変え、まっすぐ歩き、最後にキーの方を向く
  plan() {
    const [lx, ly] = this.keyLocal(this.K), d = Math.hypot(lx, ly);
    if (Math.abs(d - REACH) < 0.4) { this.setState('aim'); return; }       // 距離はよい: 向きだけ
    this.goal = this.standPoint(this.K);
    this.setState('turn');
  }
  heading(tx, ty) { return wrap(Math.atan2(ty - this.y, tx - this.x) - this.yaw); }
  beginPress() {
    const K = this.K, [lx, ly] = this.keyLocal(K);
    // 左右どちらの前脚で押すか: キーがある側
    this.pressLeg = ly >= 0 ? 'lf' : 'rf';
    const G = -this.z0 + BASE_TOP + KEY_H;               // キーの上面（胸の座標系）
    const home = this.body.legTip(this.pressLeg).slice();
    const tgt = [Math.min(lx, REACH + 0.25), ly, G];
    this.pressPath = [
      { p: home, t: 0 },
      { p: [(home[0] + tgt[0]) / 2, (home[1] + tgt[1]) / 2, G + 0.42], t: PRESS.up },
      { p: [tgt[0], tgt[1], G + 0.02], t: PRESS.up + PRESS.down },
      { p: [tgt[0], tgt[1], G - 0.015], t: PRESS.up + PRESS.down + PRESS.hold, fire: true },
      { p: [tgt[0], tgt[1], G + 0.3], t: PRESS.up + PRESS.down + PRESS.hold + PRESS.lift },
      { p: this.downTip[this.pressLeg], t: PRESS.up + PRESS.down + PRESS.hold + PRESS.lift + PRESS.back },
    ];
    this.fired = false;
    this.setState('press');
  }
  pressTarget(t) {
    const P = this.pressPath;
    let i = 1;
    while (i < P.length - 1 && P[i].t < t) i++;
    const a = P[i - 1], b = P[i], u = ease(clamp((t - a.t) / Math.max(1e-6, b.t - a.t), 0, 1));
    return [a.p[0] + (b.p[0] - a.p[0]) * u, a.p[1] + (b.p[1] - a.p[1]) * u, a.p[2] + (b.p[2] - a.p[2]) * u];
  }
  setState(s) {
    this.state = s; this.stateT = 0;
    if (this.trace) this.trace.push([s, +this.t.toFixed(2), +this.x.toFixed(2), +this.y.toFixed(2), +this.yaw.toFixed(2), this.K?.k]);
  }

  resize() {
    if (!this.ready) return;
    const w = this.canvas.clientWidth || 320, h = this.canvas.clientHeight || 240;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // 動きの制御: 何をするかを決めて、脚の下降信号を出し、体を動かす。
  // フレームが重くても制御が暴れないよう、loop から 0.02 秒刻みで呼ぶ
  control(dt) {
    this.t += dt; this.stateT += dt;
    // ---------------------------------------------------------- 何をするか
    if (this.state === 'idle' && this.queue.length && this.stateT > 0.12) this.startNext();
    let drive = null;                                      // [dL, dR]: 脚への下降信号
    if (this.state !== 'idle' && this.state !== 'press') this.walkT += dt;
    if (this.state === 'turn' || this.state === 'aim') {
      const err = this.state === 'turn' ? this.heading(this.goal[0], this.goal[1]) : this.heading(this.K.x, this.K.y);
      if (Math.abs(err) < 0.15 || this.walkT > 12) {
        if (this.state === 'turn') this.setState('walk');
        else this.beginPress();
      } else {
        const s = SPIN[err > 0 ? 'left' : 'right'], k = clamp(Math.abs(err) / 0.9, 0.28, 1);   // 近づくほどゆっくり回る
        drive = [s[0] * k, s[1] * k];
      }
    }
    if (this.state === 'walk') {
      const dx = this.goal[0] - this.x, dy = this.goal[1] - this.y, d = Math.hypot(dx, dy);
      const err = this.heading(this.goal[0], this.goal[1]);
      const ahead = dx * Math.cos(this.yaw) + dy * Math.sin(this.yaw);
      if (d < 0.12 || ahead < 0 || this.walkT > 12) this.setState('aim');
      else if (Math.abs(err) > 0.8 && this.stateT > 0.25) this.setState('turn');   // それすぎたら回り直す
      else {
        const slow = clamp(d / 0.8, 0.45, 1), c = clamp(err * 0.5, -0.15, 0.15);
        drive = [WALK_DRIVE * slow * (1 - c), WALK_DRIVE * slow * (1 + c)];
      }
    }
    if (this.state === 'press') {
      const end = this.pressPath[this.pressPath.length - 1].t;
      const fireAt = this.pressPath.find((p) => p.fire).t;
      if (!this.fired && this.stateT >= fireAt) {
        this.fired = true;
        this.K.down = 1; this.K.glow = 1;
        this.drawKey(this.K, true);
        const job = this.queue.shift();
        job?.onPressed?.();
      }
      if (this.stateT >= end) { this.pressLeg = null; this.setState('idle'); this.actT = 0.6; }
    }

    // ---------------------------------------------------------- 歩く（CPG + MuJoCo で測った速度）
    this.dL = approach(this.dL, drive ? drive[0] : 0, dt, 0.04);
    this.dR = approach(this.dR, drive ? drive[1] : 0, dt, 0.04);
    this.cpg.step(dt, this.dL, this.dR);
    if (Math.abs(this.dL) + Math.abs(this.dR) > 0.02) {
      const v = this.loco.at(this.dL, this.dR);
      this.yaw += v.wz * dt;
      this.x += (Math.cos(this.yaw) * v.vx - Math.sin(this.yaw) * v.vy) * dt;
      this.y += (Math.sin(this.yaw) * v.vx + Math.cos(this.yaw) * v.vy) * dt;
    }
  }

  loop = () => {
    requestAnimationFrame(this.loop);
    if (!this.ready) return;
    const now = performance.now();
    const raw = Math.min(0.05, (now - (this._last || now)) / 1000);
    this._last = now;
    const dt = raw * this.speed;
    // 0.02 秒刻みで動きを進める（フレームが粗くても回りすぎ・行き過ぎない）
    const nSub = Math.max(1, Math.ceil(dt / 0.02));
    for (let s = 0; s < nSub; s++) this.control(dt / nSub);

    // キーの沈みと光
    for (const K of Object.values(this.keys)) {
      if (K.glow > 0) {
        K.glow = Math.max(0, K.glow - raw / 0.9);
        if (K.glow === 0) this.drawKey(K, false);
      }
      K.down = Math.max(0, K.down - raw / 0.35);
      K.mesh.position.z = BASE_TOP + KEY_H / 2 - 0.025 * Math.sin(Math.PI * Math.min(1, K.down) * 0.5);
      K.top.emissiveIntensity = 0.55 * K.glow;
    }

    // ---------------------------------------------------------- 待っている間の仕草
    const busy = this.state !== 'idle' || this.queue.length > 0;
    this.actT -= dt;
    if (!busy && this.actT <= 0) {
      const r = Math.random();
      this.act = r < 0.35 ? 'rub' : r < 0.6 ? 'groom' : 'stand';
      this.actT = this.act === 'stand' ? rnd(0.8, 2.0) : rnd(1.4, 2.8);
    }
    if (busy) this.act = 'stand';
    const W = this.w;
    W.groom = approach(W.groom, this.act === 'groom' ? 1 : 0, dt, 0.12);
    W.rub = approach(W.rub, this.act === 'rub' ? 1 : 0, dt, 0.1);
    if (this.act === 'groom') { this.groomPh += dt * TAU * 5.5; this.groomSlow += dt * TAU * 0.35; }
    if (this.act === 'rub') this.rubPh += dt * TAU * 6.5;

    // ---------------------------------------------------------- 脚
    const a = this._a ??= new Array(7);
    LEGS.forEach((leg, i) => {
      this.cpg.angles(i, a);
      const front = leg[1] === 'f';
      const mix = (pose, w) => { if (w > 0.001) for (let d = 0; d < 7; d++) a[d] += (pose[d] - a[d]) * Math.min(1, w); };
      if (front && W.groom > 0.001) {
        const sgn = leg[0] === 'l' ? 1 : -1, ph = this.groomPh + (sgn > 0 ? 0 : Math.PI * 0.9);
        const m = clamp(0.2 + 0.9 * Math.sin(this.groomSlow), 0, 1);
        const tgt = [lerp(0.62 + 0.1 * Math.sin(ph), 0.86 + 0.05 * Math.cos(ph), m),
          sgn * lerp(0.28 + 0.1 * Math.cos(ph), 0.04 + 0.05 * Math.sin(ph), m),
          lerp(0.16 + 0.22 * Math.sin(ph), -0.24 + 0.05 * Math.cos(ph), m)];
        outsideHead(tgt);
        const sol = this.body.ik(leg, tgt, this.ikGroom[leg] || this.poses[leg].groom, this.neutral[i], 3, 0.02);
        this.ikGroom[leg] = sol; mix(sol, W.groom);
      } else this.ikGroom[leg] = null;
      if (front && W.rub > 0.001) {
        const sgn = leg[0] === 'l' ? 1 : -1, ph = this.rubPh + (sgn > 0 ? 0 : Math.PI);
        const tgt = [0.9 + 0.06 * Math.sin(ph), sgn * (0.02 + 0.07 * Math.sin(ph)), -0.68 + 0.05 * Math.cos(ph)];
        const sol = this.body.ik(leg, tgt, this.ikRub[leg] || this.poses[leg].rub, this.neutral[i], 3, 0.02);
        this.ikRub[leg] = sol; mix(sol, W.rub);
      } else this.ikRub[leg] = null;
      this.body.setLeg(leg, a);
      if (leg === this.pressLeg && this.state === 'press') {        // キーを押す前脚
        const tgt = this.pressTarget(this.stateT);
        this.pressIk = this.body.ik(leg, tgt, this.pressIk || this.body.getLeg(leg), this.neutral[i], 7, 0.012);
        this.body.setLeg(leg, this.pressIk);
      }
      if (front) this.keepOutOfBody(leg, i);
    });
    if (this.state !== 'press') this.pressIk = null;

    // 跗節（脚の先の 5 節）: 地面では平ら、持ち上げると丸まる
    for (const leg of LEGS) {
      const T = this.tars[leg], tip = this.body.legTip(leg);
      T.lift = approach(T.lift, clamp((tip[2] - T.z0) / 0.28, 0, 1), dt, 0.05);
      T.seg.forEach((j, s) => {
        if (!j) return;
        const d = s / 3;
        j.q = -0.037 + 0.04 * Math.sin(this.t * 1.9 + T.ph) * 0.5 + T.lift * (0.2 + 0.18 * d)
          + 0.02 * Math.sin(this.t * (4.3 + 1.7 * s) + T.ph + s);
      });
    }

    // ---------------------------------------------------------- 頭と口
    const jset = (n, v) => { const j = this.body.joints[n]; if (j) j.q = v; };
    const t = this.t;
    jset('c_head-l_pedicel-pitch', 0.1 * Math.sin(t * 2.3) + 0.15 * Math.max(0, Math.sin(t * 1.7)) ** 8);
    jset('c_head-r_pedicel-pitch', 0.1 * Math.sin(t * 2.3 + 2) + 0.15 * Math.max(0, Math.sin(t * 1.7 + 1.9)) ** 8);
    jset('c_rostrum-c_haustellum-pitch', 0.05 * Math.sin(t * 3.1));
    const [pr, py, pp] = this.jerk.step(dt);
    // キーを押すときは押す先を見る
    let lookYaw = 0;
    if (this.state === 'press' && this.K) { const [lx, ly] = this.keyLocal(this.K); lookYaw = clamp(Math.atan2(ly, lx), -0.4, 0.4) * 0.6; }
    this.headYaw = approach(this.headYaw || 0, lookYaw, dt, 0.15);
    jset('c_thorax-c_head-yaw', this.headYaw + py);
    jset('c_thorax-c_head-roll', pr);
    jset('c_thorax-c_head-pitch', (this.state === 'press' ? 0.12 : 0) + pp + (W.groom > 0.01 ? 0.1 * Math.sin(this.groomPh * 0.5) * W.groom : 0));

    // 体の向きと位置（押すときは少し前のめり）
    const lean = this.state === 'press' ? Math.sin(Math.PI * clamp(this.stateT / 0.9, 0, 1)) : 0;
    const q = this._q ??= new THREE.Quaternion(), q2 = this._q2 ??= new THREE.Quaternion();
    q.setFromAxisAngle(AZ, this.yaw);
    q2.setFromAxisAngle(AY, 0.06 * lean - 0.05 * W.groom);
    this.body.root.quaternion.copy(q).multiply(q2);
    this.body.root.position.set(this.x, this.y, this.z0 + Math.sin(this.t * 2.3) * 0.008 - 0.03 * lean);
    this.body.update();

    // ---------------------------------------------------------- カメラ: キーボード全体とハエ
    const tx = this.x * 0.3, ty = this.y * 0.3 - 0.35;
    this.look.x += (tx - this.look.x) * Math.min(1, raw * 1.5);
    this.look.y += (ty - this.look.y) * Math.min(1, raw * 1.5);
    this.look.z = 0.3;
    const asp = this.camera.aspect, dist = 13.8 * clamp(1.5 / asp, 1, 1.9);
    this.camera.position.set(this.look.x + 0.8, this.look.y - dist * 0.72, dist * 0.78);
    this.camera.lookAt(this.look);
    this.renderer.render(this.scene, this.camera);
  };

  // 脚が体を突き抜けないように（flag.js と同じ）
  legPoints(leg) {
    const chain = this.body.chains[leg], pts = [], p = [0, 0, 0], q = [1, 0, 0, 0];
    chain.forEach((b, k) => {
      rotAdd(q, b.pos, p);
      if (k >= 1) pts.push(p.slice());
      mulIn(q, b.quat);
      for (const j of b.joints) mulAxisIn(q, j.axis, j.q);
    });
    rotAdd(q, chain[chain.length - 1].tip, p);
    pts.push(p.slice());
    return pts;
  }
  keepOutOfBody(leg, i) {
    for (let iter = 0; iter < 4; iter++) {
      const pts = this.legPoints(leg);
      let push = null, deepest = 0;
      for (let k = 1; k < pts.length; k++) {
        const A = pts[k - 1], Bp = pts[k];
        for (const u of [0.5, 1]) {
          const x = A[0] + (Bp[0] - A[0]) * u, y = A[1] + (Bp[1] - A[1]) * u, z = A[2] + (Bp[2] - A[2]) * u;
          for (const E of BODY_SHAPES) {
            if (E.head ? k < 2 : k < 3) continue;
            const dx = (x - E.c[0]) / E.r[0], dy = (y - E.c[1]) / E.r[1], dz = (z - E.c[2]) / E.r[2];
            const d = Math.hypot(dx, dy, dz);
            if (d >= 1 || 1 - d <= deepest) continue;
            deepest = 1 - d;
            const s = 1 / Math.max(d, 1e-3) - 1;
            push = [dx * E.r[0] * (s + 0.12), dy * E.r[1] * (s + 0.12), dz * E.r[2] * (s + 0.12)];
          }
        }
      }
      if (!push) return;
      const tip = this.body.legTip(leg);
      const tgt = [tip[0] + push[0], tip[1] + push[1], tip[2] + push[2]];
      this.body.setLeg(leg, this.body.ik(leg, tgt, this.body.getLeg(leg), this.neutral[i], 6, 0.005));
    }
  }
}

// ---------------------------------------------------------------- 小道具
function roundedSlab(w, h, depth, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
}

// 体を楕円体で近似（胸の座標系。flag.js の値）
const BODY_SHAPES = [
  { c: [0.27, 0, 0.08], r: [0.36, 0.56, 0.5], head: true },
  { c: [0.3, 0, -0.38], r: [0.32, 0.26, 0.3], head: true },
  { c: [-0.58, 0, 0], r: [0.86, 0.47, 0.86] },
  { c: [-1.55, 0, -0.18], r: [0.8, 0.5, 0.5] },
];
function outsideHead(p, grow = 1.25) {
  for (const E of BODY_SHAPES) {
    if (!E.head) continue;
    const dx = (p[0] - E.c[0]) / E.r[0], dy = (p[1] - E.c[1]) / E.r[1], dz = (p[2] - E.c[2]) / E.r[2];
    const d = Math.hypot(dx, dy, dz);
    if (d >= grow || d < 1e-6) continue;
    const k = grow / d;
    p[0] = E.c[0] + dx * k * E.r[0]; p[1] = E.c[1] + dy * k * E.r[1]; p[2] = E.c[2] + dz * k * E.r[2];
  }
  return p;
}
function mulAxisIn(q, ax, ang) {
  const s = Math.sin(ang / 2), bw = Math.cos(ang / 2), bx = ax[0] * s, by = ax[1] * s, bz = ax[2] * s;
  const aw = q[0], a1 = q[1], a2 = q[2], a3 = q[3];
  q[0] = aw * bw - a1 * bx - a2 * by - a3 * bz; q[1] = aw * bx + a1 * bw + a2 * bz - a3 * by;
  q[2] = aw * by - a1 * bz + a2 * bw + a3 * bx; q[3] = aw * bz + a1 * by - a2 * bx + a3 * bw;
}
function mulIn(q, b) {
  const aw = q[0], a1 = q[1], a2 = q[2], a3 = q[3];
  q[0] = aw * b[0] - a1 * b[1] - a2 * b[2] - a3 * b[3]; q[1] = aw * b[1] + a1 * b[0] + a2 * b[3] - a3 * b[2];
  q[2] = aw * b[2] - a1 * b[3] + a2 * b[0] + a3 * b[1]; q[3] = aw * b[3] + a1 * b[2] - a2 * b[1] + a3 * b[0];
}
function rotAdd(q, v, p) {
  const w = q[0], x = q[1], y = q[2], z = q[3], a = v[0], b = v[1], c = v[2];
  const ix = w * a + y * c - z * b, iy = w * b + z * a - x * c, iz = w * c + x * b - y * a, iw = -x * a - y * b - z * c;
  p[0] += ix * w + iw * -x + iy * -z - iz * -y; p[1] += iy * w + iw * -y + iz * -x - ix * -z; p[2] += iz * w + iw * -z + ix * -y - iy * -x;
}
function solvePoses(body, cpg) {
  const out = {};
  LEGS.forEach((leg, i) => {
    const sgn = leg[0] === 'l' ? 1 : -1, n = cpg.neutral(i);
    out[leg] = {};
    for (const [name, byPos] of Object.entries(POSE_TARGETS)) {
      const t = byPos[leg[1]];
      out[leg][name] = t ? body.ik(leg, [t[0], sgn * t[1], t[2]], n, n, 60, 0.02) : n;
    }
  });
  LEGS.forEach((leg, i) => body.setLeg(leg, cpg.neutral(i)));
  body.update();
  return out;
}

const AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
const approach = (v, to, dt, tau) => v + (to - v) * (1 - Math.exp(-dt / tau));
