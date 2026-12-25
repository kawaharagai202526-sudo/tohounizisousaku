'use strict';
// ============================================================
//  起動・メインループ
// ============================================================

// 画面に映す範囲（論理座標）。ふだんは 640×480 の全体。
// 縦に持ったスマホで遊んでいるあいだだけ、フィールドと、その下に回した情報欄・ボタンを映す（2.24.0。ユーザーが例外として許可）。
// フィールドの位置（FIELD_X・FIELD_Y）はどちらも同じなので、弾幕・当たり判定・フィールドの中のタップは変わらない
const VIEW_WIDE = { x: 0, y: 0, w: SCREEN_W, h: SCREEN_H };
const VIEW_TALL = { x: 24, y: 8, w: 400, h: 632 };
const TALL_PHONE = typeof matchMedia === 'function' ? matchMedia('(pointer: coarse) and (orientation: portrait) and (max-width: 720px)') : { matches: false };

const Game = {
  canvas: null,
  ctx: null,
  scene: null,
  frame: 0,
  fps: 60,
  fade: 0,
  scale: 1,
  view: VIEW_WIDE,
  needDraw: true, // 画面の大きさや場面が変わった（進めていない回でも描く）

  // 画面が揺れているあいだは、描くたびに位置が変わる
  get shaking() {
    const s = this.scene;
    return s instanceof GameScene && !s.halted && (s.shake > 0 || !!(s.bg && s.bg.rumble > 0));
  },

  setScene(s) {
    if (this.scene && this.scene.exit) this.scene.exit();
    this.scene = s;
    if (this.pickView() !== this.view) this.resize();
    // 一時停止で小さくした BGM は、画面が変わったら戻す
    if (Sound.duck !== 1) { Sound.duck = 1; Sound.applyVolume(); }
    this.fade = 1;
    this.needDraw = true;
    Input.dropMove(); // 前の画面でなぞったぶんを、次の画面に持ちこまない
    if (s.enter) s.enter();
  },

  update() {
    this.step();
    // キー「S」：ゲーム中は1フレームに2回進める
    if (Cheats.on.speed && this.scene instanceof GameScene) this.step();
    Party.update();
  },
  step() {
    Input.update();
    this.scene.update();
    Sound.flush();
    this.frame++;
    if (this.fade > 0) this.fade = Math.max(0, this.fade - 0.06);
  },

  draw() {
    const ctx = this.ctx;
    this.applyView(ctx);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    this.scene.draw(ctx);
    Party.draw(ctx);
    if (this.fade > 0) {
      this.applyView(ctx);
      ctx.fillStyle = `rgba(0,0,0,${this.fade})`;
      ctx.fillRect(this.view.x, this.view.y, this.view.w, this.view.h);
    }
    this.needDraw = false;
  },

  // 論理座標で描けるようにする（映す範囲の左上がキャンバスの左上に来る）
  applyView(ctx) {
    const s = this.scale, v = this.view;
    ctx.setTransform(s, 0, 0, s, -v.x * s, -v.y * s);
  },
  pickView() { return this.scene instanceof GameScene && TALL_PHONE.matches ? VIEW_TALL : VIEW_WIDE; },

  resize() {
    const v = this.pickView(), tall = v === VIEW_TALL;
    document.body.classList.toggle('tall-play', tall);
    if (v !== this.view) {
      this.view = v;
      if (this.scene instanceof GameScene) Input.setTouchButtons(touchButtons());
    }
    const wrap = this.canvas.parentElement;
    const availW = wrap.clientWidth, availH = wrap.clientHeight;
    const s = Math.min(availW / v.w, availH / v.h);
    const cssW = Math.floor(v.w * s), cssH = Math.floor(v.h * s);
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
    // 縦持ち：上に寄せて、余りは下に（指でなぞる場所）。左上の隠しボタン（高さ32px）には、余りがあればかからないように下げる。
    // 余りが足りずに重なるときは、遊んでいるあいだだけ隠しボタンを押せなくする（タイトルなどでは押せる）
    const gap = clamp(availH - cssH, 0, 32);
    this.canvas.style.marginTop = tall ? `${gap}px` : '';
    document.body.classList.toggle('tall-tight', tall && gap < 32);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const k = Math.min(s * dpr, 2.5);
    this.canvas.width = Math.round(v.w * k);
    this.canvas.height = Math.round(v.h * k);
    this.scale = this.canvas.width / v.w;
    this.needDraw = true; // キャンバスの大きさを変えると中身が消える
    Input.dropMove();     // 指の前の位置は、変わる前の座標なので使わない
  },
};

