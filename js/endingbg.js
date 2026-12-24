'use strict';
// ============================================================
//  エンディング・エンドロール・クリアしたあとのリザルトの背景（2.26.0）
//  メインメニューの背景（js/menubg.js）には屋敷が建っているので、屋敷が崩れたあとの場面には使えない。ここは屋敷のない景色だけ。
//
//  景色は「場所 × 時刻」で決める。
//    場所：village（人里の家々）、shrine（神社の縁側）、shop（店の表と天井裏の窓）
//    時刻：dusk（夕暮れ）、night（夜）、dawn（朝）
//  動かないものは、景色ごとに一度だけ別のキャンバスに描いておく（同じ場所なら形は同じなので、重ねて溶かすと時間がたったように見える）。
//  ページと景色の組は ENDING_SCENES。景色を変えるときはここを直す（文は js/story.js の ENDINGS）
// ============================================================

// キャラクターごとの、ページの順の景色（最後の1つは「Ending No.」の画面）
//   rooms：借りられていた部屋が家々へ帰っていく  work：屋根の上で直して回る小さな灯り  bell：鈴の音の輪
const ENDING_SCENES = {
  reimu: ['village:dusk:rooms', 'village:night:work', 'village:night', 'shrine:night:bell', 'shrine:dawn', 'shrine:dawn'],
  marisa: ['village:dusk:rooms', 'village:night', 'shop:night:bell', 'shop:dawn', 'village:dawn', 'village:dawn'],
};

const ENDING_TIMES = {
  dusk: {
    sky: ['#2c2358', '#7a3f78', '#d9705a', '#f7b56a'], far: '#7d4a72', far2: '#5f3862', tree: '#4a2f52', sun: [430, 300, 'rgba(255,226,150,0.95)', 'rgba(255,150,80,0)', 190],
    wall: '#6b4a4c', board: 'rgba(40,20,36,0.4)', roof: '#40304c', edge: 'rgba(255,190,120,0.55)', ground: ['#54364a', '#1d1428'], front: '#2a1e38', frontRoof: '#1c152c', window: 0.55, stars: 0.25, light: 'rgba(255,150,80,0.10)',
  },
  night: {
    sky: ['#070a22', '#101a44', '#1f2f66', '#35488a'], far: '#1c2856', far2: '#151f48', tree: '#0f1736', moon: [520, 58, 24],
    wall: '#2a2e52', board: 'rgba(8,10,30,0.4)', roof: '#171b3a', edge: 'rgba(150,180,255,0.35)', ground: ['#1a2046', '#0a0c20'], front: '#12162f', frontRoof: '#0b0e22', window: 1, stars: 1, light: 'rgba(20,30,90,0.10)',
  },
  dawn: {
    sky: ['#5f8fd0', '#9cc3e8', '#f2d9c4', '#ffe9b8'], far: '#a5b9d2', far2: '#8ca4c0', tree: '#5f8268', sun: [150, 318, 'rgba(255,250,220,1)', 'rgba(255,220,150,0)', 230],
    wall: '#b0906e', board: 'rgba(90,62,40,0.4)', roof: '#5c647c', edge: 'rgba(255,246,214,0.75)', ground: ['#8a7a5c', '#4a4038'], front: '#5a4a4c', frontRoof: '#383a50', window: 0.1, stars: 0, light: 'rgba(255,236,190,0.12)',
  },
};

class EndingBG {
  constructor() {
    this.t = 0;
    this.layers = {};         // 'village:dusk' → 描いておいたキャンバス
    this.now = null;          // いまの景色（'village:dusk:rooms'）
    this.prev = null;
    this.mix = 1;             // 前の景色から溶けた割合
    const r = new RNG(417);
    this.stars = Array.from({ length: 90 }, () => ({ x: r.next() * SCREEN_W, y: Math.pow(r.next(), 1.4) * 280, s: r.next() < 0.15 ? 1.6 : 0.9, p: r.next() * TAU }));
    this.rooms = Array.from({ length: 9 }, (_, i) => ({ x: 60 + ((i * 0.618) % 1) * 520, d: i * 92 + r.next() * 40, w: 26 + r.next() * 20, sway: r.next() * TAU, tilt: (r.next() - 0.5) * 0.5 }));
  }

