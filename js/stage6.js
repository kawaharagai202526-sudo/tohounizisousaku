'use strict';
// ============================================================
//  6面：瓦礫の空 ― 中ボス：家鳴 鳴音（名前は出さない）／ボス：座敷 宿美（座敷わらし）
//  崩れた屋敷のがれきが浮かぶ、夜明け前の空（背景 RubbleSkyBG）
//  道中の敵はほかの面と共通のもの（js/stage1.js・stage4.js）も使う
//  中ボスを倒すと、すぐボス戦になる（2.17.0 でユーザーの指定「中ボスを倒すと、即6面戦開始」。前は中ボスのあとにも道中があった）
// ============================================================

// チャージ（2.17.0 でユーザーの指定で足した。演出は js/effects.js の chargeFx）は CHARGE_FRAMES フレーム。
// 音「c」はその長さで止め、終わったら弾けさせる（手鞠唄は「k」、惹きつけは「f」）
const CHARGE_FRAMES = 60;

// ------------------------------------------------------------
//  座敷 宿美の攻撃の部品（最後のスペル「座敷童子のいる家」でも重ねて使う）
//  2.8.0 で資料「化物屋敷異変 スペルカード・弾幕案」をもとに作りかえた
//  弾の見た目：手鞠（temari）、小判（koban。得点アイテムと見まちがえないよう金色の楕円）、足跡（foot）、金色の光弾
// ------------------------------------------------------------

// 手鞠：床や壁で跳ねる。bounces 回跳ねたら、そのまま落ちていく
function temari(x, y, vx, vy, o = {}) {
  let bounces = o.bounces ?? 2;
  return fire({
    x, y, speed: 0, evx: vx, evy: vy, ay: o.gravity ?? 0.05, maxFall: 6, type: 'temari', color: o.color || 'red', silent: true, margin: 60, data: 'temari',
    script: function* (bl) {
      for (;;) {
        if ((bl.x < 10 && bl.evx < 0) || (bl.x > FIELD_W - 10 && bl.evx > 0)) bl.evx = -bl.evx;
        if (bounces > 0 && bl.y > FIELD_H - 12 && bl.evy > 0) { bl.evy = -bl.evy * 0.82; bounces--; }
        if (o.ceiling && bl.y < 10 && bl.evy < 0) bl.evy = -bl.evy;
        yield;
      }
    },
  });
}

// 足音：見えない足音が畳の上を歩き回る。通り道が先に薄く光り、少し遅れてその道筋に弾が走る
function* footsteps(b, o = {}) {
  let x = o.x ?? rand(60, FIELD_W - 60), y = o.y ?? rand(140, 260), a = rand(TAU);
  const stepLen = 18, glow = o.glow ?? dv(50, 46, 40, 36);
  for (let s = 0; ; s++) {
    if (s % dv(7, 6, 6, 5) === 0) a += randSign() * rand(0.6, 1.4); // 向きが変わる瞬間に注意
    let nx = x + Math.cos(a) * stepLen, ny = y + Math.sin(a) * stepLen;
    if (nx < 20 || nx > FIELD_W - 20) { a = Math.PI - a; nx = clamp(nx, 20, FIELD_W - 20); }
    if (ny < 60 || ny > FIELD_H - 30) { a = -a; ny = clamp(ny, 60, FIELD_H - 30); }
    x = nx; y = ny;
    const side = s % 2 ? 1 : -1, px = x + Math.cos(a + Math.PI / 2) * side * 5, py = y + Math.sin(a + Math.PI / 2) * side * 5;
    const dir = a;
    fire({
      x: px, y: py, angle: dir, speed: 0, type: 'foot', color: o.color || 'pink', delay: glow, silent: true,
      script: function* (bl) { yield 20; bl.speed = 0.2; bl.accel = 0.03; bl.maxSpeed = dv(1.3, 1.5, 1.8, 2.0); },
    });
    if (s % 4 === 0) Sound.se('fire'); // 足跡の弾は「m」（2.17.0 でユーザーの指定）
    yield o.interval ?? dv(14, 12, 11, 10);
  }
}

