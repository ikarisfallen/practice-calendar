/* Music engine: pitches, keys, MusicXML import, head-derived exercises, ABC output. No DOM use except a parsed XML Document passed in. */
(function (G) {
  'use strict';
  const LSEMI = [0, 2, 4, 5, 7, 9, 11], LET = 'CDEFGAB';
  const FLAT = [[0, 0], [1, -1], [1, 0], [2, -1], [2, 0], [3, 0], [4, -1], [4, 0], [5, -1], [5, 0], [6, -1], [6, 0]];
  const SHARP = [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [3, 0], [3, 1], [4, 0], [4, 1], [5, 0], [5, 1], [6, 0]];
  const mod = (n, m) => ((n % m) + m) % m;
  const midi = p => 12 * (p.o + 1) + LSEMI[p.l] + p.a;
  const pcOf = r => mod(LSEMI[r.l] + r.a, 12);
  function spell(m, sharp) { const t = (sharp ? SHARP : FLAT)[mod(m, 12)]; return { l: t[0], a: t[1], o: Math.floor(m / 12) - 1 }; }
  function withLetter(m, l, sharpFallback) {
    const o0 = Math.floor(m / 12) - 1;
    for (const o of [o0, o0 - 1, o0 + 1]) { const a = m - (12 * (o + 1) + LSEMI[l]); if (Math.abs(a) <= 1) return { l, a, o }; }
    return spell(m, sharpFallback);
  }
  const KEYS = [['C', 0, 0, 0], ['F', 3, 0, -1], ['Bb', 6, -1, -2], ['Eb', 2, -1, -3], ['Ab', 5, -1, -4], ['Db', 1, -1, -5], ['Gb', 4, -1, -6], ['B', 6, 0, 5], ['E', 2, 0, 4], ['A', 5, 0, 3], ['D', 1, 0, 2], ['G', 4, 0, 1]]
    .map(k => ({ name: k[0], l: k[1], a: k[2], fifths: k[3] }));
  const keyByName = n => KEYS.find(k => k.name === n) || KEYS[0];
  const keyByFifths = f => KEYS.find(k => k.fifths === f) || KEYS[0];
  function keySigAlters(key) {
    const al = [0, 0, 0, 0, 0, 0, 0], sh = [3, 0, 4, 1, 5, 2, 6], fl = [6, 2, 5, 1, 4, 0, 3];
    for (let i = 0; i < Math.abs(key.fifths); i++) al[(key.fifths > 0 ? sh : fl)[i]] = key.fifths > 0 ? 1 : -1;
    return al;
  }
  const interval = (from, to) => ({ ds: mod(to.l - from.l, 7), st: mod(pcOf(to) - pcOf(from), 12) });
  function trPitch(p, iv, oct) {
    const idx = p.o * 7 + p.l + iv.ds, l = mod(idx, 7), o = Math.floor(idx / 7) + (oct || 0);
    const m = midi(p) + iv.st + 12 * (oct || 0), a = m - (12 * (o + 1) + LSEMI[l]);
    return Math.abs(a) > 1 ? spell(m, a > 0) : { l, a, o };
  }
  function trRoot(r, iv) {
    const l = mod(r.l + iv.ds, 7), pc = mod(pcOf(r) + iv.st, 12), a = mod(pc - LSEMI[l] + 18, 12) - 6;
    if (Math.abs(a) > 1) { const t = FLAT[pc]; return { l: t[0], a: t[1] }; }
    return { l, a };
  }

  /* ---- chords ---- */
  const Q = {
    maj7: { t: [0, 4, 7, 11], s: 'maj7', sc: 'major' }, 6: { t: [0, 4, 7, 9], s: '6', sc: 'major', dg: [0, 2, 4, 5] }, maj: { t: [0, 4, 7], s: '', sc: 'major' },
    7: { t: [0, 4, 7, 10], s: '7', sc: 'mixo' }, m7: { t: [0, 3, 7, 10], s: 'm7', sc: 'dorian' }, m: { t: [0, 3, 7], s: 'm', sc: 'dorian' },
    m6: { t: [0, 3, 7, 9], s: 'm6', sc: 'dorian', dg: [0, 2, 4, 5] }, m7b5: { t: [0, 3, 6, 10], s: 'm7b5', sc: 'locrian' }, dim7: { t: [0, 3, 6, 9], s: 'dim7', sc: 'dim' }
  };
  const KIND = { major: 'maj', minor: 'm', dominant: '7', 'major-seventh': 'maj7', 'minor-seventh': 'm7', 'half-diminished': 'm7b5', 'diminished-seventh': 'dim7', diminished: 'dim7', 'major-sixth': '6', 'minor-sixth': 'm6', 'dominant-ninth': '7', 'dominant-11th': '7', 'dominant-13th': '7', 'major-ninth': 'maj7', 'minor-ninth': 'm7', 'minor-11th': 'm7', 'suspended-fourth': '7', augmented: '7', 'augmented-seventh': '7', 'minor-major': 'm', 'major-minor': 'm' };
  const rootName = r => LET[r.l] + (r.a < 0 ? 'b' : r.a > 0 ? '#' : '');
  const chordName = c => rootName(c.root) + Q[c.q].s;
  function chordTones(c) { // pitch classes with spelling
    const q = Q[c.q], dg = q.dg || [0, 2, 4, 6];
    return q.t.map((t, i) => { const l = mod(c.root.l + dg[i], 7), pc = mod(pcOf(c.root) + t, 12); let a = mod(pc - LSEMI[l] + 18, 12) - 6; if (Math.abs(a) > 1) { const f = FLAT[pc]; return { l: f[0], a: f[1], pc }; } return { l, a, pc }; });
  }
  function degreeLabel(c, m) {
    const iv = mod(m - pcOf(c.root), 12), t = Q[c.q].t, maj3 = t.includes(4);
    return ['1', '♭9', '9', maj3 ? '♯9' : '♭3', '3', '11', t.includes(6) ? '♭5' : '♯11', '5', '♭13', t.includes(9) ? '6' : '13', '♭7', '7'][iv];
  }
  function spellInChord(c, m, fromAbove, targetLetter) {
    const ct = chordTones(c).find(x => x.pc === mod(m, 12));
    if (ct) return withLetter(m, ct.l);
    const nat = spell(m); if (nat.a === 0) return nat;
    if (targetLetter == null) return spell(m, !fromAbove);
    return withLetter(m, mod(targetLetter + (fromAbove ? 1 : -1), 7), !fromAbove);
  }

  /* ---- notes and bars ---- */
  // note: {p|null, d (nominal eighths), r (real eighths), tie, ts, tn, ch:[chord], lab, cont}
  const N = (p, d, extra) => Object.assign({ p, d, r: d }, extra || {});
  const TYPE = { whole: 8, half: 4, quarter: 2, eighth: 1, '16th': 0.5, '32nd': 0.25 };
  const kids = (el, name) => Array.from(el.children || el.childNodes).filter(n => n.nodeName === name);
  const kid = (el, name) => kids(el, name)[0];
  const txt = (el, name) => { const k = kid(el, name); return k ? k.textContent.trim() : null; };

  function importXML(doc) {
    const root = doc.documentElement;
    if (!root || root.nodeName !== 'score-partwise') throw new Error('This does not look like an uncompressed MusicXML file (score-partwise).');
    let title = '';
    const work = kid(root, 'work'); if (work) title = txt(work, 'work-title') || '';
    if (!title) { const mv = txt(root, 'movement-title'); if (mv) title = mv; }
    if (!title) for (const c of kids(root, 'credit')) { const w = txt(c, 'credit-words'); if (w) { title = w; break; } }
    const part = kid(root, 'part'); if (!part) throw new Error('No part found in the file.');
    let div = 1, fifths = 0, solo = false, lastTie = false; const bars = [];
    for (const m of kids(part, 'measure')) {
      const notes = [], chords = []; let pos = 0, barSolo = solo;
      for (const el of Array.from(m.children || m.childNodes)) {
        if (el.nodeName === 'attributes') {
          const d = txt(el, 'divisions'); if (d) div = +d;
          const k = kid(el, 'key'); if (k && txt(k, 'fifths') != null && !bars.length) fifths = +txt(k, 'fifths');
        } else if (el.nodeName === 'harmony') {
          const r = kid(el, 'root'); if (!r) continue;
          const off = +(txt(el, 'offset') || 0) / div * 2, kindEl = kid(el, 'kind');
          chords.push({ t: pos + off, ch: { root: { l: LET.indexOf(txt(r, 'root-step')), a: +(txt(r, 'root-alter') || 0) }, q: KIND[kindEl ? kindEl.textContent.trim() : 'major'] || 'maj' } });
        } else if (el.nodeName === 'direction') {
          const w = (el.textContent || '').trim().toLowerCase();
          if (/end\s*solo/.test(w)) solo = false; else if (/\bsolo\b/.test(w)) { solo = true; if (pos <= 4) barSolo = true; }
        } else if (el.nodeName === 'forward') {
          const r = +txt(el, 'duration') / div * 2; notes.push(Object.assign(N(null, r), { t: pos })); pos += r;
        } else if (el.nodeName === 'note') {
          if (kid(el, 'grace') || kid(el, 'chord')) continue;
          const v = txt(el, 'voice'); if (v && v !== '1') continue;
          const r = +(txt(el, 'duration') || 0) / div * 2, type = txt(el, 'type'), tm = kid(el, 'time-modification');
          let d = type && TYPE[type] ? TYPE[type] * (kids(el, 'dot').length ? 1.5 : 1) : r;
          if (!tm && Math.abs(d - r) > 0.01) d = r;
          const n = { p: null, d, r, t: pos };
          const pe = kid(el, 'pitch');
          if (pe) n.p = { l: LET.indexOf(txt(pe, 'step')), a: Math.round(+(txt(pe, 'alter') || 0)), o: +txt(pe, 'octave') };
          if (tm) { n.tn = +(txt(tm, 'actual-notes') || 3); const nt = kid(el, 'notations'); if (nt && kids(nt, 'tuplet').some(t => t.getAttribute('type') === 'start')) n.ts = true; }
          const ties = kids(el, 'tie').map(t => t.getAttribute('type'));
          if (lastTie && n.p) n.cont = true;
          n.tie = ties.includes('start'); lastTie = n.tie;
          if (!n.p) lastTie = false;
          notes.push(n); pos += r;
        }
      }
      chords.forEach(c => { c.t = Math.max(0, Math.round(c.t * 2) / 2); });
      bars.push({ notes, chords, solo: barSolo });
    }
    if (!bars.some(b => b.notes.some(n => n.p))) throw new Error('No notes found in the first part.');
    const subC = kids(root, 'credit').find(c => txt(c, 'credit-type') === 'subtitle');
    return { title: title || 'Untitled', sub: (subC && txt(subC, 'credit-words')) || '', key: keyByFifths(fifths).name, bars };
  }

  // Build a self-contained passage (bars with chords attached to notes) from tune bars [from,to)
  function passage(tune, from, to) {
    let active = null;
    for (let i = from - 1; i >= 0 && !active; i--) { const c = tune.bars[i].chords; if (c.length) active = c[c.length - 1].ch; }
    const bars = [];
    for (let i = from; i < Math.min(to, tune.bars.length); i++) {
      const b = tune.bars[i], chords = b.chords.map(c => ({ t: c.t, ch: c.ch }));
      if (active && !chords.some(c => c.t === 0)) chords.unshift({ t: 0, ch: active, carried: i !== from });
      const notes = b.notes.map(n => Object.assign({}, n, { ch: null }));
      let t = 0; notes.forEach(n => { n.t = t; t += n.r; });
      if (i === from && notes.length && notes[0].cont) notes[0].cont = false;
      chords.forEach(c => { if (c.carried) return; const tgt = notes.find(n => n.t >= c.t - 0.01) || notes[notes.length - 1]; if (tgt) (tgt.ch = tgt.ch || []).push(c.ch); });
      if (chords.length) active = chords[chords.length - 1].ch;
      bars.push({ notes, chords, solo: b.solo });
    }
    const last = bars[bars.length - 1]; if (last && last.notes.length) last.notes[last.notes.length - 1].tie = false;
    return bars;
  }
  function transpose(bars, iv, oct) {
    return bars.map(b => ({
      solo: b.solo,
      chords: b.chords.map(c => ({ t: c.t, ch: { root: trRoot(c.ch.root, iv), q: c.ch.q }, carried: c.carried })),
      notes: b.notes.map(n => Object.assign({}, n, { p: n.p ? trPitch(n.p, iv, oct) : null, ch: n.ch ? n.ch.map(c => ({ root: trRoot(c.root, iv), q: c.q })) : null }))
    }));
  }
  function inKey(bars, homeKey, key, lo, hi, centre) {
    const iv = interval(keyByName(homeKey), keyByName(key));
    const ms = []; bars.forEach(b => b.notes.forEach(n => { if (n.p) ms.push(midi(n.p) + iv.st); }));
    let best = 0, bestScore = 1e9;
    for (const k of [-2, -1, 0, 1]) {
      const bad = ms.filter(m => m + 12 * k < lo || m + 12 * k > hi).length, mean = ms.reduce((a, b) => a + b, 0) / (ms.length || 1) + 12 * k;
      const score = bad * 100 + Math.abs(mean - centre); if (score < bestScore) { bestScore = score; best = k; }
    }
    return transpose(bars, iv, best);
  }
  function addDegrees(bars) {
    let active = null;
    bars.forEach(b => b.notes.forEach(n => {
      const cs = b.chords.filter(c => c.t <= n.t + 0.01); if (cs.length) active = cs[cs.length - 1].ch;
      n.lab = n.p && active ? (n.cont ? '*' : degreeLabel(active, midi(n.p))) : null;
    }));
    return bars;
  }

  /* ---- slots and targets: what the head lands on at each chord ---- */
  function slots(bars) {
    const out = [];
    bars.forEach((b, bi) => {
      const len = Math.round(b.notes.reduce((a, n) => a + n.r, 0)) || 8;
      const cs = b.chords.map(c => ({ t: Math.min(len - 2, Math.round(c.t / 2) * 2), ch: c.ch })).sort((x, y) => x.t - y.t);
      const uniq = []; cs.forEach(c => { const u = uniq.find(x => x.t === c.t); if (u) u.ch = c.ch; else uniq.push(c); });
      if (!uniq.length) return;
      if (uniq[0].t !== 0) uniq[0].t = 0;
      uniq.forEach((c, i) => {
        const end = i + 1 < uniq.length ? uniq[i + 1].t : len;
        let tgt = b.notes.find(n => n.p && !n.cont && n.t >= c.t - 0.01 && n.t < end - 0.01);
        if (!tgt) tgt = b.notes.find(n => n.p && n.t <= c.t + 0.01 && n.t + n.r > c.t + 0.01);
        const third = chordTones(c.ch)[1];
        out.push({ bar: bi, t: c.t, beats: Math.max(1, Math.round((end - c.t) / 2)), ch: c.ch, target: tgt ? { l: tgt.p.l, a: tgt.p.a, fromHead: true } : { l: third.l, a: third.a } });
      });
    });
    return out;
  }
  function place(pc, near, lo, hi) {
    let best = null;
    for (let o = 0; o <= 6; o++) { const p = { l: pc.l, a: pc.a, o }, m = midi(p); if (m < lo || m > hi) continue; if (!best || Math.abs(m - near) < Math.abs(midi(best) - near)) best = p; }
    return best || { l: pc.l, a: pc.a, o: 3 };
  }
  function toneLadder(ch, lo, hi) { const out = []; chordTones(ch).forEach(t => { for (let o = 0; o <= 6; o++) { const p = { l: t.l, a: t.a, o }; const m = midi(p); if (m >= lo && m <= hi) out.push(p); } }); return out.sort((a, b) => midi(a) - midi(b)); }
  function assemble(sl, lines, nBars) {
    const bars = []; for (let i = 0; i < nBars; i++) bars.push({ notes: [], chords: [] });
    sl.forEach((s, i) => { const b = bars[s.bar]; b.chords.push({ t: s.t, ch: s.ch }); lines[i].forEach((p, j) => b.notes.push(Object.assign(N(p, 2), { ch: j === 0 ? [s.ch] : null, lab: degreeLabel(s.ch, midi(p)) }))); });
    bars.forEach(b => { let t = 0; b.notes.forEach(n => { n.t = t; t += n.r; }); });
    return bars.filter(b => b.notes.length);
  }
  function walkingLine(bars) {
    const sl = slots(bars); if (!sl.length) return [];
    const LO = 40, HI = 60, lines = []; let cur = place(sl[0].target, 48, 43, 57);
    sl.forEach((s, i) => {
      const nx = sl[(i + 1) % sl.length], nxt = place(nx.target, midi(cur), LO, HI), line = [cur];
      if (s.beats >= 2) {
        let above = midi(nxt) <= midi(cur); let am = midi(nxt) + (above ? 1 : -1);
        if (am === midi(cur) || am < LO - 1 || am > HI + 1) { above = !above; am = midi(nxt) + (above ? 1 : -1); }
        const ladder = toneLadder(s.ch, LO, HI), mids = [], need = s.beats - 2, dir = am >= midi(cur) ? 1 : -1;
        let between = ladder.filter(p => dir > 0 ? (midi(p) > midi(cur) && midi(p) < am) : (midi(p) < midi(cur) && midi(p) > am));
        if (dir < 0) between.reverse();
        if (between.length >= need) for (let k = 0; k < need; k++) mids.push(between[Math.floor(k * between.length / need)]);
        else {
          let last = midi(cur); const pool = ladder.filter(p => midi(p) !== midi(cur) && midi(p) !== am);
          for (let k = 0; k < need; k++) { const c = pool.filter(p => !mids.includes(p)).sort((a, b) => Math.abs(midi(a) - last) - Math.abs(midi(b) - last))[0]; if (!c) break; mids.push(c); last = midi(c); }
          mids.sort((a, b) => dir * (Math.abs(midi(a) - am) - Math.abs(midi(b) - am)) * -1);
          while (mids.length < need) mids.push(cur);
        }
        mids.forEach(p => line.push(p)); line.push(spellInChord(s.ch, am, above, nxt.l));
      }
      lines.push(line); cur = nxt;
    });
    return assemble(sl, lines, bars.length);
  }
  function chordToneLine(bars) {
    const sl = slots(bars), lines = []; let near = 52;
    sl.forEach(s => {
      const start = place(s.target, near, 43, 62), ladder = toneLadder(s.ch, 40, 66), up = midi(start) < 55, line = [start]; let m = midi(start);
      for (let k = 1; k < s.beats; k++) { const c = up ? ladder.find(p => midi(p) > m) : ladder.slice().reverse().find(p => midi(p) < m); if (!c) break; line.push(c); m = midi(c); }
      while (line.length < s.beats) line.push(line[line.length - 1]);
      lines.push(line); near = 52;
    });
    return assemble(sl, lines, bars.length);
  }
  // Lines that put fixed chord degrees on each chord's beats. fn(slot, i) returns [[pitch, eighths], ...] filling the slot.
  function slotLine(bars, fn) {
    const out = bars.map(() => ({ notes: [], chords: [] }));
    slots(bars).forEach((s, i) => { const b = out[s.bar]; b.chords.push({ t: s.t, ch: s.ch }); fn(s, i).forEach(([p, d], j) => b.notes.push(Object.assign(N(p, d), { ch: j === 0 ? [s.ch] : null, lab: degreeLabel(s.ch, midi(p)) }))); });
    out.forEach(b => { let t = 0; b.notes.forEach(n => { n.t = t; t += n.r; }); });
    return out.filter(b => b.notes.length);
  }
  const lowRoot = ch => place(ch.root, 43, 40, 51);
  // Walking stages 1 and 2: root, third, fifth, seventh of each chord, one per beat, in order or reordered (always from the root).
  function arpLine(bars, reorder) {
    const ORD = [[0, 3, 2, 1], [0, 2, 1, 3], [0, 1, 3, 2], [0, 2, 3, 1]];
    return slotLine(bars, (s, i) => {
      const rm = midi(lowRoot(s.ch)), up = chordTones(s.ch).map(t => withLetter(rm + mod(t.pc - pcOf(s.ch.root), 12), t.l));
      if (up.length < 4) up.push(withLetter(rm + 12, s.ch.root.l));
      const ord = reorder ? ORD[i % ORD.length] : [0, 1, 2, 3], line = [];
      for (let k = 0; k < s.beats; k++) line.push([up[ord[k % 4]], 2]);
      return line;
    });
  }
  const rootLine = bars => slotLine(bars, s => [[lowRoot(s.ch), s.beats * 2]]);
  // Third and seventh of each chord alternating in quarter notes (fifth where there is no seventh), placed close to the note before.
  function guideLine(bars) {
    let near = 55;
    return slotLine(bars, s => {
      const ct = chordTones(s.ch), third = place(ct[1], near, 45, 64), sev = place(ct[3] || ct[2], midi(third), 45, 64);
      const line = []; for (let k = 0; k < s.beats; k++) line.push([k % 2 ? sev : third, 2]); // always quarter notes: 3 7 3 7 (Cole Davis)
      near = midi(line[line.length - 1][0]);
      return line;
    });
  }
  // Chord chart: one slash per beat with the chord symbols, for playing through a longer stretch of the form.
  function chart(bars) {
    return bars.map(b => {
      const n = Math.max(1, Math.round(b.notes.reduce((a, x) => a + x.r, 0) / 2) || 4), notes = [];
      for (let k = 0; k < n; k++) notes.push(Object.assign(N({ l: 1, a: 0, o: 3 }, 2), { t: k * 2 }));
      b.chords.forEach(c => { if (c.carried) return; const x = notes[Math.min(n - 1, Math.round(c.t / 2))]; (x.ch = x.ch || []).push(c.ch); });
      return { chords: b.chords, notes };
    });
  }
  /* ---- line building: walking lines that move sideways to the next chord instead of restarting on each root ---- */
  // ii-V-I-VI in a key, one chord to a bar, so the line loops back into the ii.
  function cadence(keyName) {
    const k = keyByName(keyName), r = { l: k.l, a: k.a }, at = (ds, st, q) => ({ root: trRoot(r, { ds, st }), q });
    return [at(1, 2, 'm7'), at(4, 7, '7'), at(0, 0, 'maj7'), at(5, 9, '7')].map(ch => ({ chords: [{ t: 0, ch }], notes: [N(null, 8)] }));
  }
  // opts.mode: 'near' (closest root, third or fifth of the next chord), 'up' or 'down' (keep one direction until the range runs out),
  // 'chrom' (as near, with beat 2 a half step into beat 3). opts.start: which chord tone the line begins on (0 root, 1 third, ...).
  // opts.sub: tritone substitute for every dominant that resolves down a fifth. opts.sharp: spell non-chord tones with sharps.
  // Chord tones are on beats 1 and 3, and the last beat of every chord is a half step from the note that follows.
  function buildLine(bars, opts) {
    opts = opts || {};
    const sl = slots(bars).map(x => ({ bar: x.bar, t: x.t, beats: x.beats, ch: x.ch })); if (!sl.length) return [];
    if (opts.sub) sl.forEach((x, i) => { const nx = sl[(i + 1) % sl.length]; if (x.ch.q === '7' && mod(pcOf(nx.ch.root) - pcOf(x.ch.root), 12) === 5) x.ch = { root: trRoot(nx.ch.root, { ds: 1, st: 1 }), q: '7' }; });
    const LO = 40, HI = 62, mode = opts.mode || 'near', sgn = x => x > 0 ? 1 : x < 0 ? -1 : 0;
    const tones = (ch, idx) => { const out = []; chordTones(ch).forEach((t, i) => { if (idx && !idx.includes(i)) return; for (let m = LO - 12; m <= HI + 12; m++) if (mod(m, 12) === t.pc) out.push(m); }); return out.sort((a, b) => a - b); };
    const scaleOf = ch => { const st = SCALES[Q[ch.q].sc].s.map(x => x[0]), r = pcOf(ch.root), out = []; for (let m = LO - 2; m <= HI + 2; m++) if (st.includes(mod(m - r, 12))) out.push(m); return out; };
    const sp = (ch, m) => { const ct = chordTones(ch).find(x => x.pc === mod(m, 12)); if (ct) return withLetter(m, ct.l); const nat = spell(m); return nat.a === 0 ? nat : spell(m, !!opts.sharp); };
    const ct0 = chordTones(sl[0].ch), first = ct0[Math.min(opts.start || 0, ct0.length - 1)];
    const a0 = midi(mode === 'down' ? place(first, 57, 50, HI) : place(first, 43, LO, 52));
    let cur = a0, d = mode === 'down' ? -1 : 1; const lines = [];
    sl.forEach((x, i) => {
      const nx = sl[(i + 1) % sl.length], last = i === sl.length - 1, line = [cur]; let pos = cur;
      if (x.beats >= 3) { // a chord tone on beat 3 (beat 2 of a three-beat chord), at least a third away in the direction of travel
        const pick = dir => tones(x.ch).filter(c => dir * (c - cur) >= 3 && c >= LO && c <= HI).sort((p, q) => Math.abs(p - cur) - Math.abs(q - cur))[0];
        let m3 = pick(d); if (m3 == null) { d = -d; m3 = pick(d); } if (m3 == null) m3 = cur;
        if (x.beats >= 4) {
          const between = scaleOf(x.ch).filter(c => d * (c - cur) > 0 && d * (m3 - c) > 0), mid = (cur + m3) / 2;
          let m2 = mode === 'chrom' ? m3 - d : between.sort((p, q) => Math.abs(p - mid) - Math.abs(q - mid))[0];
          if (m2 == null || m2 === cur) m2 = cur + d;
          line.push(m2); for (let k = 4; k < x.beats; k++) line.push(m2);
        }
        line.push(m3); pos = m3;
      }
      let t;
      if (last) t = [a0 - 12, a0, a0 + 12].filter(c => c >= LO && c <= HI).sort((p, q) => Math.abs(p - pos) - Math.abs(q - pos))[0]; // aim at the nearest octave of the first note; the loop restarts on the written one
      else {
        const cands = tones(nx.ch, opts.sub ? [0] : [0, 1, 2]).filter(c => c >= LO && c <= HI); // with substitutes the point is the root motion
        if (mode === 'up' || mode === 'down') { t = d > 0 ? cands.filter(c => c > pos)[0] : cands.filter(c => c < pos).pop(); if (t == null) { d = -d; t = d > 0 ? cands.filter(c => c > pos)[0] : cands.filter(c => c < pos).pop(); } if (t == null) t = cands[0]; }
        else { const cost = c => (c === pos ? 2.5 : Math.abs(c - pos)) + (sgn(c - pos) === -d ? 0.25 : 0); t = cands.slice().sort((p, q) => cost(p) - cost(q))[0]; if (t !== pos) d = sgn(t - pos); if (t > HI - 5) d = -1; if (t < LO + 3) d = 1; }
      }
      if (x.beats >= 2) { let ap = pos > t ? t + 1 : pos < t ? t - 1 : t - d; if (ap === pos) ap = 2 * t - ap; line.push(ap); }
      lines.push(line); cur = t;
    });
    const out = bars.map(() => ({ notes: [], chords: [] }));
    sl.forEach((x, i) => { const b = out[x.bar]; b.chords.push({ t: x.t, ch: x.ch }); lines[i].forEach((m, j) => b.notes.push(Object.assign(N(sp(x.ch, m), 2), { ch: j === 0 ? [x.ch] : null, lab: degreeLabel(x.ch, m) }))); });
    out.forEach(b => { let t = 0; b.notes.forEach(n => { n.t = t; t += n.r; }); });
    return out.filter(b => b.notes.length);
  }
  // Marks how each new chord is reached, on the note before it: a half or whole step with its direction, V from the fifth, = repeated.
  function annotate(bars) {
    let prev = null;
    bars.forEach(b => b.notes.forEach(n => {
      if (!n.p) { prev = null; return; }
      if (n.ch && n.ch.length && prev && !n.cont) { const iv = midi(n.p) - midi(prev.p); prev.ann = iv === 1 ? '½↑' : iv === -1 ? '½↓' : iv === 2 ? 'W↑' : iv === -2 ? 'W↓' : iv === 5 || iv === -7 ? 'V' : iv === 0 ? '=' : null; }
      prev = n;
    }));
    return bars;
  }
  // A playable chord chart from stored chords: bars of [[beat offset in eighths, root letter, root alteration, quality], ...].
  function chartBars(stored) {
    return stored.map((cs, i) => ({ chords: cs.map(c => ({ t: c[0], ch: { root: { l: c[1], a: c[2] }, q: Q[c[3]] ? c[3] : 'maj' } })), notes: [N(null, 8)] }));
  }
  // A take as notation: one quarter note (or rest) per beat laid over the chart's bars, for as many passes as were played.
  // beats: written MIDI numbers or null. Notes are spelled from the chord sounding at that beat.
  function heardBars(bars, beats, sharp) {
    const out = []; let active = null, k = 0;
    while (k < beats.length) {
      const b = bars[out.length % bars.length], cs = (b.chords || []).slice().sort((p, q) => p.t - q.t), notes = [];
      for (let j = 0; j < 4; j++) {
        const t = j * 2, begins = cs.filter(c => Math.abs(c.t - t) < 0.01 && !c.carried), here = cs.filter(c => c.t <= t + 0.01); if (here.length) active = here[here.length - 1].ch;
        const m = k < beats.length ? beats[k] : null; k++;
        let p = null; if (m != null) { const ct = active && chordTones(active).find(x => x.pc === mod(m, 12)), nat = spell(m); p = ct ? withLetter(m, ct.l) : nat.a === 0 ? nat : spell(m, !!sharp); }
        notes.push(Object.assign(N(p, 2), { t, ch: begins.length ? begins.map(c => c.ch) : null }));
      }
      out.push({ chords: cs, notes });
    }
    return out;
  }
  function rhythmOnly(bars) { return bars.map(b => ({ chords: b.chords, notes: b.notes.map(n => Object.assign({}, n, { p: n.p ? { l: 1, a: 0, o: 3 } : null, lab: null })) })); }

  /* ---- cells: 5-note fragments with their rhythm ---- */
  // Cells are short gestures bounded by silence: they start after a rest (or the phrase start) and end on a rest or a held note.
  function cells(bars) {
    const seq = []; let prevRest = true, cur = null;
    bars.forEach((b, bi) => b.notes.forEach((n, ni) => {
      if (!n.p) { if (cur) cur.restAfter = true; cur = null; prevRest = true; return; }
      if (n.cont && cur) { cur.to = { bi, ni }; cur.dur += n.r; return; }
      cur = { from: { bi, ni }, to: { bi, ni }, dur: n.r, m: midi(n.p), start: prevRest, restAfter: false }; seq.push(cur); prevRest = false;
    }));
    if (seq.length) seq[seq.length - 1].restAfter = true;
    const groups = []; let g = [];
    seq.forEach(x => { if (x.start && g.length) { groups.push(g); g = []; } g.push(x); if (x.restAfter || x.dur >= 4) { groups.push(g); g = []; } });
    if (g.length) groups.push(g);
    const mk = (arr, tier) => ({ from: arr[0].from, to: arr[arr.length - 1].to, n: arr.length, tier, distinct: new Set(arr.map(x => x.m)).size });
    let out = [];
    groups.forEach(gr => {
      if (gr.length === 5) out.push(mk(gr, 0));
      else if (gr.length === 4 || gr.length === 6) out.push(mk(gr, 1));
      else if (gr.length > 6) { out.push(mk(gr.slice(0, 5), 2)); out.push(mk(gr.slice(-5), 2)); }
      else if (gr.length === 3) out.push(mk(gr, 3));
    });
    out = out.filter(c => c.distinct >= 2);
    if (!out.length && seq.length >= 3) out.push(mk(seq.slice(0, Math.min(5, seq.length)), 4));
    const good = out.filter(c => c.tier <= 2);
    return (good.length ? good : out).sort((x, y) => x.tier - y.tier);
  }
  function cellBars(bars, c) {
    const out = [];
    for (let bi = c.from.bi; bi <= c.to.bi; bi++) {
      const b = bars[bi];
      out.push({ chords: b.chords, notes: b.notes.map((n, ni) => { const inside = (bi > c.from.bi || ni >= c.from.ni) && (bi < c.to.bi || ni <= c.to.ni); return inside ? Object.assign({}, n, bi === c.to.bi && ni === c.to.ni ? { tie: false } : {}) : Object.assign({}, n, { p: null, tie: false, cont: false, ch: n.ch, lab: null }); }) });
    }
    return out;
  }
  function cellCycle(bars, c, n) {
    let cur = cellBars(bars, c), all = cur.slice(); const up4 = { ds: 3, st: 5 };
    for (let i = 1; i < (n || 3); i++) {
      const ms = []; cur.forEach(b => b.notes.forEach(x => { if (x.p) ms.push(midi(x.p)); }));
      const top = Math.max.apply(null, ms) + 5; cur = transpose(cur, up4, top > 64 ? -1 : 0); all = all.concat(cur);
    }
    return all;
  }

  /* ---- scale for the day ---- */
  function mainChord(bars) { const w = new Map(); slots(bars).forEach(s => { const k = chordName(s.ch); w.set(k, { ch: s.ch, n: (w.get(k) ? w.get(k).n : 0) + s.beats }); }); let best = null; w.forEach(v => { if (!best || v.n > best.n) best = v; }); return best ? best.ch : null; }
  // Scale steps as [semitones above the root, scale degree used for spelling]. `alt` names the eight-note bebop or
  // Barry Harris version of the same scale, whose extra note puts the chord tones on the beats.
  const D7 = [0, 1, 2, 3, 4, 5, 6], SC = (n, st, dg, alt) => ({ n, s: st.map((x, i) => [x, dg ? dg[i] : null]), alt });
  const SCALES = {
    major: SC('major', [0, 2, 4, 5, 7, 9, 11], D7, 'maj6dim'), mixo: SC('Mixolydian', [0, 2, 4, 5, 7, 9, 10], D7, 'dombebop'),
    dorian: SC('Dorian', [0, 2, 3, 5, 7, 9, 10], D7, 'dorbebop'), locrian: SC('Locrian', [0, 1, 3, 5, 6, 8, 10], D7),
    dim: SC('diminished (whole-half)', [0, 2, 3, 5, 6, 8, 9, 11]),
    maj6dim: SC('major sixth diminished', [0, 2, 4, 5, 7, 8, 9, 11], [0, 1, 2, 3, 4, 5, 5, 6]),
    dombebop: SC('dominant bebop', [0, 2, 4, 5, 7, 9, 10, 11], [0, 1, 2, 3, 4, 5, 6, 6]),
    dorbebop: SC('Dorian bebop', [0, 2, 3, 4, 5, 7, 9, 10], [0, 1, 2, 2, 3, 4, 5, 6]),
    m6dim: SC('minor sixth diminished', [0, 2, 3, 5, 7, 8, 9, 11], [0, 1, 2, 3, 4, 5, 5, 6])
  };
  const DEG = ['1', '♭2', '2', '♭3', '3', '4', '♭5', '5', '♭6', '6', '♭7', '7'];
  // One scale, several ways of playing it inside one octave. Every way is written ascending, then descending. No arpeggios.
  // `from` is the scale degree (0-based) the chromatic exercise starts on; it wraps round the scale.
  function scaleSet(ch, alt, from) {
    const base = Q[ch.q].sc, altId = ch.q === 'm6' || ch.q === 'm' ? 'm6dim' : SCALES[base].alt, sc = SCALES[alt && altId ? altId : base];
    const rm = midi(place(ch.root, 45, 40, 51)), n = sc.s.length;
    const tone = i => { const st = sc.s[mod(i, n)], m = rm + st[0] + 12 * Math.floor(i / n); return st[1] == null ? spell(m) : withLetter(m, mod(ch.root.l + st[1], 7)); };
    const seg = (idx, last) => { // eighth notes, then the last note held to the end of its bar
      const bars = []; let cur = [], used = 0;
      const push = (i, d) => { cur.push(i == null ? N(null, d) : i.p ? N(i.p, d) : Object.assign(N(tone(i), d), { lab: DEG[sc.s[mod(i, n)][0]] })); used += d; if (used >= 8) { bars.push(cur); cur = []; used = 0; } };
      idx.forEach(i => push(i, 1));
      const rem = 8 - used; if (rem === 5 || rem === 7) { push(last, rem - 1); push(null, 1); } else push(last, rem);
      return bars;
    };
    const R = (a, b) => { const o = []; for (let i = a; i <= b; i++) o.push(i); return o; };
    const both = (shape, span) => { const up = [].concat(...R(0, n - span).map(i => shape.map(j => i + j))); up.pop(); return seg(up, n).concat(seg(up.map(i => n - i), 0)); }; // every shape ends on the octave, which is the held note
    // Barry Harris chromatic exercise: scale notes on the beats. A whole step is filled with the chromatic note between;
    // a half step has none, so the off-beat goes to the scale note above the upper of the two and comes back.
    const d0 = mod(from || 0, n), mt = i => midi(tone(i));
    const lo = mt(d0 + n) + 2 > 65 && mt(d0 - n) >= 40 ? d0 - n : d0, hi = lo + n, upIdx = [], dnIdx = [];
    for (let i = lo; i < hi; i++) { upIdx.push(i); upIdx.push(mt(i + 1) - mt(i) === 2 ? { p: spell(mt(i) + 1, true) } : i + 2); }
    for (let i = hi; i > lo; i--) { dnIdx.push(i); dnIdx.push(mt(i) - mt(i - 1) === 2 ? { p: spell(mt(i) - 1, false) } : i + 1); }
    const ways = [
      { id: 'step', label: 'Up and down', bars: seg(R(0, n).concat(R(1, n - 1).reverse()), 0) },
      { id: 'chrom', label: 'Chromatic (Barry Harris)', from: DEG[sc.s[d0][0]], bars: seg(upIdx, hi).concat(seg(dnIdx, lo)) },
      { id: 'thirds', label: 'In thirds', bars: both([0, 2], 2) },
      { id: 'four', label: 'Groups of four', bars: both([0, 1, 2, 3], 3) },
      { id: 'fourths', label: 'In fourths', bars: both([0, 3], 3) },
      { id: 'three', label: 'Groups of three', bars: both([0, 1, 2], 2) }
    ];
    ways.forEach(w => { w.bars = w.bars.map((notes, bi) => { let t = 0; notes.forEach(x => { x.t = t; t += x.r; }); if (bi === 0) notes[0].ch = [ch]; return { chords: bi === 0 ? [{ t: 0, ch }] : [], notes }; }); });
    return { name: rootName(ch.root) + ' ' + sc.n, chord: chordName(ch), alt: !!(alt && altId), hasAlt: !!altId, ways };
  }

  /* ---- ABC output ---- */
  function len(d) { const n = Math.round(d * 4); if (n === 4) return ''; if (n % 4 === 0) return String(n / 4); if (n % 2 === 0) return n === 2 ? '/' : (n / 2) + '/'; return n + '/4'; }
  function toABC(bars, keyName, opts) {
    opts = opts || {}; const sig = [0, 0, 0, 0, 0, 0, 0], music = [], words = []; // no key signatures: every accidental is written beside its note
    bars.forEach(b => {
      const st = {}; let s = '', pos = 0, prevBeam = false;
      b.notes.forEach(n => {
        const beamable = !!n.p && n.d < 2, inTup = n.tn && !n.ts;
        if (!(beamable && prevBeam && (inTup || Math.abs(pos % 4) > 0.01))) s += ' ';
        if (n.ch && n.ch.length) s += '"' + n.ch.map(chordName).join(' ') + '"';
        if (opts.ann && n.ann) s += '"^' + n.ann + '"';
        if (n.ts) s += '(' + (n.tn || 3);
        if (!n.p) s += 'z' + len(n.d);
        else {
          const k = n.p.l + ':' + n.p.o, cur = k in st ? st[k] : sig[n.p.l]; let acc = '';
          if (cur !== n.p.a) { acc = n.p.a === 0 ? '=' : n.p.a > 0 ? '^'.repeat(n.p.a) : '_'.repeat(-n.p.a); st[k] = n.p.a; }
          const o = n.p.o, L = LET[n.p.l];
          s += acc + (o >= 5 ? L.toLowerCase() + "'".repeat(o - 5) : L + ','.repeat(4 - o)) + len(n.d) + (n.tie ? '-' : '');
          if (opts.labels) words.push(n.lab || '*');
        }
        prevBeam = beamable; pos += n.r;
      });
      music.push(s.trim());
    });
    let abc = 'X:1\nL:1/8\nM:4/4\nK:C clef=bass' + (opts.rhythm ? ' style=rhythm' : '') + '\n' + music.join(' | ') + ' |]\n';
    if (opts.labels && words.some(w => w !== '*')) abc += 'w: ' + words.join(' ') + '\n';
    return abc;
  }

  /* ---- built-in lines from the Freight Trane transcription (written pitch, key of Ab) ---- */
  function parseLine(str) {
    return str.split('|').map(bs => {
      const bar = { notes: [], chords: [] }; let pend = null, t = 0;
      bs.trim().split(/\s+/).forEach(tok => {
        const cm = tok.match(/^\[([A-G])(b|#)?(.*)\]$/);
        if (cm) { pend = { root: { l: LET.indexOf(cm[1]), a: cm[2] === 'b' ? -1 : cm[2] === '#' ? 1 : 0 }, q: cm[3] }; bar.chords.push({ t, ch: pend }); return; }
        const m = tok.match(/^([A-G])(b|#)?(\d)(\/)?$/); const d = m[4] ? 1 : 2;
        bar.notes.push(Object.assign(N({ l: LET.indexOf(m[1]), a: m[2] === 'b' ? -1 : m[2] === '#' ? 1 : 0, o: +m[3] }, d), { t, ch: pend ? [pend] : null })); pend = null; t += d;
      });
      return bar;
    });
  }
  const LINES = {
    'ln:A': { title: 'PC line A', where: 'Freight Trane, bars 1–4 of the form', key: 'Ab', bars: parseLine('[Abmaj7] Ab4 G4 Gb4 Ab4 | [Gm7b5] G4 F4 [C7] E4 C4 | [Fm7] F3 F4 [Em7] B3 E4 | [Ebm7] Eb4 Bb3 [Ab7] C4 Eb4') },
    'ln:B': { title: 'PC line B', where: 'Freight Trane, bars 8–12 of the form', key: 'Ab', bars: parseLine('[Bm7] D3 F#3 [E7] E3 B3 | [Bbm7] F3 G3 Ab3 A3 | [Eb7] Bb3 C4 Db4 B3 | [Ab7] C4 G3 [F7] Eb4 E4 | [Bbm7] F4 E4/ E4/ [Eb7] Eb4 Eb3') }
  };

  G.Core = { KEYS, keyByName, midi, importXML, passage, inKey, addDegrees, slots, walkingLine, chordToneLine, arpLine, rootLine, guideLine, chart, cadence, buildLine, annotate, chartBars, heardBars, rhythmOnly, cells, cellBars, cellCycle, mainChord, scaleSet, toABC, chordName, chordIvs: c => ({ pc: pcOf(c.root), t: Q[c.q].t }), LINES, interval, transpose };
})(typeof window !== 'undefined' ? window : globalThis);
