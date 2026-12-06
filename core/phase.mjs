// 途中回答の「形」だけから回答段階を判定する（数値は見ない）
// 出力表記は  係数  /  係数*x  /  係数*x^指数  の3種類
export function phaseOf(prefix) {
    let m;
    if (prefix === "") return { phase: "start", digits: 0 };
    if ((m = /^(\d+)$/.exec(prefix))) return { phase: "coef", digits: m[1].length };
    if (/^\d+\*$/.test(prefix)) return { phase: "after-star", digits: 0 };
    if (/^\d+\*x$/.test(prefix)) return { phase: "after-x", digits: 0 };
    if (/^\d+\*x\^$/.test(prefix)) return { phase: "after-caret", digits: 0 };
    if ((m = /^\d+\*x\^(\d+)$/.exec(prefix))) return { phase: "exp", digits: m[1].length };
    return { phase: "invalid", digits: 0 };     // ハエが文法外のキーを押した
}
export const phaseLabel = p => { const { phase, digits } = phaseOf(p); return digits ? `${phase}:${digits}` : phase; };
