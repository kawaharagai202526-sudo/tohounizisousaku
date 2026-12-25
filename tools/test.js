'use strict';
// ============================================================
//  自動テスト：ブラウザ（Chromium）でゲームを実際に動かして確かめる
//
//  使い方:
//    node tools/test.js            ふつうのテスト（1〜2分）
//    node tools/test.js --full     自動操縦で全ステージを通しでプレイするテストも行う（数分）
//    node tools/test.js --dist     1ファイル版（dist/zashiki.html）を対象にする
//    node tools/test.js 管理者     名前に「管理者」を含むテストだけ行う
//
//  Playwright が必要（npm install で入るもの、またはグローバルに入っているもの）。
//  大きな変更をしたら、コミットの前に必ず実行する。
// ============================================================
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { execSync } = require('child_process');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const FULL = args.includes('--full');
const DIST = args.includes('--dist');
const FILTER = args.find(a => !a.startsWith('--'));
const TARGET = DIST ? path.join(root, 'dist', 'zashiki.html') : path.join(root, 'index.html');
const GAME_URL = pathToFileURL(TARGET).href;

function loadPlaywright() {
  const candidates = ['playwright'];
  if (process.env.PLAYWRIGHT_PATH) candidates.push(process.env.PLAYWRIGHT_PATH);
  try { candidates.push(path.join(execSync('npm root -g', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(), 'playwright')); } catch (e) { /* npm が無い */ }
  for (const c of candidates) {
    try { return require(c); } catch (e) { /* 次を試す */ }
  }
  console.error('Playwright が見つかりません。リポジトリで npm install を実行してください。');
  process.exit(2);
}

function assert(cond, msg) { if (!cond) throw new Error(msg); }

// ゲームを開く。requestAnimationFrame を止めて、テストからフレームを進める（T.step）
async function openGame(browser, contextOptions = {}, query = '', setup = null) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...contextOptions });
  if (setup) await setup(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => {
    // フォントの読み込み失敗（オフライン）などのネットワークエラーは無視する
    if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  await page.addInitScript(() => {
    window.__rafPaused = true;
    const orig = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = cb => orig(t => { if (window.__rafPaused) window.requestAnimationFrame(cb); else cb(t); });
  });
  await page.goto(GAME_URL + query);
  // requestAnimationFrame を止めているので、待つときは時間で調べる（polling）
  await page.waitForFunction(() => typeof Game !== 'undefined' && Game.scene, null, { polling: 50 });
  await page.evaluate(() => {
    window.T = {
      step(n = 1, drawEvery = 1) {
        for (let i = 1; i <= n; i++) {
          Game.update();
          if (i % drawEvery === 0 || i === n) Game.draw();
        }
      },
    };
  });
  return { page, context, errors };
}

// ------------------------------------------------------------
//  テスト
// ------------------------------------------------------------
const TESTS = [];
const test = (name, fn, opts = {}) => TESTS.push({ name, fn, ...opts });

test('起動してタイトルが出る', async ({ page }) => {
  const r = await page.evaluate(() => {
    T.step(60);
    return { scene: Game.scene.constructor.name, items: TITLE_ITEMS.map(i => i.id), version: GAME_VERSION, save: Store.get('saveVersion', 0), saveLatest: SAVE_VERSION };
  });
  assert(r.scene === 'TitleScene', `最初の画面がタイトルではない: ${r.scene}`);
  // 2.22.0：ちょこっとプレイを足し、オプションとフィードバックを入れかえた（ユーザーの指定）
  assert(r.items.join() === 'start,extra,practice,chokotto,music,manual,feedback,option', `タイトルの項目: ${r.items}`);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert(r.version === pkg.version, `GAME_VERSION（${r.version}）と package.json の version（${pkg.version}）がちがう`);
  assert(r.save === r.saveLatest, `保存データの形式が最新になっていない: ${r.save}`);
});

test('メニュー画面をひととおり表示できる', async ({ page }) => {
  const r = await page.evaluate(() => {
    const scenes = [
      () => new DifficultyScene('game'), () => new DifficultyScene('practice'), () => new DifficultyScene('chokotto'),
      () => new CharacterScene('game', 1), () => new CharacterScene('chokotto', 1),
      () => new StageSelectScene(1, PLAYER_IDS[0]), () => new MusicRoomScene(), () => new ManualScene(), () => new OptionScene(),
      () => new FeedbackScene(),
    ];
    window.open = () => null; // フィードバックの画面は Google フォームを開くので、テストでは開かない
    for (const f of scenes) { Game.setScene(f()); T.step(30); }
    Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS.at(-1), stage: 0 }));
    T.step(30);
    const g = G;
    Game.setScene(new EndingScene(g)); T.step(30);
    Game.setScene(new ResultScene(g, 'gameover')); T.step(30);
    // キーボードでタイトルから難易度選択へ
    Game.setScene(new TitleScene());
    T.step(20);
    Input.just.shot = true;
    T.step(2);
    return Game.scene.constructor.name;
  });
  assert(r === 'DifficultyScene', `タイトルで決定しても難易度選択にならない: ${r}`);
});

test('全ステージを道中からボス撃破まで進められる', async ({ page }) => {
  // 道中は無敵で放置、ボスは攻撃ごとに体力を0にして先へ進める
  const r = await page.evaluate(() => {
    const out = [];
    // 本編の面（プラクティス）とエキストラの面
    const runs = [...STAGES.map((st, i) => ({ st, i, extra: false })), ...EXTRA_STAGES.map((st, i) => ({ st, i, extra: true }))];
    for (const { st: stage, i: st, extra } of runs) {
      for (const [ch, bossOnly] of PLAYER_IDS.flatMap(id => [[id, false], [id, true]])) {
        Cheats.on.bossOnly = bossOnly;
        Game.setScene(extra
          ? new GameScene({ difficulty: EXTRA_DIFF, character: ch, stage: st, extra: true })
          : new GameScene({ difficulty: 1, character: ch, stage: st, practice: true }));
        const g = G;
        g.cheat = true;
        const seen = new Set();
        let f = 0;
        while (Game.scene === g && f < 40000) {
          if (g.dialogue && f % 6 === 0) Input.just.shot = true;
          const b = g.boss;
          if (b && b.phase) {
            seen.add(`${b.id}:${g.bossPhaseIdx}`);
            if (!b.phase.survival && !b.untouchable && b.invincible <= 0) b.hp = 0;
          }
          Game.update();
          if (++f % 240 === 0) Game.draw();
        }
        const expected = stage.bosses.filter(bs => !(bossOnly && bs.mid) && DIFF >= (bs.minDiff || 0))
          .reduce((n, bs) => n + bs.phases.filter(ph => DIFF >= (ph.minDiff || 0)).length, 0);
        out.push({ st: extra ? 'Extra' : `${st + 1}面`, ch, bossOnly, end: Game.scene.constructor.name, frames: f, phases: seen.size, expected, kyou: g.kyou, holdFire: g.holdFire });
      }
    }
    Cheats.on.bossOnly = false;
    return out;
  });
  assert(r.some(x => x.st === 'Extra'), 'エキストラの面がない');
  for (const x of r) {
    const label = `${x.st} ${x.ch}${x.bossOnly ? '（ボス戦のみ）' : ''}`;
    assert(x.end === 'ResultScene', `${label}：最後まで進まなかった（${x.end}、${x.frames}フレーム）`);
    assert(x.phases === x.expected, `${label}：ボスの攻撃の数 ${x.phases}（予定 ${x.expected}）`);
    assert(x.kyou === null, `${label}：面が終わっても凶方が残っている`);
    assert(x.holdFire === false, `${label}：自機の弾を止めたまま終わった`);
  }
});

test('1面（2.14.0）：足の妖精は撃たない・中ボスは Hard から スペルカード・火の玉は10秒ごとに増える', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {};
    // 道中のはじめ（足の妖精の列だけが出るところ）で、弾が1つも出ない
    Game.setScene(new GameScene({ difficulty: 3, character: PLAYER_IDS[0], stage: 0, practice: true }));
    G.cheat = true;
    let feet = new Set(), bullets = 0;
    for (let f = 0; f < 470; f++) {
      Game.update();
      for (const e of G.enemies) if (e.kind === 'foot') feet.add(e);
      bullets = Math.max(bullets, G.bullets.list.filter(b => b.alive).length);
    }
    out.feet = feet.size;
    out.footBullets = bullets;
    // Hard：中ボスがボスとして出て、通常の攻撃のあとにスペルカード。火の玉ははじめ1つ、10秒たつと2つ
    const run = diff => {
      Game.setScene(new GameScene({ difficulty: diff, character: PLAYER_IDS[0], stage: 0, practice: true }));
      const g = G;
      g.cheat = true;
      const res = { phases: [], fire: [], zako: false };
      let spellStart = -1;
      for (let f = 0; f < 30000 && Game.scene === g; f++) {
        if (g.dialogue && f % 6 === 0) Input.just.shot = true;
        const b = g.boss;
        if (g.enemies.some(e => e.kind === 'midboss1')) res.zako = true;
        if (b && b.id === 'nokiba') break;
        if (b && b.id === 'midboss1' && b.phase) {
          if (!res.phases.includes(b.phase.name || 'non')) res.phases.push(b.phase.name || 'non');
          if (b.phase.type === 'non') b.hp = 0;
          else {
            if (spellStart < 0) spellStart = f;
            const n = g.bullets.list.filter(x => x.alive && x.type === 'fireball').length;
            if (f - spellStart === 300 || f - spellStart === 1000) res.fire.push(n);
            if (f - spellStart === 1000) b.hp = 0;
          }
        }
        Game.update();
      }
      res.reachedBoss = !!(g.boss && g.boss.id === 'nokiba');
      return res;
    };
    out.hard = run(2);
    out.normal = run(1);
    // 1面ボスのスペルカード「鬼の視線」：レーザーの点滅（当たらない予告）は2秒
    startBossTest({ stage: 0, boss: 'nokiba', phase: 2, only: true });
    for (let f = 0; f < 400 && !G.lasers.length; f++) Game.update();
    out.glare = { name: G.boss && G.boss.phase && G.boss.phase.name, warn: G.lasers[0] && G.lasers[0].warn };
    return out;
  });
  assert(r.feet >= 16 && r.footBullets === 0, `1面の足の妖精が弾を撃った: ${JSON.stringify(r)}`);
  assert(r.hard.phases.join() === 'non,炎符「かきちぃー大炎上」' && r.hard.reachedBoss && !r.hard.zako, `Hard の中ボス: ${JSON.stringify(r.hard)}`);
  assert(r.hard.fire.join() === '1,2', `火の玉の数（はじめ1つ、10秒で2つ）: ${JSON.stringify(r.hard.fire)}`);
  assert(r.normal.phases.length === 0 && r.normal.zako && r.normal.reachedBoss, `Normal の中ボス（ザコのまま）: ${JSON.stringify(r.normal)}`);
  assert(r.glare.name === '瓦符「鬼の視線」' && r.glare.warn === 120, `鬼の視線: ${JSON.stringify(r.glare)}`);
});

test('コンティニューは3回まで・自機の弾は1.3倍太く・魔理沙の弾は1.5倍の威力（2.14.0）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {};
    Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0 }));
    const g = G;
    g.continues = 2;
    g.onOutOfLives();
    out.menuAt2 = !!g.continueMenu;
    Game.draw();
    g.continueMenu = null;
    g.continues = 3;
    g.onOutOfLives();
    out.menuAt3 = !!g.continueMenu;
    for (let f = 0; f < 600 && Game.scene === g; f++) Game.update();
    out.after3 = Game.scene.constructor.name;
    out.max = MAX_CONTINUES;
    // 自機の弾
    const shots = id => {
      Game.setScene(new GameScene({ difficulty: 1, character: id, stage: 0 }));
      const n0 = G.shots.length;
      G.player.shotFrame = 0;
      G.player.shoot(G);
      return G.shots.slice(n0).map(s => ({ kind: s.kind, dmg: Math.round(s.dmg * 100) / 100, r: Math.round(s.r * 100) / 100 }));
    };
    out.reimu = shots('reimu');
    out.marisa = shots('marisa');
    return out;
  });
  assert(r.max === 3 && r.menuAt2 && !r.menuAt3 && r.after3 === 'ResultScene', `コンティニューの上限: ${JSON.stringify(r)}`);
  assert(r.reimu.length && r.reimu.every(s => s.r === 7.8 && s.dmg === 1), `霊夢の弾: ${JSON.stringify(r.reimu)}`);
  assert(r.marisa.length && r.marisa.every(s => s.r === 7.8 && s.dmg === 1.8), `魔理沙の弾（1.2 の 1.5 倍）: ${JSON.stringify(r.marisa)}`);
});

test('ストーリー・曲・キャラクターのデータがそろっている', async ({ page }) => {
  // 画像の読み込みを待つ（file:// でもすぐ読める）
  await page.waitForFunction(() => Object.keys(IMAGE_FILES).every(k => Images.list[k].complete), null, { polling: 50, timeout: 10000 });
  const problems = await page.evaluate(() => {
    const out = [];
    // 名前が出るキャラクターは CHARA_INFO に、絵は CHARA_INFO の image か CHARA（キャンバスで描く絵）に必要
    const drawable = id => (CHARA_INFO[id] && CHARA_INFO[id].image) || CHARA[id] || out.push(`${id} の絵がない（CHARA_INFO の image か CHARA）`);
    const chara = id => (CHARA_INFO[id] ? drawable(id) : out.push(`CHARA_INFO に ${id} がない`));
    const song = (id, where) => SONGS[id] || out.push(`${where}: 曲 ${id} がない`);
    // 自機
    for (const id of PLAYER_IDS) {
      chara(id);
      const t = PLAYER_TYPES[id];
      for (const k of ['speed', 'focusSpeed', 'hitR', 'color', 'shoot', 'drawOption', 'makeBomb', 'bombName', 'shotDesc', 'desc']) if (t[k] === undefined) out.push(`PLAYER_TYPES.${id}.${k} がない`);
      if (t.portrait) drawable(t.portrait);
      if (t.sprite && !IMAGE_FILES[t.sprite.image]) out.push(`PLAYER_TYPES.${id}.sprite の画像 ${t.sprite.image} がない`);
      const e = ENDINGS[id];
      if (!e || !e.title || !e.pages || !e.pages.length) out.push(`ENDINGS.${id} がない`);
      else if (e.guest) drawable(e.guest.id);
    }
    // ステージとボス（本編とエキストラ）
    if (STAGES.length > MAIN_STAGE_COUNT) out.push(`STAGES が ${STAGES.length} 面あり、MAIN_STAGE_COUNT（${MAIN_STAGE_COUNT}）より多い`);
    allStages().forEach(({ st, short: w }) => {
      song(st.bgm, w);
      if (typeof st.script !== 'function' || typeof st.boss !== 'function') out.push(`${w}: script か boss がない`);
      if (!st.bosses || !st.bosses.length) out.push(`${w}: bosses がない`);
      for (const b of st.bosses || []) {
        chara(b.id);
        // 名前が決まっているボスには読み仮名をつける（ボスの名前が出るときと会話で使う）
        const info = CHARA_INFO[b.id];
        if (info && !b.mid && info.name !== '？？？' && !info.kana) out.push(`${w} ${b.id}: 読み仮名（CHARA_INFO の kana）がない`);
        if (b.bgm) song(b.bgm, `${w} ${b.id}`);
        if (!b.phases || !b.phases.length) out.push(`${w} ${b.id}: 攻撃がない`);
        for (const ph of b.phases || []) if (typeof ph.script !== 'function' || !ph.time) out.push(`${w} ${b.id}: 攻撃 ${ph.name || ph.type} に script か time がない`);
      }
    });
    // 会話（[話者, 表情, 台詞] / { bgm } / { title }）
    for (const [key, byChar] of Object.entries(STORY)) {
      for (const id of PLAYER_IDS) {
        const sc = byChar[id];
        if (!sc) { out.push(`STORY.${key}.${id} がない`); continue; }
        for (const part of ['before', 'after']) {
          for (const line of sc[part] || []) {
            if (Array.isArray(line)) {
              if (line.length !== 3 || typeof line[2] !== 'string') out.push(`STORY.${key}.${id}.${part}: 形がおかしい行 ${JSON.stringify(line)}`);
              else chara(line[0]);
            } else if (line.bgm) song(line.bgm, `STORY.${key}.${id}`);
            else if (line.title) chara(line.title);
          }
        }
      }
    }
    // 曲（MML の小節のずれは console.warn で知らせる）
    const warn = console.warn;
    console.warn = m => out.push(String(m));
    try {
      for (const [id, def] of Object.entries(SONGS)) {
        // 音声ファイルの曲は、BGM_FILES に音が入っていればよい（デコードは別のテストで確かめる）
        if (def.audio) { if (!(typeof BGM_FILES !== 'undefined' && BGM_FILES[def.audio] && BGM_FILES[def.audio].data)) out.push(`曲 ${id}: 音声 ${def.audio} が BGM_FILES にない`); continue; }
        try { compileSong(def); } catch (e) { out.push(`曲 ${id}: ${e.message}`); }
      }
    } finally { console.warn = warn; }
    for (const id of MUSIC_ROOM) song(id, 'MUSIC_ROOM');
    // 難易度で変わる曲（byDiff）の行き先がある
    for (const [id, def] of Object.entries(SONGS)) for (const [d, to] of Object.entries(def.byDiff || {})) if (!SONGS[to]) out.push(`曲 ${id}: 難易度 ${d} の曲 ${to} がない`);
    // テンポが途中で変わる曲（parts）：音が時刻の順に並び、曲の長さが小節ごとのテンポの合計になる
    for (const [id, def] of Object.entries(SONGS)) {
      if (!def.parts) continue;
      const c = compileSong(def);
      const tm = songParts(def, def.chords.length);
      if (c.events.some((e, i) => i && e.time < c.events[i - 1].time)) out.push(`曲 ${id}: 音が時刻の順に並んでいない`);
      const total = tm.barBpm.reduce((a, b) => a + 240 / b, 0);
      if (Math.abs(c.lengthSec - total) > 1e-6 || !(c.lengthSec > 0)) out.push(`曲 ${id}: 曲の長さがおかしい（${c.lengthSec}）`);
      if (def.parts.some(p => p.bar < 0 || p.bar >= def.chords.length || !DRUM_PATTERNS[p.drums] && p.drums)) out.push(`曲 ${id}: parts の小節かドラムがおかしい`);
    }
    // 会話の読み仮名は、登場したとき（最初の台詞）だけ出る。同じ名前のキャラクターは面が変わっても一度だけ
    const fakeGame = { charId: 'reimu', showBgmTitle() {} };
    const kanas = [];
    for (const lines of [STORY.stage5.reimu.before, STORY.stage6mid.reimu.before]) {
      const d = new Dialogue(lines, fakeGame);
      while (!d.done) { if (d.who && d.who.startsWith('yanari')) kanas.push(d.kana); d.next(); }
    }
    if (kanas[0] !== CHARA_INFO.yanari.kana || kanas.slice(1).some(k => k)) out.push(`会話の読み仮名が最初の台詞だけになっていない: ${JSON.stringify(kanas)}`);
    // 画像
    for (const k of Object.keys(IMAGE_FILES)) if (!Images.get(k)) out.push(`画像 ${IMAGE_FILES[k]} が読めない`);
    return out;
  });
  assert(!problems.length, `データの問題:\n    ${problems.join('\n    ')}`);
});

test('ユーザーが書いた会話・エキストラのボスの名前と背景（2.13.0）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const texts = arr => arr.filter(Array.isArray).map(l => `${l[0]}:${l[2]}`);
    return {
      name: CHARA_INFO.konjin.name, kana: CHARA_INFO.konjin.kana,
      exReimu: texts(STORY.extra.reimu.after), exMarisa: texts(STORY.extra.marisa.after), exMid: texts(STORY.extraMid.reimu.before),
      s2: texts(STORY.stage2.marisa.after), s3: texts(STORY.stage3.reimu.before), s4: texts(STORY.stage4.reimu.before),
      bg: (() => { const b = new CompassRealmBG(); return b.rubble instanceof DuskRubbleBG; })(),
    };
  });
  assert(r.name === '八重 神世羅' && r.kana === 'やえ かよら', `エキストラのボスの名前と読み: ${r.name}（${r.kana}）`);
  assert(r.exReimu.join('|') === [
    'konjin:人間のくせに、なかなかやるではないか……', 'reimu:気は済んだ？', 'konjin:済むものか。だが、筋を通すなら話は聞いてやる',
    'reimu:……方位除けの祈祷でいい？', 'konjin:供え物も付けろ', 'reimu:うちの神社に、そんな余裕ないわよ',
  ].join('|'), `エキストラの戦ったあと（霊夢）: ${r.exReimu}`);
  assert(r.exMarisa.join('|') === [
    'marisa:熱は収まったか？', 'konjin:祟るだけで許してやる', 'marisa:冗談だろ', 'konjin:冗談だ、今回は神として許そう', 'konjin:だが次はないぞ',
  ].join('|'), `エキストラの戦ったあと（魔理沙）: ${r.exMarisa}`);
  // エキストラの中ボスの戦う前（霊夢）。2.16.0 でユーザーが書きかえた（最後の行の誤字は直した）
  assert(r.exMid.join('|') === [
    'reimu:あんたまだいたのね', 'toganooEx:今すぐ去った方がいい', 'reimu:再建するつもりじゃないでしょうね',
    'toganooEx:違う！', 'toganooEx:私はお前と戦っている暇はないんだ！', 'reimu:その様子誰と戦っているのよ',
    'toganooEx:邪神、とでも言おうか...', 'reimu:馬鹿ねー私は巫女よ？', 'reimu:その邪神、鎮められないわけないでしょ',
  ].join('|'), `エキストラの中ボスの戦う前（霊夢）: ${r.exMid}`);
  assert(r.s2.includes('kuraishiro:そんなのどうでもいいわ、虫さえいれば私は幸せよ') && !r.s2.some(t => t.includes('全部食べちゃう')), `2面: ${r.s2}`);
  assert(r.s3.includes('reimu:そんなの見えないし、ますます怪しいわ') && !r.s3.includes('reimu:そんなの見えないわ。ますます怪しいわ'), `3面: ${r.s3}`);
  const i = r.s4.indexOf('toganoo:客人かい？誰かを呼んだ覚えはないんだけど');
  assert(i >= 0 && r.s4.slice(i, i + 4).join('|') === [
    'toganoo:客人かい？誰かを呼んだ覚えはないんだけど', 'reimu:この屋敷、やけに人里と似た雰囲気ね',
    'toganoo:当たり前よ、この屋敷はこの辺の古びた家を再生させてつくったものだからな', 'reimu:人の部屋を引っこ抜いて何のためにこんな屋敷を建てたのよ',
  ].join('|'), `4面: ${r.s4}`);
  assert(r.bg, 'エキストラの方位盤の異界より前の背景が、西日の人里と瓦礫（DuskRubbleBG）ではない');
});

test('エンディングのあとにエンドロールが流れ、リザルトへ進む（2.16.0）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {};
    out.roll = STAFF_ROLL.sections.map(sec => `${sec.role}:${sec.names.join('/')}`);
    out.thanks = STAFF_ROLL.thanks;
    Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0 }));
    const g = G;
    Game.setScene(new EndingScene(g));
    // エンディングのページを最後まで送る
    for (let f = 0; f < 3000 && Game.scene instanceof EndingScene; f++) { if (f % 40 === 39) Input.just.shot = true; Game.update(); }
    out.afterEnding = Game.scene.constructor.name;
    // Z を押しているあいだは速く流れる。止まったら Z でリザルト
    Input.debugHold.add('shot');
    let f = 0;
    for (; f < 4000 && !Game.scene.done; f++) Game.update();
    Input.debugHold.delete('shot');
    out.fastFrames = f;
    out.done = Game.scene.done;
    for (let k = 0; k < 70; k++) Game.update();
    Game.draw();
    Input.just.shot = true;
    Game.update();
    out.after = Game.scene.constructor.name;
    return out;
  });
  assert(r.roll.join('|') === [
    '制作:Claude', 'グラフィック:あるるちんちん/はるひ/Me', 'ＢＧＭ:たにゴリラ/はるひ', 'シナリオ:はるひ/Me',
    'システム:はるひ', '企画:はるひ/Me', '出演:かきちぃーキッズ', '原作:東方Project', // 2.23.0：原案 → 企画、出演を足した（ユーザーの指定）
  ].join('|') && r.thanks === '遊んでくれてありがとう', `エンドロールの内容: ${JSON.stringify(r)}`);
  assert(r.afterEnding === 'StaffRollScene', `エンディングのあとがエンドロールではない: ${r.afterEnding}`);
  assert(r.done && r.fastFrames < 700, `早送りで最後まで流れない: ${JSON.stringify(r)}`);
  assert(r.after === 'ResultScene', `エンドロールのあとがリザルトではない: ${r.after}`);
});

