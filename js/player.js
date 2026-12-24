'use strict';
// ============================================================
//  自機
// ============================================================

// 自機の種類。自機を変える・増やすときはここを書きかえる（名前と肩書きは CHARA_INFO、会話は STORY）
//   speed / focusSpeed  移動の速さ（高速 / 低速）     hitR  当たり判定の半径     deathbomb  喰らいボムの猶予（フレーム）
//   color     キャラクター選択での色       portrait  キャラクター選択・ボムのカットイン・エンディングの絵（CHARA_INFO のID）
//   sprite    ゲーム中の絵 { image: IMAGE_FILES のキー, h: 高さ, ax, ay: 当たり判定の中心の位置（0〜1） }。null なら drawPlayerBack で描く
//   shoot(p, g, f)        ショットを撃つ（f は撃ち始めてからのフレーム数）
//   drawOption(ctx, o, i, t)  オプション（自機のまわりの玉）を描く
//   focusLaser            低速時にオプションから貫通しないレーザーを出すか（fireLasers）
//   makeBomb(p) / bombInvuln / bombName   ボムの本体（クラス）・無敵時間・名前
//   shotPower             ショット（低速のレーザーも）の威力の倍率。ボムにはかけない
const PLAYER_TYPES = {
  reimu: {
    speed: 4.5, focusSpeed: 2.0, hitR: 2.2, deathbomb: 15,
    color: '#7c9cff',
    portrait: 'reimu',
    sprite: { image: 'player', h: 30, ax: 0.3, ay: 0.52 },
    shotDesc: ['高速移動：ホーミングアミュレット', '低速移動：パスウェイジョンニードル'],
    bombName: '霊符「夢想封印」',
    desc: '誘導弾で敵を自動で狙う、\n扱いやすいタイプ。\nボムは画面中の敵を\n追いかける光の玉。', // 11 文字までで改行（語のとちゅうで切れないように）
    bombInvuln: 250,
    makeBomb: p => new FantasySeal(p),
    focusLaser: false,
    shoot(p, g, f) {
      const shots = g.shots;
      if (f % 4 === 0) {
        shots.push(new PShot('amulet', p.x - 6, p.y - 10, 0, -16, 1));
        shots.push(new PShot('amulet', p.x + 6, p.y - 10, 0, -16, 1));
      }
      if (p.focused) {
        if (f % 4 === 0) for (const o of p.opts) shots.push(new PShot('needle', o.x, o.y - 8, 0, -20, 1.8));
      } else if (f % 8 === 0) {
        p.opts.forEach((o, i) => {
          const a = -Math.PI / 2 + (i - (p.opts.length - 1) / 2) * 0.35;
          shots.push(new PShot('homing', o.x, o.y, Math.cos(a) * 11, Math.sin(a) * 11, 2));
        });
      }
    },
    drawOption(ctx, o, i, t) { drawYinYang(ctx, o.x, o.y, 6, t * 0.12 * (i % 2 ? 1 : -1)); },
  },
  marisa: {
    speed: 5.0, focusSpeed: 2.2, hitR: 2.4, deathbomb: 12,
    color: '#ffd860',
    portrait: 'marisa',
    sprite: { image: 'marisaPlayer', h: 30, ax: 0.58, ay: 0.5 },
    shotDesc: ['高速移動：マジックミサイル', '低速移動：イリュージョンレーザー'],
    bombName: '恋符「マスタースパーク」',
    desc: '攻撃力と移動速度に\n優れたパワータイプ。\nボムは前方を焼き払う\n極太レーザー。',
    bombInvuln: 270,
    makeBomb: p => new MasterSpark(p),
    focusLaser: true,
    shotPower: 1.5, // 2.14.0 でユーザーの指定「魔理沙の弾の火力を1.5倍にする」
    shoot(p, g, f) {
      const shots = g.shots;
      if (f % 4 === 0) {
        shots.push(new PShot('star', p.x - 6, p.y - 10, 0, -17, 1.2));
        shots.push(new PShot('star', p.x + 6, p.y - 10, 0, -17, 1.2));
      }
      if (!p.focused && f % 10 === 0) {
        p.opts.forEach((o, i) => {
          const a = -Math.PI / 2 + (i - (p.opts.length - 1) / 2) * 0.14;
          shots.push(new PShot('missile', o.x, o.y - 6, Math.cos(a) * 6, Math.sin(a) * 6, 4.5));
        });
      }
    },
    drawOption(ctx, o, i, t) {
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, 9);
      g.addColorStop(0, 'rgba(255,255,220,0.95)');
      g.addColorStop(0.4, 'rgba(120,255,140,0.7)');
      g.addColorStop(1, 'rgba(60,200,100,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(o.x, o.y, 9, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#fff8c0';
      ctx.save(); ctx.translate(o.x, o.y); ctx.rotate(t * 0.08); starPath(ctx, 4, 1.8); ctx.fill(); ctx.restore();
    },
  },
};
// 自機のIDの一覧（キャラクター選択の並び順）
const PLAYER_IDS = Object.keys(PLAYER_TYPES);

