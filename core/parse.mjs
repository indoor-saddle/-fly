// 入力式の読み取り（JS の「目」の担当）
// 式を項に分け、各項の係数 c と指数 n を読むだけ。微分の計算はしない。
//   受け付ける項:  5   x   7*x   x^3   4*x^9   （c = 1..9, n = 0..9）
const TERM = /^(?:(\d+)\*?)?(x(?:\^(\d+))?)?$/;

export function parseTerm(raw) {
    const t = raw.replace(/\s+/g, "");
    const m = TERM.exec(t);
    if (!t || !m || (!m[1] && !m[2])) throw new Error(`読めない項です: "${raw}"`);
    const c = m[1] ? Number(m[1]) : 1;
    const n = m[2] ? (m[3] !== undefined ? Number(m[3]) : 1) : 0;
    return { c, n, text: t };
}

export function parsePolynomial(expr) {
    const terms = expr.split("+").map(parseTerm);
    const seen = new Set();
    for (const { c, n, text } of terms) {
        if (c < 1 || c > 9 || n < 0 || n > 9)
            throw new Error(`範囲外の項です: ${text}（係数 1〜9、指数 0〜9 のみ対応）`);
        if (seen.has(n)) throw new Error(`同じ次数の項が2つあります: x^${n}（まとめてから入力してください）`);
        seen.add(n);
    }
    return terms;
}
