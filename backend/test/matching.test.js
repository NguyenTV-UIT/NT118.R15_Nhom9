/**
 * Test thuật toán gợi ý (matching.js + phần học gu thuần trong taste.js) - không cần database.
 *   npm test
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

// taste.js require config/db (cần MySQL) -> thay bằng module giả, vì ở đây chỉ test các hàm thuần
const dbPath = require.resolve(path.join(__dirname, '../src/config/db'));
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: async () => [] } };

const matching = require('../src/modules/home/matching');
const { learnTaste } = require('../src/modules/home/taste');

const NOW = new Date().toISOString();
const me = {
  age: 22,
  interestCount: 3,
  radiusKm: 50,
  goal: 'serious',
  smoking: 'never',
  drinking: 'sometimes',
  exercise: 'weekly',
  education: 'university_student',
  heightPref: null,
};
const candidate = (extra = {}) => ({
  distanceKm: 5,
  commonInterests: 1,
  interestIds: [1, 2],
  lastActiveAt: NOW,
  age: 22,
  heightCm: 165,
  goal: 'serious',
  smoking: 'never',
  drinking: 'sometimes',
  exercise: 'weekly',
  education: 'bachelor',
  hasPhoto: true,
  hasBio: true,
  interestCount: 2,
  likedMe: false,
  ...extra,
});
const finite = (obj) => Object.values(obj).every((v) => typeof v !== 'number' || Number.isFinite(v));

test('trọng số mặc định có đủ 8 yếu tố và tổng = 100', () => {
  const w = matching.DEFAULT_WEIGHTS;
  assert.deepEqual(Object.keys(w).sort(), ['activity', 'age', 'completeness', 'distance', 'goal', 'height', 'interests', 'lifestyle']);
  assert.equal(Object.values(w).reduce((s, x) => s + x, 0), 100);
});

test('mục tiêu hẹn hò: cùng mục tiêu > cùng nhóm > lệch hẳn; thiếu dữ liệu = trung lập', () => {
  assert.equal(matching.goalFit('serious', 'serious'), 1);
  assert.equal(matching.goalFit('marriage', 'serious'), 0.85);
  assert.ok(matching.goalFit('casual', 'serious') <= 0.1);
  assert.equal(matching.goalFit('casual', 'serious'), matching.goalFit('serious', 'casual'), 'đối xứng');
  assert.equal(matching.goalFit(null, 'serious'), 0.5);
  assert.equal(matching.goalFit('serious', 'khong_co'), 0.5);
});

test('lối sống: giống nhau = 1, người không hút thuốc với người hút thường xuyên = thấp', () => {
  assert.equal(matching.lifestyleFit(candidate({ education: 'university_student' }), me), 1);
  const smoker = matching.lifestyleFit({ smoking: 'regularly' }, { smoking: 'never' });
  assert.equal(smoker, 0);
  // Học vấn chênh 1 bậc (đang học đại học - đại học) vẫn coi là hợp
  assert.equal(matching.lifestyleFit({ education: 'bachelor' }, { education: 'university_student' }), 1);
  assert.equal(matching.lifestyleFit({}, me), 0.5, 'chưa khai gì -> trung lập');
  assert.equal(matching.lifestyleFit({ education: 'other' }, { education: 'other' }), 0.5, '"Khác" không có thứ bậc');
});

test('chiều cao: trong khoảng = 1, lệch 5 cm = 0.5, chưa đặt khoảng = trung lập', () => {
  const pref = { min: 160, max: 175 };
  assert.equal(matching.heightFit(170, pref), 1);
  assert.equal(matching.heightFit(180, pref), 0.5);
  assert.equal(matching.heightFit(150, pref), 0);
  assert.equal(matching.heightFit(null, pref), 0.3);
  assert.equal(matching.heightFit(190, null), 0.5);
  assert.equal(matching.heightFit(158, { min: 160, max: null }), 0.8, 'chỉ đặt 1 đầu');
});

test('điểm cơ bản: hợp mục tiêu, lối sống, chiều cao thì xếp trên (các yếu tố khác như nhau)', () => {
  const viewer = { ...me, heightPref: { min: 160, max: 175 } };
  const good = matching.score(candidate(), viewer);
  const goalOff = matching.score(candidate({ goal: 'casual' }), viewer);
  const lifestyleOff = matching.score(candidate({ smoking: 'regularly', drinking: 'often', exercise: 'never' }), viewer);
  const heightOff = matching.score(candidate({ heightCm: 190 }), viewer);
  assert.ok(good.matchScore > goalOff.matchScore, `mục tiêu ${good.matchScore} > ${goalOff.matchScore}`);
  assert.ok(good.matchScore > lifestyleOff.matchScore, `lối sống ${good.matchScore} > ${lifestyleOff.matchScore}`);
  assert.ok(good.matchScore > heightOff.matchScore, `chiều cao ${good.matchScore} > ${heightOff.matchScore}`);
  assert.ok(good.matchScore <= 100 && goalOff.matchScore >= 0);
});

test('chưa đặt khoảng chiều cao: chiều cao không làm đổi thứ tự', () => {
  const a = matching.score(candidate({ heightCm: 150 }), me);
  const b = matching.score(candidate({ heightCm: 190 }), me);
  assert.equal(a.matchScore, b.matchScore);
});

test('gu lưu theo công thức cũ (3 yếu tố, không có v) bị bỏ qua, không sinh NaN', () => {
  const oldTaste = {
    swipeCount: 60,
    ageMean: 22,
    ageStd: 2,
    distanceMean: 10,
    interestAffinity: {},
    weights: { interests: 40, distance: 20, age: 10, activity: 20, completeness: 10, mix: { age: 0.5, distance: 0.3, interests: 0.2 } },
  };
  assert.deepEqual(matching.blendWeights(oldTaste.weights, 0.7), { ...matching.DEFAULT_WEIGHTS });
  const s = matching.score(candidate(), me, oldTaste);
  assert.ok(Number.isFinite(s.matchScore) && Number.isFinite(s.rankScore));
  const mix = matching.tasteMix(oldTaste);
  assert.equal(Object.keys(mix).length, matching.TASTE_PARTS.length);
});

/** Lịch sử quẹt giả: thích người cao ≥ 175 cm muốn mối quan hệ nghiêm túc, bỏ qua người thấp / chỉ muốn kết bạn. */
function tallLoverHistory() {
  const swipes = [];
  for (let i = 0; i < 30; i++) {
    const tall = i % 2 === 0;
    swipes.push({
      liked: tall,
      age: 21 + (i % 4),
      distanceKm: 3 + (i % 10),
      heightCm: tall ? 176 + (i % 6) : 156 + (i % 6),
      goal: tall ? (i % 4 === 0 ? 'serious' : 'long_term') : 'friendship',
      smoking: 'never',
      drinking: 'sometimes',
      exercise: 'weekly',
      education: 'bachelor',
      interestIds: [1 + (i % 3), 4],
    });
  }
  return swipes;
}