test('音声ファイルの曲をデコードしてループで鳴らせる', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = [];
    const ids = Object.keys(SONGS).filter(id => SONGS[id].audio);
    if (!ids.length) return out;
    Sound.unlock();
    for (const id of ids) {
      Sound.playBgm(id);
      const buf = await Sound.decodeAudio(SONGS[id].audio);
      if (!buf || !(buf.duration > 1)) { out.push(`曲 ${id}: 音声をデコードできない`); continue; }
      // ループ用に整えたもの：前後の無音が切れている
      const ch = buf.getChannelData(0), n = Math.floor(buf.sampleRate * 0.05);
      const quiet = arr => arr.every(v => Math.abs(v) < 0.003);
      if (quiet(Array.from(ch.subarray(0, n))) || quiet(Array.from(ch.subarray(ch.length - n)))) out.push(`曲 ${id}: ループの前後に無音が残っている`);
      await new Promise(res => setTimeout(res, 50));
      const s = Sound.song;
      if (!s || !s.src || !s.src.loop || Sound.songId !== id) out.push(`曲 ${id}: ループで鳴っていない`);
      Sound.stopBgm(0.05);
    }
    return out;
  });
  assert(!r.length, r.join('\n    '));
});

test('効果音（2.17.0）：もらった音 a〜o の割り当て・弱いザコは無音・6面のチャージ・6面は中ボスのあとすぐボス戦', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    // ユーザーの指定した割り当て（名前 → 音の文字）
    out.map = Object.fromEntries(Object.entries(SE_SAMPLE).map(([k, v]) => [k, v[0]]));
    // もらった音がすべてデコードでき、始まりに無音がない（鳴らしたときに遅れない）
    Sound.unlock();
    const want = Object.keys(SE_FILES).length;
    for (let i = 0; i < 200 && Object.keys(Sound.seBuf).length < want; i++) await new Promise(res => setTimeout(res, 25));
    out.decoded = Object.keys(Sound.seBuf).sort().join('');
    out.files = Object.keys(SE_FILES).sort().join('');
    out.lateStart = Object.entries(Sound.seBuf)
      .filter(([, b]) => !Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c)).some(ch => Math.abs(ch[0]) > 0.002))
      .map(([k]) => k);
    // 鳴らした効果音を記録する
    const log = [], all = new Set();
    const se = Sound.se;
    Sound.se = function (name, opt) { log.push([G ? G.frame : 0, name]); all.add(name); return se.call(this, name, opt); };
    const names = () => [...new Set(log.map(x => x[1]))];
    const at = n => (log.find(x => x[1] === n) || [null])[0];
    // 弾の音：ふつうは「m」（fire）、se で選べる、silent は鳴らさない。弱いザコ（体力 18 より少ない）の弾は鳴らさない
    Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, practice: true }));
    T.step(5);
    G.cheat = true;
    const shooter = (hp, extra = {}) => {
      log.length = 0;
      spawnEnemy({ x: 100, y: 100, hp, keep: true, drops: {}, ...extra, script: function* (e) { fire({ x: e.x, y: e.y, angle: 1, speed: 1 }); for (;;) yield; } });
      T.step(2);
      return names();
    };
    out.weak = shooter(10);
    out.moderate = shooter(30);
    out.forced = shooter(10, { quiet: false });
    log.length = 0;
    G.tasks.add(swarmStream(-1, 3)); // 4面などの、とても弱い妖精の大群
    T.step(60);
    out.swarm = names();
    log.length = 0;
    fire({ x: 50, y: 50, angle: 1, speed: 1 });
    fire({ x: 50, y: 50, angle: 1, speed: 1, se: 'needle' });
    fire({ x: 50, y: 50, angle: 1, speed: 1, silent: true });
    out.direct = names();
    log.length = 0;
    fireLaser({ x: 100, y: 0, angle: Math.PI / 2, warn: 10, dur: 10, sound: 'laserHand', warnSound: 'charge' });
    T.step(1);
    out.laserWarn = names();
    T.step(10);
    out.laserOn = names();
    // 手・柱のレーザーは「h」
    log.length = 0;
    laserFairy(100, 90);
    wallPillar(1);
    T.step(130);
    out.handPillar = names();
    // ボスの攻撃ごとに、鳴る音を確かめる（Lunatic。攻撃の番号は 1 から。自機は無敵）
    const atk = (boss, phase, frames, stage) => {
      startBossTest({ boss, phase, diff: 3, only: true, ...(stage ? { stage } : {}) });
      G.cheat = true;
      log.length = 0;
      T.step(frames, 30);
      return names();
    };
    out.atk = {
      '1面 通常1（鬼面 k・瓦 m）': [atk('nokiba', 1, 200), ['oni', 'fire']],
      '1面 鬼の視線（点滅 c・発射 m・鬼面 k）': [atk('nokiba', 2, 320), ['charge', 'fire', 'oni']],
      '1面 かきちぃー大炎上（火の玉 o）': [atk('midboss1', 2, 200), ['appear', 'fire']],
      '2面 トカゲの尻尾切り（しっぽ o）': [atk('kuraishiro', 6, 200), ['appear', 'fire']],
      '3面 中ボスの瞬間移動（o）': [atk('namesawaMask', 1, 200), ['appear', 'fire']],
      '3面 主人顔の一服（針 n）': [atk('namesawaMask', 2, 600), ['needle', 'fire']],
      '3面 通常1（現れる小弾 o）': [atk('namesawa', 1, 200), ['appear', 'fire']],
      '3面 通常3（弾を撃つ影 o）': [atk('namesawa', 5, 200), ['appear', 'fire']],
      '4面 通常1（ボスのレーザー f）': [atk('toganoo', 1, 200), ['laserBoss4', 'fire']],
      '4面 玄関から入れ（板 o）': [atk('toganoo', 4, 200), ['appear']],
      '4面 百間継ぎの建て増し（四角 g）': [atk('toganoo', 6, 200), ['summon']],
      '4面 家を支える者の意地（板 o）': [atk('toganoo', 9, 200), ['appear', 'fire']],
      '6面 通常1（手鞠 ピヨン）': [atk('zashiki', 1, 200), ['temari']],
      '6面 隠れ鬼（家 o・家の弾 m）': [atk('zashiki', 9, 200), ['appear', 'fire']],
    };
    // 6面 手鞠唄の数え歌：弾ける前にチャージ（c）、弾けるときは k。チャージのあいだに手鞠はゆっくり止まる
    startBossTest({ boss: 'zashiki', phase: 2, diff: 3, only: true });
    G.cheat = true;
    log.length = 0;
    let speedAtCharge = null, speedBeforeBurst = null;
    for (let f = 0; f < 800 && !log.some(x => x[1] === 'burst'); f++) {
      T.step(1, 30);
      const balls = G.bullets.list.filter(bl => bl.alive && bl.data === 'temari');
      const sp = balls.reduce((s, bl) => s + Math.hypot(bl.evx, bl.evy), 0) / Math.max(1, balls.length);
      if (speedAtCharge === null && log.some(x => x[1] === 'charge')) speedAtCharge = sp;
      if (speedAtCharge !== null && !log.some(x => x[1] === 'burst')) speedBeforeBurst = sp;
    }
    out.temari = { names: names(), charge: at('charge'), burst: at('burst'), speedAtCharge, speedBeforeBurst };
    // 6面 惹符：集めたあとにチャージ（c）、散らばるときは f（2.19.0 でユーザーの指定。2.17.0〜2.18.x は k）
    startBossTest({ boss: 'zashiki', phase: 6, diff: 3, only: true });
    G.cheat = true;
    log.length = 0;
    for (let f = 0; f < 800 && !log.some(x => x[1] === 'spread'); f++) T.step(1, 30);
    out.attract = { names: names(), charge: at('charge'), spread: at('spread'), burst: at('burst') };
    // エキストラ：栂尾が撃たれるとき、上に現れる黄色の球は o、その球が撃つと m、倒されると d
    startBossTest({ stage: 'extra', boss: 'toganooEx', phase: 2, only: true });
    G.cheat = true;
    T.step(160, 30);
    G.boss.hp = G.boss.maxHp * 0.29;
    log.length = 0;
    for (let f = 0; f < 400 && G.bossPhases; f++) T.step(1, 30);
    out.strike = log.map(x => x[1]).filter((n, i, a) => ['appear', 'fire', 'bossdie'].includes(n) && a.indexOf(n) === i);
    // 6面：中ボスを倒すと、すぐボス戦（中ボスのあとに道中の敵は出ない）
    Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 5, practice: true }));
    const g = G;
    g.cheat = true;
    const spawn = window.spawnEnemy;
    let sawMid = false, midGone = null, bossAt = null, spawnedAfterMid = 0, f = 0;
    window.spawnEnemy = o => { if (midGone !== null) spawnedAfterMid++; return spawn(o); };
    while (Game.scene === g && f < 20000 && bossAt === null) {
      if (g.dialogue && f % 6 === 0) Input.just.shot = true;
      const b = g.boss;
      if (b && b.id === 'yanari6') sawMid = true;
      if (b && b.phase && !b.phase.survival && !b.untouchable && b.invincible <= 0) b.hp = 0;
      // 中ボスがいなくなった（逃げ終わると、同じフレームでボスに入れかわる）
      if (sawMid && midGone === null && !(g.boss && g.boss.id === 'yanari6')) midGone = f;
      if (midGone !== null && g.boss && g.boss.id === 'zashiki') bossAt = f;
      Game.update();
      f++;
    }
    window.spawnEnemy = spawn;
    out.stage6 = { sawMid, midGone, bossAt, spawnedAfterMid };
    out.tanUsed = all.has('tan'); // 前の弾の音「tan」は、もう名前では鳴らさない（デコード前の代わりだけ）
    Sound.se = se;
    return out;
  });
  const mapWant = {
    fire: 'm', needle: 'n', oni: 'k', burst: 'k', appear: 'o', charge: 'c', laserHand: 'h', laserBoss4: 'f',
    summon: 'g', bonus: 'a', spell: 'b', bossdie: 'd', extend: 'e', bomb: 'i', pichuun: 'j',
  };
  for (const [k, v] of Object.entries(mapWant)) assert(r.map[k] === v, `効果音 ${k} が「${r.map[k]}」（予定「${v}」）`);
  assert(r.decoded === r.files && r.files.length === 14, `デコードできない音がある: ${r.decoded}（予定 ${r.files}）`);
  assert(!r.lateStart.length, `始まりに無音が残っている音: ${r.lateStart}`);
  assert(!r.weak.includes('fire') && !r.swarm.includes('fire'), `弱いザコの弾が鳴る: ${r.weak} / ${r.swarm}`);
  assert(r.moderate.includes('fire') && r.forced.includes('fire'), `体力がほどほどのザコの弾が鳴らない: ${r.moderate} / ${r.forced}`);
  assert(r.direct.includes('fire') && r.direct.includes('needle') && r.direct.length === 2, `弾の音（se・silent）がちがう: ${r.direct}`);
  assert(r.laserWarn.join() === 'charge' && r.laserOn.includes('laserHand'), `レーザーの音がちがう: ${r.laserWarn} / ${r.laserOn}`);
  assert(r.handPillar.includes('laserHand') && !r.handPillar.includes('laser'), `手・柱のレーザーが「h」にならない: ${r.handPillar}`);
  for (const [label, [got, want]] of Object.entries(r.atk)) {
    assert(want.every(n => got.includes(n)), `${label}：鳴った音 ${got}（予定 ${want}）`);
  }
  assert(r.temari.charge !== null && r.temari.burst !== null && Math.abs(r.temari.burst - r.temari.charge - 60) <= 3,
    `手鞠唄の数え歌：チャージ（c）のあとに弾けない（k）: ${JSON.stringify(r.temari)}`);
  assert(r.temari.speedAtCharge > 1 && r.temari.speedBeforeBurst < r.temari.speedAtCharge * 0.1, `手鞠唄の数え歌：チャージのあいだに手鞠が止まらない: ${JSON.stringify(r.temari)}`);
  assert(r.attract.charge !== null && r.attract.spread !== null && r.attract.burst === null && Math.abs(r.attract.spread - r.attract.charge - 60) <= 3,
    `惹符：集めたあとにチャージ（c）して散らばらない（f）: ${JSON.stringify(r.attract)}`);
  assert(r.strike.join() === 'appear,fire,bossdie', `エキストラ：黄色の球の音の順番がちがう: ${r.strike}（予定 appear,fire,bossdie）`);
  assert(r.stage6.sawMid && r.stage6.bossAt !== null && r.stage6.bossAt - r.stage6.midGone <= 5 && r.stage6.spawnedAfterMid === 0,
    `6面：中ボスのあと、すぐボス戦にならない: ${JSON.stringify(r.stage6)}`);
  assert(!r.tanUsed, '前の弾の音「tan」を名前で鳴らしているところがある');
});

test('4〜6面とエキストラのボスの曲（2.18.0）：もらった曲を入りのあとループ・6面ボスはどの難易度も同じ曲', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = { diff: {} };
    // 6面ボスの曲は、すべての難易度で同じ（2.18.0 でユーザーの指定。前は Lunatic だけ別の曲）
    for (const diff of [0, 1, 2, 3]) {
      startBossTest({ boss: 'zashiki', diff });
      for (let i = 0; i < 5; i++) Game.update();
      out.diff[diff] = Sound.songId;
    }
    out.lunaticSong = 'boss6lunatic' in SONGS || ('boss6lunatic' in BGM_FILES);
    // 曲ごと：音声ファイルで、入り（はじめから流す）のあと loopStart〜loopEnd をくり返す
    Sound.unlock();
    out.songs = {};
    for (const id of ['boss4', 'boss5', 'boss6', 'bossEx']) {
      const def = SONGS[id], f = BGM_FILES[def.audio];
      const buf = await Sound.decodeAudio(def.audio);
      const il = buf && buf.introLoop;
      Sound.playBgm(id);
      await new Promise(res => setTimeout(res, 80));
      const src = Sound.song && Sound.song.src;
      out.songs[id] = {
        audio: def.audio, intro: !!f.intro, len: f.loopEnd - f.loopStart,
        loop: il && [+il.start.toFixed(3), +il.end.toFixed(3), +(il.end - il.start).toFixed(3)], dur: buf && +buf.duration.toFixed(3),
        playing: !!src && src.loop && Math.abs(src.loopStart - il.start) < 0.001 && Math.abs(src.loopEnd - il.end) < 0.001,
      };
      Sound.stopBgm(0.05);
    }
    out.musicRoom = MUSIC_ROOM.join();
    return out;
  });
  assert(Object.values(r.diff).every(id => id === 'boss6'), `6面ボスの曲が難易度で変わる: ${JSON.stringify(r.diff)}`);
  assert(!r.lunaticSong, 'Lunatic だけの6面ボスの曲が残っている');
  for (const [id, s] of Object.entries(r.songs)) {
    assert(s.audio === id && s.intro, `${id}：入りのある音声ファイルの曲ではない: ${JSON.stringify(s)}`);
    assert(s.loop && s.loop[0] > 1 && Math.abs(s.loop[2] - s.len) < 0.01 && Math.abs(s.loop[1] - s.dur) < 0.01, `${id}：ループの範囲がおかしい: ${JSON.stringify(s)}`);
    assert(s.playing, `${id}：入りのあとループするように鳴っていない: ${JSON.stringify(s)}`);
  }
  assert(!r.musicRoom.includes('boss6lunatic') && r.musicRoom.includes('bossEx'), `ミュージックルーム: ${r.musicRoom}`);
});

test('道中の曲（2.18.1）：ループのあいだに小さくならない（もとの音声のフェードアウトはループに入れないか打ち消す）', async ({ page }) => {
  const r = await page.evaluate(async () => {
    Sound.unlock();
    const out = {};
    for (let n = 1; n <= 6; n++) {
      const id = `stage${n}`, def = SONGS[id], f = BGM_FILES[def.audio];
      const buf = await Sound.decodeAudio(def.audio);
      const sr = buf.sampleRate, il = buf.introLoop || { start: 0, end: buf.duration };
      const s = Math.round(il.start * sr), e = Math.round(il.end * sr);
      const chs = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
      // 区間の音の大きさ（dB。ループの中の秒）
      const db = (a, b) => {
        let q = 0;
        for (let i = s + Math.round(a * sr); i < s + Math.round(b * sr); i++) for (const ch of chs) q += ch[i] * ch[i];
        return 10 * Math.log10(q / ((b - a) * sr * chs.length) + 1e-12);
      };
      const len = (e - s) / sr;
      const all = db(0, len);
      out[id] = { fade: f.fadeOut || null, intro: !!f.intro, len: +len.toFixed(2),
        first: +(db(0, 1) - all).toFixed(1), last: +(db(len - 2, len) - all).toFixed(1), lastQ: +(db(len - 0.5, len) - all).toFixed(1) };
    }
    return out;
  });
  for (const [id, s] of Object.entries(r)) {
    // 終わりの 2 秒・最後の 0.5 秒・始まりの 1 秒が、ループ全体より大きく下がらない（2.18.0 までの1面は終わりの2秒が -15dB ほど）
    assert(s.last > -3 && s.lastQ > -6 && s.first > -3, `${id}：ループの終わりか始まりで小さくなる: ${JSON.stringify(s)}`);
  }
  // フェードアウトの入っていた1面・5面は、打ち消してループする。6面は小さいはじめと終わりをループに入れない
  for (const id of ['stage1', 'stage5']) assert(r[id].intro && r[id].fade, `${id}：フェードアウトを打ち消していない: ${JSON.stringify(r[id])}`);
  assert(r.stage6.intro, `stage6：入りのあとループしていない: ${JSON.stringify(r.stage6)}`);
});

test('2.19.0：タイトル・BGM と効果音の大きさ・グレイズの音・攻撃ごとの音・追尾弾をなくした攻撃', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    // タイトル（ユーザーの指定「東方座神鄭」。「鄭」は「邸」の変換ちがいと読んだ）
    out.title = GAME_INFO.title;
    out.docTitle = document.title;
    // 「BGM は効果音以下」は 2.20.1 でユーザーの指定（BGM を 1 として効果音 0.8）に変わった（2.20.1 のテスト）
    // グレイズの音：アイテムの「カッ」の 0.8 倍。重なると大きくなる（2倍まで）
    Sound.unlock();
    const gains = [];
    const cg = Sound.ctx.createGain.bind(Sound.ctx);
    Sound.ctx.createGain = () => { const g = cg(); gains.push(g); return g; };
    // アイテムの「カッ」をふつうに鳴らすときの倍率を 1 とする（2.20.1 から合成音にも大きさの倍率がかかる）
    const item = seLoud(SE_TO_BGM) / SE_SYNTH_PEAK.item;
    const level = n => { gains.length = 0; Sound.grazeN = n; Sound.playGraze(Sound.ctx.currentTime + 0.01); return +(gains[0].gain.value / item).toFixed(3); };
    out.graze = [level(1), level(2), level(3), level(10)];
    Sound.ctx.createGain = cg;
    Sound.grazeN = 0;
    Sound.se('graze'); Sound.se('graze'); Sound.se('graze');
    out.grazeCount = Sound.grazeN;
    Sound.pending.clear(); Sound.grazeN = 0;
    out.oldGraze = 'graze' in SE_DEFS;
    // 攻撃ごとの音：鳴らした効果音を記録する
    const log = [];
    const se = Sound.se;
    Sound.se = function (name, opt) { log.push([G ? G.frame : 0, name]); return se.call(this, name, opt); };
    const run = (id, name, diff, frames, each) => {
      const meta = allStages().flatMap(({ st }) => st.bosses).find(x => x.id === id);
      const k = meta.phases.filter(ph => diff >= (ph.minDiff || 0)).findIndex(ph => ph.name === name) + 1;
      startBossTest({ boss: id, phase: k, diff, only: true });
      G.cheat = true;
      log.length = 0;
      for (let f = 0; f < frames; f++) { Game.update(); if (each) each(f); }
      return log.map(x => x[1]);
    };
    // 2面「軒下の誘蛾灯」：弾ける前に「k」、弾けたときの黄色の円は Hard 4・Lunatic 5
    const ringOrig = window.fireRing;
    for (const diff of [2, 3]) {
      // 弾けたときに灯りの位置から撃つ黄色のリング弾を数える（最初に弾けたときだけ）
      let rings = 0, firstAt = -1;
      window.fireRing = o => {
        if (o.type === 'small' && o.color === 'yellow' && o.x === FIELD_W / 2 && o.y === 210 && (firstAt < 0 || firstAt === G.frame)) { firstAt = G.frame; rings++; }
        return ringOrig(o);
      };
      const names = run('kuraishiro', '灯符「軒下の誘蛾灯」', diff, 420);
      const burstAt = (log.find(x => x[1] === 'burst') || [-1])[0];
      out['yuga' + diff] = { rings, kBefore: burstAt > 0 && burstAt < firstAt, kira: names.includes('kira') };
    }
    window.fireRing = ringOrig;
    // 3面「勝手口からお暇」：移動するたびにチャージ（c）してから撃つ
    out.katte = run('namesawa', '逃符「勝手口からお暇」', 1, 600).filter(n => n === 'charge').length;
    // 6面「誰もが振り向く福の神」：チャージは c、弾が広がるときは f（spread）
    const fuku = run('zashiki', '惹符「誰もが振り向く福の神」', 1, 600);
    out.fuku = { charge: fuku.includes('charge'), spread: fuku.includes('spread'), burst: fuku.includes('burst'), f: SE_SAMPLE.spread[0] };
    Sound.se = se;
    // 追尾弾（自機狙いの弾）を削除した攻撃：台本に自機狙い（aim・aimAt）がなく、全方位弾かワインダーがある
    const phaseOf = (id, name) => allStages().flatMap(({ st }) => st.bosses).find(x => x.id === id).phases.find(ph => ph.name === name);
    const nonOf = (id, n, diff = 3) => allStages().flatMap(({ st }) => st.bosses).find(x => x.id === id).phases.filter(ph => ph.type === 'non' && diff >= (ph.minDiff || 0))[n - 1];
    const noAim = {
      'トカゲの尻尾切り': phaseOf('kuraishiro', '尾符「トカゲの尻尾切り」').script.toString() + cutTail.toString(),
      '3面の通常1': nonOf('namesawa', 1).script.toString(),
      '百鬼夜行の先頭': phaseOf('namesawa', '総大将「百鬼夜行の先頭」').script.toString(),
      '大黒柱の屋台骨': phaseOf('toganoo', '柱符「大黒柱の屋台骨」').script.toString(),
      '家を支える者の意地': phaseOf('toganoo', '家符「家を支える者の意地」').script.toString(),
      '天井裏の大行進の前の通常': nonOf('yanari', 3).script.toString(),
      '天井裏の大行進の後の通常': nonOf('yanari', 4).script.toString(),
      '6面の最初の通常': nonOf('zashiki', 1).script.toString(),
      '足音の次の通常': nonOf('zashiki', 3).script.toString(),
      '座敷童子のいる家': phaseOf('zashiki', '家符「座敷童子のいる家」').script.toString(),
      '艮の鬼門封じ': phaseOf('konjin', '鬼門「艮の鬼門封じ」').script.toString(),
      '金神の遊行の次の通常': nonOf('konjin', 3).script.toString(),
      '八将神の行列': phaseOf('konjin', '遊符「八将神の行列」').script.toString(),
    };
    out.aimLeft = Object.entries(noAim).filter(([, src]) => /\baim\(\)|aimAt\(/.test(src)).map(([k]) => k);
    out.noOmni = Object.entries(noAim).filter(([, src]) => !/omniWinder|omniRings|fireRing/.test(src)).map(([k]) => k);
    // 「全方位弾やワインダーを追加」した攻撃（追尾弾はそのまま）
    const addOmni = {
      '屋根の上から失礼': phaseOf('nokiba', '屋符「屋根の上から失礼」'), '湧き放題の天井裏': phaseOf('kuraishiro', '虫符「湧き放題の天井裏」'),
      '表札の掛け替え': phaseOf('namesawa', '札符「表札の掛け替え」'), '玄関から入れ': phaseOf('toganoo', '戸符「玄関から入れ」'),
      '座敷わらしの足音': phaseOf('zashiki', '福符「座敷わらしの足音」'), '去りゆく家の没落': phaseOf('zashiki', '傾符「去りゆく家の没落」'),
    };
    out.noOmni2 = Object.entries(addOmni).filter(([, ph]) => !/omniWinder|omniRings|ways/.test(ph.script.toString())).map(([k]) => k);
    // 2面の通常3（湧き放題の次）：円に広がったあと、自機を追わない
    out.non3Aim = /aimAt\(/.test(nonOf('kuraishiro', 3).script.toString());
    // 表札の掛け替えは全方位（自機の向きで撃たない）
    out.hyosatsuAim = /\baim\(\)/.test(phaseOf('namesawa', '札符「表札の掛け替え」').script.toString());
    return out;
  });
  assert(r.title === '東方座神邸' && r.docTitle === '東方座神邸', `タイトル: ${JSON.stringify([r.title, r.docTitle])}`);
  assert(JSON.stringify(r.graze) === JSON.stringify([0.8, 1.04, 1.28, 1.6]) && r.grazeCount === 3 && !r.oldGraze, `グレイズの音: ${JSON.stringify(r)}`);
  assert(r.yuga2.rings === 4 && r.yuga3.rings === 5 && r.yuga2.kBefore && r.yuga3.kBefore && !r.yuga3.kira, `誘蛾灯: ${JSON.stringify([r.yuga2, r.yuga3])}`);
  assert(r.katte >= 2, `勝手口からお暇：移動のたびのチャージが ${r.katte} 回`);
  assert(r.fuku.charge && r.fuku.spread && !r.fuku.burst && r.fuku.f === 'f', `福の神の音: ${JSON.stringify(r.fuku)}`);
  assert(!r.aimLeft.length, `自機狙いが残っている: ${r.aimLeft.join('・')}`);
  assert(!r.noOmni.length && !r.noOmni2.length, `全方位弾・ワインダーがない: ${[...r.noOmni, ...r.noOmni2].join('・')}`);
  assert(!r.non3Aim && !r.hyosatsuAim, `2面の通常3か表札の掛け替えが自機を狙う: ${JSON.stringify(r)}`);
});

