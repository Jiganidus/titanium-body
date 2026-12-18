// Interval player engine: timing, cues and wake lock. The UI subscribes with onUpdate.
import { say, beep, preloadClip, stopSpeaking } from './voice.js?v=3';

export class Player {
  constructor(steps, { onUpdate, onFinish, nameOf }) {
    this.steps = steps;
    this.onUpdate = onUpdate; this.onFinish = onFinish; this.nameOf = nameOf || (s => s.name);
    this.i = -1; this.phase = 'countdown'; this.paused = false;
    this.stepStart = 0; this.pausedAt = 0; this.skippedExercise = false;
    this.workSecs = 0; this.lastBeep = null; this.count = 3; this.timer = null; this.wake = null;
    steps.forEach(s => { preloadClip(s.audio_start); preloadClip(s.audio_end); });
  }

  // ---------------------------------------------------------- lifecycle
  start() {
    this.lockScreen();
    this._vis = () => { if (document.visibilityState === 'visible') { this.lockScreen(); this.tick(); } };
    document.addEventListener('visibilitychange', this._vis);
    this.phase = 'countdown'; this.count = 3; this.stepStart = performance.now();
    say('3'); beep(660);
    this.timer = setInterval(() => this.tick(), 200);
    this.emit();
  }
  stop() {
    clearInterval(this.timer); this.timer = null; stopSpeaking();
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
    const rem = Math.ceil(this.remaining());
    if (rem <= 3 && rem >= 1 && this.lastBeep !== `${this.i}:${rem}` && this.step.secs > 5) {
      this.lastBeep = `${this.i}:${rem}`; beep(rem === 1 ? 740 : 620, 0.1, 0.2);
    }
    this.emit();
  }

  begin(i, startedAt = performance.now(), silent = false) {
    this.i = i; this.stepStart = startedAt; this.lastBeep = null;
    const s = this.step;
    if (silent) return;
    let text = s.cmd_start;
    if (!text) text = s.t === 'rest' ? (this.next ? `Rest. Next up, ${this.nameOf(this.next)}.` : 'Rest.') : this.nameOf(s);
    else if (s.t === 'rest' && this.next && !/next/i.test(text)) text = `${text} Next up, ${this.nameOf(this.next)}.`;
    say(text, s.audio_start);
  }
  endStep(silent = false) {
    const s = this.step;
    if (s.t === 'ex') this.workSecs += s.secs;
    if (silent) return;
    if (s.cmd_end || s.audio_end) say(s.cmd_end, s.audio_end);
    beep(s.t === 'ex' ? 520 : 880, 0.3, 0.25);
  }
  finish() {
    this.phase = 'done'; this.stop();
    beep(880, 0.15); setTimeout(() => beep(1175, 0.4), 180);
    const last = this.steps[this.steps.length - 1];
    if (!last?.cmd_end && !last?.audio_end) say('Workout complete. Great job!');
    this.onFinish?.(this);
  }

  // ---------------------------------------------------------- controls
  togglePause() {
    if (this.phase === 'done') return;
    if (this.paused) { this.stepStart += performance.now() - this.pausedAt; this.paused = false; say('Resume'); }
    else { this.pausedAt = performance.now(); this.paused = true; stopSpeaking(); say('Paused'); }
    this.emit();
  }
  back() {
    if (this.phase !== 'run') return;
    const target = this.elapsed() > 3 || this.i === 0 ? this.i : this.i - 1;
    this.resumeIfPaused(); this.begin(target); this.emit();
  }
  skip() {
    if (this.phase === 'countdown') { this.phase = 'run'; this.begin(0); this.emit(); return; }
    if (this.phase !== 'run') return;
    if (this.step.t === 'ex') this.skippedExercise = true;
    this.resumeIfPaused();
    if (this.i + 1 >= this.steps.length) { this.finish(); return; }
    this.begin(this.i + 1); this.emit();
  }
  resumeIfPaused() { if (this.paused) { this.paused = false; } }
}