test('học gu: nhận ra người dùng thích người cao và mục tiêu nghiêm túc', () => {
  const t = learnTaste(tallLoverHistory(), { ...me, interestIds: [1, 2, 3] });
  assert.ok(t.heightMean >= 176 && t.heightMean <= 181, `heightMean = ${t.heightMean}`);
  assert.ok(t.goalAffinity.friendship < 0, 'ít like người chỉ muốn kết bạn');
  assert.ok((t.goalAffinity.serious ?? 0) > 0 || (t.goalAffinity.long_term ?? 0) > 0, 'hay like người nghiêm túc / lâu dài');
  assert.equal(t.weights.v, matching.TASTE_VERSION);
  assert.ok(t.weights.goal > matching.DEFAULT_WEIGHTS.goal, `trọng số mục tiêu tăng: ${t.weights.goal}`);
  const adjustable = matching.ADJUSTABLE.reduce((s, k) => s + t.weights[k], 0);
  const defaults = matching.ADJUSTABLE.reduce((s, k) => s + matching.DEFAULT_WEIGHTS[k], 0);
  assert.ok(Math.abs(adjustable - defaults) < 0.5, 'tổng trọng số giữ nguyên = 100');
  const mixSum = matching.TASTE_PARTS.reduce((s, k) => s + t.weights.mix[k], 0);
  assert.ok(Math.abs(mixSum - 1) < 0.02, `tỉ trọng điểm gu cộng lại = 1 (${mixSum})`);
  assert.ok(t.weights.mix.height > t.weights.mix.distance, 'chiều cao phân biệt like / pass rõ hơn khoảng cách');
});

test('sau khi học gu: người cao, nghiêm túc xếp trên người thấp, chỉ muốn kết bạn', () => {
  const t = learnTaste(tallLoverHistory(), { ...me, interestIds: [1, 2, 3] });
  const tall = matching.score(candidate({ heightCm: 178, goal: 'long_term' }), me, t);
  const short = matching.score(candidate({ heightCm: 157, goal: 'friendship' }), me, t);
  assert.ok(tall.matchScore > short.matchScore, `${tall.matchScore} > ${short.matchScore}`);
});

test('học gu khi hồ sơ thiếu chiều cao / mục tiêu / lối sống: không lỗi, không NaN', () => {
  const swipes = tallLoverHistory().map((s) => ({ ...s, heightCm: null, goal: null, smoking: null, drinking: null, exercise: null, education: null }));
  const t = learnTaste(swipes, { age: 22, interestIds: [1], radiusKm: 50 });
  assert.equal(t.heightMean, null);
  assert.deepEqual(t.goalAffinity, {});
  assert.ok(finite(t.weights) && finite(t.weights.mix));
  const s = matching.score(candidate({ heightCm: null, goal: null }), { age: 22, interestCount: 1, radiusKm: 50 }, t);
  assert.ok(Number.isFinite(s.matchScore));
});

test('ít dữ liệu (< 3 like hoặc < 3 pass): chưa học trọng số', () => {
  const t = learnTaste(tallLoverHistory().slice(0, 4), me);
  assert.equal(t.weights, null);
});
