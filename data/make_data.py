r"""
fly-diff 教材生成スクリプト（Phase 0）

SymPy を「正解を作る先生」としてだけ使う。
推論（ハエの脳が答える時）には一切使わない。

使い方（PowerShell）:
    python data\make_data.py
    python data\make_data.py --d3-count 500 --seed 1

出力（data\generated\）:
    D1_problems.jsonl / D1_steps.jsonl   x^n           (n = 0..9)
    D2_problems.jsonl / D2_steps.jsonl   c*x^n         (c = 1..9, n = 0..9)
    D3_problems.jsonl                    D2 の項を 2〜3 個足した多項式（評価専用）
    manifest.json                        件数・設定・ハッシュ
"""

import argparse
import hashlib
import json
import random
from pathlib import Path

import sympy as sp

X = sp.Symbol("x")

# ハエが押せるキー（この順番は今後ずっと固定）
KEYS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "x", "*", "^", "END"]


# ------------------------------------------------------------
# 表記ルール（入力側：人間が書く式）
#   c=1 は係数を省略、n=1 は ^1 を省略、n=0 は数字だけ
# ------------------------------------------------------------
def format_input_term(c: int, n: int) -> str:
    if n == 0:
        return str(c)
    var = "x" if n == 1 else f"x^{n}"
    return var if c == 1 else f"{c}*{var}"


# ------------------------------------------------------------
# 表記ルール（出力側：ハエが打つ答え）
#   必ず「係数*x^指数」の形。係数は常に書く（1*x は出ない: 微分結果の
#   係数が 1 になるのは d/dx x = 1 の定数だけなので問題にならない）
#   指数 0 → 係数だけ / 指数 1 → 係数*x / それ以外 → 係数*x^指数
# ------------------------------------------------------------
def format_output_term(coef: int, deg: int) -> str:
    if deg == 0:
        return str(coef)
    if deg == 1:
        return f"{coef}*x"
    return f"{coef}*x^{deg}"


def format_output_poly(expr) -> str:
    """SymPy の式を、ハエの出力表記の多項式文字列にする（次数の高い順）"""
    expr = sp.expand(expr)
    terms = [(deg[0], int(coef)) for deg, coef in sp.Poly(expr, X).terms() if coef != 0]
    if not terms:
        return "0"
    terms.sort(key=lambda t: -t[0])
    for _, coef in terms:
        if coef < 0:
            raise ValueError("負の係数は現在の対象範囲外です")
    return " + ".join(format_output_term(coef, deg) for deg, coef in terms)


def term_derivative(c: int, n: int) -> str:
    """1 項の微分を SymPy で求め、出力表記にする"""
    return format_output_poly(sp.diff(sp.Integer(c) * X**n, X))


def to_keys(answer: str) -> list:
    """答えの文字列 → 押すキーの列（最後に END）"""
    keys = list(answer.replace(" ", ""))
    for k in keys:
        if k not in KEYS:
            raise ValueError(f"押せないキー {k!r} が答えに含まれています: {answer}")
    return keys + ["END"]


def make_term_problem(domain: str, c: int, n: int) -> dict:
    answer = term_derivative(c, n)
    return {
        "domain": domain,
        "id": f"{domain}:c{c}:n{n}",
        "expr": format_input_term(c, n),
        "c": c,
        "n": n,
        "answer": answer,
        "keys": to_keys(answer),
    }


def steps_of(problem: dict) -> list:
    """1 問を「途中回答 → 次のキー」の行に分解する"""
    rows, prefix = [], ""
    for i, key in enumerate(problem["keys"]):
        rows.append({
            "domain": problem["domain"],
            "problem": problem["id"],
            "c": problem["c"],
            "n": problem["n"],
            "prefix": prefix,
            "step": i,
            "next": key,
        })
        if key != "END":
            prefix += key
    return rows


def make_d3(count: int, seed: int) -> list:
    rng = random.Random(seed)
    seen, out = set(), []
    tries = 0
    while len(out) < count:
        tries += 1
        if tries > count * 100:
            raise RuntimeError("D3 の問題が作れません（count が大きすぎる可能性）")
        k = rng.choice([2, 3])
        degrees = sorted(rng.sample(range(0, 10), k), reverse=True)
        terms = [(rng.randint(1, 9), n) for n in degrees]
        key = tuple(terms)
        if key in seen:
            continue
        seen.add(key)
        poly = sum(sp.Integer(c) * X**n for c, n in terms)
        expr = " + ".join(format_input_term(c, n) for c, n in terms)
        out.append({
            "domain": "D3",
            "id": f"D3:{len(out):04d}",
            "expr": expr,
            "terms": [{"c": c, "n": n} for c, n in terms],
            "answer": format_output_poly(sp.diff(poly, X)),
        })
    return out


def write_jsonl(path: Path, rows: list) -> str:
    text = "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows)
    path.write_text(text, encoding="utf-8", newline="\n")
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(Path(__file__).parent / "generated"))
    ap.add_argument("--d3-count", type=int, default=300)
    ap.add_argument("--seed", type=int, default=20261022)
    args = ap.parse_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    d1 = [make_term_problem("D1", 1, n) for n in range(0, 10)]
    d2 = [make_term_problem("D2", c, n) for c in range(1, 10) for n in range(0, 10)]
    d3 = make_d3(args.d3_count, args.seed)

    manifest = {
        "generator": "make_data.py",
        "sympy": sp.__version__,
        "seed": args.seed,
        "keys": KEYS,
        "files": {},
    }

    for name, problems in [("D1", d1), ("D2", d2)]:
        steps = [row for p in problems for row in steps_of(p)]
        manifest["files"][f"{name}_problems.jsonl"] = {
            "count": len(problems), "sha": write_jsonl(out / f"{name}_problems.jsonl", problems)}
        manifest["files"][f"{name}_steps.jsonl"] = {
            "count": len(steps), "sha": write_jsonl(out / f"{name}_steps.jsonl", steps)}

    manifest["files"]["D3_problems.jsonl"] = {
        "count": len(d3), "sha": write_jsonl(out / "D3_problems.jsonl", d3)}

    (out / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    for f, info in manifest["files"].items():
        print(f"{f:22s} {info['count']:5d} rows")
    print(f"saved to {out}")


if __name__ == "__main__":
    main()
