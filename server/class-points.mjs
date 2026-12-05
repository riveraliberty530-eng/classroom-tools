/* Class Points cloud copy (Pro, opt-in). The teacher turns sync on in tools/class-points.html;
 * the page then keeps one copy of its data (class lists + points) on the server, so it follows the
 * teacher to another computer. The data contains students' names, so it is only stored when the
 * teacher chooses to, and it is deleted when they turn sync off or delete their account.
 *
 *   GET  /api/points          { data, version, updatedAt }   (any logged-in member, so a member
 *                                                             whose Pro ended can still get it back)
 *   POST /api/points          { data, baseVersion }  -> { version, updatedAt }   (Pro)
 *                             409 { error, data, version, updatedAt } when the cloud copy changed
 *                             since baseVersion (another computer saved first)
 *   POST /api/points/delete   {}  removes the cloud copy (any logged-in member)
 */
import { createLimiter } from './rate-limit.mjs';

export const MAX_POINTS_BODY = 2 * 1024 * 1024; // a big class with a full year of history is ~300 KB
const NO_STORE = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };

class Fail extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Shape check only: the page owns the format. Must look like the page's own export. */
function validData(d) {
  return !!d && typeof d === 'object' && !Array.isArray(d) &&
    !!d.points && typeof d.points === 'object' && !!d.points.classes && typeof d.points.classes === 'object' &&
    (d.rosters == null || (typeof d.rosters === 'object' && Array.isArray(d.rosters.classes)));
}

export function createClassPoints({ db, currentUser, isPro, readBody, send }) {
  // Saves come from a 2-second debounce in the page, so 40 a minute is far above normal use.
  const writeLimit = createLimiter({ max: 40, windowMs: 60e3 });

  function json(res, status, obj) {
    send(res, status, JSON.stringify(obj), { ...NO_STORE, 'content-type': 'application/json; charset=utf-8' });
  }
  async function body(req) {
    // JSON only: another website cannot send JSON with our cookie without a CORS preflight.
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new Fail(415, '请求格式不对');
    let b;
    try {
      b = JSON.parse(await readBody(req, MAX_POINTS_BODY));
    } catch (e) {
      throw new Fail(413, '数据太大或格式不对。请先导出备份，再清理不用的班级。');
    }
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Fail(400, '请求内容不对');
    return b;
  }
  function row(userId) {
    return db.get('SELECT data, version, updated_at AS updatedAt FROM class_points WHERE user_id = ?', userId);
  }
  function current(userId) {
    const r = row(userId);
    return r ? { data: JSON.parse(r.data), version: r.version, updatedAt: r.updatedAt } : { data: null, version: 0, updatedAt: null };
  }

  async function handle(req, res, url) {
    const path = url.pathname;
    try {
      const user = currentUser(req);
      if (!user) throw new Fail(401, '请先登录 · Please log in');

      if (path === '/api/points' && req.method === 'GET') return json(res, 200, current(user.id));

      if (path === '/api/points' && req.method === 'POST') {
        if (!isPro(user)) throw new Fail(403, '云同步只对 Pro 会员开放。你的数据仍然保存在这台电脑的浏览器里。');
        if (!writeLimit.take('u' + user.id)) throw new Fail(429, '保存太频繁，请稍后再试。');
        const b = await body(req);
        if (!validData(b.data)) throw new Fail(400, '数据格式不对');
        const base = Number.isInteger(b.baseVersion) ? b.baseVersion : -1;
        let result = null;
        db.transaction(() => {
          const r = row(user.id);
          const version = r ? r.version : 0;
          if (base !== version) return; // someone else saved first: conflict
          const now = Date.now();
          db.run('INSERT INTO class_points (user_id, data, version, updated_at) VALUES (?, ?, ?, ?) ' +
            'ON CONFLICT (user_id) DO UPDATE SET data = excluded.data, version = excluded.version, updated_at = excluded.updated_at',
            user.id, JSON.stringify(b.data), version + 1, now);
          result = { version: version + 1, updatedAt: now };
        });
        if (!result) return json(res, 409, { error: '另一台电脑已经更新了云端数据', ...current(user.id) });
        return json(res, 200, result);
      }

      if (path === '/api/points/delete' && req.method === 'POST') {
        await body(req);
        db.run('DELETE FROM class_points WHERE user_id = ?', user.id);
        return json(res, 200, { ok: true });
      }
      throw new Fail(404, 'Not found');
    } catch (e) {
      if (e instanceof Fail) return json(res, e.status, { error: e.message });
      console.error('[points] ' + (e && e.stack ? e.stack : e));
      return json(res, 500, { error: '服务器出错，请稍后再试' });
    }
  }
  return handle;
}
