'use strict';
// ============================================================
//  ゲーム本編シーン
// ============================================================

// 本編の面（js/stage1.js〜 が STAGES.push で1面ずつ足す）
const STAGES = [];
// 本編の面の数。STAGES にまだ書いていない面は「準備中」になり、いまある最後の面をクリアするとエンディングになる
const MAIN_STAGE_COUNT = 6;
// エキストラステージ。本編の面と同じ形で EXTRA_STAGES.push({ ... }) と書く（js/extra.js。2.8.0 で金神の面を作った）。
// 難易度は Extra（EXTRA_DIFF）で、コンティニューはできない
const EXTRA_STAGES = [];
// エキストラステージが遊べるようになる条件
//   open：はじめから遊べる（2.19.0 でユーザーの指定「ノーマルクリアしなくても、ＥＸに挑戦できるようにする」）。
//         false にすると、下の条件で本編の最後の面（MAIN_STAGE_COUNT 面）をクリアしたときに解放する（2.18.x まで）
//   minDiff：この難易度以上（1 = Normal）  noContinue：コンティニューしていない
//   練習（プラクティス）や管理者ページのキーを使ったプレイでは解放しない
const EXTRA_UNLOCK = { open: true, minDiff: 1, noContinue: true };
const EXTEND_POINTS = [50, 125, 250, 400, 600];
// lives：初期残機  bulletSprites：弾の見た目をスプライト（img/bullets.png）にするか（試験用。2.19.0）
const Settings = { lives: clamp(Math.round(Store.get('lives', 3)), 0, 5), bulletSprites: Store.get('bulletSprites', false) };
const PRACTICE_POWER = [100, 250, 400, 400, 400, 400]; // プラクティス開始時の霊力（面ごと）
const EXTRA_POWER = 400;                               // エキストラステージ開始時の霊力
const REVENGE_KINDS = new Set(['fairy', 'foot', 'kedama', 'hand', 'handEye', 'bug', 'bigfairy']);
const HISCORE_START = 1000000;                         // 記録がないときに出しておくハイスコア
const RESUME_WAIT = 45;                                // 一時停止から戻るとき、動き出すまでのフレーム数
const MSG_FADE = 20;                                   // 画面のまん中の文字が消えるまでのフレーム数
const MAX_CONTINUES = 3;                               // コンティニューできる回数（2.14.0 でユーザーの指定「上限は３回」）

// ------------------------------------------------------------
//  ちょこっとプレイ（2.22.0 でユーザーの指定。時短で遊びたい人向け。タイトルの「プラクティス」の下）
//  本編（1〜6面）を、すべての難易度で遊べる。道中は中ボス以外の時間を 1/3 にし、会話はすべて飛ばし、
//  ボス戦は下の攻撃を省く。ハイスコアは残さない（ふつうのプレイと比べられないため。Claude の判断）
// ------------------------------------------------------------
// 道中：面の台本（js/stage1.js〜stage6.js の script）が g.roadShow = true にしてから false にするまでの波だけを遊び、ほかは敵や弾を出さずに飛ばす（2.27.0）。
// 中ボスがいるあいだは飛ばさない。印を置く波は、道中の長さがふつうの 1/3 くらいになるように選んである（長さと敵の数は、テストで確かめている）
const CHOKOTTO_SKIP_MAX = 4000; // 飛ばすとき、1フレームのうちに進める台本の長さの上限
// ボス戦で省く攻撃（ユーザーの指定。Normal を基準に数える：{ non: n } は Normal で n 回目の通常弾幕、{ spell: '名前' } はスペルカード）。
// Hard・Lunatic だけの攻撃は省かない。エキストラは省かない（指定がないため）
const CHOKOTTO_CUT = {
  nokiba: [{ spell: '鬼の視線' }, { non: 2 }],
  kuraishiro: [{ non: 2 }, { spell: '湧き放題の天井裏' }], // ユーザーの文では「沸き放題」
  namesawa: [{ non: 2 }, { spell: '勝手口からお暇' }],
  toganoo: [{ non: 2 }, { spell: '玄関から入れ' }, { non: 3 }, { spell: '大黒柱の屋台骨' }],
  yanari: [{ non: 2 }, { spell: '崩れる廊下の時間稼ぎ' }, { non: 3 }],
  zashiki: [{ non: 3 }, { spell: '座敷わらしの足音' }, { non: 4 }, { spell: '去りゆく家の没落' }],
};
// ボスの攻撃の一覧（phases）から、ちょこっとプレイで省く攻撃を選ぶ（攻撃そのものの集まりを返す）
function chokottoCut(id, phases) {
  const out = new Set();
  const normal = phases.filter(ph => 1 >= (ph.minDiff || 0));
  const nons = normal.filter(ph => ph.type === 'non');
  for (const c of CHOKOTTO_CUT[id] || []) {
    const ph = c.non ? nons[c.non - 1] : normal.find(x => x.type === 'spell' && x.name && x.name.includes(c.spell));
    if (ph) out.add(ph);
  }
  return out;
}
// 道中の台本（ジェネレータ）を、ちょこっとプレイの長さで進める。
// 台本が g.tasks に足す小さな台本（ザコの大群・降ってくる瓦など）も、sub に分けて同じ時間で進める。2.26.x まではそのままだったので、
// 飛ばしているあいだに始まった大群が飛ばされず、次の遊ぶところにまとめて出ていた（4面では本編の 6 倍の敵。2.27.0 で直した）
function* chokottoRoad(g, gen) {
  const sub = new TaskRunner();
  // run のあいだに台本が足した小さな台本を、sub に入れる
  const inRoad = run => { const main = g.tasks; g.tasks = sub; g.roadScript = true; try { return run(); } finally { g.tasks = main; g.roadScript = false; } };
  let pending = 0; // いまの待ちの残り
  // 台本を1フレーム進める。終わったら false
  const tick = () => {
    if (pending <= 0) {
      const r = inRoad(() => gen.next());
      if (r.done) return false;
      pending = typeof r.value === 'number' ? Math.max(1, r.value) : 1;
    }
    pending--;
    inRoad(() => sub.update());
    return true;
  };
  g.roadShow = false;
  try {
    for (;;) {
      if (!g.roadPlaying()) {
        // 飛ばす：敵・弾・レーザーを出さずに（g.roadSkip）、台本だけを1フレームのうちに進める
        for (let n = 0; n < CHOKOTTO_SKIP_MAX && !g.roadPlaying(); n++) if (!tick()) return;
      } else if (!tick()) return;
      yield;
    }
  } finally { g.tasks.tasks.push(...sub.tasks); } // 道中が終わっても、残った小さな台本は最後まで動かす
}

// ボスの体力の倍率（2.12.0 でユーザーの指定「全体の体力を１０％減らす（特にスペカ中）」。通常攻撃は 10%、スペルカードは 20% 減らした）
const BOSS_HP_SCALE = { non: 0.9, spell: 0.8 };

