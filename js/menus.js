'use strict';
// ============================================================
//  タイトル・各種メニュー・エンディング・リザルト
// ============================================================

// 縦並びメニュー。rects を返し、タップ判定に使う
function drawMenuList(ctx, items, sel, x, y, gap, o = {}) {
  const rects = [];
  ctx.textBaseline = 'middle';
  items.forEach((it, i) => {
    const on = i === sel;
    const label = typeof it === 'string' ? it : it.label;
    const disabled = typeof it === 'object' && it.disabled;
    ctx.font = `${on ? 700 : 500} ${o.size || 19}px ${FONT_JP}`;
    ctx.textAlign = o.align || 'left';
    const px = x + (on ? (o.shift ?? 10) : 0);
    const col = disabled ? (on ? '#a49ec4' : '#7a749c') : on ? '#fff3c8' : '#e2dcff';
    if (on) {
      ctx.save();
      ctx.shadowColor = disabled ? 'rgba(0,0,0,0)' : 'rgba(255,220,140,0.9)';
      ctx.shadowBlur = 10;
      strokeText(ctx, label, px, y + i * gap, col, 'rgba(20,10,40,0.9)', 3, o.maxW);
      ctx.restore();
      ctx.fillStyle = '#ffe08a';
      ctx.save();
      const w = Math.min(ctx.measureText(label).width, o.maxW || Infinity);
      ctx.translate(o.align === 'center' ? px - w / 2 - 16 : px - 16, y + i * gap);
      ctx.rotate(Game.frame * 0.05);
      starPath(ctx, 6, 2.6);
      ctx.fill();
      ctx.restore();
    } else {
      strokeText(ctx, label, px, y + i * gap, col, 'rgba(18,10,44,0.92)', 4, o.maxW);
    }
    const w = o.hitW || 220, h = o.hitH || gap;
    rects.push({ x: o.align === 'center' ? x - w / 2 : x - 20, y: y + i * gap - h / 2, w, h });
  });
  return rects;
}
function menuTapIndex(rects) {
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (Input.tapIn(r.x, r.y, r.w, r.h)) return i;
  }
  return -1;
}
function menuMove(sel, n, prevKey = 'up', nextKey = 'down') {
  if (Input.repeat(prevKey)) { Sound.se('cursor'); return (sel + n - 1) % n; }
  if (Input.repeat(nextKey)) { Sound.se('cursor'); return (sel + 1) % n; }
  return sel;
}
// 画面左上の「戻る」ボタン（タッチ用）
function drawBackButton(ctx) {
  if (!Input.isTouch) return;
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.strokeStyle = 'rgba(214,186,120,0.8)';
  ctx.lineWidth = 1;
  ctx.fillRect(10, 10, 70, 30);
  ctx.strokeRect(10, 10, 70, 30);
  ctx.font = `600 14px ${FONT_JP}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText('◀ 戻る', 45, 25);
}
function backPressed() { return Input.pressed('bomb') || Input.tapIn(10, 10, 70, 30); }

function drawHeading(ctx, text, en) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 26px ${FONT_JP}`;
  strokeText(ctx, text, SCREEN_W / 2, 44, '#ffffff', 'rgba(40,20,90,0.9)', 4);
  if (en) {
    ctx.font = `italic 600 14px ${FONT_EN}`;
    ctx.fillStyle = '#d8c89a';
    ctx.fillText(en, SCREEN_W / 2, 70);
  }
}

// ------------------------------------------------------------
//  タイトル
// ------------------------------------------------------------
const TITLE_ITEMS = [
  { id: 'start', label: 'ゲームスタート' },
  { id: 'extra', label: 'エキストラスタート' }, // 遊べないあいだは暗く表示して、選んでも始まらない（extraPlayable）
  { id: 'practice', label: 'プラクティス' },
  { id: 'chokotto', label: 'ちょこっとプレイ' }, // 時短で遊ぶ（2.22.0 でユーザーの指定。道中 1/3・会話なし・ボスの攻撃を少し省く。js/game.js の CHOKOTTO_*）
  { id: 'music', label: 'ミュージックルーム' },
  { id: 'manual', label: '操作説明とお話' },
  // フィードバックとオプションの順は、2.22.0 でユーザーの指定「オプションとフィートバック入れ替え」で入れかえた
  { id: 'feedback', label: 'フィードバック' }, // 開発者へのアドバイス・感想。Google フォームを開く（2.12.0。2.12.3 から入力欄なし）
  { id: 'option', label: 'オプション' },
];
// ちょこっとプレイの説明（難易度選択の画面に出す）
const CHOKOTTO_DESC = '道中が短く、会話なし。ボスの攻撃も少し省きます（ハイスコアは残りません）';

const TITLE_HOLD = 14;
class TitleScene {
  // sel は項目の番号か id（'music' など）
  constructor(sel = 0) {
    this.sel = typeof sel === 'string' ? Math.max(0, TITLE_ITEMS.findIndex(it => it.id === sel)) : sel;
    this.frame = 0;
    this.rects = [];
    this.hold = 0; // 開始の板が消えたすぐあとの、操作を受けつけないフレーム数（開始のために押したキーで始まらないように）
  }
  // 開始の板（index.html の #start）が出ているあいだは、板に重なる項目を出さず、題だけにする
  get waiting() { const st = document.getElementById('start'); return !!st && !st.hidden; }
  get items() { return TITLE_ITEMS.map(it => ({ label: it.label, disabled: (it.id === 'extra' && !extraPlayable()) || (it.id === 'feedback' && !Feedback.hasForm) })); }
  enter() { Sound.playBgm('title'); }
  update() {
    this.frame++;
    menuBG().update();
    if (this.hold > 0) { this.hold--; return; }
    this.sel = menuMove(this.sel, this.items.length);
    const tap = menuTapIndex(this.rects);
    if (tap >= 0) this.sel = tap;
    if ((Input.pressed('shot') || tap >= 0) && this.frame > 10) {
      if (this.items[this.sel].disabled) { Sound.se('cancel'); return; }
      Sound.se('ok');
      switch (TITLE_ITEMS[this.sel].id) {
        case 'start': Game.setScene(new DifficultyScene('game')); break;
        case 'extra': Game.setScene(new CharacterScene('extra', EXTRA_DIFF)); break;
        case 'practice': Game.setScene(new DifficultyScene('practice')); break;
        case 'chokotto': Game.setScene(new DifficultyScene('chokotto')); break;
        case 'music': Game.setScene(new MusicRoomScene()); break;
        case 'manual': Game.setScene(new ManualScene()); break;
        case 'option': Game.setScene(new OptionScene()); break;
        case 'feedback': Game.setScene(new FeedbackScene()); break;
      }
    }
  }
  draw(ctx) {
    menuBG().draw(ctx);
    const f = this.frame;
    const a = Math.min(1, f / 40);
    ctx.globalAlpha = a;
    // タイトルロゴ
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // 背景が青空なので、文字には暗い縁取りをつける
    ctx.font = `600 18px ${FONT_JP}`;
    strokeText(ctx, GAME_INFO.genre, 400, 74, '#e4daff', 'rgba(20,20,60,0.8)', 4);
    ctx.font = `800 64px ${FONT_JP}`;
    ctx.shadowColor = 'rgba(150,130,255,0.95)';
    ctx.shadowBlur = 24;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(30,24,80,0.75)';
    ctx.strokeText(GAME_INFO.title, 400, 134);
    ctx.shadowBlur = 0;
    const g = ctx.createLinearGradient(0, 100, 0, 170);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, '#c4b2ff');
    ctx.fillStyle = g;
    ctx.fillText(GAME_INFO.title, 400, 134);
    ctx.font = `italic 600 24px ${FONT_EN}`;
    strokeText(ctx, GAME_INFO.subtitle, 420, 184, '#ecd9a0', 'rgba(30,20,50,0.8)', 4);
    ctx.restore();
    if (this.waiting) this.rects = [];
    else this.drawMenu(ctx, a * (1 - this.hold / TITLE_HOLD));
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `11px ${FONT_JP}`;
    ctx.fillStyle = 'rgba(200,190,240,0.7)';
    ctx.fillText('本作品は上海アリス幻樂団「東方Project」の二次創作です。公式とは関係ありません。', SCREEN_W / 2, 466);
  }
  drawMenu(ctx, a) {
    ctx.globalAlpha = a;
    // 項目の後ろをやわらかく暗くして、屋敷や家並みの上でも読めるようにする
    const mg = ctx.createLinearGradient(400, 0, 640, 0);
    mg.addColorStop(0, 'rgba(14,10,40,0)'); mg.addColorStop(0.25, 'rgba(14,10,40,0.5)'); mg.addColorStop(1, 'rgba(14,10,40,0.62)');
    ctx.fillStyle = mg;
    ctx.fillRect(400, 204, 240, 226);
    this.rects = drawMenuList(ctx, this.items, this.sel, 440, 222, 27); // 8 項目（2.22.0 で1つ増えたので、すこし詰めた。前は 232 から 30 おき）
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `12px ${FONT_JP}`;
    ctx.fillStyle = 'rgba(220,210,255,0.75)';
    ctx.fillText(Input.isTouch ? 'タップで選択' : '↑↓：選択　Z：決定　X：戻る　M：ミュート', 16, 440);
    if (TITLE_ITEMS[this.sel].id === 'extra' && !extraPlayable()) {
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(255,230,170,0.9)';
      ctx.fillText(extraLockedText(), SCREEN_W - 16, 440);
    }
  }
}

