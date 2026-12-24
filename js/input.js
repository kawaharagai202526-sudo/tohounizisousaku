'use strict';
// ============================================================
//  入力（キーボード / タッチ / ゲームパッド）
// ============================================================

const KEYMAP = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  KeyZ: 'shot', Space: 'shot', Enter: 'shot',
  KeyX: 'bomb', Backspace: 'bomb',
  ShiftLeft: 'focus', ShiftRight: 'focus',
  Escape: 'pause', KeyP: 'pause',
  ControlLeft: 'skip', ControlRight: 'skip',
};
const ACTIONS = ['up', 'down', 'left', 'right', 'shot', 'bomb', 'focus', 'pause', 'skip'];

const Input = {
  keys: {},          // 押されている物理キー
  just: {},          // 前回の update 以降に押された操作
  held: {},          // 今フレームで押されている操作
  prevHeld: {},
  pressedMap: {},
  heldFrames: {},
  virtual: {},       // タッチボタンによる押下
  pad: {},           // ゲームパッドによる押下
  debugHold: new Set(),
  suspended: false,
  pointers: new Map(),
  touchButtons: [],
  moveDX: 0,
  moveDY: 0,
  taps: [],
  tapQueue: [],
  isTouch: false,
  realTouch: false,  // 本物のタッチ操作があったか
  coarse: false,     // 指が主の端末（スマホ・タブレット）
  canvas: null,
  onFirstInput: null,

  init(canvas) {
    this.canvas = canvas;
    // 指が主の端末では、さわる前からタッチの表示（ボタン・案内の言葉）にする
    this.coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    this.isTouch = this.coarse;
    // 文字の入力欄と、フィードバックの画面の部品で押したキーは、ゲームの操作に渡さない（Backspace や Z・X・M を打てるように）
    const typing = e => {
      const t = e.target;
      return !!t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.isContentEditable || !!(t.closest && t.closest('#feedbackUI')));
    };
    window.addEventListener('keydown', e => {
      if (this.suspended || typing(e)) return; // 管理者ページなどで文字を入力している間はゲームに渡さない
      this.firstInput();
      if (e.code === 'KeyM' && !e.repeat) { Sound.toggleMute(); return; }
      const a = KEYMAP[e.code];
      if (!a) return;
      e.preventDefault();
      if (!this.keys[e.code] && !e.repeat) this.just[a] = true;
      this.keys[e.code] = true;
    });
    window.addEventListener('keyup', e => {
      if (this.suspended) return;
      if (typing(e)) { if (KEYMAP[e.code]) this.keys[e.code] = false; return; }
      if (KEYMAP[e.code]) { this.keys[e.code] = false; e.preventDefault(); }
    });
    window.addEventListener('blur', () => { this.keys = {}; this.virtual = {}; });

    canvas.addEventListener('pointerdown', e => this.onPointerDown(e));
    canvas.addEventListener('pointermove', e => this.onPointerMove(e));
    const up = e => this.onPointerUp(e);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    document.body.addEventListener('pointerdown', e => this.onMarginDown(e));
  },

  firstInput() {
    if (this.onFirstInput) { const f = this.onFirstInput; this.onFirstInput = null; f(); }
    Sound.unlock();
  },

  toLogical(e) {
    const r = this.canvas.getBoundingClientRect(), v = Game.view;
    return {
      x: v.x + (e.clientX - r.left) * v.w / r.width,
      y: v.y + (e.clientY - r.top) * v.h / r.height,
    };
  },

  onPointerDown(e) {
    this.firstInput();
    const p = this.toLogical(e);
    // メニューの選択や会話送りなどのクリック（タップ）はマウスでも受け付ける
    this.tapQueue.push(p);
    // 自機の操作（ドラッグで移動・画面のボム／低速／ポーズボタン）はマウスでは不可
    // （管理者ページのキー「M」を入れたときだけマウスでも操作できる）
    if (e.pointerType === 'mouse' && !Cheats.on.mouse) return;
    e.preventDefault();
    if (e.pointerType !== 'mouse') this.realTouch = true;
    this.isTouch = true;
    try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* 無視 */ }
    const btn = this.touchButtons.find(b => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
    if (btn) {
      if (btn.toggle) this.virtual[btn.action] = !this.virtual[btn.action];
      else { this.virtual[btn.action] = true; this.just[btn.action] = true; }
      this.pointers.set(e.pointerId, { role: 'button', btn });
    } else {
      this.pointers.set(e.pointerId, { role: 'move', lx: p.x, ly: p.y });
    }
  },

  // ゲーム中は、画面の外の余白をなぞっても自機を動かせる（指で弾が隠れないように）。
  // 会話送りやメニューの選択はしないので、tapQueue には入れない。マウスでは動かせない
  onMarginDown(e) {
    if (e.pointerType === 'mouse' || this.suspended) return;
    const g = Game.scene, t = e.target;
    // エンドロールの「押しているあいだ早送り」も、余白で効くようにする
    const play = g instanceof GameScene && !g.halted;
    if (!play && !(g instanceof StaffRollScene)) return;
    if (t === this.canvas || (t.closest && t.closest('button, a, input, textarea, select, #adminHotspot, #feedbackUI, #start'))) return;
    this.firstInput();
    e.preventDefault();
    this.realTouch = true;
    this.isTouch = true;
    const p = this.toLogical(e);
    if (g instanceof StaffRollScene && g.done) this.tapQueue.push(p); // エンドロールの終わりの「タップでつづける」は、余白でも効く
    this.pointers.set(e.pointerId, { role: 'move', lx: p.x, ly: p.y });
    // 指の動きはキャンバスで受け取る（onPointerMove・onPointerUp）
    try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* 無視 */ }
  },

  onPointerMove(e) {
    const ptr = this.pointers.get(e.pointerId);
    if (!ptr || ptr.role !== 'move') return;
    e.preventDefault();
    const p = this.toLogical(e);
    if (ptr.lx === null) { ptr.lx = p.x; ptr.ly = p.y; return; } // dropMove のあと：いまの位置から数えなおす
    this.moveDX += p.x - ptr.lx;
    this.moveDY += p.y - ptr.ly;
    ptr.lx = p.x;
    ptr.ly = p.y;
  },

  onPointerUp(e) {
    const ptr = this.pointers.get(e.pointerId);
    if (!ptr) return;
    if (ptr.role === 'button' && !ptr.btn.toggle) this.virtual[ptr.btn.action] = false;
    this.pointers.delete(e.pointerId);
  },

  // キー「M」を切ったとき：マウスで押していた操作をやめ、表示をキーボード用に戻す
  endMouseControl() {
    this.pointers.clear();
    this.virtual = {};
    this.isTouch = this.realTouch || this.coarse;
  },

  // タッチで自機を動かしている最中か
  get dragging() {
    for (const p of this.pointers.values()) if (p.role === 'move') return true;
    return false;
  },

  setTouchButtons(list) {
    this.touchButtons = list;
    for (const b of list) if (b.toggle) this.virtual[b.action] = false;
  },

  // たまった移動量を捨てる。指をつけたままなら、次に動いたところから数えなおす。
  // 遊んでいないあいだ（メニュー・一時停止など）になぞったぶんや、画面の大きさが変わる前の座標で、自機が飛ばないように
  dropMove() {
    this.moveDX = this.moveDY = 0;
    for (const p of this.pointers.values()) if (p.role === 'move') p.lx = null;
  },

  consumeMove() {
    const d = { x: this.moveDX, y: this.moveDY };
    this.moveDX = 0;
    this.moveDY = 0;
    return d;
  },

  pollGamepad() {
    this.pad = {};
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp) continue;
      const b = i => gp.buttons[i] && gp.buttons[i].pressed;
      const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      if (b(12) || ay < -0.45) this.pad.up = true;
      if (b(13) || ay > 0.45) this.pad.down = true;
      if (b(14) || ax < -0.45) this.pad.left = true;
      if (b(15) || ax > 0.45) this.pad.right = true;
      if (b(0)) this.pad.shot = true;
      if (b(1)) this.pad.bomb = true;
      if (b(2) || b(4) || b(5) || b(6) || b(7)) this.pad.focus = true;
      if (b(9)) this.pad.pause = true;
      if (b(3)) this.pad.skip = true;
      if (gp.buttons.some(x => x.pressed)) this.firstInput();
    }
  },

  update() {
    this.pollGamepad();
    const kb = {};
    for (const code in this.keys) if (this.keys[code]) kb[KEYMAP[code]] = true;
    for (const a of ACTIONS) {
      this.prevHeld[a] = this.held[a];
      this.held[a] = !!(kb[a] || this.virtual[a] || this.pad[a] || this.debugHold.has(a));
      this.pressedMap[a] = !!(this.just[a] || (this.held[a] && !this.prevHeld[a]));
      this.just[a] = false;
      this.heldFrames[a] = this.held[a] ? (this.heldFrames[a] || 0) + 1 : 0;
    }
    this.taps = this.tapQueue;
    this.tapQueue = [];
  },

  down(a) { return !!this.held[a]; },
  pressed(a) { return !!this.pressedMap[a]; },
  // メニュー用のキーリピート
  repeat(a) {
    if (this.pressedMap[a]) return true;
    const f = this.heldFrames[a] || 0;
    return f > 20 && f % 5 === 0;
  },
  tapIn(x, y, w, h) {
    return this.taps.some(t => t.x >= x && t.x <= x + w && t.y >= y && t.y <= y + h);
  },
  anyTap() { return this.taps.length > 0; },
};