// スペルカード取得履歴。帳面（book）は2つ：'spells'＝本編・プラクティスなど、'spellsPractice'＝スペルカード練習（2.25.0）。
// 練習で、本編の「History」の数字が増えないように分けてある。スペルカードの名前を変えるときは、両方を書きかえること（js/util.js の migrateSave）
const SpellHistory = {
  data: { spells: Store.get('spells', {}), spellsPractice: Store.get('spellsPractice', {}) },
  key(name, diff = DIFF, charId = G.charId) { return `${diff}:${charId}:${name}`; },
  // 1枚ぶんの記録。形がおかしいとき（こわれた保存データ）は 0 回から数える
  get(name, book = 'spells', diff, charId) {
    const d = this.data[book][this.key(name, diff, charId)], n = v => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
    return { got: n(d && d.got), tried: n(d && d.tried) };
  },
  bump(name, field, book = 'spells') {
    const d = this.get(name, book);
    d[field]++;
    this.data[book][this.key(name)] = d;
    Store.set(book, this.data[book]);
  },
  // その難易度で、会ったことがあるか（どちらの自機でもよい。スペルカード練習で選べるのは、会ったカードだけ）
  met(name, diff) { return PLAYER_IDS.some(id => this.get(name, 'spells', diff, id).tried > 0); },
};

let G = null;

// 本編とエキストラの、いま遊べるすべての面（管理者ページ・ボスの攻撃を試す機能・テストが使う）
//   { st: 面のデータ, i: その一覧での番号, extra: エキストラか, label: 'Stage 1' / 'Extra Stage', short: '1面' / 'Extra' }
function allStages() {
  return [
    ...STAGES.map((st, i) => ({ st, i, extra: false, label: `Stage ${i + 1}`, short: `${i + 1}面` })),
    ...EXTRA_STAGES.map((st, i) => ({ st, i, extra: true, label: 'Extra Stage', short: 'Extra' })),
  ];
}
// エキストラステージを遊べるか（はじめから遊べるか、解放ずみか管理者ページのキー「E」で、面のデータもある）
function extraPlayable() { return EXTRA_STAGES.length > 0 && (EXTRA_UNLOCK.open || Store.get('extraUnlocked', false) || !!Cheats.on.extraOpen); }

// スペルカード練習の一覧（2.25.0）。面ごとのタブ：{ label, diff, cards: [{ name, boss, mid, survival, opts }] }
//   opts：GameScene に渡す面とカードの番号。phase は「その難易度で出る攻撃だけを数えた番号」（fight と同じ数えかた。スペルカードでない攻撃も数える）
//   エキストラは枚数が多いので、SPELL_TAB_ROWS 枚までに収まるように分ける
const SPELL_TAB_ROWS = 8;
function spellPracticeTabs(diff) {
  const tabs = [];
  for (const { st, i, extra } of allStages()) {
    if (extra && !extraPlayable()) continue;
    const d = extra ? EXTRA_DIFF : diff, cards = [];
    for (const b of st.bosses || []) {
      b.phases.filter(ph => d >= (ph.minDiff || 0)).forEach((ph, k) => {
        if (ph.type !== 'spell') return;
        cards.push({ name: ph.name, boss: b.id, mid: !!b.mid, survival: !!ph.survival, opts: { stage: i, extra, bossTest: { id: b.id, phase: k + 1, only: true } } });
      });
    }
    const parts = Math.ceil(cards.length / SPELL_TAB_ROWS), n = Math.ceil(cards.length / parts);
    for (let p = 0; p < parts; p++) {
      tabs.push({ label: extra ? `EX${parts > 1 ? ` ${p + 1}` : ''}` : `${i + 1}面`, diff: d, cards: cards.slice(p * n, (p + 1) * n) });
    }
  }
  return tabs;
}

// 開発用：ボスの攻撃をすぐ試す（プラクティス扱いなので記録されない）
//   startBossTest({ boss: 'toganoo', phase: 3, diff: 3, char: 'marisa', only: true })
//   boss: ボスのID（STAGES・EXTRA_STAGES の bosses）。省略すると stage（1〜、'extra' でエキストラ）の面のボス
//   phase: 何番目の攻撃から始めるか（1〜。その難易度で出る攻撃だけを数える）  only: その攻撃だけで終わる
//   URL に ?boss=toganoo&phase=3&diff=3&char=marisa&only=1 を付けて開いても同じ（js/main.js）
//   エキストラの面がまだないのに stage: 'extra' を指定したときは何もしない（false を返す）
function startBossTest(o = {}) {
  const hasBoss = st => (st.bosses || []).some(b => b.id === o.boss);
  const extra = o.stage === 'extra' || (!o.stage && !STAGES.some(hasBoss) && EXTRA_STAGES.some(hasBoss));
  const list = extra ? EXTRA_STAGES : STAGES;
  let stage = extra ? Math.max(0, list.findIndex(hasBoss)) : o.stage ? o.stage - 1 : list.findIndex(hasBoss);
  if (!list[stage]) stage = 0;
  if (!list[stage]) return false;
  const bosses = list[stage].bosses;
  const meta = bosses.find(b => b.id === o.boss) || bosses.filter(b => !b.mid).pop();
  Game.setScene(new GameScene({
    difficulty: extra ? EXTRA_DIFF : clamp(Number.isFinite(o.diff) ? o.diff : 1, 0, 3),
    character: PLAYER_TYPES[o.char] ? o.char : PLAYER_IDS[0],
    stage,
    extra,
    practice: true,
    bossTest: { id: meta.id, phase: Math.max(1, o.phase || 1), only: !!o.only },
  }));
  return true;
}

class GameScene {
  constructor(opts) {
    G = this;
    DIFF = opts.difficulty;
    rng.seed(opts.seed ?? Date.now());
    this.opts = opts;
    this.charId = opts.character;
    this.practice = !!opts.practice;
    this.spellPractice = !!opts.spellPractice; // スペルカード練習（2.25.0。1枚だけ・残機 0・ボムなし。practice も true）
    this.practiceEnd = null;                   // スペルカード練習が終わったときの項目
    this.chokotto = !!opts.chokotto;           // ちょこっとプレイ（2.22.0）
    this.roadScript = false;                   // ちょこっとプレイで、道中の台本（と台本が足した小さな台本）を進めているあいだ
    this.roadShow = false;                     // ちょこっとプレイでも遊ぶ波（面の台本が印を付ける。ほかのモードでは見ない）
    this.extra = !!opts.extra;                // エキストラステージ
    this.stages = this.extra ? EXTRA_STAGES : STAGES;
    this.extraUnlockedNow = false;            // このプレイでエキストラステージが遊べるようになったか
    this.score = 0;
    this.hiKey = `hi_${DIFF}_${this.charId}`;
    this.hiScore = Math.max(Store.get(this.hiKey, 0), HISCORE_START);
    this.initialLives = this.spellPractice ? 0 : Settings.lives;
    this.lives = this.initialLives;
    this.bombs = this.spellPractice ? 0 : 3;
    const startStage = opts.stage || 0;
    this.power = this.extra || this.spellPractice ? EXTRA_POWER : this.practice ? PRACTICE_POWER[startStage] : 100;
    this.graze = 0;
    this.pointItems = 0;
    this.extendIdx = 0;
    this.continues = 0;
    this.misses = 0;
    this.bombsUsed = 0;
    this.spellsGot = 0;
    this.spellsSeen = 0;
    this.player = new Player(this.charId);
    this.pendingStage = null;
    this.paused = false;
    this.pauseSel = 0;
    this.continueMenu = null;
    this.frame = 0;
    this.messages = [];
    this.cheat = false;                       // テスト用の無敵
    this.usedKeys = Cheats.anyOn();           // 管理者ページのキーを使ったか
    this.resumeWait = 0;                      // 一時停止から戻って、動き出すまでの残りフレーム
    this.hiscoreSaved = null;                 // ハイスコアを更新したか（終わったときに決まる）
    this.kanaSeen = new Set();                // 会話で読み仮名を出したキャラクターの名前（読み仮名は登場したときだけ出す）
    // 描画が update より先に呼ばれても大丈夫なように、ここでステージを組み立てる
    this.startStage(startStage);
  }

