/*
 * ベースライン（脳を使わない予測）
 * 脳の正答率は、必ずこれらと並べて報告する。
 *   majority : いつも最頻のキーを押す
 *   phase    : 回答段階（start / coef:1 / after-star …）ごとの最頻キーを押す
 *              → 数値を一切見ない。「構文だけ覚えた」状態の上限
 * fit には学習に使う行だけを渡すこと（評価用の行を混ぜない）
 */
import { phaseLabel } from "../core/phase.mjs";

const argmaxKey = counts => Object.entries(counts).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];

export function fitBaselines(trainRows) {
    const all = {}, byPhase = {};
    for (const r of trainRows) {
        all[r.next] = (all[r.next] ?? 0) + 1;
        const ph = phaseLabel(r.prefix);
        (byPhase[ph] ??= {})[r.next] = (byPhase[ph][r.next] ?? 0) + 1;
    }
    const top = argmaxKey(all);
    const phaseTop = Object.fromEntries(Object.entries(byPhase).map(([p, c]) => [p, argmaxKey(c)]));
    return {
        majority: () => top,
        phase: row => phaseTop[phaseLabel(row.prefix)] ?? top,
    };
}
