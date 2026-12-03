// Checks the take transcription on a synthetic plucked-bass recording with a known line, delay and timing jitter.
// It proves the pipeline end to end; it says nothing about how well a real bass through a real microphone is heard.
require('../src/core.js'); require('../src/listen.js');
const C = globalThis.Core, L = globalThis.Listen;
function synth(line, tempo, sr, delay, jitter) { // line: written MIDI per beat (null = rest)
  const beat = 60 / tempo, lead = 4 * beat + 0.2, x = new Float32Array(Math.ceil((lead + line.length * beat + 1) * sr));
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const truth = [];
  line.forEach((w, k) => {
    if (w == null) { truth.push(null); return; }
    const j = (rnd() - 0.5) * 2 * jitter, t = lead + k * beat + delay + j, f = 440 * Math.pow(2, (w - 12 - 69) / 12), n0 = Math.round(t * sr), len = Math.round(beat * 0.92 * sr);
    truth.push(j * 1000);
    for (let i = 0; i < len && n0 + i < x.length; i++) {
      const s = i / sr, att = Math.min(1, s / 0.004), env = att * Math.exp(-s * 2.2) * (i > len - 400 ? (len - i) / 400 : 1);
      x[n0 + i] += 0.5 * env * (Math.sin(2 * Math.PI * f * s) + 0.5 * Math.sin(4 * Math.PI * f * s) * Math.exp(-s * 3) + 0.25 * Math.sin(6 * Math.PI * f * s) * Math.exp(-s * 5));
    }
  });
  for (let i = 0; i < x.length; i++) x[i] += (rnd() - 0.5) * 0.004; // room noise
  return { x, start: lead, beat, truth };
}
let bad = 0;
const fail = (...a) => { bad++; console.log(...a); };
for (const [name, key, tempo, opts] of [['B up', 'B', 100, { mode: 'up' }], ['Gb chrom', 'Gb', 120, { mode: 'chrom' }], ['C near', 'C', 180, {}], ['E down', 'E', 80, { mode: 'down' }]]) {
  const bars = C.buildLine(C.cadence(key), opts), one = [].concat(...bars.map(b => b.notes.map(n => C.midi(n.p)))), line = one.concat(one, one);
  line[5] = null; // one rest
  const s = synth(line, tempo, 24000, 0.085, 0.012), r = L.transcribe(s.x, 24000, 0, { start: s.start, beat: s.beat });
  let right = 0, total = 0; line.forEach((w, k) => { if (w == null) { if (r.beats[k] != null) fail(name, 'heard a note in the rest'); return; } total++; if (r.beats[k] === w) right++; });
  const heard = C.annotate(C.addDegrees(C.heardBars(C.cadence(key), r.beats, C.keyByName(key).fifths > 0)));
  if (heard.length !== 12) fail(name, 'bars', heard.length);
  console.log('listen:', name, '♩=' + tempo, 'pitches right', right + '/' + total, 'extra', r.extra, 'spread', r.spreadMs + 'ms');
  if (right < total * 0.95) fail(name, 'too many wrong pitches');
  if (r.spreadMs > 15) fail(name, 'timing spread too wide for a 12 ms jitter', r.spreadMs);
  if (process.argv[2] === 'show') console.log(C.toABC(heard.slice(0, 4), key, { labels: true, ann: true }));
}
console.log('listen: problems', bad);
process.exit(bad ? 1 : 0);