  // 進んでいないあいだ（一時停止・コンティニュー・スペルカード練習が終わった画面）。画面の揺れも止める
  get halted() { return this.paused || !!this.continueMenu || !!this.practiceEnd; }

  // ちょこっとプレイで道中を飛ばしているところ（敵・弾・レーザーを出さない）。出すか出さないかは、出すそのときの印で決める
  // （先に決めておくと、印を付けたのと同じコマに出る波の最初の敵が消え、印を外したのと同じコマの敵が残る。2.27.0）
  get roadSkip() { return this.roadScript && !this.roadPlaying(); }
  // ちょこっとプレイで飛ばさずに遊ぶところ：印の波（roadShow）・中ボス（1面の Easy/Normal はザコのしくみ）・会話
  roadPlaying() { return this.roadShow || !!this.boss || !!this.dialogue || this.enemies.some(e => e.midboss); }

  // タイトルへ戻るときに選んでおく項目（遊んだ種類）
  get titleItem() { return this.spellPractice ? 'practice' : this.extra ? 'extra' : this.chokotto ? 'chokotto' : this.practice ? 'practice' : 'start'; }

  enter() { Input.setTouchButtons(touchButtons()); }
  exit() { Input.setTouchButtons([]); }

  resetStageState() {
    this.bullets = new BulletManager();
    this.lasers = [];
    this.enemies = [];
    this.shots = [];
    this.items = [];
    Fx.reset();
    this.boss = null;
    this.bossPhases = null;
    this.bossPhaseIdx = 0;
    this.bossDying = false;                   // 撃破の前ぶれのあいだ（自機は被弾しない）
    this.dialogue = null;
    this.cutin = null;
    this.kyou = null;                         // エキストラの凶方（js/extra.js の setKyou）
    this.holdFire = false;                    // 演出のあいだ自機の弾を止める（canShoot）
    this.spell = null;
    this.spellFailed = false;
    this.spellBonus = 0;
    this.spellBgKind = null;
    this.spellBgAlpha = 0;
    this.lastSpellBg = null;
    this.stageTitle = null;
    this.bossTitle = null;
    this.bgmTitle = null;
    this.bombName = null;
    this.clearInfo = null;
    this.shake = 0;
    this.tilt = 0;                            // 床が傾くスペルで背景を傾ける角度（ラジアン）
    this.flash = null;
    this.tasks = new TaskRunner();
  }

  // 面の番号（スコアのボーナスに使う。エキストラは本編の最後の面の次）と、画面に出す名前
  get stageNo() { return this.extra ? MAIN_STAGE_COUNT + 1 : this.stageIndex + 1; }
  get stageLabel() { return this.extra ? 'Extra Stage' : `Stage ${this.stageIndex + 1}`; }

  startStage(i) {
    this.stageIndex = i;
    this.stage = this.stages[i];
    this.resetStageState();
    this.bg = new this.stage.bg();
    this.stageFrame = 0;
    this.player.x = FIELD_W / 2;
    this.player.y = FIELD_H - 48;
    this.player.invuln = Math.max(this.player.invuln, 60);
    this.tasks.add(this.stageFlow());
  }

  *stageFlow() {
    if (this.spellPractice) { yield* this.spellPracticeFlow(this.opts.bossTest); return; }
    // 曲は難易度で変わることがある（SONGS の byDiff）
    const bgm = songForDiff(this.stage.bgm);
    Sound.playBgm(bgm);
    // 音声ファイルのボス曲は、デコードに少し時間がかかるので先に用意しておく
    for (const b of this.stage.bosses || []) if (b.bgm) Sound.prefetch(songForDiff(b.bgm));
    this.showBgmTitle(bgm);
    this.stageTitle = { frame: 0 };
    if (this.opts.bossTest) { yield* this.bossTestFlow(this.opts.bossTest); return; }
    if (Cheats.on.bossOnly) yield 150;
    else {
      this.inRoad = true;
      // ちょこっとプレイは、道中の中ボス以外の時間を 1/3 にする
      yield* (this.chokotto ? chokottoRoad(this, this.stage.script(this)) : this.stage.script(this));
    }
    this.inRoad = false;
    yield* this.stage.boss(this);
    yield* this.stageClear();
  }

  // ボスの攻撃を試すとき（startBossTest）の流れ：会話なしで、すぐ指定のボスと戦う
  *bossTestFlow(bt) {
    const meta = this.stage.bosses.find(b => b.id === bt.id);
    if (meta.bgm) { const bgm = songForDiff(meta.bgm); Sound.playBgm(bgm); this.showBgmTitle(bgm); }
    yield 30;
    const boss = this.spawnStageBoss(meta.id, { x: FIELD_W / 2, y: -50 });
    yield* boss.moveTo(FIELD_W / 2, 100, 40);
    yield* this.fight(boss, meta.phases);
    yield* this.bossDown(boss);
    yield 60;
    this.finish('practice');
  }

  // スペルカード練習の流れ：会話も面の名前も出さず、選んだ1枚だけと戦って、終わったら項目を出す
  *spellPracticeFlow(bt) {
    const meta = this.stage.bosses.find(b => b.id === bt.id);
    this.practiceCard = meta.phases.filter(ph => DIFF >= (ph.minDiff || 0))[bt.phase - 1].name;
    // ボスの曲（中ボスは面の曲）。「もう一度」のときは同じ曲なので、頭に戻らずそのまま続く（Sound.playBgm）
    Sound.playBgm(songForDiff(meta.bgm || this.stage.bgm));
    yield 15;
    const boss = this.spawnStageBoss(meta.id, { x: FIELD_W / 2, y: -50 });
    yield* boss.moveTo(FIELD_W / 2, 100, 30);
    yield* this.fight(boss, meta.phases);
    this.kyou = null; // 取得のあとに、祟りの弾で被弾しないように
    yield 50; // 「Get Spell Card Bonus!!」を見せてから
    this.endSpellPractice();
  }

  // キー「V」を入れたとき：道中（中ボスを含む）を打ち切ってボス戦へ
  skipToBoss() {
    if (!this.inRoad) return;
    this.inRoad = false;
    this.tasks.clear();
    this.enemies = [];
    this.bullets.cancelAll(true);
    this.clearLasers();
    this.boss = null;
    this.bossPhases = null;
    this.spell = null;
    this.spellBgKind = null;
    this.cutin = null;
    this.dialogue = null;
    const g = this;
    this.tasks.add((function* () {
      yield 60;
      yield* g.stage.boss(g);
      yield* g.stageClear();
    })());
  }

  *stageClear() {
    this.clearLasers();
    this.bullets.cancelAll(true);
    for (const it of this.items) it.auto = true;
    yield 60;
    for (const m of this.messages) m.frame = Math.max(m.frame, m.life - MSG_FADE); // 「Stage Clear!!」と重ならないように
    const bonus = this.stageNo * 1000000 + this.power * 1000 + this.graze * 500;
    this.score += bonus;
    this.clearInfo = { bonus, frame: 0 };
    Sound.se('bonus');
    yield 240;
    this.clearInfo = null;
    if (this.practice) this.finish('practice');
    else if (this.stageIndex < this.stages.length - 1) this.pendingStage = this.stageIndex + 1;
    else if (this.extra) this.finish('extra');
    else {
      this.unlockExtra();
      this.finish('clear');
    }
  }

