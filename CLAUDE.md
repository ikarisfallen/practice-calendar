# Bass practice app (practice-calendar)

A single-page web app that gives David a short daily practice session for walking bass lines and solos,
built from the bebop head he is currently learning. It was started in a Claude chat on 29-30 November 2026
and handed over here. This file is the handoff.

## Layout

- `index.html` - the built app (generated; do not edit by hand). Everything is inlined, including abcjs.
- `src/core.js` - music engine: pitches and keys, MusicXML import, cell selection, generated chord-tone,
  arpeggio, root, guide-tone and walking lines, chord chart, scale, rhythm-only view, ABC output. No DOM use apart from a parsed XML document passed in.
- `src/app.js` - the app: state in localStorage (`bassPractice.v1`), session builder, practice-day scheduling,
  views (Calendar, Today, Tunes, Progress, Settings), recordings in IndexedDB, GitHub sync.
- `src/audio.js` - backing track (`window.Backing`): drum loop, piano comping, optional lead. Plain Web Audio,
  ported from David's song practice app (`../song-practice`). Piano (Salamander) and lead (electric guitar)
  samples are fetched from the same CDNs that app uses, so they need a connection; the drum loops are local.
- `drums/` - the four 4/4 drum loops (80, 100, 120, 180 bpm) copied from the song practice app.
- `src/listen.js` - records a take and turns it into one note per beat (see "Record and analyse").
- `src/index.tpl.html` - page shell and all CSS. `build.js` inlines abcjs, core.js, audio.js, listen.js and app.js into it.
- `charts/charts.json` - chord changes of 58 other tunes for the Sight-walking block, built by `tools/charts.js`.
- `test/build.test.js` - checks the line-building generator; `npm test` runs it after the engine test.
- `heads/` - David's own MusicXML transcriptions. Files listed in `heads/index.json` are imported on first launch.
- `sw.js`, `manifest.json`, `icon.svg` - static files for installing the app when it is hosted over https.
- `start-server.bat` - serves the folder at http://localhost:8642 (needs Python).

## Build, run, test

    npm install        # once: abcjs (runtime, inlined) and jsdom (tests only)
    node build.js      # writes index.html
    npm run serve      # or double-click start-server.bat, then open http://localhost:8642
    npm test           # runs the music engine against heads/Yardbird_Suite.musicxml in four keys

Browser data lives per origin and per browser, so localhost:8642 in one browser does not share data with another.

## The lesson as of 3 December 2026 (read this first)

David changed the goal on 3 December 2026: learn heads and improve walking bass lines. Soloing is dropped; he
expects it to follow. His stated problem is that he walks 1 3 5 7 or 1 5 3 1 and drops back to the root at every
chord. He wants to walk up and down with chromatic notes on beats 2 and 4, manage keys such as B, Gb and E, and
see a set of chords and know where to go next from wherever he is. The research behind the redesign is in
`reports/Walking bass line construction.md` (not committed; `reports/` and `research_notes/` are git-ignored).

One lesson is 60 minutes (`PLAN` in app.js; raise `PV` when the minutes change):

| Block (kind) | Min | What it is |
|---|---|---|
| Scales (`scale`) | 5 | Warm-up in the key of the day: its major scale, three ways |
| Head (`head`) | 10 | The 4-bar phrase, six stages, by ear first. Its rating still does all the scheduling. |
| Bassline study (`walk`) | 9 | The transcribed line on the same 4 bars, with a mark over the last note of each chord showing how the next chord is reached |
| Line building (`build`) | 12 | One rule, shown on a ii-V-I-VI loop in the key of the day and on the tune's 4 bars |
| Head review (`head`, pass 2) | 4 | As before |
| Walk the form (`play`) | 10 | The whole form from the first lesson, walking only, recorded, four listen-back questions |
| Sight-walking (`sight`) | 8 | The chord chart of a tune he is not working on |
| Review note | 2 | As before |

- Cell, Chord tones and Solo are no longer in the plan. Their code and names remain so old log entries still display.
- Key of the day: `KEYDAY` in app.js, picked by lesson number and weighted to B, Gb, E, Db and A.
- Line building rules (`RULES`): nearest target; keep going up; keep going down; chromatic on 2 and 4; start on
  the third, fifth or seventh; tritone substitute on the V. Item `lb` holds the rule; Easy moves to the next and
  it wraps round. David was asked whether rules should advance on Easy or every lesson and did not answer; Easy
  was my choice.
