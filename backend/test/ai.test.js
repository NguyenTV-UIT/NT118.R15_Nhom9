/**
 * Test "Gợi ý bằng AI" (src/modules/home/ai) - không cần MySQL, không cần API key (dùng provider local).
 *   npm test
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

// env.js bắt buộc các biến này; test không kết nối DB thật
Object.assign(process.env, { DB_USER: 'test', DB_NAME: 'test', JWT_ACCESS_SECRET: 'test', AI_PROVIDER: 'local' });

// ── DB giả: trả dữ liệu theo câu SQL ─────────────────────────────────────
const fake = { profiles: [], liked: [], interests: ['Đọc sách', 'Leo núi', 'Chơi game', 'Nhiếp ảnh'], inserts: 0 };
const dbPath = require.resolve(path.join(__dirname, '../src/config/db'));
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    query: async (sql, params = []) => {
      if (/FROM interests/.test(sql)) return fake.interests.map((name) => ({ name }));
      if (/FROM swipes/.test(sql)) return fake.liked.map((id) => ({ swiped_id: id }));
      if (/FROM profiles p WHERE p.user_id IN/.test(sql)) {
        const ids = new Set(params[0].map(Number));
        return fake.profiles.filter((p) => ids.has(p.user_id));
      }
      if (/SELECT .* FROM profile_embeddings/.test(sql)) return [];
      if (/INSERT INTO profile_embeddings/.test(sql)) {
        fake.inserts += params[0].length;
        return {};
      }
      return [];
    },
  },
};

const env = require('../src/config/env');
const vector = require('../src/modules/home/ai/vector');
const providers = require('../src/modules/home/ai/providers');
const parser = require('../src/modules/home/ai/queryParser');
const { buildProfileText } = require('../src/modules/home/ai/profileText');
const ai = require('../src/modules/home/ai');

const profile = (user_id, bio, interests, extra = {}) => ({
  user_id,
  bio,
  job_title: null,
  school: null,
  relationship_goal: null,
  smoking: null,
  drinking: null,
  exercise: null,
  education: null,
  interest_names: interests.join('\n'),
  ...extra,
});
const cand = (id, rankScore, c = {}) => ({ row: { id }, c: { age: 24, heightCm: 165, ...c }, rankScore });

// ── vector ───────────────────────────────────────────────────────────────
test('vector: cosine, chuẩn hoá và lưu / đọc BLOB không đổi giá trị', () => {
  assert.equal(vector.cosine([1, 0], [1, 0]), 1);
  assert.equal(vector.cosine([1, 0], [0, 1]), 0);
  assert.equal(vector.cosine([1, 0], [0, 0]), 0);
  const v = vector.normalize([3, 4]);
  assert.ok(Math.abs(v[0] - 0.6) < 1e-6 && Math.abs(v[1] - 0.8) < 1e-6);
  const back = vector.fromBuffer(vector.toBuffer(Float32Array.from([0.25, -1.5, 3])));
  assert.deepEqual(Array.from(back), [0.25, -1.5, 3]);
  assert.equal(vector.weightedMean([{ vec: null, weight: 1 }]), null);
});

// ── provider local ───────────────────────────────────────────────────────
test('local embedding: hồ sơ cùng chủ đề gần nhau hơn hồ sơ khác chủ đề, không phân biệt dấu', () => {
  const q = providers.localEmbed('thích leo núi, cắm trại, đi phượt cuối tuần');
  const near = providers.localEmbed('Mình mê leo núi và cắm trại ngoài trời');
  const far = providers.localEmbed('Thích chơi game online và xem anime');
  assert.ok(vector.cosine(q, near) > vector.cosine(q, far));
  const noAccent = providers.localEmbed('thich leo nui');
  assert.ok(vector.cosine(providers.localEmbed('thích leo núi'), noAccent) > 0.99);
});

// ── đoạn văn hồ sơ ───────────────────────────────────────────────────────
test('đoạn văn hồ sơ chỉ có thông tin công khai, không có cân nặng / ngày sinh / vị trí', () => {
  const text = buildProfileText(
    { bio: 'Hay đọc sách', job_title: 'Dev', smoking: 'never', weight_kg: 50, birthday: '2003-01-01', latitude: 10.8 },
    ['Đọc sách'],
  );
  assert.match(text, /Hay đọc sách/);
  assert.match(text, /Không hút thuốc/);
  assert.doesNotMatch(text, /50|2003|10\.8/);
  assert.equal(buildProfileText({}, []), '');
});

// ── đọc câu mô tả ────────────────────────────────────────────────────────
test('đọc câu mô tả (không cần Gemini): mục tiêu, lối sống, sở thích, tuổi, chiều cao', () => {
  const p = parser.parseLocal('Mình tìm người nghiêm túc, không hút thuốc, thích đọc sách, 22-27 tuổi, cao trên 1m7', fake.interests);
  assert.deepEqual(p.relationshipGoal, ['serious']);
  assert.deepEqual(p.smoking, ['never']);
  assert.deepEqual(p.interests, ['Đọc sách']);
  assert.equal(p.minAge, 22);
  assert.equal(p.maxAge, 27);
  assert.equal(p.minHeight, 170);
  // "không hút thuốc" không bị hiểu nhầm thành hút thuốc; "hút thuốc thường xuyên" thì đúng là regularly
  assert.deepEqual(parser.parseLocal('hút thuốc thường xuyên cũng được', []).smoking, ['regularly']);
  assert.equal(parser.countPrefs(parser.parseLocal('ai cũng được', [])), 0);
});

test('kết quả AI đọc câu luôn được lọc lại: mã lạ, sở thích lạ, số ngoài giới hạn bị bỏ', () => {
  const p = parser.sanitize(
    { smoking: ['never', 'DROP TABLE users'], relationshipGoal: 'serious', interests: ['đọc sách', 'Hack'], minAge: 5, maxAge: 30, minHeight: 190, maxHeight: 160 },
    fake.interests,
  );
  assert.deepEqual(p.smoking, ['never']);
  assert.deepEqual(p.relationshipGoal, [], 'không phải mảng -> bỏ');
  assert.deepEqual(p.interests, ['Đọc sách']);
  assert.equal(p.minAge, undefined);
  assert.equal(p.maxAge, 30);
  assert.deepEqual([p.minHeight, p.maxHeight], [160, 190], 'min > max thì đảo lại');
  assert.deepEqual(parser.sanitize(null), parser.sanitize({}));
});

test('schema gửi Gemini chỉ cho phép mã hợp lệ', () => {
  const schema = parser.buildSchema(fake.interests);
  assert.deepEqual(schema.properties.smoking.items.enum, ['never', 'social', 'sometimes', 'regularly', 'quitting']);
  assert.deepEqual(schema.properties.interests.items.enum, fake.interests);
});

test('tiêu chí mềm: khớp hết = 1, lệch = thấp hơn, không có tiêu chí = null', () => {
  const prefs = parser.parseLocal('không hút thuốc, thích đọc sách', fake.interests);
  const good = parser.prefsFit(prefs, { smoking: 'never', interestNames: new Set(['Đọc sách']) });
  const bad = parser.prefsFit(prefs, { smoking: 'regularly', interestNames: new Set() });
  const unknown = parser.prefsFit(prefs, { smoking: null, interestNames: new Set(['Đọc sách']) });
  assert.equal(good, 1);
  assert.equal(bad, 0);
  assert.ok(unknown > bad && unknown < good, 'chưa khai = trung lập');
  assert.equal(parser.prefsFit(parser.sanitize({}), {}), null);
});

// ── trộn điểm ────────────────────────────────────────────────────────────
test('trộn điểm: (1 − β)·điểm gốc + β·aiScore; người hợp nội dung được đẩy lên', () => {
  const target = vector.normalize([1, 0]);
  const vectors = new Map([
    [1, vector.normalize([0, 1])], // điểm gốc cao nhưng khác hẳn đích
    [2, vector.normalize([1, 0.1])], // điểm gốc thấp hơn chút nhưng rất hợp
  ]);
  const scored = [cand(1, 70), cand(2, 65), cand(3, 60)]; // người 3 không có vector (hồ sơ trống)
  ai.blend(scored, { target, dominant: 'query', vectors, profiles: new Map(), prefs: null, beta: 0.5 });
  assert.equal(scored[1].aiScore, 100);
  assert.equal(scored[0].aiScore, 0);
  assert.equal(scored[2].aiScore, 50, 'không có vector -> trung lập');
  assert.equal(scored[1].finalRank, 0.5 * 65 + 0.5 * 100);
  assert.ok(scored[1].finalRank > scored[0].finalRank);
  assert.equal(scored[1].aiReason, 'AI: hợp với mô tả của bạn');
  assert.equal(scored[0].aiReason, undefined);
});

test('β = 0 thì thứ tự y hệt thuật toán gốc', () => {
  const scored = [cand(1, 80), cand(2, 50)];
  const vectors = new Map([[1, vector.normalize([0, 1])], [2, vector.normalize([1, 0])]]);
  ai.blend(scored, { target: vector.normalize([1, 0]), dominant: 'self', vectors, profiles: new Map(), prefs: null, beta: 0 });
  assert.deepEqual(scored.map((s) => s.finalRank), [80, 50]);
});

test('đích: có câu mô tả thì câu mô tả quyết định; ít lượt like thì dựa vào hồ sơ mình', () => {
  const q = vector.normalize([1, 0, 0]);
  const self = vector.normalize([0, 0, 1]);
  const liked = [vector.normalize([0, 1, 0])];
  const withQuery = ai.buildTarget({ queryVec: q, likedVecs: liked, selfVec: self });
  assert.equal(withQuery.dominant, 'query');
  assert.ok(vector.cosine(withQuery.target, q) > vector.cosine(withQuery.target, self));
  assert.equal(ai.buildTarget({ likedVecs: liked, selfVec: self }).dominant, 'self');
  assert.equal(ai.buildTarget({ likedVecs: Array(10).fill(liked[0]), selfVec: self }).dominant, 'liked');
  assert.equal(ai.buildTarget({}).target, null);
});

// ── rerank đầy đủ (DB giả + provider local) ──────────────────────────────
test('rerank: dùng câu mô tả để đẩy người hợp lên, lưu vector mới, trả meta', async () => {
  fake.profiles = [
    profile(100, 'Sinh viên IT, thích chơi game', ['Chơi game']), // người xem
    profile(1, 'Thích chơi game và thức khuya', ['Chơi game'], { smoking: 'regularly' }),
    profile(2, 'Cuối tuần hay đi leo núi, đọc sách triết học', ['Leo núi', 'Đọc sách'], { smoking: 'never' }),
    profile(3, '', []),
  ];
  fake.liked = [];
  fake.inserts = 0;
  const scored = [
    cand(1, 75, { smoking: 'regularly' }),
    cand(2, 70, { smoking: 'never' }),
    cand(3, 60),
  ];
  const meta = await ai.rerank({ viewerId: 100, scored, query: 'người không hút thuốc, thích leo núi và đọc sách' });
  assert.equal(meta.used, true, meta.reason);
  assert.equal(meta.provider, 'local');
  assert.equal(meta.weight, env.ai.weightWithQuery);
  assert.ok(meta.understood.includes('Không hút thuốc'));
  assert.equal(meta.embeddings.created, 3, 'người xem + 2 hồ sơ có nội dung');
  assert.equal(meta.embeddings.empty, 1);
  assert.equal(fake.inserts, 3);
  const by = Object.fromEntries(scored.map((s) => [s.row.id, s]));
  assert.ok(by[2].aiScore > by[1].aiScore);
  assert.ok(by[2].finalRank > by[1].finalRank, 'AI đưa người hợp mô tả lên trên dù điểm gốc thấp hơn');
  assert.equal(by[2].aiReason, 'AI: khớp mô tả của bạn');
});

test('rerank: AI tắt / lỗi / quá thời gian -> giữ thứ tự gốc, không throw', async () => {
  const original = providers.current;
  try {
    providers.current = () => null;
    const off = await ai.rerank({ viewerId: 100, scored: [cand(1, 50)], query: null });
    assert.deepEqual([off.enabled, off.used], [false, false]);

    providers.current = () => ({ name: 'gemini', modelKey: 'x', canParseQuery: false, embed: async () => { throw new Error('500'); } });
    const scored = [cand(1, 50), cand(2, 40)];
    const failed = await ai.rerank({ viewerId: 100, scored, query: 'leo núi' });
    assert.equal(failed.used, false);
    assert.ok(scored.every((s) => s.finalRank === undefined));

    env.ai.timeoutMs = 30;
    providers.current = () => ({ name: 'gemini', modelKey: 'x', canParseQuery: false, embed: () => new Promise(() => {}) });
    const slow = await ai.rerank({ viewerId: 100, scored: [cand(1, 50)], query: 'leo núi' });
    assert.equal(slow.used, false);
    assert.match(slow.reason, /thuật toán gốc/);
  } finally {
    providers.current = original;
    env.ai.timeoutMs = 2500;
  }
});
