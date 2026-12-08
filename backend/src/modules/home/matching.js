/**
 * THUẬT TOÁN CHẤM ĐIỂM PHÙ HỢP (matchScore 0 - 100) - CÓ CÁ NHÂN HOÁ
 *
 * Bước 1 (SQL - home.service.js): LỌC ứng viên hợp lệ
 *   giới tính 2 chiều, độ tuổi, khoảng cách, chưa quẹt, không chặn nhau
 *   (+ các bộ lọc người dùng tự chọn ở màn Bộ lọc: chiều cao, cân nặng, lối sống...).
 * Bước 2 (file này): CHẤM ĐIỂM từng ứng viên rồi sắp xếp giảm dần.
 *
 * ── Điểm cơ bản (giống nhau cho mọi người dùng mới) ─────────────────────
 *   Yếu tố              Trọng số mặc định   Độ phù hợp (0..1)
 *   Sở thích chung             25          tỉ lệ sở thích của mình mà người kia cũng có
 *   Khoảng cách                20          càng gần càng cao, về 0 ở rìa bán kính
 *   Mức độ hoạt động           15          online ≤ 1 ngày: 1, ≤ 7 ngày: 0.6, ≤ 30 ngày: 0.25
 *   Mục tiêu hẹn hò            12          cùng mục tiêu: 1, cùng nhóm: 0.85, lệch hẳn (nghiêm túc - không ràng buộc): 0.1
 *   Tuổi gần nhau              10          chênh 0 tuổi: 1 → chênh ≥ 10 tuổi: 0
 *   Lối sống                    8          hút thuốc, rượu bia, tập luyện, học vấn càng giống càng cao
 *   Chiều cao                   5          trong khoảng chiều cao mình muốn: 1, lệch 10 cm: 0
 *   Hồ sơ đầy đủ                5          có ảnh 0.4, có bio 0.3, có sở thích 0.3
 *
 *   Thiếu dữ liệu (một bên chưa khai) thì yếu tố đó lấy mức trung lập 0.5, để người chưa khai
 *   không bị đẩy xuống quá sâu cũng không được ưu ái. Chưa đặt khoảng chiều cao mong muốn thì
 *   yếu tố chiều cao trung lập cho mọi ứng viên (không ảnh hưởng thứ tự) - phần gu (taste.js)
 *   vẫn học được chiều cao mình hay thích từ lịch sử quẹt.
 *
 * ── Cá nhân hoá (taste.js học từ lịch sử quẹt) ──────────────────────────
 *   Mức 1 - Điểm gu (tasteScore): ứng viên giống những người mình đã like tới đâu
 *           (độ tuổi, khoảng cách, chiều cao, sở thích, mục tiêu hẹn hò hay like),
 *           tỉ trọng các phần cũng được học riêng cho từng người.
 *   Mức 2 - Trọng số riêng: yếu tố nào thật sự ảnh hưởng tới quyết định like của
 *           người dùng thì được tăng trọng số, yếu tố không ảnh hưởng thì giảm.
 *
 *   matchScore = (1 − α) · điểm cơ bản(trọng số đã cá nhân hoá) + α · điểm gu
 *   α (mức cá nhân hoá) = 0 khi < 20 lượt quẹt (cold start), tăng dần tới 0.7 ở 50 lượt.
 *
 *   + Ưu tiên ẩn: người đã like mình được cộng LIKED_ME_BOOST khi SẮP XẾP
 *     (không cộng vào matchScore trả về, để không lộ ai đã like mình).
 */
const DEFAULT_WEIGHTS = Object.freeze({
  interests: 25,
  distance: 20,
  activity: 15,
  goal: 12,
  age: 10,
  lifestyle: 8,
  height: 5,
  completeness: 5,
});
/** Các yếu tố được phép cá nhân hoá trọng số (activity & completeness giữ nguyên). */
const ADJUSTABLE = ['interests', 'distance', 'age', 'goal', 'lifestyle', 'height'];
/** Các phần của điểm gu (Mức 1). */
const TASTE_PARTS = ['age', 'distance', 'interests', 'height', 'goal'];
const EQUAL_MIX = Object.freeze(Object.fromEntries(TASTE_PARTS.map((k) => [k, 1 / TASTE_PARTS.length])));
/** Đổi cấu trúc gu / trọng số thì tăng số này: gu đã lưu theo phiên bản cũ sẽ bị bỏ qua và tính lại. */
const TASTE_VERSION = 2;

