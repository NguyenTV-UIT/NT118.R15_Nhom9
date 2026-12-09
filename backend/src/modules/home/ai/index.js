/**
 * GỢI Ý BẰNG AI - CHẠY SONG SONG VỚI THUẬT TOÁN GỐC
 *
 * Thuật toán gốc (SQL lọc + matching.js + taste.js) giữ nguyên. Khi người dùng bật "Gợi ý bằng AI" ở màn Bộ lọc
 * (GET /api/home/search?ai=true[&aiQuery=...]):
 *
 *   1. SQL lọc ứng viên như cũ. Bộ lọc người dùng chọn vẫn là ranh giới cứng - AI KHÔNG thêm ai vào, không loại ai ra.
 *   2. matching.js chấm matchScore như cũ.
 *   3. AI chấm thêm aiScore (0..100) cho chính những ứng viên đó, dựa trên:
 *        - Ngữ nghĩa: vector hồ sơ (giới thiệu, nghề, sở thích, lối sống) gần với "đích" tới đâu.
 *          Đích = câu mô tả người dùng gõ (nếu có) + trung bình hồ sơ những người họ đã like + hồ sơ của chính họ.
 *        - Tiêu chí mềm AI đọc được từ câu mô tả ("không hút thuốc", "22-27 tuổi", "thích leo núi"...).
 *   4. Xếp hạng theo: (1 − β) · điểm thuật toán gốc + β · aiScore      (β = AI_WEIGHT, có câu mô tả: AI_WEIGHT_WITH_QUERY)
 *
 * AI lỗi / quá AI_TIMEOUT_MS / chưa cấu hình -> trả nguyên thứ tự của thuật toán gốc, meta.ai.used = false.
 */
const env = require('../../../config/env');
const providers = require('./providers');
const store = require('./store');
const parser = require('./queryParser');
const { cosine, weightedMean } = require('./vector');

const NEUTRAL = 0.5;
const STRONG = 0.75; // ngưỡng (sau chuẩn hoá trong nhóm) để ghi lý do gợi ý
const MIN_SPREAD = 0.02; // điểm ngữ nghĩa trong nhóm gần như bằng nhau -> coi như không phân biệt được

/**
 * Đích ngữ nghĩa: kết hợp câu mô tả, gu (hồ sơ đã like) và hồ sơ của chính mình.
 * Trả về { target, signals } hoặc target = null nếu không có gì.
 */
function buildTarget({ queryVec, likedVecs = [], selfVec }) {
  const likedCentroid = likedVecs.length ? weightedMean(likedVecs.map((vec) => ({ vec, weight: 1 }))) : null;
  // Càng nhiều lượt like thì càng tin vào gu; ít quá thì dựa vào hồ sơ của mình nhiều hơn
  const likedWeight = likedCentroid ? Math.min(1, likedVecs.length / 10) * 0.4 : 0;
  const target = weightedMean([
    { vec: queryVec, weight: 0.6 },
    { vec: likedCentroid, weight: likedWeight },
    { vec: selfVec, weight: 0.2 },
  ]);
  return {
    target,
    signals: { query: Boolean(queryVec), likedProfiles: likedVecs.length, ownProfile: Boolean(selfVec) },
    dominant: queryVec ? 'query' : likedWeight >= 0.2 ? 'liked' : 'self',
  };
}

/** Đổi điểm ngữ nghĩa thô về 0..1 trong nhóm ứng viên hiện tại (min-max). */
function normalizeInPool(values) {
  const present = values.filter((v) => v != null);
  if (!present.length) return values.map(() => null);
  const lo = Math.min(...present);
  const hi = Math.max(...present);
  if (hi - lo < MIN_SPREAD) return values.map((v) => (v == null ? null : NEUTRAL));
  return values.map((v) => (v == null ? null : (v - lo) / (hi - lo)));
}

/**
 * Phần thuần (không I/O) - dễ test. Gắn aiScore, finalRank, aiReason vào từng phần tử của scored.
 * scored: [{ row, c, rankScore }]   (từ home.service.findCandidates)
 * ctx: { target, dominant, vectors: Map, profiles: Map, prefs, beta }
 */