// ゲーム中の自機の絵。(0, 0) が自機の中心（Player.draw と管理者ページで使う）
function drawPlayerSprite(ctx, id, t, tilt = 0) {
  const sp = PLAYER_TYPES[id].sprite;
  ctx.save();
  if (sp && Images.get(sp.image)) {
    ctx.transform(1, 0, -tilt * 0.12, 1, 0, 0); // 移動方向に少し傾ける
    drawImageSprite(ctx, sp.image, sp.h, sp.ax, sp.ay);
  } else {
    // 図形で描く自機（小さめに縮小）
    ctx.scale(0.65, 0.65);
    ctx.translate(0, 3);
    drawPlayerBack(ctx, id, t, tilt);
  }
  ctx.restore();
}

const OPT_LAYOUT = {
  un: [[], [[0, -30]], [[-26, -6], [26, -6]], [[-30, -2], [0, -32], [30, -2]], [[-34, 4], [-16, -24], [16, -24], [34, 4]]],
  fo: [[], [[0, -24]], [[-10, -22], [10, -22]], [[-14, -18], [0, -28], [14, -18]], [[-18, -14], [-7, -26], [7, -26], [18, -14]]],
};

// ------------------------------------------------------------
//  自機ショット
// ------------------------------------------------------------
// 自機の弾の太さの倍率（見た目と当たり判定。2.14.0 でユーザーの指定「弾を1.3倍太くする」。魔理沙の低速のレーザーも）
const PSHOT_THICK = 1.3;
const PSHOT_ALPHA = 0.62; // 自機の弾の濃さ（敵の弾・アイテムとまぎれないように透かす。2.24.0 は 0.8）

class PShot {
  constructor(kind, x, y, vx, vy, dmg) {
    this.kind = kind;
    this.x = x;
    this.y = y;
    this.vx = vx;
    this.vy = vy;
    this.dmg = dmg;
    this.alive = true;
    this.r = (kind === 'missile' ? 7 : 6) * PSHOT_THICK;
    this.frame = 0;
    this.target = null;
    this.turned = 0; // 誘導弾が曲がった角度の合計
  }
  update() {
    this.frame++;
    if (this.kind === 'homing') {
      if (!this.target || !this.target.alive || this.target.untouchable) this.target = G.nearestTarget(this.x, this.y);
      const sp = 11;
      let a = Math.atan2(this.vy, this.vx);
      // 合わせて1回転より多く曲がった弾は、目標のまわりを回っているので、追うのをやめてまっすぐ飛ばす（2.8.1）
      if (this.target && this.turned < TAU) {
        const want = angleTo(this.x, this.y, this.target.x, this.target.y);
        // 曲がれる角度は1フレームに 0.22 まで。ただし目標に近いほど鋭く曲がれる。
        // 0.22 のままだと小回りが利かず（半径 50px）、目標のすぐ横を通った弾がそのまわりを回り続けていた
        const lim = Math.min(0.8, Math.max(0.22, (sp / Math.max(1, dist(this.x, this.y, this.target.x, this.target.y))) * 1.3));
        const da = clamp(normAngle(want - a), -lim, lim);
        a += da;
        this.turned += Math.abs(da);
      }
      this.vx = Math.cos(a) * sp;
      this.vy = Math.sin(a) * sp;
    }
    if (this.kind === 'missile') this.vy -= 0.4;
    this.x += this.vx;
    this.y += this.vy;
    if (this.y < -24 || this.y > FIELD_H + 24 || this.x < -24 || this.x > FIELD_W + 24) this.alive = false;
  }
  draw(ctx) {
    const d = PSHOT_ART[this.kind], spr = getPShotSprite(this.kind);
    ctx.save();
    ctx.translate(this.x, this.y);
    // 星は回りながら、ほかは進む向きを向いて飛ぶ
    ctx.rotate(this.kind === 'star' ? this.frame * 0.25 : Math.atan2(this.vy, this.vx) + Math.PI / 2);
    ctx.globalAlpha = PSHOT_ALPHA;
    ctx.drawImage(spr, -d.w / 2, -d.h / 2, d.w, d.h);
    ctx.restore();
  }
}

