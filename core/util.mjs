// ブラウザでも Node でも使える小道具（Node 専用の import をしないこと）

// ハエが押せるキー（make_data.py と同じ順番。変えないこと）
export const KEYS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "x", "*", "^", "END"];

export function hashString(text) {
    let h = 2166136261;
    for (const ch of text) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return h >>> 0;
}

export function mulberry32(seed) {
    return () => {
        let t = (seed += 0x6D2B79F5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
