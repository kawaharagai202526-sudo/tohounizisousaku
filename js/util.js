'use strict';
// ============================================================
//  共通定数・ユーティリティ
// ============================================================

const SCREEN_W = 640;
const SCREEN_H = 480;
const FIELD_X = 32;
const FIELD_Y = 16;
const FIELD_W = 384;
const FIELD_H = 448;
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

const FONT_JP = '"Shippori Mincho", "Yu Mincho", "YuMincho", "Hiragino Mincho ProN", "IPAMincho", "Noto Serif JP", serif';
// 数字（スコア・残り時間・ボーナスなど）。FONT_EN は小文字の高さの古い字形の数字で、0 が o、1 が ı に見えるため、数字には使わない
const FONT_NUM = FONT_JP;
const FONT_EN = '"Cormorant Garamond", "Palatino Linotype", Palatino, Georgia, serif';

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); }
function dist2(ax, ay, bx, by) { const dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; }
function angleTo(ax, ay, bx, by) { return Math.atan2(by - ay, bx - ax); }
function normAngle(a) { a %= TAU; if (a > Math.PI) a -= TAU; if (a < -Math.PI) a += TAU; return a; }

const Ease = {
  linear: t => t,
  inQuad: t => t * t,
  outQuad: t => 1 - (1 - t) * (1 - t),
  inOutQuad: t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2,
  outCubic: t => 1 - Math.pow(1 - t, 3),
  inOutSine: t => -(Math.cos(Math.PI * t) - 1) / 2,
  outBack: t => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
};

