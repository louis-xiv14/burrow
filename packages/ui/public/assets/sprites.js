// Small pixel-art décor items unlocked as Hopper levels up (and seasonal ones).
// Each sprite: rows of characters, "." is empty, other letters index the palette.
const PAL = {
  G: "#22c55e", g: "#15803d", B: "#7c2d12", b: "#c2410c", W: "#f8fafc", w: "#cbd5e1", R: "#dc2626", r: "#991b1b",
  Y: "#fde047", y: "#ca8a04", O: "#f97316", o: "#c2410c", K: "#1f2937", k: "#4b5563", U: "#3b82f6", u: "#1d4ed8",
  P: "#a855f7", p: "#7e22ce", T: "#14532d", t: "#166534", S: "#fef3c7", N: "#8b5a2b", n: "#5b3a1a", C: "#06b6d4",
};
export const ITEM_SPRITES = {
  plant: ["...G..G...", "..GGG.GG..", ".GgGGGgGG.", "..GGgGGG..", "...GgGG...", "....gg....", "..bbbbbb..", "..BbbbbB..", "...BbbB...", "...BBBB..."],
  mug: ["..w.w...", ".w.w....", "WWWWWW..", "WRRRRWWW", "WRrRRW.W", "WRRRRWWW", "WRRRRW..", ".WWWW..."],
  lamp: ["..YYYY..", ".YYYYYY.", "YYYYYYYY", "...kk...", "...kk...", "...kk...", "...kk...", "..kkkk..", ".KKKKKK."],
  books: ["..UUUUUUU.", "..UuuuuuU.", "RRRRRRRR..", "RrrrrrrR..", ".PPPPPPPP.", ".PppppppP.", "GGGGGGGGG.", "GgggggggG."],
  carrot: ["...g.g", "....gg", "...OO.", "..OoO.", ".OOO..", ".OoO..", "OOO...", "OO...."],
  radio: [".......k", "......k.", "KKKKKKKK", "KwwKkkkK", "KwwKYkYK", "KwwKkkkK", "KKKKKKKK", ".K....K."],
  trophy: ["YYYYYYYY", "YyYYYYyY", ".YYYYYY.", "..YYYY..", "...YY...", "...YY...", "..NNNN..", ".NnnnnN."],
  star: ["....Y....", "...YYY...", "YYYYYYYYY", ".YYYYYYY.", "..YYYYY..", ".YYY.YYY.", "YY.....YY"],
  crown: ["Y..Y..Y", "YY.Y.YY", "YYYYYYY", "YRYUYRY", "YYYYYYY"],
  rug: [],
  tree: ["....Y....", "...TtT...", "..TtRtT..", ".TtTtTtT.", "..TtUtT..", ".TtTtTYt.", "TtRtTtTtT", "....n....", "....n...."],
  gift: ["..Y.Y..", "...Y...", "RRRYRRR", "RrrYrrR", "YYYYYYY", "RrrYrrR", "RRRYRRR"],
};
export function drawSprite(X, rows, x, y, s) {
  for (let i = 0; i < rows.length; i++) for (let j = 0; j < rows[i].length; j++) {
    const ch = rows[i][j];
    if (ch === ".") continue;
    X.fillStyle = PAL[ch]; X.fillRect(Math.round(x + j * s), Math.round(y + i * s), s, s);
  }
}
export const spriteSize = (rows, s) => ({ w: (rows[0]?.length ?? 0) * s, h: rows.length * s });