// エキストラスタートを選んだときに出す説明（遊べないとき）
function extraLockedText() {
  if (!EXTRA_STAGES.length) return 'エキストラステージは準備中です';
  const d = EXTRA_UNLOCK.minDiff;
  return `${DIFF_NAMES[d]}${d < 3 ? ' 以上' : ''}${EXTRA_UNLOCK.noContinue ? '・コンティニューなし' : ''}で本編をクリアすると遊べます`;
}

// ------------------------------------------------------------
//  難易度選択
// ------------------------------------------------------------
const DIFF_DESC = [
  '弾幕シューティングが初めての方に',
  '普通に遊びたい方に',
  '弾幕に慣れてきた方に',
  '狂気の弾幕に挑みたい方に',
];

class DifficultyScene {
  constructor(mode) {
    this.mode = mode;
    const last = Store.get('lastDiff', 1);
    this.sel = [0, 1, 2, 3].includes(last) ? last : 1;
    this.frame = 0;
  }
  update() {
    this.frame++;
    menuBG().update();
    this.sel = menuMove(this.sel, 4);
    let tap = -1;
    for (let i = 0; i < 4; i++) if (Input.tapIn(150, 110 + i * 86, 340, 76)) tap = i;
    if (tap >= 0) this.sel = tap;
    if ((Input.pressed('shot') || tap >= 0) && this.frame > 8) {
      Sound.se('ok');
      Store.set('lastDiff', this.sel);
      Game.setScene(new CharacterScene(this.mode, this.sel));
    } else if (backPressed()) {
      Sound.se('cancel');
      Game.setScene(new TitleScene(this.mode === 'game' ? 'start' : this.mode));
    }
  }
  draw(ctx) {
    menuBG().draw(ctx);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    drawHeading(ctx, this.mode === 'practice' ? '難易度選択（プラクティス）' : this.mode === 'chokotto' ? '難易度選択（ちょこっとプレイ）' : '難易度選択', 'Select Difficulty');
    if (this.mode === 'chokotto') {
      ctx.textAlign = 'center';
      ctx.font = `12px ${FONT_JP}`;
      ctx.fillStyle = 'rgba(255,236,190,0.9)';
      ctx.fillText(CHOKOTTO_DESC, SCREEN_W / 2, 96);
    }
    for (let i = 0; i < 4; i++) {
      const on = i === this.sel;
      const y = 110 + i * 86;
      ctx.fillStyle = on ? 'rgba(60,40,120,0.75)' : 'rgba(20,14,50,0.55)';
      ctx.fillRect(150, y, 340, 76);
      ctx.strokeStyle = on ? DIFF_COLORS[i] : 'rgba(255,255,255,0.15)';
      ctx.lineWidth = on ? 2 : 1;
      ctx.strokeRect(150.5, y + 0.5, 339, 75);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `italic 700 ${on ? 34 : 28}px ${FONT_EN}`;
      strokeText(ctx, DIFF_NAMES[i], SCREEN_W / 2, y + 30, on ? DIFF_COLORS[i] : '#b4acd6', 'rgba(0,0,0,0.8)', 3);
      ctx.font = `13px ${FONT_JP}`;
      ctx.fillStyle = on ? '#f0eaff' : '#aaa2cc';
      ctx.fillText(DIFF_DESC[i], SCREEN_W / 2, y + 58);
    }
    drawBackButton(ctx);
  }
}

// ------------------------------------------------------------
//  キャラクター選択
// ------------------------------------------------------------
// 自機の並び・色・絵は PLAYER_TYPES（js/player.js）で決める。
// 枠の幅は人数に合わせて変わる（中の文字の配置は2人のときの幅 290px に合わせてある）
function charaPanelRect(i, n) {
  const w = (SCREEN_W - 40 - (n - 1) * 20) / n;
  return { x: 20 + i * (w + 20), y: 90, w, h: 360 };
}

class CharacterScene {
  constructor(mode, diff) {
    this.mode = mode;
    this.diff = diff;
    this.ids = PLAYER_IDS;
    this.sel = Math.max(0, this.ids.indexOf(Store.get('lastChar', PLAYER_IDS[0])));
    this.frame = 0;
  }
  update() {
    this.frame++;
    menuBG().update();
    const n = this.ids.length;
    this.sel = menuMove(this.sel, n, 'left', 'right');
    let tap = -1;
    for (let i = 0; i < n; i++) {
      const r = charaPanelRect(i, n);
      if (Input.tapIn(r.x, r.y, r.w, r.h)) tap = i;
    }
    const tapConfirm = tap >= 0 && tap === this.sel;
    if (tap >= 0 && tap !== this.sel) { this.sel = tap; Sound.se('cursor'); }
    if ((Input.pressed('shot') || tapConfirm) && this.frame > 8) {
      Sound.se('ok');
      const id = this.ids[this.sel];
      Store.set('lastChar', id);
      if (this.mode === 'practice') Game.setScene(new StageSelectScene(this.diff, id));
      else if (this.mode === 'extra') Game.setScene(new GameScene({ difficulty: EXTRA_DIFF, character: id, stage: 0, extra: true }));
      else if (this.mode === 'chokotto') Game.setScene(new GameScene({ difficulty: this.diff, character: id, stage: 0, chokotto: true }));
      else Game.setScene(new GameScene({ difficulty: this.diff, character: id, stage: 0 }));
    } else if (backPressed()) {
      Sound.se('cancel');
      // エキストラは難易度選択を通らないので、タイトルへ戻る
      Game.setScene(this.mode === 'extra' ? new TitleScene('extra') : new DifficultyScene(this.mode));
    }
  }
  draw(ctx) {
    menuBG().draw(ctx);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    drawHeading(ctx, this.mode === 'extra' ? 'キャラクター選択（エキストラ）' : this.mode === 'chokotto' ? 'キャラクター選択（ちょこっとプレイ）' : 'キャラクター選択', 'Select Player');
    this.ids.forEach((id, i) => {
      const on = i === this.sel;
      const { x, y, w, h } = charaPanelRect(i, this.ids.length);
      const pt = PLAYER_TYPES[id];
      ctx.fillStyle = on ? 'rgba(50,34,110,0.8)' : 'rgba(16,12,40,0.6)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = on ? pt.color : 'rgba(255,255,255,0.15)';
      ctx.lineWidth = on ? 2 : 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.globalAlpha = on ? 1 : 0.5;
      drawPortrait(ctx, pt.portrait || id, x + 70, y + 150, 3.4, on ? 'happy' : 'normal', this.frame);
      ctx.globalAlpha = 1;
      const tx = x + 132;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = `12px ${FONT_JP}`;
      ctx.fillStyle = '#d0c8f0';
      ctx.fillText(CHARA_INFO[id].title, tx, y + 36);
      ctx.font = `800 22px ${FONT_JP}`;
      strokeText(ctx, CHARA_INFO[id].name, tx, y + 62, on ? pt.color : '#b4acd6', 'rgba(0,0,0,0.8)', 3);
      ctx.font = `12px ${FONT_JP}`;
      ctx.fillStyle = on ? '#f0eaff' : '#aaa2cc';
      wrapText(ctx, pt.desc, 140).forEach((ln, k) => ctx.fillText(ln, tx, y + 96 + k * 18));
      ctx.font = `12px ${FONT_JP}`;
      ctx.fillStyle = on ? '#ffe8b0' : '#b4acd6';
      ctx.fillText('ショット', x + 20, y + 262);
      ctx.fillStyle = on ? '#f0eaff' : '#aaa2cc';
      pt.shotDesc.forEach((s, k) => ctx.fillText(s, x + 30, y + 282 + k * 18));
      ctx.fillStyle = on ? '#ffe8b0' : '#b4acd6';
      ctx.fillText('ボム', x + 20, y + 326);
      ctx.fillStyle = on ? '#f0eaff' : '#aaa2cc';
      ctx.fillText(pt.bombName, x + 30, y + 344);
    });
    ctx.textAlign = 'center';
    ctx.font = `12px ${FONT_JP}`;
    ctx.fillStyle = 'rgba(220,210,255,0.8)';
    ctx.fillText(Input.isTouch ? 'もう一度タップで決定' : '←→：選択　Z：決定　X：戻る', SCREEN_W / 2, 468);
    drawBackButton(ctx);
  }
}

