/* Bass practice app: sessions, practice-day queue, progress, GitHub sync. */
(function () {
  'use strict';
  const C = window.Core, LS = 'bassPractice.v1', DAY = 864e5;
  const $ = s => document.querySelector(s);
  const now = () => Date.now(), uid = () => now().toString(36) + Math.random().toString(36).slice(2, 7);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const hash = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  const dayKey = t => { const d = new Date(t); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  const fmtDate = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  /* ---------- state ---------- */
  function fresh() { return { v: 1, lastDone: 0, tunes: {}, items: {}, log: [], sessions: [], gone: [], current: null, lastSync: 0, settings: { minutes: 40, lines: false, activeTune: null, gh: { owner: '', repo: '', path: 'practice-data.json', token: '' } } }; }
  function load() { try { const s = JSON.parse(localStorage.getItem(LS)); if (s && s.v === 1) return Object.assign(fresh(), s); } catch (e) { } return fresh(); }
  let S = load(), mem = false;
  function save() { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) { mem = true; } }
  const sessionNo = () => S.sessions.length + 1;
  function item(id) { if (!S.items[id]) S.items[id] = { id, stage: 1, gap: 0, due: 0, ok: 0, seen: false, upd: 0 }; return S.items[id]; }
  Object.keys(C.LINES).forEach(item);

  /* ---------- sources: phrases and lines ---------- */
  const isLine = ref => ref.startsWith('ln:');
  const maxStage = ref => isLine(ref) ? 4 : 6;
  function tuneList() { return Object.values(S.tunes).sort((a, b) => (a.id === S.settings.activeTune ? -1 : b.id === S.settings.activeTune ? 1 : a.added - b.added)); }
  function phraseCount(t) { return Math.ceil(t.bars.length / 4); }
  function phraseOn(t, i) { const p = t.phr && t.phr[i]; if (p && p.on != null) return p.on; return t.bars.slice(i * 4, i * 4 + 4).filter(b => b.solo).length < 2; }
  function allPhraseRefs() { const out = []; tuneList().forEach(t => { for (let i = 0; i < phraseCount(t); i++) if (phraseOn(t, i)) out.push('ph:' + t.id + ':' + i); }); return out; }
  function source(ref) {
    if (isLine(ref)) { const L = C.LINES[ref]; return { title: L.title, where: L.where, key: L.key, tempo: 235, bars: JSON.parse(JSON.stringify(L.bars)) }; }
    const [, tid, i] = ref.split(':'), t = S.tunes[tid]; if (!t) return null;
    const from = i * 4, to = Math.min(from + 4, t.bars.length);
    return { title: t.title, where: 'bars ' + (from + 1) + '–' + to, key: t.key, tempo: t.tempo || 160, bars: C.passage(t, from, to) };
  }
  function keyFor(ref, s) {
    const it = item(ref), src = source(ref), home = src.key, names = C.KEYS.map(k => k.name), others = names.filter(k => k !== home);
    const fourth = names[(names.indexOf(home) + 1) % 12], rnd = others[(s * 5 + hash(ref)) % others.length];
    if (isLine(ref)) return it.stage <= 2 ? home : it.stage === 3 ? (home === 'Ab' ? 'F' : fourth) : rnd;
    return it.stage === 4 ? fourth : it.stage === 5 ? rnd : home;
  }
  function view(ref, key) { const src = source(ref); return C.addDegrees(C.inKey(src.bars, src.key, key, 40, 69, 54)); }

  /* ---------- scheduling: counted in practice days ---------- */
  function rate(ref, r, s) {
    const it = item(ref); it.seen = true; it.upd = now();
    if (r === 'hard') { it.gap = 1; it.due = s + 1; }
    else if (r === 'okay') { it.gap = 2; it.due = s + 2; it.ok++; }
    else { it.gap = Math.min(16, Math.max(2, (it.gap || 1) * 2)); it.due = s + it.gap; it.ok++; it.stage = Math.min(maxStage(ref), it.stage + 1); }
  }
  const PV = 4; // raise this whenever the minutes below change, so a lesson already open picks up the new times
  const LEN = 60; // every practice day is the full hour; there is no length picker
  const PLAN = {
    60: [['scale', 5], ['head', 10], ['walk', 9], ['build', 12], ['line', 6], ['head', 4, 2], ['play', 10], ['sight', 8]]
  };
  function pickRefs(s, reviewOnly) {
    const refs = allPhraseRefs(), seen = refs.filter(r => item(r).seen), byDue = a => a.slice().sort((x, y) => item(x).due - item(y).due || item(x).stage - item(y).stage);
    let fresh1 = null;
    if (!reviewOnly && seen.every(r => item(r).ok >= 2)) fresh1 = refs.find(r => !item(r).seen) || null;
    const due = byDue(seen.filter(r => item(r).due <= s));
    const focus = fresh1 || due[0] || byDue(seen)[0] || null;
    const review = byDue(seen.filter(r => r !== focus))[0] || null;
    const line = byDue(Object.keys(C.LINES))[0];
    return { focus, review, line, isNew: !!fresh1 && focus === fresh1 };
  }
  function buildSession(len) {
    const s = sessionNo(), old = S.current && S.current.n === s ? S.current : null;
    const reviewOnly = old ? old.reviewOnly : (S.lastDone > 0 && now() - S.lastDone >= 7 * DAY);
    const pk = old && old.pk ? old.pk : pickRefs(s, reviewOnly), blocks = [];
    const useLines = !!S.settings.lines, bonus = {}; let spare = 0;
    PLAN[len].forEach(([kind, min, pass]) => {
      if (kind === 'line' && !useLines) return;
      if (!pk.focus && !useLines) return;
      min += bonus[kind + (pass || 1)] || 0;
      let ref = pk.focus;
      if (kind === 'line') ref = pk.line;
      else if (!pk.focus) { if (kind === 'head') return; ref = pk.line; }
      else if (pass === 2) ref = pk.review || pk.focus;
      if (kind === 'line' && !pk.focus && blocks.some(b => b.kind === 'line')) return;
      if (pass === 2 && !pk.focus) return;
      if (kind === 'walk' && !isLine(ref) && !bassOf(ref)) { spare += min; return; } // no transcribed bassline for this tune: its minutes go to Line building
      const b = { id: kind + (pass || 1), kind, ref, min, pass: pass || 1, done: false, rating: null, snoozed: false };
      const prev = old && old.blocks.find(x => x.id === b.id); if (prev) { b.ref = prev.ref; b.done = prev.done; b.rating = prev.rating; b.snoozed = prev.snoozed; }
      blocks.push(b);
    });
    if (spare) { const lb = blocks.find(x => x.kind === 'build'); if (lb) lb.min += spare; }
    if (s % 7 === 0 && len >= 25 && pk.focus && !isLine(pk.focus) && learned(pk.focus).whole) { const pi = blocks.findIndex(x => x.kind === 'play'); if (pi >= 0) blocks.splice(pi, 1); const b = { id: 'run1', kind: 'run', ref: pk.focus, min: 5, pass: 1, done: false, rating: null, snoozed: false }, prev = old && old.blocks.find(x => x.id === 'run1'); if (prev) { b.done = prev.done; b.rating = prev.rating; b.snoozed = prev.snoozed; } blocks.push(b); }
    S.current = { n: s, len, pv: PV, started: old ? old.started : now(), reviewOnly, pk, blocks, note: old ? old.note : '', skipped: old ? old.skipped : null };
    save();
  }
  function ensureSession() {
    if (!S.current || S.current.n !== sessionNo()) return buildSession(LEN);
    if (S.current.len !== LEN || S.current.pv !== PV) buildSession(LEN); // a session started under an older, shorter length becomes the full hour, keeping what was done
    const c = S.current, stale = (!S.settings.lines && c.blocks.some(b => b.kind === 'line' && !b.done)) || (!c.blocks.length && allPhraseRefs().length);
    if (stale) { if (!c.blocks.some(b => b.done)) c.pk = null; buildSession(LEN); }
  }

  /* ---------- block content ---------- */
  const KIND = { scale: 'Scales', head: 'Head', cell: 'Cell', tones: 'Chord tones', walk: 'Bassline study', build: 'Line building', line: 'Vocabulary', solo: 'Solo', play: 'Walk the form', sight: 'Sight-walking', run: 'Full run' };
  // Each category has an icon here and a colour in the stylesheet (.k-<kind>). Used on the week view and the session screens.
  const ICON = {
    scale: '<path d="M4 20l16-16" stroke-width="1.4"/><circle cx="6" cy="18" r="2.2" fill="currentColor"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/><circle cx="18" cy="6" r="2.2" fill="currentColor"/>',
    head: '<path d="M9 18V5l10-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
    cell: '<path d="M8 4H5v16h3M16 4h3v16h-3"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/>',
    tones: '<circle cx="12" cy="5" r="2.4"/><circle cx="12" cy="12" r="2.4"/><circle cx="12" cy="19" r="2.4"/>',
    walk: '<path d="M3 20h4.5v-4.5H12V11h4.5V6.500H21"/>',
    line: '<path d="M5 4h14v16H5z"/><path d="M9 9h6M9 13h6"/>',
    solo: '<path d="M12 3l2.4 6.6L21 12l-6.600 2.400L12 21l-2.400-6.600L3 12l6.600-2.400z"/>',
    play: '<path d="M4 12a8 8 0 0 1 14-5.300M20 12a8 8 0 0 1-14 5.300"/><path d="M18 3v4h-4M6 21v-4h4"/>',
    build: '<path d="M3 18l5-6 4 3 4-7 5 3"/><circle cx="8" cy="12" r="1.6" fill="currentColor"/><circle cx="16" cy="8" r="1.6" fill="currentColor"/>',
    sight: '<path d="M2 12s4-6.500 10-6.500S22 12 22 12s-4 6.500-10 6.500S2 12 2 12z"/><circle cx="12" cy="12" r="2.800"/>',
    run: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="3.500" fill="currentColor"/>'
  };
  const ico = k => '<span class="ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + (ICON[k] || '') + '</svg></span>';
  // The key of the day rotates with the lesson number and leans on the keys David finds hard. Scales and Line building share it.
  const KEYDAY = ['B', 'Gb', 'E', 'Db', 'A', 'Ab', 'B', 'Eb', 'Gb', 'D', 'E', 'Bb', 'Db', 'G', 'A', 'F', 'C'];
  const keyOfDay = n => KEYDAY[(n - 1) % KEYDAY.length];
  // Line building: one rule a lesson, kept until it is rated Easy, then the next; after the last it starts again in new keys.
  const RULES = [
    { name: 'Nearest target', opts: { mode: 'near' }, text: 'From wherever the last beat of a chord lands, go to the closest root, third or fifth of the next chord. Never leap back to the root.' },
    { name: 'Keep going up', opts: { mode: 'up' }, text: 'Walk upwards through the changes and only turn round when you run out of fingerboard.' },
    { name: 'Keep going down', opts: { mode: 'down' }, text: 'Start high and walk downwards through the changes, turning only when you run out of fingerboard.' },
    { name: 'Chromatic on 2 and 4', opts: { mode: 'chrom' }, text: 'Chord tones on beats 1 and 3. Beat 2 is a half step into beat 3, and beat 4 is a half step into the next chord.' },
    { name: 'Start somewhere else', opts: { mode: 'near' }, text: 'Begin on a chord tone that is not the root, then carry on to the nearest target each time.' },
    { name: 'Tritone substitute on the V', opts: { mode: 'near', sub: true }, text: 'Where a dominant chord resolves down a fifth, play the dominant a half step above the target instead, so the roots fall by half steps. The chord symbols show the substitutes.' }
  ];
  // Chord charts of other tunes for the Sight-walking block: chords only, built by tools/charts.js, fetched once per launch.
  let CH = null;
  function loadCharts() { if (!/^https?:$/.test(location.protocol)) return; fetch('charts/charts.json').then(r => r.ok ? r.json() : null).then(j => { if (Array.isArray(j) && j.length) { CH = j; if (!runId) render(); } }).catch(() => { }); }
  function chartFor(n) { const mine = Object.values(S.tunes).map(t => t.title.toLowerCase()), list = CH.filter(c => !mine.includes(c.title.toLowerCase())); return list.length ? list[(n * 7 + 3) % list.length] : CH[n % CH.length]; }
  // Walking has its own four stages per phrase. Rating the first Walking pass Easy moves it on; it never affects scheduling.
  const walkItem = ref => item('wk:' + ref);
  // A transcribed bassline attached to a tune (tune.bass). Each chorus is the tune's length; phrase i of chorus c starts at bar c * length + i * 4.
  const bassOf = ref => isLine(ref) ? null : (S.tunes[ref.split(':')[1]] || {}).bass || null;
  const bassChoruses = t => Math.max(1, Math.floor(t.bass.bars.length / t.bars.length));
  function bassBars(ref, key, fromPh, toPh, chorus) { const t = S.tunes[ref.split(':')[1]], off = chorus * t.bars.length; return C.addDegrees(C.inKey(C.passage({ bars: t.bass.bars }, off + fromPh * 4, Math.min(off + toPh * 4 + 4, off + t.bars.length, t.bass.bars.length)), t.key, key, 40, 64, 50)); }
  const CHECKS = ' Three checks as you play: is it clear, am I repeating myself, does each bar lead into the next?';
  // How much of the tune has been practiced: the bars from the top up to the first phrase that has not been started.
  // Phrases switched off on the Tunes tab do not hold it back.
  function learned(ref) {
    if (!ref || isLine(ref)) return { bars: 0, whole: true };
    const t = S.tunes[ref.split(':')[1]]; if (!t) return { bars: 0, whole: false };
    const n = phraseCount(t); let k = 0;
    while (k < n && (!phraseOn(t, k) || item('ph:' + t.id + ':' + k).seen)) k++;
    return { bars: Math.min(k * 4, t.bars.length), whole: k >= n };
  }
  const fullForm = ref => isLine(ref) ? source(ref).bars : C.passage(S.tunes[ref.split(':')[1]], 0, S.tunes[ref.split(':')[1]].bars.length);
  function blockInfo(b) {
    const s = S.current.n, src = source(b.ref); if (!src) return null;
    const it = item(b.ref), key = keyFor(b.ref, s), v = view(b.ref, key), slow = Math.round(src.tempo * 0.6 / 5) * 5;
    const where = src.title + ', ' + src.where, o = { key, title: where, tempo: null, hide: false, abcOpts: { labels: true }, bars: v, stage: it.stage };
    if (b.kind === 'scale') {
      // One scale per phrase, played three ways a session, each up then down. The plain scale becomes its eight-note
      // bebop or Barry Harris version once the block has been rated Easy twice. The feel rotates with each session played.
      const kd = keyOfDay(s), ko = C.keyByName(kd), times = S.log.filter(e => e.kind === 'scale').length, sc = C.scaleSet({ root: { l: ko.l, a: ko.a }, q: 'maj7' }, item('sc:key:' + kd).ok >= 2, times); o.key = kd; // the chromatic exercise starts one degree higher each time
      const feel = ['Swing the eighths', 'Straight eighths', 'Swing the eighths and accent the off-beats'][times % 3], straight = times % 3 === 1;
      const rot = sc.ways.slice(2), pick = [sc.ways[0], sc.ways[1]].concat(b.min >= 8 ? [rot[(2 * times) % rot.length], rot[(2 * times + 1) % rot.length]] : [rot[times % rot.length]]); // about two minutes a row
      o.bars = pick[0].bars; o.title = sc.name; o.feel = feel;
      o.multi = pick.map(w => ({ label: w.label + (w.id === 'step' ? '' : w.id === 'chrom' ? ' · from the ' + (w.from === '1' ? 'root' : w.from) + ', up then down' : ' · up, then down'), bars: w.bars, abc: C.toABC(w.bars, key, { labels: true }), straight }));
      o.prompt = 'Today\'s key is ' + kd + ', the same key the Line building block uses. Get your hands into it with its major scale' + (sc.alt ? ', in its eight-note form: the added note puts the chord tones on the beats' : '') + '. ' + (pick.length === 4 ? 'Four' : 'Three') + ' ways today, each going up and then coming back down. In the chromatic one the scale notes stay on the beats: a whole step gets the chromatic note in between, and a half step goes to the scale note above and comes back. ' + feel + '. Loop each one with the backing track until it is even in both directions, and listen to your sound.' + (sc.hasAlt && !sc.alt ? ' Rate it Easy twice and the eight-note bebop version takes over.' : '');
    } else if (b.kind === 'head' || b.kind === 'line') {
      const st = it.stage, rec = isLine(b.ref) ? 'the Freight Trane record' : 'the record';
      if (b.pass === 2) o.prompt = 'Review. Play it once from memory before you look, then check it against the notation.';
      else if (isLine(b.ref)) o.prompt = ['', 'Sing it, then play it slowly at ♩=' + slow + '. Say the degree under each note.', 'Play it at tempo, then with ' + rec + '.', 'Play it in ' + key + '. Find it by ear first, then check.', 'Play it in ' + key + '. Find it by ear first, then check.'][st];
      else o.prompt = ['', 'Listen to ' + rec + ' and sing these bars until you can sing them without it. Then start the backing track and sing them again while you play the root of each chord. Then find the melody on the bass by ear. The notation is hidden; open it to check yourself.', 'Sing it, then play it slowly at ♩=' + slow + '.', 'Play it at ♩=' + src.tempo + ', then along with ' + rec + '.', 'Play it in ' + key + ', a fourth up. Find it by ear first, then check.', 'Play it in ' + key + '. Find it by ear first, then check.', 'Home key. Play it once as written, then vary it: change the rhythm, the ending, or the beat it starts on.'][st];
      o.tempo = st <= 2 && b.pass === 1 ? slow : src.tempo; o.hide = !isLine(b.ref) && st === 1 && b.pass === 1; o.isNew = !it.seen && b.pass === 1;
      if (o.hide) { const rl = C.rootLine(v); o.pre = { label: 'Roots · play these while you sing the melody', bars: rl, abc: C.toABC(rl, key, { labels: true }) }; }
    } else if (b.kind === 'cell') {
      const cs = C.cells(v);
      if (cs.length) {
        const times = S.log.filter(e => e.kind === 'cell' && e.ref === b.ref).length, c = cs[times % cs.length], cb = C.cellBars(v, c), names = C.KEYS.map(k => k.name), i = names.indexOf(key);
        const moves = [[5, 'a fourth up'], [7, 'a fifth up']].concat(times % 2 ? [[11, 'a half step down'], [2, 'a whole step up']] : [[1, 'a half step up'], [10, 'a whole step down']], [[[3, 'a minor third up'], [4, 'a major third up'], [9, 'a minor third down'], [8, 'a major third down']][times % 4]], [[6, 'a tritone away']]);
        o.bars = cb; o.cellNotes = c.n;
        o.multi = [[key, 'as in the head']].concat(moves.map(([st, how]) => [names[(i + 5 * st) % 12], how])).map(([k, how]) => { const kb = C.addDegrees(C.inKey(cb, key, k, 40, 69, 54)); return { key: k, label: 'Key of ' + k + ' · ' + how, bars: kb, abc: C.toABC(kb, k, { labels: true }) }; });
        o.prompt = 'A ' + ['', '', '', 'three', 'four', 'five', 'six'][c.n] + '-note gesture from this phrase' + (c.tier <= 1 ? ', from the rest before it to the rest or held note that ends it' : c.tier === 2 ? ', cut from a longer run at the rest that starts or ends it' : '') + '. Loop it in the first key with its exact rhythm until it plays itself. Then play it in each of the six keys below: find it by ear first and use the notation to check.';
      } else o.prompt = 'This phrase is too sparse to cut a gesture from. Pick any five notes in a row and loop them.';
    } else if (b.kind === 'tones') {
      o.bars = C.chordToneLine(v); o.prompt = 'Chord tones through these bars. Each chord starts on the note the ' + (isLine(b.ref) ? 'line' : 'head') + ' lands on there, then runs through the arpeggio.';
    } else if (b.kind === 'walk' && bassOf(b.ref)) {
      // A transcribed bassline is attached to this tune: learn it four bars at a time, by ear first.
      const t = S.tunes[b.ref.split(':')[1]], w = walkItem(b.ref), i = +b.ref.split(':')[2], nCh = bassChoruses(t), ch = Math.min(w.ch || 0, nCh - 1), who = t.bass.by || 'the bassist';
      o.key = src.key; o.by = who + (nCh > 1 ? ' · chorus ' + (ch + 1) + ' of ' + nCh : '');
      if (b.pass === 2) { // review: join this phrase to the ones before it that have been learned, up to 16 bars
        let from = i; while (from > 0 && i - from < 3 && walkItem('ph:' + t.id + ':' + (from - 1)).seen) from--;
        o.bars = bassBars(b.ref, src.key, from, i, ch); o.title = src.title + ', bars ' + (from * 4 + 1) + '–' + Math.min(i * 4 + 4, t.bars.length);
        o.prompt = 'Review. Play ' + who + '\'s line through these bars from the transcription' + (from < i ? ', joining the pieces you have learned without stopping' : '') + '. Then play them along with the recording.';
      } else {
        const ws = w.stage; o.bars = C.annotate(bassBars(b.ref, src.key, i, i, ch)); o.abcOpts = { labels: true, ann: true }; o.stage = ws; o.wstage = ws; o.hide = false; // basslines are always learned from the transcription, never by ear: old recordings are too unclear
        o.prompt = ['',
          'Read ' + who + '\'s line slowly from the transcription. Look at the degree under each note: what does he play on beat 1 of each chord, and how does he get to the next one? The marks above the notes show how he arrives at each new chord: ½ is a half step, W a whole step, V from the fifth, = the same note, and the arrow is the direction.',
          'Play the line with the backing track, reading it, and bring the tempo up until it is steady.',
          'Play the line along with the recording, reading it. Loop these bars on the record and lock in with his time and feel.',
          'Your own line over the same bars. Keep his note on beat 1 of each chord and find your own way between them. His line stays in front of you to compare.' + CHECKS][ws]
          + (ws < 4 ? ' Rate it Easy when it plays itself, and the next stage comes up next time.' : ch < nCh - 1 ? ' Rate it Easy and chorus ' + (ch + 2) + ' of these bars comes next.' : '');
      }
    } else if (b.kind === 'walk') {
      const ws = b.pass === 2 ? 0 : walkItem(b.ref).stage, approach = 'Beat 1 of every chord is the note the ' + (isLine(b.ref) ? 'line' : 'head') + ' plays there, and the last beat approaches the next one by half step.';
      o.bars = ws === 1 ? C.arpLine(v) : ws === 2 ? C.arpLine(v, true) : C.walkingLine(v); o.hide = ws === 4; if (ws) { o.stage = ws; o.wstage = ws; }
      o.prompt = [
        'Walk these bars with your own line. Keep beat 1 of each chord on the written note and approach the next one by half step.',
        'Chord tones in order: the root, third, fifth and seventh of each chord, one to a beat (root and third when a chord lasts two beats). Loop it with the backing track until you can play it without reading.',
        'The same chord tones in a new order, still starting each chord on its root. Play the written line, then find two more orders of your own.',
        approach + ' Play the written line twice, then walk your own with the same beat-1 notes.',
        'Your own line. Walk these bars with the backing track and never play the same bar twice in a row. The written line is hidden; open it only to compare.'][ws] + CHECKS + (ws && ws < 4 ? ' Rate it Easy when it plays itself, and the next stage comes up next time.' : '');
    } else if (b.kind === 'solo') {
      o.bars = C.rhythmOnly(v); o.abcOpts = { rhythm: true };
      o.prompt = 'Keep this rhythm exactly and choose your own notes from the chord tones. Then play freely over the same bars and drop today\'s cell in once. Record a take and listen back before you rate it.';
      if (b.min >= 8) { // long sessions build the solo out of the bass line first
        const bs = bassOf(b.ref), pi = +b.ref.split(':')[2], wl = bs ? bassBars(b.ref, key, pi, pi, Math.min(walkItem(b.ref).ch || 0, bassChoruses(S.tunes[b.ref.split(':')[1]]) - 1)) : C.walkingLine(v), gl = C.guideLine(v);
        o.multi = [{ label: '1 · Play ' + (bs ? (bs.by || 'the bassist') + '\'s line' : 'the walking line') + ', then leave notes out until there is space', bars: wl, abc: C.toABC(wl, key, { labels: true }) },
          { label: '2 · Thirds and sevenths: play them, then join them up with a few notes of your own', bars: gl, abc: C.toABC(gl, key, { labels: true }) },
          { label: '3 · The head\'s rhythm with your own notes', bars: o.bars, abc: C.toABC(o.bars, key, { rhythm: true }), rhythm: true }];
        o.prompt = 'Build the solo out of the bass line. Work down the three steps with the backing track, then play freely over the same bars and drop today\'s cell in once. Record a take and listen back before you rate it.';
      }
    }
    if (b.kind === 'build') {
      const kd = keyOfDay(s), li = item('lb'), ri = Math.min(RULES.length, Math.max(1, li.stage)) - 1, rule = RULES[ri], times = S.log.filter(e => e.kind === 'build').length;
      const start = ri === 4 ? 1 + times % 3 : 0, mk = (bars, k) => { const ln = C.annotate(C.buildLine(bars, Object.assign({ start, sharp: C.keyByName(k).fifths > 0 }, rule.opts))); return { bars: ln, abc: C.toABC(ln, k, { labels: true, ann: true }) }; };
      const a = mk(C.cadence(kd), kd), t = mk(view(b.ref, src.key), src.key);
      o.key = kd; o.title = rule.name; o.stage = ri + 1; o.rule = 'Rule ' + (ri + 1) + ' of ' + RULES.length; o.bars = a.bars;
      o.multi = [{ label: 'ii–V–I in ' + kd + ', round through the VI', bars: a.bars, abc: a.abc }, { label: src.title + ', ' + src.where + ' · the same rule in ' + src.key, bars: t.bars, abc: t.abc }];
      o.prompt = rule.text + (ri === 4 ? ' Today the line starts on the ' + ['', 'third', 'fifth', 'seventh'][start] + '.' : '') + ' Play each written example with the backing track, then find three more routes of your own that follow the same rule. The marks above the notes show how each new chord is reached. Rate it Easy when you can do it without the example, and the next rule comes up.';
    }
    if (b.kind === 'sight') {
      o.hide = false; o.pre = null; o.multi = null;
      if (!CH) { o.bars = null; o.title = 'A tune you have not been working on'; o.prompt = 'The chart library has not loaded yet. It needs a connection the first time the app is opened.'; }
      else {
        const c = chartFor(s); o.key = c.key; o.title = c.title; o.track = C.chartBars(c.bars); o.bars = C.chart(o.track); o.abcOpts = { rhythm: true }; o.noLead = true;
        o.prompt = 'A chart you have not been practising. Before you play, read it through: the form, the bars where two chords share a bar, and where each ii–V lands. Then walk it once with the backing track without stopping, with a root on beat 1 of each chord and a half step into the next one. On a second pass, use today\'s Line building rule.';
      }
    }
    if (b.kind === 'run' || b.kind === 'play') {
      o.key = src.key; o.track = fullForm(b.ref); o.bars = C.chart(o.track); o.abcOpts = { rhythm: true }; o.hide = false; o.pre = null; o.multi = null;
      if (b.kind === 'run') { o.title = src.title + ', full run'; o.prompt = 'Weekly checkpoint. Record one pass with no stops: the head, then two walking choruses. Listen back before you rate it. The take is kept on this device so you can compare it with earlier ones.'; }
      else { o.title = src.title + ', whole form'; o.prompt = 'Walk the whole form with the backing track, two or three choruses without stopping, and try not to play the same bar twice. Record a take, then listen back and ask: could you tap your foot to the bass alone, is each chord clear, did you keep the form, and did the line stay out of the way? If you get lost, keep the time going and find your way back in.'; }
    }
    o.abc = o.bars ? C.toABC(o.bars, key, o.abcOpts) : null;
    return o;
  }
  function draw(el, abc) {
    if (!el || !abc || !window.ABCJS) return;
    const w = el.dataset && el.dataset.abc ? Math.max(360, Math.min(560, el.clientWidth || 480)) : Math.max(420, Math.min(860, (el.clientWidth || 600)));
    try { window.ABCJS.renderAbc(el, abc, { responsive: 'resize', staffwidth: w, wrap: { minSpacing: 1.5, maxSpacing: 2.6, preferredMeasuresPerLine: w < 560 ? 2 : 4 }, paddingtop: 4, paddingbottom: 4, paddingleft: 0, paddingright: 0 }); }
    catch (e) { el.textContent = 'Could not draw this notation.'; }
  }

  /* ---------- backing track: a play button, tempo and lead switch under each score ---------- */
  const TEMPOS = [80, 100, 120, 180]; // the tempos the drum loops were recorded at, so they always play unshifted
  const playTempo = () => TEMPOS.includes(S.settings.playTempo) ? S.settings.playTempo : 80;
  let tracks = [], playing = -1;
  function player(bars, opts) {
    opts = opts || {}; const i = tracks.push({ bars, rhythm: !!opts.rhythm, straight: !!opts.straight }) - 1, cur = playTempo(), list = TEMPOS;
    return '<div class="pb"><span class="m" data-pmsg></span><button class="pbtn" data-play="' + i + '" aria-label="Play backing track">▶</button><label>♩ = <select data-ptempo aria-label="Backing track tempo">' + list.map(n => '<option' + (n === cur ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></label>'
      + (opts.rhythm ? '' : '<label><input type="checkbox" data-plead' + (S.settings.playLead ? ' checked' : '') + '> Play lead</label>') + '<label><input type="checkbox" data-pcount' + (S.settings.playCount ? ' checked' : '') + '> Count-in</label></div>';
  }
  /* ---------- record and analyse: what the app heard, written out like the transcribed line ---------- */
  let la = null;
  async function toggleListen() {
    const btn = $('#laBtn'), out = $('#laOut'); if (!btn || !window.Listen || !window.Backing) return;
    if (la) { // stop, then show what was heard
      const s = la; la = null; window.Backing.stop(); if (s.rec && s.rec.state === 'recording') s.rec.stop();
      const take = window.Listen.stop(); btn.textContent = 'Record and analyse again'; out.innerHTML = '<p class="sub">Listening back…</p>';
      return setTimeout(() => showHeard(s, take), 40);
    }
    const b = S.current.blocks.find(x => x.id === runId), info = blockInfo(b), track = info.track || info.bars; if (!track) return;
    stopPlay(); out.innerHTML = '';
    let stream;
    try { const ctx = window.Backing.context(); await ctx.resume(); stream = await window.Listen.start(ctx); }
    catch (e) { out.innerHTML = '<p class="sub">The microphone is not available here (it was blocked or is missing).</p>'; return; }
    const s = { track, key: info.key, chunks: [], url: null };
    try { s.rec = new MediaRecorder(stream); s.rec.ondataavailable = e => s.chunks.push(e.data); s.rec.onstop = () => { s.url = URL.createObjectURL(new Blob(s.chunks, { type: s.rec.mimeType })); const a = $('#laAudio'); if (a) a.src = s.url; }; s.rec.start(); } catch (e) { s.rec = null; }
    const r = await window.Backing.play(track, { tempo: playTempo(), lead: false, countIn: true });
    if (!r) { window.Listen.stop(); return; }
    s.start = r.start; s.beat = r.beat; la = s; btn.textContent = 'Stop and analyse';
    out.innerHTML = '<p class="sub">Recording at ♩ = ' + playTempo() + '. One bar of clicks, then walk. Use headphones so the backing track is not heard as your notes.</p>';
  }
  function showHeard(s, take) {
    const out = $('#laOut'); if (!out) return;
    const r = take && take.x.length ? window.Listen.transcribe(take.x, take.sr, take.t0, { start: s.start, beat: s.beat }) : null;
    if (!r || !r.notes) { out.innerHTML = '<p class="sub">No notes were heard. Check that the right microphone or input is selected and that the bass is loud enough, then try again.</p>'; return; }
    const bars = C.annotate(C.addDegrees(C.heardBars(s.track, r.beats, C.keyByName(s.key).fifths > 0))), flat = [].concat(...bars.map(x => x.notes));
    let arrivals = 0, half = 0, firsts = 0, roots = 0, prev = null;
    flat.forEach(n => { if (n.p && n.ch) { firsts++; if (n.lab === '1') roots++; if (prev && prev.p) { arrivals++; if (Math.abs(C.midi(n.p) - C.midi(prev.p)) === 1) half++; } } prev = n; });
    out.innerHTML = '<div class="keyrow"><div class="kh"><span class="k">What it heard · one note per beat, with the same marks as the transcribed line</span></div><div class="score" id="laScore"></div></div>'
      + '<audio id="laAudio" controls' + (s.url ? ' src="' + s.url + '"' : '') + '></audio>'
      + '<p class="sub">Heard ' + r.notes + ' notes over ' + r.beats.length + ' beats' + (r.extra ? ', and left out ' + r.extra + ' extra sounds between beats (skips, ghost notes or noise)' : '') + '. Check the notation against what you played before trusting anything below.</p>'
      + '<ul class="dl"><li><span>Root on beat 1 of a chord</span><em>' + roots + ' of ' + firsts + '</em></li><li><span>New chord reached by half step</span><em>' + half + ' of ' + arrivals + '</em></li><li><span>How evenly the notes sit on the beat (smaller is steadier)</span><em>±' + r.spreadMs + ' ms</em></li><li><span>Typical distance from the centre of the pitch</span><em>' + r.cents + ' cents</em></li></ul>'
      + '<p class="sub">This is a first version. It cannot tell whether you are ahead of or behind the beat, only how consistent you are, and it ignores anything that is not on a beat.</p>';
    draw($('#laScore'), C.toABC(bars, s.key, { labels: true, ann: true }));
  }
  function stopPlay() {
    if (la) { const s = la; la = null; if (s.rec && s.rec.state === 'recording') s.rec.stop(); if (window.Listen) window.Listen.stop(); }
    if (window.Backing) window.Backing.stop(); playing = -1;
    document.querySelectorAll('[data-play]').forEach(b => { b.textContent = '▶'; b.setAttribute('aria-label', 'Play backing track'); });
    document.querySelectorAll('[data-pmsg]').forEach(m => { m.textContent = ''; });
  }
  async function togglePlay(i) {
    const was = playing, tr = tracks[i]; stopPlay(); if (was === i || !tr || !window.Backing) return;
    const btn = document.querySelector('[data-play="' + i + '"]'), msg = btn.parentNode.querySelector('[data-pmsg]');
    playing = i; btn.textContent = '■'; btn.setAttribute('aria-label', 'Stop backing track'); msg.textContent = 'Loading…';
    let r = null; try { r = await window.Backing.play(tr.bars, { tempo: playTempo(), lead: !!S.settings.playLead && !tr.rhythm, countIn: !!S.settings.playCount, straight: tr.straight }); } catch (e) { if (playing === i) { stopPlay(); msg.textContent = 'Sound is not available in this browser.'; } return; }
    if (playing !== i || !r || !msg.isConnected) return;
    msg.textContent = !r.drums ? 'The drum loop could not be loaded.' : !r.piano ? 'Drums only: the piano sound needs an internet connection.' : !r.lead ? 'The lead sound needs an internet connection.' : '';
  }
  function playSetting(k, v) {
    S.settings[k] = v; save(); const i = playing;
    document.querySelectorAll('[data-ptempo]').forEach(s => { s.value = playTempo(); });
    document.querySelectorAll('[data-plead]').forEach(c => { c.checked = !!S.settings.playLead; });
    document.querySelectorAll('[data-pcount]').forEach(c => { c.checked = !!S.settings.playCount; });
    if (i >= 0) { stopPlay(); togglePlay(i); }
  }

  /* ---------- views ---------- */
  let tab = 'cal', runId = null, timer = null, T = { left: 0, running: false, last: 0 }, flash = '';
  function nav(t) { tab = t; runId = null; stopTimer(); render(); window.scrollTo(0, 0); }
  function render() {
    stopPlay(); tracks = [];
    document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    $('nav').style.display = runId ? 'none' : '';
    const m = $('#main');
    if (runId) { m.innerHTML = runView(); afterRun(); return; }
    m.innerHTML = ({ cal: calView, today: todayView, tunes: tunesView, progress: progressView, settings: settingsView })[tab]();
    if (tab === 'tunes') document.querySelectorAll('[data-prev]').forEach(el => draw(el, el.dataset.prev));
    if (tab === 'progress') fillTakes();
    flash = '';
  }

  // A lesson is one full pass through the plan and can take more than one day. Says when its first block was played.
  function began(c) {
    const first = S.log.filter(e => e.s === c.n).reduce((a, e) => Math.min(a, e.t), Infinity); if (first === Infinity) return '';
    const mid = t => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }, days = Math.round((mid(now()) - mid(first)) / DAY);
    return ' · started ' + (days <= 0 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago');
  }
  function todayView() {
    ensureSession(); const c = S.current, done = c.blocks.filter(b => b.done).length, todo = c.blocks.filter(b => !b.done && !b.snoozed);
    const lastNote = S.sessions.slice().reverse().find(x => x.note);
    const mins = c.blocks.filter(b => !b.snoozed).reduce((a, b) => a + b.min, 0) + 2;
    let h = '<header><h1>Lesson ' + c.n + '</h1><p class="sub">' + mins + ' minutes · ' + (done ? done + ' of ' + c.blocks.length + ' blocks done' : c.blocks.length + ' blocks') + began(c) + '</p></header>';
    if (mem) h += '<p class="warn">This browser is not saving data. Open the app from its own address, not a preview, to keep your progress.</p>';
    if (flash) h += '<p class="note">' + esc(flash) + '</p>';
    if (c.skipped === dayKey(now()) && !done) return h + '<div class="card"><h2>Skipped for today</h2><p>Nothing was missed. Lesson ' + c.n + ' will be here next time, unchanged.</p><button class="btn" data-act="unskip">Practice anyway</button></div>';
    if (c.reviewOnly) h += '<p class="note">Welcome back. It has been a week or more, so this lesson is review only. New material starts again next time.</p>';
    if (!Object.keys(S.tunes).length) h += '<div class="card"><h2>No head imported yet</h2><p>' + (S.settings.lines ? 'Today runs on the two Paul Chambers lines. ' : 'Lessons are built from the head you are working on. ') + 'Import a head (a MusicXML file exported from MuseScore) and the head, cell, chord-tone, walking and solo blocks will be built from it.</p><button class="btn ghost" data-tab-go="tunes">Import a head</button></div>';
    if (lastNote) h += '<div class="goal"><span>Last time</span>' + esc(lastNote.note) + '</div>';
    h += '<ol class="blocks">';
    c.blocks.forEach((b, i) => {
      const info = blockInfo(b); if (!info) return;
      h += '<li class="blk k-' + b.kind + (b.done ? ' done' : '') + (b.snoozed ? ' snz' : '') + '" data-run="' + b.id + '">' + ico(b.kind) + '<div class="bt"><span class="k">' + KIND[b.kind] + (b.pass === 2 ? ' · review' : '') + (info.isNew ? ' · new' : '') + '</span><b>' + esc(info.title) + '</b><span class="m">' + 'Key of ' + info.key + ' · ' + b.min + ' min</span></div><span class="st">' + (b.done ? b.rating : b.snoozed ? 'later' : '›') + '</span></li>';
    });
    h += '</ol>';
    if (!c.blocks.length) return h;
    if (todo.length) h += '<button class="btn big" data-run="' + todo[0].id + '">' + (done ? 'Continue' : 'Start') + '</button>';
    if (done) h += '<div class="card"><h2>Review</h2><p>Name one concrete thing that got better today. It becomes the reminder at the top of your next lesson.</p><textarea id="note" rows="3" placeholder="e.g. Bars 3–4 now land on the E without looking">' + esc(c.note) + '</textarea><button class="btn big" data-act="finish">Finish lesson</button>' + (todo.length ? '<p class="sub">Blocks you have not played stay in the queue.</p>' : '') + '</div>';
    else h += '<button class="btn ghost" data-act="skip">Skip today</button>';
    return h;
  }

  function runView() {
    const c = S.current, b = c.blocks.find(x => x.id === runId), info = blockInfo(b), idx = c.blocks.indexOf(b) + 1;
    const canSwap = (b.kind === 'head' && allPhraseRefs().filter(r => item(r).seen || r === c.pk.focus).length > 1) || b.kind === 'line';
    let h = '<div class="run"><div class="top"><button class="x" data-act="close" aria-label="Back to lesson">‹ Lesson</button><span>Block ' + idx + ' of ' + c.blocks.length + '</span></div>';
    h += '<div class="timer"><span id="clock">' + clock(b.min * 60) + '</span><button class="btn" data-act="timer" id="tbtn">Start timer</button></div>';
    h += '<span class="k kk k-' + b.kind + '">' + ico(b.kind) + KIND[b.kind] + (b.pass === 2 ? ' · review' : '') + '</span><h1>' + esc(info.title) + '</h1>';
    h += '<div class="chips static">' + '<span class="chip">Key of ' + info.key + '</span>' + (info.tempo ? '<span class="chip">♩ = ' + info.tempo + '</span>' : '') + (info.feel ? '<span class="chip">' + info.feel + '</span>' : '') + (info.rule ? '<span class="chip">' + info.rule + '</span>' : '') + (info.by ? '<span class="chip">' + esc(info.by) + '</span>' : '') + (b.kind === 'head' || b.kind === 'line' ? '<span class="chip">Stage ' + info.stage + ' of ' + maxStage(b.ref) + '</span>' : info.wstage ? '<span class="chip">Walking stage ' + info.wstage + ' of 4</span>' : '') + '</div>';
    h += '<p class="prompt">' + esc(info.prompt) + '</p>';
    const row = m => '<div class="keyrow"><div class="kh"><span class="k">' + esc(m.label) + '</span>' + player(m.bars, { rhythm: m.rhythm, straight: m.straight }) + '</div><div class="score" data-abc="' + esc(m.abc) + '"></div></div>';
    if (info.pre) h += row(info.pre);
    if (info.multi) h += info.multi.map(row).join('');
    else if (info.abc) { const pl = player(info.track || info.bars, { rhythm: info.noLead || (info.abcOpts.rhythm && !info.track) }); h += info.hide ? '<div class="kh"><button class="btn ghost" data-act="peek">Show notation</button>' + pl + '</div><div id="score" class="score" hidden></div>' : pl + '<div id="score" class="score"></div>'; }
    if (b.kind === 'solo' || b.kind === 'run' || b.kind === 'play') h += '<div class="rec"><button class="btn ghost" data-act="rec" id="recBtn">Record a take</button><div id="recOut"></div></div>';
    if (b.kind === 'play' || b.kind === 'sight') h += '<div class="rec"><button class="btn ghost" data-act="listen" id="laBtn">Record and analyse</button><div id="laOut"></div></div>';
    if (b.kind === 'head' || b.kind === 'line') h += '<label class="row">Tempo you reached <input id="tempo" type="number" inputmode="numeric" min="30" max="400" value="' + (info.tempo || '') + '"></label>';
    h += '<p class="sub">How did it go?</p><div class="rate"><button data-rate="hard" class="hard">Hard</button><button data-rate="okay" class="okay">Okay</button><button data-rate="easy" class="easy">Easy</button></div>';
    h += '<div class="minor"><button data-act="snooze">Not today</button>' + (canSwap ? '<button data-act="swap">Swap for another</button>' : '') + '</div></div>';
    return h;
  }
  function drawRun(info) { document.querySelectorAll('.run [data-abc]').forEach(el => draw(el, el.dataset.abc)); const sc = $('#score'); if (!info.multi && sc && !sc.hidden) draw(sc, info.abc); } // a hidden score is drawn only when "Show notation" is pressed
  function afterRun() { const b = S.current.blocks.find(x => x.id === runId), info = blockInfo(b); drawRun(info); T = { left: b.min * 60, running: false, last: 0 }; }
  const clock = s => Math.floor(Math.max(0, s) / 60) + ':' + String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0');
  // Keep the screen on while the timer runs (Screen Wake Lock; needs https and a browser that supports it).
  let wake = null;
  async function keepAwake(on) {
    try {
      if (on && !wake && navigator.wakeLock && document.visibilityState === 'visible') { const w = await navigator.wakeLock.request('screen'); if (!T.running) { w.release(); return; } wake = w; w.addEventListener('release', () => { if (wake === w) wake = null; }); }
      else if (!on && wake) { const w = wake; wake = null; await w.release(); }
    } catch (e) { }
  }
  document.addEventListener('visibilitychange', () => { if (T.running) keepAwake(true); }); // the lock is dropped whenever the page is hidden
  function stopTimer() { if (timer) clearInterval(timer); timer = null; T.running = false; keepAwake(false); }
  function toggleTimer() {
    if (T.running) { stopTimer(); $('#tbtn').textContent = 'Resume'; return; }
    T.running = true; T.last = now(); $('#tbtn').textContent = 'Pause'; keepAwake(true);
    timer = setInterval(() => {
      const t = now(); T.left -= (t - T.last) / 1000; T.last = t; const el = $('#clock'); if (!el) return stopTimer();
      el.textContent = clock(T.left);
      if (T.left <= 0) { stopTimer(); el.textContent = 'Time'; $('#tbtn').textContent = 'Add a minute'; T.left = 60; beep(); }
    }, 250);
  }
  function beep() { try { const A = new (window.AudioContext || window.webkitAudioContext)(); [0, 0.25, 0.5].forEach(d => { const o = A.createOscillator(), g = A.createGain(); o.frequency.value = 660; g.gain.value = 0.15; o.connect(g); g.connect(A.destination); o.start(A.currentTime + d); o.stop(A.currentTime + d + 0.12); }); } catch (e) { } }
  let rec = null, lastTake = null;
  function idb() { return new Promise((res, rej) => { const r = indexedDB.open('bassPractice', 1); r.onupgradeneeded = () => r.result.createObjectStore('takes', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
  async function takeOp(mode, fn) { const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction('takes', mode), rq = fn(tx.objectStore('takes')); tx.oncomplete = () => res(rq && rq.result); tx.onerror = () => rej(tx.error); }); }
  async function keepTake() { if (!lastTake) return; try { await takeOp('readwrite', st => st.put(lastTake)); const k = $('#keepMsg'); if (k) k.textContent = 'Kept. Find it under Progress, Recordings.'; lastTake = null; } catch (e) { const k = $('#keepMsg'); if (k) k.textContent = 'This browser could not store the take.'; } }
  async function toggleRec() {
    const btn = $('#recBtn');
    if (rec && rec.state === 'recording') { rec.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true }), chunks = [], c = S.current, b = c.blocks.find(x => x.id === runId), info = blockInfo(b); rec = new MediaRecorder(stream);
      rec.ondataavailable = e => chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop()); const blob = new Blob(chunks, { type: rec.mimeType });
        lastTake = { id: uid(), t: now(), s: c.n, kind: b.kind, label: info.title + (b.kind === 'solo' ? ', solo' : ''), blob };
        const out = $('#recOut'); if (out) out.innerHTML = '<audio controls src="' + URL.createObjectURL(blob) + '"></audio><p class="sub" id="keepMsg">' + (b.kind === 'run' ? '' : '<button class="lnk" data-act="keep">Keep this take</button>') + '</p>';
        const bb = $('#recBtn'); if (bb) bb.textContent = 'Record another take';
        if (b.kind === 'run') keepTake();
      };
      rec.start(); btn.textContent = 'Stop recording';
    } catch (e) { $('#recOut').textContent = 'Recording is not available here (the microphone was blocked or is missing).'; }
  }
  async function fillTakes() {
    const el = $('#takes'); if (!el) return; let list = [];
    try { list = (await takeOp('readonly', st => st.getAll())) || []; } catch (e) { el.innerHTML = '<p class="sub">Recordings are not available in this browser.</p>'; return; }
    if (!$('#takes')) return;
    if (!list.length) { el.innerHTML = '<p class="sub">Your weekly full-run takes, and any solo takes you keep, collect here. They stay on the device that recorded them.</p>'; return; }
    el.innerHTML = list.sort((a, b) => b.t - a.t).map(k => '<div class="tk"><span class="m">' + fmtDate(k.t) + ' · lesson ' + k.s + '</span><b>' + esc(k.label) + '</b><audio controls preload="none" src="' + URL.createObjectURL(k.blob) + '"></audio><button class="lnk danger" data-deltake="' + k.id + '">Delete</button></div>').join('');
  }
  function finishBlock(r) {
    const c = S.current, b = c.blocks.find(x => x.id === runId), info = blockInfo(b), tempoEl = $('#tempo');
    b.done = true; b.rating = r; b.snoozed = false;
    S.log.push({ id: uid(), t: now(), s: c.n, kind: b.kind, ref: b.ref, stage: info.stage, key: info.key, tempo: tempoEl && +tempoEl.value ? +tempoEl.value : null, rating: r, min: b.min, title: ['scale', 'build', 'sight'].includes(b.kind) ? info.title : undefined, keys: b.kind === 'cell' && info.multi ? info.multi.map(m => m.key) : undefined });
    if (b.kind === 'scale' && r === 'easy') { const sc = item('sc:key:' + info.key); sc.ok++; sc.seen = true; sc.upd = now(); }
    if (b.kind === 'build') { const li = item('lb'); li.seen = true; li.upd = now(); if (r === 'easy') li.stage = li.stage >= RULES.length ? 1 : li.stage + 1; }
    if (b.kind === 'walk' && b.pass === 1) { const w = walkItem(b.ref); w.seen = true; w.upd = now(); if (r === 'easy') { if (bassOf(b.ref) && w.stage >= 4 && (w.ch || 0) < bassChoruses(S.tunes[b.ref.split(':')[1]]) - 1) { w.ch = (w.ch || 0) + 1; w.stage = 1; } else w.stage = Math.min(4, w.stage + 1); } }
    if ((b.kind === 'head' || b.kind === 'line') && !c.blocks.some(x => x !== b && x.done && x.ref === b.ref && x.kind === b.kind)) rate(b.ref, r, c.n);
    save(); stopTimer();
    const next = c.blocks.find(x => !x.done && !x.snoozed); runId = next ? next.id : null; render(); window.scrollTo(0, 0);
  }
  function finishSession() {
    const c = S.current, done = c.blocks.filter(b => b.done);
    S.sessions.push({ id: uid(), t: now(), n: c.n, len: c.len, min: done.reduce((a, b) => a + b.min, 0) + 2, note: ($('#note') ? $('#note').value : c.note).trim() });
    S.lastDone = now(); S.current = null; save(); flash = 'Lesson ' + c.n + ' logged.'; tab = 'cal'; calSel = dayKey(now()); calWeek = null; render(); sync(true);
  }

  let calWeek = null, calSel = null;
  const weekStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay());
  function calView() {
    const td = new Date(), tk = dayKey(now()); if (!calWeek) calWeek = weekStart(td); if (!calSel) calSel = tk;
    const days = Array.from({ length: 7 }, (_, i) => new Date(calWeek.getFullYear(), calWeek.getMonth(), calWeek.getDate() + i)), keys = days.map(d => dayKey(d.getTime())), by = {}, logBy = {};
    S.sessions.forEach(x => { (by[dayKey(x.t)] = by[dayKey(x.t)] || []).push(x); });
    S.log.forEach(e => { (logBy[dayKey(e.t)] = logBy[dayKey(e.t)] || []).push(e); });
    const inWeek = S.sessions.filter(x => keys.includes(dayKey(x.t))), sameYear = days[0].getFullYear() === days[6].getFullYear();
    let h = '<header><h1>' + days[0].toLocaleDateString(undefined, Object.assign({ month: 'short', day: 'numeric' }, sameYear ? {} : { year: 'numeric' })) + ' – ' + days[6].toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) + '</h1><p class="sub">' + inWeek.length + (inWeek.length === 1 ? ' lesson' : ' lessons') + ' · ' + inWeek.reduce((a, x) => a + x.min, 0) + ' minutes this week</p></header>';
    if (mem) h += '<p class="warn">This browser is not saving data. Open the app from its own address, not a preview, to keep your progress.</p>';
    if (flash) h += '<p class="note">' + esc(flash) + '</p>';
    h += '<div class="calnav"><button class="chip" data-cal="-1" aria-label="Previous week">‹</button><button class="chip" data-cal="0">This week</button><button class="chip" data-cal="1" aria-label="Next week">›</button></div><div class="week">';
    days.forEach((d, i) => {
      const k = keys[i], es = logBy[k] || [], min = es.reduce((a, e) => a + (e.min || 0), 0);
      h += '<button class="wd' + (k === tk ? ' today' : '') + (k === calSel ? ' sel' : '') + '" data-day="' + k + '" aria-label="' + d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }) + (es.length ? ': ' + es.map(e => KIND[e.kind]).join(', ') : ', no practice') + '"><span class="wn">' + d.toLocaleDateString(undefined, { weekday: 'short' }) + '</span><b>' + d.getDate() + '</b><span class="stack">' + es.map(e => '<span class="pc k-' + e.kind + '" title="' + KIND[e.kind] + '">' + ico(e.kind) + '<em>' + KIND[e.kind] + '</em></span>').join('') + '</span><i>' + (min ? min + ' min' : '') + '</i></button>';
    });
    h += '</div><p class="kleg">' + Object.keys(KIND).filter(k => PLAN[LEN].some(p => p[0] === k && (k !== 'line' || S.settings.lines)) || k === 'run' || S.log.some(e => e.kind === k)).map(k => '<span class="k-' + k + '">' + ico(k) + KIND[k] + '</span>').join('') + '</p>';
    ensureSession(); const c = S.current, done = c.blocks.filter(b => b.done).length, mins = c.blocks.filter(b => !b.snoozed).reduce((a, b) => a + b.min, 0) + 2;
    if (!c.blocks.length) h += '<div class="card next"><div><span class="k">Up next</span><b>Import a head</b><span class="m">Lessons are built from the head you are working on.</span></div><button class="btn" data-tab-go="tunes">Tunes</button></div>';
    else h += '<div class="card next"><div><span class="k">Up next</span><b>Lesson ' + c.n + '</b><span class="m">' + mins + ' minutes' + (done ? ' · ' + done + ' of ' + c.blocks.length + ' blocks done' : '') + began(c) + (by[tk] ? ' · you have already practiced today' : '') + '</span></div><button class="btn" data-tab-go="today">' + (done ? 'Continue' : 'Open') + '</button></div>';
    const sel = by[calSel] || [], selLog = logBy[calSel] || [], parts = calSel.split('-'), selDate = new Date(+parts[0], +parts[1] - 1, +parts[2]);
    const open = Array.from(new Set(selLog.map(e => e.s))).filter(n => !S.sessions.some(x => x.n === n)).map(n => ({ n, open: true, min: selLog.filter(e => e.s === n).reduce((a, e) => a + (e.min || 0), 0) }));
    h += '<div class="card"><h2>' + selDate.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }) + '</h2>';
    if (!sel.length && !open.length) h += '<p class="sub">' + (calSel === tk ? 'Nothing logged yet today.' : selDate > td ? 'Still ahead.' : 'No practice logged. Nothing was missed; the queue simply waited.') + '</p>';
    sel.concat(open).forEach(x => {
      h += '<p><b>Lesson ' + x.n + '</b> <span class="m">' + x.min + ' minutes' + (x.open ? ' so far' : '') + '</span></p><ul class="dl">';
      selLog.filter(e => e.s === x.n).forEach(e => { const src = source(e.ref); h += '<li class="k-' + e.kind + '">' + ico(e.kind) + '<span>' + KIND[e.kind] + (e.title ? ' · ' + esc(e.title) : src ? ' · ' + esc(src.title + (e.kind === 'run' || e.kind === 'play' ? '' : ', ' + src.where)) : '') + (e.kind === 'run' || e.kind === 'play' ? '' : ' · ' + e.key) + (e.tempo ? ' · ♩=' + e.tempo : '') + '</span><em class="' + e.rating + '">' + e.rating + '</em></li>'; });
      h += '</ul>' + (x.note ? '<p class="nt">' + esc(x.note) + '</p>' : '');
    });
    return h + '</div>';
  }

  function tunesView() {
    let h = '<header><h1>Tunes</h1><p class="sub">Heads come from your own MusicXML files and stay in your data.</p></header>';
    if (flash) h += '<p class="note">' + esc(flash) + '</p>';
    h += '<label class="btn big file">Import a head or a bassline (MusicXML)<input type="file" id="imp" accept=".musicxml,.xml,application/xml,text/xml"></label>';
    tuneList().forEach(t => {
      h += '<div class="card"><div class="tt"><h2>' + esc(t.title) + '</h2>' + (S.settings.activeTune === t.id ? '<span class="chip on">Current</span>' : '<button class="chip" data-active="' + t.id + '">Make current</button>') + '</div>';
      h += '<div class="row2"><label>Key <select data-tkey="' + t.id + '">' + C.KEYS.map(k => '<option' + (k.name === t.key ? ' selected' : '') + '>' + k.name + '</option>').join('') + '</select></label><label>Tempo <input type="number" inputmode="numeric" data-ttempo="' + t.id + '" value="' + (t.tempo || 160) + '" min="40" max="400"></label></div><ul class="phr">';
      for (let i = 0; i < phraseCount(t); i++) {
        const ref = 'ph:' + t.id + ':' + i, it = item(ref), on = phraseOn(t, i), solo = t.bars.slice(i * 4, i * 4 + 4).filter(b => b.solo).length >= 2;
        h += '<li><label><input type="checkbox" data-phr="' + ref + '"' + (on ? ' checked' : '') + '> Bars ' + (i * 4 + 1) + '–' + Math.min(i * 4 + 4, t.bars.length) + (solo ? ' <em>solo</em>' : '') + '</label><span class="m">' + (it.seen ? 'stage ' + it.stage : on ? 'not started' : 'off') + '</span><button class="lnk" data-show="' + ref + '">View</button></li>';
        if (shown === ref) { const pv = view(ref, t.key); h += '<li class="pv">' + player(pv) + '<div class="score" data-prev="' + esc(C.toABC(pv, t.key, { labels: true })) + '"></div></li>'; }
      }
      h += '</ul>' + (t.bass ? '<p class="sub">Bassline: ' + esc(t.bass.by || t.bass.title) + ', ' + bassChoruses(t) + (bassChoruses(t) === 1 ? ' chorus' : ' choruses') + '. The Walking block teaches it four bars at a time.</p>' : '') + '<button class="lnk danger" data-del="' + t.id + '">Remove this tune</button></div>';
    });
    const have = Object.values(S.tunes).map(t => t.title.toLowerCase());
    h += '<div class="card"><h2>Suggested order</h2><ol class="sug">' + ['Blues for Alice', "Billie's Bounce", "Now's the Time", 'Au Privave', "Relaxin' at Camarillo", 'Oleo', 'Anthropology', 'Moose the Mooche', 'Scrapple from the Apple', 'Ornithology', 'Yardbird Suite', "Groovin' High", 'Hot House', 'Donna Lee', 'Confirmation'].map(n => '<li' + (have.includes(n.toLowerCase()) ? ' class="got"' : '') + '>' + n + '</li>').join('') + '</ol></div>';
    return h;
  }
  let shown = null;
  function importText(text, quiet) {
    try {
      const doc = new DOMParser().parseFromString(text, 'application/xml');
      if (doc.getElementsByTagName('parsererror').length) throw new Error('This file could not be read as XML. Export uncompressed MusicXML (.musicxml) from MuseScore.');
      const t = C.importXML(doc);
      if (/bass\s*line/i.test(t.title)) { // a transcribed bassline belongs to the tune whose name its title starts with
        const tune = Object.values(S.tunes).filter(x => t.title.toLowerCase().startsWith(x.title.toLowerCase())).sort((a, b) => b.title.length - a.title.length)[0];
        if (!tune) throw new Error('This is a bassline, but no tune matches its title. Import the head first, and start the bassline\'s title with the tune\'s name.');
        tune.bass = { title: t.title, by: (t.sub || '').split(' - ')[0].trim(), bars: t.bars }; tune.upd = now(); save();
        flash = 'Attached ' + (tune.bass.by ? tune.bass.by + '\'s ' : 'the ') + 'bassline to ' + tune.title + ': ' + t.bars.length + ' bars, ' + bassChoruses(tune) + (bassChoruses(tune) === 1 ? ' chorus.' : ' choruses.'); return true;
      }
      const dup = Object.values(S.tunes).find(x => x.title.toLowerCase() === t.title.toLowerCase());
      const id = dup ? dup.id : 't' + hash(t.title.toLowerCase()).toString(36); S.gone = S.gone.filter(g => g !== id); S.tunes[id] = Object.assign({ id, added: now(), tempo: 160, phr: {} }, dup || {}, { title: t.title, key: dup ? dup.key : t.key, bars: t.bars, upd: now() });
      if (!S.settings.activeTune) S.settings.activeTune = id;
      if (!S.current || !S.current.blocks.some(b => b.done)) S.current = null;
      save(); flash = (dup ? 'Updated ' : 'Imported ') + t.title + ': ' + t.bars.length + ' bars, ' + phraseCount(S.tunes[id]) + ' phrases.';
    } catch (e) { if (quiet) return false; flash = e.message; }
    return true;
  }
  function importFile(file) { const fr = new FileReader(); fr.onload = () => { importText(fr.result); render(); }; fr.readAsText(file); }
  // Heads placed in a "heads" folder beside the app (listed in heads/index.json) are loaded on first launch.
  async function autoLoad() {
    if (!/^https?:$/.test(location.protocol)) return;
    try {
      const r = await fetch('heads/index.json', { cache: 'no-store' }); if (!r.ok) return;
      const names = await r.json(); S.autoLoaded = S.autoLoaded || []; let any = false;
      for (const n of names) { if (S.autoLoaded.includes(n)) continue; const f = await fetch('heads/' + encodeURIComponent(n), { cache: 'no-store' }); if (!f.ok) continue; if (importText(await f.text(), true)) { S.autoLoaded.push(n); any = true; } }
      if (any) { save(); if (!runId) render(); }
    } catch (e) { }
  }

  function spark(mine) {
    const pts = mine.filter(e => e.rating !== 'hard' && e.tempo); if (pts.length < 2) return '';
    const lo = Math.min(...pts.map(e => e.tempo)), hi = Math.max(...pts.map(e => e.tempo)), W = 220, H = 36, xy = pts.map((e, i) => [6 + i * (W - 12) / (pts.length - 1), hi === lo ? H / 2 : H - 6 - (e.tempo - lo) / (hi - lo) * (H - 12)]);
    return '<div class="spk"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Tempo over time, from ' + pts[0].tempo + ' to ' + pts[pts.length - 1].tempo + '"><polyline points="' + xy.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ') + '"/>' + xy.map(p => '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="2.5"/>').join('') + '</svg><span class="m">tempo ♩=' + pts[0].tempo + ' → ' + pts[pts.length - 1].tempo + '</span></div>';
  }
  function progressView() {
    const L = S.log, ses = S.sessions, total = ses.reduce((a, s) => a + s.min, 0), wk = t => Math.floor((t - 4 * DAY) / (7 * DAY));
    const thisW = wk(now()), weeks = []; for (let w = thisW - 7; w <= thisW; w++) weeks.push(w);
    const minW = weeks.map(w => ses.filter(s => wk(s.t) === w).reduce((a, s) => a + s.min, 0)), maxM = Math.max(40, ...minW);
    const refs = allPhraseRefs().filter(r => item(r).seen).concat(Object.keys(C.LINES).filter(r => S.settings.lines || item(r).seen));
    let h = '<header><h1>Progress</h1><p class="sub">What you can do now, with no streaks.</p></header>';
    if (flash) h += '<p class="note">' + esc(flash) + '</p>';
    h += '<div class="tiles"><div><b>' + ses.length + '</b><span>lessons</span></div><div><b>' + total + '</b><span>minutes</span></div><div><b>' + refs.filter(r => item(r).stage >= 3 && !isLine(r)).length + '</b><span>phrases at tempo</span></div><div><b>' + new Set([].concat(...L.filter(x => x.rating !== 'hard').map(x => x.keys || [x.key]))).size + '</b><span>keys played</span></div></div>';
    h += '<div class="card"><h2>Minutes per week</h2><svg class="bars" viewBox="0 0 320 120" role="img" aria-label="Minutes practiced in each of the last eight weeks">' + minW.map((m, i) => { const bh = Math.round(m / maxM * 84); return '<rect x="' + (i * 40 + 6) + '" y="' + (96 - bh) + '" width="28" height="' + Math.max(bh, 1) + '" rx="3"/><text x="' + (i * 40 + 20) + '" y="' + (90 - bh) + '">' + (m || '') + '</text><text class="ax" x="' + (i * 40 + 20) + '" y="112">' + (i === 7 ? 'now' : '-' + (7 - i) + 'w') + '</text>'; }).join('') + '</svg></div>';
    const share = weeks.map(w => { const x = L.filter(e => wk(e.t) === w); return x.length ? ['easy', 'okay', 'hard'].map(r => x.filter(e => e.rating === r).length / x.length) : null; });
    h += '<div class="card"><h2>How it felt, by week</h2><svg class="mix" viewBox="0 0 320 110" role="img" aria-label="Share of easy, okay and hard ratings per week">' + share.map((s, i) => { if (!s) return '<text class="ax" x="' + (i * 40 + 20) + '" y="102">' + (i === 7 ? 'now' : '-' + (7 - i) + 'w') + '</text>'; let y = 6, out = ''; ['easy', 'okay', 'hard'].forEach((r, k) => { const hh = s[k] * 80; out += '<rect class="' + r + '" x="' + (i * 40 + 6) + '" y="' + y + '" width="28" height="' + hh + '"/>'; y += hh; }); return out + '<text class="ax" x="' + (i * 40 + 20) + '" y="102">' + (i === 7 ? 'now' : '-' + (7 - i) + 'w') + '</text>'; }).join('') + '</svg><p class="legend"><i class="easy"></i>Easy <i class="okay"></i>Okay <i class="hard"></i>Hard</p></div>';
    h += '<div class="card"><h2>Phrases and lines</h2>';
    if (!refs.length) h += '<p class="sub">Nothing yet.</p>';
    refs.forEach(r => {
      const src = source(r), it = item(r), mine = L.filter(e => e.ref === r && (e.kind === 'head' || e.kind === 'line')), best = Math.max(0, ...mine.filter(e => e.rating !== 'hard' && e.tempo).map(e => e.tempo)), keys = new Set(mine.filter(e => e.rating !== 'hard').map(e => e.key)); L.filter(e => e.ref === r && e.kind === 'cell' && e.rating !== 'hard' && e.keys).forEach(e => e.keys.forEach(k => keys.add(k)));
      h += '<div class="pr"><div><b>' + esc(src.title) + '</b> <span class="m">' + esc(src.where) + '</span></div><div class="dots" aria-label="Stage ' + it.stage + ' of ' + maxStage(r) + '">' + Array.from({ length: maxStage(r) }, (_, i) => '<i class="' + (it.seen && i < it.stage ? 'on' : '') + '"></i>').join('') + '<span class="m">' + (it.seen ? 'stage ' + it.stage : 'not started') + (best ? ' · best ♩=' + best : '') + '</span></div>' + spark(mine) + '<div class="keys">' + C.KEYS.map(k => '<span class="' + (keys.has(k.name) ? 'on' : '') + '">' + k.name + '</span>').join('') + '</div></div>';
    });
    h += '</div><div class="card"><h2>Recordings</h2><div id="takes"></div></div><div class="card"><h2>Notes</h2>';
    const notes = ses.filter(s => s.note).reverse(); if (!notes.length) h += '<p class="sub">Your end-of-lesson notes will collect here.</p>';
    notes.slice(0, 30).forEach(s => { h += '<p class="nt"><span>' + fmtDate(s.t) + ' · lesson ' + s.n + '</span>' + esc(s.note) + '</p>'; });
    return h + '</div>';
  }

  function settingsView() {
    const g = S.settings.gh;
    let h = '<header><h1>Settings</h1></header>';
    if (flash) h += '<p class="note">' + esc(flash) + '</p>';
    h += '<div class="card"><h2>Extra material</h2><label class="opt"><input type="checkbox" id="optLines"' + (S.settings.lines ? ' checked' : '') + '> Add a Vocabulary block with the Paul Chambers lines from Freight Trane</label><p class="sub">Off by default. Lessons then use only the head you are working on.</p></div>';
    h += '<div class="card"><h2>Sync between devices</h2><p class="sub">Your data is kept in one file in a private GitHub repository. Enter the same details on each device. The token is stored on this device only and is never written to the file.</p>';
    h += '<label class="fld">Owner<input id="ghOwner" value="' + esc(g.owner) + '" autocapitalize="off" autocomplete="off"></label><label class="fld">Repository<input id="ghRepo" value="' + esc(g.repo) + '" autocapitalize="off" autocomplete="off"></label><label class="fld">File<input id="ghPath" value="' + esc(g.path) + '" autocapitalize="off"></label><label class="fld">Access token<input id="ghToken" type="password" value="' + esc(g.token) + '" autocomplete="off"></label>';
    h += '<button class="btn" data-act="sync">Save and sync now</button><p class="sub" id="syncMsg">' + (S.lastSync ? 'Last synced ' + new Date(S.lastSync).toLocaleString() : 'Not synced yet.') + '</p></div>';
    h += '<div class="card"><h2>Backup</h2><button class="btn ghost" data-act="export">Download a backup</button><label class="btn ghost file">Restore from a backup<input type="file" id="restore" accept=".json,application/json"></label></div>';
    h += '<div class="card"><h2>Start over</h2><button class="lnk danger" data-act="reset">Erase everything on this device</button></div>';
    return h;
  }

  /* ---------- GitHub sync ---------- */
  const b64 = s => btoa(unescape(encodeURIComponent(s))), unb64 = s => decodeURIComponent(escape(atob(s.replace(/\s/g, ''))));
  const payload = st => ({ v: 1, lastDone: st.lastDone, tunes: st.tunes, items: st.items, log: st.log, sessions: st.sessions, gone: st.gone, settings: { minutes: st.settings.minutes, activeTune: st.settings.activeTune, lines: !!st.settings.lines } });
  function merge(a, r) {
    const byId = (x, y) => { const m = new Map(); x.concat(y || []).forEach(e => m.set(e.id, e)); return Array.from(m.values()).sort((p, q) => p.t - q.t); };
    const out = Object.assign({}, a); out.log = byId(a.log, r.log); out.sessions = byId(a.sessions, r.sessions); out.gone = Array.from(new Set(a.gone.concat(r.gone || [])));
    out.items = Object.assign({}, a.items); Object.values(r.items || {}).forEach(it => { const m = out.items[it.id]; if (!m || (it.upd || 0) > (m.upd || 0)) out.items[it.id] = it; });
    out.tunes = Object.assign({}, a.tunes); Object.values(r.tunes || {}).forEach(t => { const m = out.tunes[t.id]; if (!m || (t.upd || 0) > (m.upd || 0)) out.tunes[t.id] = t; });
    out.gone.forEach(id => delete out.tunes[id]);
    out.lastDone = Math.max(a.lastDone || 0, r.lastDone || 0);
    if (!out.settings.activeTune || !out.tunes[out.settings.activeTune]) out.settings.activeTune = (r.settings && out.tunes[r.settings.activeTune]) ? r.settings.activeTune : (Object.keys(out.tunes)[0] || null);
    if (out.current && out.current.n !== out.sessions.length + 1) out.current = null;
    return out;
  }
  async function gh(method, body) {
    const g = S.settings.gh, url = 'https://api.github.com/repos/' + encodeURIComponent(g.owner) + '/' + encodeURIComponent(g.repo) + '/contents/' + g.path.split('/').map(encodeURIComponent).join('/');
    const r = await fetch(url, { method, cache: 'no-store', headers: { Authorization: 'Bearer ' + g.token, Accept: 'application/vnd.github+json' }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 404 && method === 'GET') return null;
    if (!r.ok) throw new Error(r.status === 401 ? 'GitHub rejected the token.' : r.status === 404 ? 'Repository not found, or the token cannot write to it.' : r.status === 409 ? 'The file changed during sync. Try again.' : 'GitHub error ' + r.status + '.');
    return r.json();
  }
  let syncing = false;
  async function sync(quiet) {
    const g = S.settings.gh; if (!g.owner || !g.repo || !g.token) { if (!quiet) { flash = 'Fill in owner, repository and token first.'; render(); } return; }
    if (syncing) return; syncing = true;
    try {
      const cur = await gh('GET'); if (cur && cur.content) S = merge(S, JSON.parse(unb64(cur.content)));
      await gh('PUT', Object.assign({ message: 'Practice data ' + new Date().toISOString(), content: b64(JSON.stringify(payload(S))) }, cur ? { sha: cur.sha } : {}));
      S.lastSync = now(); save(); if (!quiet) flash = 'Synced.'; if (!runId) render();
    } catch (e) { if (!quiet) { flash = 'Sync failed: ' + e.message; render(); } }
    syncing = false;
  }

  /* ---------- events ---------- */
  document.addEventListener('click', e => {
    const t = e.target.closest('button,[data-run],[data-tab-go]'); if (!t) return;
    const d = t.dataset;
    if (d.play != null) return togglePlay(+d.play);
    if (d.tab) return nav(d.tab);
    if (d.tabGo) return nav(d.tabGo);
    if (d.cal != null) { const n = +d.cal; calWeek = n ? new Date(calWeek.getFullYear(), calWeek.getMonth(), calWeek.getDate() + 7 * n) : weekStart(new Date()); if (!n) calSel = dayKey(now()); return render(); }
    if (d.day) { calSel = d.day; return render(); }
    if (d.deltake) { if (confirm('Delete this recording?')) takeOp('readwrite', st => st.delete(d.deltake)).then(fillTakes); return; }
    if (d.run) { runId = d.run; render(); return window.scrollTo(0, 0); }
    if (d.rate) return finishBlock(d.rate);
    if (d.active) { S.settings.activeTune = d.active; if (S.current && !S.current.blocks.some(b => b.done)) S.current = null; save(); return render(); }
    if (d.show) { shown = shown === d.show ? null : d.show; return render(); }
    if (d.del) { if (confirm('Remove this tune and its phrases from your practice?')) { S.gone.push(d.del); delete S.tunes[d.del]; if (S.settings.activeTune === d.del) S.settings.activeTune = Object.keys(S.tunes)[0] || null; S.current = null; save(); render(); } return; }
    const c = S.current, b = c && c.blocks.find(x => x.id === runId);
    switch (d.act) {
      case 'close': runId = null; stopTimer(); return render();
      case 'peek': $('#score').hidden = false; t.remove(); return draw($('#score'), blockInfo(b).abc);
      case 'timer': return toggleTimer();
      case 'rec': return toggleRec();
      case 'listen': return toggleListen();
      case 'keep': return keepTake();
      case 'snooze': { b.snoozed = true; save(); stopTimer(); const n = c.blocks.find(x => !x.done && !x.snoozed); runId = n ? n.id : null; flash = 'Moved to a later lesson.'; return render(); }
      case 'swap': { const pool = b.kind === 'line' ? Object.keys(C.LINES) : allPhraseRefs().filter(r => item(r).seen || r === c.pk.focus); b.ref = pool[(pool.indexOf(b.ref) + 1) % pool.length]; save(); stopTimer(); return render(); }
      case 'skip': c.skipped = dayKey(now()); save(); return render();
      case 'unskip': c.skipped = null; save(); return render();
      case 'finish': return finishSession();
      case 'sync': S.settings.gh = { owner: $('#ghOwner').value.trim(), repo: $('#ghRepo').value.trim(), path: $('#ghPath').value.trim() || 'practice-data.json', token: $('#ghToken').value.trim() }; save(); $('#syncMsg').textContent = 'Syncing…'; return sync(false);
      case 'export': { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(payload(S))], { type: 'application/json' })); a.download = 'bass-practice-backup.json'; a.click(); return; }
      case 'reset': if (confirm('Erase all practice data on this device? Synced data in GitHub is not touched.')) { const g = S.settings.gh; S = fresh(); S.settings.gh = g; Object.keys(C.LINES).forEach(item); save(); render(); } return;
    }
  });
  document.addEventListener('change', e => {
    const t = e.target, d = t.dataset;
    if (d.ptempo != null) return playSetting('playTempo', +t.value);
    if (d.plead != null) return playSetting('playLead', t.checked);
    if (d.pcount != null) return playSetting('playCount', t.checked);
    if (t.id === 'imp' && t.files[0]) return importFile(t.files[0]);
    if (t.id === 'restore' && t.files[0]) { const fr = new FileReader(); fr.onload = () => { try { S = merge(S, JSON.parse(fr.result)); save(); flash = 'Backup restored and merged.'; } catch (x) { flash = 'That file is not a backup from this app.'; } render(); }; return fr.readAsText(t.files[0]); }
    if (t.id === 'optLines') { S.settings.lines = t.checked; if (S.current) { if (!S.current.blocks.some(b => b.done)) S.current.pk = null; buildSession(LEN); } save(); return render(); }
    if (t.id === 'note' && S.current) { S.current.note = t.value; return save(); }
    if (d.tkey) { S.tunes[d.tkey].key = t.value; S.tunes[d.tkey].upd = now(); save(); return render(); }
    if (d.ttempo) { S.tunes[d.ttempo].tempo = Math.max(40, Math.min(400, +t.value || 160)); S.tunes[d.ttempo].upd = now(); return save(); }
    if (d.phr) { const [, tid, i] = d.phr.split(':'), tu = S.tunes[tid]; tu.phr = tu.phr || {}; tu.phr[i] = { on: t.checked }; tu.upd = now(); if (S.current && !S.current.blocks.some(b => b.done)) S.current = null; save(); return render(); }
  });
  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (runId && !($('#score') && $('#score').hidden)) drawRun(blockInfo(S.current.blocks.find(x => x.id === runId))); }, 200); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
  window.__app = { get S() { return S; }, merge, rate, pickRefs, buildSession, item, sessionNo };
  render(); loadCharts(); autoLoad().then(() => sync(true));
})();