- `buildLine` in core.js writes the examples: chord tones on beats 1 and 3, the last beat of every chord a half
  step from the next note, targets chosen from the root, third and fifth of the next chord. `test/build.test.js`
  checks this in all twelve keys.
- `annotate` marks arrivals: ½ half step, W whole step, V from the fifth, = repeated, with an arrow for direction.
- Walk the form covers the whole tune from lesson one. This reverses the 2 December rule that the play-through
  waits for learned bars; David agreed because reading changes is the skill. The weekly Full run still waits
  until every phrase has been practiced, and no longer includes a solo chorus.
- Sight-walking charts are `charts/charts.json`: chords only, no melodies, extracted from the lead sheets in
  `../song-practice/songs` by `tools/charts.js` (`npm run charts`). 58 tunes; 3/4 tunes and files with uneven
  bars are skipped. The chart is picked by lesson number and is never a tune David has imported.
- A tune with no transcribed bassline has no Bassline study block; its minutes go to Line building.
- Scott LaFaro: David supplied Rowan Clark's 2014 thesis, which shows LaFaro mostly did not walk in the Bill
  Evans Trio. David will study LaFaro another time; it is not part of this plan.

Record and analyse (first version, 3 December 2026):

- David asked for something that records his walking and gives feedback, modelled on the recording workflow of
  his rhythm practice app. It lives in this app because the chart, tempo and beat grid are already known here.
- `src/listen.js` (`window.Listen`): the detection functions (spectral-flux onsets with backtracking, YIN pitch,
  note ends) are copied unchanged from `../rhythm-practice/js/analysis.js` by `tools/make-listen.js`. Capture uses
  the backing track's own AudioContext, so samples and beats share a clock.
- The Walk the form and Sight-walking blocks have a "Record and analyse" button: one bar of count-in, then the
  backing track; on stop the take is shown as notation, one note per beat, with degrees and the same arrival
  marks as the transcribed line, plus four plain counts (roots on beat 1, half-step arrivals, timing spread,
  pitch centre). It is deliberately a mirror, not a score.