  // 景色を変える。now：溶かさずにすぐ変える
  show(key, now = false) {
    if (key === this.now) return;
    this.prev = now ? null : this.now;
    this.now = key;
    this.mix = this.prev ? 0 : 1;
  }
  update() {
    this.t++;
    if (this.mix < 1) this.mix = Math.min(1, this.mix + 1 / 60);
  }
  draw(ctx) {
    if (!this.now) return;
    if (this.mix < 1 && this.prev) this.drawScene(ctx, this.prev);
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * this.mix;
    this.drawScene(ctx, this.now);
    ctx.globalAlpha = a;
  }
  // 夜から朝へ、少しずつ溶かして描く（エンドロール）
  drawBetween(ctx, a, b, k) {
    this.drawScene(ctx, a);
    ctx.save();
    ctx.globalAlpha = k;
    if (k > 0) this.drawScene(ctx, b);
    ctx.restore();
  }

  layer(place, time) {
    const key = `${place}:${time}`;
    if (this.layers[key]) return this.layers[key];
    const c = makeCanvas(SCREEN_W * 2, SCREEN_H * 2), x = c.getContext('2d'); // 2倍の細かさ
    x.scale(2, 2);
    c.windows = []; // 灯りのゆらぐ窓
    const T = ENDING_TIMES[time], r = new RNG(place === 'village' ? 58 : 91);
    EndingBG.sky(x, T, time, place === 'shrine' ? [436, 236, 24] : T.moon); // 縁側では、軒の下に月を出す
    EndingBG.hills(x, T);
    EndingBG[place](x, T, r, c, time);
    return (this.layers[key] = c);
  }
  drawScene(ctx, key) {
    const [place, time, extra] = key.split(':'), t = this.t, T = ENDING_TIMES[time], base = ctx.globalAlpha;
    const c = this.layer(place, time);
    ctx.save();
    ctx.drawImage(c, 0, 0, SCREEN_W, SCREEN_H);
    if (T.stars && place !== 'shrine') for (const s of this.stars) {
      if (s.y > 210 && T.stars < 1) continue;
      ctx.globalAlpha = base * T.stars * (0.45 + 0.4 * Math.sin(t * 0.03 + s.p));
      ctx.fillStyle = '#eaf0ff';
      ctx.fillRect(s.x, s.y, s.s, s.s);
    }
    // 窓の灯り
    for (const w of c.windows) {
      const k = T.window * (0.72 + 0.12 * Math.sin(t * 0.04 + w.p) + 0.06 * Math.sin(t * 0.13 + w.p * 3));
      ctx.globalAlpha = base * k * 0.5;
      ctx.drawImage(getGlowSprite('orange'), w.x - w.w, w.y - w.h * 0.8, w.w * 3, w.h * 2.6);
      ctx.globalAlpha = base * k;
      ctx.fillStyle = '#ffd27a';
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.fillStyle = 'rgba(70,40,30,0.75)';
      ctx.fillRect(w.x + w.w / 2 - 0.6, w.y, 1.2, w.h);
      ctx.fillRect(w.x, w.y + w.h / 2 - 0.5, w.w, 1);
    }
    ctx.globalAlpha = base;
    if (extra === 'rooms') this.drawRooms(ctx, base);
    if (extra === 'work') this.drawWork(ctx, base);
    if (extra === 'bell') this.drawBell(ctx, base, ...(place === 'shop' ? [412, 247, true] : [509, 345, false]));
    if (time === 'dawn') this.drawMotes(ctx, base);
    ctx.restore();
  }