// 「誰もが振り向く福の神」とその次の通常（通常4）の強さ（2.23.0 でユーザーの指定
// 「「誰もが振り向く福の神」とその次の通常弾幕をプラクティスのものをノーマルモードにし、ハード、プラクティスはさらに難化する」）。
// 「プラクティス」は Lunatic（ルナティック）のことと読んだ（プラクティスでも弾幕は難易度と同じで、ちがいがないため。報告した）。
// lv：強さの段（前の Easy・Normal・Hard・Lunatic が 0〜3）。いまは Easy 0（そのまま）・Normal 3（前の Lunatic）・Hard 4・Lunatic 5
const FUKU_LV = [0, 3, 4, 5, 5];
function fukuV(arr) { return arr[FUKU_LV[DIFF]]; }
// 弾の速さ：難易度で決まる弾の速さ（BULLET_SPEED_SCALE）を打ち消して、段に合う速さにする（Normal は前の Lunatic と同じ速さ）
const FUKU_SPEED = [0.78, 0.86, 1.0, 1.12, 1.18, 1.26];
function fukuSpd() { return fukuV(FUKU_SPEED) / BULLET_SPEED_SCALE[DIFF]; }

// 惹きつけ：画面中に撒かれた弾が、ボスに惹きつけられるように集まり、集まりきると花のように開く
//   o：n（撒く数）・pull（集まる速さ）・gather（集まる時間）・petals（花びらの数）・rings（花の重なり）・spd（弾の速さの倍率）・rest
function* attraction(b, o = {}) {
  const spd = o.spd ?? 1;
  for (let loop = 0; ; loop++) {
    const pulled = [];
    const n = o.n ?? dv(16, 20, 26, 32);
    for (let i = 0; i < n; i++) {
      let x, y, tries = 0;
      do { x = rand(10, FIELD_W - 10); y = rand(20, FIELD_H - 10); tries++; } while (dist(x, y, G.player.x, G.player.y) < 70 && tries < 20);
      pulled.push(fire({
        x, y, speed: 0, type: 'ball', color: 'gold', delay: 30, silent: true,
        script: function* (bl) {
          yield 20;
          for (;;) {
            const d = dist(bl.x, bl.y, b.x, b.y);
            if (d < 26) { bl.speed = 0; yield; continue; }
            bl.angle = angleTo(bl.x, bl.y, b.x, b.y);
            bl.speed = Math.min(bl.speed + 0.03 * spd, (o.pull ?? dv(1.3, 1.5, 1.9, 2.2)) * spd);
            yield;
          }
        },
      }));
    }
    Sound.se('kira');
    yield o.gather ?? dv(180, 170, 150, 130);
    // 集めたあとのチャージ（2.17.0 でユーザーの指定で足した。音は「c」）：ボスのまわりに光の粒が集まる
    Sound.se('charge', { dur: CHARGE_FRAMES / 60 });
    for (let f = 0; f < CHARGE_FRAMES; f++) { chargeFx(b.x, b.y, 'rgba(255,220,120,0.9)', 1.5, f); yield; }
    // 花のように開く（2.19.0 でユーザーの指定「誰もが振り向く福の神のチャージ時を c、弾拡時に f」で、散らばるときの音を「k」から「f」にした）
    for (const bl of pulled) if (bl.alive) { bl.script = null; bl.angle = angleTo(b.x, b.y, bl.x, bl.y) + rand(-0.3, 0.3); bl.speed = 0.5 * spd; bl.accel = 0.03 * spd; bl.maxSpeed = 2.0 * spd; }
    const petals = o.petals ?? dv(5, 5, 6, 7), rings = o.rings ?? (DIFF >= 2 ? 2 : 1);
    for (let ring = 0; ring < rings; ring++) {
      for (let p = 0; p < petals; p++) {
        for (let k = 0; k < 5; k++) {
          // 重なりは花びらのあいだを均等にずらす（2つのときは前と同じ π/petals。3つ目が1つ目と同じ向きに重ならないように。2.23.0）
          const a = (p * TAU) / petals + ring * (TAU / petals / rings) + (k - 2) * 0.12;
          fire({ x: b.x, y: b.y, angle: a, speed: (1.2 + (2 - Math.abs(k - 2)) * 0.35 + ring * 0.3) * spd, type: 'ball', color: ['gold', 'pink', 'orange'][ring % 3], silent: true });
        }
      }
    }
    Sound.se('spread');
    yield o.rest ?? 60;
  }
}

// 小判：円形に広げる
function kobanRing(b, n, speed, color = 'gold') {
  fireRing({ x: b.x, y: b.y, n, angle: rand(TAU), speed, type: 'koban', color, silent: true });
  Sound.se('fire');
}

