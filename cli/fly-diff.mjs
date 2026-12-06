/*
 * ハエに微分させるコンソール（最終形の入口。Phase 5 で完成させる）
 *
 *   node cli/fly-diff.mjs "3*x^4 + 2*x^2 + 5"
 *   node cli/fly-diff.mjs "x^3" --model models/xxx.bin.gz --trace
 *   node cli/fly-diff.mjs --model models/xxx.bin.gz          # 対話モード（空行で終了）
 *   --model を省くと models/D2.bin.gz → models/D1.bin.gz の順に自動で使う
 *
 * JS の担当: 式を項に分けて読む / 1項ずつ脳に見せる / 押されたキーを並べる / 項を " + " でつなぐ
 * 脳の担当 : 次に押すキーを1つずつ決める（微分の計算はここだけ）
 */
import path from "node:path";
import { existsSync } from "node:fs";
import readline from "node:readline";
import { loadConfig, parseArgs, applyModelConfig, rootPath } from "../core/common.mjs";
import { createBrain } from "../core/brain.mjs";
import { parsePolynomial } from "../core/parse.mjs";

const args = parseArgs();
const cfg = await loadConfig(args);
// --model がなければ、学習済みモデルを自動で探す（D2 → D1 の順）
if (!args.model) for (const f of ["models/D2.bin.gz", "models/D1.bin.gz"]) if (existsSync(rootPath(f))) { args.model = rootPath(f); break; }
if (args.model) await applyModelConfig(cfg, path.resolve(args.model));
const B = await createBrain(cfg);
if (args.model) console.log(`model: ${path.resolve(args.model)} (${await B.loadGains(path.resolve(args.model))} gains)`);
else console.log("※ モデル未指定: 学習前の脳なので、答えはでたらめです");

function solve(expr) {
    const terms = parsePolynomial(expr);
    const parts = [];
    for (const [i, { c, n, text }] of terms.entries()) {
        const a = B.answerTerm(c, n);
        const keys = a.trace.map(t => t.key).join(" ");
        const minMargin = Math.min(...a.trace.map(t => t.margin));
        console.log(`[term ${i + 1}] ${text.padEnd(6)} → ${keys}${a.ended ? "" : "  (ENDなし)"}   min margin ${minMargin.toFixed(3)}`);
        if (args.trace) for (const t of a.trace)
            console.log(`      "${t.prefix}" → ${t.key}   top3 ${t.top.map(x => `${x.key}:${x.score}`).join(" ")}`);
        parts.push(a.answer);
    }
    const answer = parts.filter(s => s !== "0").join(" + ") || "0";
    console.log(`answer: ${answer}\n`);
}

const expr = args._.join(" ").trim();
if (expr) {
    solve(expr);
} else {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: "d/dx > " });
    console.log("式を入力してください（例: 3*x^4 + 2*x^2 + 5）。空行で終了。");
    rl.prompt();
    for await (const raw of rl) {
        const line = raw.trim();
        if (!line) break;
        try { solve(line); } catch (e) { console.log(`  ${e.message}\n`); }
        rl.prompt();
    }
    rl.close();
}
