'use strict';
// ============================================================
//  HUD（右側パネル・フィールド内表示）
// ============================================================

const TOUCH_BUTTONS = [
  { id: 'bomb', action: 'bomb', x: 432, y: 372, w: 92, h: 84, label: 'ボム' },
  { id: 'focus', action: 'focus', x: 532, y: 372, w: 92, h: 84, label: '低速', toggle: true },
  { id: 'pause', action: 'pause', x: 596, y: 22, w: 34, h: 30, label: 'II' },
];

// 縦持ちのスマホ（VIEW_TALL）で、フィールドの下に置くボタン。右手でボム・低速、左手でなぞって移動
const TOUCH_BUTTONS_TALL = [
  { id: 'bomb', action: 'bomb', x: 222, y: 553, w: 92, h: 80, label: 'ボム' },
  { id: 'focus', action: 'focus', x: 324, y: 553, w: 92, h: 80, label: '低速', toggle: true },
  { id: 'pause', action: 'pause', x: 378, y: 474, w: 40, h: 40, label: 'II' },
];
const touchButtons = () => Game.view === VIEW_TALL ? TOUCH_BUTTONS_TALL : TOUCH_BUTTONS;

// 情報欄の下地と、フィールドの枠。映す範囲（VIEW_WIDE・VIEW_TALL）ごとに1枚ずつ作っておく
const frameCanvases = new Map();
function getFrameCanvas(v = Game.view) {
  if (frameCanvases.has(v)) return frameCanvases.get(v);
  const S = 2;
  const c = makeCanvas(v.w * S, v.h * S);
  const x = c.getContext('2d');
  x.scale(S, S);
  x.translate(-v.x, -v.y);
  const g = x.createLinearGradient(v.x, v.y, v.x + v.w, v.y + v.h);
  g.addColorStop(0, '#1a1236');
  g.addColorStop(1, '#0d0a20');
  x.fillStyle = g;
  x.fillRect(v.x, v.y, v.w, v.h);
  // 麻の葉文様
  const s = 26, h = s * Math.sqrt(3) / 2;
  x.strokeStyle = 'rgba(190,160,255,0.09)';
  x.lineWidth = 0.8;
  for (let row = -1; row < (v.y + v.h) / h + 1; row++) {
    for (let col = -1; col < (v.x + v.w) / s + 2; col++) {
      const ox = col * s + (row % 2 ? s / 2 : 0), oy = row * h;
      const tris = [
        [[ox, oy], [ox + s, oy], [ox + s / 2, oy + h]],
        [[ox + s / 2, oy + h], [ox + s, oy], [ox + s * 1.5, oy + h]],
      ];
      for (const t of tris) {
        const cx = (t[0][0] + t[1][0] + t[2][0]) / 3, cy = (t[0][1] + t[1][1] + t[2][1]) / 3;
        x.beginPath();
        x.moveTo(t[0][0], t[0][1]); x.lineTo(t[1][0], t[1][1]); x.lineTo(t[2][0], t[2][1]); x.closePath();
        for (const v of t) { x.moveTo(cx, cy); x.lineTo(v[0], v[1]); }
        x.stroke();
      }
    }
  }
  x.clearRect(FIELD_X, FIELD_Y, FIELD_W, FIELD_H);
  x.strokeStyle = 'rgba(214,186,120,0.85)';
  x.lineWidth = 1.5;
  x.strokeRect(FIELD_X - 1, FIELD_Y - 1, FIELD_W + 2, FIELD_H + 2);
  x.strokeStyle = 'rgba(214,186,120,0.35)';
  x.lineWidth = 1;
  x.strokeRect(FIELD_X - 4.5, FIELD_Y - 4.5, FIELD_W + 9, FIELD_H + 9);
  frameCanvases.set(v, c);
  return c;
}

// 数字を等幅で描く
function drawDigits(ctx, str, x, y, cw, align = 'left') {
  const total = str.length * cw;
  let sx = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x;
  ctx.textAlign = 'center';
  for (const ch of str) {
    ctx.fillText(ch, sx + cw / 2, y);
    sx += cw;
  }
}

// 数字を等幅で、縁取りつきで描く
function strokeDigits(ctx, str, x, y, cw, align, fill, stroke, lw) {
  const total = str.length * cw;
  let sx = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x;
  ctx.textAlign = 'center';
  for (const ch of str) { strokeText(ctx, ch, sx + cw / 2, y, fill, stroke, lw); sx += cw; }
}