const MIN_SWIPES = 20; // dưới mức này dùng thuật toán mặc định (chưa đủ dữ liệu)
const FULL_SWIPES = 50; // từ mức này α đạt tối đa
const MAX_ALPHA = 0.7; // luôn giữ ≥ 30% điểm cơ bản để kết quả không bị "đóng khung"
const LIKED_ME_BOOST = 8;
const DEFAULT_RADIUS_KM = 100;
const NEUTRAL = 0.5;
const HEIGHT_TOLERANCE_CM = 10; // lệch khỏi khoảng chiều cao mong muốn 10 cm thì điểm về 0
const DAY = 24 * 3600 * 1000;

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// ── Bảng quy đổi lựa chọn hồ sơ (mã trong meta/options.js) ─────────────
/** Nhóm mục tiêu hẹn hò. */
const GOAL_GROUP = {
  serious: 'committed',
  long_term: 'committed',
  marriage: 'committed',
  dating: 'dating',
  friendship: 'social',
  meet_new_people: 'social',
  casual: 'casual',
  not_sure: 'open',
};
/** Độ hợp giữa 2 nhóm mục tiêu khác nhau (cùng nhóm: 0.85, cùng mục tiêu: 1). */
const GOAL_GROUP_FIT = {
  'committed|dating': 0.6,
  'committed|social': 0.3,
  'committed|casual': 0.1,
  'committed|open': 0.55,
  'dating|social': 0.5,
  'dating|casual': 0.5,
  'dating|open': 0.7,
  'social|casual': 0.4,
  'social|open': 0.6,
  'casual|open': 0.5,
};
/** Mức độ (thứ tự) của các lựa chọn lối sống, để đo "giống nhau tới đâu". */
const LIFESTYLE_LEVELS = {
  smoking: { never: 0, quitting: 0.5, social: 1, sometimes: 2, regularly: 3 },
  drinking: { never: 0, special_occasions: 1, sometimes: 2, weekends: 2.5, often: 3 },
  exercise: { never: 0, rarely: 1, sometimes: 2, weekly: 3, very_active: 4, daily: 5 },
  education: {
    high_school_student: 0,
    high_school: 1,
    vocational: 2,
    college: 2,
    university_student: 3,
    bachelor: 3,
    postgraduate: 4,
    phd: 5,
  }, // "other" không có thứ bậc -> bỏ qua
};
const LIFESTYLE_KEYS = Object.keys(LIFESTYLE_LEVELS);

// ── Độ phù hợp từng yếu tố (0..1) ───────────────────────────────────────
function interestFit(common, myInterestCount) {
  if (!myInterestCount) return NEUTRAL; // mình chưa chọn sở thích -> trung lập
  return Math.min(1, common / Math.min(myInterestCount, 5));
}

function distanceFit(distanceKm, radiusKm) {
  if (distanceKm == null) return 0.4; // chưa có vị trí -> thấp hơn trung bình
  return Math.max(0, 1 - distanceKm / (radiusKm || DEFAULT_RADIUS_KM));
}

function activityFit(lastActiveAt) {
  if (!lastActiveAt) return 0;
  const ago = Date.now() - new Date(lastActiveAt).getTime();
  if (ago <= DAY) return 1;
  if (ago <= 7 * DAY) return 0.6;
  if (ago <= 30 * DAY) return 0.25;
  return 0;
}

function ageFit(candidateAge, myAge) {
  if (candidateAge == null || myAge == null) return 0;
  return Math.max(0, 1 - Math.abs(candidateAge - myAge) / 10);
}

/** Mục tiêu hẹn hò của 2 người hợp nhau tới đâu. */
function goalFit(candidateGoal, myGoal) {
  const a = GOAL_GROUP[myGoal];
  const b = GOAL_GROUP[candidateGoal];
  if (!a || !b) return NEUTRAL;
  if (candidateGoal === myGoal) return 1;
  if (a === b) return 0.85;
  return GOAL_GROUP_FIT[`${a}|${b}`] ?? GOAL_GROUP_FIT[`${b}|${a}`] ?? NEUTRAL;
}

