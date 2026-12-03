// Checks the line-building generator on the ii-V-I-VI loop in all twelve keys and every mode. Run: node test/build.test.js [show]
require('../src/core.js');
const C = globalThis.Core, show = process.argv[2] === 'show';
const modes = [['near', {}], ['up', { mode: 'up' }], ['down', { mode: 'down' }], ['chrom', { mode: 'chrom' }], ['start3', { start: 1 }], ['start5', { start: 2 }], ['start7', { start: 3 }], ['sub', { sub: true }]];
let bad = 0, n = 0;
const fail = (...a) => { bad++; console.log(...a); };
for (const k of C.KEYS) for (const [nm, o] of modes) {
  const opts = Object.assign({ sharp: k.fifths > 0 }, o), bars = C.annotate(C.buildLine(C.cadence(k.name), opts));
  const flat = [].concat(...bars.map(b => b.notes)), ms = flat.map(x => C.midi(x.p));
  if (bars.length !== 4) fail('BARS', k.name, nm, bars.length);
  bars.forEach(b => { if (b.notes.reduce((a, x) => a + x.r, 0) !== 8) fail('LEN', k.name, nm); });
  if (Math.min(...ms) < 39 || Math.max(...ms) > 63) fail('RANGE', k.name, nm, Math.min(...ms), Math.max(...ms));
  for (let i = 0; i < ms.length; i++) {
    const j = (i + 1) % ms.length, wrap = j === 0, iv = Math.abs(ms[j] - ms[i]);
    if (flat[j].ch) { n++; if (!(wrap ? [1, 11].includes(iv % 12) : iv === 1)) fail('APPROACH', k.name, nm, ms[i], ms[j]); } // every chord is reached by a half step
    if (!wrap && iv === 0) fail('REPEAT', k.name, nm, i);
  }
  flat.forEach((x, i) => { if (i % 2 === 0 && !['1', '3', '♭3', '5', '♭5', '7', '♭7', '6'].includes(x.lab)) fail('STRONG BEAT', k.name, nm, i, x.lab); }); // chord tones on beats 1 and 3
  if (nm === 'sub') bars.forEach(b => { if (b.notes[0].lab !== '1') fail('SUB ROOT', k.name, b.notes[0].lab); });
  if (show) console.log('== ' + k.name + ' ' + nm + '\n' + C.toABC(bars, k.name, { labels: true, ann: true }).split('\n').slice(4).join('\n'));
}
console.log('line building: chord arrivals checked', n, 'problems', bad);
process.exit(bad ? 1 : 0);
