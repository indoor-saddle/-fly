/*
 * 教材チェック（Phase 0 の完了条件）
 *   node eval/check-data.mjs
 * 確認すること:
 *   - 件数、ID の重複、押せないキーがないこと
 *   - steps を順につなぐと answer が再現されること
 *   - SymPy の答えを、独立に書いたべき乗則でもう一度確かめること
 *     （※ この計算は「教材の検査」専用。推論では絶対に使わない）
 *   - D3 の答えが、項ごとの答えを " + " でつないだもの（0 は省く）と一致すること
 *   - manifest のハッシュと実ファイルが一致すること
 */
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { KEYS, readJSONL, dataFile } from "../core/common.mjs";

let errors = 0;
const fail = msg => { errors++; if (errors <= 20) console.log("  NG:", msg); };

// ---- 検査専用の参照実装
const fmt = (coef, deg) => deg === 0 ? `${coef}` : deg === 1 ? `${coef}*x` : `${coef}*x^${deg}`;
const refTerm = (c, n) => n === 0 ? "0" : fmt(c * n, n - 1);

const manifest = JSON.parse(await readFile(dataFile("manifest.json"), "utf8"));
for (const [name, info] of Object.entries(manifest.files)) {
    const text = await readFile(dataFile(name), "utf8");
    const sha = createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);
    if (sha !== info.sha) fail(`${name}: manifest のハッシュと一致しません（再生成してください）`);
}

for (const [dom, expectCount] of [["D1", 10], ["D2", 90]]) {
    const problems = await readJSONL(dataFile(`${dom}_problems.jsonl`));
    const steps = await readJSONL(dataFile(`${dom}_steps.jsonl`));
    if (problems.length !== expectCount) fail(`${dom}: 問題数 ${problems.length}（期待 ${expectCount}）`);
    const ids = new Set();
    for (const p of problems) {
        if (ids.has(p.id)) fail(`${dom}: ID重複 ${p.id}`);
        ids.add(p.id);
        if (p.answer !== refTerm(p.c, p.n)) fail(`${p.id}: SymPy "${p.answer}" と参照 "${refTerm(p.c, p.n)}" が不一致`);
        for (const k of p.keys) if (!KEYS.includes(k)) fail(`${p.id}: 押せないキー ${k}`);
        if (p.keys.at(-1) !== "END") fail(`${p.id}: END で終わっていません`);
        const mine = steps.filter(s => s.problem === p.id).sort((a, b) => a.step - b.step);
        if (mine.length !== p.keys.length) fail(`${p.id}: steps 数 ${mine.length} ≠ keys ${p.keys.length}`);
        let prefix = "";
        for (const s of mine) {
            if (s.prefix !== prefix) fail(`${p.id} step${s.step}: prefix "${s.prefix}" ≠ "${prefix}"`);
            if (s.c !== p.c || s.n !== p.n) fail(`${p.id} step${s.step}: c/n が問題と不一致`);
            if (s.next !== "END") prefix += s.next;
        }
        if (prefix !== p.answer) fail(`${p.id}: steps から "${prefix}" ≠ answer "${p.answer}"`);
    }
    const keyFreq = {};
    for (const s of steps) keyFreq[s.next] = (keyFreq[s.next] ?? 0) + 1;
    console.log(`${dom}: ${problems.length} problems, ${steps.length} steps  key freq ${JSON.stringify(keyFreq)}`);
}

const d3 = await readJSONL(dataFile("D3_problems.jsonl"));
for (const p of d3) {
    const parts = p.terms.map(t => refTerm(t.c, t.n)).filter(s => s !== "0");
    const expect = parts.length ? parts.join(" + ") : "0";
    if (p.answer !== expect) fail(`${p.id}: "${p.answer}" ≠ 項ごとの結合 "${expect}"`);
}
console.log(`D3: ${d3.length} problems`);

if (errors) { console.log(`\n✗ ${errors} 件の問題があります`); process.exit(1); }
console.log("\n✓ 教材チェック OK");
