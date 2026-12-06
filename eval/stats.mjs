// 統計の小道具
/** Wilson の 95% 信頼区間 [lo, hi]（0〜1） */
export function wilson(k, n, z = 1.96) {
    if (!n) return [0, 1];
    const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n);
    const r = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
    return [Math.max(0, (c - r) / d), Math.min(1, (c + r) / d)];
}
export const pct = v => (100 * v).toFixed(1) + "%";
export function rate(k, n) {
    const [lo, hi] = wilson(k, n);
    return { k, n, p: n ? k / n : 0, lo, hi, text: `${k}/${n} = ${pct(n ? k / n : 0)} [${pct(lo)}–${pct(hi)}]` };
}
