'use strict';
// ============================================================
//  弾・アイテムのスプライト（起動時にオフスクリーンへ描いてキャッシュ）
// ============================================================

const SPR = 2; // 事前描画の解像度倍率

const BCOL = {
  red: { rim: '#ff3434', core: '#ffffff' },
  orange: { rim: '#ff9a28', core: '#ffffff' },
  yellow: { rim: '#ffe03a', core: '#ffffff' },
  green: { rim: '#38ee68', core: '#ffffff' },
  cyan: { rim: '#34e2ff', core: '#ffffff' },
  blue: { rim: '#4a68ff', core: '#ffffff' },
  purple: { rim: '#b84cff', core: '#ffffff' },
  pink: { rim: '#ff5ad2', core: '#ffffff' },
  white: { rim: '#c8c8e0', core: '#ffffff' },
  dark: { rim: '#e8286e', core: '#14000a' },
  // 2.8.0 で足した色：金（福の神・方位神）、茶（古びた弾）、煤（黒い煙の粒）
  gold: { rim: '#ffc828', core: '#fffbe2' },
  brown: { rim: '#b27a42', core: '#fff0d8' },
  soot: { rim: '#8c8498', core: '#16121c' },
};
// 形によって色を変えるもの。煤の小弾は、芯が黒いと暗い背景では中が空の輪（消えかけの飾り）に見えるので、芯を明るい灰にする（2.26.0。大きな煤の玉は黒い煙のまま）
const BCOL_BY_TYPE = { 'small:soot': { rim: '#8c8498', core: '#e2dcee' } };
const BCOLOR_NAMES = Object.keys(BCOL);

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function radialOrb(ctx, r, col, coreStop = 0.35, soft = false) {
  if (soft) { // 大きな光の玉（large）は、いままでどおりふちをぼかす
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, col.core); g.addColorStop(coreStop, col.core); g.addColorStop(coreStop + 0.2, col.rim); g.addColorStop(0.82, hexA(col.rim, 0.55)); g.addColorStop(1, hexA(col.rim, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    return;
  }
  // 光のにじみ → 色の玉（ふちをくっきり）→ 白い芯 の順に重ねる
  const g = ctx.createRadialGradient(0, 0, r * 0.7, 0, 0, r);
  g.addColorStop(0, hexA(col.rim, 0.6));
  g.addColorStop(1, hexA(col.rim, 0));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
  const rb = r * 0.86;
  const b = ctx.createRadialGradient(0, 0, 0, 0, 0, rb);
  b.addColorStop(0, col.core);
  b.addColorStop((coreStop + 0.06) / 0.86, col.core);
  b.addColorStop(Math.min(0.92, (coreStop + 0.3) / 0.86), col.rim);
  b.addColorStop(1, col.rim);
  ctx.fillStyle = b;
  ctx.beginPath(); ctx.arc(0, 0, rb, 0, TAU); ctx.fill();
}

function starPath(ctx, outer, inner, points = 5, rot = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rot + (i * Math.PI) / points;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

// size: 描画サイズ(px), hitR: 当たり判定半径, rotate: 進行方向に回転, spin: 自転速度
const BTYPES = {
  small: { size: 14, hitR: 2.6, draw: (c, col) => radialOrb(c, 6.5, col, 0.36) },
  ball: { size: 22, hitR: 4.4, draw: (c, col) => radialOrb(c, 10, col, 0.42) },
  large: { size: 46, hitR: 10, additive: true, draw: (c, col) => radialOrb(c, 22, col, 0.34, true) },
  dot: { size: 10, hitR: 2.0, draw: (c, col) => radialOrb(c, 4.5, col, 0.3) },
  rice: {
    size: 18, hitR: 2.4, rotate: true,
    draw: (c, col) => {
      c.fillStyle = hexA(col.rim, 0.35);
      c.beginPath(); c.ellipse(0, 0, 8.5, 4.6, 0, 0, TAU); c.fill();
      c.fillStyle = col.rim;
      c.beginPath(); c.ellipse(0, 0, 7.2, 3.6, 0, 0, TAU); c.fill();
      c.fillStyle = col.core;
      c.beginPath(); c.ellipse(0, 0, 4.4, 1.7, 0, 0, TAU); c.fill();
    },
  },
  kunai: {
    size: 20, hitR: 2.4, rotate: true,
    draw: (c, col) => {
      c.fillStyle = col.rim;
      c.beginPath();
      c.moveTo(9, 0); c.lineTo(0, -3.8); c.lineTo(-7, -2.4); c.lineTo(-9, -4); c.lineTo(-7.5, 0);
      c.lineTo(-9, 4); c.lineTo(-7, 2.4); c.lineTo(0, 3.8); c.closePath(); c.fill();
      c.strokeStyle = col.core; c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(-5, 0); c.lineTo(6, 0); c.stroke();
    },
  },
  amulet: {
    size: 20, hitR: 2.8, rotate: true,
    draw: (c, col) => {
      c.fillStyle = '#fbf6ec';
      c.fillRect(-7.5, -4.6, 15, 9.2);
      c.strokeStyle = col.rim; c.lineWidth = 1.6;
      c.strokeRect(-7.5, -4.6, 15, 9.2);
      c.fillStyle = col.rim;
      c.fillRect(-4, -1.6, 8, 3.2);
    },
  },
  star: {
    size: 20, hitR: 3.2, spin: 0.12,
    draw: (c, col) => {
      c.fillStyle = hexA(col.rim, 0.4); starPath(c, 9, 4); c.fill();
      c.fillStyle = col.rim; starPath(c, 7.5, 3.3); c.fill();
      c.fillStyle = col.core; starPath(c, 3.8, 1.7); c.fill();
    },
  },
  bigstar: {
    size: 38, hitR: 7, spin: 0.05,
    draw: (c, col) => {
      c.fillStyle = hexA(col.rim, 0.3); starPath(c, 18, 8); c.fill();
      c.fillStyle = col.rim; starPath(c, 15, 6.6); c.fill();
      c.fillStyle = col.core; starPath(c, 8, 3.4); c.fill();
    },
  },
  // 蝶弾（進行方向を向く）
  butterfly: {
    size: 24, hitR: 3.0, rotate: true,
    draw: (c, col) => {
      for (const side of [-1, 1]) {
        c.fillStyle = hexA(col.rim, 0.45);
        c.beginPath(); c.ellipse(2, side * 6, 6.5, 4.8, side * 0.55, 0, TAU); c.fill();
        c.fillStyle = col.rim;
        c.beginPath(); c.ellipse(2, side * 5.5, 5, 3.6, side * 0.55, 0, TAU); c.fill();
        c.beginPath(); c.ellipse(-4, side * 4, 3.8, 2.6, -side * 0.5, 0, TAU); c.fill();
        c.fillStyle = hexA(col.core, 0.85);
        c.beginPath(); c.ellipse(2.5, side * 5, 2.2, 1.5, side * 0.55, 0, TAU); c.fill();
      }
      c.strokeStyle = col.core;
      c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(-6, 0); c.lineTo(6, 0); c.stroke();
    },
  },
  ice: {
    size: 22, hitR: 2.6, rotate: true,
    draw: (c, col) => {
      c.fillStyle = hexA(col.rim, 0.4);
      c.beginPath(); c.moveTo(10.5, 0); c.lineTo(0, -4.6); c.lineTo(-10.5, 0); c.lineTo(0, 4.6); c.closePath(); c.fill();
      c.fillStyle = col.rim;
      c.beginPath(); c.moveTo(9, 0); c.lineTo(0, -3.4); c.lineTo(-9, 0); c.lineTo(0, 3.4); c.closePath(); c.fill();
      c.strokeStyle = col.core; c.lineWidth = 1.4;
      c.beginPath(); c.moveTo(-6, 0); c.lineTo(7, 0); c.stroke();
    },
  },
};

// 2.8.0 で足した弾（資料「化物屋敷異変 スペルカード・弾幕案」の見た目）
Object.assign(BTYPES, {
  // 瓦の欠片（反りのある小さな瓦）
  tile: {
    size: 18, hitR: 2.8, rotate: true,
    draw: (c, col) => {
      c.fillStyle = hexA(col.rim, 0.35);
      c.beginPath(); c.ellipse(0, 0, 8.5, 5.5, 0, 0, TAU); c.fill();
      c.fillStyle = col.rim;
      c.beginPath(); c.moveTo(-7, -3); c.quadraticCurveTo(0, -7, 7, -3); c.lineTo(7, 3); c.quadraticCurveTo(0, -1, -7, 3); c.closePath(); c.fill();
      c.fillStyle = hexA(col.core, 0.85);
      c.beginPath(); c.moveTo(-5, -2.6); c.quadraticCurveTo(0, -5.4, 5, -2.6); c.lineTo(5, -1); c.quadraticCurveTo(0, -3.6, -5, -1); c.closePath(); c.fill();
    },
  },
  // 鬼面弾（鬼の顔の大玉）
  oni: {
    size: 46, hitR: 9.5,
    draw: (c, col) => {
      radialOrb(c, 21, col, 0.5);
      c.fillStyle = 'rgba(30,8,8,0.85)';
      // 角
      for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 6, -10); c.lineTo(s * 11, -19); c.lineTo(s * 12, -8); c.closePath(); c.fill(); }
      // 眉と目（にらみ）
      c.lineWidth = 2.2; c.strokeStyle = 'rgba(30,8,8,0.9)';
      for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 2, -5); c.lineTo(s * 10, -8); c.stroke(); }
      c.fillStyle = '#fff6c0';
      for (const s of [-1, 1]) { c.beginPath(); c.ellipse(s * 6, -2, 3, 2.2, s * 0.3, 0, TAU); c.fill(); }
      c.fillStyle = '#200404';
      for (const s of [-1, 1]) { c.beginPath(); c.arc(s * 6, -2, 1.2, 0, TAU); c.fill(); }
      // 口と牙
      c.fillStyle = 'rgba(30,8,8,0.9)';
      c.beginPath(); c.ellipse(0, 7, 8, 4, 0, 0, TAU); c.fill();
      c.fillStyle = '#fffbe8';
      for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 5, 4); c.lineTo(s * 3.5, 8); c.lineTo(s * 2, 4); c.closePath(); c.fill(); }
    },
  },
  // 火の玉（1面の中ボスのスペルカード「かきちぃー大炎上」。2.14.0。自機の2倍くらいの大きさで、ゆっくり回って燃えて見える）
  fireball: {
    size: 68, hitR: 13, additive: true, spin: 0.06,
    draw: (c, col) => {
      // まわりでゆらぐ炎の舌
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU, len = 27 + (i % 3) * 3;
        c.fillStyle = hexA(col.rim, 0.3);
        c.beginPath();
        c.moveTo(Math.cos(a - 0.38) * 15, Math.sin(a - 0.38) * 15);
        c.quadraticCurveTo(Math.cos(a + 0.12) * (len + 3), Math.sin(a + 0.12) * (len + 3), Math.cos(a + 0.38) * 15, Math.sin(a + 0.38) * 15);
        c.closePath();
        c.fill();
      }
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 27);
      g.addColorStop(0, '#fffbe6');
      g.addColorStop(0.28, '#ffe680');
      g.addColorStop(0.58, col.rim);
      g.addColorStop(0.84, hexA(col.rim, 0.45));
      g.addColorStop(1, hexA(col.rim, 0));
      c.fillStyle = g;
      c.beginPath(); c.arc(0, 0, 27, 0, TAU); c.fill();
    },
  },
  // 虫（群れで動く小さな虫）
  bug: {
    size: 16, hitR: 2.6, rotate: true,
    draw: (c, col) => {
      c.strokeStyle = hexA(col.rim, 0.9); c.lineWidth = 1;
      for (const k of [-3, 0, 3]) { c.beginPath(); c.moveTo(k, -2); c.lineTo(k - 1, -6); c.moveTo(k, 2); c.lineTo(k - 1, 6); c.stroke(); }
      c.fillStyle = hexA(col.rim, 0.4);
      c.beginPath(); c.ellipse(0, 0, 7.5, 4.6, 0, 0, TAU); c.fill();
      c.fillStyle = col.rim;
      c.beginPath(); c.ellipse(-1, 0, 5.5, 3.4, 0, 0, TAU); c.fill();
      c.beginPath(); c.arc(5, 0, 2.2, 0, TAU); c.fill();
      c.fillStyle = hexA(col.core, 0.8);
      c.beginPath(); c.ellipse(-2, -1, 2.6, 1.1, 0, 0, TAU); c.fill();
    },
  },
  // 湯呑み
  cup: {
    size: 20, hitR: 3.6,
    draw: (c, col) => {
      c.fillStyle = hexA(col.rim, 0.35);
      c.beginPath(); c.ellipse(0, 0, 9, 9, 0, 0, TAU); c.fill();
      c.fillStyle = '#f4ecdc';
      c.beginPath(); c.moveTo(-6.5, -5); c.lineTo(6.5, -5); c.lineTo(5, 6); c.lineTo(-5, 6); c.closePath(); c.fill();
      c.fillStyle = col.rim;
      c.fillRect(-6.2, -1.5, 12.4, 3.2);
      c.fillStyle = '#5a7a3a';
      c.beginPath(); c.ellipse(0, -5, 6.5, 1.8, 0, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(60,40,20,0.6)'; c.lineWidth = 0.8;
      c.beginPath(); c.ellipse(0, -5, 6.5, 1.8, 0, 0, TAU); c.stroke();
    },
  },
  // 細い針（茶柱・金の針）
  needle: {
    size: 22, hitR: 2.0, rotate: true,
    draw: (c, col) => {
      c.fillStyle = hexA(col.rim, 0.35);
      c.beginPath(); c.ellipse(0, 0, 10.5, 2.8, 0, 0, TAU); c.fill();
      c.fillStyle = col.rim;
      c.beginPath(); c.moveTo(10, 0); c.lineTo(-8, -1.6); c.lineTo(-9.5, 0); c.lineTo(-8, 1.6); c.closePath(); c.fill();
      c.strokeStyle = col.core; c.lineWidth = 0.9;
      c.beginPath(); c.moveTo(-6, 0); c.lineTo(8, 0); c.stroke();
    },
  },
  // 表札の札（木の板に名前）
  card: {
    size: 22, hitR: 3.0, rotate: true,
    draw: (c, col) => {
      c.fillStyle = hexA(col.rim, 0.4);
      c.fillRect(-9.5, -6, 19, 12);
      c.fillStyle = '#c99a62';
      c.fillRect(-8, -4.8, 16, 9.6);
      c.strokeStyle = col.rim; c.lineWidth = 1.4;
      c.strokeRect(-8, -4.8, 16, 9.6);
      c.fillStyle = 'rgba(40,24,10,0.85)';
      for (const x of [-4, 0, 4]) c.fillRect(x - 1.2, -1, 2.4, 2);
    },
  },
  // 小判（福アイテムと見まちがえないよう、楕円で縁を光らせる）
  koban: {
    size: 22, hitR: 3.6,
    draw: (c, col) => {
      c.fillStyle = hexA(col.rim, 0.35);
      c.beginPath(); c.ellipse(0, 0, 10, 7, 0, 0, TAU); c.fill();
      c.fillStyle = col.rim;
      c.beginPath(); c.ellipse(0, 0, 8, 5.6, 0, 0, TAU); c.fill();
      c.strokeStyle = hexA(col.core, 0.85); c.lineWidth = 0.9;
      for (const y of [-2.5, 0, 2.5]) { c.beginPath(); c.moveTo(-5, y); c.lineTo(5, y); c.stroke(); }
      c.strokeStyle = 'rgba(80,50,0,0.6)';
      c.beginPath(); c.ellipse(0, 0, 8, 5.6, 0, 0, TAU); c.stroke();
    },
  },
  // 手鞠
  temari: {
    size: 26, hitR: 5.2, spin: 0.06,
    draw: (c, col) => {
      c.fillStyle = hexA(col.rim, 0.35);
      c.beginPath(); c.arc(0, 0, 12, 0, TAU); c.fill();
      c.fillStyle = '#fff6ee';
      c.beginPath(); c.arc(0, 0, 10, 0, TAU); c.fill();
      c.strokeStyle = col.rim; c.lineWidth = 2;
      for (let k = 0; k < 3; k++) { c.save(); c.rotate((k * Math.PI) / 3); c.beginPath(); c.ellipse(0, 0, 10, 4, 0, 0, TAU); c.stroke(); c.restore(); }
      c.strokeStyle = '#3a6ad8'; c.lineWidth = 1.2;
      c.beginPath(); c.arc(0, 0, 10, 0, TAU); c.stroke();
    },
  },
  // 足跡
  foot: {
    size: 20, hitR: 3.0, rotate: true,
    draw: (c, col) => {
      c.fillStyle = hexA(col.rim, 0.35);
      c.beginPath(); c.ellipse(0, 0, 9, 6, 0, 0, TAU); c.fill();
      c.fillStyle = col.rim;
      c.beginPath(); c.ellipse(-1.5, 0, 5.5, 3.6, 0, 0, TAU); c.fill();
      for (const [x, y] of [[5, -3], [6.5, -1], [7, 1], [6.5, 3]]) { c.beginPath(); c.arc(x, y, 1.2, 0, TAU); c.fill(); }
      c.fillStyle = hexA(col.core, 0.8);
      c.beginPath(); c.ellipse(-2, -1, 2.5, 1.2, 0, 0, TAU); c.fill();
    },
  },
  // 餅（上棟式の餅撒き）
  mochi: {
    size: 40, hitR: 9,
    draw: (c, col) => {
      c.fillStyle = hexA(col.rim, 0.3);
      c.beginPath(); c.ellipse(0, 1, 18, 15, 0, 0, TAU); c.fill();
      c.fillStyle = '#fbf8f0';
      c.beginPath(); c.ellipse(0, 1, 15, 12, 0, 0, TAU); c.fill();
      c.fillStyle = 'rgba(180,190,220,0.45)';
      c.beginPath(); c.ellipse(2, 5, 12, 7, 0, 0, Math.PI); c.fill();
      c.fillStyle = col.rim;
      c.beginPath(); c.arc(0, -1, 2.6, 0, TAU); c.fill();
    },
  },
  // 子分の家鳴（小鬼）
  kobun: {
    size: 22, hitR: 4,
    draw: (c, col) => {
      c.fillStyle = hexA(col.rim, 0.35);
      c.beginPath(); c.arc(0, 1, 10, 0, TAU); c.fill();
      c.fillStyle = col.rim;
      c.beginPath(); c.arc(0, 2, 7, 0, TAU); c.fill();
      for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 3, -3); c.lineTo(s * 6, -9); c.lineTo(s * 6.5, -2); c.closePath(); c.fill(); }
      c.fillStyle = '#fff8e0';
      for (const s of [-1, 1]) { c.beginPath(); c.arc(s * 2.6, 1, 1.6, 0, TAU); c.fill(); }
      c.fillStyle = '#100008';
      for (const s of [-1, 1]) { c.beginPath(); c.arc(s * 2.6, 1.2, 0.8, 0, TAU); c.fill(); }
    },
  },
  // 瓦礫（木片や崩れた壁のかけら）
  rubble: {
    size: 20, hitR: 3.4, spin: 0.08,
    draw: (c, col) => {
      c.fillStyle = hexA(col.rim, 0.35);
      c.beginPath(); c.arc(0, 0, 9, 0, TAU); c.fill();
      c.fillStyle = col.rim;
      c.beginPath(); c.moveTo(-6, -4); c.lineTo(1, -7); c.lineTo(7, -2); c.lineTo(5, 5); c.lineTo(-2, 6); c.lineTo(-7, 2); c.closePath(); c.fill();
      c.strokeStyle = hexA(col.core, 0.7); c.lineWidth = 1;
      c.beginPath(); c.moveTo(-3, -3); c.lineTo(3, 2); c.stroke();
    },
  },
});
// 十二支の印の大玉（zodiac0〜zodiac11。子・丑・寅…）
const ZODIAC_SIGNS = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
ZODIAC_SIGNS.forEach((ch, i) => {
  BTYPES['zodiac' + i] = {
    size: 42, hitR: 9,
    draw: (c, col) => {
      radialOrb(c, 19, col, 0.55);
      c.fillStyle = 'rgba(60,30,0,0.85)';
      c.font = `700 15px ${FONT_JP}`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(ch, 0, 1);
    },
  };
});

