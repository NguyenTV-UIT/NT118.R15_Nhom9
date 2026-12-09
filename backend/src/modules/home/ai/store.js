/**
 * Lưu / lấy vector hồ sơ (bảng profile_embeddings).
 * Vector chỉ tính lại khi nội dung hồ sơ đổi (so text_hash) hoặc đổi model (model_key) -> mỗi hồ sơ gọi AI 1 lần.
 */
const db = require('../../../config/db');
const { buildProfileText, hashText } = require('./profileText');
const { toBuffer, fromBuffer } = require('./vector');

const INTEREST_CACHE_MS = 10 * 60 * 1000;
let interestCache = { at: 0, names: [] };

/** Tên tất cả sở thích trong DB (cache 10 phút). */
async function interestNames() {
  if (Date.now() - interestCache.at < INTEREST_CACHE_MS) return interestCache.names;
  const rows = await db.query('SELECT name FROM interests ORDER BY id');
  interestCache = { at: Date.now(), names: rows.map((r) => r.name) };
  return interestCache.names;
}

/** Đọc phần hồ sơ dùng cho AI. Trả về Map userId -> { text, hash, interestNames: Set } */
async function loadProfiles(userIds) {
  const out = new Map();
  if (!userIds.length) return out;
  const rows = await db.query(
    `SELECT p.user_id, p.bio, p.job_title, p.school, p.relationship_goal, p.smoking, p.drinking, p.exercise, p.education,
            (SELECT GROUP_CONCAT(i.name ORDER BY i.id SEPARATOR '\\n')
               FROM user_interests ui JOIN interests i ON i.id = ui.interest_id
              WHERE ui.user_id = p.user_id) AS interest_names
       FROM profiles p WHERE p.user_id IN (?)`,
    [userIds],
  );
  for (const r of rows) {
    const names = r.interest_names ? String(r.interest_names).split('\n') : [];
    const text = buildProfileText(r, names);
    out.set(Number(r.user_id), { text, hash: text ? hashText(text) : null, interestNames: new Set(names) });
  }
  return out;
}

/**
 * Vector của các user. Thiếu / cũ thì gọi AI tính (tối đa maxNew hồ sơ mỗi lần, theo thứ tự userIds).
 * Trả về { vectors: Map userId -> Float32Array, profiles, stats: { cached, created, pending, empty } }
 */
async function getVectors(userIds, provider, { maxNew = 100, signal } = {}) {
  const ids = [...new Set(userIds.map(Number))];
  const profiles = await loadProfiles(ids);
  const vectors = new Map();
  const stats = { cached: 0, created: 0, pending: 0, empty: 0 };
  if (!ids.length) return { vectors, profiles, stats };

  const stored = await db.query(
    'SELECT user_id, text_hash, vector FROM profile_embeddings WHERE model_key = ? AND user_id IN (?)',
    [provider.modelKey, ids],
  );
  const byId = new Map(stored.map((r) => [Number(r.user_id), r]));

  const todo = [];
  for (const id of ids) {
    const p = profiles.get(id);
    if (!p?.text) {
      stats.empty++;
      continue;
    }
    const row = byId.get(id);
    const vec = row && row.text_hash === p.hash ? fromBuffer(row.vector) : null;
    if (vec) {
      vectors.set(id, vec);
      stats.cached++;
    } else if (todo.length < maxNew) {
      todo.push(id);
    } else {
      stats.pending++; // để lần sau (hoặc chạy npm run ai:embed)
    }
  }

  if (todo.length) {
    const created = await provider.embed(
      todo.map((id) => profiles.get(id).text),
      signal,
    );
    const values = todo.map((id, i) => [id, provider.modelKey, profiles.get(id).hash, created[i].length, toBuffer(created[i])]);
    await db.query(
      `INSERT INTO profile_embeddings (user_id, model_key, text_hash, dims, vector) VALUES ?
       ON DUPLICATE KEY UPDATE model_key = VALUES(model_key), text_hash = VALUES(text_hash),
                               dims = VALUES(dims), vector = VALUES(vector), updated_at = UTC_TIMESTAMP()`,
      [values],
    );
    todo.forEach((id, i) => vectors.set(id, created[i]));
    stats.created = todo.length;
  }
  return { vectors, profiles, stats };
}

/** Những người user đã like gần đây (để học "gu" theo nội dung hồ sơ). */
async function likedUserIds(userId, limit = 50) {
  const rows = await db.query(
    `SELECT swiped_id FROM swipes WHERE swiper_id = ? AND action IN ('like','superlike')
      ORDER BY created_at DESC LIMIT ?`,
    [userId, limit],
  );
  return rows.map((r) => Number(r.swiped_id));
}

module.exports = { interestNames, loadProfiles, getVectors, likedUserIds };