// ------------------------------------------------------------
//  プラクティスのステージ選択
//  本編の MAIN_STAGE_COUNT 面を並べる。まだ STAGES にない面は「準備中」で選べない
//  いちばん下の「スペルカード練習」（2.25.0）は、会ったことのあるスペルカードを1枚ずつ練習する画面（SpellSelectScene）へ
// ------------------------------------------------------------
const STAGE_SELECT_SPELL = MAIN_STAGE_COUNT; // 「スペルカード練習」の番号（面のあと）
class StageSelectScene {
  constructor(diff, charId, sel) {
    this.diff = diff;
    this.charId = charId;
    this.anySpell = spellPracticeTabs(diff).some(t => t.cards.some(c => SpellHistory.met(c.name, t.diff)));
    // 前に選んだ面から始める（記録がないときや範囲の外は1面）
    const last = Store.get('lastStage', 0);
    this.sel = sel ?? (Number.isInteger(last) && last >= 0 && last < MAIN_STAGE_COUNT ? last : 0);
    this.frame = 0;
    this.rects = [];
  }
  update() {
    this.frame++;
    menuBG().update();
    this.sel = menuMove(this.sel, MAIN_STAGE_COUNT + 1);
    const tap = menuTapIndex(this.rects);
    if (tap >= 0) this.sel = tap;
    if ((Input.pressed('shot') || tap >= 0) && this.frame > 8) {
      const spell = this.sel === STAGE_SELECT_SPELL;
      if (spell ? !this.anySpell : !STAGES[this.sel]) { Sound.se('cancel'); return; }
      Sound.se('ok');
      if (spell) { Game.setScene(new SpellSelectScene(this.diff, this.charId)); return; }
      Store.set('lastStage', this.sel);
      Game.setScene(new GameScene({ difficulty: this.diff, character: this.charId, stage: this.sel, practice: true }));
    } else if (backPressed()) {
      Sound.se('cancel');
      Game.setScene(new CharacterScene('practice', this.diff));
    }
  }
  draw(ctx) {
    menuBG().draw(ctx);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    drawHeading(ctx, 'ステージ選択', 'Stage Practice');
    const items = Array.from({ length: MAIN_STAGE_COUNT }, (_, i) => (STAGES[i]
      ? `Stage ${i + 1}　${STAGES[i].name}`
      : { label: `Stage ${i + 1}　（準備中）`, disabled: true }));
    items.push({ label: 'スペルカード練習', disabled: !this.anySpell });
    this.rects = drawMenuList(ctx, items, this.sel, 200, 114, 39, { size: 21, hitW: 340 });
    const st = STAGES[this.sel], spell = this.sel === STAGE_SELECT_SPELL;
    ctx.textAlign = 'center';
    // 下の家並みと重なるので、暗い縁取りを付ける
    ctx.font = `italic 600 16px ${FONT_EN}`;
    strokeText(ctx, spell ? 'Spell Practice' : st ? st.nameEn : 'Coming soon', SCREEN_W / 2, 386, '#d8c89a', 'rgba(18,10,44,0.9)', 3);
    ctx.font = `12px ${FONT_JP}`;
    strokeText(ctx, spell ? (this.anySpell ? '会ったことのあるスペルカードを、1枚ずつ練習できます' : 'この難易度で会ったスペルカードが、まだありません')
      : st ? `開始時の霊力：${(PRACTICE_POWER[this.sel] / 100).toFixed(2)}` : 'この面はまだ遊べません', SCREEN_W / 2, 410, '#c8c0e8', 'rgba(18,10,44,0.9)', 3);
    drawBackButton(ctx);
  }
}