// 弾のスプライト（試験用。2.19.0 でユーザーの指定「弾のスプライトを導入してみる（試験用）」）
// オプションの「弾の見た目」をスプライトにすると（Settings.bulletSprites）、img/bullets.png から弾の絵を切り出して使う。
// 画像の並び：行が弾の形（types の順。行の高さは BTYPES の size × SPR）、列が色（colors の順）。マスは正方形。向きのある弾は右向き。
// 画像にない弾（瓦・虫・湯呑み・手鞠・小判など、その面だけの弾）は、いつもコードで描いた絵。画像は tools/make-bullets.py で作る
const BULLET_SHEET = {
  types: ['small', 'ball', 'large', 'dot', 'rice', 'kunai', 'needle', 'card', 'star', 'butterfly', 'amulet'],
  colors: BCOLOR_NAMES,
};
function bulletSheetRect(type, color) {
  const ti = BULLET_SHEET.types.indexOf(type), ci = BULLET_SHEET.colors.indexOf(color);
  if (ti < 0 || ci < 0) return null;
  let y = 0;
  for (let i = 0; i < ti; i++) y += BTYPES[BULLET_SHEET.types[i]].size * SPR;
  const s = BTYPES[type].size * SPR;
  return { x: ci * s, y, s };
}

// 弾の絵のまわりに、暗いふちを付ける（明るい背景や弾どうしの重なりでも、1つずつ見分けられるように）。
// 絵の形（透けかた）を暗い色で塗ったものを、8方向に少しずらして絵の下に敷く。大きさと当たり判定は変わらない
// 茶・煤の弾は、暗い茶色や黒の背景にまぎれるので、暗いふちの内側に明るいふちも付ける（2.25.0。BULLET_EDGE_LIGHT）
const BULLET_EDGE = { color: 'rgb(10,6,24)', w: 0.9, a: 0.55 };
const BULLET_EDGE_LIGHT = { brown: { color: 'rgb(255,226,178)', w: 0.75, a: 0.5 }, soot: { color: 'rgb(226,220,246)', w: 0.75, a: 0.6 } };
function addBulletEdge(c, edge = BULLET_EDGE) {
  const w = c.width, h = c.height;
  const sil = makeCanvas(w, h), sx = sil.getContext('2d');
  sx.drawImage(c, 0, 0);
  sx.globalCompositeOperation = 'source-in';
  sx.fillStyle = edge.color;
  sx.fillRect(0, 0, w, h);
  const x = c.getContext('2d');
  x.save();
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalCompositeOperation = 'destination-over';
  x.globalAlpha = edge.a;
  const d = edge.w * SPR;
  for (let i = 0; i < 8; i++) x.drawImage(sil, Math.cos((i / 8) * TAU) * d, Math.sin((i / 8) * TAU) * d);
  x.restore();
}