  // 借りられていた部屋が、屋根の低いところへゆっくり帰っていく
  drawRooms(ctx, base) {
    for (const m of this.rooms) {
      const f = (this.t + m.d) % 830, k = f / 830, y = -30 + 400 * (1 - Math.pow(1 - k, 1.5)), x = m.x + Math.sin(f * 0.012 + m.sway) * 14 * (1 - k);
      ctx.globalAlpha = base * Math.min(1, k * 8) * Math.max(0, Math.min(1, (1 - k) * 7));
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(m.tilt * (1 - k) + Math.sin(f * 0.02 + m.sway) * 0.05);
      const s = 0.6 + 0.4 * k, w = m.w * s, h = w * 0.62;
      ctx.drawImage(getGlowSprite('orange'), -w * 1.2, -h * 1.6, w * 2.4, h * 3.2);
      ctx.fillStyle = '#4a3350'; ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = '#ffd890'; ctx.fillRect(-w * 0.36, -h * 0.24, w * 0.3, h * 0.5); ctx.fillRect(w * 0.06, -h * 0.24, w * 0.3, h * 0.5);
      ctx.fillStyle = '#2c2038';
      ctx.beginPath(); ctx.moveTo(-w * 0.68, -h / 2 + 1); ctx.lineTo(-w * 0.34, -h * 0.95); ctx.lineTo(w * 0.34, -h * 0.95); ctx.lineTo(w * 0.68, -h / 2 + 1); ctx.fill();
      ctx.restore();
    }
  }
  // 夜な夜な直して回る、屋根の上の小さな影と灯り
  drawWork(ctx, base) {
    const spots = [[214, 333, 0], [352, 333, 2.1], [452, 335, 4.4]];
    for (const [x0, y0, p] of spots) {
      const x = x0 + Math.sin(this.t * 0.006 + p) * 16, hop = Math.abs(Math.sin(this.t * 0.11 + p)) * 2.4, y = y0 - hop;
      ctx.globalAlpha = base * 0.7;
      ctx.drawImage(getGlowSprite('orange'), x - 18, y - 22, 40, 36);
      ctx.globalAlpha = base;
      ctx.fillStyle = '#0a0c1e';
      ctx.beginPath(); ctx.arc(x, y - 7, 3.2, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x - 4, y + 3); ctx.lineTo(x - 2, y - 5); ctx.lineTo(x + 2, y - 5); ctx.lineTo(x + 4, y + 3); ctx.fill();
      ctx.strokeStyle = '#0a0c1e'; ctx.lineWidth = 1.4; // 木づちを振る腕
      const a = -0.9 + Math.sin(this.t * 0.22 + p) * 0.8;
      ctx.beginPath(); ctx.moveTo(x + 1, y - 3); ctx.lineTo(x + 1 + Math.cos(a) * 8, y - 3 + Math.sin(a) * 8); ctx.stroke();
      ctx.fillRect(x - 1 + Math.cos(a) * 8, y - 5 + Math.sin(a) * 8, 5, 3);
    }
  }
  // ちりん、と鳴るたびに広がる輪（hang：窓に下がった鈴も描く。縁側では、座敷の髪の鈴のところから広がる）
  drawBell(ctx, base, x, y, hang) {
    for (let i = 0; i < 3; i++) {
      const k = ((this.t + i * 16) % 200) / 90;
      if (k >= 1) continue;
      ctx.globalAlpha = base * (1 - k) * 0.55;
      ctx.strokeStyle = '#ffe9a8';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(x, y, 5 + k * (hang ? 44 : 78), 0, TAU); ctx.stroke();
    }
    if (!hang) return;
    const sw = Math.sin(this.t * 0.16) * 0.22 * Math.max(0, 1 - ((this.t % 200) / 120));
    ctx.globalAlpha = base;
    ctx.save();
    ctx.translate(x, y - 12); ctx.rotate(sw);
    ctx.strokeStyle = '#c8485a'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(0, 6); ctx.stroke();
    ctx.fillStyle = '#f2c84e'; ctx.beginPath(); ctx.arc(0, 12, 6, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff2b8'; ctx.beginPath(); ctx.arc(-2, 10, 1.8, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#7a5a18'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-4, 14); ctx.lineTo(4, 14); ctx.stroke();
    ctx.restore();
  }
  // 朝の光の中を舞う、細かなほこり
  drawMotes(ctx, base) {
    ctx.fillStyle = '#fff6d8';
    for (const s of this.stars) {
      if (s.s < 1) continue;
      const y = 440 - ((this.t * 0.25 + s.y * 3) % 300), x = (s.x + Math.sin(this.t * 0.01 + s.p) * 20);
      ctx.globalAlpha = base * 0.35 * Math.sin(((440 - y) / 300) * Math.PI);
      ctx.beginPath(); ctx.arc(x, y, 1.5, 0, TAU); ctx.fill();
    }
  }