// ゲームプレイ用の乱数（シード固定可能）。演出用は Math.random を使う。
class RNG {
  constructor(seed) { this.seed(seed); }
  seed(s) { this.s = (s >>> 0) || 0x9e3779b9; }
  next() {
    let t = (this.s += 0x6d2b79f5) >>> 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}
const rng = new RNG(Date.now());
function rand(a = 1, b) { if (b === undefined) { b = a; a = 0; } return a + rng.next() * (b - a); }
function randInt(a, b) { return Math.floor(rand(a, b + 1)); }
function randSign() { return rng.next() < 0.5 ? -1 : 1; }
function pick(arr) { return arr[Math.floor(rng.next() * arr.length)]; }
function frand(a = 1, b) { if (b === undefined) { b = a; a = 0; } return a + Math.random() * (b - a); }

// ゲームの名前（タイトル画面・右のパネルのロゴ・ブラウザのタブに出る）
// index.html の <title> と README にも同じ名前が書いてあるので、変えるときはそちらも直す
const GAME_INFO = {
  title: '東方座神邸', // 2.19.0 でユーザーの指定（「東方座神鄭」の「鄭」は「邸」の変換ちがいと読んだ。2.12.0〜2.18.x は『東方奥座敷』、その前は『東方座敷幕』。保存データの頭 zashiki. と1ファイル版の名前 dist/zashiki.html はそのまま）
  subtitle: '〜 Mansion of Borrowed Rooms.',
  genre: '東方Project 二次創作弾幕シューティング',
};

// ゲームの版（package.json の version と同じにする。テストで確かめている）
const GAME_VERSION = '2.27.0';

// 難易度 0:Easy 1:Normal 2:Hard 3:Lunatic 4:Extra（エキストラステージだけの難易度。難易度選択には出ない）
let DIFF = 1;
const DIFF_NAMES = ['Easy', 'Normal', 'Hard', 'Lunatic', 'Extra'];
const DIFF_COLORS = ['#7cf29a', '#7cc8ff', '#ffb35c', '#ff6fd8', '#c99cff'];
const EXTRA_DIFF = 4;
// 難易度ごとの値。5つ目はエキストラの値で、書かなければ Lunatic と同じ
function dv(e, n, h, l, x = l) { return [e, n, h, l, x][DIFF]; }

// localStorage は使えない環境もあるので必ず try で包む
// 頭に付ける文字は 'zashiki.'（2.0.0 から。前のゲーム『東方星降夜』は 'hoshifuru.' で、記録はまざらない）
const Store = {
  prefix: 'zashiki.',
  get(key, def) {
    try {
      const v = localStorage.getItem(this.prefix + key);
      if (v === null) return def;
      const x = JSON.parse(v);
      return def == null || this.sameKind(x, def) ? x : def; // 形がちがう値（こわれた・手で直した）は、はじめの値にする
    } catch (e) { return def; }
  },
  // 数・文字・真偽・オブジェクトの形が同じか（null と配列は、オブジェクトとは別のもの）
  sameKind(x, def) { return typeof x === typeof def && x !== null && Array.isArray(x) === Array.isArray(def) && (typeof x !== 'number' || Number.isFinite(x)); },
  set(key, value) {
    try { localStorage.setItem(this.prefix + key, JSON.stringify(value)); } catch (e) { /* 保存できなくても続行 */ }
  },
  remove(key) {
    try { localStorage.removeItem(this.prefix + key); } catch (e) { /* 消せなくても続行 */ }
  },
};

// 画面に重ねて出すHTMLの部品（管理者ページ・アカウント画面で使う）
function domEl(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function domButton(cls, text, onClick) {
  const b = domEl('button', cls, text);
  b.type = 'button';
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

// 保存データの形式の版。保存データの形を変えたら数字を上げて、migrateSave に古い形からの変換を書く
// （変換しないと、前の版で遊んでいた人のスコアや設定が読めなくなる）
const SAVE_VERSION = 5;
// 前のゲーム『東方星降夜』の保存データの頭。設定（音量・残機など）だけを写し、記録は写さない・消さない
const OLD_STORE_PREFIX = 'hoshifuru.';
const SETTING_KEYS = ['bgmVol', 'seVol', 'muted', 'lives', 'lastDiff', 'lastChar'];
// 名前を変えたスペルカード（前の名前 → 新しい名前）。取得履歴を写すのに使う
const SPELL_RENAMES = {
  'ラストスペル「金神七殺」': '神罰「七殺」',
  '耐久スペル「四方塞がり」': '末符「四方塞がり」',
  'ラストスペル「座敷童子のいる家」': '家符「座敷童子のいる家」',
  '瓦符「鬼瓦の睨み」': '瓦符「鬼の視線」', // 2.14.0（保存データの形式 5）
};
function migrateSave() {
  const from = Store.get('saveVersion', 0);
  if (from >= SAVE_VERSION) return;
  // 2：アカウントとランキングをなくしたので、その記録を消す
  if (from < 2) for (const k of ['accounts', 'currentUser', 'onlineSession', 'onlineMe', 'onlinePlayers']) Store.remove(k);
  // 3：『東方座敷幕』として別に保存するようになった。はじめて遊ぶときは、前のゲームの設定だけを写す
  if (from < 3) {
    for (const k of SETTING_KEYS) {
      try {
        const v = localStorage.getItem(OLD_STORE_PREFIX + k);
        if (v !== null && localStorage.getItem(Store.prefix + k) === null) localStorage.setItem(Store.prefix + k, v);
      } catch (e) { /* 読めなくても続行 */ }
    }
  }
  // 4・5：スペルカードの名前を変えたので、取得履歴（spells。'難易度:自機:スペル名'）を新しい名前に写す（2.12.0・2.14.0）
  if (from < 5) {
    const spells = Store.get('spells', null);
    if (spells && typeof spells === 'object') {
      for (const k of Object.keys(spells)) {
        const i = k.indexOf(':', k.indexOf(':') + 1);
        const to = SPELL_RENAMES[k.slice(i + 1)];
        if (i < 0 || !to) continue;
        const nk = k.slice(0, i + 1) + to;
        const a = spells[k] || {}, b = spells[nk] || {};
        spells[nk] = { got: (a.got || 0) + (b.got || 0), tried: (a.tried || 0) + (b.tried || 0) };
        delete spells[k];
      }
      Store.set('spells', spells);
    }
  }
  Store.set('saveVersion', SAVE_VERSION);
}
migrateSave();

function padScore(n, len = 9) {
  const s = String(Math.floor(n));
  return s.length >= len ? s : '0'.repeat(len - s.length) + s;
}

// 行頭に来てはいけない文字（禁則処理）
const NO_LINE_START = '、。，．・：；？！ー）」』】〕〉》ぁぃぅぇぉっゃゅょァィゥェォッャュョ…‥,.!?)]}';

// 日本語テキストを幅で折り返す（1文字単位）
function wrapText(ctx, text, maxW) {
  const lines = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const ch of para) {
      if (ctx.measureText(line + ch).width > maxW && line && !NO_LINE_START.includes(ch)) {
        lines.push(line);
        line = ch;
      } else {
        line += ch;
      }
    }
    lines.push(line);
  }
  return lines;
}

// 長い行を、文の切れ目（、。……）で折り返す。幅の 45% より後ろに切れ目がなければ、言葉の切れ目で折り返す（wrapPhrase）
function wrapSentence(ctx, text, maxW) {
  const out = [];
  for (let s of text.split('\n')) {
    while (wrapText(ctx, s, maxW).length > 1) {
      let cut = 0;
      for (let i = 1; i < s.length; i++) {
        const w = ctx.measureText(s.slice(0, i)).width;
        if (w > maxW) break;
        if (w > maxW * 0.45 && '、。…'.includes(s[i - 1]) && !NO_LINE_START.includes(s[i])) cut = i;
      }
      if (!cut) cut = wrapPhrase(ctx, s, maxW)[0].length;
      out.push(s.slice(0, cut));
      s = s.slice(cut);
    }
    out.push(s);
  }
  return out;
}

// 会話などの文を、言葉の切れ目で折り返す（「邪魔す／るなんて」のように語の途中で切らない。2.26.0）。
// ブラウザの語の区切り（Intl.Segmenter）を使い、ひらがなだけの語（助詞・語尾など）と行頭に来ない記号は、前の語につなげる。
// 切れ目は行の 55% より後ろを使う。そこになければ、残りが1行に収まる場合に限り、30% より後ろの切れ目を使う（行の数は増えない）。
// どちらもないときや、Intl.Segmenter がない古いブラウザでは、文字の単位で折り返す（wrapText）
const WORD_SEG = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;
const WORD_KEEP = ['付喪神', '人里', '座敷様', '座敷わらし', '受け止め', '上がり込', 'かわりない', '家守', '滑沢', '栂尾', '家鳴', '凶方']; // ブラウザが途中で区切ってしまう語
function phraseCuts(s) {
  const cuts = [];
  if (!WORD_SEG) return cuts;
  const inWord = i => WORD_KEEP.some(w => { for (let a = s.indexOf(w); a >= 0; a = s.indexOf(w, a + 1)) if (i > a && i < a + w.length) return true; return false; });
  let prev = '';
  for (const { segment, index } of WORD_SEG.segment(s)) {
    // 前が句読点・閉じかっこ・空白なら、ひらがなの語の前でも切ってよい
    const open = /[、。！？!?…」』）・\s]$/.test(prev), glue = /^[ぁ-んー]+$/.test(segment) || NO_LINE_START.includes(segment[0]) || /^[、。！？!?….」』）・\s]/.test(segment);
    if (index && !/[「『（]$/.test(prev) && (!glue || (open && !NO_LINE_START.includes(segment[0]) && /^[ぁ-ん]/.test(segment))) && !inWord(index)) cuts.push(index);
    prev = segment;
  }
  return cuts;
}
function wrapPhrase(ctx, text, maxW) {
  const out = [];
  for (let s of text.split('\n')) {
    while (wrapText(ctx, s, maxW).length > 1) {
      let cut = 0, early = 0;
      for (const i of phraseCuts(s)) {
        const w = ctx.measureText(s.slice(0, i)).width;
        if (w > maxW) break;
        if (w > maxW * 0.55) cut = i;
        else if (w > maxW * 0.3) early = i;
      }
      // 後ろのほうに切れ目がないときは、残りが1行に収まるなら、前のほうの切れ目で折る（行の数は増えない）
      if (!cut && early && wrapText(ctx, s.slice(early), maxW).length === 1) cut = early;
      if (!cut) cut = wrapText(ctx, s, maxW)[0].length;
      out.push(s.slice(0, cut));
      s = s.slice(cut);
    }
    out.push(s);
  }
  return out;
}

// 縁取り付きテキスト
// maxW：この幅より長いときは横にちぢめる（なければそのまま）
function strokeText(ctx, text, x, y, fill = '#fff', stroke = 'rgba(0,0,0,0.85)', lw = 3, maxW) {
  ctx.lineJoin = 'round';
  ctx.lineWidth = lw;
  ctx.strokeStyle = stroke;
  if (maxW) { ctx.strokeText(text, x, y, maxW); ctx.fillStyle = fill; ctx.fillText(text, x, y, maxW); return; }
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

// ============================================================
//  コルーチン（ジェネレータ）によるタスク実行
//  yield      → 1フレーム待つ
//  yield n    → nフレーム待つ
// ============================================================
class TaskRunner {
  constructor() { this.tasks = []; }
  add(gen) {
    const t = { gen, wait: 0, done: false };
    this.tasks.push(t);
    return t;
  }
  clear() { for (const t of this.tasks) t.done = true; this.tasks.length = 0; }
  get empty() { return this.tasks.length === 0; }
  update() {
    const n = this.tasks.length;
    for (let i = 0; i < n; i++) {
      const t = this.tasks[i];
      if (!t || t.done) continue;
      if (t.wait > 0) { t.wait--; continue; }
      const r = t.gen.next();
      if (r.done) t.done = true;
      else t.wait = (typeof r.value === 'number' ? Math.max(1, r.value) : 1) - 1;
    }
    if (this.tasks.some(t => t.done)) this.tasks = this.tasks.filter(t => !t.done);
  }
}

function* waitUntil(cond, timeout = Infinity) {
  let f = 0;
  while (!cond() && f < timeout) { f++; yield; }
}
