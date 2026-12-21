// Interval player engine: timing, cues and wake lock. The UI subscribes with onUpdate.
import { say, speak, beep, tick, sfx, stopBreathing, preloadClip, stopSpeaking, voiceSettings, DEFAULT_SFX } from './voice.js?v=24';

export const NEXT_UP_AT = 9;   // seconds left when "Next up …" is spoken (steps of 14 s or more)

export class Player {
  constructor(steps, { onUpdate, onFinish, nameOf, speechOf }) {
    this.steps = steps;
    this.onUpdate = onUpdate; this.onFinish = onFinish;
    this.nameOf = nameOf || (s => s.name);
    this.speechOf = speechOf || (s => s.cmd_start || this.nameOf(s));
    this.i = -1; this.phase = 'countdown'; this.paused = false;
    this.stepStart = 0; this.pausedAt = 0; this.skippedExercise = false;
    this.cued = new Set(); this.count = 3; this.timer = null; this.wake = null; this.delayed = null;
    steps.forEach(s => { preloadClip(s.audio_start); preloadClip(s.audio_end); });
  }

  /** Every line this workout can say, roughly in the order it says them (so a natural voice can make them ahead). */
  lines() {
    const out = ['3', '2', '1', 'Go!'];
    this.steps.forEach((s, i) => {
      const next = this.steps[i + 1];
      let text = s.cmd_start || (s.t === 'rest' ? 'Rest.' : this.speechOf(s));
      if (s.secs < 14 && next && s.t === 'rest') text += ' ' + (next.t === 'rest' ? 'Rest is next.' : `Next up, ${this.nameOf(next)}.`);
      if (!s.audio_start) out.push(text);
      if (s.secs >= 14) out.push(next ? (next.t === 'rest' ? 'Rest is next.' : `Next up, ${this.nameOf(next)}.`) : 'Last one. Finish strong!');
      if (s.cmd_end && !s.audio_end) out.push(s.cmd_end);
    });
    out.push('Workout complete. Great job!', 'Paused', 'Resume');
    return out;
  }

  // ---------------------------------------------------------- lifecycle
  start() {
    this.lockScreen();
    this._vis = () => { if (document.visibilityState === 'visible') { this.lockScreen(); this.tick(); } };
    document.addEventListener('visibilitychange', this._vis);
    this.phase = 'countdown'; this.count = 3; this.stepStart = performance.now();
    this.startedWall = Date.now(); this.pausedMs = 0; this.skipped = new Set();   // for the workout's saved summary
    say('3'); beep(660);
    this.timer = setInterval(() => this.tick(), 150);
    this.emit();
  }
  stop() {
    clearInterval(this.timer); this.timer = null; clearTimeout(this.delayed); stopSpeaking(); stopBreathing();
    document.removeEventListener('visibilitychange', this._vis);
    try { this.wake?.release(); } catch { } this.wake = null;
  }
  async lockScreen() {
    try { if ('wakeLock' in navigator && !this.wake) { this.wake = await navigator.wakeLock.request('screen'); this.wake.addEventListener?.('release', () => { this.wake = null; }); } } catch { }
  }

  // ---------------------------------------------------------- state
  get step() { return this.steps[this.i]; }
  get next() { return this.steps[this.i + 1]; }
  elapsed() { return ((this.paused ? this.pausedAt : performance.now()) - this.stepStart) / 1000; }
  remaining() {
    if (this.phase === 'countdown') return Math.max(0, 4 - this.elapsed());
    return this.step ? Math.max(0, this.step.secs - this.elapsed()) : 0;
  }
  emit() { this.onUpdate?.(this); }
  soundOf(s, which) { return s['snd_' + which] || DEFAULT_SFX[s.t === 'rest' ? 'rest' : 'ex'][which]; }
  nextUpText() {
    const n = this.next;
    if (!n) return 'Last one. Finish strong!';
    return n.t === 'rest' ? 'Rest is next.' : `Next up, ${this.nameOf(n)}.`;
  }