// ------------------------------------------------------------
//  中ボス：家鳴 鳴音（ぼろぼろの5面ボス。座敷様を守るため、最後の力で立ちふさがる。名前は出さない）
// ------------------------------------------------------------
// 2.12.0 でユーザーの指定（「６面道中の守符を前回のものに変更する」）により、2.7.0 までの攻撃に戻した
// （2.8.0〜2.11.x は、一度だけ立ち上がる守符「指一本触れさせない」だった）
const YANARI6_PHASES = [
  {
    type: 'non', hp: 1100, time: 25,
    *script(b) {
      yield 30;
      for (let beat = 0; ; beat++) {
        if (beat % 2 === 0) fireRing({ x: b.x, y: b.y, n: dv(14, 18, 24, 30), angle: rand(TAU), speed: dv(1.6, 1.9, 2.2, 2.5), type: 'ball', color: beat % 4 ? 'purple' : 'pink' });
        else {
          const n = dv(8, 10, 12, 16), off = rand(TAU);
          for (let i = 0; i < n; i++) fire({ x: b.x, y: b.y, angle: off + (i * TAU) / n, speed: 2.0, type: 'rice', color: 'white', silent: true, script: creakScript(beat % 4 === 1 ? 0.3 : -0.3, 4) });
          Sound.se('fire');
        }
        if (beat % 8 === 7) b.wander(50, 60);
        yield 26;
      }
    },
  },
  {
    // かたむきながら、きしむ弾の輪
    type: 'spell', name: '鳴符「最後の家鳴り」', hp: 1200, time: 30,
    *script(b) {
      yield* b.moveTo(FIELD_W / 2, 90, 40);
      const tilt = () => Math.sin(G.frame * 0.015) * dv(0.7, 0.9, 1.1, 1.3);
      for (let loop = 0; ; loop++) {
        const n = dv(12, 16, 20, 26), off = rand(TAU), turn = (loop % 2 ? 1 : -1) * 0.3;
        for (let i = 0; i < n; i++) {
          fire({
            x: b.x, y: b.y, angle: off + (i * TAU) / n, speed: 2.0, type: 'rice', color: loop % 2 ? 'pink' : 'purple', silent: true,
            script: function* (bl) {
              // 進む → 止まる → 向きを変える、を4回。そのあいだも屋敷のかたむきで横に流される
              for (let k = 0; k < 4; k++) {
                for (let f = 0; f < 22; f++) { bl.evx = tilt(); yield; }
                const sp = bl.speed;
                bl.speed = 0;
                for (let f = 0; f < 14; f++) { bl.evx = tilt(); yield; }
                bl.angle += turn;
                bl.speed = Math.max(sp, dv(1.6, 1.9, 2.2, 2.5));
              }
              for (;;) { bl.evx = tilt(); yield; }
            },
          });
        }
        Sound.se('fire');
        yield dv(46, 38, 30, 25);
      }
    },
  },
];