  // kind：'clear'（本編クリア → エンディング）/ 'extra'（エキストラクリア）/ 'gameover' / 'practice'
  finish(kind) {
    this.saveHiScore();
    Sound.stopBgm(1.5);
    if (kind === 'clear') Game.setScene(new EndingScene(this));
    else Game.setScene(new ResultScene(this, kind));
  }

  // 本編をクリアしたとき：条件（EXTRA_UNLOCK）を満たしていれば、エキストラステージを遊べるようにする。
  // 本編の面が MAIN_STAGE_COUNT 面そろうまでは、最後までクリアしても解放しない
  unlockExtra() {
    if (EXTRA_UNLOCK.open) return false; // はじめから遊べるので、解放の知らせは出さない
    const ok = !this.extra && !this.practice && !this.chokotto && !this.cheat && !this.usedKeys
      && this.stageIndex + 1 >= MAIN_STAGE_COUNT
      && DIFF >= EXTRA_UNLOCK.minDiff
      && !(EXTRA_UNLOCK.noContinue && this.continues > 0);
    if (!ok) return false;
    this.extraUnlockedNow = !Store.get('extraUnlocked', false);
    Store.set('extraUnlocked', true);
    return true;
  }

  // ハイスコアに残るプレイか（キーを使ったプレイ・コンティニューしたプレイ・プラクティス・ちょこっとプレイは残らない）
  get countsForRecord() { return !this.practice && !this.chokotto && !this.cheat && !this.usedKeys && this.continues === 0; }
  // ハイスコアを保存する（残らないプレイでは保存しない）。更新したら true
  // newRecord：画面に出ていたハイスコア（記録がないときは HISCORE_START）をこえたか。「ハイスコア更新！」はこのときだけ出す
  saveHiScore() {
    if (this.hiscoreSaved !== null) return this.hiscoreSaved;
    const prev = Store.get(this.hiKey, 0);
    const ok = this.countsForRecord && this.score > 0 && this.score >= prev;
    if (ok) Store.set(this.hiKey, Math.floor(this.score));
    this.hiscoreSaved = ok;
    this.newRecord = ok && this.score > Math.max(prev, HISCORE_START);
    return ok;
  }

  // ---------------- 更新 ----------------
  update() {
    if (this.pendingStage !== null) {
      const i = this.pendingStage;
      this.pendingStage = null;
      this.startStage(i);
    }
    Cheats.apply(this);
    if (this.practiceEnd) { this.updatePracticeEnd(); return; }
    if (this.continueMenu) { this.updateContinue(); return; }
    if (this.paused) { this.updatePause(); return; }
    if (Input.pressed('pause') || (Input.isTouch && document.hidden)) { this.openPause(); return; }
    // 一時停止から戻ったすぐは、少しだけ止まったまま待つ（弾の中へいきなり戻らないように）。ボムを押したら、待たずに動き出す
    if (this.resumeWait > 0) {
      this.resumeWait--;
      Input.dropMove(); // 待つあいだになぞったぶんで、自機が飛ばないように
      if (!Input.pressed('bomb')) return;
      this.resumeWait = 0;
    }

    this.frame++;
    this.stageFrame++;
    this.tasks.update();
    if (this.dialogue) this.dialogue.update();
    this.player.update(this);
    if (this.continueMenu || this.practiceEnd) return;
    if (this.kyou) updateKyou(this); // エキストラの方違え（js/extra.js）

    // 自機ショット
    const boss = this.boss;
    for (const s of this.shots) {
      s.update();
      if (!s.alive) continue;
      for (const e of this.enemies) {
        if (!e.alive || e.untouchable || e.y < -6) continue;
        const r = e.r + s.r;
        if (dist2(s.x, s.y, e.x, e.y) < r * r) {
          this.damageEnemy(e, s.dmg);
          s.alive = false;
          if (s.kind === 'missile') Fx.explosion(s.x, s.y, 'rgba(120,255,150,0.6)', 0.6);
          else Fx.hit(s.x, s.y, PSHOT_ART[s.kind].hit);
          break;
        }
      }
      if (s.alive && boss && boss.alive && !boss.untouchable) {
        const r = boss.r + s.r;
        if (dist2(s.x, s.y, boss.x, boss.y) < r * r) {
          this.damageEnemy(boss, s.dmg);
          s.alive = false;
          if (s.kind === 'missile') Fx.explosion(s.x, s.y, 'rgba(120,255,150,0.6)', 0.6);
          else Fx.hit(s.x, s.y, PSHOT_ART[s.kind].hit);
        }
      }
    }
    this.shots = this.shots.filter(s => s.alive);

    for (const e of this.enemies) if (e.alive) e.update();
    this.enemies = this.enemies.filter(e => e.alive);
    if (this.boss) this.boss.update();
    this.bullets.update();
    for (const l of this.lasers) l.update();
    this.lasers = this.lasers.filter(l => l.alive);
    this.checkPlayerCollision();
    for (const it of this.items) if (it.alive) it.update(this.player);
    this.items = this.items.filter(it => it.alive);
    Fx.update();
    this.bg.update();

    // 演出タイマー
    const target = this.spellBgKind ? 1 : 0;
    this.spellBgAlpha = clamp(this.spellBgAlpha + (target ? 0.03 : -0.03), 0, 1);
    if (this.spellBgKind) this.lastSpellBg = this.spellBgKind;
    // 会話のあいだに出た文字は、会話が終わってから出す（立ち絵に重ねない）。消えかけの文字だけ、そのまま消す
    for (const m of this.messages) if (!this.dialogue || m.frame >= m.life - MSG_FADE) m.frame++;
    this.messages = this.messages.filter(m => m.frame < m.life);
    if (this.stageTitle) this.stageTitle.frame++;
    if (this.bossTitle) this.bossTitle.frame++;
    if (this.bgmTitle) this.bgmTitle.frame++;
    if (this.bombName) this.bombName.frame++;
    if (this.clearInfo) this.clearInfo.frame++;
    if (this.spell) {
      this.spell.frame++;
      // ボスや自機と本当に重なるあいだは、スペル名をなめらかに薄くする（重なりは描画で調べて sp.covered に入れる）
      this.spell.cover += (this.spell.covered - this.spell.cover) * 0.12;
    }
    if (this.boss) { // 体力ゲージ：減ったぶんは赤く残ってから追いつく
      const b = this.boss, kk = bossHpRate(b);
      b.hpShow = b.hpShow >= kk ? b.hpShow + (kk - b.hpShow) * 0.05 : kk;
    }
    if (this.cutin && ++this.cutin.frame > 90) this.cutin = null;
    if (this.shake > 0) this.shake--;
    if (this.flash && (this.flash.a -= 0.03) <= 0) this.flash = null;
    // 記録に残らないプレイ（プラクティス・ちょこっとプレイ・コンティニューのあとなど）では、記録の数を動かさない
    if (this.countsForRecord && this.score > this.hiScore) this.hiScore = this.score;
  }

