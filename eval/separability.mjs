/*
 * KC 表現の分離度（Phase 2 の物差し）
 *
 *   node eval/separability.mjs --domain D1
 *   node eval/separability.mjs --domain D2 --config config/v1.json
 *
 *   self      : 同じ状態の再試行どうしの重なり（Jaccard）。高いほど安定
 *   conflict  : 「正解キーが違う」別の状態のうち、最も似ているものとの重なり
 *               ← self に近いと、その2状態は原理的に区別できない
 *   minGap    : 全状態での (self − conflict) の最小値。0 以下の状態があると必ずどこかで間違える
 * 合格の目安: self ≥ 0.7 かつ conflict ≤ 0.4
 */
import path from "node:path";
import { loadConfig, parseArgs, readJSONL, dataFile, saveResult, rootPath } from "../core/common.mjs";
import { createBrain } from "../core/brain.mjs";
import { measureSeparability } from "./sep-lib.mjs";

const args = parseArgs();
const cfg = await loadConfig(args);
const domain = String(args.domain ?? "D1").toUpperCase();
const R = Number(args.reps ?? cfg.eval.sepReps);
const selfMin = Number(args["self-min"] ?? 0.7), conflictMax = Number(args["conflict-max"] ?? 0.4);

const states = (await readJSONL(dataFile(`${domain}_steps.jsonl`))).slice(0, args.limit ? Number(args.limit) : Infinity);
const B = await createBrain(cfg);
console.log(`domain ${domain}: ${states.length} states × ${R} reps | encoder ${cfg.encoder.name} salt ${cfg.encoder.salt} | look ${cfg.sim.lookMs}ms ${cfg.sim.baseHz}Hz`);

const t0 = Date.now();
const { report, summary } = measureSeparability(B, states, R, {
    selfMin, conflictMax,
    onProgress: (i, n) => { if (i % 20 === 0 || i === n) process.stdout.write(`\r  looks ${i * R}/${n * R}  ${((Date.now() - t0) / 1000).toFixed(0)}s   `); },
});
console.log();
console.log(`\nmean active KC ${summary.activeKC} / ${B.KC.length}`);
console.log(`mean self     ${summary.self}   (target ≥ ${selfMin})`);
console.log(`mean conflict ${summary.conflict}   (target ≤ ${conflictMax})`);
console.log(`min gap       ${summary.minGap}   (> 0 なら全状態が区別可能)`);
console.log(`decode        ${summary.decode}   (1回の look で正解キーを当てられる割合。学習の上限の目安)`);
console.log(`states with self > conflict + 0.05 : ${summary.separable}/${summary.total}`);
console.log(`states meeting both targets       : ${summary.pass}/${summary.total}`);
console.log("\nworst 10 (smallest gap = hardest to tell apart):");
for (const r of [...report].sort((a, b) => a.gap - b.gap).slice(0, 10))
    console.log(`  ${r.problem} | "${r.prefix}" → ${r.next}  self ${r.self}  conflict ${r.conflict}  vs ${r.conflictWith}`);

const f = await saveResult(args.tag ?? `sep_${domain}_${cfg.encoder.name}_salt${cfg.encoder.salt}`,
    { domain, reps: R, config: cfg, targets: { selfMin, conflictMax }, summary, report });
console.log(`\nsaved ${path.relative(rootPath(), f)}`);