// ------------------------------------------------------------
//  スペルカード練習のカード選び（2.25.0。ユーザーの許可「プラクティスの中にスペルカード練習を足してよい」）
//  上に面のタブ、下にその面のカード。本編などで会ったことのあるカードだけ選べる（どちらの自機で会ってもよい。会ったかどうかは難易度ごと）
//  cur：はじめに選んでおくカード（GameScene の opts.bossTest）
// ------------------------------------------------------------
const SPELL_ROW_Y = 158, SPELL_ROW_GAP = 31;
class SpellSelectScene {
  constructor(diff, charId, cur = null) {
    this.diff = diff;
    this.charId = charId;
    this.tabs = spellPracticeTabs(diff);
    for (const t of this.tabs) for (const c of t.cards) {
      c.met = SpellHistory.met(c.name, t.diff);
      c.main = SpellHistory.get(c.name, 'spells', t.diff, charId);
      c.prac = SpellHistory.get(c.name, 'spellsPractice', t.diff, charId);
    }
    // 前に選んだカード → なければ、会ったことのある最初のカード
    const find = f => { for (let t = 0; t < this.tabs.length; t++) { const i = this.tabs[t].cards.findIndex(f); if (i >= 0) return [t, i]; } return null; };
    [this.tab, this.sel] = (cur && find(c => c.boss === cur.id && c.opts.bossTest.phase === cur.phase)) || find(c => c.met) || [0, 0];
    this.frame = 0;
    this.rects = [];
  }
  enter() { Sound.playBgm('title'); }
  tabRect(i) { const n = this.tabs.length, w = Math.min(70, 580 / n); return { x: SCREEN_W / 2 + (i - n / 2) * w + 2, y: 88, w: w - 4, h: 30 }; }
  setTab(i) {
    this.tab = i;
    const c = this.tabs[i].cards;
    this.sel = Math.max(0, c.findIndex(x => x.met));
  }
  update() {
    this.frame++;
    menuBG().update();
    const t0 = this.tab, t = menuMove(this.tab, this.tabs.length, 'left', 'right');
    if (t !== t0) this.setTab(t);
    this.tabs.forEach((_, i) => { const r = this.tabRect(i); if (i !== this.tab && Input.tapIn(r.x, r.y, r.w, r.h)) { Sound.se('cursor'); this.setTab(i); } });
    const cards = this.tabs[this.tab].cards;
    this.sel = menuMove(this.sel, cards.length);
    // 面を移した回は、前の面の場所では選ばない
    const tap = this.tab === t0 ? menuTapIndex(this.rects) : -1;
    if (tap >= 0) this.sel = tap;
    if ((Input.pressed('shot') || tap >= 0) && this.frame > 8) {
      const c = cards[this.sel];
      if (!c.met) { Sound.se('cancel'); return; }
      Sound.se('ok');
      Game.setScene(new GameScene({ difficulty: this.tabs[this.tab].diff, menuDiff: this.diff, character: this.charId, practice: true, spellPractice: true, ...c.opts }));
    } else if (backPressed()) {
      Sound.se('cancel');
      Game.setScene(new StageSelectScene(this.diff, this.charId, STAGE_SELECT_SPELL));
    }
  }
  draw(ctx) {
    menuBG().draw(ctx);
    ctx.fillStyle = 'rgba(4,2,16,0.6)';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    drawHeading(ctx, 'スペルカード練習', 'Spell Practice');
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    ctx.font = `12px ${FONT_JP}`;
    ctx.fillStyle = '#d0c8f0';
    const tab = this.tabs[this.tab];
    ctx.fillText(`${DIFF_NAMES[tab.diff]}　${CHARA_INFO[this.charId].name}`, SCREEN_W - 40, 30);
    this.tabs.forEach((t, i) => {
      const r = this.tabRect(i), on = i === this.tab, any = t.cards.some(c => c.met);
      ctx.fillStyle = on ? 'rgba(60,40,120,0.85)' : 'rgba(20,14,50,0.6)';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = on ? '#ffe08a' : 'rgba(255,255,255,0.18)';
      ctx.lineWidth = on ? 1.5 : 1;
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
      ctx.textAlign = 'center';
      ctx.font = `${on ? 700 : 500} 15px ${FONT_JP}`;
      ctx.fillStyle = on ? '#fff3c8' : any ? '#e2dcff' : '#7a749c';
      ctx.fillText(t.label, r.x + r.w / 2, r.y + r.h / 2 + 1);
    });
    ctx.fillStyle = 'rgba(8,4,28,0.45)'; // 一覧の下地（家並みや雲の上でも読めるように）
    ctx.fillRect(32, 122, 576, 274);
    ctx.textAlign = 'center';
    ctx.font = `12px ${FONT_JP}`;
    ctx.fillStyle = '#d0c8f0';
    ctx.fillText('練習', 470, 134);
    ctx.fillText('本編', 556, 134);
    ctx.textAlign = 'right';
    ctx.font = `10px ${FONT_JP}`;
    ctx.fillText('取得 / 挑戦', 432, 134);
    const items = tab.cards.map(c => (c.met ? c.name : { label: '？？？？？？', disabled: true }));
    this.rects = drawMenuList(ctx, items, this.sel, 74, SPELL_ROW_Y, SPELL_ROW_GAP, { size: 17, hitW: 566, maxW: 320 });
    tab.cards.forEach((c, i) => {
      if (!c.met) return;
      const y = SPELL_ROW_Y + i * SPELL_ROW_GAP, on = i === this.sel;
      if (c.main.got + c.prac.got > 0) { ctx.save(); ctx.translate(424, y); ctx.fillStyle = '#ffd860'; starPath(ctx, 6, 2.6); ctx.fill(); ctx.restore(); }
      ctx.textAlign = 'center';
      ctx.font = `600 14px ${FONT_NUM}`;
      [[c.prac, 470], [c.main, 556]].forEach(([h, x]) => strokeText(ctx, `${h.got} / ${h.tried}`, x, y, h.got ? '#ffe8a0' : on ? '#ffffff' : '#c8c0e8', 'rgba(18,10,44,0.92)', 3));
    });
    const c = tab.cards[this.sel];
    ctx.textAlign = 'center';
    ctx.font = `13px ${FONT_JP}`;
    ctx.fillStyle = '#e8d8b0';
    ctx.fillText(!c.met ? 'まだ会ったことのないスペルカードです' : `${c.mid ? '中ボス' : CHARA_INFO[c.boss].name}${c.survival ? '　耐久：時間まで避けきると取得' : ''}`, SCREEN_W / 2, 414);
    ctx.font = `12px ${FONT_JP}`;
    ctx.fillStyle = 'rgba(220,210,255,0.8)';
    ctx.fillText('残機なし・ボムなし。被弾したらそこで終わりです', SCREEN_W / 2, 436);
    ctx.fillText(Input.isTouch ? '上で面を選び、カードをタップで始める' : '←→：面　↑↓：カード　Z：始める　X：戻る', SCREEN_W / 2, 462);
    drawBackButton(ctx);
  }
}

// ------------------------------------------------------------
//  ミュージックルーム
// ------------------------------------------------------------
// 一度に MUSIC_ROOM_ROWS 曲ずつ見せて、選んでいる曲に合わせて送る（2.8.0）。
// 2.23.0 でユーザーの指定「ミュージックルームの説明欄をすべて削除し、名前のみとする」で下の説明欄をなくし、15 曲を一度に見せる（前は 7 曲ずつ）
const MUSIC_ROOM_ROWS = 15;
const MUSIC_ROOM_Y = 100, MUSIC_ROOM_GAP = 23;
class MusicRoomScene {
  constructor() {
    this.sel = Math.max(0, MUSIC_ROOM.indexOf(Sound.songId));
    this.top = 0;
    this.frame = 0;
    this.rects = [];
    this.scrollTo();
  }
  // 選んでいる曲が見える位置まで一覧を送る
  scrollTo() {
    this.top = clamp(this.top, this.sel - MUSIC_ROOM_ROWS + 1, this.sel);
    this.top = clamp(this.top, 0, Math.max(0, MUSIC_ROOM.length - MUSIC_ROOM_ROWS));
  }
  update() {
    this.frame++;
    menuBG().update();
    this.sel = menuMove(this.sel, MUSIC_ROOM.length);
    // ▲▼をタップすると一覧を送る
    if (Input.tapIn(60, 80, 320, 22) && this.top > 0) { this.top--; this.sel = Math.min(this.sel, this.top + MUSIC_ROOM_ROWS - 1); Sound.se('cursor'); }
    if (Input.tapIn(60, 306, 320, 22) && this.top + MUSIC_ROOM_ROWS < MUSIC_ROOM.length) { this.top++; this.sel = Math.max(this.sel, this.top); Sound.se('cursor'); }
    const tap = menuTapIndex(this.rects);
    if (tap >= 0) this.sel = this.top + tap;
    this.scrollTo();
    if (Input.pressed('shot') || tap >= 0) {
      Sound.se('ok');
      Sound.playBgm(MUSIC_ROOM[this.sel]);
    } else if (backPressed()) {
      Sound.se('cancel');
      Game.setScene(new TitleScene('music'));
    }
  }
  draw(ctx) {
    menuBG().draw(ctx);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    drawHeading(ctx, 'ミュージックルーム', 'Music Room');
    // 曲名（もとの曲の名前のある曲は、右に（）で添える。2.22.0。長いときは横にちぢめる）
    const items = MUSIC_ROOM.map((id, i) => `${String(i + 1).padStart(2, '0')}. ${songTitle(id)}` + (Sound.songId === id ? '  ♪' : ''));
    const shown = items.slice(this.top, this.top + MUSIC_ROOM_ROWS);
    this.rects = drawMenuList(ctx, shown, this.sel - this.top, 70, MUSIC_ROOM_Y, MUSIC_ROOM_GAP, { size: 16, hitW: 500, maxW: 520 });
    // まだ上や下に曲があるときの印
    ctx.textAlign = 'left';
    ctx.font = `12px ${FONT_JP}`;
    ctx.fillStyle = `rgba(255,224,138,${0.6 + 0.4 * Math.sin(this.frame * 0.1)})`;
    if (this.top > 0) ctx.fillText('▲', 74, MUSIC_ROOM_Y - 20);
    if (this.top + MUSIC_ROOM_ROWS < MUSIC_ROOM.length) ctx.fillText('▼', 74, MUSIC_ROOM_Y + MUSIC_ROOM_ROWS * MUSIC_ROOM_GAP - 8);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `12px ${FONT_JP}`;
    ctx.fillStyle = 'rgba(220,210,255,0.8)';
    ctx.fillText(Input.isTouch ? 'タップで再生' : 'Z：再生　X：戻る', SCREEN_W / 2, 462);
    drawBackButton(ctx);
  }
}

