// 共通ユーティリティ：パス、設定、JSONL、引数、乱数
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const rootPath = (...p) => path.resolve(ROOT, ...p);

// KEYS・hashString・mulberry32 はブラウザと共通（core/util.mjs）
export { KEYS, hashString, mulberry32 } from "./util.mjs";

/** --key value / --flag 形式の引数 */
export function parseArgs(argv = process.argv.slice(2)) {
    const out = { _: [] };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a.startsWith("--")) {
            const k = a.slice(2), v = argv[i + 1];
            if (v === undefined || v.startsWith("--")) out[k] = true;
            else { out[k] = v; i++; }
        } else out._.push(a);
    }
    return out;
}

export function deepMerge(a, b) {
    const o = { ...a };
    for (const [k, v] of Object.entries(b ?? {}))
        o[k] = v && typeof v === "object" && !Array.isArray(v) ? deepMerge(a?.[k] ?? {}, v) : v;
    return o;
}

/** config/default.json に --config で指定したファイルを上書きマージ */
export async function loadConfig(args = {}) {
    let cfg = JSON.parse(await readFile(rootPath("config/default.json"), "utf8"));
    if (args.config) cfg = deepMerge(cfg, JSON.parse(await readFile(path.resolve(args.config), "utf8")));
    if (args.seed !== undefined) cfg.sim.seed = Number(args.seed);
    if (args.salt !== undefined) cfg.encoder.salt = Number(args.salt);
    return cfg;
}

export async function readJSONL(file) {
    const text = await readFile(file, "utf8");
    return text.split(/\r?\n/).filter(l => l.trim()).map(l => JSON.parse(l));
}

export function dataFile(name) {
    const f = rootPath("data", "generated", name);
    if (!existsSync(f))
        throw new Error(`${f} がありません。先に  python data\\make_data.py  を実行してください`);
    return f;
}

export async function saveResult(tag, obj) {
    await mkdir(rootPath("results"), { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
    const f = rootPath("results", `${stamp}_${tag}.json`);
    await writeFile(f, JSON.stringify(obj, null, 1), "utf8");
    return f;
}

export async function sha16(file) {
    return createHash("sha256").update(await readFile(file)).digest("hex").slice(0, 16);
}



/**
 * モデル（.bin.gz）と同じ名前の .json に保存された設定を cfg に反映する。
 * gain の数はどの設定でも同じなので、設定が違っても読み込みエラーにならない。
 * → 読み出し方式・エンコーダ・look の設定がずれると、黙って間違った結果になるため必ず揃える。
 */
export async function applyModelConfig(cfg, modelFile) {
    const metaFile = String(modelFile).replace(/\.bin\.gz$/, "") + ".json";
    if (!existsSync(metaFile)) {
        console.log(`※ ${metaFile} がありません。現在の設定（readout ${cfg.readout?.mode}, encoder ${cfg.encoder.name}）で読み込みます。学習時と同じ設定か確認してください`);
        return null;
    }
    const meta = JSON.parse(await readFile(metaFile, "utf8"));
    const m = meta.config ?? {};
    for (const k of ["encoder", "readout", "plasticity", "learn"]) if (m[k]) cfg[k] = m[k];
    if (m.sim) cfg.sim = { ...cfg.sim, lookMs: m.sim.lookMs, baseHz: m.sim.baseHz };
    return meta;
}