test('弾のスプライト（試験用。2.19.0）：オプションの「弾の見た目」で img/bullets.png の絵に切りかわる', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    for (let i = 0; i < 200 && !Images.get('bullets'); i++) await new Promise(res => setTimeout(res, 25));
    const img = Images.get('bullets');
    out.loaded = !!img;
    // 画像の大きさが BULLET_SHEET の並びと合っている（行：弾の形、列：色）
    const sizes = BULLET_SHEET.types.map(t => BTYPES[t].size * SPR);
    out.want = [Math.max(...sizes) * BULLET_SHEET.colors.length, sizes.reduce((a, b) => a + b, 0)];
    out.got = img ? [img.naturalWidth, img.naturalHeight] : null;
    // オプション：弾の見た目を Z で切りかえると保存される
    Settings.bulletSprites = false;
    Game.setScene(new OptionScene());
    T.step(5);
    Game.scene.sel = 3;
    Input.just.shot = true;
    T.step(2);
    out.toggled = Settings.bulletSprites;
    out.saved = Store.get('bulletSprites', false);
    // スプライトのときは画像から切り出した絵、標準のときはコードの絵。画像にない弾（瓦など）はいつもコードの絵
    Settings.bulletSprites = false;
    const off = getBulletSprite('ball', 'red'), tileOff = getBulletSprite('tile', 'blue');
    Settings.bulletSprites = true;
    const on = getBulletSprite('ball', 'red'), tileOn = getBulletSprite('tile', 'blue');
    out.differs = off !== on && on.width === off.width;
    out.tileSame = tileOff === tileOn;
    out.sheetKey = spriteCache.has('sheet:ball:red');
    // 撃った弾も切りかわる
    Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, practice: true }));
    T.step(3);
    out.bulletUsesSheet = fire({ x: 100, y: 100, angle: 1, speed: 1, type: 'rice', color: 'blue', silent: true }).sprite === spriteCache.get('sheet:rice:blue');
    Settings.bulletSprites = false;
    Store.remove('bulletSprites');
    return out;
  });
  assert(r.loaded, 'img/bullets.png が読めない');
  assert(JSON.stringify(r.got) === JSON.stringify(r.want), `img/bullets.png の大きさ ${JSON.stringify(r.got)}（並びから ${JSON.stringify(r.want)}）`);
  assert(r.toggled && r.saved, `オプションで切りかわらない: ${JSON.stringify(r)}`);
  assert(r.differs && r.tileSame && r.sheetKey && r.bulletUsesSheet, `弾の絵が切りかわらない: ${JSON.stringify(r)}`);
});

test('2.19.1：重くて処理が止まっても曲の音が抜けない（MML の曲を1秒先まで予約）・効果音の連打の間隔は実際の時間で測る', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {};
    Sound.unlock();
    // MML の曲（1〜3面のボス・タイトル・エキストラの道中）は、いまの時刻から BGM_LOOKAHEAD 秒先までの音を予約する
    const times = [];
    const pi = window.playInstrument;
    window.playInstrument = (S, inst, midi, t, ...rest) => { times.push(t); return pi(S, inst, midi, t, ...rest); };
    Sound.stopBgm(0);
    Sound.playBgm('boss1');
    Sound.schedule();
    window.playInstrument = pi;
    out.lookahead = BGM_LOOKAHEAD;
    out.ahead = times.length ? +(Math.max(...times) - Sound.ctx.currentTime).toFixed(2) : -1;
    Sound.stopBgm(0);
    // 効果音の連打の間隔：音の時計ではなく実際の時間（performance.now）
    out.gapReal = /performance\.now\(\)/.test(Sound.flush.toString()) && !/t - \(this\.lastPlayed/.test(Sound.flush.toString());
    return out;
  });
  assert(r.lookahead >= 1 && r.ahead >= 0.85, `MML の曲の予約が短い（${r.ahead} 秒先まで。予定 ${r.lookahead} 秒）`);
  assert(r.gapReal, '効果音の連打の間隔を、実際の時間で測っていない');
});

test('2.20.1：BGM を 1 として効果音は 0.8（c・k・o・f は 1.3）。もらった音も合成音も、実際に鳴らして測る', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const sr = 44100;
    // いちばん大きいところの 50ms の音量（RMS）
    const peak50 = x => { const w = Math.round(sr * 0.05); let s = 0, best = 0; for (let i = 0; i < x.length; i++) { s += x[i] * x[i]; if (i >= w) s -= x[i - w] * x[i - w]; if (i >= w - 1) best = Math.max(best, s / w); } return Math.sqrt(best); };
    // ゲームと同じ鳴らし方（Sound.playSample / playSynth）で、オフラインの音の処理に鳴らす。効果音のバスは SE_BUS_LEVEL（オプションの音量 1）
    const bufs = {};
    for (const [k, f] of Object.entries(SE_FILES)) {
      const bin = atob(f.data), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      bufs[k] = await new OfflineAudioContext(1, sr, sr).decodeAudioData(bytes.buffer);
    }
    const render = async play => {
      const ctx = new OfflineAudioContext(1, sr * 3.5, sr);
      const S = Object.create(Sound);
      S.ctx = ctx; S.seVoices = {};
      S.seBuf = Object.fromEntries(Object.entries(bufs).map(([k, b]) => [k, trimSilence(ctx, b)]));
      S.seBus = ctx.createGain(); S.seBus.gain.value = SE_BUS_LEVEL; S.seBus.connect(ctx.destination);
      S.echoIn = ctx.createGain();
      const delay = ctx.createDelay(1); delay.delayTime.value = 0.13;
      const fb = ctx.createGain(); fb.gain.value = 0.32;
      const wet = ctx.createGain(); wet.gain.value = 0.4;
      S.echoIn.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(S.seBus); S.echoIn.connect(S.seBus);
      S.noiseBuf = ctx.createBuffer(1, sr, sr); const d = S.noiseBuf.getChannelData(0); for (let i = 0; i < sr; i++) d[i] = Math.random() * 2 - 1;
      const N = 32, re = new Float32Array(N), im = new Float32Array(N);
      for (let n = 1; n < N; n++) im[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * 0.25) * 1.2;
      S.pulseWave = ctx.createPeriodicWave(re, im);
      play(S);
      return peak50((await ctx.startRendering()).getChannelData(0));
    };
    const bgm = BGM_LOUD * BGM_BUS_LEVEL; // BGM の大きさ（オプションの音量 1）
    const out = { sample: {}, synth: {}, ratioBy: {} };
    for (const [name, smp] of Object.entries(SE_SAMPLE)) out.sample[name] = [smp[0], (await render(S => S.playSample(name, smp, 0.01, null))) / bgm];
    // ゲームで鳴らす合成音（雑音の入る音は毎回少しちがうので、3回の平均）
    for (const name of ['shot', 'temari', 'kill', 'item', 'cursor', 'ok', 'cancel', 'pause', 'timeout', 'timeoutLow', 'clear', 'laser', 'kira', 'gishi', 'spark']) {
      let acc = 0;
      for (let k = 0; k < 3; k++) acc += await render(S => S.playSynth(name, 0.01, seRatio(name)));
      out.synth[name] = acc / 3 / bgm;
    }
    out.ratioBy = SE_TO_BGM_BY;
    out.base = SE_TO_BGM;
    out.mul = SE_NAME_MUL;
    // BGM_LOUD は曲のならした大きさ。MML の曲を 3 つ鳴らして、ずれていないか見る（30 秒）
    out.songs = {};
    for (const id of ['title', 'boss1', 'stageEx']) {
      const c = compileSong(SONGS[id]); const len = 30;
      const ctx = new OfflineAudioContext(1, len * 22050, 22050);
      const S = Object.create(Sound); S.ctx = ctx;
      S.noiseBuf = ctx.createBuffer(1, 22050, 22050); const d = S.noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const N = 32, re = new Float32Array(N), im = new Float32Array(N);
      for (let n = 1; n < N; n++) im[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * 0.25) * 1.2;
      S.pulseWave = ctx.createPeriodicWave(re, im); S.echoIn = ctx.destination;
      const g = ctx.createGain(); g.gain.value = SONGS[id].vol ?? 1; g.connect(ctx.destination);
      for (const ev of c.events) if (ev.time < len) playInstrument(S, ev.inst, ev.midi, ev.time, ev.durSec, ev.vol, g);
      const x = (await ctx.startRendering()).getChannelData(0);
      let s = 0; for (const v of x) s += v * v;
      out.songs[id] = Math.sqrt(s / x.length);
    }
    return out;
  });
  // ユーザーの指定：効果音 0.8、c・k・o・f は 1.3
  assert(r.base === 0.8 && JSON.stringify(r.ratioBy) === JSON.stringify({ c: 1.3, k: 1.3, o: 1.3, f: 1.3 }), `倍率: ${r.base} ${JSON.stringify(r.ratioBy)}`);
  const dB = v => 20 * Math.log10(v);
  const bad = [];
  for (const [name, [k, v]] of Object.entries(r.sample)) {
    const want = (r.ratioBy[k] || r.base) * (r.mul[name] ?? 1);
    if (Math.abs(dB(v / want)) > 1) bad.push(`${name}（${k}）${v.toFixed(2)}（予定 ${want}）`);
  }
  // 合成音は雑音でぶれるので ±1.5dB まで
  for (const [name, v] of Object.entries(r.synth)) {
    const want = r.base * (r.mul[name] ?? 1);
    if (Math.abs(dB(v / want)) > 1.5) bad.push(`${name}（合成音）${v.toFixed(2)}（予定 ${want.toFixed(2)}）`);
  }
  assert(!bad.length, `BGM を 1 としたときの効果音の大きさがちがう: ${bad.join(' / ')}`);
  const songBad = Object.entries(r.songs).filter(([, v]) => v < 0.09 || v > 0.16).map(([k, v]) => `${k} ${v.toFixed(3)}`);
  assert(!songBad.length, `曲のならした大きさが BGM_LOUD（0.133）から大きくずれている: ${songBad}`);
});

test('2.20.5：自機の弾は「シュッ」・アイテム／敵を倒した音／自機の弾は 0.7 倍・「o」は高い音を持ち上げた', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const sr = 44100, out = {};
    out.mul = SE_NAME_MUL;
    // 自機の弾の音：長さ（-40dB まで下がるまで）と、音の力の重心（「チッ」は 5000Hz より上だけ、「シュッ」は 2〜6kHz）
    const ctx = new OfflineAudioContext(1, sr * 0.4, sr);
    const S = Object.create(Sound); S.ctx = ctx;
    S.noiseBuf = ctx.createBuffer(1, sr, sr); const d = S.noiseBuf.getChannelData(0); for (let i = 0; i < sr; i++) d[i] = Math.random() * 2 - 1;
    S.echoIn = ctx.destination;
    SE_DEFS.shot(S, 0.01, ctx.destination);
    const x = (await ctx.startRendering()).getChannelData(0);
    let pk = 0; for (const v of x) pk = Math.max(pk, Math.abs(v));
    let last = 0; for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > pk * 0.01) last = i;
    let first = 0; while (Math.abs(x[first]) < pk * 0.01) first++;
    out.shotLen = (last - first) / sr;
    // 0 交差の数から、だいたいの高さ（Hz）
    let zc = 0; for (let i = first + 1; i < last; i++) if ((x[i - 1] < 0) !== (x[i] < 0)) zc++;
    out.shotHz = zc / 2 / ((last - first) / sr);
    // 「o」：埋めこむ前に高い音を持ち上げた（eq）。400Hz より上の音の力の割合
    const f = SE_FILES.o, bin = atob(f.data), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const buf = await new OfflineAudioContext(1, sr, sr).decodeAudioData(bytes.buffer);
    const energy = async hp => {
      const c = new OfflineAudioContext(1, buf.length, sr);
      const s = c.createBufferSource(); s.buffer = buf;
      let node = s;
      if (hp) { const h = c.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = 400; s.connect(h); node = h; }
      node.connect(c.destination); s.start();
      const y = (await c.startRendering()).getChannelData(0);
      let e = 0; for (const v of y) e += v * v; return e;
    };
    out.oHigh = (await energy(true)) / (await energy(false));
    out.oEq = f.eq || '';
    let opk = 0; for (const v of buf.getChannelData(0)) opk = Math.max(opk, Math.abs(v));
    out.oPeak = opk;
    out.appear = SE_SAMPLE.appear[0];
    return out;
  });
  assert(r.mul.item === 0.7 && r.mul.kill === 0.7 && r.mul.shot === 0.7 && !('fire' in r.mul) && !('graze' in r.mul), `0.7 倍にする音: ${JSON.stringify(r.mul)}`);
  assert(r.shotLen > 0.07 && r.shotLen < 0.13, `自機の弾の音の長さ ${r.shotLen.toFixed(3)} 秒（予定 0.1 秒くらいの「シュッ」）`);
  assert(r.shotHz > 1500 && r.shotHz < 5000, `自機の弾の音の高さ ${r.shotHz.toFixed(0)}Hz（予定 2〜4kHz くらい。前の「チッ」は 5000Hz より上）`);
  assert(r.appear === 'o' && r.oEq.includes('treble') && r.oHigh > 0.4 && r.oPeak < 1, `「o」の高い音: ${JSON.stringify(r)}（400Hz より上が 4 割より多く、振幅は 1 未満）`);
});

test('2.20.6：5面道中の梁とエキストラのレーザーに音・霊力が上がったときの音はなし', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = { ex: {}, defaultLaser: [] };
    // エキストラ（栂尾・八重 神世羅）のすべての攻撃で撃つレーザーの音（予告の細い線 silent は除く）
    const orig = window.fireLaser;
    let rec = null;
    window.fireLaser = o => { if (rec && !o.silent) rec.push(o.sound === undefined ? 'laser' : o.sound); return orig(o); };
    for (const id of ['toganooEx', 'konjin']) {
      const meta = allStages().flatMap(({ st }) => st.bosses).find(x => x.id === id);
      meta.phases.forEach((ph, i) => {
        startBossTest({ boss: id, phase: i + 1, diff: 3, only: true });
        G.cheat = true;
        rec = [];
        for (let f = 0; f < 420; f++) Game.update();
        if (rec.length) out.ex[`${id} ${ph.name || '通常' + (i + 1)}`] = [...new Set(rec)];
        if (rec.includes('laser')) out.defaultLaser.push(ph.name || i + 1);
      });
    }
    rec = null;
    window.fireLaser = orig;
    // 5面の道中の落ちてくる梁
    out.beam = fallingBeam(200, true).sound;
    // 霊力が上がる（100 ごと）ときに音を鳴らさない
    const log = [];
    const se = Sound.se;
    Sound.se = function (name, o) { log.push(name); return se.call(this, name, o); };
    G.power = 90; G.addPower(20); G.power = 390; G.addPower(20);
    Sound.se = se;
    out.powerLog = log;
    out.power = G.power;
    out.powerupDefined = 'powerup' in SE_SAMPLE || 'powerup' in SE_DEFS;
    return out;
  });
  assert(r.beam === 'laserHand', `5面の落ちてくる梁の音: ${r.beam}（予定 laserHand ＝ h）`);
  const exSounds = Object.values(r.ex).flat();
  assert(!r.defaultLaser.length && exSounds.includes('laserBoss4'), `エキストラのレーザーの音: ${JSON.stringify(r.ex)}（聞こえにくい合成音 'laser' が残っている: ${r.defaultLaser}）`);
  assert(!r.powerLog.length && r.power === 400 && !r.powerupDefined, `霊力が上がったときに音が鳴る: ${JSON.stringify(r.powerLog)}`);
});

test('2.21.0：背景は暗く色がうすい（弾と見分けやすい）・暗くする層は背景のあと弾の前', async ({ page }) => {
  const r = await page.evaluate(() => {
    const cv = document.createElement('canvas'); cv.width = FIELD_W; cv.height = FIELD_H;
    const c = cv.getContext('2d');
    // 明るさ（平均・上から5%）・明るい点（0.45 より明るい）の割合・色の濃さ（平均）
    const stats = draw => {
      let L = 0, S = 0, n = 0, bright = 0; const Ls = [];
      for (const fr of [200, 900, 1700]) {
        c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
        c.fillStyle = '#000'; c.fillRect(0, 0, FIELD_W, FIELD_H);
        draw(fr);
        const d = c.getImageData(0, 0, FIELD_W, FIELD_H).data;
        for (let i = 0; i < d.length; i += 16) {
          const R = d[i] / 255, Gc = d[i + 1] / 255, B = d[i + 2] / 255, mx = Math.max(R, Gc, B), mn = Math.min(R, Gc, B);
          const l = 0.2126 * R + 0.7152 * Gc + 0.0722 * B;
          L += l; S += mx ? (mx - mn) / mx : 0; n++; Ls.push(l); if (l > 0.45) bright++;
        }
      }
      Ls.sort((a, b) => a - b);
      return { mean: +(L / n).toFixed(3), p95: +Ls[Math.floor(Ls.length * 0.95)].toFixed(3), bright: +(bright / n).toFixed(4), sat: +(S / n).toFixed(3) };
    };
    const out = { stage: {}, spell: {} };
    const stages = [[0, false], [1, false], [2, false], [3, false], [4, false], [5, false], [0, true]];
    for (const [i, ex] of stages) {
      Game.setScene(new GameScene({ difficulty: 1, character: 'reimu', stage: i, extra: ex, practice: true, seed: 3 }));
      const bg = G.bg; let f0 = 0;
      const draw = fr => { while (f0 < fr) { bg.update(); f0++; } bg.draw(c); drawBgVeil(c, bg); };
      out.stage[ex ? 'EX' : `${i + 1}面`] = stats(draw);
      if (ex) { bg.event('compass'); for (let k = 0; k < 300; k++) bg.update(); f0 = 0; out.stage['EX 方位盤'] = stats(draw); }
    }
    for (const kind of Object.keys(SPELL_BG_VEIL)) out.spell[kind] = stats(t => { drawSpellBG(c, kind, t); drawBgVeil(c, null, kind, 1); });
    // ゲームの描画の順番：背景 → 暗くする層 → 弾
    startBossTest({ boss: 'toganoo', phase: 2, diff: 3, only: true });
    G.cheat = true;
    for (let f = 0; f < 120; f++) Game.update();
    const order = [];
    const wrap = (obj, key, name) => { const f = obj[key]; obj[key] = function (...a) { order.push(name); return f.apply(this, a); }; return () => { obj[key] = f; }; };
    const undo = [wrap(G.bg, 'draw', 'bg'), wrap(window, 'drawSpellBG', 'spellBg'), wrap(window, 'drawBgVeil', 'veil'), wrap(G.bullets, 'draw', 'bullets')];
    Game.draw();
    undo.forEach(u => u());
    out.order = order.join(',');
    return out;
  });
  const bad = [];
  // 4面・6面・エキストラ（とそのスペルカードの背景）は、2.22.0 でユーザーの指定「色彩を加えるか、前回のものにする」で色を戻したので、色の濃さは見ない
  const colorful = new Set(['4面', '6面', 'EX', 'EX 方位盤', 'hashira', 'ichimatsu', 'zashiki', 'konjin']);
  for (const [k, v] of Object.entries(r.stage)) {
    const c = colorful.has(k);
    if (v.mean > (c ? 0.18 : 0.16) || v.p95 > (c ? 0.3 : 0.27) || v.bright > 0.003 || (!c && v.sat > 0.305)) bad.push(`${k} ${JSON.stringify(v)}`);
  }
  for (const [k, v] of Object.entries(r.spell)) {
    if (v.mean > 0.15 || v.p95 > 0.32 || v.bright > 0.003 || (!colorful.has(k) && v.sat > 0.68)) bad.push(`スペル ${k} ${JSON.stringify(v)}`);
  }
  assert(!bad.length, `背景が明るすぎる・色が濃すぎる（弾と見分けにくい）:\n    ${bad.join('\n    ')}`);
  assert(r.order === 'bg,spellBg,veil,bullets', `描く順番: ${r.order}（予定 bg,spellBg,veil,bullets）`);
});