// ------------------------------------------------------------
//  フィードバック：開発者の Google フォーム（js/feedback.js）を新しいタブで開く
//  2.12.3 でユーザーの指定「フィードバックの箱を削除するかわり、ホームを自動で開くようにする」により、入力欄をなくし、
//  この画面に来たらすぐにフォームを開くようにした（「ホーム」はフォームのこと）。
//  ブラウザがポップアップを止めたときのために、「フォームを開く」ボタン（HTML のボタン。押したその場で開く）を置く
// ------------------------------------------------------------
const FEEDBACK_BUTTONS = [
  { id: 'open', label: 'フォームを開く', x: 150 },
  { id: 'back', label: '戻る', x: 350 },
];
const FEEDBACK_BUTTON_Y = 290, FEEDBACK_BUTTON_W = 140, FEEDBACK_BUTTON_H = 36;

class FeedbackScene {
  constructor() {
    this.frame = 0;
    this.opened = false; // フォームを開けたか
  }
  enter() {
    const root = domEl('div');
    root.id = 'feedbackUI';
    this.buttons = {};
    for (const b of FEEDBACK_BUTTONS) {
      const el = domButton('feedback-btn', b.label, () => this[b.id]());
      this.buttons[b.id] = el;
      root.append(el);
    }
    // ボタンを選んでいるとき（Tab キー）の Esc（キャンバスでは X・Esc で戻る）
    root.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); this.back(); }
    });
    document.body.appendChild(root);
    this.root = root;
    this.layout();
    // タイトルで「フィードバック」を選んだ操作の続きとして、すぐにフォームを開く（選んだときの音はタイトルで鳴っている）
    this.opened = Feedback.open();
  }
  exit() {
    if (!this.root) return;
    const hadFocus = this.root.contains(document.activeElement);
    this.root.remove();
    this.root = null;
    if (hadFocus) Game.canvas.focus({ preventScroll: true });
  }
  // キャンバスの表示の大きさに合わせて、ボタンを重ねる
  layout() {
    const r = Game.canvas.getBoundingClientRect();
    const k = r.width / SCREEN_W;
    Object.assign(this.root.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, fontSize: `${15 * k}px` });
    for (const b of FEEDBACK_BUTTONS) {
      Object.assign(this.buttons[b.id].style, {
        left: `${b.x * k}px`, top: `${FEEDBACK_BUTTON_Y * k}px`, width: `${FEEDBACK_BUTTON_W * k}px`, height: `${FEEDBACK_BUTTON_H * k}px`,
      });
    }
  }
  update() {
    this.frame++;
    menuBG().update();
    if (this.root) this.layout();
    if (this.frame <= 10) return;
    // キャンバスで押したキー：X・Esc で戻る、Z でもう一度フォームを開く
    if (backPressed() || Input.pressed('pause')) this.back();
    else if (Input.pressed('shot')) this.open();
  }
  open() {
    this.opened = Feedback.open();
    Sound.se(this.opened ? 'ok' : 'cancel');
  }
  back() {
    if (Game.scene !== this) return;
    Sound.se('cancel');
    Game.setScene(new TitleScene('feedback'));
  }
  draw(ctx) {
    menuBG().draw(ctx);
    ctx.fillStyle = 'rgba(6,4,20,0.72)';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    drawHeading(ctx, 'フィードバック', 'Feedback');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 17px ${FONT_JP}`;
    strokeText(ctx, '開発者へのアドバイス・感想', SCREEN_W / 2, 140, '#ffe8b0', 'rgba(20,10,40,0.9)', 3);
    const lines = !Feedback.hasForm ? ['いまはフィードバックを受け付けていません。']
      : this.opened ? ['Google フォームを新しいタブで開きました。', 'フォームに書いて「送信」を押すと、開発者に届きます。']
        : ['フォームを開けませんでした。', '下の「フォームを開く」を押してください。'];
    ctx.font = `14px ${FONT_JP}`;
    ctx.fillStyle = this.opened ? '#ece6ff' : '#ffd0a0';
    lines.forEach((ln, i) => ctx.fillText(ln, SCREEN_W / 2, 200 + i * 26));
    if (!Input.isTouch) {
      ctx.font = `12px ${FONT_JP}`;
      ctx.fillStyle = 'rgba(220,210,255,0.7)';
      ctx.fillText('Z：フォームを開く　X：戻る', SCREEN_W / 2, 466);
    }
  }
}

// ------------------------------------------------------------
//  操作説明とお話（2.25.0 から3ページ。1：お話と操作　2：アイテムと霊力　3：スマホとエキストラ）
//  Z・タップで次のページ（最後のページでは戻る）、←→ でめくる、X・「戻る」でタイトルへ
// ------------------------------------------------------------
const MANUAL_PAGES = [['操作説明とお話', 'How to Play'], ['アイテムと霊力', 'Items & Power'], ['スマホとエキストラ', 'Touch & Extra']];
class ManualScene {
  constructor(page = 0) { this.page = page; this.frame = 0; }
  update() {
    this.frame++;
    menuBG().update();
    if (this.frame <= 10) return;
    const tapped = Input.anyTap() && !Input.tapIn(10, 10, 70, 30), tapPrev = tapped && this.page > 0 && Input.tapIn(0, 0, 200, SCREEN_H);
    const next = Input.pressed('shot') || (tapped && !tapPrev);
    const last = this.page === MANUAL_PAGES.length - 1;
    if (backPressed() || (next && last)) {
      Sound.se('cancel');
      Game.setScene(new TitleScene('manual'));
    } else if (next || (Input.pressed('right') && !last)) { this.page++; Sound.se('cursor'); }
    else if (tapPrev || (Input.pressed('left') && this.page > 0)) { this.page--; Sound.se('cursor'); }
  }
  // 見出し
  head(ctx, text, x, y) {
    ctx.font = `700 15px ${FONT_JP}`;
    ctx.fillStyle = '#ffe8b0';
    ctx.fillText(`― ${text} ―`, x, y);
  }
  // 1行ずつの説明（[見出しの語, 説明]。語が '' なら前の行の続き）
  rows(ctx, list, x, y, gap, dx, size = 13) {
    ctx.font = `${size}px ${FONT_JP}`;
    list.forEach(([k, v], i) => {
      ctx.fillStyle = '#b8e0ff';
      ctx.fillText(k, x, y + i * gap);
      ctx.fillStyle = '#ece6ff';
      ctx.fillText(v, x + dx, y + i * gap);
    });
  }
  draw(ctx) {
    menuBG().draw(ctx);
    ctx.fillStyle = 'rgba(6,4,20,0.72)';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    drawHeading(ctx, ...MANUAL_PAGES[this.page]);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    [this.drawStory, this.drawItems, this.drawTouch][this.page].call(this, ctx);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // ページの印と案内
    MANUAL_PAGES.forEach((_, i) => {
      ctx.fillStyle = i === this.page ? '#ffe08a' : 'rgba(220,210,255,0.35)';
      ctx.beginPath(); ctx.arc(SCREEN_W / 2 + (i - 1) * 18, 442, 4, 0, TAU); ctx.fill();
    });
    ctx.font = `12px ${FONT_JP}`;
    ctx.fillStyle = 'rgba(220,210,255,0.8)';
    const last = this.page === MANUAL_PAGES.length - 1;
    ctx.fillText(Input.isTouch ? `${last ? 'タップで戻る' : 'タップで次のページ'}${this.page ? '　左がわをタップで前のページ' : ''}` : `←→：ページ　Z：${last ? '戻る' : '次へ'}　X：戻る`, SCREEN_W / 2, 462);
    drawBackButton(ctx);
  }
  drawStory(ctx) {
    this.head(ctx, 'お話', 40, 96);
    ctx.font = `13px ${FONT_JP}`;
    ctx.fillStyle = '#ece6ff';
    let y = 122;
    for (const para of INTRO_TEXT) {
      for (const ln of wrapPhrase(ctx, para, 250)) { ctx.fillText(ln, 40, y); y += 20; }
      y += 6;
    }
    this.head(ctx, '操作', 330, 96);
    this.rows(ctx, [
      ['↑↓←→', '移動'],
      ['Z', 'ショット／決定'],
      ['X', 'ボム／戻る'],
      ['Shift', '低速移動（当たり判定を表示）'],
      ['Esc', '一時停止'],
      ['Ctrl', '会話スキップ'],
      ['M', '音のオン／オフ'],
      ['タッチ', 'ドラッグで移動・自動ショット'],
    ], 330, 122, 21, 70);
    this.head(ctx, 'システム', 330, 300);
    ctx.font = `12px ${FONT_JP}`;
    ctx.fillStyle = '#ece6ff';
    [
      '当たり判定は自機の中心の小さな点だけ。',
      '弾にかすると「グレイズ」で得点が入ります。',
      '被弾直後にボムを押すと、喰らいボムで助かります。',
      '画面上部に行くとアイテムを自動回収。',
      '「点」アイテムを集めると残機が増えます。',
    ].forEach((s, i) => ctx.fillText(s, 330, 324 + i * 19));
  }
  drawItems(ctx) {
    this.head(ctx, 'アイテム', 40, 96);
    const items = [
      ['power', '霊力が 0.05 上がる'], ['bigpower', '霊力が 1.00 上がる'], ['full', '霊力が最大になる'],
      ['point', '得点。上のほうで取るほど高い'], ['bomb', 'ボムが 1 つ増える'], ['star', '消えた弾が変わった小さな得点'],
    ];
    items.forEach(([type, text], i) => {
      const spr = getItemSprite(type), s = (spr.width / SPR) * 1.2, y = 132 + i * 29;
      ctx.drawImage(spr, 54 - s / 2, y - s / 2, s, s);
      ctx.font = `13px ${FONT_JP}`;
      ctx.fillStyle = '#ece6ff';
      ctx.fillText(text, 78, y - 7);
    });
    this.head(ctx, '残機', 40, 318);
    this.rows(ctx, [['点を', `${EXTEND_POINTS.join('・')} 個`], ['', '集めるたびに 1 つ増える']], 40, 344, 20, 40);
    this.head(ctx, '霊力', 330, 96);
    ctx.font = `13px ${FONT_JP}`;
    ctx.fillStyle = '#ece6ff';
    ['1.00 ごとに、いっしょに撃つ玉が増える（4 つまで）。', '最大になった瞬間、画面の弾が消える。', '被弾すると 0.50 下がる（1.00 までは残る）。'].forEach((s, i) => ctx.fillText(s, 330, 122 + i * 20, 292));
    this.head(ctx, '高速と低速', 330, 200);
    const kinds = PLAYER_IDS.flatMap(id => PLAYER_TYPES[id].shotDesc.map((s, k) => [k ? '' : CHARA_INFO[id].name, s]));
    this.rows(ctx, kinds, 330, 226, 20, 74, 12);
    this.head(ctx, 'スペルカード', 330, 326);
    ctx.font = `13px ${FONT_JP}`;
    ctx.fillStyle = '#ece6ff';
    ['被弾もボムもなしで倒すと「取得」になり、', '大きなボーナスが入る。', '「耐久」のスペルは、時間まで避けきれば取得。'].forEach((s, i) => ctx.fillText(s, 330, 352 + i * 20, 292));
  }
  drawTouch(ctx) {
    this.head(ctx, 'スマホ・タブレット', 40, 96);
    this.rows(ctx, [
      ['移動', 'なぞった向きと長さに合わせて動く'], // 実際は長さの 1.25 倍（低速は 0.75 倍）
      ['', '指は自機の上になくてよい'],
      ['ショット', '触れているあいだ自動で撃つ'],
      ['', '指を離すと止まる'],
      ['ボム', 'ボタンを 1 回タップ'],
      ['低速', '押すたびに、低速と高速が入れかわる'],
      ['II', '一時停止'],
      ['余白', '画面の外をなぞっても動かせる'],
    ], 40, 124, 23, 66);
    this.head(ctx, '練習するとき', 40, 326);
    ctx.font = `13px ${FONT_JP}`;
    ctx.fillStyle = '#ece6ff';
    ['プラクティスでは、面を 1 つだけ遊べる。', 'その中の「スペルカード練習」では、会ったことのある', 'スペルカードを 1 枚ずつ、何度でも試せる。'].forEach((s, i) => ctx.fillText(s, 40, 352 + i * 20, 280));
    this.head(ctx, 'エキストラの「方違え」', 350, 96);
    // 方位盤の見本（北が凶方、東が次の凶方）
    const cx = 400, cy = 176, r = 34;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(28,18,8,0.8)';
    ctx.beginPath(); ctx.arc(0, 0, r + 5, 0, TAU); ctx.fill();
    [[0, 'rgba(255,90,40,0.9)'], [2, 'rgba(255,220,120,0.45)']].forEach(([i, col]) => {
      const a = dirAngle(i);
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, r, a - Math.PI / 8, a + Math.PI / 8); ctx.closePath(); ctx.fill();
    });
    ctx.strokeStyle = 'rgba(255,215,120,0.8)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU);
    for (let i = 0; i < 8; i++) { const a = dirAngle(i); ctx.moveTo(Math.cos(a) * 7, Math.sin(a) * 7); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    ctx.stroke();
    ctx.font = `700 12px ${FONT_JP}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff4d0';
    ['北', '東', '南', '西'].forEach((ch, j) => { const a = dirAngle(j * 2); ctx.fillText(ch, Math.cos(a) * (r - 10), Math.sin(a) * (r - 10)); });
    ctx.restore();
    this.rows(ctx, [['赤', 'いまの凶方'], ['金', '次の凶方']], 454, 156, 24, 26);
    ctx.font = `13px ${FONT_JP}`;
    ctx.fillStyle = '#ece6ff';
    ['赤く光る方角（凶方）へ向かって動くと', '「祟り」がたまり、そちらの画面の端から', '自機をねらう弾が飛んでくる。', '', 'ほかの方角へ動くか、止まれば静まる。', '回りこんで避けるのが、方違え。'].forEach((s, i) => ctx.fillText(s, 350, 232 + i * 21, 272));
  }
}