function drawStarIcons(ctx, n, x, y, color, max = 8, pitch = 16, r = 7) {
  const shown = Math.min(n, max);
  for (let i = 0; i < max; i++) {
    ctx.fillStyle = i < shown ? color : 'rgba(255,255,255,0.08)';
    ctx.save();
    ctx.translate(x + i * pitch, y);
    starPath(ctx, r, r * 3 / 7);
    ctx.fill();
    if (i < shown) {
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawLogo(ctx, x, y, size = 30) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${size}px ${FONT_JP}`;
  ctx.shadowColor = 'rgba(160,140,255,0.9)';
  ctx.shadowBlur = 12;
  const g = ctx.createLinearGradient(0, y - size / 2, 0, y + size / 2);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(1, '#c8b8ff');
  ctx.fillStyle = g;
  ctx.fillText(GAME_INFO.title, x, y);
  ctx.shadowBlur = 0;
  ctx.font = `italic 600 ${Math.round(size * 0.46)}px ${FONT_EN}`;
  ctx.fillStyle = '#e8d8a8';
  ctx.fillText(GAME_INFO.subtitle, x, y + size * 0.8);
  ctx.restore();
}

// 画面のボタン（ボム・低速・一時停止）
function drawTouchButtons(ctx, list) {
  for (const b of list) {
    const on = b.toggle ? Input.virtual[b.action] : Input.held[b.action];
    ctx.fillStyle = on ? 'rgba(255,220,150,0.35)' : 'rgba(255,255,255,0.08)';
    ctx.strokeStyle = 'rgba(214,186,120,0.8)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(b.x, b.y, b.w, b.h, 8) : ctx.rect(b.x, b.y, b.w, b.h);
    ctx.fill(); ctx.stroke();
    ctx.font = `700 ${b.id === 'pause' ? 14 : 18}px ${FONT_JP}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2);
  }
}

// 情報欄は、めったに変わらない部分（枠と文様・難易度・項目の名前・ロゴ）を1枚の絵にしておき、数字・星・ボタンだけを毎回描く。
// 画面の大きさ・映す範囲（横・縦）・難易度・遊び方・タッチの表示・パーティーの有無が変わったときと、字が届いたときに作り直す
const panelCache = { key: '', canvas: null };

// 難易度の下に出す、遊び方の名前（本編・エキストラは出さない）
function playKindLabel(g) { return g.chokotto ? 'ちょこっとプレイ' : g.spellPractice ? 'スペルカード練習' : g.practice ? 'プラクティス' : ''; }

function getPanelCache(g) {
  const tall = Game.view === VIEW_TALL;
  const key = [Game.canvas.width, Game.canvas.height, tall, DIFF, playKindLabel(g), Input.isTouch, Party.active].join();
  if (key === panelCache.key) return panelCache.canvas;
  const c = panelCache.canvas || makeCanvas(1, 1);
  c.width = Game.canvas.width; // 大きさを入れなおすと中身が消える
  c.height = Game.canvas.height;
  const x = c.getContext('2d');
  Game.applyView(x);
  (tall ? drawTallPanelBase : drawWidePanelBase)(x, g);
  panelCache.canvas = c;
  panelCache.key = key;
  return c;
}

// まとめた絵を貼る。フィールドの上は透明なので重ねず、上・下・左・右の4つに分ける（画素の位置で貼る）
function blitPanel(ctx, c) {
  const k = Game.scale, v = Game.view;
  const x0 = Math.ceil((FIELD_X - v.x) * k) + 2, y0 = Math.ceil((FIELD_Y - v.y) * k) + 2;
  const x1 = Math.floor((FIELD_X + FIELD_W - v.x) * k) - 2, y1 = Math.floor((FIELD_Y + FIELD_H - v.y) * k) - 2;
  const part = (x, y, w, h) => ctx.drawImage(c, x, y, w, h, x, y, w, h);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  part(0, 0, c.width, y0);
  part(0, y1, c.width, c.height - y1);
  part(0, y0, x0, y1 - y0);
  part(x1, y0, c.width - x1, y1 - y0);
  ctx.restore();
}