test('2.22.0：ちょこっとプレイ（道中 1/3・会話なし・ボスの攻撃を省く）・タイトルの並び・曲名の（）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {};
    out.title = TITLE_ITEMS.map(it => it.id).join(',');
    // ボス戦で残る攻撃（Normal と Lunatic）
    out.left = {};
    for (const st of STAGES) for (const b of st.bosses.filter(x => !x.mid)) {
      const cut = chokottoCut(b.id, b.phases);
      const names = d => b.phases.filter(ph => d >= (ph.minDiff || 0) && !cut.has(ph)).map(ph => ph.type === 'non' ? '通常' : ph.name.replace(/^.*「|」$/g, '')).join('/');
      out.left[b.id] = { n: names(1), l: names(3), cut: cut.size };
    }
    // 道中の長さ：中ボスと会話のあいだを除いた道中のフレーム数を、ふつうとちょこっとプレイでくらべる（全部の面。Normal・無敵・撃たない）。
    // 2.27.0：画面の敵のいちばん多いとき（enemies）も、本編より多くならない（少しの差は見のがす。2.26.x の4面は 2 倍をこえていた）。1面の中ボス（Normal はザコのしくみ）も出る
    const roadFrames = (stage, chokotto) => {
      Game.setScene(new GameScene({ difficulty: 1, character: 'reimu', stage, chokotto, practice: !chokotto, seed: 5 }));
      G.cheat = true;
      let road = 0, all = 0, dlg = 0, enemies = 0, mid = 0;
      for (; all < 60000 && G.inRoad !== false; all++) {
        Game.update();
        if (G.dialogue) { dlg++; G.dialogue.i = G.dialogue.lines.length; G.dialogue.done = true; }
        const m = G.boss || G.enemies.some(e => e.midboss);
        if (G.inRoad && m) mid++;
        if (G.inRoad && !m && !G.dialogue) { road++; enemies = Math.max(enemies, G.enemies.length); }
      }
      return { road, all, dlg, enemies, mid, inRoad: G.inRoad, chokotto: G.chokotto, scene: Game.scene.constructor.name };
    };
    out.road = {};
    for (let st = 0; st < 6; st++) out.road[st + 1] = { normal: roadFrames(st, false), chokotto: roadFrames(st, true) };
    // 会話を飛ばす：台詞は出さず、曲などの演出だけ起こす
    Game.setScene(new GameScene({ difficulty: 1, character: 'reimu', stage: 3, chokotto: true, seed: 5 }));
    const it = G.talk([['reimu', 'normal', 'てすと'], { bgm: 'boss4' }, ['toganoo', 'normal', 'てすと']]);
    const first = it.next();
    out.talk = { done: first.done, dialogue: !!G.dialogue, bgm: Sound.songId || Sound.wantSong, bgmTitle: G.bgmTitle && G.bgmTitle.text };
    // ハイスコアは残さない
    G.score = 99999999; G.hiscoreSaved = null;
    out.hi = G.saveHiScore();
    out.songs = ['boss4', 'boss5', 'boss6', 'bossEx', 'stage4'].map(id => songTitle(id));
    return out;
  });
  assert(r.title === 'start,extra,practice,chokotto,music,manual,feedback,option', `タイトルの並び: ${r.title}`);
  const want = {
    nokiba: '通常/屋根の上から失礼',
    kuraishiro: '通常/家守の夜回り/通常/トカゲの尻尾切り',
    namesawa: '通常/ぬらりくらりの上がり框/表札の掛け替え/通常',
    toganoo: '通常/百間継ぎの建て増し/通常/家を支える者の意地',
    yanari: '通常/夜中の家鳴り/一夜百年の煤払い/座敷様の新しいお家',
    zashiki: '通常/手鞠唄の数え歌/通常/誰もが振り向く福の神/千客万来・家運隆盛/座敷童子のいる家',
  };
  for (const [id, w] of Object.entries(want)) assert(r.left[id] && r.left[id].n === w, `${id} の残る攻撃（Normal）: ${r.left[id] && r.left[id].n}（予定 ${w}）`);
  assert(r.left.nokiba.l.includes('ここから先は私の縄張り') && r.left.zashiki.l.includes('座敷童子の隠れ鬼'), `Hard/Lunatic だけの攻撃は残す: ${JSON.stringify(r.left)}`);
  for (const [st, v] of Object.entries(r.road)) {
    const k = v.chokotto.road / v.normal.road;
    assert(v.normal.inRoad === false && v.chokotto.inRoad === false && v.chokotto.chokotto, `${st}面の道中が終わらない: ${JSON.stringify(v)}`);
    assert(k > 0.25 && k < 0.4 && v.chokotto.dlg === 0, `${st}面の道中の長さ: ふつう ${v.normal.road}・ちょこっと ${v.chokotto.road}（${(k * 100).toFixed(0)}%。予定 1/3）・会話 ${v.chokotto.dlg}`);
    assert(v.chokotto.enemies <= v.normal.enemies * 1.2, `${st}面：画面の敵が本編より多い: ふつう ${v.normal.enemies}・ちょこっと ${v.chokotto.enemies}`);
    assert(v.chokotto.mid > 300, `${st}面：ちょこっとプレイに中ボスが出ない: ${JSON.stringify(v.chokotto)}`);
    if (process.env.ROAD) console.log(`    ${st}面 ${(k * 100).toFixed(0)}%　敵 ${v.normal.enemies}→${v.chokotto.enemies}　中ボス ${v.normal.mid}→${v.chokotto.mid}`);
  }
  assert(r.talk.done && !r.talk.dialogue && r.talk.bgm === 'boss4' && r.talk.bgmTitle && r.talk.bgmTitle.includes('（エレクトリカルヘルステージ・ラストリモート）'), `会話を飛ばす: ${JSON.stringify(r.talk)}`);
  assert(r.hi === false, 'ちょこっとプレイでハイスコアが残る');
  assert(r.songs[0].endsWith('（エレクトリカルヘルステージ・ラストリモート）') && r.songs[1].endsWith('（complete darkness）') && r.songs[2].endsWith('（千年幻想郷・神さびた古戦場）')
    && !r.songs[3].includes('（') && !r.songs[4].includes('（'), `曲名: ${r.songs}`);
});

test('2.23.0：曲名・ミュージックルームは名前だけ・6面「福の神」と通常4は Normal が前の Lunatic、Hard/Lunatic はさらに強い', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {};
    out.titles = ['stage1', 'boss1', 'stageEx', 'bossEx'].map(id => `${String(MUSIC_ROOM.indexOf(id) + 1).padStart(2, '0')}:${SONGS[id].title}`);
    out.comments = Object.keys(SONGS).filter(id => 'comment' in SONGS[id]);
    out.rows = MUSIC_ROOM_ROWS >= MUSIC_ROOM.length;
    // 福の神と通常4：1回目の惹きつけで撒く弾・開く弾の数、開く弾の実際の速さ（speed × 難易度の速さ）、通常4の1回の弾の数と間
    const meta = STAGES[5].bosses.find(x => x.id === 'zashiki');
    const orig = window.fire;
    out.fuku = {};
    for (const d of [0, 1, 2, 3]) {
      const phs = meta.phases.filter(ph => d >= (ph.minDiff || 0));
      const k = phs.findIndex(ph => ph.name === '惹符「誰もが振り向く福の神」');
      // 福の神
      let rec = [], log = [];
      window.fire = o => { rec.push(o.speed); return orig(o); };
      const se = Sound.se;
      Sound.se = function (name, opt) { log.push([rec.length, name]); return se.call(this, name, opt); };
      startBossTest({ boss: 'zashiki', phase: k + 1, diff: d, only: true });
      G.cheat = true;
      for (let f = 0; f < 600 && !log.some(x => x[1] === 'spread'); f++) Game.update();
      const charge = log.find(x => x[1] === 'charge'), spread = log.find(x => x[1] === 'spread');
      const bloom = rec.slice(charge[0], spread[0]);
      const fast = Math.max(...bloom) * bulletSpeedK();
      // 通常4
      rec = []; log = [];
      startBossTest({ boss: 'zashiki', phase: k + 2, diff: d, only: true });
      G.cheat = true;
      const fires = [];
      for (let f = 0; f < 400; f++) { Game.update(); }
      const vol = log.filter(x => x[1] === 'fire').map(x => x[0]);
      Sound.se = se;
      out.fuku[d] = { pulled: charge[0], bloom: bloom.length, fast: +fast.toFixed(3), nonVolley: vol[1] - vol[0], nonVolleys: vol.length };
    }
    window.fire = orig;
    return out;
  });
  assert(r.titles.join() === '02:一晩で朽ちた里,03:早すぎる反抗期,14:金気の精力,15:触らずしても祟りアリ', `曲名: ${r.titles}`);
  assert(!r.comments.length && r.rows, `ミュージックルームの説明欄が残っている: ${r.comments} / 一度に見せる曲 ${r.rows}`);
  const f = r.fuku;
  // Easy はそのまま（撒く 16・開く 5×5）、Normal は前の Lunatic（撒く 32・開く 7×5×2・速さも前の Lunatic）
  assert(f[0].pulled === 16 && f[0].bloom === 25, `Easy の福の神が変わった: ${JSON.stringify(f[0])}`);
  assert(f[1].pulled === 32 && f[1].bloom === 70, `Normal の福の神が前の Lunatic と同じでない: ${JSON.stringify(f[1])}`);
  const oldLunaticFast = 2.2 * 1.12 * 1.2; // 開く弾のいちばん速い弾（2つ目の花の 1.9 + 0.3）× 前の Lunatic の弾の速さ × 6面の速さ
  assert(Math.abs(f[1].fast - oldLunaticFast) < 0.02, `Normal の福の神の弾の速さ ${f[1].fast}（予定 ${oldLunaticFast.toFixed(3)}）`);
  assert(f[2].pulled > f[1].pulled && f[2].bloom > f[1].bloom && f[2].fast > f[1].fast, `Hard が Normal より強くない: ${JSON.stringify(f)}`);
  assert(f[3].pulled > f[2].pulled && f[3].bloom > f[2].bloom && f[3].fast > f[2].fast, `Lunatic が Hard より強くない: ${JSON.stringify(f)}`);
  assert(f[0].nonVolley === 25 && f[1].nonVolley === 35 && f[2].nonVolley === 40 && f[3].nonVolley === 45, `通常4の1回の弾の数: ${JSON.stringify(f)}`);
  assert(f[1].nonVolleys >= f[0].nonVolleys && f[3].nonVolleys >= f[2].nonVolleys && f[2].nonVolleys >= f[1].nonVolleys, `通常4の撃つ間: ${JSON.stringify(f)}`);
});

test('ボスの攻撃をひとつずつ動かせる（Lunatic）', async ({ page }) => {
  // 開発用の startBossTest で、すべてのボス・中ボスの攻撃を1つずつ7秒間動かす（無敵）
  const r = await page.evaluate(() => {
    const out = [];
    for (const { st } of allStages()) {
      for (const b of st.bosses) {
        const n = b.phases.filter(ph => 3 >= (ph.minDiff || 0)).length;
        for (let k = 1; k <= n; k++) {
          startBossTest({ boss: b.id, phase: k, diff: 3, only: true });
          const g = G;
          g.cheat = true;
          let names = new Set();
          for (let f = 0; f < 420 && Game.scene === g; f++) {
            Input.debugHold.add('shot');
            Game.update();
            if (g.boss && g.boss.phase) names.add(g.boss.phase.name || g.boss.phase.type);
            if (f % 20 === 0) Game.draw();
          }
          Input.debugHold.delete('shot');
          const expected = b.phases.filter(ph => 3 >= (ph.minDiff || 0))[k - 1];
          out.push({ boss: b.id, k, ok: names.has(expected.name || expected.type), names: [...names] });
        }
      }
    }
    return out;
  });
  const bad = r.filter(x => !x.ok);
  assert(r.length > 0 && !bad.length, `指定した攻撃が始まらない: ${JSON.stringify(bad)}`);
});

test('URL の ?stage= / ?boss= でボスの攻撃からすぐ始まる', async ({ browser }) => {
  // stage=1 なら1面のボス。2番目の攻撃だけを Lunatic で
  const { page, context, errors } = await openGame(browser, {}, '?stage=1&phase=2&diff=3&only=1');
  try {
    const r = await page.evaluate(() => {
      T.step(200);
      const meta = STAGES[0].bosses.filter(b => !b.mid).pop();
      const second = meta.phases.filter(ph => 3 >= (ph.minDiff || 0))[1];
      return {
        scene: Game.scene.constructor.name, practice: G.practice, diff: DIFF,
        boss: G.boss && G.boss.id, expectedBoss: meta.id,
        phase: G.boss && G.boss.phase && G.boss.phase.name, expectedPhase: second.name, phases: G.bossPhases && G.bossPhases.length,
      };
    });
    assert(r.scene === 'GameScene' && r.practice && r.diff === 3, `始まり方がおかしい: ${JSON.stringify(r)}`);
    assert(r.boss === r.expectedBoss && r.phases === 1 && r.phase === r.expectedPhase, `ボスや攻撃がおかしい: ${JSON.stringify(r)}`);
    assert(!errors.length, errors.join('\n'));
  } finally { await context.close(); }
}, { noPage: true });

test('本編6面とエキストラステージのしくみ', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {};
    const scene = () => Game.scene.constructor.name;
    const press = () => { Input.just.shot = true; T.step(2); };
    const run = (max = 8000) => { const g = Game.scene; let f = 0; while (Game.scene === g && f < max) { Game.update(); f++; } Game.draw(); return scene(); };
    // テスト用の小さな面（道中はすぐ終わり、ボスは3秒の攻撃が1つだけ。ボスの見た目は1面のボスを借りる）
    const bossId = STAGES[0].bosses.filter(bs => !bs.mid).pop().id;
    // 本物のエキストラの面は、しくみを確かめるあいだ外しておく（最後に戻す）
    const realExtra = EXTRA_STAGES.splice(0);
    // 2.19.0 からエキストラははじめから遊べる（EXTRA_UNLOCK.open）。解放の条件のしくみは、open を切って確かめる（最後に戻す）
    const openWas = EXTRA_UNLOCK.open;
    EXTRA_UNLOCK.open = false;
    const mini = name => ({
      name, nameEn: name, bg: STAGES[0].bg, bgm: STAGES[0].bgm,
      bosses: [{ id: bossId, phases: [{ type: 'non', hp: 50, time: 3, *script() { for (;;) yield; } }] }],
      *script() { yield 30; },
      *boss(g) {
        const b = g.spawnStageBoss(bossId, { x: FIELD_W / 2, y: -50 });
        yield* b.moveTo(FIELD_W / 2, 100, 20);
        yield* g.fight(b, this.bosses[0].phases);
        yield* g.bossDown(b);
      },
    });
    out.real = { stages: STAGES.length, main: MAIN_STAGE_COUNT, extra: EXTRA_STAGES.length };
    // エキストラの面がないうちは、URL の ?stage=extra（startBossTest）は何もしない
    out.bossTestNoExtra = startBossTest({ stage: 'extra' });
    // プラクティス：最後の面（6面）は、面があれば始まり、まだなければ選べない
    Game.setScene(new StageSelectScene(1, PLAYER_IDS[0]));
    T.step(12);
    Game.scene.sel = MAIN_STAGE_COUNT - 1;
    press();
    out.practiceLast = scene() === (STAGES[MAIN_STAGE_COUNT - 1] ? 'GameScene' : 'StageSelectScene');
    // タイトル：エキストラスタートは選べない
    Game.setScene(new TitleScene('extra'));
    T.step(12);
    out.titleLocked = Game.scene.items[1].disabled;
    press();
    out.titleLockedScene = scene();
    // 6面までそろっていないうちは、いまある最後の面をクリアするとエンディングで、エキストラは解放しない
    out.lastClear = 'EndingScene';
    out.unlockedEarly = false;
    if (STAGES.length < MAIN_STAGE_COUNT) {
      Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: STAGES.length - 1 }));
      G.tasks.clear();
      G.tasks.add(G.stageClear());
      out.lastClear = run();
      out.unlockedEarly = Store.get('extraUnlocked', false);
    }

    // まだない面があれば仮に足して、解放の条件を確かめる
    while (STAGES.length < MAIN_STAGE_COUNT) STAGES.push(mini(`仮の${STAGES.length + 1}面`));
    const tryUnlock = (diff, mod) => {
      Store.remove('extraUnlocked');
      Game.setScene(new GameScene({ difficulty: diff, character: PLAYER_IDS[0], stage: MAIN_STAGE_COUNT - 1, practice: false }));
      if (mod) mod(G);
      G.unlockExtra();
      return Store.get('extraUnlocked', false);
    };
    out.cond = {
      easy: tryUnlock(0), normal: tryUnlock(1), lunatic: tryUnlock(3),
      continued: tryUnlock(1, g => { g.continues = 1; }), keys: tryUnlock(1, g => { g.usedKeys = true; }),
      practice: tryUnlock(1, g => { g.practice = true; }),
    };
    Store.remove('extraUnlocked');
    // 最後の面（6面）をクリア → エンディング → リザルトに「解放」と出る
    Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: MAIN_STAGE_COUNT - 1 }));
    const g6 = G;
    G.tasks.clear();
    G.tasks.add(G.stageClear());
    out.fullClear = run();
    out.reached = g6.stageIndex + 1;
    out.unlocked = Store.get('extraUnlocked', false);
    out.unlockedNow = g6.extraUnlockedNow;
    Game.setScene(new ResultScene(g6, 'clear'));
    T.step(5);
    // 解放ずみでも、エキストラの面がまだなければ選べない
    Game.setScene(new TitleScene('extra'));
    T.step(12);
    out.titleNoStage = Game.scene.items[1].disabled;

    // エキストラの面を足したつもりで、タイトル → キャラクター選択 → エキストラ → リザルト
    EXTRA_STAGES.push(mini('仮のエキストラ'));
    Game.setScene(new TitleScene('extra'));
    T.step(12);
    out.titleReady = !Game.scene.items[1].disabled;
    press();
    out.afterTitle = `${scene()}:${Game.scene.mode}`;
    T.step(12);
    press();
    const gx = G;
    out.extraGame = { scene: scene(), extra: gx.extra, diff: DIFF, label: gx.stageLabel, power: gx.power, hiKey: gx.hiKey };
    out.extraEnd = `${run()}:${Game.scene.kind}`;
    out.extraHi = Store.get(gx.hiKey, 0) > 0;
    // エキストラはコンティニューできない
    Game.setScene(new GameScene({ difficulty: EXTRA_DIFF, character: PLAYER_IDS[0], stage: 0, extra: true }));
    G.onOutOfLives();
    out.extraOut = `${scene()}:${Game.scene.kind}`;
    // ボスの攻撃を試す機能もエキストラに使える
    out.bossTestExtra = startBossTest({ stage: 'extra' }) && G.extra && DIFF === EXTRA_DIFF;
    // 管理者ページの一覧もエキストラを含めて作れる
    out.all = allStages().map(x => x.short).join(',');
    // はじめから遊べる（2.19.0）：解放していなくてもタイトルで選べ、6面をクリアしても「遊べるようになりました」は出ない
    EXTRA_UNLOCK.open = openWas;
    Store.remove('extraUnlocked');
    Game.setScene(new TitleScene('extra'));
    T.step(12);
    out.openTitle = !Game.scene.items[1].disabled;
    Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: MAIN_STAGE_COUNT - 1 }));
    out.openNotice = G.unlockExtra() || G.extraUnlockedNow;
    out.openFlag = EXTRA_UNLOCK.open;
    EXTRA_STAGES.splice(0, EXTRA_STAGES.length, ...realExtra);
    return out;
  });
  const want = {
    bossTestNoExtra: false, practiceLast: true, titleLocked: true, titleLockedScene: 'TitleScene',
    lastClear: 'EndingScene', unlockedEarly: false,
    fullClear: 'EndingScene', reached: 6, unlocked: true, unlockedNow: true, titleNoStage: true,
    titleReady: true, afterTitle: 'CharacterScene:extra', extraEnd: 'ResultScene:extra', extraHi: true,
    extraOut: 'ResultScene:gameover', bossTestExtra: true,
    openFlag: true, openTitle: true, openNotice: false,
  };
  for (const [k, v] of Object.entries(want)) assert(r[k] === v, `${k} が ${JSON.stringify(r[k])}（予定 ${JSON.stringify(v)}）\n${JSON.stringify(r)}`);
  assert(r.real.main === 6 && r.real.stages <= 6, `本編の面の数: ${JSON.stringify(r.real)}`);
  const c = r.cond;
  assert(!c.easy && c.normal && c.lunatic && !c.continued && !c.keys && !c.practice, `解放の条件がおかしい: ${JSON.stringify(c)}`);
  const x = r.extraGame;
  assert(x.scene === 'GameScene' && x.extra && x.diff === 4 && x.label === 'Extra Stage' && x.power === 400 && x.hiKey.startsWith('hi_4_'), `エキストラの始まり方: ${JSON.stringify(x)}`);
  assert(r.all.endsWith(',5面,6面,Extra'), `面の一覧: ${r.all}`);
});

test('霊夢の誘導弾が目標のまわりを回り続けない', async ({ page }) => {
  // 2.8.0 までは小回りが利かず、目標のすぐ横を通った誘導弾が、そのまわりを何秒も回り続けていた
  const r = await page.evaluate(() => {
    Game.setScene(new GameScene({ difficulty: 1, character: 'reimu', stage: 0, practice: true }));
    const g = G;
    g.tasks.clear(); // 道中は止めておく
    g.cheat = true;
    // 目標：画面の中央にいる、ボスと同じ大きさ（r 22）の倒れない敵（6面で座敷のまわりを回っていたときと同じ形）
    const e = spawnEnemy({ x: FIELD_W / 2, y: 120, hp: 1e9, r: 22, keep: true, drops: {}, script: function* () { for (;;) yield; } });
    // 目標から 50〜60px 離れたところを、目標のまわりを回る向き（右回り・左回り）に飛ぶ誘導弾
    for (let i = 0; i < 24; i++) {
      const a = (i / 12) * TAU, d = 50 + (i % 3) * 5, dir = i < 12 ? 1 : -1;
      const s = new PShot('homing', e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, Math.cos(a + dir * Math.PI / 2) * 11, Math.sin(a + dir * Math.PI / 2) * 11, 0);
      s.target = e;
      g.shots.push(s);
    }
    let maxAge = 0;
    for (let f = 0; f < 300; f++) {
      Game.update();
      for (const s of g.shots) if (s.kind === 'homing') maxAge = Math.max(maxAge, s.frame);
    }
    return { maxAge, left: g.shots.filter(s => s.kind === 'homing').length };
  });
  assert(r.left === 0 && r.maxAge < 150, `誘導弾が回り続けている（いちばん長く残った弾 ${r.maxAge} フレーム、残り ${r.left} 発）`);
});

test('エキストラの中ボス（栂尾）は、体力が30%を切ると金神の弾で倒される', async ({ page }) => {
  const r = await page.evaluate(() => {
    // 家符（中ボスの2つ目の攻撃）だけを試す。自機は無敵
    startBossTest({ stage: 'extra', boss: 'toganooEx', phase: 2, only: true });
    const g = G;
    g.cheat = true;
    T.step(160);
    const b = g.boss, out = { name: b.phase && b.phase.name };
    // 体力が 31% のあいだは、金神の弾は来ない
    b.hp = b.maxHp * 0.31;
    T.step(60);
    out.beforeLow = { struck: !!b.struck, shots: g.enemies.filter(e => e.kind === 'konjinShot').length };
    // 29% にすると、金神の弾が飛んできて倒される（自機には当たらず、自機の弾も効かない）。
    // そのあいだ自機は撃てず（撃つキーを押していても）、画面の敵の弾も消える
    b.hp = b.maxHp * 0.29;
    let sawShot = false, shotHits = true, f = 0, playerShots = 0, enemyBullets = 0, holding = true;
    Input.debugHold.add('shot');
    while (g.bossPhases && f < 400) {
      Game.update(); f++;
      if (f >= 2) {
        playerShots += g.shots.length;
        enemyBullets += g.bullets.list.filter(bl => bl.alive).length;
        holding = holding && g.holdFire && !g.canShoot();
      }
      for (const e of g.enemies) if (e.kind === 'konjinShot') { sawShot = true; shotHits = shotHits && e.noBody && e.untouchable; }
    }
    Input.debugHold.delete('shot');
    out.after = { struck: !!b.struck, sawShot, safe: shotHits, ended: !g.bossPhases, frames: f, hp: b.hp, playerShots, enemyBullets, holding };
    return out;
  });
  assert(r.name === '家符「家を支える者の意地」', `中ボスの攻撃がちがう: ${JSON.stringify(r)}`);
  assert(!r.beforeLow.struck && r.beforeLow.shots === 0, `体力が 30% より多いのに金神の弾が来た: ${JSON.stringify(r)}`);
  assert(r.after.struck && r.after.sawShot && r.after.safe && r.after.ended && r.after.hp <= 0, `金神の弾で倒されない: ${JSON.stringify(r)}`);
  assert(r.after.holding && r.after.playerShots === 0, `金神の弾が飛んでいるあいだに自機が撃てる: ${JSON.stringify(r)}`);
  assert(r.after.enemyBullets === 0, `金神の弾が飛んでいるあいだに敵の弾が残っている: ${JSON.stringify(r)}`);
});