// 全画面にして、できたら向きを固定する（縦に持っていれば縦、そうでなければ横。使えない端末では、そのまま始める）
function goFullscreen() {
  const dir = TALL_PHONE.matches ? 'portrait' : 'landscape'; // 全画面にする前の持ち方を見る
  new Promise(ok => ok(document.documentElement.requestFullscreen({ navigationUI: 'hide' })))
    .then(() => screen.orientation.lock(dir))
    .catch(() => { /* 何もしない */ });
}

function bootGame() {
  document.title = GAME_INFO.title;
  const canvas = document.getElementById('game');
  canvas.setAttribute('aria-label', `${GAME_INFO.title}のゲーム画面`);
  Game.canvas = canvas;
  Game.ctx = canvas.getContext('2d');
  Game.resize();
  window.addEventListener('resize', () => Game.resize());
  Input.init(canvas);
  // ウェブフォントが届く前に描いた絵（アイテムの「P」「点」、干支の弾など）は代わりの字形のままなので、届いたら作り直す
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => { spriteCache.clear(); panelCache.key = ''; });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && Game.scene instanceof GameScene && !Game.scene.halted) Game.scene.openPause();
  });
  // パソコンで、ほかの窓へ移ったとき（ページは見えたまま）も止める（2.27.0）
  window.addEventListener('blur', () => {
    if (!Input.isTouch && Game.scene instanceof GameScene && !Game.scene.halted) Game.scene.openPause();
  });

  const start = document.getElementById('start');
  const begin = () => {
    if (start && !start.hidden) {
      start.hidden = true;
      if (Game.scene instanceof TitleScene) Game.scene.hold = TITLE_HOLD; // 開始のために押したキー・タップで、項目まで選ばれないように
    }
    Sound.unlock();
    canvas.focus();
  };
  if (start) {
    // 指が主の端末では「タップ」の言葉にして、全画面が使えれば全画面ではじめるボタンも出す
    if (Input.coarse) {
      start.querySelector('.ja').textContent = 'タップしてはじめる';
      start.querySelector('.en').textContent = 'Tap to start (sound on)';
      const full = document.getElementById('startFull');
      if (full && document.fullscreenEnabled) {
        full.hidden = false;
        full.addEventListener('click', () => { goFullscreen(); begin(); });
      }
    }
    start.addEventListener('click', begin);
    Input.onFirstInput = begin;
  }

  Game.setScene(new TitleScene());

  // 開発用：URL に ?boss=toganoo&phase=3 などを付けると、そのボスの攻撃からすぐ始まる（startBossTest）
  //   ?stage=extra でエキストラステージのボス
  const q = new URLSearchParams(location.search);
  if (q.has('boss') || q.has('stage')) {
    startBossTest({
      boss: q.get('boss'), stage: q.get('stage') === 'extra' ? 'extra' : Number(q.get('stage')) || 0, phase: Number(q.get('phase')) || 1,
      diff: q.has('diff') ? Number(q.get('diff')) : 1, char: q.get('char'), only: q.get('only') === '1',
    });
  }

  const STEP = 1000 / 60;
  let last = performance.now(), acc = 0, fpsT = last, fpsN = 0, errShown = false;
  function loop(now) {
    requestAnimationFrame(loop);
    acc += Math.min(now - last, 100);
    last = now;
    let n = 0;
    try {
      while (acc >= STEP - 0.5 && n < 4) {
        Game.update();
        acc -= STEP;
        n++;
      }
      if (acc < -STEP) acc = 0;
      // 60Hz より速い画面では、進めていない回は描き直さない（同じ絵になるため）。大きさや場面が変わった直後と、揺れているあいだは描く
      if (n > 0 || Game.needDraw || Game.shaking) Game.draw();
      Sound.schedule();
    } catch (e) {
      // 1回の例外でループ全体が止まらないようにする
      if (!errShown) { console.error(e); errShown = true; }
      acc = 0;
    }
    fpsN += n;
    if (now - fpsT >= 1000) {
      Game.fps = (fpsN * 1000) / (now - fpsT);
      fpsN = 0;
      fpsT = now;
    }
  }
  requestAnimationFrame(loop);
}

// 公開ページで再読み込みされた時にも安全に起動する
if (window.claude && window.claude.hot && window.claude.hot.ready) window.claude.hot.ready(bootGame);
else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootGame);
else bootGame();
