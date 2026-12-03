/* Listening to a take: note starts and pitches from the microphone, lined up with the backing track's beats.
   The detection functions (makeFFT to pitchAt) are copied unchanged from David's rhythm practice app
   (../rhythm-practice/js/analysis.js); re-run tools/make-listen.js to refresh them. Capture and transcription are this app's. */
(function (G) {
  'use strict';

  function makeFFT(n) {
    const levels = Math.round(Math.log2(n));
    const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = Math.sin((2 * Math.PI * i) / n); }
    const rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < levels; b++) r |= ((i >>> b) & 1) << (levels - 1 - b);
      rev[i] = r;
    }
    return function fft(re, im) {
      for (let i = 0; i < n; i++) {
        const j = rev[i];
        if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
      }
      for (let size = 2; size <= n; size *= 2) {
        const half = size / 2, step = n / size;
        for (let i = 0; i < n; i += size) {
          for (let j = i, k = 0; j < i + half; j++, k += step) {
            const tr = re[j + half] * cos[k] + im[j + half] * sin[k];
            const ti = -re[j + half] * sin[k] + im[j + half] * cos[k];
            re[j + half] = re[j] - tr; im[j + half] = im[j] - ti;
            re[j] += tr; im[j] += ti;
          }
        }
      }
    };
  }

  // Returns onset times in seconds from the start of `x`.
  // sensitivity: 0 (only strong attacks) … 1 (everything).
  function detectOnsets(input, inputSr, sensitivity) {
    // Work at ~24 kHz with log-spaced bands (8 per octave): plenty for attacks, and fast.
    const dec = Math.max(1, Math.round(inputSr / 24000));
    const sr = inputSr / dec;
    const x = new Float32Array(Math.floor(input.length / dec));
    for (let i = 0; i < x.length; i++) {
      let s = 0;
      for (let k = 0; k < dec; k++) s += input[i * dec + k];
      x[i] = s / dec;
    }
    const N = 512, H = 128;
    const nFrames = Math.floor((x.length - N) / H) + 1;
    if (nFrames < 4) return [];
    const fft = makeFFT(N);
    const win = new Float64Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
    const bandOf = new Uint8Array(N / 2);
    for (let k = 1; k < N / 2; k++) bandOf[k] = Math.floor(8 * Math.log2(k));
    const nBands = bandOf[N / 2 - 1] + 1;
    const band = new Float64Array(nBands);
    const re = new Float64Array(N), im = new Float64Array(N);
    const prev = new Float64Array(nBands);
    const flux = new Float64Array(nFrames);
    const rms = new Float64Array(nFrames);
    for (let f = 0; f < nFrames; f++) {
      const o = f * H;
      let e = 0;
      for (let i = 0; i < N; i++) { const v = x[o + i]; re[i] = v * win[i]; im[i] = 0; e += v * v; }
      rms[f] = Math.sqrt(e / N);
      fft(re, im);
      band.fill(0);
      for (let k = 1; k < N / 2; k++) band[bandOf[k]] += re[k] * re[k] + im[k] * im[k];
      let s = 0;
      for (let b = 0; b < nBands; b++) {
        const mag = Math.log1p(1000 * Math.sqrt(band[b]));
        const d = mag - prev[b];
        if (d > 0) s += d;
        prev[b] = mag;
      }
      flux[f] = s;
    }
    flux[0] = 0;

    let maxRms = 0;
    for (const v of rms) maxRms = Math.max(maxRms, v);
    if (maxRms < 0.003) return []; // silence
    const sorted = Array.from(flux).sort((a, b) => a - b);
    const ref = sorted[Math.floor(sorted.length * 0.99)] || 1;
    const fn = flux.map((v) => v / ref);

    const delta = 0.55 - 0.47 * sensitivity;
    const gate = maxRms * Math.pow(10, (-30 - 15 * sensitivity) / 20);
    const minGap = Math.round((0.06 * sr) / H);
    const out = [];
    let last = -Infinity;
    for (let f = 2; f < nFrames - 2; f++) {
      const v = fn[f];
      if (v < fn[f - 1] || v < fn[f + 1] || v < fn[f - 2] || v < fn[f + 2]) continue;
      const lo = Math.max(0, f - 10), hi = Math.min(nFrames, f + 11);
      const local = Array.from(fn.subarray(lo, hi)).sort((a, b) => a - b);
      if (v < local[local.length >> 1] + delta) continue;
      const after = Math.max(rms[f], rms[Math.min(nFrames - 1, f + 2)]);
      if (after < gate) continue;
      // A new note raises the level; spectral wobble inside a held or decaying
      // note doesn't (and would otherwise cut that note short). Plucking a
      // string that is still ringing first stops it with the finger: the level
      // dips, then comes back about as loud as before. Climbing back out of
      // such a dip by at least 6 dB counts as a new note too.
      let before = 0;
      for (let k = Math.max(0, f - 8); k <= Math.max(0, f - 3); k++) before = Math.max(before, rms[k]);
      let dip = Infinity;
      for (let k = Math.max(0, f - 12); k <= f - 1; k++) dip = Math.min(dip, rms[k]);
      let peak = 0;
      for (let k = f; k <= Math.min(nFrames - 1, f + 6); k++) peak = Math.max(peak, rms[k]);
      if (peak < before * 1.2 && !(dip < before * 0.6 && peak >= dip * 2)) continue;
      if (f - last < minGap) {
        // Two detections this close are one note: often the finger or bow
        // noise, then the string blooming. The note starts at the first one,
        // so keep that; it just takes on the stronger detection's strength.
        if (out.length) out[out.length - 1].strength = Math.max(out[out.length - 1].strength, v);
        continue;
      }
      out.push({ frame: f, strength: v });
      last = f;
    }
    return backtrack(x, sr, out.map((o) => (o.frame * H + N / 2) / sr));
  }

  // The flux peak is where a note's sound is surging most, which on a pluck
  // comes after the attack you hear, by an amount that changes with the string
  // and how hard you pluck. Move each onset back to where the level began to
  // rise: where it last crossed a tenth of the way from the quiet before the
  // note up to the note's peak. The level is the loudest sample in the last
  // 20 ms, read every 1 ms: holding the peak that long keeps the waveform of a
  // low string (a 15 ms cycle) from making the level wobble.
  function backtrack(x, sr, onsets) {
    const h = Math.max(1, Math.round(sr * 0.001)), hold = 20;
    const n = Math.floor(x.length / h);
    const blk = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      let m = 0;
      for (let i = k * h, end = i + h; i < end; i++) { const v = Math.abs(x[i]); if (v > m) m = v; }
      blk[k] = m;
    }
    const env = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      let m = 0;
      for (let j = Math.max(0, k - hold + 1); j <= k; j++) if (blk[j] > m) m = blk[j];
      env[k] = m;
    }
    const at = (k) => (k + 0.5) * h / sr;
    const idx = (t) => Math.floor((t * sr) / h);
    let floor = 0; // nothing before the previous note's start
    return onsets.map((t) => {
      const c = idx(t);
      const lo = Math.max(floor, c - 50, 0);   // look back at most ~50 ms
      const hi = Math.min(n - 1, c + 30);      // the peak is within ~30 ms after
      if (hi <= lo) return t;
      let pk = lo;
      for (let k = lo; k <= hi; k++) if (env[k] > env[pk]) pk = k;
      let q = lo;
      for (let k = lo; k <= pk; k++) if (env[k] < env[q]) q = k;
      // Over a louder note still ringing, the new one is only a small bump and
      // its start can't be told from the ringing's own ups and downs: keep the
      // detection as it is.
      if (env[pk] < 2 * env[q]) { floor = c; return t; }
      const thr = env[q] + 0.1 * (env[pk] - env[q]);
      // Walk back from the peak, so a note still ringing underneath can't
      // pull the start earlier.
      let k = pk;
      while (k > q && env[k - 1] >= thr) k--;
      floor = k + 20; // the next note can't start in this one's first ~20 ms
      // Never move later than the detection itself.
      return Math.min(t, at(k));
    });
  }

  // When each note stops sounding. A plucked or struck note fades on its own
  // while it is held, so a slow fade is not a release. A note ends when:
  // the next note starts, its level drops sharply (the string is muted or the
  // key let go), or it dies away into the room's background noise. Returns
  // [{ end, faded }] in seconds; faded = it died away on its own, so whether it
  // was still held can't be heard.
  function noteEnds(x, sr, onsets) {
    const hop = Math.round(sr * 0.005), win = hop * 2;
    const n = Math.max(0, Math.floor((x.length - win) / hop));
    const db = new Float64Array(n);
    for (let f = 0; f < n; f++) {
      let e = 0;
      for (let i = f * hop, end = i + win; i < end; i++) e += x[i] * x[i];
      db[f] = 10 * Math.log10(e / win + 1e-12);
    }
    const sorted = Array.from(db).sort((a, b) => a - b);
    const floorDb = (sorted[Math.floor(sorted.length * 0.1)] || -120) + 6;
    const SKIP = 16;      // ~80 ms: ignore the attack's own quick decay
    const SPAN = 12;      // ~60 ms window for a sharp drop
    const DROP = 12;      // dB lost within SPAN = a mute / release
    const QUIET = 70;     // dB below the note's peak counts as gone even in a silent room
    return onsets.map((t, i) => {
      const f0 = Math.max(0, Math.floor((t * sr) / hop) - 2);
      const stop = Math.min(n, i + 1 < onsets.length ? Math.floor((onsets[i + 1] * sr) / hop) : n);
      let peakF = f0;
      for (let f = f0; f < Math.min(stop, f0 + 24); f++) if (db[f] > db[peakF]) peakF = f;
      const gone = Math.max(floorDb, db[peakF] - QUIET);
      for (let f = peakF + SKIP; f < stop; f++) {
        if (db[f] < gone) return { end: (f * hop + win / 2) / sr, faded: true };
        const from = f - SPAN;
        if (from > peakF + SKIP / 2 && db[f] < db[from] - DROP) {
          // The release starts where the level first fell away.
          let g = from;
          while (g < f && db[g + 1] > db[from] - 3) g++;
          return { end: (g * hop + win / 2) / sr, faded: false };
        }
      }
      return { end: (stop * hop) / sr, faded: false };
    });
  }

  // YIN pitch estimate (MIDI number, fractional) of the note starting at `t` seconds.
  function pitchAt(x, sr, t) {
    const dec = Math.max(1, Math.round(sr / 12000));
    const fs = sr / dec;
    const W = 512, tauMin = Math.floor(fs / 1000), tauMax = Math.floor(fs / 38);
    const start = Math.round((t + 0.035) * sr);
    const need = (W + tauMax + 2) * dec;
    if (start < 0 || start + need > x.length) return null;
    const y = new Float64Array(W + tauMax + 2);
    for (let i = 0; i < y.length; i++) {
      let s = 0;
      for (let k = 0; k < dec; k++) s += x[start + i * dec + k];
      y[i] = s / dec;
    }
    let energy = 0;
    for (let i = 0; i < W; i++) energy += y[i] * y[i];
    if (Math.sqrt(energy / W) < 0.002) return null;
    const d = new Float64Array(tauMax + 2);
    let running = 0, best = -1;
    d[0] = 1;
    for (let tau = 1; tau <= tauMax + 1; tau++) {
      let s = 0;
      for (let i = 0; i < W; i++) { const v = y[i] - y[i + tau]; s += v * v; }
      running += s;
      d[tau] = running ? (s * tau) / running : 1;
    }
    for (let tau = tauMin; tau <= tauMax; tau++) {
      if (d[tau] < 0.15) {
        while (tau + 1 <= tauMax && d[tau + 1] < d[tau]) tau++;
        best = tau;
        break;
      }
    }
    if (best < 0) {
      let m = tauMin;
      for (let tau = tauMin; tau <= tauMax; tau++) if (d[tau] < d[m]) m = tau;
      if (d[m] > 0.35) return null;
      best = m;
    }
    const a = d[best - 1], b = d[best], c = d[best + 1];
    const den = a - 2 * b + c;
    const tauF = den ? best + (0.5 * (a - c)) / den : best;
    const f0 = fs / tauF;
    return 69 + 12 * Math.log2(f0 / 440);
  }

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
