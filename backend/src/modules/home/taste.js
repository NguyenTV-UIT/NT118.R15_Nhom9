/**
 * HỌC GU NGƯỜI DÙNG TỪ LỊCH SỬ QUẸT (Mức 1 + Mức 2 của thuật toán cá nhân hoá)
 *
 * Dữ liệu: bảng swipes (like / superlike = thích, pass = không thích).
 * Kết quả lưu ở bảng user_taste, tính lại sau mỗi RECOMPUTE_EVERY lượt quẹt.
 *
 * Mức 1 - Gu: tuổi, chiều cao trung bình & độ lệch, khoảng cách trung bình của người đã like,
 *         độ ưa thích từng sở thích và từng mục tiêu hẹn hò (xuất hiện ở người mình like nhiều hơn mức bình thường).
 * Mức 2 - Trọng số riêng: với mỗi yếu tố (sở thích chung, khoảng cách, tuổi, mục tiêu hẹn hò, lối sống,
 *         chiều cao), so độ phù hợp trung bình của người đã like với người đã pass.
 *         Chênh lệch càng lớn -> yếu tố đó càng quan trọng với người này.
 */
const db = require('../../config/db');
const matching = require('./matching');

const RECOMPUTE_EVERY = 10;
const HISTORY_LIMIT = 500; // chỉ học từ 500 lượt quẹt gần nhất (gu có thể thay đổi)
const SMOOTHING = 5; // làm mượt cho sở thích ít dữ liệu
const FULL_CONFIDENCE_LIKES = 10; // dưới 10 like thì giảm mức tin vào độ ưa thích sở thích
const MIN_SAMPLES_FOR_WEIGHTS = 3; // cần ≥ 3 like và ≥ 3 pass mới học trọng số

const round = (x, d = 2) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const std = (a) => {
  if (a.length < 2) return null;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};

/**
 * Độ ưa thích từng giá trị (sở thích, mục tiêu hẹn hò...): giá trị nào xuất hiện ở người mình like
 * nhiều hơn mức bình thường thì dương, ít hơn thì âm (-1..1). Bỏ qua giá trị gặp < 3 lần.
 * @param keysOf (swipe) => danh sách giá trị của người được quẹt
 * @returns [[giá trị, độ ưa thích]] sắp theo độ mạnh giảm dần
 */
function affinityOf(swipes, keysOf, likeRate, confidence) {
  if (!(likeRate > 0 && likeRate < 1)) return [];
  const stats = new Map(); // giá trị -> { seen, liked }
  for (const s of swipes) {
    for (const key of keysOf(s)) {
      const st = stats.get(key) || { seen: 0, liked: 0 };
      st.seen += 1;
      if (s.liked) st.liked += 1;
      stats.set(key, st);
    }
  }
  const result = [];
  for (const [key, st] of stats) {
    if (st.seen < 3) continue;
    // Tỉ lệ like khi người kia có giá trị này (có làm mượt) so với tỉ lệ like chung, chuẩn hoá về -1..1
    const diff = (st.liked + SMOOTHING * likeRate) / (st.seen + SMOOTHING) - likeRate;
    const a = (diff > 0 ? diff / (1 - likeRate) : diff / likeRate) * confidence;
    if (Math.abs(a) >= 0.1) result.push([key, round(a)]);
  }
  return result.sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]));
}

/**
 * Hàm thuần (không đụng DB) - dễ test.
 * @param swipes [{ liked: bool, age, distanceKm, heightCm, goal, smoking, drinking, exercise, education,
 *                  interestIds: number[] }]
 * @param me     { age, interestIds: number[], radiusKm, goal, smoking, drinking, exercise, education,
 *                 heightPref: { min, max } | null }
 */