test('エキストラの方違え（凶方へ動くと祟りがたまる）', async ({ page }) => {
  const r = await page.evaluate(() => {
    // 金神の「方違え知らず」で、凶方へ動く／反対へ動く／動かない
    const katatagae = KONJIN_PHASES.findIndex(ph => ph.name === '祟符「方違え知らず」') + 1;
    const run = sign => {
      startBossTest({ stage: 'extra', boss: 'konjin', phase: katatagae, only: true });
      G.cheat = true;
      T.step(120);
      let maxM = 0, n = 0;
      const seen = new Set(G.bullets.list);
      for (let i = 0; i < 240; i++) {
        const k = G.kyou, d = KYOU_DIRS[k.cur ?? 0], p = G.player;
        const s = sign * (Math.floor(i / 60) % 2 ? -1 : 1); // 画面の中で行ったり来たり
        p.x = clamp(p.x + d.x * 2.5 * s, 20, FIELD_W - 20);
        p.y = clamp(p.y + d.y * 2.5 * s, 120, FIELD_H - 20);
        Game.update();
        maxM = Math.max(maxM, G.kyou.meter);
        for (const bl of G.bullets.list) if (!seen.has(bl)) { seen.add(bl); n++; }
      }
      return { maxM, n };
    };
    const still = (() => {
      startBossTest({ stage: 'extra', boss: 'konjin', phase: katatagae, only: true });
      G.cheat = true;
      T.step(360);
      return G.kyou.meter;
    })();
    // 四方塞がり（耐久スペル）では、どこへ動いても祟りがたまる
    const all = (() => {
      const n = KONJIN_PHASES.findIndex(ph => (ph.name || '').includes('四方塞がり')) + 1;
      startBossTest({ stage: 'extra', boss: 'konjin', phase: n, only: true });
      G.cheat = true;
      T.step(100);
      let m = 0;
      for (let i = 0; i < 160; i++) { G.player.x = 100 + (i % 80) * 2; Game.update(); m = Math.max(m, G.kyou.meter); }
      return { cur: G.kyou.cur, m };
    })();
    // 金神のいる方角（'boss'）は、自機から見たボスの向き
    const dirs = [dirIndexOf(-Math.PI / 2), dirIndexOf(0), dirIndexOf(Math.PI / 2), dirIndexOf(Math.PI), dirIndexOf(-Math.PI / 4)];
    return { toward: run(1), still, all, dirs };
  });
  assert(r.toward.maxM > 0.4, `凶方へ動いても祟りがたまらない: ${JSON.stringify(r)}`);
  assert(r.still === 0, `動かないのに祟りがたまった: ${JSON.stringify(r)}`);
  assert(r.all.cur === -1 && r.all.m > 0.4, `四方塞がりで祟りがたまらない: ${JSON.stringify(r)}`);
  assert(r.dirs.join() === '0,2,4,6,1', `方角の番号がおかしい: ${r.dirs}`);
});

test('フィードバック（タイトルで選ぶと Google フォームを新しいタブで開く。入力欄はない）', async ({ page }) => {
  // 開いたリンクは window.open を差しかえて受け取る（開けたときは、開いたページのかわりのものを返す）
  const pick = () => page.evaluate(() => { Game.setScene(new TitleScene('feedback')); T.step(20); Input.just.shot = true; T.step(2); });
  await page.evaluate(() => {
    window.__opened = [];
    window.__win = null;
    window.__blocked = false;
    window.open = (url, target) => { window.__opened.push({ url, target }); if (window.__blocked) return null; window.__win = { opener: 'game' }; return window.__win; };
  });
  await pick();
  let r = await page.evaluate(() => ({
    scene: Game.scene.constructor.name, opened: Game.scene.opened, calls: window.__opened.slice(), opener: window.__win && window.__win.opener,
    form: FEEDBACK_FORM_URL, textarea: !!document.querySelector('#feedbackUI textarea'), buttons: [...document.querySelectorAll('#feedbackUI .feedback-btn')].map(e => e.textContent),
  }));
  assert(r.scene === 'FeedbackScene', `タイトルからフィードバックの画面にならない: ${r.scene}`);
  assert(r.form.startsWith('https://docs.google.com/forms/d/e/1FAIpQLSfDBNbPbbizDXSobJ0g4-6htzpTe1XkT0u8hS-oSG8SIoxtrg/viewform'), `フォームのリンク: ${r.form}`);
  assert(r.calls.length === 1 && r.calls[0].url === r.form && r.calls[0].target === '_blank' && r.opened === true, `選んだときにフォームを開いていない: ${JSON.stringify(r)}`);
  assert(r.opener === null, '開いたページから、このページを触れるままになっている');
  assert(!r.textarea && r.buttons.join() === 'フォームを開く,戻る', `入力欄が残っているか、ボタンがちがう: ${JSON.stringify(r)}`);
  // ブラウザがポップアップを止めたとき：知らせを出し、「フォームを開く」ボタンで開きなおせる
  await page.evaluate(() => { window.__blocked = true; T.step(12); });
  await page.click('#feedbackUI .feedback-btn:nth-of-type(1)');
  r = await page.evaluate(() => { T.step(1); return { opened: Game.scene.opened, calls: window.__opened.length }; });
  assert(r.opened === false && r.calls === 2, `止められたとき: ${JSON.stringify(r)}`);
  await page.evaluate(() => { window.__blocked = false; });
  await page.click('#feedbackUI .feedback-btn:nth-of-type(1)');
  r = await page.evaluate(() => { T.step(1); return { opened: Game.scene.opened, calls: window.__opened.length }; });
  assert(r.opened === true && r.calls === 3, `ボタンで開きなおせない: ${JSON.stringify(r)}`);
  // キャンバスでは Z でもう一度開き、X で戻る
  await page.evaluate(() => Game.canvas.focus());
  await page.keyboard.press('KeyZ');
  r = await page.evaluate(() => { T.step(2); return window.__opened.length; });
  assert(r === 4, `Z で開きなおせない: ${r}`);
  await page.keyboard.press('KeyX');
  r = await page.evaluate(() => { T.step(2); return { scene: Game.scene.constructor.name, ui: !!document.getElementById('feedbackUI') }; });
  assert(r.scene === 'TitleScene' && !r.ui, `X で戻らない: ${JSON.stringify(r)}`);
  // ボタンを選んでいるときは Esc で戻る
  await pick();
  await page.focus('#feedbackUI .feedback-btn:nth-of-type(2)');
  await page.keyboard.press('Escape');
  r = await page.evaluate(() => { T.step(2); return Game.scene.constructor.name; });
  assert(r === 'TitleScene', `Esc で戻らない: ${r}`);
  // フォームのリンクがないとき（または https でないとき）は、タイトルの「フィードバック」を選べない
  r = await page.evaluate(() => {
    const before = window.__opened.length;
    const bad = u => { Feedback.formUrl = u; return Feedback.hasForm; };
    const res = { empty: bad(''), js: bad('javascript:alert(1)'), http: bad('http://example.com/') };
    Game.setScene(new TitleScene('feedback'));
    T.step(20);
    Input.just.shot = true;
    T.step(2);
    res.scene = Game.scene.constructor.name;
    res.disabled = Game.scene.items[TITLE_ITEMS.findIndex(it => it.id === 'feedback')].disabled;
    res.calls = window.__opened.length - before;
    Feedback.formUrl = FEEDBACK_FORM_URL;
    return res;
  });
  assert(!r.empty && !r.js && !r.http && r.scene === 'TitleScene' && r.disabled && r.calls === 0, `リンクがないとき: ${JSON.stringify(r)}`);
});

test('管理者ページ（PIN・キー・各ページ）', async ({ page }) => {
  await page.mouse.click(20, 12);
  await page.waitForSelector('#adminPin');
  // PIN は3段階（2.20.0）。まちがいは1つ目〜3つ目を合わせて3回でロック（まちがいのPINは、正しいPINの1けた目を変えたもの）
  const pins = await page.evaluate(() => ADMIN_PINS);
  assert(pins.join() === '114514,810,4545', `PIN: ${pins}`);
  const wrong = pin => (pin[0] === '9' ? '0' : '9') + pin.slice(1);
  const title = () => page.$eval('.admin-title', e => e.textContent);
  const typePin = async v => { await page.focus('#adminPin'); await page.keyboard.type(v); };
  await typePin(wrong(pins[0]));
  await typePin(wrong(pins[0]));
  await typePin(pins[0]);
  assert((await title()).includes('2/3'), `1つ目が合っても2つ目にならない: ${await title()}`);
  await typePin(wrong(pins[1]));
  assert((await title()).includes('1/3'), `2つ目をまちがえても1つ目に戻らない: ${await title()}`);
  assert(await page.evaluate(() => document.getElementById('adminPin').disabled), 'PINを3回まちがえてもロックされない');
  await page.evaluate(() => { Store.remove('adminLock'); Admin.memLock = 0; });
  await page.waitForFunction(() => !document.getElementById('adminPin').disabled, null, { polling: 100, timeout: 3000 });
  const waitTitle = t => page.waitForFunction(t => document.querySelector('.admin-title').textContent.includes(t), t, { polling: 50, timeout: 3000 });
  await typePin(pins[0]);
  await waitTitle('2/3');
  await typePin(pins[1]);
  await waitTitle('3/3');
  // 3つ目をまちがえても1つ目からやり直し（まちがいは1回目なのでロックしない）
  await typePin(wrong(pins[2]));
  await waitTitle('1/3');
  assert(!(await page.evaluate(() => document.getElementById('adminPin').disabled)), '3つ目を1回まちがえただけでロックされた');
  await typePin(pins[0]);
  await waitTitle('2/3');
  await typePin(pins[1]);
  await waitTitle('3/3');
  assert(!(await page.$('#adminKey')), '3つ目を入れる前にキー入力になった');
  await typePin(pins[2]);
  await page.waitForSelector('#adminKey');
  const key = async ch => { await page.focus('#adminKey'); await page.keyboard.type(ch); return page.evaluate(() => ({ msg: document.querySelector('.admin-keymsg').textContent, all: Cheats.allOn(), any: Cheats.anyOn() })); };
  let k = await key('f');
  assert(k.all && k.msg === 'F：ON', `F ですべてONにならない: ${JSON.stringify(k)}`);
  k = await key('F');
  assert(!k.any && k.msg === 'F：OFF', `もう一度 F ですべてOFFにならない: ${JSON.stringify(k)}`);
  k = await key('x');
  assert(!k.any && k.msg === '', `割り当てのない文字で何か表示された: ${JSON.stringify(k)}`);
  const leaked = await page.evaluate(() => Object.values(CHEAT_KEYS).some(d => document.getElementById('adminOverlay').textContent.includes(d.label)));
  assert(!leaked, 'キー入力画面にキーの説明が出ている');
  // メニュー
  await page.click('.admin-btn-top');
  const menu = await page.$$eval('.admin-menu button', bs => bs.map(b => b.textContent));
  assert(menu.join() === 'データベース,キャラクター一覧,プログラム,フィードバック', `メニュー: ${menu}`);
  // データベース
  await page.click('.admin-menu button:nth-child(1)');
  const db = await page.evaluate(() => ({ text: document.querySelector('.admin-body').textContent, keys: Object.keys(CHEAT_KEYS).length }));
  assert(db.text.includes('キーの一覧') && db.text.includes('すべて'), 'データベースにキーの一覧がない');
  // キャラクター一覧と拡大表示
  await page.click('.admin-back');
  await page.click('.admin-menu button:nth-child(2)');
  const cards = await page.$$('.admin-card');
  assert(cards.length >= 10, `キャラクターが少ない: ${cards.length}`);
  await cards[2].click();
  const z1 = await page.textContent('.admin-zoomname');
  await page.keyboard.press('ArrowRight');
  const z2 = await page.textContent('.admin-zoomname');
  assert(z1 && z2 && z1 !== z2, `拡大表示で切り替えられない: ${z1} → ${z2}`);
  await page.keyboard.press('Escape');
  const afterEsc = await page.evaluate(() => ({ zoom: !!document.querySelector('.admin-zoom'), admin: !document.getElementById('adminOverlay').hidden }));
  assert(!afterEsc.zoom && afterEsc.admin, 'Escで拡大表示だけが閉じない');
  // プログラム
  await page.click('.admin-back');
  await page.click('.admin-menu button:nth-child(3)');
  await page.waitForFunction(() => document.querySelector('.admin-codeinfo').textContent !== '読み込み中…', null, { polling: 50 });
  const files = await page.$$eval('.admin-file', bs => bs.length);
  const scripts = await page.evaluate(() => document.querySelectorAll('script[src], script[data-file]').length);
  assert(files === scripts, `プログラムのファイル数 ${files}（スクリプト ${scripts}）`);
  // フィードバック（Google フォームのリンクと、届いた文の読みかた）
  await page.click('.admin-back');
  await page.click('.admin-menu button:nth-child(4)');
  const fb = await page.evaluate(() => ({ text: document.querySelector('.admin-body').textContent, href: (document.querySelector('.admin-body a.admin-link') || {}).href, form: FEEDBACK_FORM_URL }));
  assert(fb.text.includes('Google フォーム') && fb.text.includes('「回答」') && fb.href === fb.form, `フィードバックのページ: ${JSON.stringify(fb)}`);
  await page.click('.admin-back');
  await page.keyboard.press('Escape');
  assert(await page.evaluate(() => document.getElementById('adminOverlay').hidden && !Input.suspended), 'Escで管理者ページが閉じない');
});

test('ハイスコアの保存（キー・コンティニュー・プラクティスは保存しない）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const play = (opts, score, setup) => {
      Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, ...opts }));
      T.step(3);
      if (setup) setup(G);
      G.score = score;
      G.finish(opts.practice ? 'practice' : 'gameover');
      T.step(3);
      return [G.hiscoreSaved, Store.get(`hi_1_${PLAYER_IDS[0]}`, 0)];
    };
    const res = {};
    res.normal = play({}, 123450);
    res.cont = play({}, 999990, g => { g.continues = 1; });
    res.practice = play({ stage: 1, practice: true }, 999990);
    Cheats.set('lives', true);
    res.keys = play({}, 999990);
    Cheats.set('lives', false);
    res.lower = play({}, 1000);
    // アカウントの記録は残っていない（保存データの形式 2 で消した）
    res.oldData = ['accounts', 'currentUser', 'onlineSession', 'onlineMe', 'onlinePlayers'].filter(k => localStorage.getItem(Store.prefix + k) !== null);
    return res;
  });
  assert(r.normal[0] === true && r.normal[1] === 123450, `ふつうのプレイ: ${r.normal}`);
  for (const k of ['cont', 'practice', 'keys', 'lower']) assert(r[k][0] === false && r[k][1] === 123450, `${k}: ${r[k]}`);
  assert(!r.oldData.length, `アカウントの記録が残っている: ${r.oldData}`);
});

test('前のゲーム（東方星降夜）の記録は消さず、設定だけを写す', async ({ browser }) => {
  // 前のゲームは 'hoshifuru.'、いまのゲームは 'zashiki.' で保存する
  const { page, context, errors } = await openGame(browser, {}, '', ctx => ctx.addInitScript(() => {
    if (localStorage.getItem('hoshifuru.saveVersion') === null) {
      localStorage.setItem('hoshifuru.saveVersion', '2');
      localStorage.setItem('hoshifuru.bgmVol', '0.3');
      localStorage.setItem('hoshifuru.lives', '5');
      localStorage.setItem('hoshifuru.hi_1_reimu', '5000');
      localStorage.setItem('hoshifuru.extraUnlocked', 'true');
    }
  }));
  try {
    const r = await page.evaluate(() => ({
      prefix: Store.prefix, bgm: Store.get('bgmVol', null), lives: Settings.lives,
      hi: Store.get('hi_1_reimu', 0), extra: Store.get('extraUnlocked', false), version: Store.get('saveVersion', 0), latest: SAVE_VERSION,
      oldHi: localStorage.getItem('hoshifuru.hi_1_reimu'), oldVol: localStorage.getItem('hoshifuru.bgmVol'),
    }));
    assert(r.prefix === 'zashiki.' && r.version === r.latest, `保存の頭か形式がおかしい: ${JSON.stringify(r)}`);
    assert(r.bgm === 0.3 && r.lives === 5, `設定が写っていない: ${JSON.stringify(r)}`);
    assert(r.hi === 0 && r.extra === false, `前のゲームの記録が写っている: ${JSON.stringify(r)}`);
    assert(r.oldHi === '5000' && r.oldVol === '0.3', `前のゲームの記録が消えた: ${JSON.stringify(r)}`);
    assert(!errors.length, errors.join('\n'));
  } finally { await context.close(); }
}, { noPage: true });

test('スペルカードの名前を変えても、取得履歴は新しい名前に写る（保存データの形式 4・5）', async ({ browser }) => {
  // 2.12.0 で名前を変えた3枚と、2.14.0 で名前を変えた1枚。'難易度:自機:スペル名' の名前だけが変わり、ほかの履歴はそのまま
  const { page, context, errors } = await openGame(browser, {}, '', ctx => ctx.addInitScript(() => {
    if (localStorage.getItem('zashiki.saveVersion') === null) {
      localStorage.setItem('zashiki.saveVersion', '3');
      localStorage.setItem('zashiki.spells', JSON.stringify({
        '3:reimu:ラストスペル「座敷童子のいる家」': { got: 2, tried: 5 },
        '4:marisa:耐久スペル「四方塞がり」': { got: 1, tried: 1 },
        '4:reimu:ラストスペル「金神七殺」': { got: 0, tried: 3 },
        '1:reimu:瓦符「鬼瓦の睨み」': { got: 1, tried: 3 },
        '2:marisa:屋符「屋根の上から失礼」': { got: 2, tried: 2 },
      }));
    }
  }));
  try {
    const r = await page.evaluate(() => ({ spells: Store.get('spells', {}), version: Store.get('saveVersion', 0), latest: SAVE_VERSION }));
    const want = {
      '3:reimu:家符「座敷童子のいる家」': { got: 2, tried: 5 },
      '4:marisa:末符「四方塞がり」': { got: 1, tried: 1 },
      '4:reimu:神罰「七殺」': { got: 0, tried: 3 },
      '1:reimu:瓦符「鬼の視線」': { got: 1, tried: 3 },
      '2:marisa:屋符「屋根の上から失礼」': { got: 2, tried: 2 },
    };
    assert(JSON.stringify(Object.keys(r.spells).sort()) === JSON.stringify(Object.keys(want).sort()), `履歴の名前が写っていない: ${JSON.stringify(r)}`);
    for (const [k, v] of Object.entries(want)) assert(r.spells[k].got === v.got && r.spells[k].tried === v.tried, `履歴の数がちがう: ${k} ${JSON.stringify(r.spells[k])}`);
    assert(r.version === r.latest, `保存データの形式が最新になっていない: ${JSON.stringify(r)}`);
    assert(!errors.length, errors.join('\n'));
  } finally { await context.close(); }
}, { noPage: true });

test('キーの効果', async ({ page }) => {
  const r = await page.evaluate(() => {
    const res = {};
    const start = ch => { Game.setScene(new GameScene({ difficulty: 1, character: ch || PLAYER_IDS[0], stage: 0 })); T.step(5); return G; };
    // H・B
    Cheats.set('lives', true); Cheats.set('bombs', true);
    let g = start();
    T.step(3);
    res.hb = [g.lives, g.bombs, g.usedKeys];
    Cheats.set('lives', false); Cheats.set('bombs', false);
    // C：被弾しても残機が減らない
    Cheats.set('noLoss', true);
    g = start();
    const lives = g.lives;
    g.player.invuln = 0;
    g.player.hit(g);
    T.step(120);
    res.c = [g.misses, g.lives === lives];
    Cheats.set('noLoss', false);
    // R：1秒おきにボム（ボムは減らない）。自機ごとに確かめる
    Cheats.set('autoBomb', true);
    res.r = PLAYER_IDS.map(id => {
      g = start(id);
      const bombs = g.bombs;
      T.step(250);
      return g.player.extraBombs.length >= 1 && g.bombs === bombs;
    });
    Cheats.set('autoBomb', false);
    // S：2倍速、I：自機2倍速
    Cheats.set('speed', true); Cheats.set('playerSpeed', true);
    g = start();
    const f0 = g.frame, x0 = g.player.x;
    Input.debugHold.add('left'); T.step(1); Input.debugHold.delete('left');
    res.si = [g.frame - f0, Math.round(x0 - g.player.x)];
    Cheats.set('speed', false); Cheats.set('playerSpeed', false);
    // K：自機の攻撃の威力が2倍（ボムは変わらない）
    const dealt = () => {
      g = start();
      const e = spawnEnemy({ x: 100, y: 100, hp: 1000, keep: true, drops: {}, script: function* () { for (;;) yield; } });
      g.damageEnemy(e, 5);
      g.damageEnemy(e, 5, true);
      return 1000 - e.hp;
    };
    const k0 = dealt();
    Cheats.toggle('K');
    const k1 = dealt();
    Cheats.toggle('K');
    res.k = [k0, k1];
    // Y：無敵。弾・レーザー・敵の体を自機に重ねても被弾しない（キーなしなら同じ置き方で被弾することも確かめる）
    const touched = kind => {
      g = start();
      const p = g.player;
      p.invuln = 0;
      if (kind === 'bullet') fire({ x: p.x, y: p.y, speed: 0, delay: 0, silent: true });
      if (kind === 'laser') fireLaser({ x: p.x, y: p.y - 120, angle: Math.PI / 2, warn: 0, dur: 600, silent: true });
      if (kind === 'enemy') spawnEnemy({ x: p.x, y: p.y, hp: 100000, keep: true, drops: {}, script: function* () { for (;;) yield; } });
      T.step(40);
      return p.state !== 'normal' || g.misses > 0;
    };
    const kinds = ['bullet', 'laser', 'enemy'];
    res.y0 = kinds.map(touched);
    Cheats.toggle('Y');
    res.y1 = kinds.map(touched);
    Cheats.toggle('Y');
    // V：ゲーム中に入れるとボス戦へ
    g = start();
    T.step(600);
    Cheats.toggle('V');
    T.step(120);
    res.v = g.boss ? g.boss.id : null;
    res.vExpected = STAGES[0].bosses.filter(b => !b.mid).pop().id;
    Cheats.toggle('V');
    // D：パリピ
    Cheats.toggle('D'); T.step(3);
    res.d1 = Game.canvas.style.filter !== '';
    Cheats.toggle('D'); T.step(1);
    res.d2 = Game.canvas.style.filter === '';
    // E：はじめからエキストラ（面があるときだけ遊べる。解放したことは保存しない）。
    // 2.19.0 からエキストラははじめから遊べる（EXTRA_UNLOCK.open）ので、キーの効果は open を切って確かめる
    const openWas = EXTRA_UNLOCK.open;
    EXTRA_UNLOCK.open = false;
    const realExtra = EXTRA_STAGES.length;
    EXTRA_STAGES.push({ name: '仮', nameEn: 'test', bg: STAGES[0].bg, bgm: STAGES[0].bgm, bosses: [], *script() {}, *boss() {} });
    res.e0 = extraPlayable();
    Cheats.toggle('E');
    res.e1 = extraPlayable();
    res.eSaved = Store.get('extraUnlocked', false);
    Cheats.toggle('E');
    res.e2 = extraPlayable();
    EXTRA_STAGES.length = realExtra;
    EXTRA_UNLOCK.open = openWas;
    // F：すべて
    Cheats.toggle('F');
    res.f1 = Cheats.allOn();
    Cheats.toggle('F');
    res.f2 = !Cheats.anyOn();
    return res;
  });
  assert(r.hb[0] === 8 && r.hb[1] === 8 && r.hb[2], `H・B: ${r.hb}`);
  assert(r.c[0] === 1 && r.c[1], `C: ${r.c}`);
  assert(r.r.every(Boolean), `R: ${r.r}`);
  assert(r.si[0] === 2 && r.si[1] === 18, `S・I: ${r.si}`);
  assert(r.v === r.vExpected, `V: ${r.v}（予定 ${r.vExpected}）`);
  assert(r.k[0] === 10 && r.k[1] === 15, `K: 威力が2倍にならない（ショット5＋ボム5の合計 ${r.k}。予定 10 → 15）`);
  assert(r.y0.every(Boolean), `Y: キーなしで弾・レーザー・敵に重ねても被弾しない（テストの置き方の誤り）: ${r.y0}`);
  assert(!r.y1.some(Boolean), `Y: 無敵なのに被弾した（弾・レーザー・敵）: ${r.y1}`);
  assert(r.d1 && r.d2, 'D: 画面の色が変わらない、または元に戻らない');
  assert(r.f1 && r.f2, 'F: すべてON / OFF にならない');
  assert(!r.e0 && r.e1 && !r.e2 && !r.eSaved, `E: ${[r.e0, r.e1, r.e2, r.eSaved]}`);
});

test('マウスはキー「M」のときだけ自機を動かせる', async ({ page }) => {
  const box = await page.evaluate(() => { const b = Game.canvas.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
  const L = (lx, ly) => [box.x + lx * box.w / 640, box.y + ly * box.h / 480];
  const drag = async () => {
    await page.evaluate(() => { Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0 })); T.step(80); });
    const p0 = await page.evaluate(() => [G.player.x, G.player.y]);
    await page.mouse.move(...L(200, 400));
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) { await page.mouse.move(...L(200 - i * 6, 400 - i * 4)); await page.evaluate(() => T.step(1)); }
    await page.mouse.up();
    await page.evaluate(() => T.step(1));
    const p1 = await page.evaluate(() => [G.player.x, G.player.y]);
    return Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  };
  assert((await drag()) === 0, 'キーなしでマウスで自機が動いた');
  await page.evaluate(() => Cheats.toggle('M'));
  assert((await drag()) > 20, 'キー「M」でもマウスで自機が動かない');
  await page.evaluate(() => Cheats.toggle('M'));
});