- Known limits: the delay between playing and being heard is not measured, so the take is shifted onto the beat
  as a whole and it cannot say ahead or behind, only how even; anything off the beat is ignored; pitch below
  about 38 Hz (a five-string's low B) is not detected; speech processing is switched off on the microphone.
- `test/listen.test.js` runs the whole path on a synthetic plucked bass. Nobody has tried it with a real bass or
  a real microphone yet; David had not said whether he plays upright or electric, or what input he would use.
- Next steps if the transcription proves accurate: latency calibration as in the rhythm app, note length,
  detecting 1-3-5-7 bars and repeated bars, and where the form was lost.

Everything from here to "Decisions David has made" describes earlier versions of the lesson and is kept as history.

## How a session works

Every session is 60 minutes; David removed the length picker on 1 December 2026, so mentions of 40, 25 and
15 minute sessions further down are history. Blocks, all built from the 4-bar phrase
in focus: Scales (the scale of the phrase's longest chord; called "Sound and time" until 1 December 2026), Head (six stages: sing with record, slow, at
tempo, a fourth up, random key, vary it), Cell, Chord tones, Walking, review passes of Head and Walking, Solo
(head rhythm with free notes, record a take), then a written review note. Every seventh session adds a
recorded Full run. Only the Head rating (hard / okay / easy) schedules the phrase and advances its stage.

Added on 30 November 2026 after reading what Janek Gwizdala, Cole Davis and Christian McBride say about practice:

- Walking has four stages of its own per phrase (items `wk:<ref>`): chord tones 1-3-5-7 in order, the same
  reordered, the written line with half-step approaches, then your own line with the notation hidden. Rating
  the first Walking pass Easy moves it on a stage; it never schedules anything. The prompt carries three
  checks: is it clear, am I repeating myself, does each bar lead into the next.
- Head stage 1 shows a roots line to play while singing the melody over the backing track.
- The 60-minute session gives Walking 12 minutes and Solo 10. Its Solo block has three steps: thin out the
  walking line, thirds and sevenths, then the head's rhythm with free notes. Shorter sessions keep the
  single-step Solo.
- The 60-minute session ends with a Play-through: a chord chart of the whole form with the backing track
  (the lead plays the head). The weekly Full run shows the same chart and replaces the Play-through that day.

The Scales block (formerly "Sound and time"), reworked on 1 December 2026 (`scaleSet` in core.js):

- Still one scale per phrase, from its longest chord: major, Mixolydian, Dorian, Locrian or whole-half diminished.
  Scale only, no arpeggio.
- Block length: 8 minutes with four ways in the 60-minute session, 6 minutes with three ways (one rotating
  pattern) in the 40-minute session, about two minutes a way. The time came from Chord tones (now 4 minutes in
  both) and, at 60, from Cell (5). Totals are exactly 60 and 40. The 25 and 15 minute sessions have no Scales block.
- The ways, each written ascending then descending inside one octave: "Up and down" and
  "Chromatic (Barry Harris)" every time, plus two that rotate from thirds, groups of four, fourths and groups
  of three.
- Chromatic (Barry Harris), from the exercise sheet David supplied: scale notes on the beats; a whole step is
  filled with the chromatic note between (sharps going up, flats coming down); a half step goes to the scale
  note above the upper of the two and comes back (E G F, C D B). It starts one scale degree higher each time
  the block is played, dropping an octave when the line would run too high.
- The feel rotates each time the block is played: swung, straight, swung with off-beat accents. On straight
  days the player's lead plays even eighths.
- After the block has been rated Easy twice for a phrase (item `sc:<ref>`), the scale switches to its eight-note
  version: major sixth diminished (Barry Harris) for major chords, dominant bebop for dominant chords, Dorian
  bebop for m7, minor sixth diminished for m and m6. Locrian and diminished have no eight-note version here.

Walking from a transcribed bassline, added on 1 December 2026:

- David would rather learn real basslines than generated ones. A MusicXML file whose title contains "bassline" is
  attached to the tune whose name its title starts with (`tune.bass`: title, player from the subtitle, bars). It
  goes in `heads/` and `heads/index.json` after the head, or through the Import button.
- `heads/Yardbird_Suite_RedMitchell_Bassline.musicxml` is Red Mitchell on Yardbird Suite: 128 bars, four choruses.
- When a tune has a bassline, the Walking block teaches it in the same four bars as the head phrase, always in
  the home key. Stages (still `wk:<ref>`, Easy moves on): 1 slowly while reading, 2 with the backing
  track up to tempo, 3 along with the recording, 4 your own line keeping his beat-1 notes. The transcription
  is always visible: David does not learn basslines by ear, because old recordings are too unclear to hear
  the bass, but he does want to be nudged to play along with the record. After stage 4 the next chorus of the same bars
  starts at stage 1 (`ch` on the item).
- The Walking review pass joins the phrase to the learned phrases before it, up to 16 bars. The 60-minute Solo
  block thins out the transcribed line instead of a generated one.
- Tunes without a bassline, and the Paul Chambers lines, keep the generated four stages described above.

Play-through follows what has been learned (2 December 2026, `learned` and `wantPlay` in app.js):

- David does not want to be asked to play the whole form before the whole form has been practiced.
- "Learned" means the bars from the top up to the first phrase whose Head has never been rated; phrases switched
  off on the Tunes tab do not hold it back.
- Under 8 learned bars there is no Play-through, and its 5 minutes go to Head (+2) and Walking (+3). From 8 bars
  it covers "bars 1 to N" and grows; it says "whole form" only when every phrase has been practiced.
- The weekly Full run also waits until the whole form has been practiced.

Block times as of 2 December 2026 (these replace the minutes quoted in the older sections above):

- Scales 8, Head 6, Cell 8, Chord tones 4, Walking 5, Head review 3, Walking review 5, Solo 14, Play-through 5,
  review note 2. David found 12 to 15 minutes too long for four bars of bassline and wanted the time in Solo. Cell has seven keys to get through, so it took 3 more minutes from Walking.
- With no Play-through yet, its 5 minutes go to Head (8) and Solo (17).
- `PV` in app.js is the plan version: raise it whenever these minutes change so an open lesson is rebuilt.
- The Solo block's thirds and sevenths are always quarter notes, 3 7 3 7 through a four-beat chord and 3 7
  through a two-beat chord. David asked for this as the Cole Davis approach, in place of half notes.

## Decisions David has made (keep these)

- Scheduling counts practice days, not calendar days. Skipping a day never marks anything missed; the same
  session waits. After 7 or more days away the next session is review only. At most one new phrase at a time,
  introduced when every seen phrase has been rated okay or easy twice.
- The calendar is the home screen. Progress is shown without streaks.
- The app calls one full pass through the plan a "Lesson" (decided 2 December 2026), because a pass can take
  more than one day. It stays open until Finish lesson is pressed and shows "started yesterday" or "started N
  days ago" from its first rated block. In the code and in this file it is still a "session" (`S.sessions`,
  `buildSession`, and so on); only the wording on screen changed.