// 右の情報欄の、変わらない部分
function drawWidePanelBase(ctx, g) {
  ctx.drawImage(getFrameCanvas(), 0, 0, SCREEN_W, SCREEN_H);
  ctx.textBaseline = 'middle';

  // 難易度
  ctx.font = `italic 700 22px ${FONT_EN}`;
  ctx.textAlign = 'center';
  strokeText(ctx, DIFF_NAMES[DIFF], 522, 38, DIFF_COLORS[DIFF], 'rgba(0,0,0,0.8)', 3);
  if (playKindLabel(g)) {
    ctx.font = `12px ${FONT_JP}`;
    ctx.fillStyle = '#b8a8e0';
    ctx.fillText(`― ${playKindLabel(g)} ―`, 522, 58);
  }

  ctx.font = `600 14px ${FONT_JP}`;
  ctx.textAlign = 'left';
  for (const [t, y] of [['ハイスコア', 88], ['スコア', 112], ['残り人数', 150], ['ボム', 176], ['霊力', 214], ['グレイズ', 238], ['点', 262]]) {
    strokeText(ctx, t, 434, y, '#e8e0ff', 'rgba(0,0,0,0.8)', 3);
  }

  if (!Party.active) { // パーティー中は、ロゴの場所に文字が出る
    if (Input.isTouch) drawLogo(ctx, 528, 318, 22);
    else drawLogo(ctx, 528, 404, 30);
  }
}

// 縦持ちのスマホの情報欄（フィールドの下。左右2列×4行と、ボタン）。中身は横の情報欄と同じで、ロゴだけない
const TALL_ROWS = [484, 503, 522, 541];