// ------------------------------------------------------------
//  2.24.0：手応えと見やすさ・続けて遊びやすく・スマホ
// ------------------------------------------------------------
const PHONE_WIDE = { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true };
const PHONE_TALL = { viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true };

// 別の端末の設定でゲームを開いて調べる（終わったら閉じる。ページのエラーも失敗にする）
async function withGame(browser, options, fn, query = '', setup = null) {
  const game = await openGame(browser, options, query, setup);
  try {
    await game.page.evaluate(() => { document.getElementById('start').hidden = true; });
    await fn(game);
    assert(!game.errors.length, `エラーが出た:\n    ${game.errors.join('\n    ')}`);
  } finally {
    await game.context.close();
  }
}

test('2.24.0：一時停止中は BGM が小さくなり、M を2回押しても小さいまま・再開や画面の移動で戻る', async ({ page }) => {
  const r = await page.evaluate(() => {
    Sound.unlock();
    Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, seed: 1 }));
    T.step(30);
    const v = () => Sound.bgmBus.gain.value, o = { before: v() };
    G.openPause(); o.paused = v();
    Sound.toggleMute(); o.muted = v(); Sound.toggleMute(); o.unmuted = v();
    G.closePause(); o.resumed = v();
    G.openPause(); Game.setScene(new TitleScene()); o.title = v();
    return o;
  });
  const same = (a, b) => Math.abs(a - b) < 1e-6;
  assert(r.paused > 0 && r.paused < r.before * 0.5, `一時停止で小さくならない: ${JSON.stringify(r)}`);
  assert(r.muted === 0 && same(r.unmuted, r.paused), `M を2回押すと元の大きさに戻る: ${JSON.stringify(r)}`);
  assert(same(r.resumed, r.before) && same(r.title, r.before), `再開・タイトルで元に戻らない: ${JSON.stringify(r)}`);
});

test('2.24.0：リザルトから「もう一度」「面を選びなおす」「タイトルへ」・タイトルには遊んだ種類の項目を選んで戻る', async ({ page }) => {
  const r = await page.evaluate(() => {
    const press = a => { Input.just[a] = true; Game.update(); };
    const wait = n => { for (let i = 0; i < n; i++) Game.update(); };
    const open = (opts, kind) => {
      Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, ...opts }));
      Game.setScene(new ResultScene(G, kind));
    };
    const where = () => {
      const s = Game.scene;
      if (s instanceof GameScene) return `game:${[s.practice && 'p', s.chokotto && 'c', s.extra && 'x'].filter(Boolean).join('')}`;
      if (s instanceof TitleScene) return `title:${TITLE_ITEMS[s.sel].id}`;
      return s.constructor.name;
    };
    const ex = { extra: true, difficulty: EXTRA_DIFF };
    const cases = {
      practice: [{ practice: true }, 'practice'], practiceOver: [{ practice: true }, 'gameover'],
      main: [{}, 'gameover'], chokotto: [{ chokotto: true }, 'gameover'],
      extraOver: [ex, 'gameover'], extraTest: [{ ...ex, practice: true }, 'practice'], extraTestOver: [{ ...ex, practice: true }, 'gameover'],
      extra: [ex, 'extra'], clear: [{}, 'clear'],
    };
    const out = {};
    for (const [name, [opts, kind]] of Object.entries(cases)) {
      open(opts, kind);
      const s = Game.scene, ids = s.items.map(i => i.id).join(), first = s.items[s.sel].id;
      wait(39); press('shot');
      const early = Game.scene !== s; // 40 フレームより前は受けつけない
      const to = [];
      for (let n = 0; n < s.items.length; n++) {
        open(opts, kind); wait(41);
        const moves = (n - Game.scene.sel + Game.scene.items.length) % Game.scene.items.length;
        for (let k = 0; k < moves; k++) { press('down'); wait(1); }
        press('shot');
        to.push(where());
      }
      // 一時停止の「タイトルに戻る」も同じ項目を選ぶ
      Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, ...opts }));
      wait(30); G.openPause(); wait(10); G.pauseSel = G.pauseItems.findIndex(i => i.id === 'title'); press('shot');
      // 通しのプレイでは「はい／いいえ」を聞かれる（2.25.0）。はじめは「いいえ」、上が「はい」
      if (Game.scene.pauseAsk) { wait(10); press('up'); wait(1); press('shot'); }
      out[name] = { ids, first, early, to, pause: where() };
    }
    // 「もう一度」と「面を選びなおす」は、同じ条件
    open({ practice: true, stage: 2, character: PLAYER_IDS[1], difficulty: 2 }, 'practice'); wait(41); press('shot');
    out.again = [G.stageIndex, G.charId, DIFF];
    Game.setScene(new ResultScene(G, 'practice')); wait(41); press('down'); wait(1); press('shot');
    out.select = [Game.scene.constructor.name, Game.scene.charId, Game.scene.diff];
    return out;
  });
  const want = {
    practice: ['retry,stage,title', 'retry', ['game:p', 'StageSelectScene', 'title:practice'], 'title:practice'],
    practiceOver: ['retry,stage,title', 'retry', ['game:p', 'StageSelectScene', 'title:practice'], 'title:practice'],
    main: ['retry,title', 'retry', ['game:', 'title:start'], 'title:start'],
    chokotto: ['retry,title', 'retry', ['game:c', 'title:chokotto'], 'title:chokotto'],
    extraOver: ['retry,title', 'retry', ['game:x', 'title:extra'], 'title:extra'],
    extraTest: ['retry,title', 'retry', ['game:px', 'title:extra'], 'title:extra'],
    extraTestOver: ['retry,title', 'retry', ['game:px', 'title:extra'], 'title:extra'],
    extra: ['retry,title', 'title', ['game:x', 'title:extra'], 'title:extra'],
    clear: ['title', 'title', ['title:start'], 'title:start'],
  };
  for (const [k, [ids, first, to, pause]] of Object.entries(want)) {
    const g = r[k];
    assert(g.ids === ids && g.first === first && !g.early && g.to.join() === to.join() && g.pause === pause, `${k}: ${JSON.stringify(g)}`);
  }
  assert(r.again.join() === '2,marisa,2', `「もう一度」の条件: ${r.again}`);
  assert(r.select.join() === 'StageSelectScene,marisa,2', `「面を選びなおす」の条件: ${r.select}`);
});

test('2.24.0：ステージ選択は前に選んだ面から始まる（記録がおかしくても壊れない）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const open = () => { Game.setScene(new StageSelectScene(1, PLAYER_IDS[0])); return Game.scene.sel; };
    const first = open();
    T.step(10); Game.scene.sel = 3; Input.just.shot = true; T.step(1);
    const picked = [G.stageIndex, open()];
    const bad = [99, -1, 1.5, 'x', null, {}].map(v => { Store.set('lastStage', v); return open(); });
    return { first, picked, bad };
  });
  assert(r.first === 0 && r.picked.join() === '3,3' && r.bad.every(v => v === 0), `ステージ選択: ${JSON.stringify(r)}`);
});

test('2.24.0：描くだけでは体力の赤い残りやスペル名の幕が進まない（進むのは update だけ）', async ({ page }) => {
  const r = await page.evaluate(() => {
    startBossTest({ boss: 'nokiba', phase: 2, diff: 1 });
    G.cheat = true;
    let i = 0;
    while (!G.spell && i++ < 3000) { if (G.dialogue) Input.just.shot = true; Game.update(); }
    for (let k = 0; k < 100; k++) Game.update(); // 体力ゲージが満ちて、スペル名が右上に着くまで
    G.player.x = 340; G.player.y = 30;          // スペル名に重なる場所（薄くする幕が進む）
    G.boss.hp *= 0.5;
    Game.draw();
    Game.update();
    const before = [G.boss.hpShow, G.spell.cover];
    for (let k = 0; k < 20; k++) Game.draw();
    const drawn = [G.boss.hpShow, G.spell.cover];
    Game.update();
    return { before, drawn, updated: [G.boss.hpShow, G.spell.cover] };
  });
  assert(r.drawn.join() === r.before.join(), `描くだけで値が進んだ: ${JSON.stringify(r)}`);
  assert(r.updated[0] < r.before[0] && r.updated[1] > r.before[1], `update で進まない: ${JSON.stringify(r)}`);
});

test('2.24.0：演出は敵の弾の下と上に分けて、1回ずつ描く', async ({ page }) => {
  const r = await page.evaluate(() => {
    Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, seed: 1 }));
    T.step(60);
    const log = [], fx = Fx.draw.bind(Fx), bullets = G.bullets.draw.bind(G.bullets);
    Fx.draw = (ctx, layer) => { log.push(`fx${layer}`); fx(ctx, layer); };
    G.bullets.draw = ctx => { log.push('弾'); bullets(ctx); };
    Game.draw();
    return log.join(' ');
  });
  assert(r === 'fx1 弾 fx0', `演出と弾の描く順: ${r}`);
});

test('2.24.0：情報欄の数字は明朝の等幅の字（英字の書体で描かない）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const fonts = new Set(), panel = window.drawSidePanel, fill = CanvasRenderingContext2D.prototype.fillText;
    let inside = false;
    window.drawSidePanel = (ctx, g) => { inside = true; panel(ctx, g); inside = false; };
    CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { if (inside && /^[0-9./]+$/.test(t)) fonts.add(this.font); return fill.call(this, t, ...a); };
    Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, seed: 1 }));
    G.power = 234; G.graze = 56; G.score = 1234567;
    T.step(20);
    window.drawSidePanel = panel; CanvasRenderingContext2D.prototype.fillText = fill;
    return [...fonts];
  });
  assert(r.length && r.every(f => !f.includes('Cormorant')), `数字の書体: ${JSON.stringify(r)}`);
});

test('2.24.0：エンディングの文は左右の端から離して、文の切れ目で折り返す（文は変えない）', async ({ page }) => {
  const r = await page.evaluate(async () => {
    await document.fonts.load(`16px ${FONT_JP}`, 'あ漢「」、。').catch(() => 0);
    const out = [];
    for (const id of PLAYER_IDS) {
      Game.setScene(new GameScene({ difficulty: 1, character: id, stage: 0 }));
      Game.setScene(new EndingScene(G));
      ENDINGS[id].pages.forEach((page, i) => {
        const drawn = [], fill = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (t, x, ...a) { if (this === Game.ctx && this.font.includes('16px')) drawn.push([t, this.measureText(t).width]); return fill.call(this, t, x, ...a); };
        Game.scene.page = i; Game.scene.pageFrame = 61;
        Game.draw();
        CanvasRenderingContext2D.prototype.fillText = fill;
        out.push({ id, i, lines: drawn.map(d => d[0]), max: Math.max(...drawn.map(d => d[1])), same: drawn.map(d => d[0]).join('') === page.replace(/\n/g, '') });
      });
    }
    return out;
  });
  const bad = r.filter(p => !p.same || p.max > 480 || p.lines.some(l => l.length <= 3));
  assert(r.length >= 10 && !bad.length, `エンディングの折り返し: ${JSON.stringify(bad)}`);
});

test('2.24.0：喰らいボムの猶予は霊夢 15・魔理沙 12 フレーム（合図を足しても同じ）', async ({ page }) => {
  const r = await page.evaluate(() => ['reimu', 'marisa'].map(id => {
    Game.setScene(new GameScene({ difficulty: 1, character: id, stage: 0, seed: 1 }));
    T.step(80);
    G.player.invuln = 0; G.player.hit(G);
    let n = 0;
    while (G.player.state === 'hit' && n < 100) { T.step(1); n++; }
    return n;
  }));
  assert(r.join() === '15,12', `猶予のフレーム数: ${r}`);
});

test('2.24.0：オプションは値の左の ◀ で減り、右の ▶ で増える（指で押したとき）', async ({ page }) => {
  const r = await page.evaluate(() => {
    Game.setScene(new OptionScene());
    T.step(10);
    const tap = x => { Input.tapQueue.push({ x, y: 140 }); T.step(1); return Sound.bgmVolume; };
    return [Sound.bgmVolume, tap(420), tap(500)];
  });
  assert(r[1] < r[0] && r[2] > r[1], `BGM の音量: ${r}`);
});

test('2.24.0：指で遊ぶ端末は、さわる前からタッチの表示（管理者のキーを切ったあとも）。パソコンは今までどおり', async ({ browser }) => {
  for (const [options, want] of [[PHONE_WIDE, true], [{}, false]]) {
    await withGame(browser, options, async ({ page }) => {
      const r = await page.evaluate(() => {
        const before = Input.isTouch;
        Input.endMouseControl();
        return { before, after: Input.isTouch, full: !document.getElementById('startFull').hidden, label: document.querySelector('#start .ja').textContent };
      });
      assert(r.before === want && r.after === want && r.full === want && r.label.startsWith(want ? 'タップ' : 'クリック'), `指で遊ぶ端末の表示: ${JSON.stringify(r)}`);
    });
  }
}, { noPage: true });

test('2.24.0：画面の外の余白をなぞると自機が動く（タップにはならない・一時停止中は動かない・マウスでは動かない）', async ({ browser }) => {
  await withGame(browser, PHONE_WIDE, async ({ page, context }) => {
    const cdp = await context.newCDPSession(page);
    const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await page.evaluate(() => {
      Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, seed: 1 })); G.cheat = true; T.step(60);
      window.__taps = 0;
      const update = Input.update.bind(Input);
      Input.update = () => { __taps += Input.tapQueue.length; update(); };
    });
    const st = () => page.evaluate(() => { T.step(1); return { x: G.player.x, y: G.player.y, taps: __taps }; });
    const left = await page.evaluate(() => Game.canvas.getBoundingClientRect().left);
    assert(left > 60, `左の余白がない: ${left}`);
    const a = await st();
    await touch('touchStart', [{ x: 30, y: 250 }]);
    await touch('touchMove', [{ x: 70, y: 190 }]);
    const b = await st();
    await touch('touchEnd', []);
    assert(b.x > a.x + 20 && b.y < a.y - 30 && b.taps === 0, `余白のドラッグ: ${JSON.stringify([a, b])}`);
    await page.evaluate(() => { G.openPause(); T.step(10); });
    const c = await st();
    await touch('touchStart', [{ x: 30, y: 250 }]);
    await touch('touchMove', [{ x: 70, y: 190 }]);
    await page.evaluate(() => { G.closePause(); });
    const d = await st();
    await touch('touchEnd', []);
    assert(d.x === c.x && d.y === c.y, `一時停止中に置いた指で動いた: ${JSON.stringify([c, d])}`);
  });
  await withGame(browser, {}, async ({ page }) => {
    await page.evaluate(() => { Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, seed: 1 })); G.cheat = true; T.step(60); });
    const a = await page.evaluate(() => [G.player.x, G.player.y]);
    await page.mouse.move(20, 500);
    await page.mouse.down();
    await page.mouse.move(80, 400, { steps: 5 });
    await page.evaluate(() => T.step(2));
    await page.mouse.up();
    const b = await page.evaluate(() => [G.player.x, G.player.y]);
    assert(a.join() === b.join(), `マウスの余白のドラッグで動いた: ${a} → ${b}`);
  });
}, { noPage: true });

test('2.24.0：縦持ちのスマホで遊んでいるあいだは、情報欄とボタンが弾幕の下（指で押せて、なぞって動かせる）。ほかは前のまま', async ({ browser }) => {
  await withGame(browser, PHONE_TALL, async ({ page, context }) => {
    const cdp = await context.newCDPSession(page);
    const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    // 論理座標 → 画面の位置
    const at = (x, y) => page.evaluate(([x, y]) => { const r = Game.canvas.getBoundingClientRect(), v = Game.view; return { x: r.left + (x - v.x) * r.width / v.w, y: r.top + (y - v.y) * r.height / v.h }; }, [x, y]);
    const button = id => page.evaluate(id => { const b = Input.touchButtons.find(b => b.id === id); return [b.x + b.w / 2, b.y + b.h / 2]; }, id).then(q => at(...q));
    const st = () => page.evaluate(() => { T.step(1); return { x: G.player.x, y: G.player.y, focus: !!Input.held.focus, bombs: G.bombs, paused: G.paused }; });
    const tap = async p => { await touch('touchStart', [p]); await touch('touchEnd', []); };
    const start = await page.evaluate(() => {
      Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, seed: 1 })); G.cheat = true; T.step(60);
      return { tall: Game.view === VIEW_TALL, field: Game.canvas.getBoundingClientRect().width * FIELD_W / Game.view.w };
    });
    assert(start.tall && start.field >= 360, `縦持ちの画面: ${JSON.stringify(start)}`);
    const a = await st(), p = await at(122, 593);
    await touch('touchStart', [p]);
    await touch('touchMove', [{ x: p.x + 40, y: p.y - 60 }]);
    const b = await st();
    await touch('touchEnd', []);
    assert(b.x > a.x + 20 && b.y < a.y - 30, `情報欄の上をなぞって動かない: ${JSON.stringify([a, b])}`);
    await tap(await button('focus'));
    assert((await st()).focus, '低速のボタンが効かない');
    await tap(await button('bomb'));
    assert((await st()).bombs === a.bombs - 1, 'ボムのボタンが効かない');
    await tap(await button('pause'));
    assert((await st()).paused, '一時停止のボタンが効かない');
    await page.evaluate(() => T.step(30));
    await tap(await page.evaluate(() => [FIELD_X + FIELD_W / 2, FIELD_Y + 226]).then(q => at(...q)));
    assert(!(await st()).paused, '「ゲームを再開」をタップしても再開しない');
    // 横に回すと横の画面、縦に戻すと縦の画面。リザルトはいつもの画面
    const view = () => page.evaluate(() => Game.view === VIEW_TALL ? 'tall' : 'wide');
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForFunction(() => Game.view === VIEW_WIDE, null, { polling: 50, timeout: 5000 });
    await page.setViewportSize({ width: 390, height: 664 });
    await page.waitForFunction(() => Game.view === VIEW_TALL, null, { polling: 50, timeout: 5000 });
    await page.evaluate(() => { G.finish('gameover'); T.step(5); });
    assert(await view() === 'wide' && !(await page.evaluate(() => document.body.classList.contains('tall-play'))), 'リザルトがいつもの画面ではない');
  });
  for (const options of [{ viewport: { width: 390, height: 844 } }, { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true }, PHONE_WIDE]) {
    await withGame(browser, options, async ({ page }) => {
      const r = await page.evaluate(() => { Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, seed: 1 })); T.step(5); return Game.view === VIEW_WIDE; });
      assert(r, `縦持ちのスマホではないのに縦の画面になった: ${JSON.stringify(options)}`);
    });
  }
}, { noPage: true });

test('2.25.0：遊んでいないあいだになぞったぶんで自機が飛ばない（もう一度・一時停止・コンティニュー・回転）', async ({ browser }) => {
  await withGame(browser, PHONE_TALL, async ({ page, context }) => {
    const cdp = await context.newCDPSession(page);
    const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    const pos = () => page.evaluate(() => [Math.round(G.player.x), Math.round(G.player.y)].join());
    await page.evaluate(() => { Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, practice: true, seed: 1 })); G.cheat = true; T.step(100); });
    const vp = page.viewportSize(), x = 60, y = await page.evaluate(() => Math.round(Game.canvas.getBoundingClientRect().bottom) - 30); // 弾幕の下の情報欄
    // 指をつけたまま終わり、リザルトで指が動いて離れてから「もう一度」
    await touch('touchStart', [{ x: 120, y, id: 1 }]);
    await page.evaluate(() => { G.finish('gameover'); T.step(5); });
    await touch('touchMove', [{ x: 160, y: y - 40, id: 1 }]);
    await page.waitForTimeout(40);
    await touch('touchEnd', []);
    await page.evaluate(() => { T.step(60); Input.just.shot = true; T.step(2); });
    const again = await pos();
    // 一時停止のあいだになぞって、再開
    await page.evaluate(() => { G.cheat = true; T.step(60); G.openPause(); T.step(10); });
    await touch('touchStart', [{ x, y, id: 2 }]);
    await touch('touchMove', [{ x: x + 60, y: y - 60, id: 2 }]);
    await page.waitForTimeout(40);
    const paused = await pos();
    await page.evaluate(() => { G.closePause(); T.step(RESUME_WAIT + 1); }); // 動き出すまでの短い間（2.27.0）も待つ
    const resumed = await pos();
    // つけたままの指を、そのまま動かせば動く
    for (const dx of [61, 81, 101]) { await touch('touchMove', [{ x: x + dx, y: y - 60, id: 2 }]); await page.waitForTimeout(40); }
    await page.evaluate(() => T.step(1));
    const moved = await pos();
    // 指をつけたまま横に回す
    await page.setViewportSize({ width: vp.height, height: vp.width });
    await page.waitForFunction(() => Game.view === VIEW_WIDE, null, { polling: 50 });
    await touch('touchMove', [{ x: 300, y: 200, id: 2 }]);
    await page.waitForTimeout(40);
    await page.evaluate(() => T.step(1));
    const rotated = await pos();
    await touch('touchEnd', []);
    // コンティニューの画面でなぞって、続ける
    const cont = await page.evaluate(() => {
      G.continueMenu = { sel: 0, frame: 0 }; T.step(40);
      Input.moveDX = 90; Input.moveDY = -90;
      Input.just.shot = true; T.step(1);
      return [G.continueMenu, Input.moveDX, Input.moveDY].join();
    });
    assert(again === '192,400', `もう一度の始まりの場所: ${again}`);
    assert(resumed === paused, `停止中になぞったぶんで動いた: ${paused} → ${resumed}`);
    assert(Number(moved.split(',')[0]) > Number(resumed.split(',')[0]) + 10, `再開のあと、つけたままの指で動かない: ${resumed} → ${moved}`);
    assert(rotated === moved, `回したら動いた: ${moved} → ${rotated}`);
    assert(cont === ',0,0', `コンティニュー: ${cont}`);
  });
}, { noPage: true });

test('2.25.0：コンティニューは方向キーの押しっぱなしで入れかわらない・通しのプレイをやめるときは「はい／いいえ」・やり直してもハイスコアが残る', async ({ page }) => {
  const r = await page.evaluate(() => {
    const press = a => { Input.just[a] = true; T.step(1); T.step(1); };
    const play = o => { Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, seed: 1, ...o })); T.step(30); };
    const out = {};
    play({});
    Input.debugHold.add('down'); T.step(5);
    G.onOutOfLives();
    const sels = new Set();
    for (let i = 0; i < 90; i++) { T.step(1); sels.add(G.continueMenu.sel); }
    Input.debugHold.clear(); T.step(1);
    out.held = [...sels].join();
    press('down'); out.pressed = G.continueMenu.sel;
    // 一時停止：通しのプレイは、やめる前にたずねる
    play({}); G.score = 7777777;
    const g = G;
    G.openPause(); T.step(10); G.pauseSel = 1; press('shot');
    out.ask = [G === g, G.pauseAsk, G.pauseItems[G.pauseSel].id].join();
    T.step(10); press('shot'); out.no = [G === g, G.pauseAsk, G.pauseItems[G.pauseSel].id].join();
    T.step(10); press('shot'); T.step(10); press('bomb'); out.back = [G.paused, G.pauseAsk].join();
    T.step(10); press('shot'); T.step(10); press('up'); press('shot');
    out.yes = [G !== g, Game.scene === G, Store.get(`hi_1_${PLAYER_IDS[0]}`, 0)].join();
    // プラクティスは、すぐやり直せる
    play({ practice: true }); const p = G;
    G.openPause(); T.step(10); G.pauseSel = 1; press('shot');
    out.practice = G !== p;
    // 止めているあいだは、画面の揺れも止まる
    play({}); G.shake = 30; G.openPause(); T.step(5);
    out.shaking = Game.shaking;
    return out;
  });
  assert(r.held === '0' && r.pressed === 1, `コンティニューの選択: ${JSON.stringify(r)}`);
  assert(r.ask === 'true,retry,no' && r.no === 'true,,retry' && r.back === 'true,', `はい／いいえ: ${JSON.stringify(r)}`);
  assert(r.yes === 'true,true,7777777', `やり直したときのハイスコア: ${JSON.stringify(r)}`);
  assert(r.practice && !r.shaking, `プラクティスのやり直し・停止中の揺れ: ${JSON.stringify(r)}`);
});

