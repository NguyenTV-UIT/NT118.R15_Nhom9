/**
 * GỢI Ý BẰNG AI (LLM) - CHẠY SONG SONG VỚI THUẬT TOÁN GỐC
 *
 * Người dùng bật "Gợi ý bằng AI" ở màn Bộ lọc -> GET /api/home/search?...&ai=true[&aiQuery=...]
 *
 *   1. SQL lọc ứng viên theo các tiêu chí đã chọn như cũ (ranh giới cứng: giới tính, tuổi, khoảng cách, lối sống...).
 *   2. matching.js chấm matchScore như cũ -> lấy AI_MAX_CANDIDATES người điểm cao nhất.
 *   3. LLM (Gemini) đọc: tiêu chí đã chọn + câu mô tả thêm + hồ sơ người xem + hồ sơ từng ứng viên,
 *      rồi tự CHỌN và XẾP HẠNG danh sách cuối, kèm điểm (aiScore) và lý do cho từng người.
 *   4. Kết quả LLM được kiểm tra lại: chỉ giữ người có trong danh sách gửi đi, không trùng, điểm 0-100.
 *
 * Chưa có key / AI lỗi / quá AI_TIMEOUT_MS / AI không chọn ai -> trả kết quả thuật toán gốc, meta.ai.used = false.
 * Cấu hình + chỗ để key: src/config/ai.config.js
 */
const crypto = require('crypto');
const db = require('../../../config/db');
const aiConfig = require('../../../config/ai.config');
const gemini = require('./gemini');
const prompt = require('./prompt');

const REASON_MAX = 80;
const CACHE_MAX_ENTRIES = 200;

// ── dữ liệu phụ ──────────────────────────────────────────────────────────
let interestCache = { at: 0, map: new Map() };
async function interestNames() {
  if (Date.now() - interestCache.at < 10 * 60 * 1000) return interestCache.map;
  const rows = await db.query('SELECT id, name FROM interests');
  interestCache = { at: Date.now(), map: new Map(rows.map((r) => [Number(r.id), r.name])) };
  return interestCache.map;
}

async function viewerExtra(userId) {
  const [row] = await db.query('SELECT bio, job_title FROM profiles WHERE user_id = ?', [userId]);
  return row || {};
}

// ── cache kết quả (trong bộ nhớ) ─────────────────────────────────────────
const cache = new Map();
function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.expires < Date.now()) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}
function cacheSet(key, value) {
  if (aiConfig.cacheSeconds <= 0) return;
  if (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value); // bỏ mục cũ nhất
  cache.set(key, { value, expires: Date.now() + aiConfig.cacheSeconds * 1000 });
}

// ── kiểm tra kết quả LLM ─────────────────────────────────────────────────
const cleanReason = (s) => {
  const t = String(s ?? '').replace(/[\r\n\t<>]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > REASON_MAX ? `${t.slice(0, REASON_MAX - 1)}…` : t;
};

/**
 * raw: JSON model trả về; n: số ứng viên đã gửi; limit: tối đa bao nhiêu người.
 * Trả về { picks: [{ ma, score, reason }], understood } - đã lọc ma lạ / trùng, kẹp điểm 0..100.
 */
function validatePicks(raw, n, limit) {
  const seen = new Set();
  const picks = [];
  for (const p of Array.isArray(raw?.picks) ? raw.picks : []) {
    const ma = Number(p?.ma);
    if (!Number.isInteger(ma) || ma < 1 || ma > n || seen.has(ma)) continue;
    seen.add(ma);
    const score = Math.max(0, Math.min(100, Math.round(Number(p.score) || 0)));
    picks.push({ ma, score, reason: cleanReason(p.reason) });
    if (picks.length >= limit) break;
  }
  // Model đã xếp hạng; sắp lại theo điểm để chắc thứ tự khớp điểm (giữ thứ tự model khi bằng điểm)
  picks.sort((a, b) => b.score - a.score);
  return { picks, understood: cleanReason(raw?.understood).slice(0, 200) };
}

function withTimeout(promise, ms, controller) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new gemini.AiUnavailableError(`AI phản hồi quá ${Math.round(ms / 1000)} giây`)); // báo lỗi trước
      controller.abort(); // rồi mới huỷ request đang chờ
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const fallback = (reason, extra = {}) => ({ ordered: null, meta: { enabled: true, used: false, reason, ...extra } });

/**
 * viewer: loadViewer(); f: bộ lọc lần này; pool: ứng viên đã chấm điểm, xếp theo thuật toán gốc (cao -> thấp);
 * query: câu mô tả thêm (có thể rỗng).
 * Trả về { ordered: [phần tử của pool, gắn aiScore + aiReason] | null, meta }. Không bao giờ throw.
 */
async function rank({ viewer, f, pool, query }) {
  if (!aiConfig.enabled) return { ordered: null, meta: { enabled: false, used: false, reason: 'AI đang tắt trên server (AI_ENABLED=false)' } };
  if (!aiConfig.geminiApiKey) return fallback('Chưa cấu hình GEMINI_API_KEY, đang dùng thuật toán gốc');
  if (!pool.length) return fallback('Không có ứng viên nào thoả bộ lọc');

  const started = Date.now();
  const sent = pool.slice(0, aiConfig.maxCandidates);
  try {
    const names = await interestNames();
    const criteria = prompt.describeCriteria(f, names);
    const viewerLines = prompt.describeViewer(viewer, await viewerExtra(viewer.id), names);
    const cards = sent.map((s, i) => prompt.candidateCard(i + 1, s, names));
    const user = prompt.buildUserMessage({ criteria, query, viewerLines, cards, limit: f.limit });

    const key = crypto
      .createHash('sha256')
      .update(JSON.stringify([aiConfig.model, viewer.id, user]))
      .digest('hex');
    let result = cacheGet(key);
    const cached = Boolean(result);
    if (!result) {
      const controller = new AbortController();
      const used = {}; // gemini ghi lại model đã trả lời (model chính hoặc dự phòng)
      const raw = await withTimeout(
        gemini.generateJson({ system: prompt.SYSTEM_PROMPT, user, schema: prompt.RESPONSE_SCHEMA }, controller.signal, used),
        aiConfig.timeoutMs,
        controller,
      );
      result = validatePicks(raw, sent.length, f.limit);
      result.model = used.model || aiConfig.model;
      if (result.picks.length) cacheSet(key, result);
    }
    if (!result.picks.length) return fallback('AI không chọn được ai phù hợp, đang dùng thuật toán gốc', { considered: sent.length });

    const ordered = result.picks.map(({ ma, score, reason }) => {
      const s = sent[ma - 1];
      s.aiScore = score;
      s.aiReason = reason ? `AI: ${reason}` : null;
      return s;
    });
    return {
      ordered,
      meta: {
        enabled: true,
        used: true,
        model: result.model || aiConfig.model, // model thật sự đã trả lời (có thể là model dự phòng)
        understood: result.understood, // app hiện "AI hiểu: ..." cho người dùng kiểm tra
        criteria, // các tiêu chí đã gửi cho AI
        considered: sent.length, // số ứng viên AI đã đọc
        picked: ordered.length, // số người AI chọn
        cached,
        tookMs: Date.now() - started,
      },
    };
  } catch (err) {
    console.warn('[ai] dùng thuật toán gốc:', err.message);
    const reason = err instanceof gemini.AiUnavailableError ? err.message : 'AI tạm thời không phản hồi';
    return fallback(`${reason}, đang dùng thuật toán gốc`, { tookMs: Date.now() - started });
  }
}

module.exports = { rank, validatePicks, _cache: cache };