  // 撃てるか（ボムも）。会話のあいだと、演出のために止めているあいだ（holdFire。エキストラで金神の弾が栂尾を撃ち落とすところ）は撃てない
  canShoot() { return !this.dialogue && !this.holdFire; }

  checkPlayerCollision() {
    const p = this.player;
    if (p.state !== 'normal') return;
    const canHit = p.invuln === 0 && !this.bossDying && !this.cheat && !Cheats.on.invincible; // キー「Y」：無敵（被弾しない）
    const canGraze = p.invuln === 0;
    const hr = p.hitR;
    for (const b of this.bullets.list) {
      if (!b.alive || b.delay > 0) continue;
      const dx = b.x - p.x, dy = b.y - p.y;
      const d2 = dx * dx + dy * dy;
      const gr = p.grazeR + b.hitR;
      if (d2 > gr * gr) continue;
      const r = hr + b.hitR;
      if (d2 < r * r) {
        if (canHit) { p.hit(this); return; }
      } else if (!b.grazed && canGraze) {
        b.grazed = true;
        this.addGraze(b.x, b.y);
      }
    }
    for (const l of this.lasers) {
      if (l.hits(p.x, p.y, hr)) {
        if (canHit) { p.hit(this); return; }
      } else if (canGraze && l.on && l.grazeCd === 0 && l.distTo(p.x, p.y) < l.width * 0.5 + 16) {
        l.grazeCd = 5;
        this.addGraze(p.x, p.y);
      }
    }
    if (!canHit) return;
    for (const e of this.enemies) {
      if (!e.alive || e.noBody) continue;
      const r = e.r * 0.6 + hr;
      if (dist2(e.x, e.y, p.x, p.y) < r * r) { p.hit(this); return; }
    }
    const b = this.boss;
    if (b && b.alive && !b.noBody && this.bossPhases && dist2(b.x, b.y, p.x, p.y) < (14 + hr) * (14 + hr)) p.hit(this);
  }

  addGraze(x, y) {
    this.graze++;
    this.score += 500;
    Sound.se('graze');
    Fx.graze(x, y);
  }

  // 自機の弾が当たったときの音は鳴らさない（2.18.0 でユーザーの指定「弾が命中した際の音は削除」）
  damageEnemy(e, dmg, isBomb = false) {
    if (!e.alive || e.untouchable || e.invincible > 0) return;
    if (!isBomb && Cheats.on.power2) dmg *= 2; // キー「K」
    if (e.isBoss) {
      if (isBomb && this.spell) dmg *= 0.3;
      e.hp -= dmg;
      e.flash = 2;
      this.score += 10;
      return;
    }
    e.hp -= dmg;
    e.flash = 2;
    this.score += 10;
    if (e.hp <= 0) this.killEnemy(e);
  }

  killEnemy(e) {
    e.alive = false;
    e.tasks.clear();
    this.score += e.score;
    dropItems(e.x, e.y, e.drops);
    const col = { blue: 'rgba(120,160,255,0.8)', red: 'rgba(255,120,120,0.8)', green: 'rgba(120,255,150,0.8)', yellow: 'rgba(255,230,120,0.8)', purple: 'rgba(210,140,255,0.8)' }[e.color] || 'rgba(255,255,255,0.8)';
    Fx.explosion(e.x, e.y, col, e.r >= 18 ? 1.8 : 1);
    Sound.se('kill');
    if (e.onDeath) e.onDeath(e);
    // Lunatic はザコを倒すと撃ち返し弾が飛んでくる（ボム中は無し）
    if (DIFF >= 3 && REVENGE_KINDS.has(e.kind) && !this.player.bombing && this.player.state === 'normal') {
      if (e.kind === 'bigfairy') fireRing({ x: e.x, y: e.y, n: 12, angle: rand(TAU), speed: 1.5, type: 'small', color: 'white' });
      else fire({ x: e.x, y: e.y, angle: aimAt(e.x, e.y), speed: 1.9, type: 'dot', color: 'white' });
    }
  }

  areaDamage(x, y, r, dmg, isBomb) {
    for (const e of this.enemies) {
      if (e.alive && dist2(e.x, e.y, x, y) < (r + e.r) * (r + e.r)) this.damageEnemy(e, dmg, isBomb);
    }
    const b = this.boss;
    if (b && b.alive && dist2(b.x, b.y, x, y) < (r + b.r) * (r + b.r)) this.damageEnemy(b, dmg, isBomb);
  }

  nearestTarget(x, y) {
    let best = null, bd = Infinity;
    for (const e of this.enemies) {
      if (!e.alive || e.untouchable || e.y < 0 || e.y > FIELD_H || e.x < 0 || e.x > FIELD_W) continue;
      const d = dist2(x, y, e.x, e.y);
      if (d < bd) { bd = d; best = e; }
    }
    const b = this.boss;
    if (b && b.alive && !b.untouchable) {
      const d = dist2(x, y, b.x, b.y);
      if (d < bd) best = b;
    }
    return best;
  }

  clearLasers() { this.lasers = []; }

  collectItem(it) {
    switch (it.type) {
      case 'power': this.addPower(5); break;
      case 'bigpower': this.addPower(100); break;
      case 'full': this.addPower(400); break;
      case 'point': {
        const maxV = Math.min(10000 + this.graze * 20, 100000);
        const v = it.auto ? maxV : Math.floor(maxV * clamp(1 - ((it.y - POC_LINE) / (FIELD_H - POC_LINE)) * 0.6, 0.3, 1) / 10) * 10;
        this.score += v;
        this.pointItems++;
        Fx.text(it.x, it.y - 10, String(v), v >= maxV ? '#ffe070' : '#ffffff', 10, 40);
        const need = EXTEND_POINTS[this.extendIdx];
        if (need && this.pointItems >= need) { this.extendIdx++; this.extend(); }
        break;
      }
      case 'bomb':
        this.bombs = Math.min(this.bombs + 1, 8);
        this.msg('Bomb Up!!', '#80ffa0'); // 2.24.x までは「Spell Card Get!」で、スペルカードを取得した知らせとまぎらわしかった
        break;
      case 'life': this.extend(); break;
      case 'star': this.score += 1500; break;
    }
    Sound.se('item');
  }

  addPower(n) {
    if (this.power >= 400) { this.score += 5000; return; }
    const before = Math.floor(this.power / 100);
    this.power = Math.min(400, this.power + n);
    const after = Math.floor(this.power / 100);
    if (after > before) {
      Fx.powerUp(this.player, before, after); // 増えたオプションが分かるように、輪と小さな光を出す
      // 霊力が上がったときの音は鳴らさない（2.20.6 でユーザーの指定「霊力上昇時の効果音はすべて削除」。2.17.0〜2.20.5 は「c」、その前は合成音。Full Power のときも）
      if (this.power >= 400) {
        this.msg('Full Power Mode!!', '#ffd060');
        this.bullets.cancelAll(true);
      } else Fx.text(this.player.x, this.player.y - 30, 'Power Up', '#ffb0b0', 12, 50);
    }
  }

  extend() {
    this.lives = Math.min(this.lives + 1, 8);
    this.msg('Extend!!', '#ff9ad8');
    Sound.se('extend');
  }

  msg(text, color = '#ffffff', sub = null, life = 150) {
    const m = { text, color, sub, frame: 0, life };
    this.messages.push(m);
    if (this.messages.length > 3) this.messages.shift();
    return m;
  }
  showBgmTitle(id) { if (SONGS[id]) this.bgmTitle = { text: songTitle(id), frame: 0 }; }
  showBombName(text) { this.bombName = { text, frame: 0 }; }

