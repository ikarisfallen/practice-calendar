// Builds charts/charts.json: chord changes only (no melodies) from the lead sheets in David's song practice library.
// The Sight-walking block uses them as unfamiliar charts. Run from the project root: node tools/charts.js [path to songs folder]
const fs = require('fs'), path = require('path'), { JSDOM } = require('jsdom');
require('../src/core.js');
const C = globalThis.Core, dir = process.argv[2] || path.join('..', 'song-practice', 'songs'), DP = new (new JSDOM('')).window.DOMParser();
const out = [], skipped = [];
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.musicxml')).sort()) {
  const name = f.replace(/\.musicxml$/, '');
  if (/bassline|^quote|^lick/i.test(name)) continue;
  try {
    const xml = fs.readFileSync(path.join(dir, f), 'utf8');
    if (!/<beats>4<\/beats>\s*<beat-type>4<\/beat-type>/.test(xml) || /<beats>(?!4<)/.test(xml)) { skipped.push(name + ' (not 4/4 throughout)'); continue; }
    const t = C.importXML(DP.parseFromString(xml, 'application/xml'));
    let bars = t.bars.map(b => ({ len: b.notes.reduce((a, n) => a + n.r, 0), chords: b.chords }));
    while (bars.length && Math.abs(bars[0].len - 8) > 0.01 && !bars[0].chords.length) bars.shift(); // pickup bar
    if (bars.some(b => Math.abs(b.len - 8) > 0.01)) { skipped.push(name + ' (uneven bars)'); continue; }
    while (bars.length && !bars[bars.length - 1].chords.length) bars.pop();
    if (bars.length < 8 || bars.filter(b => b.chords.length).length < bars.length / 3 || !bars[0].chords.length) { skipped.push(name + ' (too few chords)'); continue; }
    out.push({ title: name.replace(/^(.*), The$/, 'The $1'), key: t.key, bars: bars.map(b => b.chords.map(c => [Math.min(6, Math.round(c.t / 2) * 2), c.ch.root.l, c.ch.root.a, c.ch.q])) });
  } catch (e) { skipped.push(name + ' (' + e.message.slice(0, 40) + ')'); }
}
fs.mkdirSync('charts', { recursive: true });
fs.writeFileSync('charts/charts.json', JSON.stringify(out));
console.log('charts:', out.length, 'bytes:', fs.statSync('charts/charts.json').size);
console.log('skipped:', skipped.join('; '));