function drawTallPanelBase(ctx, g) {
  const v = Game.view, xL = 34, xR = 214, vL = 196, rows = TALL_ROWS;
  ctx.drawImage(getFrameCanvas(), v.x, v.y, v.w, v.h);
  ctx.textBaseline = 'middle';
  ctx.font = `italic 700 18px ${FONT_EN}`;
  ctx.textAlign = 'left';
  strokeText(ctx, DIFF_NAMES[DIFF], xL, rows[0], DIFF_COLORS[DIFF], 'rgba(0,0,0,0.8)', 3);
  if (playKindLabel(g)) {
    ctx.font = `10px ${FONT_JP}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#b8a8e0';
    ctx.fillText(playKindLabel(g), vL, rows[0]);
  }
  ctx.font = `600 12px ${FONT_JP}`;
  ctx.textAlign = 'left';
  for (const [t, x, i] of [['残り人数', xL, 1], ['ボム', xL, 2], ['霊力', xL, 3], ['ハイスコア', xR, 0], ['スコア', xR, 1], ['グレイズ', xR, 2], ['点', xR, 3]]) {
    strokeText(ctx, t, x, rows[i], '#e8e0ff', 'rgba(0,0,0,0.8)', 3);
  }
  // なぞって動かす場所の目印（ここでなくても、ボタン以外のどこをなぞっても動かせる）
  ctx.strokeStyle = 'rgba(214,186,120,0.35)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(32, 553, 180, 80, 8) : ctx.rect(32, 553, 180, 80);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = `12px ${FONT_JP}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(220,210,255,0.55)';
  ctx.fillText('なぞって移動', 122, 593);
}

function drawTallPanel(ctx, g) {
  const vL = 196, vR = 370, rows = TALL_ROWS;
  ctx.textBaseline = 'middle';
  const value = (t, x, y, color = '#ffffff') => {
    ctx.font = `700 14px ${FONT_NUM}`;
    strokeDigits(ctx, t, x, y, 9.4, 'right', color, 'rgba(0,0,0,0.75)', 2.5);
  };
  drawStarIcons(ctx, Math.max(0, g.lives), 97, rows[1], '#ff6fb8', 8, 13.6, 6);
  drawStarIcons(ctx, g.bombs, 97, rows[2], '#6af09a', 8, 13.6, 6);
  if (g.power >= 400) {
    ctx.font = `italic 700 16px ${FONT_EN}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffe070';
    ctx.fillText('MAX', vL, rows[3]);
  } else value(`${(g.power / 100).toFixed(2)}/4.00`, vL, rows[3], '#ffb0b0');
  value(padScore(g.hiScore), vR, rows[0], '#d8d0ff');
  value(padScore(g.score), vR, rows[1]);
  value(String(g.graze), vR, rows[2]);
  const next = EXTEND_POINTS[g.extendIdx];
  value(next ? `${g.pointItems}/${next}` : String(g.pointItems), vR, rows[3], '#b0c8ff');
  drawTouchButtons(ctx, TOUCH_BUTTONS_TALL);
  ctx.font = `10px ${FONT_NUM}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(220,210,255,0.6)';
  ctx.fillText(`${Game.fps.toFixed(1)}fps`, 418, 541);
  if (Sound.muted) { ctx.font = `9px ${FONT_NUM}`; ctx.fillText('♪ミュート', 418, 526); } // 左のグレイズの数字にかからない大きさ
}

function drawSidePanel(ctx, g) {
  blitPanel(ctx, getPanelCache(g));
  if (Game.view === VIEW_TALL) { drawTallPanel(ctx, g); return; }
  const vx = 626;
  ctx.textBaseline = 'middle';

  const value = (t, y, color = '#ffffff') => {
    ctx.font = `700 16px ${FONT_NUM}`;
    ctx.textAlign = 'center';
    strokeDigits(ctx, t, vx, y, 10.5, 'right', color, 'rgba(0,0,0,0.75)', 2.5);
  };

  value(padScore(g.hiScore), 88, '#d8d0ff');
  value(padScore(g.score), 112);

  drawStarIcons(ctx, Math.max(0, g.lives), 507, 150, '#ff6fb8');
  drawStarIcons(ctx, g.bombs, 507, 176, '#6af09a');

  if (g.power >= 400) {
    ctx.font = `italic 700 18px ${FONT_EN}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffe070';
    ctx.fillText('MAX', vx, 214);
  } else value(`${(g.power / 100).toFixed(2)}/4.00`, 214, '#ffb0b0');
  value(String(g.graze), 238);
  const next = EXTEND_POINTS[g.extendIdx];
  value(next ? `${g.pointItems}/${next}` : String(g.pointItems), 262, '#b0c8ff');

  if (Input.isTouch) drawTouchButtons(ctx, TOUCH_BUTTONS);

  ctx.font = `11px ${FONT_NUM}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(220,210,255,0.6)';
  ctx.fillText(`${Game.fps.toFixed(1)}fps`, 634, 470);
  if (Sound.muted) {
    ctx.textAlign = 'left';
    ctx.fillText('♪ミュート中 (M)', 434, 470);
  }
}

// ------------------------------------------------------------
//  フィールド内
// ------------------------------------------------------------
// 面のはじめ（stageFrame 60〜330）に、アイテム自動回収ライン（POC_LINE）を破線と字で知らせる。ボスだけを試すときは出さない
function drawPocGuide(ctx, g) {
  const f = g.stageFrame;
  if (f < 60 || f > 330 || g.opts.bossTest) return;
  const a = 0.55 * Math.min(1, (f - 60) / 30, (330 - f) / 30);
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = `rgba(255,232,170,${a})`;
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 5]);
  ctx.beginPath(); ctx.moveTo(0, POC_LINE + 0.5); ctx.lineTo(FIELD_W, POC_LINE + 0.5); ctx.stroke();
  ctx.font = `10px ${FONT_JP}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('ここより上でアイテム自動回収', FIELD_W - 6, POC_LINE - 4);
  ctx.restore();
}

// 喰らいボムの残り時間：自機のまわりで縮む輪
function drawDeathbombRing(ctx, p) {
  if (p.state !== 'hit') return;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,154,216,0.9)';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(p.x, p.y, 12 + 44 * (p.timer / p.type.deathbomb), 0, TAU); ctx.stroke();
  ctx.restore();
}

// 体力ゲージに出す割合（攻撃のはじめは 0 から 30 フレームで満タンまで伸びる）。GameScene.update でも使う
function bossHpRate(b) { return Math.min(clamp(b.hp / b.maxHp, 0, 1), (b.phaseFrame ?? 99) / 30); }

function drawBossHud(ctx, g) {
  const b = g.boss;
  if (!b || !b.alive || !g.bossPhases) return;
  const ph = b.phase;
  ctx.textBaseline = 'middle';
  ctx.font = `bold 13px ${FONT_JP}`;
  ctx.textAlign = 'left';
  // 中ボスは名前を出さない
  const name = b.mid ? '' : b.name;
  strokeText(ctx, name, 6, 10, '#ffffff', 'rgba(0,0,0,0.9)', 3);
  // 残りの攻撃数
  const remain = g.bossPhases.length - g.bossPhaseIdx - 1;
  const nameW = name ? ctx.measureText(name).width : -8;
  for (let i = 0; i < remain; i++) {
    ctx.fillStyle = '#ffd070';
    ctx.save(); ctx.translate(14 + nameW + i * 11, 10); starPath(ctx, 4.5, 2); ctx.fill(); ctx.restore();
  }
  // 体力
  if (ph && !ph.survival) {
    const w = FIELD_W - 60;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(6, 20, w, 4);
    const grad = ctx.createLinearGradient(6, 0, 6 + w, 0);
    grad.addColorStop(0, '#ff8a8a');
    grad.addColorStop(1, '#ffffff');
    // 減ったぶんは、赤く残ってから追いつく（hpShow は GameScene.update で進める）
    const kk = bossHpRate(b);
    ctx.fillStyle = 'rgba(255,60,70,0.75)';
    ctx.fillRect(6, 20, w * (b.hpShow ?? kk), 4);
    ctx.fillStyle = grad;
    ctx.fillRect(6, 20, w * kk, 4);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(5.5, 19.5, w + 1, 5);
  }
  // 耐久スペル：体力のかわりに「耐久」の札と、残り時間の帯（青）を出す
  if (ph && ph.survival) {
    const x0 = 42, w = FIELD_W - 54 - x0, kk = clamp(b.timer / (ph.time * 60), 0, 1);
    ctx.font = `700 12px ${FONT_JP}`;
    ctx.textAlign = 'left';
    strokeText(ctx, '耐久', 6, 23, '#bfe4ff', 'rgba(0,0,0,0.9)', 3);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(x0, 21, w, 4);
    ctx.fillStyle = '#7cc8ff';
    ctx.fillRect(x0, 21, w * kk, 4);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 - 0.5, 20.5, w + 1, 5);
  }
  // 残り時間（10秒からは、秒が変わるたびに少し大きくなって戻る）
  if (ph) {
    const sec = Math.max(0, Math.ceil(b.timer / 60));
    const since = sec * 60 - b.timer; // その秒になってからのフレーム数
    const s = !b.phaseOver && sec > 0 && sec <= 10 && since < 12 ? lerp(1.3, 1, since / 12) : 1;
    ctx.save();
    ctx.translate(FIELD_W - 6, 16);
    ctx.scale(s, s);
    ctx.font = `700 20px ${FONT_NUM}`;
    ctx.textAlign = 'right';
    strokeText(ctx, String(sec).padStart(2, '0'), 0, 0, sec <= 5 ? '#ff7070' : sec <= 10 ? '#ffd0a0' : '#ffffff', 'rgba(0,0,0,0.9)', 3);
    ctx.restore();
  }
  // 敵の位置（隠れ鬼で隠れているあいだは出さない）
  if (b.disguise) return;
  ctx.font = `bold 9px ${FONT_EN}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,60,90,0.85)';
  ctx.fillRect(b.x - 16, FIELD_H - 10, 32, 10);
  ctx.fillStyle = '#fff';
  ctx.fillText('ENEMY', b.x, FIELD_H - 4.5);
}

