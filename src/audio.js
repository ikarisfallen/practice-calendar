/* Backing track for a score snippet: recorded drum loop, piano comping and an optional lead voice.
   Ported from the song practice app (same drum loops, Salamander piano, electric guitar lead, same comping rules),
   written against plain Web Audio so nothing extra is inlined. Piano and lead samples are fetched on first use. */
(function (G) {
  'use strict';
  const PIANO_URL = 'https://tonejs.github.io/audio/salamander/', LEAD_URL = 'https://nbrosowsky.github.io/tonejs-instruments/samples/guitar-electric/';
  const PIANO = ['A2', 'C3', 'Ds3', 'Fs3', 'A3', 'C4', 'Ds4', 'Fs4', 'A4', 'C5', 'Ds5', 'Fs5', 'A5', 'C6'];
  const LEAD = ['E2', 'A2', 'C3', 'Ds3', 'Fs3', 'A3', 'C4', 'Ds4', 'Fs4', 'A4', 'C5', 'Ds5'];
  // Tempo tiers as in the song practice app: each loop is 4 bars of 4/4 and is rate-shifted to the chosen tempo.
  const LOOPS = [[90, 'drums/ballad-4-4-80bpm.mp3'], [110, 'drums/medium-4-4-100bpm.mp3'], [150, 'drums/medium-4-4-120bpm.mp3'], [1e9, 'drums/up-4-4-180bpm.mp3']], LOOP_BEATS = 16;
  const nameMidi = n => { const m = n.match(/^([A-G])(s?)(\d)$/); return 12 * (+m[3] + 1) + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] ? 1 : 0); };

  let ctx = null, out = {}, bufs = {}, noise = null, timer = null, live = [], token = 0;
  function init() {
    if (ctx) return;
    ctx = new (G.AudioContext || G.webkitAudioContext)();
    const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
    const verb = ctx.createConvolver(), n = ctx.sampleRate * 2.2 | 0, ir = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); }
    verb.buffer = ir; verb.connect(gain(0.18, ctx.destination));
    out.piano = gain(0.3, ctx.destination); out.piano.connect(verb);
    out.lead = gain(0.32, ctx.destination); out.lead.connect(verb);
    out.drums = gain(0.36, ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 0.06 | 0, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  function load(url) {
    return bufs[url] || (bufs[url] = fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(a => ctx.decodeAudioData(a)).catch(() => { delete bufs[url]; return null; }));
  }
  const kit = (base, names) => Promise.all(names.map(n => load(base + n + '.mp3').then(b => b && { m: nameMidi(n), b }))).then(l => l.filter(Boolean));
  function keep(src) { live.push(src); src.onended = () => { const i = live.indexOf(src); if (i >= 0) live.splice(i, 1); }; }
  function note(k, dest, m, t, dur, vel, rel) {
    if (!k.length) return;
    let s = k[0]; k.forEach(x => { if (Math.abs(x.m - m) < Math.abs(s.m - m)) s = x; });
    const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = s.b; src.playbackRate.value = Math.pow(2, (m - s.m) / 12);
    g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + dur, rel / 4); src.connect(g); g.connect(dest); src.start(t); src.stop(t + dur + rel * 1.5); keep(src);
  }
  function click(t, accent) {
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); src.buffer = noise; f.type = 'highpass'; f.frequency.value = 2500;
    g.gain.setValueAtTime(accent ? 1.9 : 1.1, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05); src.connect(f); f.connect(g); g.connect(out.drums); src.start(t); keep(src);
  }
  // Root-position chord tones from C3 up with a random inversion, as in the song practice app's jazzVoicing.
  function voicing(ch) {
    const c = G.Core.chordIvs(ch), notes = c.t.map(i => 48 + c.pc + i), inv = Math.floor(Math.random() * Math.min(notes.length, 3));
    for (let k = 0; k < inv; k++) notes.push(notes.shift() + 12);
    return notes;
  }
  // Times are in eighth notes. Only a plain offbeat eighth is swung; triplets and sixteenths stay where they are written.
  const swing = x => { const b = Math.floor(x / 2) * 2; return Math.abs(x - b - 1) < 0.02 ? b + 4 / 3 : x; };
  function plan(bars) {
    let active = null, open = null; const comp = [], lead = [];
    bars.forEach((b, bi) => {
      const cs = (b.chords || []).slice().sort((x, y) => x.t - y.t);
      comp.push(active && !cs.some(c => c.t < 0.01) ? [{ t: 0, ch: active }].concat(cs) : cs);
      if (cs.length) active = cs[cs.length - 1].ch;
      let t = bi * 8;
      b.notes.forEach(n => {
        const s = t; t += n.r;
        if (!n.p) { open = null; return; }
        if (n.cont && open) open.e = t; else lead.push(open = { s, e: t, m: G.Core.midi(n.p) });
        if (!n.tie) open = null;
      });
    });
    return { comp, lead };
  }

  function stop() { token++; if (timer) clearInterval(timer); timer = null; live.slice().forEach(s => { try { s.onended = null; s.stop(); } catch (e) { } }); live = []; }
  // bars: a passage from Core. opts: { tempo, lead, countIn }. Loops until stop(). Resolves to what is sounding, or null if it was stopped while loading.
  async function play(bars, opts) {
    stop(); init(); const my = token;
    try { await ctx.resume(); } catch (e) { }
    const tempo = opts.tempo, e8 = 30 / tempo, bar = 8 * e8, p = plan(bars), sw = opts.straight ? x => x : swing; // straight: the lead plays even eighths
    const [drum, piano, lead] = await Promise.all([load(LOOPS.find(l => tempo < l[0])[1]), kit(PIANO_URL, PIANO), opts.lead ? kit(LEAD_URL, LEAD) : []]);
    if (my !== token) return null;
    const t0 = ctx.currentTime + 0.12, start = opts.countIn ? t0 + bar : t0;
    if (opts.countIn) for (let i = 0; i < 4; i++) click(t0 + i * 2 * e8, i === 0); // one bar of clicks
    if (drum) {
      const src = ctx.createBufferSource(); src.buffer = drum; src.loop = true;
      src.playbackRate.value = tempo / (60 * LOOP_BEATS / drum.duration); // the loop's true tempo comes from its length, so it cannot drift
      src.connect(out.drums); src.start(start); keep(src);
    }
    let n = 0;
    const tick = () => {
      while (start + n * bar < ctx.currentTime + 1.5) {
        const bi = n % bars.length, at = start + n * bar, cs = p.comp[bi];
        const stab = (t, ch, dur) => voicing(ch).forEach(m => note(piano, out.piano, m, at + t * e8, dur, 0.45 + Math.random() * 0.35, 1.2));
        cs.forEach(c => stab(c.t, c.ch, 2 * e8)); // every chord gets a stab where it falls
        if (cs.length === 1 && Math.random() < 0.4) stab(Math.floor(Math.random() * 3) * 2 + 4 / 3, cs[0].ch, e8); // sometimes one upbeat in a one-chord bar
        if (opts.lead) p.lead.forEach(x => { if (x.s >= bi * 8 && x.s < bi * 8 + 8) note(lead, out.lead, x.m, at + (sw(x.s) - bi * 8) * e8, Math.max(0.08, (sw(x.e) - sw(x.s)) * e8 - 0.02), 0.7, 0.4); });
        n++;
      }
    };
    tick(); timer = setInterval(tick, 100);
    return { drums: !!drum, piano: piano.length > 0, lead: !opts.lead || lead.length > 0, start, beat: 2 * e8 }; // start: AudioContext time of bar 1, beat 1
  }
  G.Backing = { play, stop, context: () => { init(); return ctx; } };
})(typeof window !== 'undefined' ? window : globalThis);
