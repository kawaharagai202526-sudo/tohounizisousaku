'use strict';
// ============================================================
//  会話
//  行の書式: [話者ID, 表情, 台詞]
//  ト書き:   { narration: '文' }（話者なし。名前を出さずに文だけ出す）
//  演出:     { bgm: '曲ID' } / { title: 'キャラID' } / { event: '名前' }（背景の event(名前) を呼ぶ）
// ============================================================

// 立ち絵の大きさ（drawPortrait の scale。高さはおよそ scale×56px。会話の枠の後ろに足もとが隠れる）
const DIALOGUE_PORTRAIT_SCALE = 5;

// 会話の中の演出の行（{ bgm } / { title } / { event }）を起こす
function dialogueEffect(a, g) {
  // 難易度で曲が変わることがある（SONGS の byDiff）
  if (a.bgm) { const id = songForDiff(a.bgm); Sound.playBgm(id); g.showBgmTitle(id); }
  if (a.title) g.bossTitle = { id: a.title, frame: 0, low: !g.chokotto }; // low：立ち絵の顔に重ならないように、会話の枠のすぐ上に出す
  if (a.event && g.bg && g.bg.event) g.bg.event(a.event);
}
// 会話を飛ばすとき（ちょこっとプレイ。2.22.0）：台詞は出さずに、演出の行だけを順に起こす
function applyDialogueEffects(lines, g) {
  for (const a of lines) if (!Array.isArray(a) && !a.narration) dialogueEffect(a, g);
}

class Dialogue {
  constructor(lines, g) {
    this.lines = lines;
    this.g = g;
    this.i = -1;
    this.done = false;
    this.frame = 0;
    this.faces = {};
    this.left = g.charId;
    this.right = null;
    this.alphaL = 0;
    this.alphaR = 0;
    this.next();
  }
  next() {
    this.i++;
    while (this.i < this.lines.length && !Array.isArray(this.lines[this.i]) && !this.lines[this.i].narration) {
      dialogueEffect(this.lines[this.i], this.g);
      this.i++;
    }
    if (this.i >= this.lines.length) { this.done = true; return; }
    const line = this.lines[this.i];
    if (!Array.isArray(line)) {
      // ト書き：話者はいないので、立ち絵はどちらも少し暗くする
      this.who = null;
      this.text = line.narration;
      this.chars = 0;
      this.lineFrame = 0;
      return;
    }
    const [who, face, text] = line;
    this.who = who;
    // 読み仮名は、そのキャラクターが最初に話すとき（登場したとき）だけ出す。同じ名前なら別のIDでも一度だけ
    const info = CHARA_INFO[who];
    const seen = this.g.kanaSeen || (this.g.kanaSeen = new Set());
    this.kana = info && info.kana && !seen.has(info.name) ? info.kana : '';
    if (this.kana) seen.add(info.name);
    this.text = text;
    this.chars = 0;
    this.lineFrame = 0;
    this.faces[who] = face;
    if (who !== this.left) this.right = who;
  }
  update() {
    if (this.done) return;
    this.frame++;
    this.lineFrame++;
    this.chars = Math.min(this.text.length, this.chars + 1.2);
    this.alphaL = Math.min(1, this.alphaL + 0.08);
    if (this.right) this.alphaR = Math.min(1, this.alphaR + 0.08);
    const skip = Input.down('skip');
    const advance = (Input.pressed('shot') || Input.anyTap()) && this.lineFrame > 6;
    if (advance || (skip && this.lineFrame > 3)) {
      if (this.chars < this.text.length && !skip) this.chars = this.text.length;
      else this.next();
    }
  }
  draw(ctx) {
    if (this.done) return;
    const t = this.frame;
    const drawChar = (id, x, alphaIn, flip) => {
      if (!id) return;
      const active = this.who === id;
      ctx.globalAlpha = alphaIn * (active ? 1 : 0.45);
      const slide = (1 - alphaIn) * 30 * (flip ? 1 : -1);
      drawPortrait(ctx, id, x + slide, active ? 296 : 304, DIALOGUE_PORTRAIT_SCALE, this.faces[id] || 'normal', t, flip);
      ctx.globalAlpha = 1;
    };
    // 話していない方を奥に
    if (this.who === this.left) { drawChar(this.right, 300, this.alphaR, true); drawChar(this.left, 84, this.alphaL, false); }
    else { drawChar(this.left, 84, this.alphaL, false); drawChar(this.right, 300, this.alphaR, true); }

    const bx = 14, by = 350, bw = FIELD_W - 28, bh = 86;
    ctx.fillStyle = 'rgba(8,6,24,0.88)'; // 後ろの自機やアイテムが、文に重なって見えないくらい
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = 'rgba(210,190,140,0.7)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 2.5, by + 2.5, bw - 5, bh - 5);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    if (this.who) {
      const info = CHARA_INFO[this.who] || { name: this.who, color: '#fff' };
      ctx.font = `bold 13px ${FONT_JP}`;
      strokeText(ctx, info.name, bx + 12, by + 8, info.color, 'rgba(0,0,0,0.9)', 3);
      // 読み仮名は名前の右に小さく（登場したときの台詞だけ）
      if (this.kana) {
        const w = ctx.measureText(info.name).width;
        ctx.font = `10px ${FONT_JP}`;
        strokeText(ctx, `（${this.kana}）`, bx + 14 + w, by + 10, '#d8d0f0', 'rgba(0,0,0,0.9)', 2);
      }
    }
    ctx.font = `15px ${FONT_JP}`;
    ctx.fillStyle = this.who ? '#f4f0ff' : '#e8d8b0';
    // 折り返しは文の全体で1回だけ決める（出てくる途中の文で決めると、語が次の行へ飛ぶ）
    if (this.wrapped !== this.text) { this.wrapped = this.text; this.wrap = wrapPhrase(ctx, this.text, bw - 32); }
    let left = Math.floor(this.chars);
    const three = this.wrap.length > 2;
    this.wrap.slice(0, 3).forEach((ln, i) => {
      if (left > 0) ctx.fillText(ln.slice(0, left), bx + 14, by + (three ? 26 : 28) + i * (three ? 18 : 20));
      left -= ln.length;
    });
    if (this.chars >= this.text.length) {
      ctx.fillStyle = `rgba(255,230,160,${0.5 + 0.5 * Math.sin(t * 0.2)})`;
      ctx.beginPath();
      ctx.moveTo(bx + bw - 18, by + bh - 16); ctx.lineTo(bx + bw - 10, by + bh - 16); ctx.lineTo(bx + bw - 14, by + bh - 10);
      ctx.fill();
    }
  }
}
