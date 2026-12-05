/* Runs the dashboard numbers (stats-core.mjs stats()) on a separate thread with its own
 * read-only database connection. The queries can take seconds on a large history; on the main
 * thread they would freeze page loads, logins and image generation for everyone meanwhile.
 *
 *   const runner = createStatsRunner(dbFile);   // dbFile ':memory:' -> runs inline (tests)
 *   const data = await runner.run(range, tzOffsetHours);
 */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { stats } from './stats-core.mjs';

const TIMEOUT_MS = 120e3;

if (!isMainThread && workerData && workerData.statsFile) {
  const { DatabaseSync } = await import('node:sqlite');
  const raw = new DatabaseSync(workerData.statsFile, { readOnly: true });
  const db = {
    all: (sql, ...a) => raw.prepare(sql).all(...a),
    get: (sql, ...a) => raw.prepare(sql).get(...a),
  };
  parentPort.on('message', ({ id, range, tz }) => {
    try {
      parentPort.postMessage({ id, result: stats(db, range, tz) });
    } catch (e) {
      parentPort.postMessage({ id, error: String((e && e.message) || e) });
    }
  });
}

export function createStatsRunner(file, inlineDb) {
  if (file === ':memory:') {
    // An in-memory database cannot be opened from another thread: run on this thread (tests only).
    return { run: async (range, tz) => stats(inlineDb, range, tz), close() {} };
  }
  let worker = null;
  let nextId = 1;
  const pending = new Map(); // id -> { ok, fail, timer }

  function failAll(err) {
    for (const p of pending.values()) { clearTimeout(p.timer); p.fail(err); }
    pending.clear();
  }
  function start() {
    const w = new Worker(new URL(import.meta.url), { workerData: { statsFile: file } });
    worker = w;
    w.unref();
    w.on('message', ({ id, result, error }) => {
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      clearTimeout(p.timer);
      if (error) p.fail(new Error(error)); else p.ok(result);
    });
    // Only react if this is still the current worker: a newer one may already have been started.
    const gone = (err) => {
      if (worker !== w) return;
      worker = null;
      failAll(err);
    };
    w.on('error', (e) => { console.error('[stats-worker] ' + (e && e.stack ? e.stack : e)); gone(e); });
    w.on('exit', () => gone(new Error('stats worker stopped')));
  }

  return {
    run(range, tz) {
      if (!worker) start();
      return new Promise((ok, fail) => {
        const id = nextId++;
        const timer = setTimeout(() => {
          // Stuck: stop the worker (a new one starts with the next request).
          pending.delete(id);
          fail(new Error('stats timeout'));
          if (worker) worker.terminate();
        }, TIMEOUT_MS);
        pending.set(id, { ok, fail, timer });
        worker.postMessage({ id, range, tz });
      });
    },
    close() { if (worker) worker.terminate(); },
  };
}
