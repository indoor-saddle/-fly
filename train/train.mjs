/*
 * 学習（Phase 3〜）
 *
 *   node train/train.mjs --domain D1 --out models/D1.bin.gz
 *   node train/train.mjs --domain D2 --out models/D2.bin.gz --init models/D1.bin.gz --epochs 60
 *
 * 各エポック: 全ステップを順番をシャッフルして1回ずつ練習（間違い・自信なしの時だけ学習）
 * --check-every エポックごとに、学習なしで
 *   ・ステップ正答率（各ステップ1回）
 *   ・全文正答率（各問題1回、自力で最後まで）
 * を測る。両方 100% が --patience 回続いたら終了。
 * 出力: モデル（gain の gzip）と、同じ名前の .json（設定・データ・履歴）
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { loadConfig, parseArgs, readJSONL, dataFile, sha16, mulberry32, applyModelConfig, deepMerge } from "../core/common.mjs";
import { createBrain } from "../core/brain.mjs";

const args = parseArgs();
const cfg = await loadConfig(args);
// 続きから学習する時は、元のモデルの設定を引き継ぐ。
// ただし --config を指定した場合は、その内容を最後にもう一度上書きする（エンコーダを変えて続きから学習できる）
if (args.init) {
    await applyModelConfig(cfg, path.resolve(String(args.init)));
    if (args.config) Object.assign(cfg, deepMerge(cfg, JSON.parse(await readFile(path.resolve(String(args.config)), "utf8"))));
}
if (args.eta) cfg.learn.eta = Number(args.eta);
if (args.margin) cfg.learn.marginMin = Number(args.margin);
if (args.mode) cfg.readout.mode = String(args.mode);
const domain = String(args.domain ?? "D1").toUpperCase();
const epochs = Number(args.epochs ?? 40);
const checkEvery = Number(args["check-every"] ?? 5);
const patience = Number(args.patience ?? 2);
const out = path.resolve(String(args.out ?? `models/${domain}_${cfg.readout.mode}.bin.gz`));

const problems = await readJSONL(dataFile(`${domain}_problems.jsonl`));
const steps = await readJSONL(dataFile(`${domain}_steps.jsonl`));
const B = await createBrain(cfg);
if (args.init) console.log(`init from ${args.init} (${await B.loadGains(path.resolve(String(args.init)))} gains)`);
console.log(`train ${domain}: ${problems.length} problems, ${steps.length} steps | readout ${B.mode} | eta ${cfg.learn.eta} margin ${cfg.learn.marginMin} | encoder ${cfg.encoder.name}`);

const rng = mulberry32((cfg.sim.seed >>> 0) ^ 0x5eed);
const shuffle = a => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };

function check() {
    let s = 0;
    for (const st of steps) if (B.decide(B.look(st).drive).key === st.next) s++;
    let f = 0;
    const wrong = [];
    for (const p of problems) {
        const a = B.answerTerm(p.c, p.n);
        if (a.ended && a.answer === p.answer) f++;
        else if (wrong.length < 5) wrong.push(`${p.expr}→${a.ended ? a.answer : a.answer + "…"}`);
    }
    return { step: s / steps.length, full: f / problems.length, wrong };
}

const history = [];
const t0 = Date.now();
let streak = 0, epoch = 0;
for (epoch = 1; epoch <= epochs; epoch++) {
    let ok = 0, learned = 0;
    for (const st of shuffle(steps)) { const r = B.practise(st, st.next); if (r.ok) ok++; if (r.learned) learned++; }
    const row = { epoch, onlineAcc: +(ok / steps.length).toFixed(3), updates: learned, sec: Math.round((Date.now() - t0) / 1000) };
    if (epoch % checkEvery === 0 || epoch === epochs) {
        const c = check();
        Object.assign(row, { checkStep: +c.step.toFixed(3), checkFull: +c.full.toFixed(3), wrong: c.wrong });
        streak = c.step === 1 && c.full === 1 ? streak + 1 : 0;
    }
    history.push(row);
    console.log(`epoch ${String(epoch).padStart(3)}  online ${(100 * row.onlineAcc).toFixed(1)}%  updates ${String(learned).padStart(4)}/${steps.length}` +
        (row.checkStep !== undefined ? `  | check step ${(100 * row.checkStep).toFixed(1)}%  full ${(100 * row.checkFull).toFixed(1)}%  ${row.wrong.join("  ")}` : "") +
        `   ${row.sec}s`);
    if (streak >= patience) { console.log(`stop: 100% が ${patience} 回続いたので終了`); break; }
}

const n = await B.saveGains(out);
const meta = {
    domain, epochsRun: Math.min(epoch, epochs), config: cfg,
    data: { problems: await sha16(dataFile(`${domain}_problems.jsonl`)), steps: await sha16(dataFile(`${domain}_steps.jsonl`)) },
    init: args.init ?? null, gains: n, gainStats: B.gainStats(), history,
};
await writeFile(out.replace(/\.bin\.gz$/, "") + ".json", JSON.stringify(meta, null, 1), "utf8");
console.log(`saved ${out}\n  評価: node eval/evaluate.mjs --domain ${domain} --model ${path.relative(process.cwd(), out)}`);
