// エンコーダの登録簿。新しいエンコーダはここに1行足す
import * as v0 from "./v0.mjs";
import * as v1 from "./v1.mjs";
const ENCODERS = { v0, v1 };
export function getEncoder(name) {
    const e = ENCODERS[name];
    if (!e) throw new Error(`エンコーダ "${name}" がありません（候補: ${Object.keys(ENCODERS).join(", ")}）`);
    return e;
}
