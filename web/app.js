// ページの進行役。式を読む（JS の目）→ 脳に1項ずつ見せる（worker）→ 決まったキーを
// ハエに押させる（keyfly.js）→ 押されたキーを画面に並べる。微分の計算はどこにもない。
import { parsePolynomial } from '../core/parse.mjs';
import { KeyFly } from './keyfly.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const MODEL = params.get('model') || 'D2';

const fly = new KeyFly($('fly'));
window.__fly = fly;                         // 開発用: コンソールから様子を見る
const pressTimes = window.__pressTimes = [];
const worker = new Worker(new URL('./brain-worker.js', import.meta.url), { type: 'module' });
let brainReady = false, flyReady = false, teacher = {};
let runId = 0, run = null;

// ---------------------------------------------------------------- 読み込み
const loadState = { brain: 0, fly: 0, text: '' };
function showLoad(text, frac) {
  if (text) $('loadText').textContent = text;
  if (frac != null) $('loadBar').style.width = `${Math.round(frac * 100)}%`;
}
function checkReady() {
  if (!(brainReady && flyReady)) return;
  $('loading').hidden = true;
  $('go').disabled = false;
}

fly.load().then(() => {
  flyReady = true;
  addEventListener('resize', () => fly.resize());
  checkReady();
}).catch((e) => showLoad(`3D のハエを読み込めませんでした: ${e.message}`));

fetch(new URL('./teacher.json', import.meta.url)).then((r) => r.json()).then((j) => { teacher = j.answers; }).catch(() => {});

worker.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'progress') {
    if (m.phase === 'model') showLoad('学習済みモデルの設定を読んでいます…', 0.02);
    else if (m.phase === 'download') {
      const mb = (v) => (v / 1048576).toFixed(1);
      showLoad(m.total ? `脳の配線データ（FlyWire）を読み込み中 ${mb(m.loaded)} / ${mb(m.total)} MB` : `脳の配線データを読み込み中 ${mb(m.loaded)} MB`,
        m.total ? 0.05 + 0.75 * m.loaded / m.total : null);
    } else if (m.phase === 'decompress') showLoad('配線データを展開しています…', 0.82);
    else if (m.phase === 'ready') showLoad('神経回路を組み立てています…', 0.9);
    else if (m.phase === 'gains') showLoad('学習したシナプスの強さを読み込み中…', 0.96);
  } else if (m.type === 'ready') {
    brainReady = true;
    const i = m.info;
    const acc = i.checkFull != null ? `、学習の最後の確認で全文正答率 ${(i.checkFull * 100).toFixed(1)}%` : '';
    $('model').textContent = `脳：モデル ${i.model}（${i.domain} の ${i.epochs} エポック学習${acc}）。` +
      `KC ${i.cells.kc.toLocaleString()} 個、出力ニューロン ${i.cells.mbon} 個、学習したシナプス ${i.gains.toLocaleString()} 個。`;
    showLoad('準備ができました', 1);
    checkReady();
  } else if (m.type === 'error') {
    showLoad(`脳を読み込めませんでした: ${m.message}`);
    $('model').textContent = `エラー: ${m.message}`;
  } else if (run && m.id === run.id) {
    if (m.type === 'key') onDecided(m);
    else if (m.type === 'term') onTermDecided(m);
    else if (m.type === 'done') run.decidedAll = true;
  }
};
worker.postMessage({ type: 'init', model: MODEL });

// ---------------------------------------------------------------- 入力
const pretty = (t) => t.replace(/\*/g, '').replace(/\^(\d+)/g, '<sup>$1</sup>');
function setError(msg) {
  const el = $('exprError');
  el.hidden = !msg; el.textContent = msg || '';
  $('expr').setAttribute('aria-invalid', msg ? 'true' : 'false');
}
$('examples').addEventListener('click', (e) => {
  if (e.target.tagName !== 'BUTTON') return;
  $('expr').value = e.target.textContent;
  setError('');
  if (!$('go').disabled) $('form').requestSubmit();
});
$('expr').addEventListener('input', () => setError(''));
document.querySelector('.speed').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  fly.speed = Number(b.dataset.speed);
  for (const x of document.querySelectorAll('.speed button')) x.setAttribute('aria-pressed', String(x === b));
});

$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!brainReady || !flyReady) return;
  let terms;
  try { terms = parsePolynomial($('expr').value); } catch (err) { setError(err.message); return; }
  setError('');
  start(terms);
});