/** Độ giống nhau về lối sống: trung bình các mục cả 2 cùng khai (hút thuốc, rượu bia, tập luyện, học vấn). */
function lifestyleFit(c, me) {
  const scores = [];
  for (const key of LIFESTYLE_KEYS) {
    const levels = LIFESTYLE_LEVELS[key];
    const x = levels[c[key]];
    const y = levels[me[key]];
    if (x == null || y == null) continue;
    const span = Math.max(...Object.values(levels));
    // Học vấn: chênh 1 bậc vẫn coi là hợp; các mục khác càng lệch càng giảm đều
    const gap = key === 'education' ? Math.max(0, Math.abs(x - y) - 1) : Math.abs(x - y);
    scores.push(Math.max(0, 1 - gap / span));
  }
  return scores.length ? scores.reduce((s, v) => s + v, 0) / scores.length : NEUTRAL;
}

/** Chiều cao so với khoảng mình muốn ({ min, max }, có thể chỉ có 1 đầu). */
function heightFit(candidateHeight, pref) {
  if (!pref || (pref.min == null && pref.max == null)) return NEUTRAL; // chưa đặt -> trung lập với mọi người
  if (candidateHeight == null) return 0.3; // người kia chưa khai chiều cao
  const below = pref.min != null ? pref.min - candidateHeight : 0;
  const above = pref.max != null ? candidateHeight - pref.max : 0;
  const off = Math.max(0, below, above);
  return Math.max(0, 1 - off / HEIGHT_TOLERANCE_CM);
}

function completenessFit({ hasPhoto, hasBio, interestCount }) {
  return (hasPhoto ? 0.4 : 0) + (hasBio ? 0.3 : 0) + (interestCount > 0 ? 0.3 : 0);
}

/** Độ phù hợp của 1 ứng viên theo từng yếu tố (dùng chung cho chấm điểm & học trọng số). */
function fits(c, me) {
  return {
    interests: interestFit(c.commonInterests, me.interestCount),
    distance: distanceFit(c.distanceKm, me.radiusKm),
    activity: activityFit(c.lastActiveAt),
    goal: goalFit(c.goal, me.goal),
    age: ageFit(c.age, me.age),
    lifestyle: lifestyleFit(c, me),
    height: heightFit(c.heightCm, me.heightPref),
    completeness: completenessFit(c),
  };
}

// ── Cá nhân hoá ─────────────────────────────────────────────────────────
/** Mức cá nhân hoá α theo số lượt quẹt. */
function personalizationLevel(swipeCount) {
  if (!swipeCount || swipeCount < MIN_SWIPES) return 0;
  const t = (swipeCount - MIN_SWIPES) / (FULL_SWIPES - MIN_SWIPES);
  return Math.round(clamp(0.2 + t * (MAX_ALPHA - 0.2), 0.2, MAX_ALPHA) * 100) / 100;
}

/** Trọng số riêng còn dùng được không (đủ mọi yếu tố của phiên bản hiện tại). */
function usableWeights(personal) {
  if (!personal || personal.v !== TASTE_VERSION) return null;
  return Object.keys(DEFAULT_WEIGHTS).every((k) => Number.isFinite(personal[k])) ? personal : null;
}

/** Trộn trọng số mặc định và trọng số riêng theo α. */
function blendWeights(personal, alpha) {
  const p = usableWeights(personal);
  if (!p || !alpha) return { ...DEFAULT_WEIGHTS };
  const w = {};
  for (const k of Object.keys(DEFAULT_WEIGHTS)) w[k] = (1 - alpha) * DEFAULT_WEIGHTS[k] + alpha * p[k];
  return w;
}

/** Độ ưa thích (-1..1) -> độ hợp (0..1). */
const affinityToFit = (a) => (clamp(a, -1, 1) + 1) / 2;

/**
 * Mức 1 - Độ hợp gu theo từng phần (0..1): ứng viên giống những người mình đã like tới đâu.
 * taste: { ageMean, ageStd, distanceMean, heightMean, heightStd,
 *          interestAffinity: { [interestId]: -1..1 }, goalAffinity: { [goal]: -1..1 } }
 */