- The calendar is a week view: seven day columns (Sunday first), each stacking the blocks practiced that day.
  Every category has its own colour and icon (`ICON` in app.js, `.k-<kind>` colours in the stylesheet), used
  in the week view, the Today block list, the block screen and the day detail. Below 600px wide the columns
  show icons only, with a legend underneath.
- Sessions use only the head being learned. The two Paul Chambers lines from his Freight Trane transcription
  are built in but off by default (Settings, Extra material).
- Cell block: a gesture bounded by silence (starts after a rest or the phrase start, ends on a rest or a note
  held a half note or longer). Prefer exactly five notes, then four or six; from longer runs take the first
  or last five. Shown in the home key plus six transpositions: fourth up, fifth up, tritone every time, with
  half step, whole step and third alternating direction and quality so all 12 keys are reached in four passes.
- Notation never uses a key signature. Every accidental is written beside its note. Scale degrees go under notes.
- Head melodies are never written into the source code. They come only from David's own MusicXML files, through
  the `heads/` folder or the Import button on the Tunes tab. If this repo is made public, `heads/` is public too.
- Every score snippet has a small player at its top right corner: play button, tempo picker (only 80, 100, 120
  and 180, the tempos the drum loops were recorded at; default 80) and "Play lead" and "Count-in" checkboxes, both off by default. The snippet loops until play is clicked
  again; the count-in, when on, is one bar of clicks before the first pass. These choices are remembered on the device and are not synced.
- On a block screen the timer sits at the top and stays pinned there while scrolling. While it runs the app
  holds a screen wake lock so the phone does not sleep (https only; the request is refused in the desktop
  app's browser pane, so this has only been checked as far as "the request is made").
- Sync design: one JSON file in a private GitHub repo through the contents API, token stored on the device only.
  Recordings stay on the device that made them.

## What has and has not been tested

Tested in headless Chrome at phone and desktop sizes: import, sessions of all three lengths, ratings and
scheduling, calendar, progress, recordings with a simulated microphone, sync merge against a simulated GitHub.
The backing track was checked in the browser by inspecting what gets scheduled (count-in, loop rate, piano and
lead timing); nobody has listened to it yet.
Not yet tested: sync against the real GitHub API, a real phone, a real microphone, start-server.bat beyond
David running it once successfully.

## Not built yet

Metronome, links into David's slowdowner app for play-along, pulling stock lines out of transcriptions
automatically.

## Hosting

Published on 30 November 2026 as the public repository `ikarisfallen/practice-calendar`, served by GitHub Pages
from the root of `main` at https://ikarisfallen.github.io/practice-calendar/. Pushing to `main` redeploys in
about a minute. `index.html` is generated but committed, because Pages serves it: run `node build.js` before
committing any change under `src/`. To get a new head onto David's phone, put the MusicXML file in `heads/`,
add its filename to `heads/index.json`, commit and push. The Import button on the Tunes tab only stores a tune
in that one browser.

## Research the design leans on

Player advice (mostly from free previews, course outlines and interviews; the detailed lessons are paywalled):
walking before soloing and 1-3-5-7 as the basis of a line (Cole Davis, crediting Ron Carter), small pieces
revisited for longer than seems necessary (Janek Gwizdala), by ear and feel first, and playing time with no
stops (Christian McBride).

Short rotating blocks and spaced review (interleaving and distributed practice studies), self-evaluation and
aural imitation as the best predictors of improvisation achievement (May 2003), recurring four-interval
patterns in Charlie Parker solos (Norgaard 2014), which is why cells are about five notes with rhythm attached.
The evidence is correlational; treat it as well-founded bets.