// ------------------------------------------------------------
//  ボム：霊符「夢想封印」
// ------------------------------------------------------------
class FantasySeal {
  constructor(p) {
    this.p = p;
    this.frame = 0;
    this.done = false;
    this.slow = false;
    const colors = ['#ff5060', '#ffa040', '#ffe050', '#60f070', '#50d8ff', '#6070ff', '#c060ff', '#ff70d0'];
    this.orbs = colors.map((c, i) => ({ c, a: (i * TAU) / 8, r: 0, x: p.x, y: p.y, vx: 0, vy: 0, alive: true, target: null }));
  }
  update(g) {
    this.frame++;
    const f = this.frame;
    if (f < 150) { g.bullets.cancelAll(true); g.clearLasers(); }
    for (const o of this.orbs) {
      if (!o.alive) continue;
      if (f < 40) {
        o.a += 0.14;
        o.r = 56 * Ease.outCubic(f / 40);
        o.x = this.p.x + Math.cos(o.a) * o.r;
        o.y = this.p.y + Math.sin(o.a) * o.r;
        o.vx = Math.cos(o.a + Math.PI / 2) * 3;
        o.vy = Math.sin(o.a + Math.PI / 2) * 3 - 2;
        continue;
      }
      if (!o.target || !o.target.alive) o.target = g.nearestTarget(o.x, o.y);
      const tx = o.target ? o.target.x : o.x, ty = o.target ? o.target.y : -60;
      const a = angleTo(o.x, o.y, tx, ty);
      o.vx = o.vx * 0.9 + Math.cos(a) * 1.1;
      o.vy = o.vy * 0.9 + Math.sin(a) * 1.1;
      o.x += o.vx;
      o.y += o.vy;
      const hitTarget = o.target && dist(o.x, o.y, o.target.x, o.target.y) < (o.target.r || 16) + 12;
      if (hitTarget || f > 40 + 100 + this.orbs.indexOf(o) * 6 || o.y < -40) {
        o.alive = false;
        g.areaDamage(o.x, o.y, 80, 45, true);
        Fx.explosion(o.x, o.y, hexA(o.c, 0.8), 2.2);
        g.shake = Math.max(g.shake, 8);
        Sound.se('kill');
      }
    }
    if (f > 60 && this.orbs.every(o => !o.alive)) this.done = true;
  }
  draw(ctx) {
    ctx.globalCompositeOperation = 'lighter';
    for (const o of this.orbs) {
      if (!o.alive) continue;
      const pulse = 22 + Math.sin(this.frame * 0.4) * 3;
      const g = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, pulse);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.35, hexA(o.c, 0.8));
      g.addColorStop(1, hexA(o.c, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(o.x, o.y, pulse, 0, TAU); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}

// ------------------------------------------------------------
//  ボム：恋符「マスタースパーク」
//  紅魔郷のマスタースパークにならい、魔理沙から上へ扇状に広がる極太の光線。
//  根元の幅は約64px、画面の上端では画面幅の7割ほどを覆う。
// ------------------------------------------------------------
const MS_BASE_HW = 32;   // 根元の半幅
const MS_SPREAD = 0.26;  // 上へ1px進むごとに増える半幅

class MasterSpark {
  constructor(p) {
    this.p = p;
    this.frame = 0;
    this.done = false;
    this.slow = true;
    this.duration = 210;
  }
  // 出力（0〜1）。出始めと終わりは細くなる
  power() {
    const f = this.frame;
    if (f < 20) return Ease.outCubic(f / 20);
    if (f > this.duration - 30) return Math.max(0, (this.duration - f) / 30);
    return 1 + Math.sin(f * 0.8) * 0.04;
  }
  // 根元から上に d 離れた位置での半幅
  halfWidth(d) { return this.power() * (MS_BASE_HW + Math.max(0, d) * MS_SPREAD); }
  // (x, y) が光線の中か（margin は相手の大きさ）
  inBeam(x, y, margin) {
    const ox = this.p.x, oy = this.p.y - 16;
    if (y > oy + margin) return false;
    return Math.abs(x - ox) < this.halfWidth(oy - y) + margin;
  }
  update(g) {
    this.frame++;
    if (this.frame === 1) { g.bullets.cancelAll(true); g.clearLasers(); }
    g.bullets.cancelIn(b => this.inBeam(b.x, b.y, 12));
    if (this.frame % 2 === 0 && this.frame > 10) {
      for (const e of g.enemies) {
        if (e.alive && this.inBeam(e.x, e.y, e.r)) g.damageEnemy(e, 3.4, true);
      }
      const b = g.boss;
      if (b && b.alive && this.inBeam(b.x, b.y, b.r)) g.damageEnemy(b, 3.4, true);
    }
    g.shake = Math.max(g.shake, 3);
    if (this.frame >= this.duration) this.done = true;
  }
  draw(ctx) {
    const k = this.power();
    if (k <= 0.01) return;
    const x = this.p.x, y = this.p.y - 16;
    const top = -24, d = y - top;
    const hue = (this.frame * 6) % 360;
    ctx.globalCompositeOperation = 'lighter';
    // 外側ほど色が濃く、中心ほど白い扇形を重ねる
    const layers = [
      [1.0, `hsla(${hue},100%,60%,0.3)`],
      [0.8, `hsla(${(hue + 90) % 360},100%,65%,0.32)`],
      [0.58, `hsla(${(hue + 180) % 360},100%,75%,0.38)`],
      [0.36, 'rgba(255,255,255,0.5)'],
      [0.16, 'rgba(255,255,255,0.8)'],
    ];
    const hb0 = this.halfWidth(0), ht0 = this.halfWidth(d);
    for (const [s, color] of layers) {
      const hb = hb0 * s, ht = ht0 * s;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x - hb, y); ctx.lineTo(x - ht, top); ctx.lineTo(x + ht, top); ctx.lineTo(x + hb, y);
      ctx.closePath();
      ctx.fill();
    }
    const r = hb0 * 1.7;
    const og = ctx.createRadialGradient(x, y, 0, x, y, r);
    og.addColorStop(0, 'rgba(255,255,255,0.95)');
    og.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = og;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    for (let i = 0; i < 18; i++) {
      const sy = y - ((this.frame * 14 + i * 53) % d);
      const sx = x + Math.sin(i * 12.9 + this.frame * 0.2) * this.halfWidth(y - sy) * 0.85;
      ctx.fillRect(sx - 1, sy, 2, 12);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}

// 魔理沙の低速のレーザーの断面（横に伸ばして使う）。外側の広い淡い緑・まん中の光・内側の白い芯を1枚にまとめておき、毎回グラデーションを作らない。
// 濃さは、上に重なる敵の弾が見える明るさにおさえる（2.25.0。2.24.0 は 0.25・0.75・0.9 で、白く飛んでいた）
let beamStrip = null;
function getBeamStrip() {
  if (beamStrip) return beamStrip;
  beamStrip = makeCanvas(128, 4); // 横 128 が、まん中の光の幅の2倍（外側の緑の幅）
  const x = beamStrip.getContext('2d');
  const band = (half, stops) => {
    const g = x.createLinearGradient(64 - half, 0, 64 + half, 0);
    for (const [t, c] of stops) g.addColorStop(t, c);
    x.fillStyle = g;
    x.fillRect(64 - half, 0, half * 2, 4);
  };
  band(64, [[0, 'rgba(80,255,120,0)'], [0.5, 'rgba(90,255,130,0.14)'], [1, 'rgba(80,255,120,0)']]);
  x.globalCompositeOperation = 'lighter'; // 光を足して重ねる（画面に重ねるときと同じ）
  band(32, [[0, 'rgba(80,255,120,0)'], [0.5, 'rgba(230,255,200,0.42)'], [1, 'rgba(80,255,120,0)']]);
  band(32 * 0.35, [[0, 'rgba(255,255,255,0)'], [0.3, 'rgba(255,255,255,0.3)'], [0.7, 'rgba(255,255,255,0.3)'], [1, 'rgba(255,255,255,0)']]);
  return beamStrip;
}

// ------------------------------------------------------------
//  自機本体
// ------------------------------------------------------------
function drawYinYang(ctx, x, y, r, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
  ctx.fillStyle = '#d82030';
  ctx.beginPath();
  ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
  ctx.arc(0, r / 2, r / 2, Math.PI / 2, -Math.PI / 2, true);
  ctx.arc(0, -r / 2, r / 2, Math.PI / 2, -Math.PI / 2, false);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(0, r / 2, r / 6, 0, TAU); ctx.fill();
  ctx.fillStyle = '#d82030';
  ctx.beginPath(); ctx.arc(0, -r / 2, r / 6, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
  ctx.restore();
}

class Player {
  constructor(id) {
    this.id = id;
    this.type = PLAYER_TYPES[id];
    this.hitR = this.type.hitR;
    this.grazeR = 20;
    this.x = FIELD_W / 2;
    this.y = FIELD_H - 48;
    this.state = 'normal';
    this.timer = 0;
    this.invuln = 0;
    this.frame = 0;
    this.tilt = 0;
    this.focused = false;
    this.focusT = 0;
    this.shotFrame = 0;
    this.bomb = null;
    this.extraBombs = [];   // キー「R」で撃ったボム（普通のボムと重ねて出せる）
    this.autoBombTimer = 0;
    this.opts = [];
    this.lasers = [];
  }

  get visible() { return this.state !== 'dead'; }

  update(g) {
    this.frame++;
    const move = Input.consumeMove();
    if (this.invuln > 0) this.invuln--;
    if (this.bomb) {
      this.bomb.update(g);
      if (this.bomb.done) this.bomb = null;
    }
    for (const b of this.extraBombs) b.update(g);
    this.extraBombs = this.extraBombs.filter(b => !b.done);
    this.autoBomb(g);
    this.lasers = [];
    switch (this.state) {
      case 'hit':
        this.timer--;
        if (Input.pressed('bomb') && g.bombs > 0) {
          this.state = 'normal';
          this.useBomb(g);
          // 喰らいボムで助かった合図
          Fx.ring(this.x, this.y, '#ffffff', 6, 7, 22, 2.5);
          Fx.text(this.x, this.y - 24, '喰らいボム！', '#ffd0ec', 12, 50);
        } else if (this.timer <= 0) this.die(g);
        return;
      case 'dead':
        this.timer--;
        if (this.timer <= 0) {
          if (g.lives < 0) { g.onOutOfLives(); return; }
          this.state = 'respawn';
          this.timer = 40;
          this.x = FIELD_W / 2;
          this.y = FIELD_H + 30;
          this.invuln = 220;
        }
        return;
      case 'respawn':
        this.timer--;
        this.y = lerp(FIELD_H + 30, FIELD_H - 48, Ease.outCubic(1 - this.timer / 40));
        if (this.timer <= 0) this.state = 'normal';
        this.updateOptions(g);
        return;
    }

    this.focused = Input.down('focus');
    this.focusT += ((this.focused ? 1 : 0) - this.focusT) * 0.3;
    let dx = (Input.down('right') ? 1 : 0) - (Input.down('left') ? 1 : 0);
    let dy = (Input.down('down') ? 1 : 0) - (Input.down('up') ? 1 : 0);
    let sp = this.focused ? this.type.focusSpeed : this.type.speed;
    if (this.bomb && this.bomb.slow) sp *= 0.5;
    if (Cheats.on.playerSpeed) sp *= 2; // キー「I」
    if (dx && dy) { dx *= Math.SQRT1_2; dy *= Math.SQRT1_2; }
    this.x += dx * sp;
    this.y += dy * sp;
    if (move.x || move.y) {
      const s = (this.focused ? 0.75 : 1.25) * (Cheats.on.playerSpeed ? 2 : 1);
      this.x += move.x * s;
      this.y += move.y * s;
      dx = clamp(move.x, -1, 1);
    }
    this.x = clamp(this.x, 8, FIELD_W - 8);
    this.y = clamp(this.y, 16, FIELD_H - 16);
    this.tilt += (dx - this.tilt) * 0.2;

    const shooting = (Input.down('shot') || Input.dragging) && g.canShoot();
    if (shooting) this.shoot(g); else this.shotFrame = 0;
    if (Input.pressed('bomb') && g.canShoot()) this.useBomb(g);
    this.updateOptions(g);
    if (shooting && this.type.focusLaser && this.focused) this.fireLasers(g);
  }

  updateOptions(g) {
    const n = Math.min(4, Math.floor(g.power / 100));
    while (this.opts.length < n) this.opts.push({ x: this.x, y: this.y });
    this.opts.length = n;
    const un = OPT_LAYOUT.un[n], fo = OPT_LAYOUT.fo[n];
    for (let i = 0; i < n; i++) {
      const tx = this.x + lerp(un[i][0], fo[i][0], this.focusT);
      const ty = this.y + lerp(un[i][1], fo[i][1], this.focusT);
      const o = this.opts[i];
      o.x += (tx - o.x) * 0.4;
      o.y += (ty - o.y) * 0.4;
    }
  }

  shoot(g) {
    const f = this.shotFrame++;
    if (f % 5 === 0) Sound.se('shot');
    const n0 = g.shots.length;
    this.type.shoot(this, g, f);
    const k = this.type.shotPower || 1;
    if (k !== 1) for (let i = n0; i < g.shots.length; i++) g.shots[i].dmg *= k;
  }

  // 低速時のレーザー（focusLaser の自機）：一番手前の敵で止まる
  fireLasers(g) {
    for (const o of this.opts) {
      let best = null, bestY = -Infinity;
      const consider = e => {
        if (!e || !e.alive || e.untouchable || e.y > o.y || e.y < -20) return;
        if (Math.abs(e.x - o.x) < e.r + 4 * PSHOT_THICK && e.y > bestY) { best = e; bestY = e.y; }
      };
      for (const e of g.enemies) consider(e);
      consider(g.boss);
      const endY = best ? best.y + 4 : -20;
      if (best) {
        g.damageEnemy(best, 0.42 * (this.type.shotPower || 1), false);
        if (this.frame % 3 === 0) Fx.hit(o.x, best.y + 6, '190,255,200');
      }
      this.lasers.push({ x: o.x, y0: o.y - 6, y1: endY, hit: !!best });
    }
  }

  // ボムが出ている最中か（「R」のボムも含む）
  get bombing() { return !!this.bomb || this.extraBombs.length > 0; }

  // キー「R」：1秒おきにボムを撃ち続ける（ボムの数は減らない）
  autoBomb(g) {
    if (!Cheats.on.autoBomb || this.state !== 'normal' || !g.canShoot()) { this.autoBombTimer = 0; return; }
    if (++this.autoBombTimer < AUTO_BOMB_INTERVAL) return;
    this.autoBombTimer = 0;
    g.spellFailed = true;
    this.invuln = Math.max(this.invuln, AUTO_BOMB_INTERVAL + 30);
    this.extraBombs.push(this.type.makeBomb(this));
    g.showBombName(this.type.bombName);
    Sound.se('bomb');
  }

  useBomb(g) {
    if (this.bomb || g.bombs <= 0) return;
    g.bombs--;
    g.bombsUsed++;
    g.spellFailed = true;
    this.invuln = Math.max(this.invuln, this.type.bombInvuln);
    this.bomb = this.type.makeBomb(this);
    g.showBombName(this.type.bombName);
    g.flash = { color: '255,255,255', a: 0.5 };
    Sound.se('bomb');
  }

  hit(g) {
    if (this.state !== 'normal' || this.invuln > 0) return;
    this.state = 'hit';
    this.timer = this.type.deathbomb;
    Sound.se('pichuun');
    Fx.flash(this.x, this.y, 'rgba(255,120,200,0.8)', 24, 12);
  }

  die(g) {
    this.state = 'dead';
    this.timer = 60;
    this.bomb = null;
    this.extraBombs = [];
    Fx.playerDeath(this.x, this.y);
    g.onPlayerDeath(this.x, this.y);
  }

  draw(ctx) {
    if (!this.visible) return;
    const blink = this.invuln > 0 && (this.frame % 6 < 3);
    // オプション
    this.opts.forEach((o, i) => this.type.drawOption(ctx, o, i, this.frame));
    // 低速時のレーザー：外側に広い淡い緑・まん中の光・内側の白い芯を重ね、根元と当たっているところは小さく光る
    if (this.lasers.length) {
      ctx.globalCompositeOperation = 'lighter';
      const w = (5 + Math.sin(this.frame * 0.9) * 1) * PSHOT_THICK;
      const strip = getBeamStrip(), glow = getFlashSprite('rgba(110,255,140,0.75)');
      const spot = (x, y, r) => ctx.drawImage(glow, x - r, y - r, r * 2, r * 2);
      this.lasers.forEach((l, i) => {
        ctx.drawImage(strip, l.x - w * 2, l.y1, w * 4, l.y0 - l.y1);
        spot(l.x, l.y0, 10 + Math.sin(this.frame * 0.7 + i * 2));
        if (l.hit) spot(l.x, l.y1, 10.5 + 1.5 * Math.sin(this.frame * 1.3 + i * 2));
      });
      ctx.globalCompositeOperation = 'source-over';
    }
    if (blink) ctx.globalAlpha = 0.35;
    ctx.save();
    ctx.translate(this.x, this.y + Math.sin(this.frame * 0.1) * 0.6);
    drawPlayerSprite(ctx, this.id, this.frame, this.tilt);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // 当たり判定表示（弾より手前に描く）
  drawHitbox(ctx) {
    if (!this.visible || this.focusT < 0.05) return;
    const a = this.focusT;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.globalAlpha = a * 0.8;
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1;
    ctx.rotate(this.frame * 0.04);
    ctx.beginPath(); ctx.arc(0, 0, 26, 0, TAU); ctx.stroke();
    for (let i = 0; i < 8; i++) {
      ctx.rotate(TAU / 8);
      ctx.fillStyle = i % 2 ? 'rgba(255,160,200,0.9)' : 'rgba(255,255,255,0.9)';
      ctx.fillRect(24, -1.5, 5, 3);
    }
    ctx.rotate(-this.frame * 0.08);
    ctx.strokeStyle = 'rgba(255,190,220,0.6)';
    ctx.beginPath(); ctx.arc(0, 0, 18, 0, TAU); ctx.stroke();
    ctx.globalAlpha = a;
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#e03050';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(0, 0, this.hitR + 1.2, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
}
