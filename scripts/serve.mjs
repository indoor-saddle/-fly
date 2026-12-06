// 手元で Web 版を見るための小さな静的サーバー（.mjs や .wasm を正しい種類で返す）
//   node scripts/serve.mjs        → http://localhost:8765/
import http from "node:http"; import { readFile, stat } from "node:fs/promises"; import path from "node:path"; import { fileURLToPath } from "node:url";
const root = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), "..")); const port = Number(process.argv[3] || 8765);
const T = { ".html":"text/html; charset=utf-8", ".js":"text/javascript", ".mjs":"text/javascript", ".css":"text/css", ".json":"application/json", ".wasm":"application/wasm", ".gz":"application/gzip", ".txt":"text/plain" };
http.createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html";
  const f = path.join(root, p); if (!f.startsWith(root)) { res.writeHead(403); return res.end(); }
  try { const st = await stat(f); const b = await readFile(f); res.writeHead(200, { "content-type": T[path.extname(f)] || "application/octet-stream", "content-length": st.size }); res.end(b); }
  catch { res.writeHead(404); res.end("404"); }
}).listen(port, () => console.log(`http://localhost:${port}/ を開いてください（止めるときは Ctrl+C）`));
