/*
 * 脳データの動作確認
 *   node eval/check-brain.mjs
 * ファイルの存在、読み込み、1回の look の時間、KC の活動数を表示する。
 */
import { loadConfig, parseArgs } from "../core/common.mjs";
import { createBrain } from "../core/brain.mjs";

const cfg = await loadConfig(parseArgs());
const t0 = Date.now();
const B = await createBrain(cfg, { log: console.log });
console.log(`loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s, plastic synapses ${B.plasticCount()}`);
console.log(`ALPN glomerulus types: ${Object.keys(B.glomeruli).length}`);
for (const g of B.groups) console.log(`  key ${g.key.padEnd(3)} MBON ${String(g.cells.length).padStart(2)}  KC inputs ${g.inputs}`);

const t1 = Date.now(), N = 10;
let act = 0;
for (let i = 0; i < N; i++) act += B.look({ c: 3, n: 4, prefix: "" }).activeKC;
console.log(`look: ${((Date.now() - t1) / N).toFixed(0)} ms each, active KC ≈ ${(act / N).toFixed(0)} / ${B.KC.length}`);
const a = B.answerTerm(3, 4);
console.log(`untrained answer for 3*x^4: "${a.answer}"${a.ended ? "" : " (ENDなし)"}  ← 学習前なので正解でなくてよい`);
console.log("\n✓ 脳データ OK");
