# 使わせてもらっているもの（ライセンス）

このリポジトリには、ほかのプロジェクトのコードとデータが入っています。それぞれ元のライセンスのままです。

| もの | 場所 | 出どころ | ライセンス |
|---|---|---|---|
| 脳のシミュレーター FlyBrain（WebAssembly とその JS） | `brain/flybrain.js`, `brain/flybrain.wasm` | [satorunet/hae](https://github.com/satorunet/hae) | MIT（`web/LICENSE-hae.txt`） |
| 3D の体の動かし方 | `web/body3d.js`, `web/headjerk.js`。`web/keyfly.js` は hae の `suji/flag.js` を元に書き直したもの | [satorunet/hae](https://github.com/satorunet/hae) | MIT（`web/LICENSE-hae.txt`） |
| 全脳モデル（LIF モデルとパラメータ） | FlyBrain の中身 | [philshiu/Drosophila_brain_model](https://github.com/philshiu/Drosophila_brain_model)（Shiu et al., *Nature* 2024） | MIT |
| コネクトーム（配線）と細胞の分類 | `brain/data/flywire783.fbg.gz`, `brain/data/mb783.json` | [FlyWire](https://codex.flywire.ai/)（Dorkenwald, Matsliah et al. 2024）、細胞型の注釈は [Schlegel et al. 2024](https://github.com/flyconnectome/flywire_annotations) | CC-BY 4.0 |
| ハエの体（NeuroMechFly v2 の骨格・メッシュ・歩行の記録） | `web/nmf/` | [flygym](https://github.com/NeLy-EPFL/flygym)（NeLy-EPFL） | Apache-2.0（`web/nmf/LICENSE-flygym.txt`） |
| three.js | `web/vendor/three.module.min.js` | [three.js](https://threejs.org/) | MIT（`web/vendor/three.LICENSE`） |

このプロジェクトで書いたもの（`core/`, `train/`, `eval/`, `cli/`, `data/make_data.py`, `web/app.js`, `web/brain-worker.js`, `web/keyfly.js`, `web/style.css`, `index.html`）のライセンスは、公開する人が決めてください（決めていない場合、他の人は使えません）。
