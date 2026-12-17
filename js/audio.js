/* SIK ROYAL — audio. Every sound and every piece of music is synthesised live with Web Audio,
 * so the game ships without audio files and all sounds share one palette. */
(function (root) {
  'use strict';
  const SR = root.SR = root.SR || {};
  const Au = { ctx: null, master: null, music: null, sfx: null, musicOn: true, sfxOn: true, _noise: null, _seq: null, _lastPlay: {} };
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);

  Au.init = function () {
    if (Au.ctx) { if (Au.ctx.state === 'suspended') Au.ctx.resume(); return; }
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return;
    const ctx = Au.ctx = new AC();
    Au.master = ctx.createDynamicsCompressor();
    Au.master.threshold.value = -14; Au.master.ratio.value = 4;
    Au.master.connect(ctx.destination);
    Au.music = ctx.createGain(); Au.music.gain.value = Au.musicOn ? 0.32 : 0; Au.music.connect(Au.master);
    Au.sfx = ctx.createGain(); Au.sfx.gain.value = Au.sfxOn ? 0.75 : 0; Au.sfx.connect(Au.master);
    const len = ctx.sampleRate * 1.5, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let seed = 12345; for (let i = 0; i < len; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; d[i] = seed / 0x3fffffff - 1; }
    Au._noise = buf;
    if (Au._wantTheme) Au.playTheme(Au._wantTheme);
  };
  Au.setMusic = function (on) { Au.musicOn = on; if (Au.music) Au.music.gain.setTargetAtTime(on ? 0.32 : 0, Au.ctx.currentTime, 0.1); };
  Au.setSfx = function (on) { Au.sfxOn = on; if (Au.sfx) Au.sfx.gain.setTargetAtTime(on ? 0.75 : 0, Au.ctx.currentTime, 0.05); };
  Au.suspend = function () { if (Au.ctx && Au.ctx.state === 'running') Au.ctx.suspend(); };
  Au.resume = function () { if (Au.ctx && Au.ctx.state === 'suspended') Au.ctx.resume(); };

  function tone(o) {
    const ctx = Au.ctx; if (!ctx) return;
    const t = (o.when || ctx.currentTime) + 0.001;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.slide), t + (o.slideT || o.dur));
    if (o.detune) osc.detune.value = o.detune;
    const a = o.a || 0.005, peak = o.vol == null ? 0.3 : o.vol;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + o.dur);
    let node = osc;
    if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; osc.connect(f); node = f; }
    node.connect(g); g.connect(o.dest || Au.sfx);
    osc.start(t); osc.stop(t + a + o.dur + 0.05);
  }
  function noise(o) {
    const ctx = Au.ctx; if (!ctx || !Au._noise) return;
    const t = (o.when || ctx.currentTime) + 0.001;
    const src = ctx.createBufferSource(); src.buffer = Au._noise;
    const f = ctx.createBiquadFilter(); f.type = o.ftype || 'lowpass'; f.frequency.setValueAtTime(o.f || 1200, t); f.Q.value = o.q || 0.8;
    if (o.slide) f.frequency.exponentialRampToValueAtTime(o.slide, t + o.dur);
    const g = ctx.createGain(), a = o.a || 0.003;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.vol == null ? 0.3 : o.vol, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + o.dur);
    src.connect(f); f.connect(g); g.connect(o.dest || Au.sfx);
    src.start(t, Math.random() * 0.5); src.stop(t + a + o.dur + 0.05);
  }
  // Limits how often the same sound may start (busy battles stay pleasant).
  function gate(name, gap) { const now = performance.now(); if (now - (Au._lastPlay[name] || 0) < gap) return false; Au._lastPlay[name] = now; return true; }

  const S = {
    click() { tone({ f: 880, slide: 1320, dur: 0.06, type: 'triangle', vol: 0.18 }); },
    tab() { tone({ f: 660, dur: 0.05, type: 'triangle', vol: 0.14 }); },
    select() { tone({ f: 520, slide: 780, dur: 0.07, type: 'square', vol: 0.06, lp: 2200 }); },
    error() { tone({ f: 180, dur: 0.12, type: 'square', vol: 0.09, lp: 900 }); tone({ f: 150, dur: 0.14, type: 'square', vol: 0.09, lp: 900, when: Au.ctx.currentTime + 0.08 }); },
    deploy() { noise({ f: 600, slide: 3000, dur: 0.18, vol: 0.12, ftype: 'bandpass', q: 1.2 }); tone({ f: 140, slide: 60, dur: 0.18, type: 'sine', vol: 0.35, when: Au.ctx.currentTime + 0.12 }); },
    land(big) { tone({ f: big ? 110 : 170, slide: big ? 40 : 70, dur: big ? 0.35 : 0.14, type: 'sine', vol: big ? 0.5 : 0.25 }); noise({ f: big ? 400 : 900, dur: big ? 0.3 : 0.1, vol: big ? 0.25 : 0.1 }); },
    swing() { if (gate('swing', 45)) noise({ f: 1800, slide: 600, dur: 0.1, vol: 0.06, ftype: 'bandpass', q: 2 }); },
    hit(kind) {
      if (!gate('hit', 35)) return;
      if (kind === 'stonehorn') { tone({ f: 90, slide: 45, dur: 0.22, vol: 0.45 }); noise({ f: 500, dur: 0.18, vol: 0.25 }); }
      else if (kind === 'ember') { noise({ f: 2500, slide: 500, dur: 0.16, vol: 0.14, ftype: 'bandpass' }); }
      else if (kind === 'bolt') { tone({ f: 1600, slide: 400, dur: 0.08, type: 'sawtooth', vol: 0.06, lp: 4000 }); }
      else { tone({ f: 220, slide: 110, dur: 0.07, type: 'triangle', vol: 0.18 }); noise({ f: 1400, dur: 0.05, vol: 0.08 }); }
    },
    shoot(kind) {
      if (!gate('shoot' + kind, 60)) return;
      if (kind === 'ember') { noise({ f: 900, slide: 2600, dur: 0.15, vol: 0.09, ftype: 'bandpass', q: 1.5 }); }
      else if (kind === 'bolt') { tone({ f: 900, slide: 2400, dur: 0.1, type: 'sawtooth', vol: 0.05, lp: 5000 }); }
      else if (kind === 'thorn') { noise({ f: 3000, slide: 1200, dur: 0.06, vol: 0.08, ftype: 'highpass' }); }
      else if (kind === 'arrow') { tone({ f: 520, slide: 300, dur: 0.06, type: 'triangle', vol: 0.08 }); }
      else if (kind === 'orb') { tone({ f: 660, slide: 990, dur: 0.12, type: 'sine', vol: 0.1 }); }
    },
    death(big) { if (!gate('death', 40)) return; noise({ f: big ? 700 : 1600, slide: 200, dur: big ? 0.5 : 0.2, vol: big ? 0.3 : 0.14 }); tone({ f: big ? 160 : 420, slide: big ? 50 : 200, dur: big ? 0.4 : 0.12, type: 'triangle', vol: 0.12 }); },
    towerDown() { tone({ f: 70, slide: 28, dur: 1.2, vol: 0.7 }); noise({ f: 900, slide: 80, dur: 1.4, vol: 0.5 }); noise({ f: 3000, slide: 400, dur: 0.6, vol: 0.18, ftype: 'bandpass', when: Au.ctx.currentTime + 0.1 }); },
    cometFall() { tone({ f: 1800, slide: 300, dur: 0.9, type: 'sine', vol: 0.08 }); noise({ f: 2000, slide: 400, dur: 0.9, vol: 0.06, ftype: 'bandpass' }); },
    cometImpact() { tone({ f: 80, slide: 30, dur: 0.8, vol: 0.7 }); noise({ f: 1400, slide: 100, dur: 0.9, vol: 0.45 }); },
    crown() { const t = Au.ctx.currentTime; [72, 76, 79, 84].forEach((m, i) => tone({ f: mtof(m), dur: 0.25, type: 'triangle', vol: 0.16, when: t + i * 0.07 })); },
    beep(high) { tone({ f: high ? 1320 : 880, dur: high ? 0.35 : 0.12, type: 'square', vol: 0.07, lp: 3000 }); },
    alert() { const t = Au.ctx.currentTime; [0, 0.18].forEach(d => tone({ f: 1046, slide: 1568, dur: 0.12, type: 'square', vol: 0.06, lp: 3000, when: t + d })); },
    coin() { const t = Au.ctx.currentTime; tone({ f: 1318, dur: 0.06, type: 'square', vol: 0.05, lp: 4000, when: t }); tone({ f: 1975, dur: 0.18, type: 'square', vol: 0.05, lp: 4000, when: t + 0.06 }); },
    open() { const t = Au.ctx.currentTime; noise({ f: 300, slide: 4000, dur: 0.5, vol: 0.12, ftype: 'bandpass' }); [79, 83, 86, 91].forEach((m, i) => tone({ f: mtof(m), dur: 0.4, type: 'triangle', vol: 0.12, when: t + 0.25 + i * 0.06 })); },
    upgrade() { const t = Au.ctx.currentTime; [60, 64, 67, 72, 76, 79, 84].forEach((m, i) => tone({ f: mtof(m), dur: 0.3, type: 'triangle', vol: 0.12, when: t + i * 0.05 })); },
    victory() { const t = Au.ctx.currentTime + 0.05; [[67, 0], [72, 0.15], [76, 0.3], [79, 0.45], [84, 0.65]].forEach(([m, d]) => { tone({ f: mtof(m), dur: 0.35, type: 'square', vol: 0.07, lp: 3500, when: t + d }); tone({ f: mtof(m - 12), dur: 0.35, type: 'triangle', vol: 0.12, when: t + d }); }); [72, 76, 79, 84].forEach(m => tone({ f: mtof(m), dur: 1.4, type: 'triangle', vol: 0.08, when: t + 0.85, a: 0.02 })); },
    defeat() { const t = Au.ctx.currentTime + 0.05; [[69, 0], [65, 0.3], [62, 0.6], [57, 0.95]].forEach(([m, d]) => tone({ f: mtof(m), dur: 0.5, type: 'triangle', vol: 0.15, when: t + d, a: 0.02 })); },
  };
  Au.play = function (name, arg) { if (!Au.ctx || !Au.sfxOn) return; try { S[name] && S[name](arg); } catch (e) { /* audio is best-effort */ } };

  // ---------- music sequencer ----------
  // Each theme: bpm, chord roots (midi), chord quality, melody (scale steps per 8th, null = rest).
  const THEMES = {
    menu: { bpm: 104, roots: [48, 45, 41, 43], q: ['M', 'm', 'M', 'M'], swing: 0.12, lead: 'triangle',
      mel: [7, null, 9, 7, 4, null, 2, 4, 0, null, 2, null, 4, 2, null, null, 7, null, 9, 11, 12, null, 11, 9, 7, null, 4, null, 2, null, null, null] },
    battle0: { bpm: 132, roots: [45, 41, 48, 43], q: ['m', 'M', 'M', 'M'], drums: true, lead: 'square',
      mel: [0, null, 3, 5, 7, null, 5, 3, 5, null, 7, 8, 7, null, 5, null, 3, null, 5, 7, 10, null, 8, 7, 5, 3, null, 2, 0, null, null, null] },
    battle1: { bpm: 140, roots: [40, 36, 43, 38], q: ['m', 'M', 'M', 'm'], drums: true, lead: 'sawtooth',
      mel: [0, 0, 3, null, 5, 6, 7, null, 10, null, 7, 6, 5, null, 3, null, 0, 0, 3, null, 5, 6, 7, null, 3, null, 2, null, 0, null, null, null] },
    battle2: { bpm: 126, roots: [50, 46, 41, 45], q: ['m', 'M', 'M', 'M'], drums: true, lead: 'triangle',
      mel: [7, null, 5, 7, 10, null, 7, null, 12, null, 10, 7, 5, null, 3, null, 2, null, 3, 5, 7, null, 5, 3, 2, null, 0, null, null, null, null, null] },
  };
  const MINOR = [0, 2, 3, 5, 7, 8, 10], MAJOR = [0, 2, 4, 5, 7, 9, 11];
  Au.playTheme = function (name, fast) {
    Au._wantTheme = name; Au._fast = !!fast;
    if (!Au.ctx) return;
    if (Au._seq && Au._seq.name === name) { Au._seq.fast = !!fast; return; }
    Au.stopTheme();
    const th = THEMES[name]; if (!th) return;
    const out = Au.ctx.createGain(); out.gain.value = 0.0001; out.connect(Au.music);
    out.gain.exponentialRampToValueAtTime(1, Au.ctx.currentTime + 1.2);
    const seq = Au._seq = { name, th, out, step: 0, next: Au.ctx.currentTime + 0.1, fast: !!fast };
    seq.timer = setInterval(() => schedule(seq), 30);
  };
  Au.stopTheme = function () {
    const seq = Au._seq; if (!seq) return;
    clearInterval(seq.timer);
    try { seq.out.gain.setTargetAtTime(0.0001, Au.ctx.currentTime, 0.25); setTimeout(() => seq.out.disconnect(), 1500); } catch (e) { }
    Au._seq = null;
  };
  function schedule(seq) {
    const ctx = Au.ctx, th = seq.th;
    if (ctx.state !== 'running') { seq.next = ctx.currentTime + 0.1; return; }
    const eighth = 60 / (th.bpm * (seq.fast ? 1.12 : 1)) / 2;
    while (seq.next < ctx.currentTime + 0.15) {
      const st = seq.step, bar = Math.floor(st / 8) % 4, inBar = st % 8;
      const root = th.roots[bar], minor = th.q[bar] === 'm';
      const when = seq.next + (st % 2 ? (th.swing || 0) * eighth : 0);
      const third = root + (minor ? 3 : 4), fifth = root + 7;
      // bass
      if (inBar === 0 || inBar === 4 || (inBar === 6 && th.drums)) tone({ f: mtof(root - 12 + (inBar === 6 ? 12 : 0)), dur: eighth * 1.6, type: 'triangle', vol: 0.32, when, dest: seq.out, lp: 900 });
      // arpeggio
      const arp = [root, third, fifth, root + 12][inBar % 4] + 12;
      tone({ f: mtof(arp), dur: eighth * 0.8, type: 'sine', vol: 0.06, when, dest: seq.out });
      // pad on bar start
      if (inBar === 0) [root, third, fifth].forEach(m => tone({ f: mtof(m + 12), dur: eighth * 7.5, type: 'triangle', vol: 0.025, a: 0.3, when, dest: seq.out, lp: 1400 }));
      // melody (scale relative to the first chord root)
      const mi = th.mel[st % th.mel.length];
      if (mi != null) {
        const scale = th.q[0] === 'm' ? MINOR : MAJOR;
        const oct = Math.floor(mi / 7), deg = ((mi % 7) + 7) % 7;
        const m = th.roots[0] + 12 + oct * 12 + scale[deg] + (mi > 9 ? 0 : 0);
        tone({ f: mtof(m + 12), dur: eighth * 0.9, type: th.lead, vol: th.lead === 'triangle' ? 0.09 : 0.035, when, dest: seq.out, lp: 2600, a: 0.01 });
      }
      // drums
      if (th.drums) {
        if (inBar === 0 || inBar === 4 || (seq.fast && inBar === 6)) { tone({ f: 120, slide: 40, dur: 0.16, vol: 0.35, when, dest: seq.out }); }
        if (inBar === 2 || inBar === 6) noise({ f: 1800, dur: 0.12, vol: 0.09, when, dest: seq.out, ftype: 'bandpass', q: 0.7 });
        noise({ f: 7000, dur: 0.03, vol: inBar % 2 ? 0.025 : 0.04, when, dest: seq.out, ftype: 'highpass' });
      } else if (inBar % 2 === 0) noise({ f: 6000, dur: 0.02, vol: 0.015, when, dest: seq.out, ftype: 'highpass' });
      seq.step++; seq.next += eighth;
    }
  }

  SR.Audio = Au;
})(typeof self !== 'undefined' ? self : this);