function learnTaste(swipes, me) {
  const n = swipes.length;
  const liked = swipes.filter((s) => s.liked);
  const passed = swipes.filter((s) => !s.liked);

  // ── Mức 1: gu ──
  const likedAges = liked.map((s) => s.age).filter((x) => x != null);
  const likedDist = liked.map((s) => s.distanceKm).filter((x) => x != null);
  const likedHeights = liked.map((s) => s.heightCm).filter((x) => x != null);

  const p = n ? liked.length / n : 0; // tỉ lệ like chung
  const confidence = Math.min(1, liked.length / FULL_CONFIDENCE_LIKES);
  const affinity = affinityOf(swipes, (s) => s.interestIds || [], p, confidence);
  const goalAffinity = affinityOf(swipes, (s) => (s.goal ? [s.goal] : []), p, confidence);

  // ── Mức 2: trọng số riêng ──
  let weights = null;
  if (liked.length >= MIN_SAMPLES_FOR_WEIGHTS && passed.length >= MIN_SAMPLES_FOR_WEIGHTS) {
    const myInterests = new Set(me.interestIds || []);
    const meCtx = {
      age: me.age,
      interestCount: myInterests.size,
      radiusKm: me.radiusKm,
      goal: me.goal,
      smoking: me.smoking,
      drinking: me.drinking,
      exercise: me.exercise,
      education: me.education,
      heightPref: me.heightPref || null,
    };
    const fitOf = (s) =>
      matching.fits(
        {
          ...s,
          commonInterests: (s.interestIds || []).filter((id) => myInterests.has(id)).length,
          lastActiveAt: null,
          interestCount: 0,
        },
        meCtx,
      );
    const fl = liked.map(fitOf);
    const fp = passed.map(fitOf);

    const raw = {};
    let rawSum = 0;
    let defSum = 0;
    for (const k of matching.ADJUSTABLE) {
      const d = mean(fl.map((f) => f[k])) - mean(fp.map((f) => f[k])); // -1..1
      raw[k] = matching.DEFAULT_WEIGHTS[k] * Math.min(2.5, Math.max(0.3, 1 + 3 * d));
      rawSum += raw[k];
      defSum += matching.DEFAULT_WEIGHTS[k];
    }
    // Giữ tổng trọng số = 100 (chỉ phân bổ lại giữa các yếu tố có thể điều chỉnh)
    if (Number.isFinite(rawSum) && rawSum > 0) {
      weights = { ...matching.DEFAULT_WEIGHTS, v: matching.TASTE_VERSION };
      for (const k of matching.ADJUSTABLE) weights[k] = round((raw[k] / rawSum) * defSum, 1);
    }
  }

  const taste = {
    swipeCount: n,
    likeCount: liked.length,
    ageMean: round(mean(likedAges)),
    ageStd: round(std(likedAges)),
    distanceMean: round(mean(likedDist)),
    heightMean: round(mean(likedHeights)),
    heightStd: round(std(likedHeights)),
    interestAffinity: Object.fromEntries(affinity.slice(0, 20)),
    goalAffinity: Object.fromEntries(goalAffinity),
    weights,
  };

  // Tỉ trọng các phần của điểm gu: phần nào phân biệt like / pass rõ nhất thì chiếm nhiều nhất
  if (weights) {
    const tl = liked.map((s) => matching.tasteFits(s, taste));
    const tp = passed.map((s) => matching.tasteFits(s, taste));
    const d = {};
    let sum = 0;
    for (const k of matching.TASTE_PARTS) {
      d[k] = Math.max(0.05, mean(tl.map((x) => x[k])) - mean(tp.map((x) => x[k])));
      sum += d[k];
    }
    weights.mix = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, round(v / sum)]));
  }
  return taste;
}

/** Đọc lịch sử quẹt từ DB rồi học gu. */
async function computeTaste(userId) {
  const [me] = await db.query(
    `SELECT p.latitude, p.longitude, TIMESTAMPDIFF(YEAR, p.birthday, UTC_DATE()) AS age,
            p.relationship_goal, p.smoking, p.drinking, p.exercise, p.education,
            pr.max_distance_km, pr.min_height, pr.max_height
       FROM profiles p LEFT JOIN preferences pr ON pr.user_id = p.user_id WHERE p.user_id = ?`,
    [userId],
  );
  if (!me) return null;
  const hasLoc = me.latitude != null && me.longitude != null;
  const distanceExpr = hasLoc
    ? `CASE WHEN p.latitude IS NULL THEN NULL
       ELSE ST_Distance_Sphere(POINT(p.longitude, p.latitude), POINT(${Number(me.longitude)}, ${Number(me.latitude)})) / 1000 END`
    : 'NULL';

  const rows = await db.query(
    `SELECT s.action,
            TIMESTAMPDIFF(YEAR, p.birthday, UTC_DATE()) AS age,
            ${distanceExpr} AS distance_km,
            p.height_cm, p.relationship_goal, p.smoking, p.drinking, p.exercise, p.education,
            (SELECT GROUP_CONCAT(ui.interest_id) FROM user_interests ui WHERE ui.user_id = s.swiped_id) AS interest_ids
       FROM swipes s JOIN profiles p ON p.user_id = s.swiped_id
      WHERE s.swiper_id = ?
      ORDER BY s.created_at DESC
      LIMIT ?`,
    [userId, HISTORY_LIMIT],
  );
  const myInterests = (await db.query('SELECT interest_id FROM user_interests WHERE user_id = ?', [userId])).map(
    (r) => Number(r.interest_id),
  );

  return learnTaste(
    rows.map((r) => ({
      liked: r.action !== 'pass',
      age: r.age == null ? null : Number(r.age),
      distanceKm: r.distance_km == null ? null : Number(r.distance_km),
      heightCm: r.height_cm == null ? null : Number(r.height_cm),
      goal: r.relationship_goal || null,
      smoking: r.smoking || null,
      drinking: r.drinking || null,
      exercise: r.exercise || null,
      education: r.education || null,
      interestIds: parseIds(r.interest_ids),
    })),
    {
      age: me.age == null ? null : Number(me.age),
      interestIds: myInterests,
      radiusKm: me.max_distance_km,
      goal: me.relationship_goal || null,
      smoking: me.smoking || null,
      drinking: me.drinking || null,
      exercise: me.exercise || null,
      education: me.education || null,
      heightPref: heightPrefOf(me),
    },
  );
}