// ------------------------------------------------------------
//  オプション
// ------------------------------------------------------------
class OptionScene {
  constructor() {
    this.sel = 0;
    this.frame = 0;
    this.rects = [];
  }
  update() {
    this.frame++;
    menuBG().update();
    this.sel = menuMove(this.sel, 5);
    const tap = menuTapIndex(this.rects);
    let delta = 0;
    if (Input.repeat('left')) delta = -1;
    if (Input.repeat('right')) delta = 1;
    if (tap >= 0) {
      const t = Input.taps[0];
      this.sel = tap;
      if (tap < 4) delta = t.x > 460 ? 1 : -1; // 値（中心 x=460）の左の ◀ で減らし、右の ▶ で増やす
    }
    if (this.sel === 3 && Input.pressed('shot')) delta = 1; // 弾の見た目は Z でも切りかえられる
    if (delta && this.sel < 4) {
      Sound.se('cursor');
      if (this.sel === 0) Sound.setVolumes(clamp(Math.round((Sound.bgmVolume + delta * 0.1) * 10) / 10, 0, 1), Sound.seVolume);
      if (this.sel === 1) Sound.setVolumes(Sound.bgmVolume, clamp(Math.round((Sound.seVolume + delta * 0.1) * 10) / 10, 0, 1));
      if (this.sel === 2) { Settings.lives = clamp(Settings.lives + delta, 0, 5); Store.set('lives', Settings.lives); }
      // 弾の見た目（2.19.0。スプライトは試験用）：これから撃たれる弾から変わる
      if (this.sel === 3) { Settings.bulletSprites = !Settings.bulletSprites; Store.set('bulletSprites', Settings.bulletSprites); }
    }
    if ((this.sel === 4 && (Input.pressed('shot') || tap === 4)) || backPressed()) {
      Sound.se('cancel');
      Game.setScene(new TitleScene('option'));
    }
  }
  draw(ctx) {
    menuBG().draw(ctx);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    drawHeading(ctx, 'オプション', 'Option');
    const items = ['BGM 音量', '効果音 音量', '初期残機', '弾の見た目', '戻る'];
    this.rects = drawMenuList(ctx, items, this.sel, 150, 140, 54, { size: 20, hitW: 420 });
    const vals = [`${Math.round(Sound.bgmVolume * 100)}%`, `${Math.round(Sound.seVolume * 100)}%`, `${Settings.lives}`, Settings.bulletSprites ? 'スプライト（試験）' : '標準'];
    ctx.textAlign = 'center';
    vals.forEach((v, i) => {
      const on = i === this.sel;
      ctx.font = `700 17px ${FONT_NUM}`;
      strokeText(ctx, `◀  ${v}  ▶`, 460, 140 + i * 54, on ? '#fff3c8' : '#d6cef4', 'rgba(0,0,0,0.8)', 3);
    });
    ctx.font = `12px ${FONT_JP}`;
    ctx.fillStyle = 'rgba(220,210,255,0.8)';
    ctx.fillText(Input.isTouch ? '◀ ▶ をタップで変更' : '←→：変更　X：戻る', SCREEN_W / 2, 462);
    drawBackButton(ctx);
  }
}