const spriteCache = new Map();
function getBulletSprite(type, color) {
  const sheet = typeof Settings !== 'undefined' && Settings.bulletSprites ? Images.get('bullets') : null;
  const rect = sheet && bulletSheetRect(type, color);
  const key = (rect ? 'sheet:' : '') + type + ':' + color;
  let c = spriteCache.get(key);
  if (!c) {
    const def = BTYPES[type];
    c = makeCanvas(def.size * SPR, def.size * SPR);
    const x = c.getContext('2d');
    if (rect) x.drawImage(sheet, rect.x, rect.y, rect.s, rect.s, 0, 0, rect.s, rect.s);
    else {
      x.scale(SPR, SPR);
      x.translate(def.size / 2, def.size / 2);
      def.draw(x, BCOL_BY_TYPE[`${type}:${color}`] || BCOL[color] || BCOL.white);
      if (!def.additive) {
        if (BULLET_EDGE_LIGHT[color]) addBulletEdge(c, BULLET_EDGE_LIGHT[color]);
        addBulletEdge(c);
      }
    }
    spriteCache.set(key, c);
  }
  return c;
}

// 弾が出現するときの光
function getGlowSprite(color) {
  const key = 'glow:' + color;
  let c = spriteCache.get(key);
  if (!c) {
    const size = 32;
    c = makeCanvas(size * SPR, size * SPR);
    const x = c.getContext('2d');
    x.scale(SPR, SPR);
    x.translate(size / 2, size / 2);
    const rim = (BCOL[color] || BCOL.white).rim;
    const g = x.createRadialGradient(0, 0, 0, 0, 0, 15);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.3, hexA(rim, 0.7));
    g.addColorStop(1, hexA(rim, 0));
    x.fillStyle = g;
    x.beginPath(); x.arc(0, 0, 15, 0, TAU); x.fill();
    spriteCache.set(key, c);
  }
  return c;
}