test('2.25.0：保存データの形がおかしくても、ボス戦が始まり、記録と設定ははじめの値になる', async ({ browser }) => {
  for (const bad of ['5', 'null', '"x"', '[]', '{"1:reimu:瓦符「鬼の視線」":5}', '{"1:reimu:瓦符「鬼の視線」":{"got":"a","tried":null}}']) {
    await withGame(browser, {}, async ({ page }) => {
      const r = await page.evaluate(() => {
        startBossTest({ boss: 'nokiba', phase: 2, diff: 1, char: 'reimu' });
        G.cheat = true;
        let i = 0;
        while (!G.spell && i++ < 600) T.step(1, 1);
        T.step(60);
        return [G.spell && G.spell.name, SpellHistory.get('瓦符「鬼の視線」').tried, Settings.lives, Sound.bgmVolume, Sound.seVolume, G.hiScore, new DifficultyScene('game').sel, new CharacterScene('game', 1).sel].join();
      });
      assert(r === '瓦符「鬼の視線」,1,3,0.7,0.7,1000000,1,0', `spells が ${bad}: ${r}`);
    }, '', context => context.addInitScript(bad => {
      const s = { spells: bad, lives: '"x"', bgmVol: '"x"', seVol: 'null', hi_1_reimu: '"zzz"', lastDiff: '9', lastChar: '7', saveVersion: '5' };
      for (const k in s) localStorage.setItem('zashiki.' + k, s[k]);
    }, bad));
  }
}, { noPage: true });

test('2.25.0：縦持ちの低い画面では、遊んでいるあいだ左上の隠しボタンを押せない（タイトルと、余りのある画面では押せる）', async ({ browser }) => {
  for (const [width, height, covered] of [[375, 553, true], [360, 560, true], [320, 454, true], [390, 664, false]]) {
    await withGame(browser, { viewport: { width, height }, hasTouch: true, isMobile: true }, async ({ page }) => {
      const open = async () => {
        await page.touchscreen.tap(20, 10); // 左上の隠しボタンの場所
        await page.waitForTimeout(150);
        return page.evaluate(() => { const o = !document.getElementById('adminOverlay').hidden; if (o) Admin.close(); return o; });
      };
      assert(await open(), `${width}×${height}：タイトルで隠しボタンが押せない`);
      await page.evaluate(() => { Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, seed: 1 })); G.cheat = true; T.step(60); });
      assert(await open() === !covered, `${width}×${height}：遊んでいるあいだの隠しボタン（押せないはず：${covered}）`);
      await page.evaluate(() => { Game.setScene(new TitleScene()); T.step(5); });
      assert(await open(), `${width}×${height}：タイトルへ戻ったあと、隠しボタンが押せない`);
    });
  }
}, { noPage: true });

test('2.25.0：エンドロールは、画面の外の余白を押しているあいだも早送りになる', async ({ browser }) => {
  await withGame(browser, PHONE_WIDE, async ({ page, context }) => {
    const cdp = await context.newCDPSession(page);
    const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await page.evaluate(() => { Game.setScene(new StaffRollScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, seed: 1 }))); T.step(5); });
    const left = await page.evaluate(() => Game.canvas.getBoundingClientRect().left);
    assert(left > 60, `左の余白がない: ${left}`);
    const moved = () => page.evaluate(() => { const a = Game.scene.scroll; T.step(30, 30); return Game.scene.scroll - a; });
    const slow = await moved();
    await touch('touchStart', [{ x: 30, y: 200 }]);
    const fast = await moved();
    await touch('touchEnd', []);
    const after = await moved();
    assert(fast > slow * 4 && Math.abs(after - slow) < 0.01, `早送り: ${[slow, fast, after]}`);
  });
}, { noPage: true });

test('2.25.0：スペルカード練習は、会ったカードだけ選べる（難易度ごと・どちらの自機でもよい）。一覧の名前と番号が合っている', async ({ page }) => {
  const r = await page.evaluate(() => {
    const press = a => { Input.just[a] = true; T.step(1); T.step(1); };
    const put = (diff, id, name) => { SpellHistory.data.spells[`${diff}:${id}:${name}`] = { got: 0, tried: 1 }; };
    const stage = () => { Game.setScene(new StageSelectScene(1, PLAYER_IDS[0], STAGE_SELECT_SPELL)); T.step(10); press('shot'); return Game.scene.constructor.name; };
    const out = {};
    out.none = stage();
    put(2, PLAYER_IDS[0], '瓦符「鬼の視線」'); out.otherDiff = stage();  // 難易度がちがう
    put(1, PLAYER_IDS[1], '屋符「屋根の上から失礼」'); out.met = stage(); // もう1人の自機で会った
    const s = Game.scene;
    out.first = s.tabs[s.tab].cards[s.sel].name;
    T.step(10); press('up'); press('shot'); out.unmet = Game.scene === s; // 会っていないカードでは始まらない
    press('down'); press('shot'); out.start = [G.spellPractice, G.practiceCard === out.first, G.lives, G.bombs, G.power, G.titleItem].join();
    T.step(120); out.name = G.spell && G.spell.name;
    out.last = Store.get('lastStage', 'なし');
    // 全難易度：一覧の番号のカードが、本当にその名前のスペルカードか・その難易度の全カードがのっているか
    out.bad = [];
    for (let d = 0; d < 4; d++) {
      const tabs = spellPracticeTabs(d);
      for (const t of tabs) for (const c of t.cards) {
        const st = (c.opts.extra ? EXTRA_STAGES : STAGES)[c.opts.stage], b = st.bosses.find(b => b.id === c.boss);
        const ph = b.phases.filter(ph => t.diff >= (ph.minDiff || 0))[c.opts.bossTest.phase - 1];
        if (!ph || ph.type !== 'spell' || ph.name !== c.name) out.bad.push(`${d} ${c.name}`);
        if (t.cards.length > SPELL_TAB_ROWS) out.bad.push(`${t.label} が多すぎる`);
      }
      const all = allStages().reduce((n, { st, extra }) => n + (st.bosses || []).reduce((m, b) => m + b.phases.filter(ph => ph.type === 'spell' && (extra ? EXTRA_DIFF : d) >= (ph.minDiff || 0)).length, 0), 0);
      if (tabs.reduce((n, t) => n + t.cards.length, 0) !== all) out.bad.push(`${d} の枚数`);
    }
    return out;
  });
  assert(r.none === 'StageSelectScene' && r.otherDiff === 'StageSelectScene' && r.met === 'SpellSelectScene', `入り口: ${JSON.stringify(r)}`);
  assert(r.first === '屋符「屋根の上から失礼」' && r.unmet && r.name === r.first, `カード: ${JSON.stringify(r)}`);
  assert(r.start === 'true,true,0,0,400,practice' && r.last === 'なし', `始めたとき: ${JSON.stringify(r)}`);
  assert(!r.bad.length, `一覧: ${r.bad}`);
});

test('2.25.0：スペルカード練習は、取っても被弾してもその場で項目が出て、本編の記録を変えない（もう一度では曲が続く）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const press = a => { Input.just[a] = true; T.step(1); T.step(1); };
    const id = PLAYER_IDS[0], name = '瓦符「鬼の視線」';
    SpellHistory.data.spells[`1:${id}:${name}`] = { got: 0, tried: 3 };
    Game.setScene(new SpellSelectScene(1, id)); T.step(10); press('shot');
    const spell = () => { let i = 0; while (!(G.spell && G.spell.frame > 70) && i++ < 600) T.step(1, 60); };
    const end = () => { let i = 0; while (!G.practiceEnd && i++ < 600) T.step(1, 60); T.step(1); return G.practiceEnd && G.practiceEnd.title; };
    const out = {};
    spell();
    Input.just.bomb = true; T.step(2); out.bomb = [G.bombsUsed, G.spellFailed].join();
    G.boss.hp = 0; out.got = end();
    out.rec = JSON.stringify([Store.get('spellsPractice', null), SpellHistory.get(name)]);
    press('shot'); out.early = !!G.practiceEnd; T.step(25);          // 出てすぐは受けつけない
    let stops = 0; const stop = Sound.stopBgm.bind(Sound); Sound.stopBgm = (...a) => { stops++; stop(...a); };
    const g = G; press('shot'); out.again = G !== g && G.spellPractice;
    spell(); out.stops = stops; Sound.stopBgm = stop;
    G.player.invuln = 0; G.player.hit(G); out.fail = end();
    out.rec2 = JSON.stringify([SpellHistory.get(name, 'spellsPractice'), SpellHistory.get(name)]);
    out.hi = Store.get(`hi_1_${id}`, 0);
    T.step(25); press('down'); press('shot');
    out.cards = [Game.scene.constructor.name, Game.scene.tabs[Game.scene.tab].cards[Game.scene.sel].name].join();
    T.step(10); press('bomb'); out.back = [Game.scene.constructor.name, Game.scene.sel].join();
    // エキストラのカードからも、もとの難易度の一覧へ戻る
    const ex = spellPracticeTabs(1).find(t => t.diff === EXTRA_DIFF).cards[1];
    Game.setScene(new GameScene({ difficulty: EXTRA_DIFF, menuDiff: 1, character: id, practice: true, spellPractice: true, ...ex.opts }));
    T.step(60); G.openPause(); T.step(10);
    out.items = G.pauseItems.map(i => i.id).join(); G.pauseSel = 2; press('shot');
    out.ex = [Game.scene.constructor.name, Game.scene.diff, Game.scene.tabs[Game.scene.tab].cards[Game.scene.sel].name === ex.name].join();
    return out;
  });
  assert(r.bomb === '0,false' && r.got === 'スペルカード取得！' && r.fail === '失敗…', `終わりかた: ${JSON.stringify(r)}`);
  assert(r.rec === '[{"1:reimu:瓦符「鬼の視線」":{"got":1,"tried":1}},{"got":0,"tried":3}]' && r.rec2 === '[{"got":1,"tried":2},{"got":0,"tried":3}]' && r.hi === 0, `記録: ${JSON.stringify(r)}`);
  assert(r.early && r.again && r.stops === 0, `もう一度: ${JSON.stringify(r)}`);
  assert(r.cards === 'SpellSelectScene,瓦符「鬼の視線」' && r.back === 'StageSelectScene,6', `選びなおす: ${JSON.stringify(r)}`);
  assert(r.items === 'resume,retry,cards,title' && r.ex === 'SpellSelectScene,1,true', `エキストラ: ${JSON.stringify(r)}`);
});

test('2.25.0：縦持ちのスマホで、指だけでスペルカード練習を始め、「もう一度」とカードの選びなおしまでできる', async ({ browser }) => {
  await withGame(browser, PHONE_TALL, async ({ page, context }) => {
    const cdp = await context.newCDPSession(page);
    const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    // いまの画面の論理座標をタップする
    const tapAt = async (x, y) => {
      const p = await page.evaluate(([x, y]) => { const r = Game.canvas.getBoundingClientRect(), v = Game.view; return { x: r.left + (x - v.x) * r.width / v.w, y: r.top + (y - v.y) * r.height / v.h }; }, [x, y]);
      await touch('touchStart', [p]);
      await touch('touchEnd', []);
      await page.evaluate(() => T.step(2));
    };
    const scene = () => page.evaluate(() => Game.scene.constructor.name);
    // 一覧の i 番目の項目（いまの画面の rects）をタップする
    const tapItem = async i => tapAt(...await page.evaluate(i => { T.step(20); const r = Game.scene.rects[i]; return [r.x + r.w / 2, r.y + r.h / 2]; }, i));
    const tapField = i => page.evaluate(i => [FIELD_X + FIELD_W / 2, FIELD_Y + 226 + i * 36], i).then(q => tapAt(...q));
    await page.evaluate(() => { SpellHistory.data.spells[`1:${PLAYER_IDS[0]}:屋符「屋根の上から失礼」`] = { got: 0, tried: 1 }; Game.setScene(new TitleScene()); });
    await tapItem(await page.evaluate(() => TITLE_ITEMS.findIndex(it => it.id === 'practice')));
    await page.evaluate(() => T.step(12));
    await tapAt(320, 234);       // 難易度：Normal
    await page.evaluate(() => T.step(12));
    await tapAt(165, 270);       // 自機：霊夢（はじめから選ばれているので、これで決まる）
    assert(await scene() === 'StageSelectScene', `指で面の選択まで進めない: ${await scene()}`);
    await tapItem(await page.evaluate(() => STAGE_SELECT_SPELL));
    assert(await scene() === 'SpellSelectScene', `指でカードの一覧へ進めない: ${await scene()}`);
    await tapItem(await page.evaluate(() => Game.scene.sel));
    const playing = () => page.evaluate(() => { let i = 0; while (!(G.spell && G.spell.frame > 30) && i++ < 900) T.step(1, 60); return [Game.scene.constructor.name, G.spellPractice, Game.view === VIEW_TALL, G.practiceCard, !!G.spell].join(); });
    const want = 'GameScene,true,true,屋符「屋根の上から失礼」,true';
    let got = await playing();
    assert(got === want, `指でカードを始められない: ${got}`);
    const fail = () => page.evaluate(() => { G.player.invuln = 0; G.player.hit(G); let i = 0; while (!G.practiceEnd && i++ < 900) T.step(1, 60); T.step(25); window.__last = G; return !!G.practiceEnd; });
    assert(await fail(), '被弾しても終わりの画面が出ない');
    await tapField(0);           // もう一度
    assert(await page.evaluate(() => G !== __last), '指で「もう一度」を押せない');
    got = await playing();
    assert(got === want, `もう一度で同じカードが始まらない: ${got}`);
    await tapAt(398, 494);       // II（一時停止）
    assert(await page.evaluate(() => { T.step(10); return G.paused; }), '指で一時停止できない');
    await tapField(2);           // カードを選びなおす
    assert(await scene() === 'SpellSelectScene', `指でカードを選びなおせない: ${await scene()}`);
  });
}, { noPage: true });

test('2.25.0：操作説明は3ページ（Z・タップ・←→ でめくる。最後で戻る。どのページからも X で戻る）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const press = a => { Input.just[a] = true; T.step(1); T.step(1); };
    const tap = (x, y) => { Input.tapQueue.push({ x, y }); T.step(1); T.step(1); };
    const at = () => Game.scene instanceof ManualScene ? Game.scene.page : `${Game.scene.constructor.name}:${TITLE_ITEMS[Game.scene.sel].id}`;
    const open = p => { Game.setScene(new ManualScene(p)); T.step(12); };
    const out = [];
    open(0); press('left'); out.push(at()); press('shot'); out.push(at()); press('right'); out.push(at()); press('right'); out.push(at()); press('left'); out.push(at());
    press('shot'); press('shot'); out.push(at());
    open(0); tap(400, 300); out.push(at()); tap(100, 300); out.push(at()); tap(30, 20); out.push(at());
    open(1); press('bomb'); out.push(at());
    return out.join();
  });
  assert(r === '0,1,2,2,1,TitleScene:manual,1,0,TitleScene:manual,TitleScene:manual', `ページ: ${r}`);
});

test('2.25.0：会話のあいだは、画面のまん中の文字を出さない（終わってから出る）・ボスの名前は会話の枠の上に出す', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {}, seen = [];
    const fill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { seen.push([String(t), this.getTransform().f / this.getTransform().d + a[1]]); return fill.call(this, t, ...a); };
    const drawn = t => { seen.length = 0; Game.draw(); return seen.filter(s => s[0] === t).map(s => Math.round(s[1])); };
    Game.setScene(new GameScene({ difficulty: 1, character: 'reimu', stage: 1, practice: true, seed: 3 })); G.cheat = true; T.step(30); G.skipToBoss();
    let i = 0; while (!G.dialogue && i++ < 3000) T.step(1, 60);
    const m = G.msg('テストの文字', '#fff'); T.step(40);
    out.hidden = drawn('テストの文字').length + '/' + m.frame;
    while (!(G.bossTitle && G.bossTitle.frame > 40) && i++ < 6000) { if (G.dialogue && G.dialogue.lineFrame > 20) Input.just.shot = true; T.step(1, 60); }
    out.low = !!(G.bossTitle && G.bossTitle.low);
    out.nameY = Math.min(...drawn(CHARA_INFO[G.bossTitle.id].name)); // 話している人の名前（枠の中）より上にあるほう
    while (G.dialogue && i++ < 9000) { if (G.dialogue.lineFrame > 20) Input.just.shot = true; T.step(1, 60); }
    T.step(10); out.after = drawn('テストの文字').length;
    CanvasRenderingContext2D.prototype.fillText = fill;
    return out;
  });
  assert(r.hidden === '0/0' && r.after === 1, `文字: ${JSON.stringify(r)}`);
  assert(r.low && r.nameY > 300 && r.nameY < 350, `名前: ${JSON.stringify(r)}`);
});

test('2.25.0：耐久スペルは「耐久」と残り時間の帯を出す（ふつうのスペルには出さない）・ボムのアイテムは Bomb Up!!', async ({ page }) => {
  const r = await page.evaluate(() => {
    const seen = [], fill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { seen.push(String(t)); return fill.call(this, t, ...a); };
    const has = c => { Game.setScene(new GameScene({ difficulty: c.diff ?? 1, character: 'reimu', practice: true, spellPractice: true, ...c.opts })); let i = 0; while (!(G.spell && G.spell.frame > 80) && i++ < 900) { G.player.invuln = 9; T.step(1, 90); } seen.length = 0; Game.draw(); return seen.includes('耐久'); };
    const cards = spellPracticeTabs(1).flatMap(t => t.cards.map(c => ({ ...c, diff: t.diff })));
    const out = { surv: cards.filter(c => c.survival).map(has).join(), n: cards.filter(c => c.survival).length, normal: has(cards[0]) };
    G.collectItem({ type: 'bomb', x: 100, y: 300 }); out.msg = G.messages.map(m => m.text).join();
    CanvasRenderingContext2D.prototype.fillText = fill;
    return out;
  });
  assert(r.surv === 'true,true,true' && r.n === 3 && r.normal === false, `耐久: ${JSON.stringify(r)}`);
  assert(r.msg.includes('Bomb Up!!') && !r.msg.includes('Spell Card Get'), `文字: ${r.msg}`);
});

test('2.25.0：方違えの説明は、エキストラのボス戦が始まる前に弾のないところで出る（祟りはたまらない・Z は1.5秒たってから・指では飛ばない・1回だけ）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const go = skip => {
      Game.setScene(new GameScene({ difficulty: EXTRA_DIFF, character: 'reimu', stage: 0, extra: true, seed: 3 })); G.cheat = true; T.step(30, 30); G.skipToBoss();
      let i = 0; while (!(G.kyou && G.kyou.demo) && i++ < 9000) { if (G.dialogue && G.dialogue.lineFrame > 20) Input.just.shot = true; T.step(1, 90); }
      let n = 0, meter = 0, bullets = 0, next = true;
      while (G.kyou.demo && n < 600) { if (skip === 'key' && (n === 60 || n === 110)) Input.just.shot = true; if (skip === 'tap' && n % 10 === 0) Input.tapQueue.push({ x: 200, y: 300 }); next = next && G.kyou.next === 2; G.player.y = 200 + (n % 40) * -2; T.step(1, 30); if (G.kyou.demo) meter = Math.max(meter, G.kyou.meter); bullets = Math.max(bullets, G.bullets.list.length); n++; }
      const after = G.kyou && G.kyou.next === null, hp = G.boss.hp; T.step(120, 60);
      return { n, meter, bullets, next, after, started: !!G.bossPhases, hp: hp > 0 };
    };
    return [go(false), go('key'), go('tap')];
  });
  assert(r.every(x => x.meter === 0 && x.bullets === 0 && x.next && x.after && x.started && x.hp), `説明: ${JSON.stringify(r)}`);
  assert(r[0].n >= 200 && r[0].n <= 215 && r[1].n >= 105 && r[1].n <= 115 && r[2].n >= 200, `長さ: ${JSON.stringify(r)}`);
});

test('2.25.0：開始の板が出ているあいだはタイトルの項目を出さない・開始に押したキーでゲームが始まらない', async ({ page }) => {
  const r = await page.evaluate(() => {
    const st = document.getElementById('start'), out = {};
    st.hidden = false; Game.setScene(new TitleScene()); T.step(30);
    out.waiting = Game.scene.rects.length;
    st.click(); Input.just.shot = true; T.step(1);
    out.held = Game.scene instanceof TitleScene;
    T.step(20); out.items = Game.scene.rects.length === Game.scene.items.length;
    Input.just.shot = true; T.step(1); T.step(1); out.go = Game.scene.constructor.name;
    return out;
  });
  assert(r.waiting === 0 && r.held && r.items && r.go === 'DifficultyScene', JSON.stringify(r));
});

test('2.25.0：茶と煤の弾には明るいふちが付く（大きさ・当たり判定は同じ）・スペル名の薄さはボスだけなら少し', async ({ page }) => {
  const r = await page.evaluate(() => {
    // 明るいふちを付けたときと付けないときで、同じ弾の絵をくらべる
    const lum = (type, color) => { spriteCache.clear(); const c = getBulletSprite(type, color), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += (d[i] + d[i + 1] + d[i + 2]) * d[i + 3] / 765; return { s, w: c.width, h: c.height }; };
    const type = Object.keys(BTYPES).find(t => !BTYPES[t].additive), save = { ...BULLET_EDGE_LIGHT }, out = { edge: Object.keys(save).join() };
    out.rim = Object.keys(save).map(c => { const on = lum(type, c); delete BULLET_EDGE_LIGHT[c]; const off = lum(type, c); BULLET_EDGE_LIGHT[c] = save[c]; return on.s > off.s * 1.02 && on.w === off.w && on.h === off.h; }).join();
    spriteCache.clear();
    const cards = spellPracticeTabs(1).flatMap(t => t.cards);
    Game.setScene(new GameScene({ difficulty: 1, character: 'reimu', practice: true, spellPractice: true, ...cards[0].opts }));
    let i = 0; while (!(G.spell && G.spell.frame > 90) && i++ < 900) { G.player.invuln = 9; T.step(1, 90); }
    const at = (bx, by, px, py) => { G.boss.x = bx; G.boss.y = by; G.player.x = px; G.player.y = py; Game.draw(); return G.spell.covered; };
    out.cov = [at(100, 200, 190, 400), at(340, 60, 190, 400), at(340, 60, 340, 60)].join();
    return out;
  });
  assert(r.edge === 'brown,soot' && r.rim === 'true,true' && r.cov === '0,0.35,1', JSON.stringify(r));
});

test('2.26.0：ハイスコアは今までどおり保存し、「更新！」は表示していたハイスコアをこえたときだけ', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = [];
    for (const [saved, score] of [[0, 900000], [0, 1000000], [0, 1200000], [3000000, 3000000], [3000000, 3000010], [3000000, 5]]) {
      Store.set('hi_1_reimu', saved);
      Game.setScene(new GameScene({ difficulty: 1, character: 'reimu', stage: 0, seed: 1 })); G.score = score;
      const res = new ResultScene(G, 'gameover');
      out.push([Store.get('hi_1_reimu', 0) === Math.max(saved, score), res.newRecord].join());
    }
    return out.join(' ');
  });
  assert(r === 'true,false true,false true,true true,false true,true true,false', r);
});

test('2.26.0：「あきらめる」は一度たしかめる（はじめは「いいえ」。続けて決定しても終わらない・ボムで戻る）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const press = a => { Input.just[a] = true; T.step(1); T.step(1); T.step(16); };
    Game.setScene(new GameScene({ difficulty: 1, character: 'reimu', stage: 0, seed: 1 })); T.step(30);
    G.onOutOfLives(); T.step(60);
    const g = G, s = () => [Game.scene === g, !!(g.continueMenu && g.continueMenu.ask), g.continueMenu && g.continueMenu.sel].join(), out = [];
    press('down'); press('shot'); out.push(s());
    press('shot'); out.push(s());
    press('shot'); press('bomb'); out.push(s());
    press('shot'); press('up'); press('shot'); T.step(60); out.push(Game.scene === g && !!g.continueMenu);
    // 「コンティニューする」は今までどおり、たずねずに続く
    Game.setScene(new GameScene({ difficulty: 1, character: 'reimu', stage: 0, seed: 1 })); T.step(30); G.onOutOfLives(); T.step(60); press('shot');
    out.push(G.continues, !!G.continueMenu);
    return out.join(' ');
  });
  assert(r === 'true,true,1 true,false,1 true,false,1 false 1 false', r);
});