// ------------------------------------------------------------
//  エンディング
// ------------------------------------------------------------
class EndingScene {
  constructor(g) {
    this.g = g;
    this.data = ENDINGS[g.charId];
    this.page = 0;
    this.frame = 0;
    this.pageFrame = 0;
  }
  enter() { Sound.playBgm('title'); this.showScene(true); }
  // ページに合う景色（js/endingbg.js の ENDING_SCENES）
  showScene(now) { const s = ENDING_SCENES[this.g.charId]; endingBG().show(s[Math.min(this.page, s.length - 1)], now); }
  update() {
    this.frame++;
    this.pageFrame++;
    endingBG().update();
    const total = this.data.pages.length + 1;
    if ((Input.pressed('shot') || Input.anyTap()) && this.pageFrame > 30) {
      this.page++;
      this.pageFrame = 0;
      if (this.page >= total) Game.setScene(new StaffRollScene(this.g)); // エンドロールのあとにリザルト（2.16.0）
      else this.showScene(false);
    }
  }
  draw(ctx) {
    endingBG().draw(ctx);
    ctx.fillStyle = 'rgba(0,0,10,0.16)'; // 文の後ろには帯があるので、景色はうすく暗くするだけ
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    const a = Math.min(1, this.pageFrame / 30);
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (this.page < this.data.pages.length) {
      // 店の前の場面（ENDINGS の noSelf）では、自機の立ち絵を出さない（「店に顔を出したかどうかは……誰も知らない。」という文に合わせる）
      if (!(this.data.noSelf || []).includes(this.page)) drawPortrait(ctx, this.g.charId, 130, 372, 3, this.page === 2 ? 'smug' : 'normal', this.frame);
      // 右側に出るほかのキャラクター（ENDINGS の guest）
      const guest = this.data.guest;
      if (guest && this.page >= guest.from) drawPortrait(ctx, guest.id, 510, 380, 2.6, this.page >= guest.happyFrom ? 'happy' : 'normal', this.frame, true);
      // 1行が長いときは折り返して、左右の端から離す。後ろに、左右がとける帯を敷く
      ctx.font = `16px ${FONT_JP}`;
      const lines = wrapSentence(ctx, this.data.pages[this.page], 460);
      const h = lines.length * 30 + 40;
      const band = ctx.createLinearGradient(0, 0, SCREEN_W, 0);
      band.addColorStop(0, 'rgba(8,4,24,0)');
      band.addColorStop(90 / SCREEN_W, 'rgba(8,4,24,0.74)');
      band.addColorStop(1 - 90 / SCREEN_W, 'rgba(8,4,24,0.74)');
      band.addColorStop(1, 'rgba(8,4,24,0)');
      ctx.fillStyle = band;
      ctx.fillRect(0, 150 - h / 2, SCREEN_W, h);
      lines.forEach((ln, i) => strokeText(ctx, ln, SCREEN_W / 2, 150 + (i - (lines.length - 1) / 2) * 30, '#f4f0ff', 'rgba(10,0,30,0.9)', 4));
    } else {
      ctx.font = `italic 700 20px ${FONT_EN}`;
      strokeText(ctx, `Ending No.${PLAYER_IDS.indexOf(this.g.charId) + 1}`, SCREEN_W / 2, 150, '#e8d8a8', 'rgba(0,0,0,0.8)', 3);
      ctx.font = `800 30px ${FONT_JP}`;
      strokeText(ctx, `「${this.data.title}」`, SCREEN_W / 2, 196, '#ffffff', 'rgba(60,20,120,0.9)', 4);
      // 「遊んでくれてありがとう」と原作の名前は、このあとのエンドロールに出す（2.16.0）
    }
    if (this.pageFrame > 30) { // 次へ進めるようになったら知らせる
      ctx.font = `12px ${FONT_JP}`;
      strokeText(ctx, Input.isTouch ? 'タップでつづける' : 'Z でつづける', SCREEN_W / 2, 460, 'rgba(230,220,255,0.9)', 'rgba(10,0,30,0.9)', 3);
      if (Math.floor(this.frame / 30) % 2 === 0) strokeText(ctx, '▼', 600, 456, '#ffe8a0', 'rgba(10,0,30,0.9)', 3);
    }
    ctx.globalAlpha = 1;
  }
}

// ------------------------------------------------------------
//  エンドロール（2.16.0。内容は js/story.js の STAFF_ROLL）
//  役目と名前が下から上へ流れ、最後に「遊んでくれてありがとう」がまん中で止まる。
//  Z（タッチ）を押しているあいだは速く流れ、X で最後まで飛ばす。止まったあとに Z でリザルトへ
// ------------------------------------------------------------
const STAFF_ROLL_SPEED = 0.6; // 1フレームに流れる量（px）