// ---------------------------------------------------------------- 1 回の解答
function start(terms) {
  fly.clear();
  run = { id: ++runId, terms, typed: terms.map(() => ''), done: terms.map(() => false), decidedAll: false, pressed: 0, decided: 0 };
  $('question').innerHTML = `<span class="dx">d/dx</span> ( ${terms.map((t) => pretty(t.text)).join(' + ')} ) =`;
  $('terms').innerHTML = terms.map((t, i) =>
    `<li data-i="${i}"><span class="q">${pretty(t.text)}</span><span class="typed${i === 0 ? ' typing' : ''}"></span><span class="mark"></span></li>`).join('');
  $('answer').hidden = true;
  $('log').innerHTML = '';
  $('go').disabled = true;
  $('go').textContent = '解いています…';
  worker.postMessage({ type: 'solve', id: run.id, terms: terms.map(({ c, n, text }) => ({ c, n, text })) });
}

// 脳がキーを1つ決めた → 記録に出して、ハエに押させる
function onDecided(m) {
  const R = run;
  R.decided++;
  const li = document.createElement('li');
  li.className = 'pending' + (m.margin < 0.03 ? ' unsure' : '');
  if (m.prefix === '' && R.terms.length > 1)
    li.innerHTML = `<span class="sep">${m.term + 1} 項目　${pretty(R.terms[m.term].text)}</span>`;
  const shown = m.key === '*' ? '×' : m.key;
  const conf = Math.min(1, m.margin / 0.12);
  li.insertAdjacentHTML('beforeend',
    `<span class="ctx">「${m.prefix || '（まだ何も打っていない）'}」の次</span>` +
    `<span class="key">${shown}</span>` +
    `<span class="conf">自信 ${m.margin.toFixed(3)} <i><b style="width:${(conf * 100).toFixed(0)}%"></b></i> KC ${m.activeKC} 個</span>`);
  const log = $('log');
  log.append(li);
  log.scrollTop = log.scrollHeight;          // 記録の中だけをスクロール（ページは動かさない）
  fly.press(m.key, {
    unsure: m.margin < 0.03,
    onPressed: () => {
      if (R !== run) return;
      li.classList.remove('pending');
      R.pressed++;
      pressTimes.push({ key: m.key, t: +fly.t.toFixed(2) });
      const row = $('terms').querySelector(`li[data-i="${m.term}"]`);
      const typed = row.querySelector('.typed');
      if (m.key === 'END') {
        typed.classList.remove('typing');
        R.done[m.term] = true;
        markTerm(m.term, row);
        const next = $('terms').querySelector(`li[data-i="${m.term + 1}"] .typed`);
        if (next) next.classList.add('typing');
        maybeFinish();
      } else {
        R.typed[m.term] += m.key;
        typed.textContent = R.typed[m.term];
      }
    },
  });
}

// 脳が END を選ばずに打ち切られた項（キーの上限）
function onTermDecided(m) {
  if (!m.ended) {
    const R = run;
    fly.press('__none__', { onPressed: () => {
      if (R !== run) return;
      R.done[m.term] = true;
      const row = $('terms').querySelector(`li[data-i="${m.term}"]`);
      row.querySelector('.typed').classList.remove('typing');
      row.querySelector('.mark').textContent = 'END を押さずに止まった';
      row.querySelector('.mark').className = 'mark ng';
      maybeFinish();
    } });
  }
}

// 答え合わせ（SymPy が作った教材の答えと比べるだけ。ハエはこれを見ていない）
function markTerm(i, row) {
  const t = run.terms[i], truth = teacher[`${t.c},${t.n}`];
  const mark = row.querySelector('.mark');
  if (truth == null) { mark.textContent = ''; return; }
  if (truth === run.typed[i]) { mark.textContent = '先生と同じ'; mark.className = 'mark ok'; }
  else { mark.textContent = `先生の答えは ${truth}`; mark.className = 'mark ng'; }
}

function maybeFinish() {
  const R = run;
  if (!R.done.every(Boolean)) return;
  // 0 の項は省いて " + " でつなぐ（ここは JS の整形。cli/fly-diff.mjs と同じ）
  const parts = R.typed.filter((s) => s !== '0');
  const ans = parts.length ? parts.join(' + ') : '0';
  const allRight = R.terms.every((t, i) => teacher[`${t.c},${t.n}`] === R.typed[i]);
  $('answer').innerHTML = `${pretty(ans)}<small>${R.terms.length > 1 ? '各項の答えを、0 の項を省いて + でつないだもの。' : ''}${
    Object.keys(teacher).length ? (allRight ? '先生（SymPy）の答えと同じです。' : '先生（SymPy）の答えと違う項があります。') : ''}</small>`;
  $('answer').hidden = false;
  $('go').disabled = false;
  $('go').textContent = 'ハエに解かせる';
}