// ------------------------------------------------------------
//  アイテム
// ------------------------------------------------------------
const ITEM_DEFS = {
  power: { size: 12, color: '#e03030', label: 'P' },
  bigpower: { size: 18, color: '#e03030', label: 'P' },
  point: { size: 12, color: '#3050e0', label: '点' },
  bomb: { size: 16, color: '#22a848', label: 'B' },
  life: { size: 18, color: '#e03aa0', label: '★' },
  full: { size: 16, color: '#e0a020', label: 'F' },
  star: { size: 10 },
};

function getItemSprite(type) {
  const key = 'item:' + type;
  let c = spriteCache.get(key);
  if (!c) {
    const d = ITEM_DEFS[type];
    const pad = 4, size = d.size + pad * 2;
    c = makeCanvas(size * SPR, size * SPR);
    const x = c.getContext('2d');
    x.scale(SPR, SPR);
    x.translate(size / 2, size / 2);
    if (type === 'star') {
      x.fillStyle = 'rgba(200,255,140,0.45)'; starPath(x, 6.5, 2.8); x.fill();
      x.fillStyle = '#e8ffb0'; starPath(x, 4.5, 2); x.fill();
    } else {
      const s = d.size / 2;
      const g = x.createLinearGradient(0, -s, 0, s);
      g.addColorStop(0, hexA(d.color, 0.75));
      g.addColorStop(1, d.color);
      x.fillStyle = g;
      x.beginPath();
      x.roundRect ? x.roundRect(-s, -s, s * 2, s * 2, 2.5) : x.rect(-s, -s, s * 2, s * 2);
      x.fill();
      x.strokeStyle = 'rgba(255,255,255,0.9)';
      x.lineWidth = 1.2;
      x.stroke();
      x.fillStyle = '#fff';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.font = `bold ${Math.round(d.size * 0.72)}px ${FONT_JP}`;
      x.fillText(d.label, 0, 0.5);
    }
    spriteCache.set(key, c);
  }
  return c;
}

