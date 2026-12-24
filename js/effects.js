'use strict';
// ============================================================
//  エフェクト（パーティクル）
// ============================================================

const Fx = {
  list: [],
  reset() { this.list = []; },
  add(p) {
    p.max = p.life;
    p.vx = p.vx || 0;
    p.vy = p.vy || 0;
    p.drag = p.drag ?? 1;
    this.list.push(p);
    if (this.list.length > 1600) this.list.splice(0, this.list.length - 1600);
    return p;
  },
  update() {
    for (const p of this.list) {
      p.life--;
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= p.drag;
      p.vy *= p.drag;
      if (p.grow) p.r += p.grow;
      if (p.g) p.vy += p.g;
      if (p.follow) { p.x = p.follow.x; p.y = p.follow.y; } // 自機の輪は自機についていく
    }
    this.list = this.list.filter(p => p.life > 0);
  },
  draw(ctx, layer = 0) {
    for (const p of this.list) {
      if ((p.layer || 0) !== layer) continue;
      const k = p.life / p.max;
      switch (p.type) {
        case 'spark': {
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = k;
          ctx.lineWidth = p.w || 1.5;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 3, p.y - p.vy * 3);
          ctx.stroke();
          break;
        }
        case 'ring': {
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = k * (p.alpha ?? 1);
          ctx.lineWidth = (p.w || 2) * (0.4 + k * 0.6);
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(0.1, p.r), 0, TAU);
          ctx.stroke();
          break;
        }
        case 'flash': {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = k * (p.alpha ?? 1);
          const r = Math.max(1, p.r);
          ctx.drawImage(getFlashSprite(p.color), p.x - r, p.y - r, r * 2, r * 2);
          break;
        }
        // 紙きれ・木片（倒した敵やボスの攻撃の切れ目で散る）。回りながら落ちていく
        case 'scrap': {
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = Math.min(1, k * 1.6) * (p.alpha ?? 0.9);
          ctx.fillStyle = p.color;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot + p.life * p.spin);
          ctx.scale(1, 0.35 + 0.65 * Math.abs(Math.sin(p.life * 0.18 + p.rot)));
          ctx.fillRect(-p.r, -p.r * 0.65, p.r * 2, p.r * 1.3);
          ctx.restore();
          break;
        }
        case 'glow': {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = k;
          const s = p.r * (0.5 + k * 0.5) * 2;
          ctx.drawImage(getGlowSprite(p.color), p.x - s / 2, p.y - s / 2, s, s);
          break;
        }
        case 'text': {
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = Math.min(1, k * 2);
          ctx.font = `bold ${p.size || 11}px ${/^[0-9]+$/.test(p.text) ? FONT_NUM : /[^\x20-\x7e]/.test(p.text) ? FONT_JP : FONT_EN}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          strokeText(ctx, p.text, p.x, p.y, p.color, p.stroke || 'rgba(0,0,0,0.7)', 2.5);
          break;
        }
        case 'petal': {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = k;
          ctx.fillStyle = p.color;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.life * 0.2);
          starPath(ctx, p.r, p.r * 0.45);
          ctx.fill();
          ctx.restore();
          break;
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  },

  // layer：0 は敵の弾の上、1 は敵の弾の下（撃破・命中など、弾を隠してはいけないもの）
  spark(x, y, color, n = 6, speed = 3, life = 18, layer = 0, w = 1.5) {
    for (let i = 0; i < n; i++) {
      const a = frand(TAU), s = frand(speed * 0.4, speed);
      this.add({ type: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: frand(life * 0.6, life), color, drag: 0.92, layer, w });
    }
  },
  ring(x, y, color, r0, grow, life, w = 2, layer = 0) {
    this.add({ type: 'ring', x, y, r: r0, grow, life, color, w, layer });
  },
  flash(x, y, color, r, life, grow = 0, layer = 0) {
    this.add({ type: 'flash', x, y, r, life, color, grow, layer });
  },
  scraps(x, y, colors, n, speed = 3, size = 2.6, life = 40, layer = 1) {
    for (let i = 0; i < n; i++) {
      const a = frand(TAU), s = frand(speed * 0.3, speed);
      this.add({ type: 'scrap', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 0.6, g: 0.045, drag: 0.95, r: frand(size * 0.6, size * 1.2), rot: frand(TAU), spin: frand(-0.2, 0.2), life: frand(life * 0.7, life), color: colors[i % colors.length], layer });
    }
  },
  explosion(x, y, color = 'rgba(255,200,120,0.7)', size = 1) {
    this.flash(x, y, color, 14 * size, 13, 2.2 * size, 1);
    this.ring(x, y, color, 5 * size, 3 * size, 16, 3.2, 1);
    this.ring(x, y, 'rgba(255,255,255,0.45)', 3 * size, 1.7 * size, 20, 1.2, 1);
    this.spark(x, y, color, Math.round(9 * size), 4.6 * size, 24, 1, 1.8);
    this.scraps(x, y, ['#f3ead2', color], size < 0.8 ? 0 : Math.round(5 * size), 2.6 * Math.sqrt(size), 2.4, 38);
  },
  // チャージ：まわりから光の粒が (x, y) へ集まってくる（毎フレーム呼ぶ。6面の手鞠と惹きつけ。2.17.0）
  charge(x, y, color, size = 1, n = 2) {
    for (let i = 0; i < n; i++) {
      const a = frand(TAU), r = (24 + frand(0, 20)) * size, life = 14;
      this.add({ type: 'spark', x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, vx: (-Math.cos(a) * r) / life, vy: (-Math.sin(a) * r) / life, life, color, w: 1.6 });
    }
  },
  cancel(x, y, color) {
    this.add({ type: 'glow', x, y, r: 12, life: 16, color });
  },
  // 自機の弾が当たったところ（rgb は弾の色）。小さな光と、はね返る火花。敵の弾の下に描く
  hit(x, y, rgb = '255,255,255') {
    this.add({ type: 'flash', x: x + frand(-5, 5), y: y + frand(-6, 4), r: 5, grow: 1.1, life: 6, color: `rgba(${rgb},0.75)`, layer: 1 });
    for (let i = 0; i < 2; i++) this.add({ type: 'spark', x: x + frand(-5, 5), y: y + frand(-4, 6), vx: frand(-2.4, 2.4), vy: frand(0.4, 2.8), life: 9, color: `rgba(${rgb},0.9)`, w: 1.3, drag: 0.9, layer: 1 });
  },
  // 霊力が上がってオプションが増えたとき：自機のまわりの輪が縮み、増えたオプション（from〜to-1 番め）の所が小さく光る
  powerUp(p, from, to) {
    this.add({ type: 'ring', x: p.x, y: p.y, follow: p, r: 34, grow: -28 / 18, life: 18, color: '#ffb0b0', w: 2.5, layer: 1 });
    const n = Math.min(4, to), un = OPT_LAYOUT.un[n], fo = OPT_LAYOUT.fo[n];
    for (let i = from; i < n; i++) this.flash(p.x + lerp(un[i][0], fo[i][0], p.focusT), p.y + lerp(un[i][1], fo[i][1], p.focusT), 'rgba(255,176,176,0.85)', 11, 16, 0, 1);
  },
  graze(x, y) {
    const a = frand(TAU);
    this.add({ type: 'spark', x, y, vx: Math.cos(a) * 3, vy: Math.sin(a) * 3, life: 14, color: 'rgba(255,255,255,0.9)', drag: 0.9, w: 1.2 });
  },
  text(x, y, text, color = '#fff', size = 11, life = 50) {
    this.add({ type: 'text', x, y, vy: -0.5, drag: 0.97, text, color, size, life });
  },
  stars(x, y, n, color, speed = 4) {
    for (let i = 0; i < n; i++) {
      const a = frand(TAU), s = frand(speed * 0.3, speed);
      this.add({ type: 'petal', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: frand(2, 5), life: frand(30, 60), color, drag: 0.95 });
    }
  },
  // ボスの1つの攻撃を破ったとき（最後の攻撃の前まで）
  phaseBreak(x, y, rgb = '200,180,255', spell = false) {
    const k = spell ? 1.35 : 1;
    this.flash(x, y, `rgba(${rgb},0.8)`, 30 * k, 22, 5 * k, 1);
    this.ring(x, y, `rgba(${rgb},0.9)`, 10, 9 * k, 34, 5, 1);
    this.ring(x, y, 'rgba(255,255,255,0.7)', 6, 6 * k, 30, 2, 1);
    this.spark(x, y, `rgba(${rgb},0.95)`, Math.round(24 * k), 8 * k, 34, 1, 2);
    this.scraps(x, y, ['#f3ead2', '#d9c49a', `rgb(${rgb})`], Math.round(16 * k), 5.5 * k, 3.4, 60);
  },
  // スペルカードの宣言：まわりから光が集まり、輪が縮む
  spellStart(x, y, rgb = '200,180,255') {
    for (let i = 0; i < 28; i++) {
      const a = frand(TAU), r = frand(90, 170), life = Math.round(frand(20, 34));
      this.add({ type: 'spark', x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, vx: (-Math.cos(a) * r) / life, vy: (-Math.sin(a) * r) / life, life, color: `rgba(${rgb},0.9)`, w: 1.8, layer: 1 });
    }
    for (let i = 0; i < 3; i++) this.add({ type: 'ring', x, y, r: 180 + i * 46, grow: -5.4, life: 30 + i * 8, color: `rgba(${rgb},0.75)`, w: 3 - i * 0.6, layer: 1 });
  },
  bossExplosion(x, y, rgb = '255,220,255') {
    for (let i = 0; i < 5; i++) this.ring(x, y, i % 2 ? `rgba(${rgb},0.95)` : 'rgba(255,255,255,0.8)', 4, 4 + i * 2, 50 + i * 8, 5 - i * 0.6);
    this.flash(x, y, 'rgba(255,240,220,0.9)', 50, 60, 5);
    this.spark(x, y, 'rgba(255,230,200,0.95)', 60, 11, 60, 0, 2.2);
    this.stars(x, y, 36, `rgba(${rgb},0.9)`, 7);
    this.scraps(x, y, ['#f3ead2', '#d9c49a', `rgb(${rgb})`], 44, 8, 4.2, 100, 0);
  },
  playerDeath(x, y) {
    for (let i = 0; i < 3; i++) this.ring(x, y, 'rgba(255,120,200,0.9)', 4, 4 + i * 2.5, 40, 3);
    this.flash(x, y, 'rgba(255,150,220,0.7)', 20, 30, 3);
    this.spark(x, y, 'rgba(255,200,240,0.9)', 30, 7, 40);
  },
};

// 数え歌の言葉（6面）：画面のまん中に大きく、うすく出す。敵の弾より下（層1）なので、弾は隠れない
function countWord(text, life) {
  Fx.add({ type: 'text', x: FIELD_W / 2, y: 196, vx: 0, vy: -0.12, drag: 1, text, color: 'rgba(255,214,230,0.62)', stroke: 'rgba(60,10,40,0.5)', size: 40, life, layer: 1 });
}

// flash の絵（色ごとに1回だけ描いて使い回す。毎フレーム グラデーションを作るより軽い。見た目は同じ）
const flashSprites = new Map();
function getFlashSprite(color) {
  let c = flashSprites.get(color);
  if (!c) {
    if (flashSprites.size > 80) flashSprites.clear();
    c = makeCanvas(128, 128);
    const x = c.getContext('2d');
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.3, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
    flashSprites.set(color, c);
  }
  return c;
}

// チャージの演出（2.17.0 でユーザーの指定で足した。6面・3面「勝手口からお暇」）：まわりから光の粒が集まり、輪が縮んでいく。
// 毎フレーム呼ぶ（f はチャージを始めてからのフレーム）
function chargeFx(x, y, color, size, f) {
  Fx.charge(x, y, color, size, f % 2 ? 1 : 2);
  if (f % 12 === 0) Fx.ring(x, y, color, 36 * size, -1.4 * size, 24, 2);
  if (f % 6 === 0) Fx.flash(x, y, color, (8 + f * 0.25) * size, 10);
}

// ============================================================
//  アイテム
// ============================================================
class Item {
  constructor(type, x, y, auto = false) {
    this.type = type;
    this.x = x;
    this.y = y;
    this.vx = type === 'star' ? 0 : frand(-0.8, 0.8);
    this.vy = type === 'star' ? 0 : -frand(1.8, 3.0);
    this.auto = auto;
    this.frame = 0;
    this.alive = true;
    this.homeSpeed = 0;
    this.rot = type === 'star' ? 0 : frand(-3, 3);
  }
  update(p) {
    this.frame++;
    const playerOk = p.state === 'normal';
    if (playerOk && (this.auto || (this.type !== 'star' && p.y < POC_LINE))) this.auto = true;
    const d = dist(this.x, this.y, p.x, p.y);
    const magnet = p.focused ? 70 : 42;
    if (playerOk && (this.auto || d < magnet) && (this.type !== 'star' || this.frame > 10)) {
      this.homeSpeed = Math.min(this.homeSpeed + 0.6, 9);
      const a = angleTo(this.x, this.y, p.x, p.y);
      this.x += Math.cos(a) * this.homeSpeed;
      this.y += Math.sin(a) * this.homeSpeed;
      if (d < 18) { this.alive = false; G.collectItem(this); }
      return;
    }
    if (this.type === 'star') {
      this.y -= 0.3;
      if (this.frame > 90) this.auto = true;
      return;
    }
    this.vy = Math.min(this.vy + 0.05, 2.2);
    this.vx *= 0.95;
    this.x += this.vx;
    this.y += this.vy;
    this.rot *= 0.94;
    if (this.y > FIELD_H + 20) this.alive = false;
    if (playerOk && d < 18) { this.alive = false; G.collectItem(this); }
  }
  draw(ctx) {
    const spr = getItemSprite(this.type);
    const s = spr.width / SPR;
    if (this.y < -s / 2) {
      // 画面上にあるアイテムの位置表示
      ctx.globalAlpha = 0.7;
      ctx.drawImage(spr, this.x - s / 4, 2, s / 2, s / 2);
      ctx.globalAlpha = 1;
      return;
    }
    if (this.rot) {
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.rotate(this.rot);
      ctx.drawImage(spr, -s / 2, -s / 2, s, s);
      ctx.restore();
    } else {
      ctx.drawImage(spr, this.x - s / 2, this.y - s / 2, s, s);
    }
  }
}

const POC_LINE = 112; // これより上に行くとアイテムを自動回収

function spawnItem(type, x, y, auto = false) {
  const it = new Item(type, x, y, auto);
  G.items.push(it);
  return it;
}

function dropItems(x, y, spec) {
  for (const [type, n] of Object.entries(spec)) {
    for (let i = 0; i < n; i++) {
      spawnItem(type, x + frand(-14, 14), y + frand(-14, 14));
    }
  }
}