function drawSpellName(ctx, g) {
  const sp = g.spell;
  if (!sp) return;
  const f = sp.frame;
  // 中央下から右上へ移動
  const t = clamp((f - 50) / 40, 0, 1);
  const y = lerp(300, 40, Ease.inOutSine(t));
  ctx.font = `bold 14px ${FONT_JP}`;
  const w = ctx.measureText(sp.name).width;
  const x = FIELD_W - 8;
  // ボスや自機が重なっている時は薄くする（濃さ sp.cover は GameScene.update で進める）
  const b = g.boss, p = g.player;
  // 自機が重なるときは弾が見えるように大きく、ボスだけのときは名前が読めるように少しだけ薄くする
  sp.covered = t < 1 ? 0 : p.y < 90 && p.x > x - w - 50 ? 1 : b && b.y < 96 && b.x > x - w - 40 ? 0.35 : 0;
  const fade = Math.min(1, f / 15), ta = fade * (1 - 0.45 * sp.cover);
  ctx.globalAlpha = fade * (1 - 0.75 * sp.cover);
  const grad = ctx.createLinearGradient(x - w - 40, 0, x, 0);
  grad.addColorStop(0, 'rgba(40,20,80,0)');
  grad.addColorStop(0.3, 'rgba(40,20,80,0.75)');
  grad.addColorStop(1, 'rgba(90,40,140,0.85)');
  ctx.fillStyle = grad;
  ctx.fillRect(x - w - 40, y - 11, w + 46, 22);
  ctx.fillStyle = 'rgba(255,230,160,0.8)';
  ctx.fillRect(x - w - 20, y + 10, w + 26, 1);
  ctx.globalAlpha = ta;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  strokeText(ctx, sp.name, x, y, '#ffffff', 'rgba(60,0,60,0.9)', 3);
  if (t >= 1) {
    ctx.font = `600 10px ${FONT_NUM}`;
    const bonus = g.spellFailed ? 'Failed' : padScore(g.spellBonus, 8);
    const hist = `History ${sp.history.got}/${sp.history.tried}`;
    strokeText(ctx, `Bonus ${bonus}   ${hist}`, x, y + 20, g.spellFailed ? '#a0a0b8' : '#ffe8b0', 'rgba(0,0,0,0.9)', 2.5);
  }
  ctx.globalAlpha = 1;
}