  onPlayerDeath(x, y) {
    this.misses++;
    if (!Cheats.on.noLoss) this.lives--; // キー「C」：残機が減らない
    this.spellFailed = true;
    this.bombs = this.spellPractice ? 0 : 3;
    // 霊力は 0.50 下がる。ただし、はじめの 1.00 よりは下げない（いっしょに撃つ玉がなくなると、立て直せない。2.26.0）
    this.power -= clamp(this.power - 100, 0, 50);
    this.bullets.cancelAll(false);
    this.clearLasers();
    this.shake = 16;
    if (this.spellPractice) return; // 練習はここで終わるので、アイテムは散らさない
    for (let i = 0; i < 7; i++) {
      const it = spawnItem(i === 3 && this.lives < 0 ? 'full' : 'power', x + frand(-16, 16), Math.min(y, FIELD_H - 60));
      it.vy = -frand(4, 6);
      it.vx = frand(-2.2, 2.2);
    }
  }

  onOutOfLives() {
    if (this.spellPractice) { this.endSpellPractice(); return; } // 被弾したら、その場で終わり
    // エキストラステージはコンティニューできない。本編も MAX_CONTINUES 回まで
    if (this.extra || this.continues >= MAX_CONTINUES) { this.finish('gameover'); return; }
    this.continueMenu = { sel: 0, frame: 0 };
    Sound.se('pause');
  }

  updateContinue() {
    const m = this.continueMenu;
    m.frame++;
    if (m.frame <= 30) return; // 避けている最中の操作で決まらないように、出てすぐは受けつけない
    // よけながら方向キーを押したまま開くことが多いので、押しっぱなしでは動かさない（repeat は使わない）
    if (Input.pressed('up') || Input.pressed('down')) { m.sel = 1 - m.sel; Sound.se('cursor'); }
    const tap = fieldMenuTap(2);
    if (tap >= 0) m.sel = tap;
    if (m.ask && Input.pressed('bomb')) { m.ask = false; m.sel = 1; Sound.se('cancel'); return; }
    if (Input.pressed('shot') || tap >= 0) {
      Sound.se('ok');
      // 「あきらめる」は一度たしかめる。「いいえ」を同じ場所（下）に置き、続けて押しても終わらないようにする
      if (!m.ask && m.sel === 1) { m.ask = true; m.frame = 20; return; }
      if (m.ask && m.sel === 1) { m.ask = false; m.frame = 20; return; }
      if (m.ask) { this.finish('gameover'); return; }
      Input.dropMove();
      this.continues++;
      this.score = this.continues;
      this.lives = this.initialLives;
      this.bombs = 3;
      this.continueMenu = null;
      const p = this.player;
      p.state = 'respawn';
      p.timer = 40;
      p.x = FIELD_W / 2;
      p.y = FIELD_H + 30;
      p.invuln = 220;
    }
  }

  // スペルカード練習が終わった：リザルトへは移らず、その場で項目を出す（すぐにもう一度できるように）
  endSpellPractice() {
    const r = this.spellResult || { got: false }; // 被弾したときは、攻撃がまだ終わっていない
    const h = SpellHistory.get(this.practiceCard, 'spellsPractice');
    this.messages = [];
    this.flash = null;
    this.practiceEnd = {
      sel: 0, frame: 0, title: r.got ? 'スペルカード取得！' : '失敗…',
      sub: `${r.got && r.sec > 0 ? `残り ${r.sec} 秒で取得　` : ''}練習 ${h.got}／${h.tried} 回取得`,
      items: [{ id: 'retry', label: 'もう一度' }, { id: 'cards', label: 'カードを選びなおす' }, { id: 'title', label: 'タイトルに戻る' }],
    };
  }
  updatePracticeEnd() {
    const m = this.practiceEnd, n = m.items.length;
    m.frame++;
    if (m.frame <= 20) return; // よけている最中の操作で決まらないように
    if (Input.pressed('up')) { m.sel = (m.sel + n - 1) % n; Sound.se('cursor'); }
    if (Input.pressed('down')) { m.sel = (m.sel + 1) % n; Sound.se('cursor'); }
    const tap = fieldMenuTap(n);
    if (tap >= 0) m.sel = tap;
    if (Input.pressed('shot') || tap >= 0) { Sound.se('ok'); this.leaveTo(m.items[m.sel].id); }
  }

  openPause() {
    if (this.practiceEnd) return;
    this.paused = true;
    this.pauseSel = 0;
    this.pauseFrame = 0;
    this.pauseAsk = null;                     // 「はい／いいえ」をたずねている項目（'retry'・'title'）
    Sound.se('pause');
    Sound.duck = 0.35; // BGM を小さくする（画面が変わると Game.setScene が戻す）
    Sound.applyVolume();
  }
  closePause() {
    this.paused = false;
    this.resumeWait = this.dialogue ? 0 : RESUME_WAIT;
    // 動き出すまでは絵が止まっているので、画面の揺れもやめる（止まった絵だけがゆれないように）
    if (this.resumeWait) { this.shake = 0; if (this.bg && this.bg.rumble) this.bg.rumble = 0; }
    Input.dropMove(); // 止まっているあいだになぞったぶんで、自機が飛ばないように
    Sound.duck = 1;
    Sound.applyVolume();
  }
  // 一時停止の項目
  get pauseItems() {
    // 「いいえ」を下に置く：「最初からやり直す」と同じ場所なので、続けて2回押しても「はい」にならない
    if (this.pauseAsk) return [{ id: 'yes', label: 'はい' }, { id: 'no', label: 'いいえ' }];
    return [
      { id: 'resume', label: 'ゲームを再開' }, { id: 'retry', label: '最初からやり直す' },
      ...(this.spellPractice ? [{ id: 'cards', label: 'カードを選びなおす' }] : []),
      ...(this.canPickStage ? [{ id: 'stage', label: '面を選びなおす' }] : []),
      { id: 'title', label: 'タイトルに戻る' },
    ];
  }
  // 面を選びなおせるか（本編の面のプラクティス。リザルトと同じ）
  get canPickStage() { return this.practice && !this.extra && !this.spellPractice && !this.opts.bossTest; }
  updatePause() {
    this.pauseFrame++;
    const items = this.pauseItems, n = items.length;
    if (Input.repeat('up')) { this.pauseSel = (this.pauseSel + n - 1) % n; Sound.se('cursor'); }
    if (Input.repeat('down')) { this.pauseSel = (this.pauseSel + 1) % n; Sound.se('cursor'); }
    const tap = fieldMenuTap(n);
    if (tap >= 0) this.pauseSel = tap;
    if (Input.pressed('pause') || Input.pressed('bomb')) {
      if (this.pauseAsk) this.askPause(null); else this.closePause();
      return;
    }
    if ((Input.pressed('shot') || tap >= 0) && this.pauseFrame > 5) {
      Sound.se('ok');
      const id = items[this.pauseSel].id;
      if (id === 'resume') this.closePause();
      else if (id === 'no') this.askPause(null);
      // 通しのプレイ（本編・エキストラ・ちょこっとプレイ）が終わる項目は、一度たしかめる。プラクティスはすぐ動く
      else if (id !== 'yes' && !this.practice) this.askPause(id);
      else this.leaveTo(id === 'yes' ? this.pauseAsk : id);
    }
  }
  // 「はい／いいえ」をたずねる（id が null なら、もとの項目へ戻る）
  askPause(id) {
    const back = this.pauseAsk;
    this.pauseAsk = id;
    this.pauseSel = id ? 1 : Math.max(0, this.pauseItems.findIndex(it => it.id === back));
    this.pauseFrame = 0;
  }
  // このプレイをやめて移る。'retry'：同じ条件で最初から／'cards'：スペルカード練習の一覧へ／'stage'：面の一覧へ／'title'：タイトルへ
  leaveTo(id) {
    this.saveHiScore(); // やり直すときも、そこまでのハイスコアは残す
    if (id === 'retry') Game.setScene(new GameScene({ ...this.opts, seed: undefined }));
    else if (id === 'cards') Game.setScene(new SpellSelectScene(this.opts.menuDiff ?? this.opts.difficulty, this.charId, this.opts.bossTest));
    else if (id === 'stage') Game.setScene(new StageSelectScene(this.opts.difficulty, this.charId));
    else Game.setScene(new TitleScene(this.titleItem));
  }

