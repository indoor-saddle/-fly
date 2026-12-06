/*
 * キノコ体ブレインの本体（ブラウザと Node で共通。Node 専用の import をしないこと）
 *
 *   const B = await buildBrain({ FlyBrain, mb, graph, wasm, cfg });
 *   B.look({ c: 3, n: 4, prefix: "12*x^" })  → { drive, kc, activeKC }
 *   B.decide(drive)                           → { key, margin, top }
 *   B.answerTerm(3, 4)                         → 自力で最後まで打つ
 *   B.practise(state, nextKey)                 → 1 ステップ学習
 *
 * Node からは core/brain.mjs の createBrain()、ブラウザからは web/brain-worker.js が使う。
 * 同じコードなので、評価の数字とブラウザのハエの答えは同じ仕組みで出る。
 */
import { KEYS } from "./util.mjs";
import { getEncoder } from "./encoders/index.mjs";

export async function buildBrain({ FlyBrain, mb, graph, wasm, cfg, log = () => {}, onProgress }) {
    const brain = await FlyBrain.load({ graph, wasm, onProgress });

    // ---- ニューロン群
    const keysOf = p => Object.keys(mb.groups).filter(k => k.startsWith(p)).sort();
    const collect = p => keysOf(p).flatMap(k => mb.groups[k].idx);
    const KC = collect("kc:"), MBON = collect("mbon:"), DAN = collect("dan:"),
          MBIN = collect("mbin:"), ALPN = collect("alpn:");
    // 糸球体（ALPN の型）ごとのまとまり。Phase 2 のエンコーダで使う
    const glomeruli = Object.fromEntries(keysOf("alpn:").map(k => [k.slice(5), mb.groups[k].idx]));

    // ---- キノコ体まわり以外を停止
    const inside = new Set([...KC, ...MBON, ...DAN, ...MBIN, ...ALPN]);
    const outside = [];
    for (let i = 0; i < brain.n; i++) if (!inside.has(i)) outside.push(i);
    brain.silence(outside, true, { byIndex: true });

    // ---- MBON を出力群に割り当て（KC 入力数が均等になるよう貪欲に）
    //  readout.mode = "single" : キーごとに 1 群（14 群）。drive が低いキーほど押したい
    //  readout.mode = "paired" : キーごとに「近づく群 AP」と「避ける群 AV」の 2 群（28 群）
    //                            押したさ = AP の drive − AV の drive（大きいほど押したい）
    const mode = cfg.readout?.mode ?? "single";
    if (!["single", "paired"].includes(mode)) throw new Error(`readout.mode は single か paired です: ${mode}`);
    const mbonSet = new Set(MBON), kcIn = new Map(MBON.map(m => [m, 0]));
    for (const kc of KC) for (const post of brain.outgoing(kc, { byIndex: true }).post)
        if (mbonSet.has(post)) kcIn.set(post, kcIn.get(post) + 1);
    const groups = mode === "single"
        ? KEYS.map(key => ({ key, role: "key", cells: [], inputs: 0 }))
        : KEYS.flatMap(key => [{ key, role: "AP", cells: [], inputs: 0 }, { key, role: "AV", cells: [], inputs: 0 }]);
    for (const m of [...MBON].sort((a, b) => (kcIn.get(b) - kcIn.get(a)) || (a - b))) {
        let t = groups[0];
        for (const g of groups) if (g.inputs < t.inputs) t = g;
        t.cells.push(m); t.inputs += kcIn.get(m);
    }
    const P = cfg.plasticity;
    brain.setPlasticity({ pre: KC, groups: groups.map(g => ({ post: g.cells, modulators: [] })), eta: 0, ...P });
    const gi = (k, role) => mode === "single" ? k : 2 * k + (role === "AP" ? 0 : 1);

    log(`brain: KC ${KC.length}, MBON ${MBON.length}, ALPN ${ALPN.length}, silenced ${outside.length}`);

    // エンコーダは look のたびに cfg から引く（スイープで設定を差し替えられるように）
    const ctx = { alpn: ALPN, glomeruli, cfg };
    // look ごとの乱数 seed は設定 seed から決まる → 同じ設定なら同じ結果
    let lookSeed = (cfg.sim.seed >>> 0) * 1000003;

    function stimulate(state) {
        brain.clearStimuli();
        const buckets = new Map();
        for (const { idx, strength } of getEncoder(cfg.encoder.name).encode(state, ctx)) {
            if (!buckets.has(strength)) buckets.set(strength, []);
            buckets.get(strength).push(idx);
        }
        for (const [s, ns] of buckets) brain.stimulate(ns, cfg.sim.baseHz * s, { byIndex: true });
    }

    function look(state) {
        stimulate(state);
        brain.setPlasticityParams({ eta: 0, ...P });
        brain.reset(++lookSeed);
        brain.run(cfg.sim.lookMs, { events: false });
        const counts = brain.counts();
        const spikes = new Uint16Array(KC.length);
        const active = [];
        for (let i = 0; i < KC.length; i++) {
            const s = counts[KC[i]];
            if (s > 0) { spikes[i] = Math.min(s, 65535); active.push(i); }
        }
        return { drive: brain.driveByGroup(KC, spikes), kc: Uint32Array.from(active), activeKC: active.length };
    }

    // 各キーの「押したさ」スコア（大きいほど押したい）
    //   single : −drive（ドーパミンで抑圧されたキー群ほど押したい）
    //   paired : AP の drive − AV の drive（「避ける」出力が抑圧されたキーほど押したい）
    function scores(drive) {
        return KEYS.map((_, k) => mode === "single" ? -drive[k] : drive[gi(k, "AP")] - drive[gi(k, "AV")]);
    }
    function decide(drive) {
        const s = scores(drive);
        const order = [...s.keys()].sort((a, b) => s[b] - s[a] || a - b);
        return {
            key: KEYS[order[0]], index: order[0], second: order[1],
            margin: s[order[0]] - s[order[1]],
            top: order.slice(0, 3).map(i => ({ key: KEYS[i], score: +s[i].toFixed(4) })),
        };
    }

    // ---- 学習（Phase 3）
    // 直前の look の KC 活動の痕跡（trace）が残っている間にドーパミンを与える。
    // ドーパミンが入った群では、活動していた KC からのシナプスが抑圧される（FlyBrain の規則）。
    //   single : 正解キー群に +1（押したくなる）、競合キー群に −1（負 = 増強。生理的には近似）
    //   paired : 正解キーの AV 群に +1（避けにくくなる）、競合キーの AP 群に +1（近づきにくくなる）
    //            → 正のドーパミンだけで両方向の学習ができる
    function reinforce(correctIdx, competitorIdx) {
        const L = cfg.learn;
        const pulses = mode === "single"
            ? [[gi(correctIdx), L.dopamine], [gi(competitorIdx), -L.dopamine]]
            : [[gi(correctIdx, "AV"), L.dopamine], [gi(competitorIdx, "AP"), L.dopamine]];
        brain.setPlasticityParams({ ...P, eta: L.eta });
        for (const [g, lv] of pulses) brain.dopamine(g, lv);
        brain.run(L.feedbackMs, { events: false });
        for (const [g] of pulses) brain.dopamine(g, 0);
        brain.setPlasticityParams({ ...P, eta: 0 });
    }

    /**
     * 1 ステップの練習（誤差駆動）
     *   間違えた時、または正解でも margin が小さい時だけ学習する。
     *   競合キー = 間違えた時は選んだキー、正解の時は 2 番目のキー。
     */
    function practise(state, nextKey) {
        const correctIdx = KEYS.indexOf(nextKey);
        if (correctIdx < 0) throw new Error(`unknown key ${nextKey}`);
        const d = decide(look(state).drive);
        const ok = d.index === correctIdx;
        const learned = !ok || d.margin < cfg.learn.marginMin;
        if (learned) reinforce(correctIdx, ok ? d.second : d.index);
        return { ok, learned, picked: d.key, margin: d.margin };
    }

    function gainStats() {
        const g = brain.exportGains();
        let atMin = 0, atMax = 0, changed = 0;
        for (const v of g) { if (v <= P.gainMin + 1e-4) atMin++; else if (v >= P.gainMax - 1e-4) atMax++; if (v !== 1) changed++; }
        return { total: g.length, changed, atMin, atMax,
                 groupMean: groups.map((gr, i) => ({ key: gr.key, role: gr.role, mean: +brain.gain(i).toFixed(3) })) };
    }

    // 1 項を自力で最後まで打つ（JS は押されたキーを並べるだけ）
    function answerTerm(c, n, { maxKeys = cfg.decode.maxKeys } = {}) {
        let prefix = "";
        const trace = [];
        for (let i = 0; i < maxKeys; i++) {
            const d = decide(look({ c, n, prefix }).drive);
            trace.push({ prefix, key: d.key, margin: +d.margin.toFixed(4), top: d.top });
            if (d.key === "END") return { answer: prefix, ended: true, trace };
            prefix += d.key;
        }
        return { answer: prefix, ended: false, trace };
    }

    function importGains(g) { brain.importGains(g); return g.length; }

    return {
        brain, KC, MBON, ALPN, glomeruli, groups, KEYS, mode,
        look, decide, scores, answerTerm, practise, gainStats, importGains,
        exportGains: () => brain.exportGains(),
        plasticCount: () => brain.exportGains().length,
    };
}
