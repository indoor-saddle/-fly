# fly-diff — 微分を打つハエ

**公開ページ: https://indoor-saddle.github.io/-fly/**

FlyWire（v783）由来のキノコ体モデルが、微分の答えを **1キーずつ** 打つプロジェクト。

ひとまずのゴール: **自分のパソコンのコンソールで、`3*x^4 + 2*x^2 + 5` を入れると `12*x^3 + 4*x` が文字で出る。**
答えのキーを決めるのはハエの脳だけで、SymPy は教材づくりにしか使わない。

---

## Web 版：3D のハエがキーボードを打つ

`index.html` を開くと、ブラウザの中で脳（FlyBrain の WebAssembly）が動き、NeuroMechFly の 3D のハエが地面のキーボードまで歩いて、前脚でキーを押します。

- 脳の計算は `web/brain-worker.js` で、**学習・評価と同じ `core/brain-core.mjs`** を使う。だからブラウザのハエの答えは、評価で測った仕組みと同じ
- 読み込むモデルは `models/D2.bin.gz` と `models/D2.json`（学習時の設定）。別のモデルは `?model=D2b` のように URL で選べる
- ハエの動き（`web/keyfly.js`）は、脳が決めたキーまで歩いて押すだけで、キーは決めない。歩行は flygym の CPG と MuJoCo で測った速度、押す動作は前脚の IK
- 答え合わせの「先生」は SymPy の教材の答え（`web/teacher.json`）。ハエはこれを見ない

### 手元で見る

```powershell
node scripts\serve.mjs
```

表示された `http://localhost:8765/` をブラウザで開きます（`index.html` をダブルクリックしても動きません。ブラウザがファイルからの読み込みを止めるため）。

### GitHub Pages で公開する

配線データ `brain\data\flywire783.fbg.gz` は約 29 MB あり、GitHub のブラウザからのアップロード（1 ファイル 25 MB まで）では上げられません。git（または GitHub Desktop）で上げてください。

1. GitHub で新しいリポジトリを作る（例：`fly-diff`、Public。README などは付けない）
2. PowerShell で:

```powershell
cd （fly-diff のフォルダ）
git init
git add .
git status          # brain\data\flywire783.fbg.gz と models\D2.bin.gz・D2.json が入っていることを確認
git commit -m "微分を打つハエ"
git branch -M main
git remote add origin https://github.com/<ユーザー名>/<リポジトリ名>.git
git push -u origin main
```

3. リポジトリの Settings → Pages → Build and deployment で、Source を「Deploy from a branch」、Branch を `main` と `/ (root)` にして Save
4. 1〜2 分後に `https://<ユーザー名>.github.io/<リポジトリ名>/` で開けます

`.gitignore` で、公開するモデルは `models/D2.*` だけにしてあります。追加学習したモデルを使うときは、そのファイルを `models\D2.bin.gz` と `models\D2.json` に置き換えてください（2 つは必ず一緒に）。

使わせてもらっているコードとデータのライセンスは [THIRD_PARTY.md](THIRD_PARTY.md) にまとめてあります。

---

## 役割分担（この約束を崩さない）

| 担当 | やってよいこと | やってはいけないこと |
|---|---|---|
| JS（目と手） | 式を項に分ける、係数 c と指数 n を読む、1項ずつ脳に見せる、押されたキーを並べる、項を ` + ` でつなぐ（0 の項は省く） | n−1・c×n の計算、キーの決定 |
| ハエの脳 | 次に押すキーを1つ選ぶ | — |
| SymPy | 教材と正解をつくる | 推論で使うこと |

和の微分＝項ごとの微分の和（線形性）は「1項ずつ見せる」という JS 側の視線の動かし方として設計者が与えている。これは成果として主張しない。

## 対象範囲

| 段階 | 範囲 | 問題数 |
|---|---|---|
| D1 | `x^n`（n = 0〜9） | 10 |
| D2 | `c*x^n`（c = 1〜9, n = 0〜9） | 90（D1 を含む） |
| D3 | D2 の項を 2〜3 個足した多項式 | 300（評価専用） |

答えの表記: 指数 0 → `係数`、指数 1 → `係数*x`、それ以外 → `係数*x^指数`。定数の微分は `0`。

---

## セットアップ（Windows 11 / PowerShell）

必要なもの: Node.js 18 以上、Python 3

```powershell
cd fly-diff
python -m pip install -r requirements.txt
```

### 1. 脳データの配置