function blend(scored, { target, dominant, vectors, profiles, prefs, beta }) {
  const raw = scored.map((s) => {
    const vec = vectors.get(Number(s.row.id));
    return target && vec ? cosine(target, vec) : null;
  });
  const sem = normalizeInPool(raw);
  const hasPrefs = parser.countPrefs(prefs) > 0;

  scored.forEach((s, i) => {
    const prof = profiles.get(Number(s.row.id));
    const pf = hasPrefs ? parser.prefsFit(prefs, { ...s.c, interestNames: prof?.interestNames }) : null;
    const semFit = sem[i];
    let fit;
    if (semFit != null && pf != null) fit = 0.5 * semFit + 0.5 * pf;
    else fit = semFit ?? pf ?? NEUTRAL; // hồ sơ trống & không có tiêu chí -> trung lập, không bị phạt

    s.aiScore = Math.round(fit * 100);
    s.finalRank = (1 - beta) * s.rankScore + beta * s.aiScore;

    if (pf != null && pf >= 0.99) s.aiReason = 'AI: khớp mô tả của bạn';
    else if (semFit != null && semFit >= STRONG) {
      s.aiReason = {
        query: 'AI: hợp với mô tả của bạn',
        liked: 'AI: giống những người bạn đã thích',
        self: 'AI: hồ sơ hợp với bạn',
      }[dominant];
    }
  });
}

function withTimeout(promise, ms, controller) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new providers.AiUnavailableError(`AI phản hồi quá ${ms} ms`));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Chấm điểm AI cho danh sách ứng viên đã qua thuật toán gốc.
 * Luôn trả về meta (không throw): { enabled, used, reason?, ... }
 */
async function rerank({ viewerId, scored, query }) {
  const provider = providers.current();
  if (!provider) return { enabled: false, used: false, reason: 'AI đang tắt trên server (AI_PROVIDER=off)' };
  if (!scored.length) return { enabled: true, used: false, reason: 'Không có ứng viên để chấm' };

  const controller = new AbortController();
  const started = Date.now();
  try {
    return await withTimeout(rerankInner({ viewerId, scored, query, provider, signal: controller.signal }), env.ai.timeoutMs, controller);
  } catch (err) {
    for (const s of scored) delete s.finalRank; // dùng lại thứ tự gốc
    console.warn('[ai] dùng thuật toán gốc:', err.message);
    return { enabled: true, used: false, provider: provider.name, reason: 'AI tạm thời không phản hồi, đang dùng thuật toán gốc', tookMs: Date.now() - started };
  }
}

async function rerankInner({ viewerId, scored, query, provider, signal }) {
  const started = Date.now();
  const names = await store.interestNames();

  // Ứng viên điểm gốc cao được tính vector trước (giới hạn số hồ sơ mới mỗi lần gọi)
  const byBase = [...scored].sort((a, b) => b.rankScore - a.rankScore).map((s) => Number(s.row.id));
  const liked = await store.likedUserIds(viewerId);

  const [parsed, queryVec, emb] = await Promise.all([
    query ? parser.parseQuery(query, names, provider, signal) : null,
    query ? provider.embed([query], signal).then((v) => v[0]) : null,
    store.getVectors([viewerId, ...byBase, ...liked], provider, { maxNew: env.ai.maxNewEmbeddingsPerRequest, signal }),
  ]);

  const { target, signals, dominant } = buildTarget({
    queryVec,
    likedVecs: liked.map((id) => emb.vectors.get(id)).filter(Boolean),
    selfVec: emb.vectors.get(viewerId),
  });
  const prefs = parsed?.prefs || null;
  if (!target && !parser.countPrefs(prefs)) {
    return { enabled: true, used: false, provider: provider.name, reason: 'Hồ sơ của bạn chưa có giới thiệu / sở thích để AI so sánh' };
  }

  // Đã quá thời gian (rerank đã trả thứ tự gốc) -> không ghi điểm AI vào kết quả nữa
  if (signal.aborted) throw new providers.AiUnavailableError('Đã huỷ do quá thời gian');
  const beta = Math.min(1, Math.max(0, query ? env.ai.weightWithQuery : env.ai.weight));
  blend(scored, { target, dominant, vectors: emb.vectors, profiles: emb.profiles, prefs, beta });

  return {
    enabled: true,
    used: true,
    provider: provider.name,
    weight: beta,
    query: query || null,
    understood: prefs ? parser.describePrefs(prefs) : [], // app hiện "AI hiểu: ..." để người dùng kiểm tra
    parsedBy: parsed?.source || null,
    signals,
    embeddings: emb.stats,
    tookMs: Date.now() - started,
  };
}

module.exports = { rerank, blend, buildTarget, normalizeInPool };