  // ------------------------------------------------------------
  //  動かないもの
  // ------------------------------------------------------------
  static sky(x, T, time, moon) {
    const g = x.createLinearGradient(0, 0, 0, 345);
    T.sky.forEach((c, i) => g.addColorStop([0, 0.42, 0.8, 1][i], c));
    x.fillStyle = g; x.fillRect(0, 0, SCREEN_W, SCREEN_H);
    if (T.sun) {
      const [sx, sy, c0, c1, R] = T.sun, s = x.createRadialGradient(sx, sy, 6, sx, sy, R);
      s.addColorStop(0, c0); s.addColorStop(0.12, c0); s.addColorStop(0.2, c0.replace(/[\d.]+\)$/, '0.35)')); s.addColorStop(1, c1);
      x.fillStyle = s; x.fillRect(0, 0, SCREEN_W, 400);
    }
    if (T.moon) {
      const [mx, my, R] = moon, h = x.createRadialGradient(mx, my, R, mx, my, R * 5);
      h.addColorStop(0, 'rgba(190,210,255,0.28)'); h.addColorStop(1, 'rgba(190,210,255,0)');
      x.fillStyle = h; x.fillRect(mx - R * 5, 0, R * 10, my + R * 5);
      x.fillStyle = '#f4f0d8'; x.beginPath(); x.arc(mx, my, R, 0, TAU); x.fill();
      x.fillStyle = 'rgba(200,200,190,0.5)'; for (const [a, b, q] of [[-8, -6, 5], [7, 4, 7], [-3, 11, 4]]) { x.beginPath(); x.arc(mx + a, my + b, q, 0, TAU); x.fill(); }
    }
    // たなびく雲（まん中が太く、端がとける）
    const r = new RNG(12);
    const cc = time === 'night' ? '90,110,180' : time === 'dusk' ? '255,170,130' : '255,255,255';
    for (let i = 0; i < 9; i++) {
      const cx = r.next() * SCREEN_W, cy = 60 + r.next() * 220, w = 90 + r.next() * 150, h = 4 + r.next() * 7;
      x.save(); x.translate(cx, cy); x.scale(w, h);
      const c = x.createRadialGradient(0, 0, 0, 0, 0, 1);
      c.addColorStop(0, `rgba(${cc},${time === 'night' ? 0.22 : 0.5})`); c.addColorStop(1, `rgba(${cc},0)`);
      x.fillStyle = c; x.beginPath(); x.arc(0, 0, 1, 0, TAU); x.fill(); x.restore();
    }
  }
  static hills(x, T) {
    const hill = (col, f) => { x.fillStyle = col; x.beginPath(); x.moveTo(0, 400); for (let px = 0; px <= SCREEN_W + 6; px += 6) x.lineTo(px, f(px)); x.lineTo(SCREEN_W + 6, 400); x.fill(); };
    hill(T.far, px => 296 + Math.sin(px * 0.009 + 0.6) * 20 + Math.sin(px * 0.027) * 7);
    hill(T.far2, px => 322 + Math.sin(px * 0.013 + 2.2) * 12 + Math.sin(px * 0.05) * 2);
  }
  // 1軒：壁・戸・窓・瓦屋根（屋根のふちに光）
  static house(x, T, cx, base, w, h, o = {}) {
    x.fillStyle = o.wall || T.wall; x.fillRect(cx - w / 2, base - h, w, h);
    x.strokeStyle = T.board; x.lineWidth = 1;
    x.beginPath(); for (let bx = cx - w / 2 + 7; bx < cx + w / 2; bx += 7) { x.moveTo(bx, base - h); x.lineTo(bx, base); } x.stroke();
    x.fillStyle = 'rgba(0,0,0,0.28)'; x.fillRect(cx - w / 2, base - h, w, 5); // 軒の影
    x.fillStyle = 'rgba(20,12,24,0.55)'; x.fillRect(cx - w * 0.12, base - h * 0.62, w * 0.2, h * 0.62);
    x.fillStyle = o.roof || T.roof;
    MenuBG.roof(x, cx, base - h + 2, w, h * 0.6, 2);
    x.strokeStyle = T.edge; x.lineWidth = 1.3;
    x.beginPath(); x.moveTo(cx - w * 0.3, base - h + 2 - h * 0.6); x.quadraticCurveTo(cx, base - h + 4 - h * 0.6, cx + w * 0.3, base - h + 2 - h * 0.6); x.stroke();
    x.strokeStyle = 'rgba(0,0,0,0.18)'; x.lineWidth = 1;
    x.beginPath(); for (let k = -4; k <= 4; k++) { x.moveTo(cx + k * w * 0.065, base - h - h * 0.55); x.lineTo(cx + k * w * 0.125, base - h); } x.stroke();
  }
  static village(x, T, r, c) {
    x.fillStyle = T.ground[0]; x.fillRect(0, 372, SCREEN_W, 108);
    // 家並みの向こうの木立と、火の見やぐら
    x.fillStyle = T.tree;
    for (const [tx, ty, R] of [[52, 336, 20], [84, 342, 15], [236, 340, 17], [386, 334, 22], [414, 342, 15], [590, 336, 20]]) for (let i = 0; i < 9; i++) { const a = i / 9 * TAU; x.beginPath(); x.arc(tx + Math.cos(a) * R * 0.7, ty + Math.sin(a) * R * 0.45, R * (0.45 + r.next() * 0.2), 0, TAU); x.fill(); }
    x.strokeStyle = T.roof; x.lineWidth = 2.4;
    x.beginPath(); x.moveTo(284, 372); x.lineTo(291, 262); x.moveTo(314, 372); x.lineTo(307, 262); for (let i = 0; i < 4; i++) { const y = 352 - i * 24; x.moveTo(286 + i * 1.5, y); x.lineTo(311 - i * 1.5, y - 22); x.moveTo(312 - i * 1.5, y); x.lineTo(287 + i * 1.5, y - 22); } x.stroke();
    x.fillStyle = T.roof; x.fillRect(285, 268, 28, 4); MenuBG.roof(x, 299, 256, 16, 13, 1); x.fillRect(288, 256, 2, 14); x.fillRect(308, 256, 2, 14);
    x.fillStyle = T.edge; x.fillRect(297, 257, 4, 6); // 半鐘
    for (let px = -30; px < SCREEN_W + 30;) { // 奥の列（ところどころに2階建て）
      const w = 56 + r.next() * 34, h = 30 + r.next() * 14, cx = px + w / 2;
      if (r.next() < 0.3) { EndingBG.house(x, T, cx, 384 - h - 4, w * 0.62, h * 0.75); c.windows.push({ x: cx - 5, y: 384 - h * 1.62, w: 10, h: 8, p: r.next() * TAU }); }
      EndingBG.house(x, T, cx, 384, w, h);
      if (r.next() < 0.75) c.windows.push({ x: cx + w * 0.16, y: 384 - h * 0.7, w: 11, h: 10, p: r.next() * TAU });
      if (r.next() < 0.5) c.windows.push({ x: cx - w * 0.4, y: 384 - h * 0.7, w: 11, h: 10, p: r.next() * TAU });
      px += w + 5 + r.next() * 12;
    }
    const g = x.createLinearGradient(0, 384, 0, SCREEN_H); g.addColorStop(0, T.ground[0]); g.addColorStop(1, T.ground[1]);
    x.fillStyle = g; x.fillRect(0, 384, SCREEN_W, 96);
    for (let px = -50; px < SCREEN_W + 50;) { // 手前の屋根の列（影）
      const w = 110 + r.next() * 60, h = 46 + r.next() * 14, cx = px + w / 2;
      EndingBG.house(x, T, cx, 500, w, h, { wall: T.front, roof: T.frontRoof });
      if (r.next() < 0.6) c.windows.push({ x: cx + w * 0.18, y: 500 - h * 0.74, w: 15, h: 13, p: r.next() * TAU });
      px += w + 8 + r.next() * 18;
    }
    x.fillStyle = T.light; x.fillRect(0, 0, SCREEN_W, SCREEN_H);
  }
  // 神社の縁側：軒の下から庭を見る。左手前に賽銭箱、軒先に鈴
  static shrine(x, T, r, c, time) {
    const wood = time === 'dawn' ? ['#9a6a48', '#6a4430', '#c89a6c'] : ['#3a2c46', '#251c34', '#54466a'], red = time === 'dawn' ? '#c04a3a' : '#5a2440';
    if (time === 'night') { x.fillStyle = 'rgba(234,240,255,0.7)'; const s = new RNG(5); for (let i = 0; i < 60; i++) x.fillRect(s.next() * SCREEN_W, 60 + s.next() * 200, 1, 1); }
    // 庭の木立と地面
    const tree = (tx, ty, R, col) => { x.fillStyle = col; for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; x.beginPath(); x.arc(tx + Math.cos(a) * R * 0.6, ty + Math.sin(a) * R * 0.42, R * (0.42 + r.next() * 0.16), 0, TAU); x.fill(); } x.fillRect(tx - R * 0.08, ty, R * 0.16, R * 1.3); };
    const green = time === 'dawn' ? '#5a7a54' : '#141c3a';
    for (const [tx, ty, R] of [[120, 330, 46], [214, 342, 34], [470, 340, 38], [560, 326, 52], [318, 348, 26]]) tree(tx, ty, R, green);
    const g = x.createLinearGradient(0, 372, 0, SCREEN_H); g.addColorStop(0, T.ground[0]); g.addColorStop(1, T.ground[1]);
    x.fillStyle = g; x.fillRect(0, 372, SCREEN_W, 108);
    // 鳥居（庭の向こう）
    x.fillStyle = red;
    x.fillRect(268, 300, 7, 78); x.fillRect(332, 300, 7, 78); x.fillRect(262, 312, 83, 5);
    x.beginPath(); x.moveTo(250, 290); x.quadraticCurveTo(303, 300, 357, 290); x.lineTo(354, 299); x.quadraticCurveTo(303, 307, 253, 299); x.fill();
    // 石だたみ
    x.fillStyle = time === 'dawn' ? '#b8ac98' : '#2c345e';
    x.beginPath(); x.moveTo(284, 378); x.lineTo(324, 378); x.lineTo(372, 430); x.lineTo(236, 430); x.fill();
    // 縁側の床
    x.fillStyle = wood[1]; x.fillRect(0, 420, SCREEN_W, 60);
    for (let i = 0; i < 5; i++) { x.fillStyle = i % 2 ? wood[0] : wood[1]; x.fillRect(0, 420 + i * 12, SCREEN_W, 11); }
    x.fillStyle = wood[2]; x.fillRect(0, 418, SCREEN_W, 3);
    // 柱と軒
    for (const px of [34, 594]) { x.fillStyle = wood[1]; x.fillRect(px - 9, 40, 18, 384); x.fillStyle = wood[2]; x.fillRect(px - 9, 40, 2, 384); }
    x.fillStyle = wood[1]; x.fillRect(0, 34, SCREEN_W, 20);
    x.fillStyle = wood[0]; for (let px = 6; px < SCREEN_W; px += 26) x.fillRect(px, 14, 12, 22); // 垂木
    x.fillStyle = time === 'dawn' ? '#4a4a58' : '#0e1026'; x.fillRect(0, 0, SCREEN_W, 16);
    x.fillStyle = wood[2]; x.fillRect(0, 53, SCREEN_W, 1.5);
    // しめ縄と紙垂
    x.strokeStyle = time === 'dawn' ? '#d8c48a' : '#6a6488'; x.lineWidth = 6;
    x.beginPath(); x.moveTo(43, 58); x.quadraticCurveTo(SCREEN_W / 2, 100, 585, 58); x.stroke();
    x.fillStyle = time === 'dawn' ? '#fffaf0' : '#a8b0d8';
    for (const px of [130, 226, 414, 510]) { const k = (px - 43) / 542, y = 58 + 84 * k * (1 - k) + 2; x.beginPath(); x.moveTo(px, y); x.lineTo(px + 9, y + 2); x.lineTo(px + 4, y + 13); x.lineTo(px + 13, y + 14); x.lineTo(px + 5, y + 30); x.lineTo(px + 6, y + 18); x.lineTo(px - 3, y + 16); x.fill(); }
    // 賽銭箱
    x.fillStyle = wood[1]; x.fillRect(262, 380, 84, 46); x.fillStyle = wood[0]; x.fillRect(258, 374, 92, 9);
    x.fillStyle = 'rgba(0,0,0,0.35)'; for (let i = 0; i < 9; i++) x.fillRect(264 + i * 9.4, 376, 4, 5);
    x.strokeStyle = wood[2]; x.lineWidth = 1.2; x.strokeRect(262, 383, 84, 42);
    x.font = `700 13px ${FONT_JP}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = time === 'dawn' ? '#f4e2b8' : '#8a80a8'; x.fillText('奉納', 304, 405);
    if (time === 'dawn') { // 朝日のすじ
      x.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 4; i++) { const s = x.createLinearGradient(140 + i * 60, 60, 260 + i * 110, 440); s.addColorStop(0, 'rgba(255,230,160,0.20)'); s.addColorStop(1, 'rgba(255,230,160,0)'); x.fillStyle = s; x.beginPath(); x.moveTo(90 + i * 70, 54); x.lineTo(120 + i * 70, 54); x.lineTo(300 + i * 110, 440); x.lineTo(220 + i * 110, 440); x.fill(); }
      x.globalCompositeOperation = 'source-over';
    }
  }
  // 店：二階（天井裏）の窓と、のれん
  static shop(x, T, r, c, time) {
    const day = time === 'dawn';
    x.fillStyle = T.ground[0]; x.fillRect(0, 372, SCREEN_W, 108);
    for (const [cx, w, h] of [[40, 110, 60], [150, 96, 50], [600, 120, 58]]) { EndingBG.house(x, T, cx, 400, w, h); c.windows.push({ x: cx + w * 0.16, y: 400 - h * 0.7, w: 12, h: 12, p: r.next() * TAU }); }
    const g = x.createLinearGradient(0, 398, 0, SCREEN_H); g.addColorStop(0, T.ground[0]); g.addColorStop(1, T.ground[1]);
    x.fillStyle = g; x.fillRect(0, 398, SCREEN_W, 82);
    const wall = day ? '#c8b28c' : '#343a62', beam = day ? '#6a4a34' : '#1a1c3a', roof = day ? '#4e566e' : '#10132c';
    // 二階（天井裏）
    x.fillStyle = wall; x.fillRect(300, 226, 224, 60);
    x.fillStyle = beam; for (const px of [300, 372, 446, 519]) x.fillRect(px, 226, 5, 60);
    x.fillStyle = roof; MenuBG.roof(x, 412, 228, 236, 54, 4);
    x.strokeStyle = T.edge; x.lineWidth = 1.6; x.beginPath(); x.moveTo(341, 174); x.quadraticCurveTo(412, 178, 483, 174); x.stroke();
    x.strokeStyle = 'rgba(0,0,0,0.2)'; x.lineWidth = 1; x.beginPath(); for (let k = -8; k <= 8; k++) { x.moveTo(412 + k * 8.4, 178); x.lineTo(412 + k * 15.6, 226); } x.stroke();
    x.fillStyle = beam; x.fillRect(390, 238, 44, 34); c.windows.push({ x: 393, y: 241, w: 38, h: 28, p: 1 });
    // 一階
    x.fillStyle = wall; x.fillRect(262, 304, 300, 112);
    x.fillStyle = roof; MenuBG.roof(x, 412, 306, 312, 28, 2);
    x.strokeStyle = T.edge; x.lineWidth = 1.4; x.beginPath(); x.moveTo(318, 278); x.lineTo(506, 278); x.stroke();
    x.fillStyle = beam; for (const px of [262, 322, 498, 557]) x.fillRect(px, 304, 5, 112); x.fillRect(262, 410, 300, 6);
    x.fillStyle = day ? '#3a2a24' : '#0e1024'; x.fillRect(327, 322, 171, 90); // 店の口
    if (day) { // 開いた店の中：棚と品物
      x.fillStyle = '#6a4a34'; for (const sy of [350, 372, 394]) x.fillRect(334, sy, 157, 3);
      const cs = ['#c86a4a', '#5a86b0', '#d8b04a', '#7a9a5a', '#a86a9a'];
      for (const sy of [350, 372, 394]) for (let px = 338; px < 486; px += 11 + r.next() * 8) { const h = 7 + r.next() * 9; x.fillStyle = cs[Math.floor(r.next() * 5)]; x.fillRect(px, sy - h, 7 + r.next() * 3, h); }
    } else { x.fillStyle = '#262a4e'; for (let px = 330; px < 496; px += 14) x.fillRect(px, 324, 11, 88); } // 夜は板戸
    // のれんと看板
    if (day) for (let i = 0; i < 5; i++) { x.fillStyle = '#3a4a86'; x.fillRect(328 + i * 34, 320, 32, 26); x.fillStyle = 'rgba(255,255,255,0.8)'; x.beginPath(); x.arc(344 + i * 34, 333, 4.5, 0, TAU); x.fill(); }
    x.fillStyle = day ? '#8a5a38' : '#2a2444'; x.fillRect(352, 286, 120, 26); x.strokeStyle = beam; x.lineWidth = 2; x.strokeRect(352, 286, 120, 26);
    x.font = `800 17px ${FONT_JP}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = day ? '#ffeec0' : '#8e88b4'; x.fillText('霧雨店', 412, 300);
    // 樽と木箱
    for (const [bx, bw, bh] of [[276, 34, 30], [522, 30, 26]]) { x.fillStyle = day ? '#9a6e48' : '#262444'; x.fillRect(bx, 416 - bh, bw, bh); x.fillStyle = beam; x.fillRect(bx, 416 - bh + 5, bw, 3); x.fillRect(bx, 416 - 9, bw, 3); }
    x.fillStyle = T.light; x.fillRect(0, 0, SCREEN_W, SCREEN_H);
  }
}

let sharedEndingBG = null;
function endingBG() { return sharedEndingBG || (sharedEndingBG = new EndingBG()); }
