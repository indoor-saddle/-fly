/*
 * キノコ体ブレイン（Node 用の入口）。中身は core/brain-core.mjs（ブラウザと共通）
 *
 *   const brain = await createBrain(cfg);
 *   const seen  = brain.look({ c: 3, n: 4, prefix: "12*x^" });
 *   const pick  = brain.decide(seen.drive);         // { key, margin, top }
 *   const ans   = brain.answerTerm(3, 4);            // 自力で最後まで打つ
 */
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { rootPath } from "./common.mjs";
import { buildBrain } from "./brain-core.mjs";

export async function createBrain(cfg, { log = () => {} } = {}) {
    const dir = cfg.brain.dir;
    const f = name => rootPath(dir, cfg.brain[name]);
    for (const k of ["flybrainJs", "wasm", "graph", "mb"])
        if (!existsSync(f(k))) throw new Error(`脳のファイルがありません: ${f(k)}\n  README の「1. 脳データの配置」を見てください`);

    const { FlyBrain } = await import(pathToFileURL(f("flybrainJs")).href);
    const mb = JSON.parse(await readFile(f("mb"), "utf8"));
    const B = await buildBrain({ FlyBrain, mb, graph: pathToFileURL(f("graph")), wasm: pathToFileURL(f("wasm")), cfg, log });

    async function saveGains(file) {
        const { gzipSync } = await import("node:zlib");
        const { writeFile, mkdir } = await import("node:fs/promises");
        const path = await import("node:path");
        await mkdir(path.dirname(file), { recursive: true });
        const g = B.exportGains();
        await writeFile(file, gzipSync(Buffer.from(g.buffer, g.byteOffset, g.byteLength)));
        return g.length;
    }
    async function loadGains(file) {
        const raw = gunzipSync(await readFile(file));
        return B.importGains(new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)));
    }
    return { ...B, saveGains, loadGains };
}