今までのプロジェクトからコピーする場合（`flybrain.js` がある `brain` フォルダを指定）:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-brain.ps1 -From "C:\path\to\old-project\brain"
```

または satorunet/hae（MIT License）から直接ダウンロード（約 30MB）:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-brain.ps1 -Download
```

確認:

```powershell
node eval\check-brain.mjs
```

`✓ 脳データ OK` が出れば成功。1回の look の時間と、活動した KC の数も表示される。

### 2. 教材の生成と検査（Phase 0）

```powershell
python data\make_data.py
node eval\check-data.mjs
```

`✓ 教材チェック OK` が出れば成功。検査では、SymPy の答えを独立したべき乗則の実装でもう一度確かめている（検査専用。推論では使わない）。

### 3. 評価（Phase 1）

```powershell
# 動作確認（数十秒）
node eval\evaluate.mjs --domain D1 --quick

# 本番の評価（ステップ 20 試行、全文 30 試行）
node eval\evaluate.mjs --domain D1
node eval\evaluate.mjs --domain D2 --model models\xxx.bin.gz
node eval\evaluate.mjs --domain D3 --model models\xxx.bin.gz --limit 50

# KC 表現の分離度（Phase 2 の物差し）
node eval\separability.mjs --domain D1
```

結果は `results\` に JSON で保存される（設定・データ・モデルのハッシュつき）。

### 4. コンソール

```powershell
node cli\fly-diff.mjs "3*x^4 + 2*x^2 + 5"
node cli\fly-diff.mjs "x^3" --model models\xxx.bin.gz --trace
node cli\fly-diff.mjs --model models\xxx.bin.gz      # 対話モード（空行で終了）
```

`npm run eval -- --domain D1` のように npm 経由でも動く。PowerShell で npm がブロックされる場合は、上の `node ...` を直接使う。

---

## 評価ツールが出すもの

**evaluate.mjs**
1. ステップ正答率：正しい途中回答を与えたとき、次のキーが合うか（試行数つき・Wilson 95% 信頼区間）
2. 回答段階ごとの内訳（start / coef:1 / after-star / after-x / after-caret / exp:1 …）
3. ベースライン：最頻キーをいつも押す場合と、回答段階だけを見る場合（数値を見ない＝構文だけ覚えた状態）。脳の数字は、必ずこの2つと並べて読む
4. 全文正答率：自力で最後まで打って完全に一致したか

**separability.mjs**
- `self`：同じ状態の再試行どうしの KC の重なり（Jaccard）
- `conflict`：正解キーが違う別の状態のうち、最も似ているものとの重なり
- `minGap`：全状態での (self − conflict) の最小値。0 以下の状態があると、どんな学習則でもどこかで間違える
- `decode`：1回の look だけで、最も似た状態の正解キーを当てられる割合（学習の上限の目安）

**未学習の脳について**：gain がすべて 1 なので、どのキーの drive も同じ値になり、同点で先頭の `0` が選ばれ続ける。`000000000000（ENDなし）` が出るのは正常。

## Phase 2 の結果：エンコーダ v1（現在の標準）

`config/default.json` は v1 になっています。v0 と比べるときは `--config config\v0.json` を付けます。

**v0 からの変更点**
- 全状態に共通の `bias` 特徴をなくした（共通部分は区別を悪くするだけ）
- 直前のキーの特徴をなくした（正しい途中回答では、係数・指数・回答段階から決まるので重複していた）
- 係数・指数・回答段階を、それぞれ 24 個の ALPN で大きく表す
- look を 400ms → 1000ms、入力を 80Hz → 160Hz にした（Poisson のぶれを減らす）
- 数値は onehot（値ごとに独立した特徴）。今のゴールは「全問題の記憶」なので最も有利。thermo（似た数が似る）は一般化の研究用に残してある

**判定基準の見直し**：最初に置いた「self ≥ 0.7 かつ conflict ≤ 0.4」は目安として厳しすぎた。同じ問題の別の段階（例：`8` と `8*x^`）は係数と指数を共有するので、似ているのが当然だからです。学習に本当に必要なのは次の2つなので、こちらを Phase 2 の完了条件にしました。
- `minGap > 0`：どの状態も、正解キーが違うすべての状態より「自分の再試行」に似ている
- `decode ≥ 0.99`：1回の look の KC パターンだけで、最も似た状態の正解キーを当てられる（学習が理想的に働いた場合の上限の目安）

| | v0（旧） | v1 |
|---|---|---|
| D1 decode | 0.957 | 1.000 |
| D1 minGap | −0.052 | +0.211 |
| D2 decode | 0.891 | **1.000** |
| D2 minGap | −0.133 | **+0.064** |
| 活動する KC | 約 70 | 約 450 |
| look 1回 | 約 16 ms | 約 160〜180 ms |

再現するには:

```powershell
node eval\separability.mjs --domain D2 --reps 4            # v1（約 6 分）
node eval\separability.mjs --domain D2 --reps 4 --config config\v0.json
```

**v1 は look が重いので、評価の試行数を減らすのがおすすめです**（D2 をフル設定で回すと 1 時間を超えます）:

```powershell
node eval\evaluate.mjs --domain D2 --trials 5 --full-trials 10
```

調整の経過は `config\sweeps\` にあります（`node eval\sweep.mjs config\sweeps\phase2-b.json` で再実行できます。phase2-b は約 25 分かかります）。
- phase2-a：ALPN 単位か糸球体単位か × look 時間 × 入力周波数 → ALPN 単位、長い look、高い周波数が効く
- phase2-b：look 1000/2000ms × 160/300Hz × 特徴の大きさ → 300Hz は self は上がるが conflict も上がる
- phase2-c：最終候補 3 つを D1 と D2 で比較

**限界**：v1 が示しているのは「区別できる表現ができた」ことまでです。実際に学習でキーを選べるかは Phase 3 で確かめます。

## Phase 3 の結果：学習（D1 完了）

```powershell
node train\train.mjs --domain D1 --out models\D1.bin.gz          # 約 3〜4 分（100% が 2 回続くと自動で終了）
node eval\evaluate.mjs --domain D1 --model models\D1.bin.gz      # 約 8 分
node cli\fly-diff.mjs "x^3 + x^7 + 1" --model models\D1.bin.gz
```

`node cli\fly-diff.mjs` に渡せるのは、学習した範囲の式だけです。D1 のモデルは係数 1 の問題しか学習していないので、`3*x^4` のような式は答えられません（D2 で学習します）。

**学習則**（`core\brain.mjs` の `practise`）
- 間違えた時、または正解でも自信（margin）が小さい時だけ学習する（誤差駆動）
- 正解キーの群にドーパミン +1（抑圧され、押したくなる）、競合キーの群に −1（増強）
- 競合キー = 間違えた時は選んだキー、正解の時は 2 番目のキー

**結果（seed 1、評価はステップ 20 試行・全文 30 試行）**

| 読み出し方式 | ステップ正答率 | 全文正答率 | 回答段階ベースライン |
|---|---|---|---|
| `single`（標準） | 1000/1000 = 100% | **300/300 = 100%** | 64% |
| `paired` | 97.2% | 89.0% | 64% |

- `single`：キーごとに MBON 1 群（14 群）。負のドーパミン（−1）で増強する。FlyBrain が用意している規則ですが、ドーパミン濃度がマイナスになるのは生理的には近似です
- `paired`：キーごとに「近づく群」と「避ける群」を作り（28 群）、正のドーパミンだけで学習する。生物学的にはこちらが自然ですが、1 群あたりの MBON が約 3 個と少なく、判断がぶれやすい。`--config config\paired.json` で試せます

**モデルファイル**：学習すると `models\D1.bin.gz`（gain）と `models\D1.json`（学習時の設定・データのハッシュ・学習履歴）ができます。評価・コンソールでモデルを読むと、この .json の設定（読み出し方式・エンコーダ・look の長さ）が自動で使われます。gain の数はどの設定でも同じなので、設定がずれると**エラーにならずに間違った答えが出ます**。.json は必ず .bin.gz と一緒に置いてください。

**ここで言えること・言えないこと**：D1 の 10 問を、脳モデルの判断だけで正しく打てるようになりました。数値を見ない回答段階ベースライン（64%）を大きく上回るので、構文だけでなく指数を使って答えています。ただしこれは 10 問の**記憶**で、学習していない問題への一般化は試していません（Phase 6 の研究課題）。

## Phase 4 の結果：D2 完了

`config\cn.json`（係数と指数の組の特徴を追加）で 80 エポック学習（約 1 時間 40 分）。

```powershell
node train\train.mjs --domain D2 --config config\cn.json --epochs 80 --check-every 10 --out models\D2.bin.gz
node eval\evaluate.mjs --domain D2 --model models\D2.bin.gz --trials 5 --full-trials 10
```

| 項目 | 結果 |
|---|---|
| ステップ正答率 | 2528/2540 = 99.5% |
| **全文正答率** | **882/900 = 98.0%**（目標 95%） |
| 回答段階ベースライン | 59.3% |

**分かったこと**
- 係数・指数・回答段階を別々に見せるだけでは、係数だけが違う問題どうしが混ざった（入力の 2/3 が同じになるため）。組の特徴を足すと学習が約 2 倍速くなった
- 残っている間違いは、正解の代わりに `2` を押すものが多い（`8*x^9` に `22*x^8` と答える、など）。`2` は答えに最も多く出てくる数字なので、押しやすさにその偏りが残っている
- 追加で学習したい時は続きから：`node train\train.mjs --domain D2 --init models\D2.bin.gz --epochs 20 --check-every 5 --out models\D2b.bin.gz`

## フォルダ構成

```
fly-diff/
├─ brain/                  脳データ（setup-brain.ps1 で配置。Git には含めない）
├─ config/default.json     シミュレーション・エンコーダ・評価の設定（標準 = v1。--config で上書き）
├─ config/v0.json          比較用の旧設定（エンコーダ v0）
├─ config/paired.json      読み出し方式 paired（正のドーパミンのみ）を試す設定
├─ config/cn.json          係数と指数の組の特徴を加える設定（D2 用）
├─ config/sweeps/          Phase 2 のパラメータスイープ
├─ core/
│  ├─ brain-core.mjs       キノコ体の本体（look・decide・answerTerm・practise）。ブラウザと共通
│  ├─ brain.mjs            Node 用の入口（ファイルの読み書き）
│  ├─ util.mjs             KEYS・乱数など（ブラウザと共通）
│  ├─ encoders/            入力表現（v0 = 旧、v1 = 標準。新しいものは index.mjs に登録）
│  ├─ phase.mjs            途中回答の形から回答段階を判定
│  ├─ parse.mjs            入力式を項 (c, n) に読み分ける
│  └─ common.mjs           設定・JSONL・乱数などの共通部品
├─ data/make_data.py       教材生成（SymPy）→ data/generated/
├─ eval/                   check-brain / check-data / evaluate / separability / sweep / baselines / stats / sep-lib
├─ train/train.mjs         学習（誤差駆動）。models/ にモデルと設定 .json を保存
├─ cli/fly-diff.mjs        コンソール
├─ index.html              Web 版（GitHub Pages の入口）
├─ web/                    Web 版: app.js（進行役）, brain-worker.js（脳）, keyfly.js（3D のハエ）,
│                          style.css, teacher.json（答え合わせ用）, body3d.js・headjerk.js・nmf/・vendor/（hae と flygym と three.js）
├─ scripts/setup-brain.ps1
├─ scripts/serve.mjs      Web 版を手元で見るためのサーバー
└─ results/                評価結果（自動作成）
```

## Phase 0・1 の完了条件

- [ ] `node eval\check-brain.mjs` → `✓ 脳データ OK`
- [ ] `python data\make_data.py` と `node eval\check-data.mjs` → `✓ 教材チェック OK`
- [ ] `node eval\evaluate.mjs --domain D1` が最後まで動き、`results\` に JSON が保存される
- [ ] `node eval\separability.mjs --domain D1` で基準値が出る
- [ ] `node cli\fly-diff.mjs "3*x^4 + 2*x^2 + 5"` が（でたらめでも）最後まで動く

## Phase 2 の完了条件

- [ ] `node eval\separability.mjs --domain D2 --reps 4` で `min gap > 0` かつ `decode ≥ 0.99`

## Phase 3 の完了条件

- [ ] `node train\train.mjs --domain D1 --out models\D1.bin.gz` が 100% で終了する
- [ ] `node eval\evaluate.mjs --domain D1 --model models\D1.bin.gz` で全文正答率 95% 以上

## Phase 5：コンソールの完成（D3 の多項式）

```powershell
node eval\evaluate.mjs --domain D3 --model models\D2.bin.gz --limit 50 --full-trials 5
node cli\fly-diff.mjs "3*x^4 + 2*x^2 + 5"        # models\D2.bin.gz を自動で使う
node cli\fly-diff.mjs                            # 対話モード
```

- [ ] D3 の全文正答率 95% 以上（1 項ずつ D2 の答えを並べるので、項の数だけ間違える機会が増える）
- [ ] コンソールで多項式の微分が文字で出る → **ひとまずのゴール達成**

## クレジット

`brain/` の FlyBrain（flybrain.js / flybrain.wasm）と FlyWire v783 の派生データは [satorunet/hae](https://github.com/satorunet/hae)（MIT License）のもの。モデルは Shiu et al. (2024) の全脳 LIF モデルに基づく。