function tasteFits(c, taste) {
  // Tuổi: phân phối chuẩn quanh tuổi trung bình mình hay like
  let age = NEUTRAL;
  if (taste.ageMean != null && c.age != null) {
    const sd = Math.max(3, Number(taste.ageStd) || 0);
    age = Math.exp(-((c.age - taste.ageMean) ** 2) / (2 * sd * sd));
  }
  // Khoảng cách: trong khoảng mình hay like -> 1, xa hơn thì giảm dần
  let distance = NEUTRAL;
  if (taste.distanceMean != null && c.distanceKm != null) {
    const m = Number(taste.distanceMean);
    distance = c.distanceKm <= m ? 1 : Math.max(0, 1 - (c.distanceKm - m) / (m + 10));
  }
  // Chiều cao: phân phối chuẩn quanh chiều cao trung bình mình hay like
  let height = NEUTRAL;
  if (taste.heightMean != null && c.heightCm != null) {
    const sd = Math.max(4, Number(taste.heightStd) || 0);
    height = Math.exp(-((c.heightCm - taste.heightMean) ** 2) / (2 * sd * sd));
  }
  // Sở thích: cộng độ ưa thích của các sở thích ứng viên có
  let interests = NEUTRAL;
  const aff = taste.interestAffinity || {};
  if (c.interestIds?.length) {
    const sum = c.interestIds.reduce((s, id) => s + (Number(aff[id]) || 0), 0);
    interests = affinityToFit(sum);
  }
  // Mục tiêu hẹn hò: mình hay like người có mục tiêu này hơn hay kém mức bình thường
  let goal = NEUTRAL;
  if (c.goal && taste.goalAffinity && taste.goalAffinity[c.goal] != null) {
    goal = affinityToFit(Number(taste.goalAffinity[c.goal]));
  }
  return { age, distance, interests, height, goal };
}

/** Tỉ trọng các phần của điểm gu: lấy theo gu đã học (chuẩn hoá lại), thiếu thì chia đều. */
function tasteMix(taste) {
  const mix = taste?.weights?.mix;
  if (!mix || taste.weights.v !== TASTE_VERSION) return EQUAL_MIX;
  const sum = TASTE_PARTS.reduce((s, k) => s + (Number(mix[k]) || 0), 0);
  if (!(sum > 0)) return EQUAL_MIX;
  return Object.fromEntries(TASTE_PARTS.map((k) => [k, (Number(mix[k]) || 0) / sum]));
}

/**
 * Điểm gu (0..100). Tỉ trọng các phần (taste.weights.mix) được học riêng cho từng người:
 * phần nào phân biệt người mình like / pass rõ nhất thì chiếm nhiều nhất.
 */
function tasteScore(c, taste) {
  const t = tasteFits(c, taste);
  const mix = tasteMix(taste);
  return 100 * TASTE_PARTS.reduce((s, k) => s + mix[k] * t[k], 0);
}

/**
 * @param c     ứng viên: { distanceKm, commonInterests, interestIds, lastActiveAt, age, heightCm, goal,
 *                          smoking, drinking, exercise, education, hasPhoto, hasBio, interestCount, likedMe }
 * @param me    người xem: { age, interestCount, radiusKm, goal, smoking, drinking, exercise, education,
 *                           heightPref: { min, max } | null }
 * @param taste gu đã học (taste.js) hoặc null
 * @returns { matchScore, rankScore, fits }
 */
function score(c, me, taste = null) {
  const alpha = taste ? personalizationLevel(taste.swipeCount) : 0;
  const w = blendWeights(taste?.weights, alpha);
  const f = fits(c, me);

  let base = 0;
  for (const k of Object.keys(w)) base += w[k] * f[k];

  const total = alpha ? (1 - alpha) * base + alpha * tasteScore(c, taste) : base;
  const matchScore = Math.round(clamp(total, 0, 100));
  return { matchScore, rankScore: total + (c.likedMe ? LIKED_ME_BOOST : 0), fits: f };
}

module.exports = {
  score,
  fits,
  tasteScore,
  tasteFits,
  tasteMix,
  personalizationLevel,
  blendWeights,
  usableWeights,
  goalFit,
  lifestyleFit,
  heightFit,
  GOAL_GROUP,
  DEFAULT_WEIGHTS,
  ADJUSTABLE,
  TASTE_PARTS,
  TASTE_VERSION,
  LIFESTYLE_KEYS,
  MIN_SWIPES,
  LIKED_ME_BOOST,
  DEFAULT_RADIUS_KM,
};