// ------------------------------------------------------------
//  ボス：座敷 宿美（住処を追われた愛しき災難）
//  子どもの遊び（手鞠、隠れ鬼）と、福の神としての栄枯盛衰の二本立て
//  流れ：通常1 → スペル1 → 通常2 → スペル2 → 通常3 → スペル3 → 通常4 → スペル4 →（Hard/Lunatic：スペル5 →）スペル6 → ラストスペル
// ------------------------------------------------------------
const ZASHIKI_PHASES = [
  {
    // 通常1：手鞠の弾（お手玉）を、跳ねるような軌道でばら撒く。
    // 2.19.0 でユーザーの指定「追尾弾を削除」「全方位弾やワインダーを追加」：自機狙いの小弾の扇をやめ、全方位ワインダーにした
    type: 'non', hp: 1300, time: 30,
    *script(b) {
      yield* b.moveTo(FIELD_W / 2, 90, 40);
      b.tasks.add(omniWinder(b, { way: dv(3, 3, 3, 4), every: dv(24, 22, 20, 18), swing: 0.6, period: 160, speed: dv(1.4, 1.55, 1.7, 1.85), type: 'small', color: 'pink' }));
      for (let loop = 0; ; loop++) {
        // 手鞠の数は 2.14.0 でユーザーの指定「通常弾（お手玉）の数を2/3にする」で 3/4/5/6 → 2/3/3/4 にした
        for (let i = 0; i < Math.round((dv(3, 4, 5, 6) * 2) / 3); i++) temari(b.x, b.y, rand(-2.2, 2.2), rand(-3.2, -1.6), { color: pick(['red', 'pink', 'orange']) });
        Sound.se('temari'); // 手鞠は前の「ピヨン」という音を大きくしたもの（2.17.0 でユーザーの指定）
        yield dv(40, 34, 28, 24);
        if (loop % 4 === 3) b.wander(50, 50);
      }
    },
  },
  {
    // 数え歌の拍子に合わせて、手鞠の弾がひとつずつ増えて画面中を跳ね回る。「ひとつ、ふたつ……」と十まで数えると、手鞠が一斉に弾ける。
    // 数え始めは手鞠が少ない。数が増える前に、跳ね返りの軌道を覚えておく。Hard/Lunatic は手鞠の跳ねる速さが上がり、弾けたときの小弾が増える
    type: 'spell', name: '童符「手鞠唄の数え歌」', hp: 1700, time: 45,
    *script(b) {
      yield* b.moveTo(FIELD_W / 2, 80, 40);
      const COUNT = ['ひとつ', 'ふたつ', 'みっつ', 'よっつ', 'いつつ', 'むっつ', 'ななつ', 'やっつ', 'ここのつ', 'とお'];
      const sp = dv(1.6, 1.9, 2.2, 2.5);
      for (;;) {
        const balls = [];
        for (let c = 0; c < 10; c++) {
          countWord(COUNT[c], dv(36, 32, 28, 24) + 8);
          const a = rand(TAU);
          balls.push(temari(b.x, b.y, Math.cos(a) * sp, Math.sin(a) * sp, { gravity: 0, bounces: 9999, ceiling: true, color: c % 2 ? 'pink' : 'red' }));
          Sound.se('temari');
          yield dv(36, 32, 28, 24);
        }
        yield 20;
        // 弾ける前のチャージ（2.17.0 でユーザーの指定で足した。音は「c」）：手鞠がゆっくり止まり、まわりから光の粒が集まる
        Sound.se('charge', { dur: CHARGE_FRAMES / 60 });
        for (let f = 0; f < CHARGE_FRAMES; f++) {
          for (const bl of balls) {
            if (!bl.alive) continue;
            bl.evx *= 0.88;
            bl.evy *= 0.88;
            chargeFx(bl.x, bl.y, 'rgba(255,170,210,0.9)', 0.7, f);
          }
          yield;
        }
        // 「とお」で弾ける（音は「k」）。2.14.0 でユーザーの指定により、弾ける弾を2倍にし、速さを 1/1.5 にした（前は 5/6/8/10 個・速さ 1.4）
        for (const bl of balls) {
          if (!bl.alive) continue;
          fireRing({ x: bl.x, y: bl.y, n: dv(5, 6, 8, 10) * 2, angle: rand(TAU), speed: 1.4 / 1.5, type: 'small', color: 'pink', silent: true });
          bl.alive = false;
        }
        Sound.se('burst');
        yield 60;
      }
    },
  },
  {
    // 通常2：小判の弾を円形に広げる（得点アイテムと見まちがえないよう、金色の楕円）
    type: 'non', hp: 1300, time: 30,
    *script(b) {
      yield* b.moveTo(FIELD_W / 2, 90, 40);
      for (let loop = 0; ; loop++) {
        kobanRing(b, dv(12, 14, 18, 22), dv(1.4, 1.6, 1.8, 2.0));
        yield 14;
        if (loop % 2) kobanRing(b, dv(8, 10, 12, 14), 1.1, 'orange');
        yield dv(40, 34, 28, 24);
        if (loop % 4 === 3) b.wander(50, 50);
      }
    },
  },
  {
    // 姿の見えない足音だけが、畳の上を歩き回る。足音の通り道が先に薄く光り、少し遅れてその道筋に弾が走る。
    // 光った道筋をまたがない位置で待つ。足音の向きが変わる瞬間に注意する。Hard/Lunatic は足音が二人分になる
    type: 'spell', name: '福符「座敷わらしの足音」', hp: 1800, time: 45,
    *script(b) {
      yield* b.moveTo(FIELD_W / 2, 50, 40);
      b.tasks.add(footsteps(b, { color: 'pink' }));
      if (DIFF >= 2) b.tasks.add(footsteps(b, { color: 'yellow', x: FIELD_W - 80 }));
      // 2.19.0 でユーザーの指定「全方位弾やワインダーを追加」：ボスから小判のリング弾を、少しずつ回しながら撃つ
      b.tasks.add(omniRings(b, { n: dv(8, 8, 9, 10), every: dv(100, 90, 80, 72), speed: dv(1.2, 1.3, 1.45, 1.6), type: 'koban', color: ['gold', 'orange'], wait: 50 }));
      for (let f = 0; ; f++) {
        if (f % dv(90, 80, 70, 60) === 0) fireFan({ x: b.x, y: b.y, n: 3, spread: 0.4, angle: b.aim(), speed: 2.0, type: 'koban', color: 'gold' });
        yield;
      }
    },
  },
  {
    // 通常3：足跡の形の弾を残しながら、画面をゆっくり歩き回る。
    // 2.19.0 でユーザーの指定「追尾弾を削除」「全方位弾やワインダーを追加」：歩き終わりの自機狙いの小判の扇をやめ、歩きながら全方位ワインダーを撃つ
    type: 'non', hp: 1300, time: 30,
    *script(b) {
      b.tasks.add(omniWinder(b, { way: dv(3, 3, 3, 4), every: dv(26, 24, 22, 20), swing: 0.7, period: 180, speed: dv(1.3, 1.45, 1.6, 1.75), type: 'koban', color: 'gold', wait: 30 }));
      for (let loop = 0; ; loop++) {
        b.move(rand(60, FIELD_W - 60), rand(60, 160), 90, Ease.linear);
        const iv = dv(10, 9, 8, 7);
        for (let f = 0; f < 90; f++) {
          if (f % iv === 0) {
            const a = angleTo(b.prevX, b.y, b.x, b.y);
            fire({ x: b.x + (f % 20 < 10 ? -5 : 5), y: b.y + 12, angle: Math.PI / 2 + rand(-0.4, 0.4), speed: 0, type: 'foot', color: 'pink', silent: f % (iv * 3) !== 0,
              script: function* (bl) { yield 40; bl.accel = 0.02; bl.maxSpeed = dv(1.2, 1.4, 1.7, 1.9); } });
          }
          yield;
        }
      }
    },
  },
  {
    // 画面中に撒かれた弾が、ボスに惹きつけられるようにボスの方へ集まっていく。集まりきると、ボスを中心に花のように開く。
    // 集まる途中の弾は、自機の後ろからも来る。ボスに近づくほど巻き込まれやすい。Hard/Lunatic は集まる速さが上がり、開いたあとの弾が二重になる
    type: 'spell', name: '惹符「誰もが振り向く福の神」', hp: 1900, time: 45,
    *script(b) {
      yield* b.moveTo(FIELD_W / 2, 110, 40);
      // 2.23.0：Normal は前の Lunatic、Hard・Lunatic はさらに強く（fukuV。前はすべて attraction の決まりの値）
      yield* attraction(b, {
        n: fukuV([16, 20, 26, 32, 38, 44]), pull: fukuV([1.3, 1.5, 1.9, 2.2, 2.45, 2.7]), gather: fukuV([180, 170, 150, 130, 118, 106]),
        petals: fukuV([5, 5, 6, 7, 8, 9]), rings: fukuV([1, 1, 2, 2, 2, 3]), spd: fukuSpd(),
      });
    },
  },
  {
    // 通常4：金色の光弾を花のように開く。2.23.0：Normal は前の Lunatic、Hard・Lunatic はさらに強く（fukuV）
    type: 'non', hp: 1400, time: 30,
    *script(b) {
      yield* b.moveTo(FIELD_W / 2, 100, 40);
      const spd = fukuSpd();
      for (let loop = 0; ; loop++) {
        const petals = fukuV([5, 6, 6, 7, 8, 9]), off = rand(TAU);
        for (let p = 0; p < petals; p++) {
          for (let k = 0; k < 5; k++) {
            const a = off + (p * TAU) / petals + (k - 2) * 0.1;
            fire({ x: b.x, y: b.y, angle: a, speed: (1.3 + (2 - Math.abs(k - 2)) * 0.3) * spd, accel: -0.01 * spd, minSpeed: 1.1 * spd, angVel: (loop % 2 ? 1 : -1) * 0.004, type: 'ball', color: 'gold', silent: true });
          }
        }
        Sound.se('fire');
        yield fukuV([64, 56, 48, 42, 38, 34]);
      }
    },
  },
  {
    // 撃ち込むほど弾幕が豪華になっていく。小判の弾が増え、金色の弾が混ざる。ただし弾と一緒に、得点アイテムも大量に出る（資料では家運の福アイテム）。
    // 欲張ってアイテムを取りに行くと危ない。Hard/Lunatic は豪華になる速さが上がる
    type: 'spell', name: '栄符「千客万来・家運隆盛」', hp: 2000, time: 50,
    *script(b) {
      yield* b.moveTo(FIELD_W / 2, 80, 40);
      for (let loop = 0; ; loop++) {
        const lux = clamp((1 - b.hp / b.maxHp) * dv(1.0, 1.2, 1.5, 1.8), 0, 1);
        kobanRing(b, Math.round(dv(8, 10, 12, 14) + lux * dv(8, 10, 14, 18)), 1.4 + lux * 0.5);
        if (lux > 0.3) fireRing({ x: b.x, y: b.y, n: Math.round(6 + lux * 10), angle: rand(TAU), speed: 1.1 + lux * 0.6, type: 'ball', color: 'gold', silent: true });
        if (lux > 0.6) fireFan({ x: b.x, y: b.y, n: 5, spread: 0.7, angle: b.aim(), speed: 2.4, type: 'koban', color: 'orange' });
        // 弾と一緒に得点アイテムも出る
        if (loop % 2 === 0) dropItems(b.x + rand(-40, 40), b.y + 20, { point: 1 + Math.round(lux * 3) });
        yield Math.round(dv(46, 40, 34, 30) - lux * 10);
        if (loop % 5 === 4) b.wander(50, 50);
      }
    },
  },
  {
    // ボスが姿を消し、画面に並んだ瓦礫の陰のどれかに隠れる。隠れている場所から弾が撃たれ、数秒ごとに隠れ場所が変わる。
    // 本物の隠れ場所を撃つとダメージが入る（外れの瓦礫を撃っても何も起きない）。弾の出どころを見て、隠れ場所を当てる
    type: 'spell', name: '鬼符「座敷童子の隠れ鬼」', hp: 1700, time: 50, minDiff: 2,
    *script(b) {
      const spots = [[60, 90], [192, 70], [324, 90], [110, 180], [274, 180]];
      const decoys = [];
      let hide = randInt(0, spots.length - 1);
      for (let loop = 0; ; loop++) {
        // 隠れる（ほかの場所には瓦礫を置く）
        for (const e of decoys) e.alive = false;
        decoys.length = 0;
        b.disguise = false;
        for (let i = 0; i < 20; i++) { b.alpha = 1 - i / 20; yield; }
        hide = (hide + randInt(1, spots.length - 1)) % spots.length;
        b.x = spots[hide][0]; b.y = spots[hide][1];
        spots.forEach(([x, y], i) => {
          if (i !== hide) decoys.push(spawnEnemy({ x, y, kind: 'decoy', hp: 1e9, r: 18, score: 0, drops: {}, keep: true, noBody: true }));
        });
        b.disguise = true;
        b.alpha = 1;
        Sound.se('appear'); // 弾を放つ家（隠れ場所）が出てくるときは「o」（2.17.0 でユーザーの指定）
        for (let f = 0; f < dv(220, 200, 180, 160); f++) {
          if (f % dv(30, 26, 20, 16) === 10) {
            fireFan({ x: b.x, y: b.y, n: dv(3, 3, 5, 5), spread: 0.5, angle: b.aim(), speed: 2.0, type: 'temari', color: 'red' });
          }
          if (f % 60 === 40) fireRing({ x: b.x, y: b.y, n: dv(6, 8, 10, 12), angle: rand(TAU), speed: 1.3, type: 'small', color: 'pink' }); // 家が弾を放つときは「m」
          yield;
        }
      }
    },
  },
  {
    // 背景の屋敷が傾くのに合わせて、画面の弾がすべて傾いた方向へ流れ落ちていく。ボスが「去る」動きをするたびに、傾きが大きくなる。
    // 流れの上流側を保つ。傾きが戻る瞬間に、位置を立て直す。Hard/Lunatic は傾く向きが左右で入れ替わる
    type: 'spell', name: '傾符「去りゆく家の没落」', hp: 1800, time: 50,
    *script(b, g) {
      yield* b.moveTo(FIELD_W / 2, 70, 40);
      // 2.19.0 でユーザーの指定「全方位弾やワインダーを追加」：小判のリング弾を回しながら撃つ（ほかの弾と同じく、傾きで流される）
      b.tasks.add(omniRings(b, { n: dv(7, 8, 9, 10), every: dv(96, 88, 80, 72), speed: dv(1.1, 1.2, 1.35, 1.5), type: 'koban', color: 'gold', wait: 40 }));
      let tilt = 0, target = 0, dir = randSign();
      for (let loop = 0; ; loop++) {
        // 去る：端へ下がると、傾きが大きくなる
        if (DIFF >= 2 && loop % 2 === 1) dir = -dir;
        target = dir * Math.min(1.2, 0.35 + loop * 0.15) * dv(0.6, 0.7, 0.85, 1.0);
        b.move(FIELD_W / 2 - dir * 130, 50, 50);
        for (let f = 0; f < 150; f++) {
          tilt += (target - tilt) * 0.03;
          g.tilt = tilt * 0.14;
          for (const bl of g.bullets.list) if (bl.alive) bl.evx = tilt;
          if (f === 60) b.move(FIELD_W / 2, 80, 60);
          if (f % dv(12, 10, 8, 7) === 0) fire({ x: rand(10, FIELD_W - 10), y: -6, angle: Math.PI / 2, speed: dv(1.3, 1.5, 1.8, 2.0), type: f % 3 ? 'koban' : 'temari', color: f % 3 ? 'gold' : 'red', silent: true });
          if (f % 50 === 25) fireFan({ x: b.x, y: b.y, n: dv(3, 5, 5, 7), spread: 0.7, angle: b.aim(), speed: 2.0, type: 'small', color: 'pink' });
          yield;
        }
        // 傾きが少し戻る瞬間
        target = 0;
        for (let f = 0; f < 40; f++) { tilt += (target - tilt) * 0.06; g.tilt = tilt * 0.14; for (const bl of g.bullets.list) if (bl.alive) bl.evx = tilt; yield; }
      }
    },
  },
  {
    // ラストスペル。屋敷の崩壊が最高潮に達し、それまでのスペルの要素（手鞠、足音、惹きつけ、小判）が順番に重なっていく。
    // 住み着いた家を栄えさせる座敷わらしの総決算。撃破すると、屋敷が完全に崩れ落ち、部屋が光になって人里へ帰っていく
    type: 'spell', name: '家符「座敷童子のいる家」', hp: 2600, time: 70, // 最後のスペル（2.12.0 でユーザーの指定で名前を変えた。前は ラストスペル「座敷童子のいる家」）
    *script(b, g) {
      yield* b.moveTo(FIELD_W / 2, 90, 40);
      g.shake = 30;
      // 2.19.0 でユーザーの指定「全方位弾やワインダーを追加」：はじめから終わりまで、ゆっくりした全方位ワインダーを重ねる
      // （ユーザーの指定には「追尾弾を削除」もあったが、このスペルに自機を狙う弾はもとからない）
      b.tasks.add(omniWinder(b, { way: 3, every: dv(30, 28, 26, 24), swing: 0.5, period: 200, speed: dv(1.1, 1.2, 1.35, 1.5), type: 'small', color: 'pink', wait: 60 }));
      // 手鞠
      b.tasks.add((function* () {
        for (;;) {
          temari(b.x, b.y, rand(-2.2, 2.2), rand(-3.0, -1.6), { color: pick(['red', 'pink']) });
          Sound.se('temari');
          yield dv(34, 28, 24, 20);
        }
      })());
      yield 420;
      // 足音
      b.tasks.add(footsteps(b, { color: 'pink', interval: dv(16, 14, 12, 11) }));
      // 足音といっしょに、円弧に広がる弾幕を一定の間隔で撃ち続ける（2.14.0 でユーザーの指定で足した）。
      // 向きを左右に少しずつ振る。扇の端ほど外へ広がるので、弾と弾のすき間で受ける
      b.tasks.add((function* () {
        for (let k = 0; ; k++) {
          fireFan({ x: b.x, y: b.y, n: dv(9, 11, 13, 15), spread: 1.7, angle: Math.PI / 2 + (k % 2 ? 0.3 : -0.3), speed: dv(1.4, 1.5, 1.7, 1.9), type: 'small', color: 'gold', silent: true });
          Sound.se('fire');
          yield dv(64, 58, 50, 44);
        }
      })());
      yield 420;
      // 惹きつけ
      b.tasks.add(attraction(b, { n: dv(10, 12, 16, 20), gather: 160, rest: 90 }));
      yield 420;
      // 小判
      for (let loop = 0; ; loop++) {
        kobanRing(b, dv(8, 10, 12, 14), 1.5);
        if (loop % 4 === 3) g.shake = 12;
        yield dv(60, 52, 44, 38);
      }
    },
  },
];