  // ---------------------------------------------------------- timing
  tick() {
    if (this.paused || !this.timer) return;
    const el = this.elapsed();
    if (this.phase === 'countdown') {
      const c = 3 - Math.floor(el);
      if (c !== this.count && c >= 1) { this.count = c; say(String(c)); beep(660); }
      if (el >= 3 && this.count !== 0) { this.count = 0; say('Go!'); beep(990, 0.35); }
      if (el >= 3.6) { this.phase = 'run'; this.begin(0, performance.now() - (el - 3.6) * 1000); }
      this.emit(); return;
    }
    // catch up if the phone slept: move through any steps that have fully elapsed
    let guard = 0;
    while (this.step && this.elapsed() >= this.step.secs && guard++ < 500) {
      const over = this.elapsed() - this.step.secs;
      this.endStep(guard > 1);
      if (this.i + 1 >= this.steps.length) { this.finish(); return; }
      this.begin(this.i + 1, performance.now() - over * 1000, over > 1.5);
    }
    const s = this.step, rem = this.remaining(), vs = voiceSettings();
    const countIn = +vs.countIn || 5;
    // "Next up" a few seconds before the count-in starts
    if (vs.nextUp !== false && s.secs >= 14 && rem <= NEXT_UP_AT && rem > countIn && !this.cued.has('next')) {
      this.cued.add('next'); speak(this.nextUpText());
    }
    // count-in beeps: 5, 4, 3, 2, 1 (or 3, 2, 1)
    const n = Math.ceil(rem);
    if (n >= 1 && n <= countIn && s.secs > countIn + 1 && !this.cued.has('t' + n)) { this.cued.add('t' + n); tick(n); }
    this.emit();
  }

  begin(i, startedAt = performance.now(), silent = false) {
    stopBreathing(); clearTimeout(this.delayed);
    this.i = i; this.stepStart = startedAt; this.cued = new Set();
    const s = this.step;
    if (silent) return;
    sfx(this.soundOf(s, 'start'));
    let text = s.cmd_start || (s.t === 'rest' ? 'Rest.' : this.speechOf(s));
    // a short rest gets no "next up" later, so say it now
    if (s.secs < 14 && this.next && voiceSettings().nextUp !== false && s.t === 'rest') text += ' ' + this.nextUpText();
    this.delayed = setTimeout(() => say(text, s.audio_start), 380);
  }
  endStep(silent = false) {
    const s = this.step;
    stopBreathing();
    if (silent) return;
    sfx(this.soundOf(s, 'end'));
    if (s.cmd_end || s.audio_end) setTimeout(() => say(s.cmd_end, s.audio_end), 300);
  }
  finish() {
    this.phase = 'done'; this.stop();
    beep(880, 0.15); setTimeout(() => beep(1175, 0.4), 180);
    const last = this.steps[this.steps.length - 1];
    if (!last?.cmd_end && !last?.audio_end) setTimeout(() => say('Workout complete. Great job!'), 500);
    this.onFinish?.(this);
  }

  // ---------------------------------------------------------- controls
  togglePause() {
    if (this.phase === 'done') return;
    if (this.paused) {
      this.stepStart += performance.now() - this.pausedAt; this.pausedMs += performance.now() - this.pausedAt; this.paused = false; say('Resume');
      if (this.step?.t === 'rest' && this.soundOf(this.step, 'start') === 'breath') sfx('breath');
    } else { this.pausedAt = performance.now(); this.paused = true; stopSpeaking(); stopBreathing(); clearTimeout(this.delayed); say('Paused'); }
    this.emit();
  }
  back() {
    if (this.phase !== 'run') return;
    const target = this.elapsed() > 3 || this.i === 0 ? this.i : this.i - 1;
    this.paused = false; this.begin(target); this.emit();
  }
  skip() {
    if (this.phase === 'countdown') { this.phase = 'run'; this.begin(0); this.emit(); return; }
    if (this.phase !== 'run') return;
    if (this.step.t === 'ex') this.skippedExercise = true;
    this.skipped?.add(this.i);
    this.paused = false;
    if (this.i + 1 >= this.steps.length) { this.finish(); return; }
    this.begin(this.i + 1); this.emit();
  }
}