  // ---------------- ボス戦 ----------------
  spawnBoss(id, def) {
    const b = new Boss(id, def);
    this.boss = b;
    return b;
  }
  // その面の bosses に書いた見た目（def）でボスを出す。出す位置などは pos で指定する
  spawnStageBoss(id, pos) {
    const meta = (this.stage.bosses || []).find(b => b.id === id);
    const b = this.spawnBoss(id, { ...(meta && meta.def), ...pos });
    b.mid = !!(meta && meta.mid); // 中ボスは名前を出さない
    return b;
  }

  *talk(lines) {
    this.bullets.cancelAll(true);
    // ちょこっとプレイは会話を飛ばす（曲・ボスの名前・背景の演出だけは、会話の中の順に起こす）
    if (this.chokotto) { applyDialogueEffects(lines, this); return; }
    // 「Get Spell Card Bonus!!」などの文字が出ていたら、読めるだけ待って（長くて 50 フレーム）、すっと消してから話しはじめる
    for (let i = 0; i < 50 && this.messages.some(m => m.frame < 90); i++) yield;
    for (const m of this.messages) m.frame = Math.max(m.frame, m.life - MSG_FADE);
    this.dialogue = new Dialogue(lines, this);
    while (!this.dialogue.done) yield;
    this.dialogue = null;
  }

  *fight(boss, phases) {
    let list = phases.filter(ph => DIFF >= (ph.minDiff || 0));
    // ちょこっとプレイは、決めた攻撃を省く（CHOKOTTO_CUT）
    if (this.chokotto) { const cut = chokottoCut(boss.id, phases); list = list.filter(ph => !cut.has(ph)); }
    // ボスの攻撃を試すとき（opts.bossTest）は、指定した攻撃から始める
    const bt = this.opts.bossTest;
    if (bt && bt.id === boss.id) list = list.slice(bt.phase - 1, bt.only ? bt.phase : undefined);
    this.bossPhases = list;
    for (let i = 0; i < this.bossPhases.length; i++) {
      this.bossPhaseIdx = i;
      yield* this.runPhase(boss, this.bossPhases[i], i, this.bossPhases.length);
    }
    this.bossPhases = null;
    boss.phase = null;
  }

  *runPhase(boss, ph, index, total) {
    const spell = ph.type === 'spell';
    boss.hp = boss.maxHp = Math.round((ph.hp ?? 1000) * dv(0.75, 0.9, 1.05, 1.15) * (this.stage.hpScale || 1) * BOSS_HP_SCALE[spell ? 'spell' : 'non']);
    boss.phase = ph;
    boss.noBody = false; // 体当たりなしの攻撃（2面 守符）が終わったら戻す
    boss.timer = Math.round((ph.time ?? 30) * 60);
    const totalTime = boss.timer;
    boss.untouchable = !!ph.survival;
    boss.invincible = spell ? 60 : 30;
    this.spellFailed = false;
    const book = this.spellPractice ? 'spellsPractice' : 'spells'; // 取得履歴を書く帳面
    const base = ph.bonus ?? this.stageNo * 1000000 + index * 200000;
    if (spell) {
      this.spellsSeen++;
      this.spellBonus = base;
      this.spell = { name: ph.name, frame: 0, history: SpellHistory.get(ph.name, book), cover: 0, covered: 0 };
      SpellHistory.bump(ph.name, 'tried', book);
      Sound.se('spell');
      this.cutin = { id: boss.id, frame: 0 };
      Fx.spellStart(boss.x, boss.y, boss.circleColor);
      // 耐久スペルの決まりは、はじめに画面のまん中へ大きく出す（前は右上の小さい字で、ボスと弾に重なっていた）
      if (ph.survival) Object.assign(this.msg('耐久スペル', '#bfe4ff', ['このボスは倒せない', '時間まで避けきれば取得'], 170), { y: 214 });
      this.spellBgKind = boss.def.spellBg || null;
    } else {
      this.spell = null;
      this.spellBgKind = null;
    }
    boss.tasks.clear();
    boss.phaseFrame = 0; // 体力ゲージが伸びる演出（js/hud.js の bossHpRate）
    boss.hpShow = 0;
    boss.phaseOver = false;
    this.tilt = 0;
    boss.tasks.add(ph.script(boss, this));
    let result = 'timeout';
    for (;;) {
      yield;
      boss.timer--;
      boss.phaseFrame++;
      if (spell && !this.spellFailed) {
        this.spellBonus = Math.floor((base * (0.5 + 0.5 * boss.timer / totalTime)) / 10) * 10;
      }
      if (boss.timer > 0 && boss.timer <= 600 && boss.timer % 60 === 0) Sound.se(boss.timer <= 180 ? 'timeoutLow' : 'timeout');
      if (!ph.survival && boss.hp <= 0) { result = 'defeated'; break; }
      if (boss.timer <= 0) break;
    }
    boss.phaseOver = true; // 残り時間の数字の伸び縮みを止める
    boss.tasks.clear();
    boss.moveTask = null;
    boss.untouchable = true;
    boss.alpha = 1;
    boss.disguise = false;
    this.tilt = 0;
    // 隠れ鬼の瓦礫（ダミー）は攻撃が終わったら消す
    for (const e of this.enemies) if (e.kind === 'decoy') e.alive = false;
    this.clearLasers();
    this.bullets.cancelAll(true);
    const last = index === total - 1;
    if (result === 'defeated') {
      this.score += 100000;
      Sound.se('kill');
      Fx.phaseBreak(boss.x, boss.y, boss.circleColor, spell);
      if (!last) { this.shake = Math.max(this.shake, spell ? 14 : 8); this.flash = { color: '255,255,255', a: spell ? 0.3 : 0.16 }; }
      if (!last) dropItems(boss.x, boss.y, spell ? { power: 6, point: 8 } : { power: 4, point: 4 });
    } else {
      Sound.se('clear');
    }
    if (spell) {
      const captured = !this.spellFailed && (result === 'defeated' || ph.survival);
      this.spellResult = { got: captured, sec: result === 'defeated' ? Math.ceil(boss.timer / 60) : 0 }; // スペルカード練習の終わりに出す
      if (captured) {
        this.score += this.spellBonus;
        this.spellsGot++;
        SpellHistory.bump(ph.name, 'got', book);
        this.msg('Get Spell Card Bonus!!', '#ffe070', padScore(this.spellBonus, 8)).pop = true; // 大きく出て、縮んで止まる
        Sound.se('bonus');
      } else {
        this.msg('Bonus Failed', '#a0a8c0');
      }
    }
    this.spell = null;
    this.spellBgKind = null;
    if (!last) {
      yield* boss.moveTo(clamp(boss.x, 96, FIELD_W - 96), 100, 40);
      // スペルを取ってすぐ次もスペルのときは、「Get Spell Card Bonus!!」がカットインに消されないように、少し長く待つ
      const next = this.bossPhases && this.bossPhases[index + 1];
      yield spell && this.spellResult.got && next && next.type === 'spell' ? 60 : 20;
    }
  }

