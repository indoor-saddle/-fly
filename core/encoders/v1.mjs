/*
 * Encoder v1（Phase 2）
 *
 * v0 からの変更点
 *   1. 全状態に共通の "bias" 特徴をなくした（共通部分は conflict を上げるだけ）
 *   2. 特徴を「糸球体単位」で割り当てられる（unit: "glom"）。
 *      実際の匂いは糸球体ごとに PN をまとめて動かすので、それに合わせる。
 *      unit: "alpn" なら v0 と同じくランダムな ALPN 単位。
 *   3. 特徴の種類ごとに大きさ（size）と強さ（gain）を別々に決められる。
 *      → 正解キーを決める数値（c, n）を、回答段階の特徴より目立たせられる
 *   4. 数値の符号を選べる（code）
 *        onehot : 値ごとに独立した特徴。記憶（今のゴール）には最も有利
 *        thermo : n≥1, n≥2, … を重ねる。似た数が似る（一般化の研究用。今は使わない）
 *
 *   5. 係数と指数の組の特徴（size.cn）。問題の見た目全体を1つの匂いとして見せる。
 *      係数だけが違う問題どうしが似すぎるのを防ぐ（D2 で必要になった）
 *
 * ここでも微分の計算（n-1、c*n）は一切しない。入力は c, n, 途中回答の形だけ。
 */
import { hashString, mulberry32 } from "../util.mjs";
import { phaseLabel } from "../phase.mjs";

function pickUnits(label, pool, size, salt) {
    const rng = mulberry32(hashString(`v1|${salt}|${label}`));
    const chosen = new Set();
    const k = Math.min(size, pool.length);
    while (chosen.size < k) chosen.add(Math.floor(rng() * pool.length));
    return [...chosen];
}

export function encode({ c, n, prefix }, { alpn, glomeruli, cfg }) {
    const E = cfg.encoder;
    const unit = E.unit ?? "glom";
    const size = { c: 4, n: 4, cn: 0, phase: 3, last: 2, ...(E.size ?? {}) };
    const gain = { c: 1, n: 1, cn: 1, phase: 1, last: 1, ...(E.gain ?? {}) };
    const code = E.code ?? "onehot";
    const salt = E.salt ?? 0;

    // 単位 = 糸球体（ALPN のまとまり）か、ALPN 1個
    const pool = unit === "glom" ? Object.values(glomeruli) : alpn.map(i => [i]);
    const active = new Map();
    const add = (label, kind) => {
        if (!size[kind] || !gain[kind]) return;
        for (const u of pickUnits(label, pool, size[kind], salt))
            for (const idx of pool[u]) active.set(idx, (active.get(idx) ?? 0) + gain[kind]);
    };
    const addNumber = (name, value) => {
        if (code === "onehot") add(`${name}=${value}`, name);
        else if (code === "thermo") { add(`${name}:present`, name); for (let v = 1; v <= value; v++) add(`${name}>=${v}`, name); }
        else throw new Error(`unknown code ${code}`);
    };

    addNumber("c", c);
    addNumber("n", n);
    // 係数と指数の組（「3*x^4 という見た目」全体の特徴）。size.cn = 0 なら使わない
    add(`cn=${c},${n}`, "cn");
    add(`phase:${phaseLabel(prefix)}`, "phase");
    if (prefix.length) add(`last:${prefix.at(-1)}`, "last");

    return [...active].map(([idx, strength]) => ({ idx, strength }));
}
