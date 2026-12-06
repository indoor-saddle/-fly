// KC 分離度の計算本体（separability.mjs と sweep.mjs から使う）
export function jaccard(a, b) {
    let i = 0, j = 0, inter = 0;
    while (i < a.length && j < b.length) {
        if (a[i] === b[j]) { inter++; i++; j++; } else if (a[i] < b[j]) i++; else j++;
    }
    const uni = a.length + b.length - inter;
    return uni ? inter / uni : 1;
}
const mean = xs => xs.reduce((s, v) => s + v, 0) / (xs.length || 1);

/**
 * states: [{ c, n, prefix, next, problem }]
 * 各状態を reps 回見せ、self（再試行どうしの重なり）と
 * conflict（正解キーが違う状態のうち最も似ているものとの重なり）を返す
 */
export function measureSeparability(B, states, reps, { selfMin = 0.7, conflictMax = 0.4, onProgress } = {}) {
    const sets = states.map((s, i) => {
        const r = [];
        for (let k = 0; k < reps; k++) r.push(B.look(s).kc);
        onProgress?.(i + 1, states.length);
        return r;
    });
    const self = sets.map(r => mean(r.slice(1).map((x, k) => jaccard(r[k], x))));
    const cross = (a, b) => mean(sets[a].map((x, k) => jaccard(x, sets[b][k])));
    const report = states.map((s, a) => {
        let best = -1, bestJ = -1;
        for (let b = 0; b < states.length; b++) {
            if (b === a || states[b].next === s.next) continue;
            const j = cross(a, b);
            if (j > bestJ) { bestJ = j; best = b; }
        }
        return {
            problem: s.problem, prefix: s.prefix, next: s.next,
            activeKC: Math.round(mean(sets[a].map(x => x.length))),
            self: +self[a].toFixed(3), conflict: +bestJ.toFixed(3),
            conflictWith: best >= 0 ? `${states[best].problem} | "${states[best].prefix}" → ${states[best].next}` : null,
            gap: +(self[a] - bestJ).toFixed(3),
            pass: self[a] >= selfMin && bestJ <= conflictMax,
        };
    });
    // 読み出し可能性: 1回分の KC パターンを、他の回の平均と比べて最も似た状態の「正解キー」を当てられるか
    // （学習が理想的にうまくいった場合の上限の目安。1回分ずつ当てるので Poisson のぶれも込み）
    let decHit = 0, decN = 0;
    if (reps >= 2) for (let a = 0; a < states.length; a++) for (let k = 0; k < reps; k++) {
        let best = -1, bestS = -1;
        for (let b = 0; b < states.length; b++) {
            let s = 0, m = 0;
            for (let j = 0; j < reps; j++) { if (b === a && j === k) continue; s += jaccard(sets[a][k], sets[b][j]); m++; }
            if (s / m > bestS) { bestS = s / m; best = b; }
        }
        decN++; if (states[best].next === states[a].next) decHit++;
    }
    const summary = {
        decode: decN ? +(decHit / decN).toFixed(3) : null,
        total: report.length,
        activeKC: Math.round(mean(report.map(r => r.activeKC))),
        self: +mean(report.map(r => r.self)).toFixed(3),
        conflict: +mean(report.map(r => r.conflict)).toFixed(3),
        minGap: +Math.min(...report.map(r => r.gap)).toFixed(3),
        separable: report.filter(r => r.gap > 0.05).length,
        pass: report.filter(r => r.pass).length,
    };
    return { report, summary };
}
