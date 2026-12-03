// Builds src/listen.js: the note detection from David's rhythm practice app (copied unchanged) plus capture and
// transcription for this app. Run from the project root.
const fs = require('fs');
const src = fs.readFileSync('../rhythm-practice/js/analysis.js', 'utf8').replace(/\r\n/g, '\n').split('\n');
const a = src.findIndex(l => l.includes('function makeFFT(n)')), b = src.findIndex(l => l.includes('// expected: [{ index, t, dur, beforeRest, root }]'));
if (a < 0 || b < 0) throw new Error('could not find the detection functions');
const detect = src.slice(a, b).join('\n');

const out = `/* Listening to a take: note starts and pitches from the microphone, lined up with the backing track's beats.
   The detection functions (makeFFT to pitchAt) are copied unchanged from David's rhythm practice app
   (../rhythm-practice/js/analysis.js); re-run tools/make-listen.js to refresh them. Capture and transcription are this app's. */
(function (G) {
  'use strict';

${detect}
  /* ---- capture: microphone samples on the same clock as the backing track ---- */
  let cap = null;
  async function start(ctx) {
    stop();
    // Processing meant for speech wrecks a bass signal, so it is all switched off.
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const node = ctx.createMediaStreamSource(stream), proc = ctx.createScriptProcessor(4096, 1, 1), mute = ctx.createGain(), dec = ctx.sampleRate >= 44100 ? 2 : 1;
    mute.gain.value = 0;
    const c = cap = { ctx, stream, node, proc, mute, dec, chunks: [], t0: null };
    proc.onaudioprocess = e => {
      const inp = e.inputBuffer.getChannelData(0);
      if (c.t0 == null) c.t0 = ctx.currentTime - inp.length / ctx.sampleRate; // any fixed error here is absorbed when the take is lined up with the beat
      const o = new Float32Array(Math.floor(inp.length / dec));
      for (let i = 0; i < o.length; i++) { let s = 0; for (let k = 0; k < dec; k++) s += inp[i * dec + k]; o[i] = s / dec; }
      c.chunks.push(o);
    };
    node.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
    return stream;
  }
  // Ends the capture. Returns { x, sr, t0 } (t0 = AudioContext time of the first sample) or null if nothing was running.
  function stop() {
    const c = cap; if (!c) return null; cap = null;
    try { c.proc.onaudioprocess = null; c.node.disconnect(); c.proc.disconnect(); c.mute.disconnect(); c.stream.getTracks().forEach(t => t.stop()); } catch (e) { }
    const n = c.chunks.reduce((a, k) => a + k.length, 0), x = new Float32Array(n); let o = 0;
    c.chunks.forEach(k => { x.set(k, o); o += k.length; });
    return { x, sr: c.ctx.sampleRate / c.dec, t0: c.t0 || 0 };
  }

  /* ---- transcription: one note per beat ---- */
  // grid: { start (AudioContext time of the first beat), beat (seconds) }. The delay between playing and being heard is not
  // known, so the take is shifted to sit on the beat as a whole: timing is reported relative to the player's own average.
  // Returns { beats: [written MIDI or null per beat], dev: [ms early (-) or late (+) per beat, or null], extra, notes, spreadMs, cents }.
  function transcribe(x, sr, t0, grid, sensitivity) {
    const on = detectOnsets(x, sr, sensitivity == null ? 0.5 : sensitivity).map(t => ({ t, pos: (t0 + t - grid.start) / grid.beat })).filter(o => o.pos > -0.5);
    const none = { beats: [], dev: [], extra: 0, notes: 0, spreadMs: 0, cents: 0 };
    if (!on.length) return none;
    let sx = 0, sy = 0; on.forEach(o => { const a = 2 * Math.PI * (o.pos - Math.floor(o.pos)); sx += Math.cos(a); sy += Math.sin(a); });
    const lat = Math.atan2(sy, sx) / (2 * Math.PI); // the take's average position inside the beat, as a fraction of a beat
    const best = new Map(); let extra = 0;
    on.forEach(o => { const p = o.pos - lat, k = Math.round(p), d = p - k; if (k < 0) return; const cur = best.get(k); if (Math.abs(d) > 0.35) { extra++; return; } if (!cur || Math.abs(d) < Math.abs(cur.d)) { if (cur) extra++; best.set(k, { o, d }); } else extra++; });
    if (!best.size) return none;
    const last = Math.max(...best.keys()), beats = [], dev = [], devs = [], cs = [];
    for (let k = 0; k <= last; k++) {
      const hit = best.get(k); if (!hit) { beats.push(null); dev.push(null); continue; }
      const m = pitchAt(x, sr, hit.o.t); dev.push(Math.round(hit.d * grid.beat * 1000)); devs.push(hit.d * grid.beat * 1000);
      if (m == null) { beats.push(null); continue; }
      let w = Math.round(m) + 12; while (w < 40) w += 12; while (w > 72) w -= 12; // bass sounds an octave below where it is written
      beats.push(w); cs.push(Math.abs(m - Math.round(m)) * 100);
    }
    const mean = devs.reduce((a, v) => a + v, 0) / devs.length, spread = Math.sqrt(devs.reduce((a, v) => a + (v - mean) * (v - mean), 0) / devs.length);
    cs.sort((p, q) => p - q);
    return { beats, dev, extra, notes: beats.filter(v => v != null).length, spreadMs: Math.round(spread), cents: cs.length ? Math.round(cs[cs.length >> 1]) : 0 };
  }

  G.Listen = { start, stop, transcribe, detectOnsets, pitchAt, noteEnds };
})(typeof window !== 'undefined' ? window : globalThis);
`;
fs.writeFileSync('src/listen.js', out);
console.log('wrote src/listen.js', out.split('\n').length, 'lines');
