/**
 * clipboard-watcher.js bench — v1.0.6.
 *
 * The bug (found in a real 2026-08-30 log, not by reading code): start()
 * reset `lastHash` to '', so the first poll after starting the watcher
 * always emitted whatever was ALREADY in the clipboard. The log shows the
 * same stale text — Tuhua's own debug logs, straight from the "Copiar logs"
 * button — translated three times in three minutes, each time exactly one
 * polling interval after `[Clipboard] Status: watching`.
 *
 * Runs the REAL ClipboardWatcher with a fake clipboard reader injected
 * (options.readClipboard), driving `_tick()` by hand instead of sleeping on
 * timers — so these checks are deterministic and need no Electron.
 *
 *   node scripts/test-clipboard-watcher.js
 *   node scripts/test-clipboard-watcher.js --quiet
 */
const path = require('path');
const ClipboardWatcher = require(path.join('..', 'src', 'services', 'clipboard-watcher.js'));

const { makeCheckRegistry, run } = require('./lib/bench.js');
const { check, CHECKS } = makeCheckRegistry();

/**
 * A watcher whose clipboard is a variable this file controls, with every
 * emitted line recorded. `poll(n)` stands in for n timer ticks.
 */
function fakeWatcher(initialClipboard = '') {
  let clipboardText = initialClipboard;
  const watcher = new ClipboardWatcher({ readClipboard: () => clipboardText });
  const emitted = [];
  watcher.on('text', (t) => emitted.push(t));
  return {
    watcher,
    emitted,
    copy: (t) => { clipboardText = t; },
    poll: async (n = 1) => { for (let i = 0; i < n; i++) await watcher._tick(); },
    // start() installs a real setInterval; stop it so the process can exit.
    startAndDisarm: async () => { watcher.start(); clearInterval(watcher.timer); watcher.timer = null; await watcher._seeding; }
  };
}

check('the-reported-bug-starting-does-not-translate-what-was-already-copied', async () => {
  const w = fakeWatcher("Tuhua's own debug log, copied with the Logs button");
  await w.startAndDisarm();
  await w.poll(3);
  return { pass: w.emitted.length === 0, actual: { emitted: w.emitted.length, first: w.emitted[0] } };
}, 'session log 2026-08-30 00:35:37 / 00:38:18 / 00:38:51 — three identical re-translations of stale clipboard content, one polling interval after each "watching".');

check('a-genuinely-new-copy-after-start-is-still-emitted', async () => {
  const w = fakeWatcher('old text nobody wants translated again');
  await w.startAndDisarm();
  await w.poll();
  w.copy('新しい行');
  await w.poll();
  return { pass: w.emitted.length === 1 && w.emitted[0] === '新しい行', actual: w.emitted };
}, 'The whole point of the watcher — seeding must silence the stale line only, never the next real one.');

check('toggling-pause-play-does-not-re-translate-the-last-line', async () => {
  const w = fakeWatcher('');
  await w.startAndDisarm();
  w.copy('Valessa: Yeah, something else is going on here.');
  await w.poll();
  w.watcher.stop();
  await w.startAndDisarm(); // the ▶/⏸ button: stop() + start()
  await w.poll(3);
  return { pass: w.emitted.length === 1, actual: w.emitted };
}, 'Pause/resume is the most common way a user hits this — the line is still sitting in the clipboard when the watcher comes back.');

check('changing-the-polling-interval-does-not-re-translate', async () => {
  const w = fakeWatcher('');
  await w.startAndDisarm();
  w.copy('Ulric: Join the club.');
  await w.poll();
  w.watcher.setInterval(1000); // internally stop() + start()
  clearInterval(w.watcher.timer);
  w.watcher.timer = null;
  await w.poll(3);
  return { pass: w.emitted.length === 1, actual: { emitted: w.emitted, interval: w.watcher.interval } };
}, 'setInterval() restarts the watcher, so before the fix a settings change re-translated the current line as a side effect.');

check('repeated-polls-with-an-unchanged-clipboard-emit-once', async () => {
  const w = fakeWatcher('');
  await w.startAndDisarm();
  w.copy('same line');
  await w.poll(5);
  return { pass: w.emitted.length === 1, actual: w.emitted };
}, 'Pre-existing dedup behavior — pinned here so the seeding change can never be "fixed" by weakening it.');

check('the-same-text-copied-again-later-is-emitted-again', async () => {
  const w = fakeWatcher('');
  await w.startAndDisarm();
  w.copy('line A');
  await w.poll();
  w.copy('line B');
  await w.poll();
  w.copy('line A');
  await w.poll();
  return { pass: w.emitted.join('|') === 'line A|line B|line A', actual: w.emitted };
}, 'Dedup is against the PREVIOUS text only, not a history — a game repeating a line must still translate it.');

check('a-clipboard-that-throws-on-start-falls-back-to-the-old-behavior', async () => {
  const watcher = new ClipboardWatcher({ readClipboard: () => { throw new Error('clipboard busy'); } });
  const emitted = [];
  watcher.on('text', (t) => emitted.push(t));
  watcher.start();
  clearInterval(watcher.timer);
  watcher.timer = null;
  await watcher._seeding;
  const seededEmpty = watcher.lastHash === '';
  await watcher._tick(); // still throwing — must be swallowed, not crash the timer
  return { pass: seededEmpty && emitted.length === 0, actual: { lastHash: watcher.lastHash, emitted } };
}, 'Windows clipboards are lockable by other processes: an unreadable clipboard must degrade to the pre-fix behavior, never throw out of start().');

check('an-empty-clipboard-at-start-is-seeded-as-empty-and-the-first-copy-still-fires', async () => {
  const w = fakeWatcher('');
  await w.startAndDisarm();
  await w.poll(2);
  w.copy('first real line');
  await w.poll();
  return { pass: w.emitted.length === 1 && w.emitted[0] === 'first real line', actual: w.emitted };
});