  // ボス撃破（逃げるだけの中ボスは flee=true）
  *bossDown(boss, flee = false) {
    if (flee) {
      yield* boss.moveTo(boss.x + (boss.x < FIELD_W / 2 ? -1 : 1) * 60, -80, 40, Ease.inQuad);
      boss.alive = false;
      this.boss = null;
      return;
    }
    // 撃破の前ぶれ：大きな爆発の前に、ボスが震えて小さな爆発が続く（中ボスには出さない）。
    // 弾とレーザーは消えているが、子分があとから撃つことがあるので、このあいだ自機は被弾しないようにする
    if (!boss.mid) {
      this.bossDying = true;
      for (let f = 0; f < 36; f++) {
        if (f % 6 === 0) Fx.explosion(boss.x + frand(-26, 26), boss.y + frand(-30, 30), `rgba(${boss.circleColor},0.8)`, 1.1);
        boss.quakeX = frand(-2, 2); // 震えは描く位置だけ（boss.x は動かさない）
        boss.quakeY = frand(-2, 2);
        this.shake = Math.max(this.shake, 4);
        yield;
      }
      this.bossDying = false;
    }
    Sound.se('bossdie');
    Fx.bossExplosion(boss.x, boss.y, boss.circleColor);
    this.shake = 40;
    this.flash = { color: '255,255,255', a: 0.6 }; // 倒したボスと爆発が見えるくらい（2.25.x は 0.9 で真っ白）
    dropItems(boss.x, boss.y, boss.def.finalDrops || { power: 10, point: 14, bigpower: 1 });
    this.score += 1000000;
    boss.alive = false;
    this.boss = null;
    yield 80;
    for (const it of this.items) it.auto = true;
    yield 60;
  }

  // ---------------- 描画 ----------------
  draw(ctx) {
    ctx.fillStyle = '#000';
    ctx.fillRect(Game.view.x, Game.view.y, Game.view.w, Game.view.h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(FIELD_X, FIELD_Y, FIELD_W, FIELD_H);
    ctx.clip();
    const sh = this.shake > 0 && !this.halted ? Math.min(this.shake, 8) * 0.5 : 0;
    ctx.translate(FIELD_X + (sh ? frand(-sh, sh) : 0), FIELD_Y + (sh ? frand(-sh, sh) : 0));
    // 画面が揺れているあいだは、背景をほんの少し大きく描いて、端に黒いすき間を出さない
    ctx.save();
    if (sh && !this.tilt) { ctx.translate(FIELD_W / 2, FIELD_H / 2); ctx.scale(1.025, 1.025); ctx.translate(-FIELD_W / 2, -FIELD_H / 2); }
    // 床が傾くスペル（G.tilt）では、背景を傾けて見せる
    if (this.tilt) {
      ctx.save();
      ctx.translate(FIELD_W / 2, FIELD_H / 2);
      ctx.rotate(this.tilt);
      ctx.scale(1.18, 1.18);
      ctx.translate(-FIELD_W / 2, -FIELD_H / 2);
      this.bg.draw(ctx);
      ctx.restore();
    } else this.bg.draw(ctx);
    if (this.spellBgAlpha > 0 && this.lastSpellBg) {
      ctx.globalAlpha = this.spellBgAlpha;
      drawSpellBG(ctx, this.lastSpellBg, this.frame);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    // 背景を暗く・色をうすくして、弾と見分けやすくする（2.21.0。js/backgrounds.js の drawBgVeil）
    drawBgVeil(ctx, this.bg, this.lastSpellBg, this.spellBgAlpha);
    if (this.kyou) drawKyouEdge(ctx, this);
    drawPocGuide(ctx, this); // 面のはじめに、アイテム自動回収ラインを知らせる
    drawPlayerCutin(ctx, this);
    if (this.boss) this.boss.draw(ctx);
    for (const e of this.enemies) e.draw(ctx);
    for (const it of this.items) it.draw(ctx);
    for (const s of this.shots) s.draw(ctx);
    if (this.player.bomb) this.player.bomb.draw(ctx);
    for (const b of this.player.extraBombs) b.draw(ctx);
    // 被弾して、まだボムで助かるあいだ（喰らいボム）は、全体を赤黒くする。自機と敵の弾はこのあとに描くので、暗くならない
    if (this.player.state === 'hit') { ctx.fillStyle = 'rgba(70,0,34,0.30)'; ctx.fillRect(-8, -8, FIELD_W + 16, FIELD_H + 16); }
    this.player.draw(ctx);
    Fx.draw(ctx, 1); // 撃破・命中の光は、敵の弾より下に描く
    for (const l of this.lasers) l.draw(ctx);
    this.bullets.draw(ctx);
    this.player.drawHitbox(ctx);
    drawDeathbombRing(ctx, this.player);
    Fx.draw(ctx, 0);
    if (this.kyou) drawKyouDial(ctx, this);
    drawCutin(ctx, this);
    drawBossHud(ctx, this);
    drawSpellName(ctx, this);
    if (this.dialogue) this.dialogue.draw(ctx);
    drawStageTitle(ctx, this);
    drawBossTitle(ctx, this);
    drawMessages(ctx, this);
    if (this.resumeWait > 0) drawResumeRing(ctx, this);
    if (this.flash) {
      ctx.fillStyle = `rgba(${this.flash.color},${Math.max(0, this.flash.a)})`;
      ctx.fillRect(-8, -8, FIELD_W + 16, FIELD_H + 16); // 画面が揺れているときも、端に黒いすき間を出さない
    }
    if (this.paused) {
      const ask = this.pauseAsk;
      drawFieldMenu(ctx, ask === 'retry' ? '最初からやり直しますか？' : ask ? 'タイトルに戻りますか？' : '一時停止', this.pauseItems.map(it => it.label), this.pauseSel,
        ask ? 'いまのプレイはここで終わります' : Input.isTouch ? 'タップで選択' : 'Esc / X で再開');
    }
    if (this.practiceEnd) {
      const m = this.practiceEnd;
      drawFieldMenu(ctx, m.title, m.items.map(it => it.label), m.sel, m.sub);
    }
    if (this.continueMenu) {
      const m = this.continueMenu;
      if (m.ask) drawFieldMenu(ctx, 'ここであきらめますか？', ['はい', 'いいえ'], m.sel, 'いまのプレイはここで終わります');
      else drawFieldMenu(ctx, '満身創痍', ['コンティニューする', 'あきらめる'], m.sel, `コンティニューはあと ${MAX_CONTINUES - this.continues} 回`);
    }
    ctx.restore();
    drawSidePanel(ctx, this);
  }
}