test('2.26.0：霊力は被弾しても 1.00 より下がらない・練習の被弾ではアイテムを散らさない・記録の数は有限だけ', async ({ page }) => {
  const r = await page.evaluate(() => {
    const lose = pw => { Game.setScene(new GameScene({ difficulty: 1, character: 'reimu', stage: 0, seed: 1 })); T.step(30); G.power = pw; G.items.list ? G.items.list.length = 0 : 0; G.onPlayerDeath(); return G.power; };
    const out = [400, 150, 120, 100].map(lose).join();
    const nums = [NaN, Infinity, -Infinity, 3].map(n => Store.sameKind(n, 0)).join();
    return { out, nums };
  });
  assert(r.out === '350,100,100,100' && r.nums === 'false,false,false,true', JSON.stringify(r));
});

test('2.26.0：守符「家守の夜回り」は、通り道を先に知らせ、Easy・Normal では体当たりがない（次の攻撃では戻る）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = [];
    for (const diff of [0, 1, 2, 3]) {
      startBossTest({ boss: 'kuraishiro', phase: 2, diff }); G.cheat = true;
      let i = 0; while (!(G.spell && G.lasers.some(l => l.dur === 0)) && i++ < 900) T.step(1, 90);
      T.step(20, 30);
      const b = G.boss;
      // 予告の線は当たらない。ボスが下のふちへ来る前に、下のふちの線が出ている
      let warned = 0, hits = false, low = 0;
      for (let f = 0; f < 500; f++) { T.step(1, 90); const bottom = G.lasers.some(l => l.dur === 0 && l.y > FIELD_H - 40 && Math.abs(Math.sin(l.angle)) < 0.01); hits = hits || G.lasers.some(l => l.dur === 0 && l.on && l.hits(l.x + 5, l.y, 2)); if (bottom && b.y < FIELD_H - 60) warned++; if (b.y > FIELD_H - 40) low++; }
      out.push([diff, !!b.noBody, warned >= 30, hits, low > 20].join());
      b.hp = 0; T.step(200, 60); if (G.boss && G.boss.phase && G.boss.noBody) out.push('体当たりが戻らない');
    }
    return out.join(' ');
  });
  assert(r === '0,true,true,false,true 1,true,true,false,true 2,false,true,false,true 3,false,true,false,true', r);
});

test('2.26.0：会話の折り返しは言葉の切れ目（どの台詞も3行まで・文字は1つも変わらない）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const ctx = document.createElement('canvas').getContext('2d'); ctx.font = `15px ${FONT_JP}`;
    const texts = new Set(), bad = [];
    const walk = o => { if (Array.isArray(o)) { if (o.length === 3 && typeof o[2] === 'string' && CHARA_INFO[o[0]]) texts.add(o[2]); else o.forEach(walk); } else if (o && typeof o === 'object') Object.values(o).forEach(walk); };
    walk(STORY);
    for (const t of texts) { const w = wrapPhrase(ctx, t, FIELD_W - 28 - 32); if (w.length > 3 || w.join('') !== t.replace(/\n/g, '') || w.some(l => ctx.measureText(l).width > FIELD_W - 28 - 16)) bad.push(t); }
    const one = wrapPhrase(ctx, '勝手になんて言わないで！ やっといいお家が見つかって、家鳴も栂尾も喜んでたのに、邪魔するなんてひどい！', FIELD_W - 60);
    // 後ろのほうに言葉の切れ目がない文は、前のほうの切れ目で折る（文字の単位だと、言葉の途中で切れていた5文）
    const five = [['住む人がいないと家守もいらなくなっちゃうのかな', 'っちゃうの/かな'], ['違う！違う！わしはただ空き家でくつろいでいただけじゃ', 'でい/ただけ'],
      ['くそっ、座敷様を逃がさなきゃいけないってのに……！', 'っての/に'], ['あんなたいそうな屋敷をたてて、そこらじゅうの家を古びさせたことにはかわりないでしょ', 'かわり/ない'],
      ['住む家がなかったお前をほっとけなかったんだろ', 'んだ/ろ']];
    const cut = five.map(([t, ng]) => { const w = wrapPhrase(ctx, t, FIELD_W - 28 - 32), s = w.join('/'); return s.includes(ng) || w.length > 3 || w.join('') !== t ? s : null; }).filter(Boolean);
    return { n: texts.size, bad, one, long: wrapPhrase(ctx, 'あ'.repeat(60), 200).length > 1, cut };
  });
  assert(r.n > 150 && !r.bad.length && r.long, JSON.stringify(r));
  assert(!r.one.some(l => /^(る|つかって|するなんて)/.test(l)), `語の途中で切れている: ${r.one.join(' / ')}`);
  assert(!r.cut.length, `言葉の途中で切れている: ${r.cut.join('｜')}`);
});

test('2.26.0：エンディング・エンドロール・クリアのリザルトは、屋敷のない景色（メニューの背景を使わない）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = { ch: {}, menu: 0 };
    const f = MenuBG.prototype.draw; MenuBG.prototype.draw = function (c) { out.menu++; return f.call(this, c); };
    for (const ch of PLAYER_IDS) {
      const pages = ENDINGS[ch].pages.length, seen = [];
      Game.setScene(new GameScene({ difficulty: 1, character: ch, stage: 5, seed: 1 })); T.step(2); const g = G;
      out.menu = 0;
      Game.setScene(new EndingScene(g));
      for (let i = 0; i <= pages; i++) { T.step(70, 10); seen.push(endingBG().now); if (i < pages) { Input.just.shot = true; T.step(1); } }
      Input.just.shot = true; T.step(1); T.step(1); const roll = Game.scene.constructor.name;
      T.step(300, 60); Input.just.bomb = true; T.step(1); T.step(100, 20);
      Input.just.shot = true; T.step(1); T.step(80, 20);
      out.ch[ch] = [ENDING_SCENES[ch].length === pages + 1, seen.join() === ENDING_SCENES[ch].join(), roll, Game.scene.kind, Game.scene.after, out.menu].join();
    }
    Game.setScene(new ResultScene(G, 'extra')); T.step(5); out.extra = Game.scene.after;
    out.menu = 0; Game.setScene(new ResultScene(G, 'gameover')); T.step(5); out.over = out.menu > 0;
    MenuBG.prototype.draw = f;
    return out;
  });
  assert(Object.values(r.ch).every(v => v === 'true,true,StaffRollScene,clear,village:dawn,0') && r.extra === 'village:dusk' && r.over, JSON.stringify(r));
});

test('2.26.0：1・2・3・5面の背景は、面ごとに色みがちがう（暗さと色の濃さの上限は 2.21.0 のテストのまま）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const cv = makeCanvas(FIELD_W, FIELD_H), c = cv.getContext('2d'), hue = [];
    for (const i of [0, 1, 2, 4]) {
      Game.setScene(new GameScene({ difficulty: 1, character: 'reimu', stage: i, practice: true, seed: 3 })); for (let k = 0; k < 400; k++) G.bg.update();
      c.setTransform(1, 0, 0, 1, 0, 0); G.bg.draw(c); drawBgVeil(c, G.bg);
      const d = c.getImageData(0, 0, FIELD_W, FIELD_H).data; let x = 0, y = 0;
      for (let q = 0; q < d.length; q += 16) { x += d[q] - (d[q + 1] + d[q + 2]) / 2; y += (d[q + 1] - d[q + 2]) * 0.866; }
      hue.push(Math.round((Math.atan2(y, x) * 180 / Math.PI + 360) % 360));
    }
    return hue;
  });
  const far = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
  assert(r.every((h, i) => r.every((k, j) => i === j || far(h, k) >= 30)), `背景の色相（1・2・3・5面）: ${r.join('・')}`);
});

test('2.26.0：3〜5面の前半に、その面だけの編隊がある（通り道がある・倒せば止まる・道中が前より長い）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {};
    const set = (st, diff, gen) => { Game.setScene(new GameScene({ difficulty: diff, character: 'reimu', stage: st, practice: true, seed: 5 })); G.cheat = true; G.tasks.clear(); T.step(5); G.tasks.add(gen()); };
    // 3面：空いている席の列には、表札が落ちない（出た瞬間に、空いた席の下に弾がない）
    for (const diff of [0, 3]) {
      set(2, diff, () => seatSwap(8)); let free = true, shots = 0, max = 0;
      for (let f = 0; f < 900; f++) { T.step(1, 90); const xs = new Set(G.bullets.list.filter(b => b.alive && b.type === 'amulet' && b.y < 110).map(b => Math.round(b.x))); max = Math.max(max, xs.size); if (xs.size) shots++; if (xs.size > 5) free = false; }
      out['seat' + diff] = [free, shots > 20, G.enemies.length].join();
    }
    // 4面：落ちるふすまには、自機が通れるすき間がある。引く手を倒すと、その側は消える
    for (const diff of [0, 3]) {
      set(3, diff, () => fusumaGates(1)); T.step(125, 60);
      const xs = G.bullets.list.filter(b => b.alive && b.x > -20 && b.x < FIELD_W + 20).map(b => b.x).concat([-10, FIELD_W + 10]).sort((a, b) => a - b);
      let gap = 0; for (let i = 1; i < xs.length; i++) gap = Math.max(gap, xs[i] - xs[i - 1]);
      out['gap' + diff] = Math.round(gap);
    }
    set(3, 1, () => fusumaGates(1)); T.step(40, 40); const all = G.bullets.list.filter(b => b.alive).length;
    G.enemies[0].alive = false; T.step(10, 10); out.half = G.bullets.list.filter(b => b.alive).length < all && G.bullets.list.some(b => b.alive);
    // 5面：子分が梁を走り、走りぬけたあとに3本の梁が落ちる
    set(4, 1, yanariMarch); let kobun = 0, beams = new Set();
    for (let f = 0; f < 620; f++) { T.step(1, 90); kobun = Math.max(kobun, G.enemies.filter(e => e.kind === 'kobun').length); for (const l of G.lasers) if (l.dur > 0 && l.on) beams.add(l.y); }
    out.march = [kobun >= 15, beams.size].join();
    return out;
  });
  assert(r.seat0 === 'true,true,0' && r.seat3 === 'true,true,0', `席の入れ替わり: ${JSON.stringify(r)}`);
  assert(r.gap0 >= 130 && r.gap3 >= 80 && r.half, `ふすま: ${JSON.stringify(r)}`);
  assert(r.march === 'true,3', `子分の行列: ${JSON.stringify(r)}`);
});

test('2.26.0：エンドロールの終わりは、画面の外の余白のタップでも進む（早送りで押しつづけた指では進まない）', async ({ browser }) => {
  await withGame(browser, PHONE_WIDE, async ({ page, context }) => {
    const cdp = await context.newCDPSession(page);
    const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    const at = [{ x: 30, y: 200 }]; // 画面の外の余白
    const now = () => page.evaluate(() => [Game.scene.constructor.name, !!Game.scene.done].join());
    await page.evaluate(() => { Game.setScene(new StaffRollScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, seed: 1 }))); T.step(5); });
    await touch('touchStart', at);
    await page.evaluate(() => { for (let i = 0; i < 3000 && !Game.scene.done; i++) T.step(1, 90); T.step(150, 30); });
    const held = await now();
    await touch('touchEnd', []);
    await page.evaluate(() => T.step(30, 30));
    const released = await now();
    await touch('touchStart', at);
    await page.evaluate(() => T.step(2));
    const again = await now();
    await touch('touchEnd', []);
    assert(held === 'StaffRollScene,true' && released === 'StaffRollScene,true' && again.startsWith('ResultScene'), `エンドロールの終わり: ${[held, released, again]}`);
  });
}, { noPage: true });

test('1ファイル版が最新', async () => {
  const { build, out } = require('./build-single.js');
  assert(fs.existsSync(out) && fs.readFileSync(out, 'utf8') === build(), 'dist/zashiki.html が古い。node tools/build-single.js を実行してください');
}, { noPage: true });

test('自動操縦で全ステージをクリアできる', async ({ page }) => {
  // 最後の自機は Lunatic、ほかは Normal で通す
  const ids = await page.evaluate(() => PLAYER_IDS);
  for (const [ch, diff] of ids.map((id, i) => [id, i === ids.length - 1 ? 3 : 1])) {
    const r = await page.evaluate(([ch, diff]) => {
      Game.setScene(new GameScene({ difficulty: diff, character: ch, stage: 0, seed: 12345 }));
      let f = 0;
      // 2.8.0 でボスの攻撃が長くなった（自動操縦では時間切れまでかかるスペルもある）ので、上限は 150000 フレーム
      while (Game.scene instanceof GameScene && f < 150000) {
        const s = Game.scene;
        s.cheat = true;
        Input.debugHold.add('shot');
        if (s.dialogue && s.frame % 8 === 0) Input.just.shot = true;
        const p = s.player, t = s.nearestTarget(p.x, p.y);
        if (t && p.state === 'normal') p.x += clamp(t.x - p.x, -4, 4);
        Game.update();
        if (++f % 600 === 0) Game.draw();
      }
      Input.debugHold.delete('shot');
      return { scene: Game.scene.constructor.name, frames: f };
    }, [ch, diff]);
    assert(r.scene === 'EndingScene', `${ch}（${['Easy', 'Normal', 'Hard', 'Lunatic'][diff]}）で最後まで行けない: ${r.scene}（${r.frames}フレーム）`);
  }
}, { full: true });

test('ちょこっとプレイも自動操縦で最後まで行ける（ふつうより短い。2.22.0）', async ({ page }) => {
  const run = chokotto => page.evaluate(chokotto => {
    Game.setScene(new GameScene({ difficulty: 1, character: PLAYER_IDS[0], stage: 0, seed: 12345, chokotto }));
    let f = 0, dlg = 0;
    while (Game.scene instanceof GameScene && f < 150000) {
      const s = Game.scene;
      s.cheat = true;
      Input.debugHold.add('shot');
      if (s.dialogue) { dlg++; if (s.frame % 8 === 0) Input.just.shot = true; }
      const p = s.player, t = s.nearestTarget(p.x, p.y);
      if (t && p.state === 'normal') p.x += clamp(t.x - p.x, -4, 4);
      Game.update();
      if (++f % 600 === 0) Game.draw();
    }
    Input.debugHold.delete('shot');
    return { scene: Game.scene.constructor.name, frames: f, dlg };
  }, chokotto);
  const normal = await run(false), short = await run(true);
  assert(short.scene === 'EndingScene' && short.dlg === 0, `ちょこっとプレイで最後まで行けない: ${JSON.stringify(short)}`);
  assert(short.frames < normal.frames * 0.75, `ちょこっとプレイが短くない: ふつう ${normal.frames}・ちょこっと ${short.frames} フレーム`);
  console.log(`      （Normal 自動操縦：ふつう ${(normal.frames / 3600).toFixed(1)} 分・ちょこっとプレイ ${(short.frames / 3600).toFixed(1)} 分）`);
}, { full: true });

test('2.27.0：回転レーザーは、予告のあいだに通る範囲と向きを見せる（当たり判定は光ってからだけ）', async ({ page }) => {
  const r = await page.evaluate(() => {
    startBossTest({ boss: 'toganoo', phase: 7, diff: 1 }); G.cheat = true;
    for (let i = 0; i < 900 && !G.lasers.length; i++) Game.update();
    const l = G.lasers[0]; for (let i = 0; i < 20; i++) Game.update();
    let sweeps = 0; const f = Laser.prototype.drawSweep, before = JSON.stringify([l.angle, l.frame]);
    Laser.prototype.drawSweep = function (...a) { sweeps++; return f.apply(this, a); };
    Game.draw();
    const same = before === JSON.stringify([l.angle, l.frame]);
    // 予告の扇のまん中（これから通るところ）でも、光るまでは当たらない
    const a = l.angle + l.angVel * l.dur * 0.5, hit = l.hits(l.x + Math.cos(a) * 120, l.y + Math.sin(a) * 120, 3);
    // 回らないレーザーは、今までどおり線だけ
    const n = sweeps; new Laser({ x: 100, y: 100, angle: 1, warn: 40 }).draw(Game.ctx);
    const plain = sweeps === n;
    Laser.prototype.drawSweep = f;
    return { sweeps: n, same, hit, plain, warn: l.angVelWarn, vel: l.angVel };
  });
  assert(r.sweeps >= 1 && r.same && !r.hit && r.plain && r.warn === 0 && r.vel > 0, JSON.stringify(r));
});

test('2.27.0：一時停止から戻ると、短い間のあと動き出す（ボムですぐ・会話では待たない）・窓を離れたら止まる・プラクティスは面を選びなおせる', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {}, start = o => { Game.setScene(new GameScene({ difficulty: 1, character: 'reimu', stage: 0, seed: 1, ...o })); T.step(200); };
    const waited = () => { const f = G.frame; let n = 0; while (G.frame === f && n < 200) { T.step(1); n++; } return n; };
    start({}); G.openPause(); T.step(10); G.shake = 30; G.closePause(); out.shake = [G.shake, Game.shaking].join(); out.wait = waited();
    G.openPause(); T.step(10); G.closePause(); T.step(5);
    const b = G.player.bombs ?? G.bombs; Input.just.bomb = true; const f = G.frame; T.step(1); out.bomb = [G.frame - f, !!G.player.bomb || (G.player.bombs ?? G.bombs) < b].join();
    // 待っているあいだも、もう一度止められる
    G.openPause(); T.step(3); G.closePause(); T.step(3); Input.just.pause = true; T.step(1); out.again = G.paused;
    const items = () => G.pauseItems.map(i => i.id).join();
    out.main = items(); start({ practice: true }); out.practice = items();
    start({ extra: true, practice: true }); out.extra = items();
    start({ practice: true }); G.leaveTo('stage'); out.stage = Game.scene instanceof StageSelectScene;
    start({}); Input.isTouch = false; window.dispatchEvent(new Event('blur')); out.blur = G.paused;
    G.closePause(); Input.isTouch = true; window.dispatchEvent(new Event('blur')); out.touch = G.paused; Input.isTouch = false;
    G.dialogue = { update() {}, draw() {} }; G.openPause(); G.closePause(); out.talk = G.resumeWait; G.dialogue = null;
    return out;
  });
  assert(r.wait === 46 && r.bomb === '1,true' && r.again && r.talk === 0 && r.shake === '0,false', `戻るとき: ${JSON.stringify(r)}`); // 止まった絵は揺らさない
  assert(r.main === 'resume,retry,title' && r.extra === 'resume,retry,title' && r.practice === 'resume,retry,stage,title' && r.stage, `項目: ${JSON.stringify(r)}`);
  assert(r.blur && !r.touch, `窓を離れたとき: ${JSON.stringify(r)}`);
});

test('2.27.0：記録に残らないプレイではハイスコア欄が動かない・耐久スペルの説明・続けてスペルのときの間・エンディングの立ち絵', async ({ page }) => {
  const r = await page.evaluate(() => {
    const out = {}, hi = o => { Game.setScene(new GameScene({ difficulty: 1, character: 'reimu', stage: 0, seed: 1, ...o })); T.step(5); const a = G.hiScore; if (o.cont) G.continues = 1; G.score = a + 5000; T.step(2); return G.hiScore - a; };
    out.hi = [hi({}), hi({ practice: true }), hi({ chokotto: true }), hi({ cont: true })].join();
    // 耐久スペルは、はじめにまん中で説明する。ふつうのスペルでは出さない
    const msgs = (boss, name, diff) => { const ph = [...STAGES, ...EXTRA_STAGES].flatMap(s => s.bosses).find(b => b.id === boss).phases.filter(p => Math.min(diff, 3) >= (p.minDiff || 0));
      startBossTest({ boss, phase: ph.findIndex(p => p.name && p.name.includes(name)) + 1, diff }); G.cheat = true; let i = 0; while (!G.spell && i++ < 900) Game.update(); return G.messages.map(m => m.text).join(); };
    out.surv = [msgs('yanari', '時間稼ぎ', 1), msgs('konjin', '四方塞がり', 4), msgs('yanari', '夜中の家鳴り', 1)].join('|');
    // 取得のあと、次もスペルなら長く待つ
    const gap = failed => { startBossTest({ boss: 'yanari', phase: 1, diff: 1 }); G.cheat = true; const g = G, sp = { type: 'spell', name: 'てすと', hp: 10, time: 30, *script() { for (;;) yield; } };
      let i = 0; while (!(g.boss && g.boss.phase) && i++ < 900) Game.update();
      g.bossPhases = [sp, sp]; const it = g.runPhase(g.boss, sp, 0, 2); it.next(); g.spellFailed = failed; g.boss.hp = 0; let n = 0; for (let v = it.next(); !v.done; v = it.next()) n += typeof v.value === 'number' ? v.value : 1; return n; };
    out.gap = gap(false) - gap(true);
    // 魔理沙の3・4ページだけ、自機の立ち絵を出さない
    const who = []; const f = window.drawPortrait; window.drawPortrait = (c, id) => { who.push(id); };
    for (const id of ['reimu', 'marisa']) { Game.setScene(new GameScene({ difficulty: 1, character: id, stage: 0, seed: 1 })); const s = new EndingScene(G);
      for (let i = 0; i < s.data.pages.length; i++) { who.length = 0; s.page = i; s.draw(Game.ctx); out[id] = (out[id] || '') + (who.includes(id) ? 1 : 0); } }
    window.drawPortrait = f;
    return out;
  });
  assert(r.hi === '5000,0,0,0', `ハイスコア欄: ${r.hi}`);
  assert(r.surv === '耐久スペル|耐久スペル|', `耐久の説明: ${r.surv}`);
  assert(r.gap === 40, `スペルの間: ${r.gap}`);
  assert(/^1+$/.test(r.reimu) && r.marisa === '11001', `エンディングの立ち絵: ${r.reimu} ${r.marisa}`);
});

test('2.27.0：ちょこっとプレイの印の波では、本編の同じ波と同じ数の敵が出る（印を付けた同じコマで出す敵も）', async ({ page }) => {
  const r = await page.evaluate(() => {
    const count = (stage, chokotto) => {
      Game.setScene(new GameScene({ difficulty: 1, character: 'reimu', stage, chokotto, practice: !chokotto, seed: 5 })); const g = G; g.cheat = true;
      const se = window.spawnEnemy, falling = ['tileobj', 'paper', 'kedama']; let n = 0; // 降ってくるものは、前の波の残りが混ざるので数えない
      window.spawnEnemy = o => { const e = se(o); if (g.inRoad && !g.boss && g.roadShow && e.alive && !falling.includes(o.kind)) n++; return e; };
      for (let f = 0; f < 60000 && g.inRoad !== false; f++) { Game.update(); if (g.dialogue) { g.dialogue.i = g.dialogue.lines.length; g.dialogue.done = true; } }
      window.spawnEnemy = se;
      return n;
    };
    return [0, 1, 2, 3, 4, 5].map(st => [count(st, false), count(st, true)].join('→'));
  });
  for (const [i, v] of r.entries()) { const [a, b] = v.split('→').map(Number); assert(a > 0 && a === b, `${i + 1}面の印の波の敵（本編→ちょこっと）: ${r.join(' ')}`); }
});

// ------------------------------------------------------------
//  実行
// ------------------------------------------------------------
(async () => {
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  const list = TESTS.filter(t => (FULL || !t.full) && (!FILTER || t.name.includes(FILTER)));
  console.log(`テスト対象: ${path.relative(root, TARGET)}（${list.length}件）`);
  let failed = 0;
  for (const t of list) {
    const t0 = Date.now();
    let game = null;
    try {
      if (!t.noPage) game = await openGame(browser);
      await t.fn({ ...(game || {}), browser });
      if (game && game.errors.length) throw new Error(`エラーが出た:\n    ${game.errors.join('\n    ')}`);
      console.log(`  ✔ ${t.name}（${((Date.now() - t0) / 1000).toFixed(1)}秒）`);
    } catch (e) {
      failed++;
      console.log(`  ✘ ${t.name}\n    ${e.message}`);
    } finally {
      if (game) await game.context.close();
    }
  }
  await browser.close();
  console.log(failed ? `\n${failed}件 失敗しました` : '\nすべて成功しました');
  process.exit(failed ? 1 : 0);
})();