// カットイン（ボスのスペルカード・自機のボム）。どちらも同じ形：縦の帯の上を、原画が縦に動く
//   ボスは下から上へ（dir = -1）、自機は上から下へ（dir = 1）
//   cx：帯の中心  color：帯の色 'r,g,b'  f：出てからのフレーム  len：出ている長さ  picA：絵の濃さ
const CUTIN_SCALE = 5;
function drawVerticalCutin(ctx, id, cx, color, f, len, picA, dir) {
  const a = f < 14 ? f / 14 : Math.max(0, Math.min(1, (len - f) / 24));
  const from = dir < 0 ? FIELD_H + 190 : -190;
  const y = lerp(from, FIELD_H / 2 + 24, Ease.outCubic(Math.min(1, f / 28))) + dir * Math.max(0, f - 28) * 0.6;
  const w = 176;
  ctx.save();
  const g = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
  g.addColorStop(0, `rgba(${color},0)`);
  g.addColorStop(0.2, `rgba(${color},${0.3 * a})`);
  g.addColorStop(0.8, `rgba(${color},${0.3 * a})`);
  g.addColorStop(1, `rgba(${color},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(cx - w / 2, 0, w, FIELD_H);
  // 帯のふちの線と、絵と同じ向きに流れる細い線
  ctx.fillStyle = `rgba(255,255,255,${0.3 * a})`;
  ctx.fillRect(cx - w * 0.4, 0, 1, FIELD_H);
  ctx.fillRect(cx + w * 0.4, 0, 1, FIELD_H);
  for (let i = 0; i < 6; i++) {
    const run = (f * 9 + i * 97) % (FIELD_H + 80);
    const lx = cx - w * 0.34 + (i * w * 0.68) / 5, ly = dir < 0 ? FIELD_H - run : run - 60;
    ctx.fillRect(lx, ly, 1, 60);
  }
  ctx.globalAlpha = a * picA;
  drawPortrait(ctx, id, cx, y, CUTIN_SCALE, 'smug', f);
  ctx.restore();
}

// ボスのスペルカードのカットイン（右側。下から上へ。弾の上に出る）
function drawCutin(ctx, g) {
  const c = g.cutin;
  if (!c) return;
  drawVerticalCutin(ctx, c.id, FIELD_W - 100, CHARA_CUTIN_COLOR[c.id] || '200,200,255', c.frame, 90, 0.85, -1);
}
const CHARA_CUTIN_COLOR = {
  nokiba: '200,110,50', ruri: '40,80,220', kuraishiro: '50,110,220', namesawaMask: '110,100,180', namesawa: '110,100,180',
  midboss4: '170,40,70', toganoo: '150,96,40', yanariMid: '160,60,210', yanari: '160,60,210', yanari6: '160,60,210', zashiki: '90,90,200',
  toganooEx: '150,96,40', konjin: '200,150,30',
};

// 自機のボムのカットイン（左側。上から下へ）。ボムの名前と同時に、自機の絵（PLAYER_TYPES の portrait）が降りてくる。
// 敵や弾の下にうすく描くので、よけるじゃまにはならない
function drawPlayerCutin(ctx, g) {
  const bn = g.bombName;
  if (!bn || bn.frame >= 100) return;
  const pt = PLAYER_TYPES[g.charId];
  const n = parseInt(pt.color.slice(1), 16);
  drawVerticalCutin(ctx, pt.portrait || g.charId, 100, `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`, bn.frame, 100, 0.65, 1);
}

function drawStageTitle(ctx, g) {
  const st = g.stageTitle;
  if (!st || st.frame > 300) return;
  const f = st.frame;
  const a = f < 40 ? f / 40 : f > 240 ? (300 - f) / 60 : 1;
  ctx.globalAlpha = Math.max(0, a);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `italic 700 30px ${FONT_EN}`;
  strokeText(ctx, g.stageLabel, FIELD_W / 2, 150, '#ffffff', 'rgba(40,20,90,0.9)', 4);
  ctx.font = `700 22px ${FONT_JP}`;
  strokeText(ctx, g.stage.name, FIELD_W / 2, 188, '#ffe8b0', 'rgba(40,20,90,0.9)', 4);
  ctx.font = `italic 600 15px ${FONT_EN}`;
  strokeText(ctx, g.stage.nameEn, FIELD_W / 2, 214, '#d8d0ff', 'rgba(0,0,0,0.8)', 3);
  ctx.globalAlpha = 1;
}

function drawBossTitle(ctx, g) {
  const bt = g.bossTitle;
  if (!bt || bt.frame > 200) return;
  const f = bt.frame;
  const a = f < 20 ? f / 20 : f > 160 ? (200 - f) / 40 : 1;
  const info = CHARA_INFO[bt.id];
  ctx.globalAlpha = Math.max(0, a);
  ctx.save();
  if (bt.low) { // 会話の枠（y=350〜）のすぐ上。後ろに、左がとける暗い帯
    ctx.translate(0, 52);
    const g2 = ctx.createLinearGradient(FIELD_W - 250, 0, FIELD_W, 0);
    g2.addColorStop(0, 'rgba(8,4,24,0)'); g2.addColorStop(0.4, 'rgba(8,4,24,0.62)'); g2.addColorStop(1, 'rgba(8,4,24,0.72)');
    ctx.fillStyle = g2;
    ctx.fillRect(FIELD_W - 250, info.kana ? 211 : 221, 250, info.kana ? 65 : 55);
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  if (info.title !== '？？？') {
    ctx.font = `600 13px ${FONT_JP}`;
    strokeText(ctx, info.title, FIELD_W - 18, info.kana ? 222 : 232, '#e0d8ff', 'rgba(0,0,0,0.9)', 3);
  }
  // 読み仮名（名前のすぐ上に小さく）
  if (info.kana) {
    ctx.font = `600 11px ${FONT_JP}`;
    strokeText(ctx, info.kana, FIELD_W - 18, 242, '#fff2d0', 'rgba(0,0,0,0.9)', 3);
  }
  ctx.font = `800 26px ${FONT_JP}`;
  strokeText(ctx, info.name, FIELD_W - 18, 260, info.color, 'rgba(0,0,0,0.9)', 4);
  ctx.restore();
  ctx.globalAlpha = 1;
}

// 一時停止から戻るとき：自機のまわりの輪が縮みきったら動き出す
function drawResumeRing(ctx, g) {
  const k = g.resumeWait / RESUME_WAIT, p = g.player;
  ctx.save();
  ctx.strokeStyle = `rgba(255,255,255,${0.35 + 0.5 * (1 - k)})`;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(p.x, p.y, 14 + 46 * k, 0, TAU); ctx.stroke();
  ctx.restore();
}

function drawMessages(ctx, g) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  g.messages.forEach((m, i) => {
    if (g.dialogue && m.frame < m.life - MSG_FADE) return; // 会話のあいだは出さない（終わってから出る）
    const a = m.frame < 10 ? m.frame / 10 : m.frame > m.life - 20 ? (m.life - m.frame) / 20 : 1;
    ctx.globalAlpha = Math.max(0, a);
    const y = m.y ?? 162 + i * 46;
    ctx.save();
    if (m.pop && m.frame < 12) { // スペルカードを取ったとき：1.35倍で出て、12フレームで縮んで止まる
      const s = lerp(1.35, 1, m.frame / 12);
      ctx.translate(FIELD_W / 2, y);
      ctx.scale(s, s);
      ctx.translate(-FIELD_W / 2, -y);
    }
    ctx.font = `italic 700 24px ${FONT_EN}`;
    strokeText(ctx, m.text, FIELD_W / 2, y, m.color, 'rgba(0,0,0,0.85)', 4);
    if (m.sub) {
      // 説明の文が2行のときは配列で渡す
      const subs = [].concat(m.sub);
      ctx.font = `700 ${subs.length > 1 ? 14 : 15}px ${FONT_NUM}`;
      subs.forEach((s, k) => strokeText(ctx, s, FIELD_W / 2, y + 22 + k * (subs.length > 1 ? 20 : 0) + (subs.length > 1 ? 4 : 0), '#ffffff', 'rgba(0,0,0,0.85)', 3));
    }
    ctx.restore();
  });
  ctx.globalAlpha = 1;

  if (g.bgmTitle && g.bgmTitle.frame < 300) {
    const f = g.bgmTitle.frame;
    ctx.globalAlpha = f < 20 ? f / 20 : f > 240 ? (300 - f) / 60 : 1;
    ctx.textAlign = 'right';
    // 曲名が長いとき（もとの曲の名前を（）で添えた曲。2.22.0）は、フィールドの幅に入るように文字を小さくする（9px まで。それでも長ければ横にちぢめる）
    const text = '♪ ' + g.bgmTitle.text, maxW = FIELD_W - 16;
    ctx.font = `600 12px ${FONT_JP}`;
    const w = ctx.measureText(text).width;
    if (w > maxW) ctx.font = `600 ${Math.max(9, Math.floor((12 * maxW) / w))}px ${FONT_JP}`;
    strokeText(ctx, text, FIELD_W - 8, g.dialogue ? 338 : FIELD_H - 20, '#e8e0ff', 'rgba(0,0,0,0.9)', 3, maxW);
    ctx.globalAlpha = 1;
  }
  if (g.bombName && g.bombName.frame < 150) {
    const f = g.bombName.frame;
    ctx.globalAlpha = f > 110 ? (150 - f) / 40 : Math.min(1, f / 10);
    ctx.font = `bold 14px ${FONT_JP}`;
    ctx.textAlign = 'left';
    const y = lerp(FIELD_H - 30, FIELD_H - 60, Ease.outCubic(Math.min(1, f / 20)));
    strokeText(ctx, g.bombName.text, 10, y, '#ffffff', 'rgba(120,20,80,0.9)', 3);
    ctx.globalAlpha = 1;
  }
  if (g.clearInfo) {
    const f = g.clearInfo.frame;
    ctx.globalAlpha = Math.min(1, f / 20);
    ctx.fillStyle = 'rgba(0,0,20,0.55)';
    ctx.fillRect(40, 150, FIELD_W - 80, 110);
    ctx.textAlign = 'center';
    ctx.font = `italic 700 28px ${FONT_EN}`;
    strokeText(ctx, 'Stage Clear!!', FIELD_W / 2, 182, '#ffe080', 'rgba(0,0,0,0.9)', 4);
    ctx.font = `600 14px ${FONT_JP}`;
    strokeText(ctx, 'クリアボーナス', FIELD_W / 2, 214, '#e0d8ff', 'rgba(0,0,0,0.9)', 3);
    ctx.font = `700 18px ${FONT_NUM}`;
    ctx.fillStyle = '#fff';
    drawDigits(ctx, padScore(g.clearInfo.bonus), FIELD_W / 2, 238, 12, 'center');
    ctx.globalAlpha = 1;
  }
}

// 簡易メニュー（ポーズ・コンティニュー）
function drawFieldMenu(ctx, title, items, sel, sub) {
  ctx.fillStyle = 'rgba(0,0,10,0.78)';
  ctx.fillRect(0, 0, FIELD_W, FIELD_H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 24px ${FONT_JP}`;
  strokeText(ctx, title, FIELD_W / 2, 150, '#ffffff', 'rgba(60,20,120,0.9)', 4);
  if (sub) {
    ctx.font = `14px ${FONT_JP}`;
    ctx.fillStyle = '#d0c8f0';
    ctx.fillText(sub, FIELD_W / 2, 180);
  }
  items.forEach((it, i) => {
    const on = i === sel;
    ctx.font = `${on ? 700 : 500} 18px ${FONT_JP}`;
    strokeText(ctx, it, FIELD_W / 2 + (on ? 0 : 0), 226 + i * 36, on ? '#ffe8a0' : '#9890b8', 'rgba(0,0,0,0.9)', 3);
    if (on) {
      ctx.fillStyle = '#ffe8a0';
      const w = ctx.measureText(it).width;
      ctx.save(); ctx.translate(FIELD_W / 2 - w / 2 - 16, 226 + i * 36); starPath(ctx, 5, 2); ctx.fill(); ctx.restore();
    }
  });
}
// メニュー項目のタップ判定（フィールド座標で配置した項目を画面座標で判定）
function fieldMenuTap(count) {
  for (let i = 0; i < count; i++) {
    if (Input.tapIn(FIELD_X + 60, FIELD_Y + 226 + i * 36 - 16, FIELD_W - 120, 32)) return i;
  }
  return -1;
}