// ------------------------------------------------------------
//  道中の敵
// ------------------------------------------------------------

// 鈴を鳴らす妖精：降りてきて止まり、輪と、少し遅れて響く輪を撃つ
function bellFairy(x, stopY = 90) {
  return spawnEnemy({
    x, y: -16, hp: 40, color: 'yellow', score: 3000, drops: { power: 2, point: 2 },
    script: function* (e) {
      yield* e.moveTo(x, stopY, 50);
      for (let k = 0; k < dv(2, 2, 3, 3); k++) {
        const n = dv(8, 12, 16, 20), off = rand(TAU);
        fireRing({ x: e.x, y: e.y, n, angle: off, speed: 1.7, type: 'ball', color: 'yellow' });
        Sound.se('kira');
        yield 16;
        fireRing({ x: e.x, y: e.y, n, angle: off + Math.PI / n, speed: 1.3, type: 'small', color: 'orange', silent: true });
        yield 60;
      }
      e.setMove(0, -Math.PI / 2, 0.05);
    },
  });
}

STAGES.push({
  name: '瓦礫の空',
  nameEn: 'The Sky above the Rubble',
  bg: RubbleSkyBG,
  bgm: 'stage6',
  zako: 'handEye', // 道中の妖精と緑の手は「一つ目の手」の絵にする
  // この面のボス（管理者ページの一覧・ボスの攻撃を試す機能・テストが使う。ボスを増やしたらここにも書く）
  //   id: CHARA_INFO のID  phases: 攻撃の配列  mid: 中ボスなら true（名前を出さない）  bgm: ボス戦の曲  def: 見た目（スペルカードの背景・魔法陣の色など）
  bosses: [
    { id: 'yanari6', phases: YANARI6_PHASES, mid: true, def: { spellBg: 'yanari', circleColor: '220,140,255' } },
    { id: 'zashiki', phases: ZASHIKI_PHASES, bgm: 'boss6', def: { spellBg: 'zashiki', circleColor: '255,220,150', finalDrops: { power: 10, point: 24, bigpower: 1 } } },
  ],
  // 最後の面なので、いちばん難しい
  speedScale: 1.2,
  densityScale: 1.45,
  hpScale: 1.25,
  *script(g) {
    yield 160;
    // 前半：大群 → 降ってくるがれき → 鈴の妖精 → 紙きれと狙撃
    g.tasks.add(swarmStream(-1, 16, { color: 'blue' }));
    yield 50;
    g.tasks.add(swarmStream(1, 16, { color: 'blue' }));
    yield 120;
    g.tasks.add(tileShower(420, dv(20, 30, 42, 56), ['purple', 'blue', 'white'], true));
    yield 100;
    [96, 288].forEach(x => bellFairy(x, 90));
    yield 160;
    g.tasks.add(paperRain(300, dv(30, 42, 56, 70)));
    yield 60;
    g.roadShow = true; // ちょこっとプレイでも遊ぶ波（false まで）
    [80, 192, 304].forEach(x => sniperFairy(x, 100));
    yield 160;
    [100, 284].forEach(x => handEnemy(x, { stopY: 120 }));
    yield 160;
    g.roadShow = false;
    yield* waitClear(300);

    // 中ボス：家鳴 鳴音（名前は出さない。会話のあと戦い、奥へ逃げる）
    const mid = g.spawnStageBoss('yanari6', { x: FIELD_W / 2, y: -50 });
    yield* mid.moveTo(FIELD_W / 2, 100, 60);
    yield* g.talk(STORY.stage6mid[g.charId].before);
    yield* g.fight(mid, YANARI6_PHASES);
    if (mid.hp <= 0) dropItems(mid.x, mid.y, { power: 6, point: 10, bomb: 1 });
    if (STORY.stage6mid[g.charId].after.length) yield* g.talk(STORY.stage6mid[g.charId].after);
    yield* g.bossDown(mid, true);
    // 中ボスを倒すと、すぐボス戦（2.17.0 でユーザーの指定。前はこのあとにも道中（大妖精・鈴の妖精・レーザー・大群・一列の妖精）があった）
  },
  // ボス戦（キー「V」のときはここから始まる）
  *boss(g) {
    const boss = g.spawnStageBoss('zashiki', { x: FIELD_W / 2, y: -50 });
    yield* boss.moveTo(FIELD_W / 2, 100, 70);
    yield* g.talk(STORY.stage6[g.charId].before);
    yield* g.fight(boss, ZASHIKI_PHASES);
    yield* g.bossDown(boss);
    yield* g.talk(STORY.stage6[g.charId].after);
  },
});