class StaffRollScene {
  constructor(g) {
    this.g = g;
    this.frame = 0;
    // 流れる行：{ y（いちばん上の行からの位置）, text, kind: 'role' | 'name' | 'note' }
    this.lines = [];
    let y = 0;
    for (const sec of STAFF_ROLL.sections) {
      this.lines.push({ y, text: sec.role, kind: 'role' });
      y += 34;
      for (const n of sec.names) { this.lines.push({ y, text: n, kind: 'name' }); y += 32; }
      if (sec.note) { this.lines.push({ y: y - 6, text: sec.note, kind: 'note' }); y += 20; }
      y += 46;
    }
    this.thanksY = y + 120;          // 「遊んでくれてありがとう」の位置
    this.scroll = 0;                  // 流れた量
    this.end = this.thanksY - SCREEN_H / 2 + SCREEN_H; // ありがとうがまん中に来るまでの量
    this.stopped = 0;                 // 止まってからのフレーム数
  }
  get done() { return this.scroll >= this.end; }
  update() {
    this.frame++;
    endingBG().update();
    if (!this.done) {
      const fast = Input.down('shot') || Input.dragging;
      this.scroll = Math.min(this.end, this.scroll + STAFF_ROLL_SPEED * (fast ? 5 : 1));
      if (Input.pressed('bomb') && this.frame > 20) this.scroll = this.end;
      return;
    }
    this.stopped++;
    if ((Input.pressed('shot') || Input.anyTap()) && this.stopped > 60) {
      Sound.se('ok');
      Game.setScene(new ResultScene(this.g, 'clear'));
    }
  }
  draw(ctx) {
    // 流れるあいだに、人里の夜が明けていく
    const k = Math.max(0, Math.min(1, (this.scroll / this.end - 0.25) / 0.7));
    endingBG().drawBetween(ctx, 'village:night', 'village:dawn', k);
    ctx.fillStyle = `rgba(4,2,16,${0.42 + 0.06 * k})`;
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const top = SCREEN_H - this.scroll; // いちばん上の行の、画面の上での位置
    for (const l of this.lines) {
      const y = top + l.y;
      if (y < -30 || y > SCREEN_H + 30) continue;
      // 画面の上下のふちでは、うすくする
      ctx.globalAlpha = Math.max(0, Math.min(1, y / 70, (SCREEN_H - 34 - y) / 60)); // 下の案内の行には重ねない
      if (l.kind === 'role') {
        ctx.font = `700 15px ${FONT_JP}`;
        strokeText(ctx, l.text, SCREEN_W / 2, y, '#ffd890', 'rgba(20,10,40,0.9)', 3);
      } else if (l.kind === 'note') {
        ctx.font = `13px ${FONT_JP}`;
        strokeText(ctx, l.text, SCREEN_W / 2, y, '#c8c0e8', 'rgba(20,10,40,0.9)', 3);
      } else {
        ctx.font = `600 22px ${FONT_JP}`;
        strokeText(ctx, l.text, SCREEN_W / 2, y, '#ffffff', 'rgba(40,20,90,0.9)', 4);
      }
    }
    ctx.globalAlpha = 1;
    const ty = top + this.thanksY;
    if (ty < SCREEN_H + 40) {
      ctx.globalAlpha = Math.max(0, Math.min(1, (SCREEN_H - ty) / 120));
      ctx.font = `800 28px ${FONT_JP}`;
      strokeText(ctx, STAFF_ROLL.thanks, SCREEN_W / 2, ty, '#ffffff', 'rgba(60,20,120,0.9)', 5);
      ctx.globalAlpha = 1;
    }
    ctx.font = `12px ${FONT_JP}`;
    const hint = (text, y) => strokeText(ctx, text, SCREEN_W / 2, y, 'rgba(230,220,255,0.95)', 'rgba(10,0,30,0.9)', 3); // ふちを付ける（エンディングの案内と同じ）
    if (this.done) {
      if (this.stopped > 60 && Math.floor(this.frame / 30) % 2 === 0) hint(Input.isTouch ? 'タップでつづける' : 'Z でつづける', 446);
    } else hint(Input.isTouch ? '押しているあいだ早送り' : 'Z：早送り　X：とばす', 466);
  }
}

// ------------------------------------------------------------
//  リザルト
// ------------------------------------------------------------
class ResultScene {
  constructor(g, kind) {
    this.g = g;
    this.kind = kind;
    this.frame = 0;
    g.saveHiScore();
    this.newRecord = !!g.newRecord;
    // 下に出す項目（2.24.0）。プラクティス（本編の面）は面の選びなおしもできる。エキストラをクリアしたときは「タイトルへ」を選んでおく
    const retry = { id: 'retry', label: 'もう一度' }, stage = { id: 'stage', label: '面を選びなおす' }, title = { id: 'title', label: 'タイトルへ' };
    this.items = kind === 'clear' ? [title] : g.practice && !g.extra ? [retry, stage, title] : [retry, title];
    this.sel = kind === 'extra' ? this.items.length - 1 : 0;
    this.rects = [];
    // クリアしたあとは、屋敷のない景色（本編は朝、エキストラは夕暮れの人里）。それ以外はメニューと同じ背景
    this.after = kind === 'clear' ? 'village:dawn' : kind === 'extra' ? 'village:dusk' : null;
    if (this.after) endingBG().show(this.after, true);
  }
  enter() { if (this.kind !== 'clear') Sound.playBgm('title'); }
  update() {
    this.frame++;
    (this.after ? endingBG() : menuBG()).update();
    if (this.frame <= 40) return; // 表を見る前の連打で始まらないように
    if (this.items.length > 1) this.sel = menuMove(this.sel, this.items.length);
    const tap = menuTapIndex(this.rects);
    if (tap >= 0) this.sel = tap;
    if (!Input.pressed('shot') && tap < 0) return;
    Sound.se('ok');
    const g = this.g;
    switch (this.items[this.sel].id) {
      case 'retry': Game.setScene(new GameScene({ ...g.opts, seed: undefined })); break; // 同じ条件で最初から（一時停止の「最初からやり直す」と同じ）
      case 'stage': Game.setScene(new StageSelectScene(g.opts.difficulty, g.charId)); break;
      default: Game.setScene(new TitleScene(g.titleItem));
    }
  }
  draw(ctx) {
    (this.after ? endingBG() : menuBG()).draw(ctx);
    ctx.fillStyle = this.after ? 'rgba(0,0,10,0.42)' : 'rgba(0,0,10,0.6)';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    const g = this.g;
    const title = { clear: 'All Clear!', extra: 'Extra Clear!', practice: 'Practice Result', gameover: 'Game Over' }[this.kind];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `italic 700 36px ${FONT_EN}`;
    strokeText(ctx, title, SCREEN_W / 2, 64, this.kind === 'gameover' ? '#ff9aa8' : '#ffe8a0', 'rgba(0,0,0,0.8)', 4);
    const rows = [
      ['キャラクター', CHARA_INFO[g.charId].name],
      ['難易度', DIFF_NAMES[DIFF]],
      ['スコア', padScore(g.score)],
      ['到達ステージ', g.stageLabel],
      ['ミス回数', String(g.misses)],
      ['ボム使用', String(g.bombsUsed)],
      ['スペルカード取得', `${g.spellsGot} / ${g.spellsSeen}`],
      ['グレイズ', String(g.graze)],
      ['コンティニュー', String(g.continues)],
    ];
    // 表の下地（雲や家並みの上でも読めるように、左右がとける帯）
    const band = ctx.createLinearGradient(110, 0, 530, 0);
    band.addColorStop(0, 'rgba(8,4,24,0)'); band.addColorStop(0.12, 'rgba(8,4,24,0.62)'); band.addColorStop(0.88, 'rgba(8,4,24,0.62)'); band.addColorStop(1, 'rgba(8,4,24,0)');
    ctx.fillStyle = band;
    ctx.fillRect(110, 102, 420, rows.length * 28 + 8);
    rows.forEach(([k, v], i) => {
      const y = 120 + i * 28;
      ctx.textAlign = 'left';
      ctx.font = `14px ${FONT_JP}`;
      ctx.fillStyle = '#d8d0ff';
      ctx.fillText(k, 170, y);
      ctx.textAlign = 'right';
      ctx.font = `700 18px ${FONT_JP}`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(v, 470, y);
    });
    ctx.textAlign = 'center';
    if (this.newRecord) { // 題と表のあいだ
      ctx.font = `800 16px ${FONT_JP}`;
      strokeText(ctx, '★ ハイスコア更新！ ★', SCREEN_W / 2, 91, '#ffe070', 'rgba(0,0,0,0.8)', 3);
    }
    this.rects = drawMenuList(ctx, this.items, this.sel, SCREEN_W / 2, 384, 30, { size: 18, align: 'center', shift: 0, hitH: 30 });
    // エキストラの解放（本編をクリアしたときだけなので、項目は「タイトルへ」1つ）。エキストラの面がまだないときは、解放したことだけを知らせる
    if (g.extraUnlockedNow) {
      ctx.textAlign = 'center';
      ctx.font = `800 18px ${FONT_JP}`;
      strokeText(ctx, EXTRA_STAGES.length ? 'エキストラステージが遊べるようになりました！' : 'エキストラステージ解放！（準備中）', SCREEN_W / 2, 384 + this.items.length * 30 + 8, '#d8b8ff', 'rgba(0,0,0,0.8)', 3);
    }
    ctx.textAlign = 'center';
    ctx.font = `12px ${FONT_JP}`;
    ctx.fillStyle = 'rgba(220,210,255,0.8)';
    ctx.fillText(Input.isTouch ? 'タップで選択' : this.items.length > 1 ? '↑↓：選択　Z：決定' : 'Z：決定', SCREEN_W / 2, 470);
  }
}