check('copying-tuhuas-own-logs-does-not-translate-them', async () => {
  const logDump = '[2026-08-30 00:29:14.484] [info] [WindowManager] Hiding output overlay\n[info] [Pipeline] updateSettings';
  const w = fakeWatcher('');
  await w.startAndDisarm();
  w.watcher.ignoreNext(logDump);   // ipc-handlers.js's get-debug-logs does this
  w.copy(logDump);                 // …and then the renderer writes it
  await w.poll(3);
  return { pass: w.emitted.length === 0, actual: w.emitted };
}, 'The "Copiar logs" button is the bug-report path — it must not feed the log file back into the translator, nor into the context window / TM / history.');

check('the-ignore-slot-is-one-shot-and-does-not-swallow-the-next-real-line', async () => {
  const w = fakeWatcher('');
  await w.startAndDisarm();
  w.watcher.ignoreNext('log dump text');
  w.copy('log dump text');
  await w.poll();
  w.copy('Ulric: Join the club.');
  await w.poll();
  return { pass: w.emitted.length === 1 && w.emitted[0] === 'Ulric: Join the club.', actual: w.emitted };
});

check('an-ignored-write-still-counts-as-seen-for-deduplication', async () => {
  const w = fakeWatcher('');
  await w.startAndDisarm();
  w.watcher.ignoreNext('log dump text');
  w.copy('log dump text');
  await w.poll(4); // several ticks with the dump still sitting in the clipboard
  return { pass: w.emitted.length === 0 && w.watcher.lastText === 'log dump text', actual: { emitted: w.emitted, lastText: w.watcher.lastText } };
}, 'Absorbing must update lastHash, not just skip once — otherwise the very next tick sees "new" text and translates the dump anyway.');

check('a-game-line-arriving-before-the-copy-is-still-translated', async () => {
  const w = fakeWatcher('');
  await w.startAndDisarm();
  w.watcher.ignoreNext('log dump text');
  w.copy('Valessa: something else is going on here.');
  await w.poll();
  w.copy('log dump text');
  await w.poll();
  return { pass: w.emitted.length === 1 && w.emitted[0].startsWith('Valessa'), actual: w.emitted };
}, 'The slot matches on content, not on "the next thing that happens" — a pending ignore must never blank out real dialogue.');

check('status-events-still-fire-on-start-and-stop', async () => {
  const w = fakeWatcher('anything');
  const statuses = [];
  w.watcher.on('status', (s) => statuses.push(s));
  await w.startAndDisarm();
  w.watcher.stop();
  return { pass: statuses.join('|') === 'watching|stopped', actual: statuses };
}, 'src/main/index.js maps these straight onto the connection badge — seeding must not have moved or swallowed them.');

// ─── Electron 44+: readText() devuelve una Promise (v1.0.18) ─────────────
function asyncWatcher(initial = '') {
  let text = initial;
  let gate = null;
  let reads = 0;
  const watcher = new ClipboardWatcher({
    readClipboard: async () => { reads++; const seen = text; if (gate) await gate.promise; return seen; }
  });
  const emitted = [];
  watcher.on('text', (t) => emitted.push(t));
  return {
    watcher, emitted,
    reads: () => reads,
    copy: (t) => { text = t; },
    hold: () => { let release; const promise = new Promise((r) => { release = r; }); gate = { promise }; return () => { gate = null; release(); }; },
    start: () => { watcher.start(); clearInterval(watcher.timer); watcher.timer = null; }
  };
}

check('an-async-clipboard-emits-the-text-not-a-promise', async () => {
  const w = asyncWatcher('old');
  w.start();
  await w.watcher._tick();
  w.copy('新しい行');
  await w.watcher._tick();
  return { pass: w.emitted.length === 1 && w.emitted[0] === '新しい行', actual: w.emitted };
}, 'Sin await, `text` es una Promise: .length es undefined y el portapapeles deja de traducir sin un solo error.');

check('a-tick-that-runs-before-the-seed-finishes-does-not-translate-the-stale-line', async () => {
  const w = asyncWatcher('stale line');
  const release = w.hold();
  w.start();                       // la siembra queda esperando
  const tick = w.watcher._tick();  // el intervalo dispara antes de que termine
  release();
  await tick;
  return { pass: w.emitted.length === 0, actual: w.emitted };
}, 'La siembra asíncrona no puede reabrir el bug de v1.0.6.');

check('a-read-in-flight-when-stopped-emits-nothing', async () => {
  const w = asyncWatcher('');
  w.start();
  await w.watcher._seeding;
  w.copy('line read while pausing');
  const release = w.hold();
  const tick = w.watcher._tick();
  w.watcher.stop();                // ⏸ mientras el sistema aún no respondió
  release();
  await tick;
  return { pass: w.emitted.length === 0, actual: w.emitted };
}, 'Pausado es pausado: antes la lectura era síncrona y no existía esta ventana.');

check('overlapping-ticks-emit-the-same-copy-only-once', async () => {
  const w = asyncWatcher('');
  w.start();
  await w.watcher._seeding;
  w.copy('one line');
  const before = w.reads();
  const release = w.hold();
  const a = w.watcher._tick();
  const b = w.watcher._tick();
  const c = w.watcher._tick();
  await new Promise((r) => setImmediate(r));
  const inFlight = w.reads() - before;
  release();
  await Promise.all([a, b, c]);
  return { pass: inFlight === 1 && w.emitted.length === 1, actual: { inFlight, emitted: w.emitted } };
}, 'Un portapapeles lento (bloqueado por otro proceso) no puede acumular lecturas en paralelo.');

run('clipboard-watcher.js bench', CHECKS);
