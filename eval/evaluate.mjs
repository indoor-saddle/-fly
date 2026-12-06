/*
 * 評価ツール（Phase 1）
 *
 *   node eval/evaluate.mjs --domain D1
 *   node eval/evaluate.mjs --domain D2 --model models/xxx.bin.gz --trials 20 --full-trials 30
 *   node eval/evaluate.mjs --domain D3 --model models/xxx.bin.gz --limit 50
 *   node eval/evaluate.mjs --domain D1 --quick            # 動作確認用（試行数を少なく）
 *
 * 出すもの:
 *   1. ステップ正答率（正しい途中回答を与えた時、次のキーが合うか）× 試行数、信頼区間つき
 *   2. 回答段階ごとの内訳
 *   3. ベースライン（最頻キー / 回答段階だけ）との比較
 *   4. 全文正答率（自力で最後まで打ち、完全一致したか）
 * 結果は results/ に JSON で保存（設定・データ・モデルのハッシュつき）
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { loadConfig, parseArgs, readJSONL, dataFile, saveResult, sha16, rootPath, applyModelConfig } from "../core/common.mjs";
import { createBrain } from "../core/brain.mjs";
import { phaseLabel } from "../core/phase.mjs";
import { fitBaselines } from "./baselines.mjs";
import { rate } from "./stats.mjs";

const args = parseArgs();
const cfg = await loadConfig(args);
const domain = String(args.domain ?? "D1").toUpperCase();
const quick = !!args.quick;
const T = Number(args.trials ?? (quick ? 3 : cfg.eval.stepTrials));
const F = Number(args["full-trials"] ?? (quick ? 3 : cfg.eval.fullTrials));
const limit = args.limit ? Number(args.limit) : Infinity;

let modelFile = null;
if (args.model) {
    modelFile = path.resolve(args.model);
    if (!existsSync(modelFile)) throw new Error(`モデルがありません: ${modelFile}`);
    await applyModelConfig(cfg, modelFile);      // 学習時の設定に揃える
}
const B = await createBrain(cfg);
let modelInfo = { file: null, note: "untrained (all gains = 1)" };
if (modelFile) modelInfo = { file: modelFile, sha: await sha16(modelFile), gains: await B.loadGains(modelFile) };
console.log(`domain ${domain} | model ${modelInfo.file ?? modelInfo.note} | readout ${B.mode} | encoder ${cfg.encoder.name} salt ${cfg.encoder.salt} | look ${cfg.sim.lookMs}ms | seed ${cfg.sim.seed}`);

const result = { domain, config: cfg, model: modelInfo, data: {}, trials: { step: T, full: F } };
const started = Date.now();
const eta = (done, total) => {
    const s = (Date.now() - started) / 1000, left = done ? s / done * (total - done) : 0;
    return `${done}/${total}  ${s.toFixed(0)}s elapsed, ~${left.toFixed(0)}s left`;
};

if (domain === "D1" || domain === "D2") {
    const problems = (await readJSONL(dataFile(`${domain}_problems.jsonl`))).slice(0, limit);
    const ids = new Set(problems.map(p => p.id));
    const steps = (await readJSONL(dataFile(`${domain}_steps.jsonl`))).filter(s => ids.has(s.problem));
    result.data = { problems: await sha16(dataFile(`${domain}_problems.jsonl`)), count: problems.length, steps: steps.length };

    // ---- ベースライン（学習に使う行で作る。--baseline-from で別ドメインも可）
    const bDom = String(args["baseline-from"] ?? domain).toUpperCase();
    const bl = fitBaselines(await readJSONL(dataFile(`${bDom}_steps.jsonl`)));

    // ---- 1. ステップ正答率
    console.log(`\n[1] step accuracy: ${steps.length} steps × ${T} trials`);
    const rows = [];
    let hit = 0, n = 0, bMaj = 0, bPh = 0;
    const byPhase = {};
    for (const [i, s] of steps.entries()) {
        const picks = {};
        let h = 0, marginSum = 0;
        for (let t = 0; t < T; t++) {
            const d = B.decide(B.look(s).drive);
            picks[d.key] = (picks[d.key] ?? 0) + 1;
            if (d.key === s.next) h++;
            marginSum += d.margin;
        }
        hit += h; n += T;
        const ph = phaseLabel(s.prefix);
        const P = (byPhase[ph] ??= { hit: 0, n: 0, bPhase: 0, rows: 0 });
        P.hit += h; P.n += T; P.rows++;
        const bp = bl.phase(s) === s.next, bm = bl.majority(s) === s.next;
        if (bp) { bPh++; P.bPhase++; }
        if (bm) bMaj++;
        rows.push({ problem: s.problem, prefix: s.prefix, next: s.next, phase: ph, hit: h, trials: T,
                    picks, meanMargin: +(marginSum / T).toFixed(4), baselinePhase: bl.phase(s) });
        if ((i + 1) % 25 === 0 || i + 1 === steps.length) process.stdout.write(`\r  ${eta(i + 1, steps.length)}   `);
    }
    console.log();
    const stepRate = rate(hit, n);
    console.log(`  brain            ${stepRate.text}`);
    console.log(`  baseline phase   ${rate(bPh, steps.length).text}   ← 数値を見ずに構文だけで当てた場合`);
    console.log(`  baseline majority ${rate(bMaj, steps.length).text}`);
    console.log("\n[2] by phase                brain                       phase-baseline");
    for (const [ph, P] of Object.entries(byPhase))
        console.log(`  ${ph.padEnd(14)} ${rate(P.hit, P.n).text.padEnd(30)} ${P.bPhase}/${P.rows}`);
    const worst = [...rows].sort((a, b) => a.hit - b.hit).slice(0, 8);
    console.log("\n  worst steps:");
    for (const r of worst) console.log(`   ${r.problem} | "${r.prefix}" → ${r.next}: ${r.hit}/${r.trials}  picks ${JSON.stringify(r.picks)}`);
    result.step = { brain: stepRate, baselinePhase: rate(bPh, steps.length), baselineMajority: rate(bMaj, steps.length),
                    baselineFrom: bDom, byPhase, rows };

    // ---- 4. 全文正答率
    console.log(`\n[3] full answers: ${problems.length} problems × ${F} trials (free-running)`);
    let fh = 0, fn = 0;
    const full = [];
    const t2 = Date.now();
    for (const [i, p] of problems.entries()) {
        const outs = {};
        let h = 0;
        for (let t = 0; t < F; t++) {
            const a = B.answerTerm(p.c, p.n);
            const out = a.ended ? a.answer : `${a.answer}…(no END)`;
            outs[out] = (outs[out] ?? 0) + 1;
            if (a.ended && a.answer === p.answer) h++;
        }
        fh += h; fn += F;
        full.push({ id: p.id, expr: p.expr, answer: p.answer, hit: h, trials: F, outputs: outs });
        process.stdout.write(`\r  ${i + 1}/${problems.length}  ${((Date.now() - t2) / 1000).toFixed(0)}s   `);
    }
    console.log();
    result.full = { brain: rate(fh, fn), rows: full };
    console.log(`  brain full-answer ${result.full.brain.text}`);
    for (const r of full.filter(r => r.hit < r.trials).slice(0, 8)) {
        const top = Object.entries(r.outputs).sort((a, b) => b[1] - a[1]).slice(0, 3);
        console.log(`   ${r.expr} → ${r.answer}: ${r.hit}/${r.trials}  ${JSON.stringify(top)}`);
    }
} else if (domain === "D3") {
    // 多項式: JS が項を1つずつ見せ、脳が各項の答えを打つ。0 の項は省いて " + " でつなぐ
    const problems = (await readJSONL(dataFile("D3_problems.jsonl"))).slice(0, limit);
    result.data = { problems: await sha16(dataFile("D3_problems.jsonl")), count: problems.length };
    const Fd = Number(args["full-trials"] ?? (quick ? 1 : 5));
    console.log(`\n[3] D3 full answers: ${problems.length} problems × ${Fd} trials`);
    let fh = 0, fn = 0;
    const full = [];
    for (const [i, p] of problems.entries()) {
        const outs = {};
        let h = 0;
        for (let t = 0; t < Fd; t++) {
            const parts = p.terms.map(({ c, n }) => B.answerTerm(c, n));
            const ok = parts.every(a => a.ended);
            const joined = parts.map(a => a.answer).filter(s => s !== "0").join(" + ") || "0";
            const out = ok ? joined : `${joined}…(no END)`;
            outs[out] = (outs[out] ?? 0) + 1;
            if (ok && joined === p.answer) h++;
        }
        fh += h; fn += Fd;
        full.push({ id: p.id, expr: p.expr, answer: p.answer, hit: h, trials: Fd, outputs: outs });
        process.stdout.write(`\r  ${eta(i + 1, problems.length)}   `);
    }
    console.log();
    result.full = { brain: rate(fh, fn), rows: full };
    console.log(`  brain full-answer ${result.full.brain.text}`);
} else {
    throw new Error(`--domain は D1 / D2 / D3 のどれかです`);
}

result.seconds = (Date.now() - started) / 1000;
const tag = args.tag ?? `eval_${domain}_${cfg.encoder.name}_s${cfg.sim.seed}`;
console.log(`\nsaved ${path.relative(rootPath(), await saveResult(tag, result))}`);
