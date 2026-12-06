// ブラウザの中のハエの脳（Web Worker）
//
// 学習・評価（Node）と同じ core/brain-core.mjs をそのまま使う。
// models/<name>.json に保存された学習時の設定（エンコーダ・読み出し方式・look の長さ）で
// 脳を組み立て、models/<name>.bin.gz の gain（KC→MBON の 62,261 個）を読み込む。
//
// メッセージ
//   → { type: 'init', model: 'D2' }
//   ← { type: 'progress', phase, loaded, total } … { type: 'ready', info }
//   → { type: 'solve', id, terms: [{ c, n, text }] }
//   ← { type: 'key', id, term, prefix, key, margin, top, activeKC, ms }   1 キー決めるたび
//   ← { type: 'term', id, term, answer, ended }                            1 項終わるたび
//   ← { type: 'done', id }
import { FlyBrain } from '../brain/flybrain.js';
import { buildBrain } from '../core/brain-core.mjs';

const ROOT = new URL('../', import.meta.url);
const post = (m) => self.postMessage(m);
let B = null, cfg = null;

async function gunzipBytes(res) {
  const s = res.body.pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function fetchOk(path) {
  const r = await fetch(new URL(path, ROOT));
  if (!r.ok) throw new Error(`${path} を読み込めません（HTTP ${r.status}）`);
  return r;
}

async function init(model) {
  post({ type: 'progress', phase: 'model' });
  const meta = await (await fetchOk(`models/${model}.json`)).json();
  cfg = meta.config;
  const mb = await (await fetchOk(cfg.brain?.mb ? `brain/${cfg.brain.mb}` : 'brain/data/mb783.json')).json();
  B = await buildBrain({
    FlyBrain, mb, cfg,
    graph: new URL('brain/' + (cfg.brain?.graph ?? 'data/flywire783.fbg.gz'), ROOT).href,
    wasm: new URL('brain/' + (cfg.brain?.wasm ?? 'flybrain.wasm'), ROOT).href,
    onProgress: (p) => post({ type: 'progress', ...p }),
  });
  post({ type: 'progress', phase: 'gains' });
  const gains = await gunzipBytes(await fetchOk(`models/${model}.bin.gz`));
  const n = B.importGains(new Float32Array(gains.buffer, 0, gains.length / 4));
  const last = [...(meta.history ?? [])].reverse().find((h) => h.checkFull !== undefined);
  post({ type: 'ready', info: {
    model, domain: meta.domain, epochs: meta.epochsRun, gains: n,
    checkStep: last?.checkStep ?? null, checkFull: last?.checkFull ?? null,
    encoder: cfg.encoder?.name, readout: B.mode, lookMs: cfg.sim?.lookMs,
    cells: { alpn: B.ALPN.length, kc: B.KC.length, mbon: B.MBON.length },
  } });
}

// 1 項ずつ、1 キーずつ。中身は core/brain-core.mjs の answerTerm と同じ手順
function solve(id, terms) {
  const maxKeys = cfg.decode?.maxKeys ?? 12;
  terms.forEach(({ c, n }, term) => {
    let prefix = '', ended = false;
    for (let i = 0; i < maxKeys; i++) {
      const t0 = performance.now();
      const seen = B.look({ c, n, prefix });
      const d = B.decide(seen.drive);
      post({ type: 'key', id, term, prefix, key: d.key, margin: d.margin, top: d.top,
        activeKC: seen.activeKC, ms: Math.round(performance.now() - t0) });
      if (d.key === 'END') { ended = true; break; }
      prefix += d.key;
    }
    post({ type: 'term', id, term, answer: prefix, ended });
  });
  post({ type: 'done', id });
}

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') await init(m.model || 'D2');
    else if (m.type === 'solve') solve(m.id, m.terms);
  } catch (err) {
    post({ type: 'error', message: err.message, during: m.type });
  }
};
