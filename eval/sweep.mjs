/*
 * パラメータスイープ（Phase 2 の調整用）
 *
 *   node eval/sweep.mjs config/sweeps/phase2-a.json
 *   node eval/sweep.mjs config/sweeps/phase2-a.json --domain D2 --reps 4
 *
 * スイープファイルの形:
 *   { "base": { 設定の上書き }, "grid": { "encoder.size.n": [4, 8], "sim.lookMs": [400, 800] } }
 * grid の全組み合わせで分離度を測り、良い順に表を出す。脳の読み込みは1回だけ。
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { loadConfig, parseArgs, readJSONL, dataFile, saveResult, rootPath } from "../core/common.mjs";
import { createBrain } from "../core/brain.mjs";
import { measureSeparability } from "./sep-lib.mjs";

const args = parseArgs();
if (!args._[0]) throw new Error("使い方: node eval/sweep.mjs <sweep.json> [--domain D1] [--reps 4]");
const spec = JSON.parse(await readFile(path.resolve(args._[0]), "utf8"));
const cfg = await loadConfig(args);
const domain = String(args.domain ?? spec.domain ?? "D1").toUpperCase();
const R = Number(args.reps ?? spec.reps ?? 4);
const states = await readJSONL(dataFile(`${domain}_steps.jsonl`));

const setPath = (obj, p, v) => { const ks = p.split("."); let o = obj; for (const k of ks.slice(0, -1)) o = (o[k] ??= {}); o[ks.at(-1)] = v; };
const merge = (dst, src) => { for (const [k, v] of Object.entries(src ?? {})) { if (v && typeof v === "object" && !Array.isArray(v)) merge((dst[k] ??= {}), v); else dst[k] = v; } };
merge(cfg, spec.base);
const baseCopy = JSON.parse(JSON.stringify(cfg));

const keys = Object.keys(spec.grid ?? {});
let combos = [{}];
for (const k of keys) combos = combos.flatMap(c => spec.grid[k].map(v => ({ ...c, [k]: v })));
console.log(`sweep ${path.basename(args._[0])}: ${combos.length} settings × ${states.length} states (${domain}) × ${R} reps`);

const B = await createBrain(cfg);
const rows = [];
for (const [i, combo] of combos.entries()) {
    // 毎回 base から作り直して、cfg オブジェクト自体を書き換える（brain が同じ cfg を参照しているため）
    const fresh = JSON.parse(JSON.stringify(baseCopy));
    for (const [k, v] of Object.entries(combo)) setPath(fresh, k, v);
    for (const k of Object.keys(cfg)) delete cfg[k];
    Object.assign(cfg, fresh);
    const t0 = Date.now();
    const { summary } = measureSeparability(B, states, R);
    const sec = (Date.now() - t0) / 1000;
    rows.push({ combo, summary, sec });
    console.log(`[${i + 1}/${combos.length}] ${JSON.stringify(combo)}  pass ${summary.pass}/${summary.total}  decode ${summary.decode}  self ${summary.self}  conflict ${summary.conflict}  minGap ${summary.minGap}  KC ${summary.activeKC}  ${sec.toFixed(0)}s`);
}

rows.sort((a, b) => b.summary.pass - a.summary.pass || b.summary.minGap - a.summary.minGap);
console.log("\nbest 5:");
for (const r of rows.slice(0, 5))
    console.log(`  pass ${r.summary.pass}/${r.summary.total}  minGap ${r.summary.minGap}  self ${r.summary.self}  conflict ${r.summary.conflict}  ${JSON.stringify(r.combo)}`);
const f = await saveResult(`sweep_${path.basename(args._[0], ".json")}_${domain}`, { spec, domain, reps: R, rows });
console.log(`\nsaved ${path.relative(rootPath(), f)}`);