/** Khoảng chiều cao mong muốn từ dòng preferences (null nếu chưa đặt). */
function heightPrefOf(row) {
  const min = row?.min_height == null ? null : Number(row.min_height);
  const max = row?.max_height == null ? null : Number(row.max_height);
  return min == null && max == null ? null : { min, max };
}

function parseIds(csv) {
  return csv ? String(csv).split(',').map(Number).filter(Number.isInteger) : [];
}

async function saveTaste(userId, t) {
  await db.query(
    `INSERT INTO user_taste
       (user_id, swipe_count, like_count, age_mean, age_std, distance_mean, height_mean, height_std,
        interest_affinity, goal_affinity, weights)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE swipe_count = VALUES(swipe_count), like_count = VALUES(like_count),
       age_mean = VALUES(age_mean), age_std = VALUES(age_std), distance_mean = VALUES(distance_mean),
       height_mean = VALUES(height_mean), height_std = VALUES(height_std),
       interest_affinity = VALUES(interest_affinity), goal_affinity = VALUES(goal_affinity), weights = VALUES(weights)`,
    [
      userId,
      t.swipeCount,
      t.likeCount,
      t.ageMean,
      t.ageStd,
      t.distanceMean,
      t.heightMean,
      t.heightStd,
      JSON.stringify(t.interestAffinity || {}),
      JSON.stringify(t.goalAffinity || {}),
      t.weights ? JSON.stringify(t.weights) : null,
    ],
  );
}

// mysql2 trả cột JSON dạng object (MySQL) hoặc string (MariaDB) -> xử lý cả hai
const parseJson = (v) => (v == null ? null : typeof v === 'string' ? JSON.parse(v) : v);

/** Gu đã lưu (null nếu chưa có). */
async function getTaste(userId) {
  let row;
  try {
    [row] = await db.query('SELECT * FROM user_taste WHERE user_id = ?', [userId]);
  } catch (err) {
    // Chưa chạy migration -> vẫn phục vụ bằng thuật toán mặc định thay vì lỗi 500
    if (err.code === 'ER_NO_SUCH_TABLE') {
      console.warn('[taste] Thiếu bảng user_taste - hãy chạy: npm run db:migrate');
      return null;
    }
    throw err;
  }
  if (!row) return null;
  return {
    swipeCount: Number(row.swipe_count),
    likeCount: Number(row.like_count),
    ageMean: row.age_mean == null ? null : Number(row.age_mean),
    ageStd: row.age_std == null ? null : Number(row.age_std),
    distanceMean: row.distance_mean == null ? null : Number(row.distance_mean),
    heightMean: row.height_mean == null ? null : Number(row.height_mean),
    heightStd: row.height_std == null ? null : Number(row.height_std),
    interestAffinity: parseJson(row.interest_affinity) || {},
    goalAffinity: parseJson(row.goal_affinity) || {},
    weights: parseJson(row.weights),
    updatedAt: row.updated_at,
  };
}

/** Gọi sau mỗi lượt quẹt: tính lại gu nếu đã có thêm ≥ RECOMPUTE_EVERY lượt quẹt. */
async function maybeUpdate(userId) {
  const [{ total }] = await db.query('SELECT COUNT(*) AS total FROM swipes WHERE swiper_id = ?', [userId]);
  const current = await getTaste(userId);
  // Gu tính theo phiên bản thuật toán cũ (thiếu chiều cao, mục tiêu, lối sống) thì tính lại ngay
  const outdated = current?.weights && current.weights.v !== matching.TASTE_VERSION;
  if (!outdated && Number(total) - (current?.swipeCount || 0) < RECOMPUTE_EVERY) return current;
  const t = await computeTaste(userId);
  if (t) await saveTaste(userId, t);
  return t;
}

/** Tính lại ngay và lưu (dùng cho API /home/taste và script giả lập). */
async function refresh(userId) {
  const t = await computeTaste(userId);
  if (t) await saveTaste(userId, t);
  return t;
}

module.exports = { learnTaste, computeTaste, getTaste, maybeUpdate, refresh, parseIds, heightPrefOf, RECOMPUTE_EVERY };