// ------------------------------------------------------------
//  自機の弾の絵（上向き。中心が (0, 0)。1 単位 = 1px。太さの倍率 PSHOT_THICK はここに入っている）
// ------------------------------------------------------------
const PSHOT_SPR = 3; // 事前描画の解像度倍率
const PSHOT_ART = {
  // 霊夢の札：白い紙・朱の枠・朱の印。後ろに朱の光が尾を引く
  amulet: { hit: '255,130,140', w: 20, h: 40, draw(c) {
    pshotTrail(c, 0, 4, 4.4, 15, '255,70,90', 0.5);
    c.fillStyle = 'rgba(255,90,110,0.35)'; c.fillRect(-5.4, -8.2, 10.8, 16.4);
    c.fillStyle = '#fffaf2'; c.fillRect(-4.4, -7, 8.8, 14);
    c.strokeStyle = '#e8364c'; c.lineWidth = 0.9; c.strokeRect(-3.6, -6.2, 7.2, 12.4);
    c.fillStyle = '#e8364c'; c.fillRect(-0.6, -4.6, 1.2, 9.2); c.fillRect(-2.2, -3.4, 4.4, 1.1); c.fillRect(-1.8, -0.6, 3.6, 1.1); c.fillRect(-2.2, 2.2, 4.4, 1.1);
  } },
  // 誘導する札：小さめで紫。尾は長め
  homing: { hit: '190,130,255', w: 18, h: 36, draw(c) {
    pshotTrail(c, 0, 3, 3.6, 14, '170,90,255', 0.6);
    c.fillStyle = 'rgba(190,120,255,0.45)'; c.fillRect(-4.8, -6, 9.6, 12);
    c.fillStyle = '#f8f0ff'; c.fillRect(-3.9, -5, 7.8, 10);
    c.strokeStyle = '#9a3cff'; c.lineWidth = 0.9; c.strokeRect(-3.2, -4.3, 6.4, 8.6);
    c.fillStyle = '#9a3cff'; c.beginPath(); c.arc(0, 0, 1.7, 0, TAU); c.fill();
  } },
  // 針：先のとがった銀の針。芯が白く、まわりが赤く光る
  needle: { hit: '255,150,170', w: 12, h: 34, draw(c) {
    c.fillStyle = 'rgba(255,60,100,0.28)'; c.beginPath(); c.ellipse(0, 0, 3.6, 15, 0, 0, TAU); c.fill();
    c.fillStyle = '#ff5c7c'; c.beginPath(); c.moveTo(0, -14); c.lineTo(2, -6); c.lineTo(1.5, 11); c.lineTo(0, 13); c.lineTo(-1.5, 11); c.lineTo(-2, -6); c.closePath(); c.fill();
    c.fillStyle = '#fff4f6'; c.beginPath(); c.moveTo(0, -12.5); c.lineTo(0.9, -5); c.lineTo(0.7, 9); c.lineTo(-0.7, 9); c.lineTo(-0.9, -5); c.closePath(); c.fill();
  } },
  // 魔理沙の星：金の星。まわりに光
  star: { hit: '255,225,130', w: 26, h: 26, draw(c) {
    const g = c.createRadialGradient(0, 0, 2, 0, 0, 12); g.addColorStop(0, 'rgba(255,230,120,0.55)'); g.addColorStop(1, 'rgba(255,200,60,0)');
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, 12, 0, TAU); c.fill();
    c.fillStyle = '#ffc832'; starPath(c, 8.2, 3.7); c.fill();
    c.fillStyle = '#fff6c8'; starPath(c, 5.4, 2.4); c.fill();
  } },
  // マジックミサイル：緑の光の矢と噴射
  missile: { hit: '130,255,170', w: 20, h: 40, draw(c) {
    pshotTrail(c, 0, 4, 3.4, 15, '130,255,170', 0.75);
    c.fillStyle = 'rgba(90,255,140,0.4)'; c.beginPath(); c.ellipse(0, -1, 5.8, 10, 0, 0, TAU); c.fill();
    c.fillStyle = '#4ce678'; c.beginPath(); c.moveTo(0, -10); c.quadraticCurveTo(4.2, -4, 3.6, 4); c.lineTo(5.4, 7); c.lineTo(-5.4, 7); c.lineTo(-3.6, 4); c.quadraticCurveTo(-4.2, -4, 0, -10); c.fill();
    c.fillStyle = '#eafff0'; c.beginPath(); c.ellipse(0, -2, 1.5, 5, 0, 0, TAU); c.fill();
  } },
};
// 弾の後ろに引く光の尾（y から len だけ下へ、先細りでうすくなる）
function pshotTrail(c, x, y, w, len, rgb, a) {
  const g = c.createLinearGradient(0, y, 0, y + len);
  g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
  c.fillStyle = g;
  c.beginPath(); c.moveTo(x - w, y); c.lineTo(x + w, y); c.lineTo(x + w * 0.35, y + len); c.lineTo(x - w * 0.35, y + len); c.closePath(); c.fill();
}
function getPShotSprite(kind) {
  const key = 'pshot:' + kind;
  let c = spriteCache.get(key);
  if (!c) {
    const d = PSHOT_ART[kind];
    c = makeCanvas(d.w * PSHOT_SPR, d.h * PSHOT_SPR);
    const x = c.getContext('2d');
    x.scale(PSHOT_SPR, PSHOT_SPR);
    x.translate(d.w / 2, d.h / 2);
    d.draw(x);
    spriteCache.set(key, c);
  }
  return c;
}
