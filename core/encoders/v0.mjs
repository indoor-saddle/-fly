/*
 * Encoder v0（Phase 1 用の仮エンコーダ）
 * 目的は「評価ツールが動くこと」と「比較の基準点」。性能は期待しない。
 * Phase 2 で v1 以降を新しく作り、同じ評価ツールで比べる。
 *
 * 入力: { c, n, prefix }   出力: [{ idx: ALPNのモデル番号, strength }]
 * ここで微分の計算（n-1、c*n）はしない。
 */
import { hashString, mulberry32 } from "../util.mjs";
import { phaseLabel } from "../phase.mjs";

function addFeature(active, label, alpn, amount, salt) {
    const rng = mulberry32(hashString(`${salt}|${label}`));
    const chosen = new Set();
    while (chosen.size < Math.min(amount, alpn.length)) chosen.add(alpn[Math.floor(rng() * alpn.length)]);
    for (const i of chosen) active.set(i, (active.get(i) ?? 0) + 1);
}

export function encode({ c, n, prefix }, { alpn, cfg }) {
    const k = cfg.encoder.alpnPerFeature ?? 12, salt = cfg.encoder.salt ?? 0;
    const active = new Map();
    addFeature(active, "bias", alpn, k, salt);
    addFeature(active, `c:${c}`, alpn, k, salt);
    addFeature(active, `n:${n}`, alpn, k, salt);
    addFeature(active, `phase:${phaseLabel(prefix)}`, alpn, k, salt);
    if (prefix.length) addFeature(active, `last:${prefix.at(-1)}`, alpn, k, salt);
    return [...active].map(([idx, strength]) => ({ idx, strength }));
}
