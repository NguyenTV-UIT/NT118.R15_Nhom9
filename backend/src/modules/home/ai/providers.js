/**
 * NHÀ CUNG CẤP AI
 *   gemini : embedding bằng Gemini API (gemini-embedding-001, hiểu tiếng Việt), đọc câu mô tả bằng model chat
 *   local  : vector "túi từ khoá" băm (hashing trick) chạy ngay trên server - không cần API key, không gửi dữ liệu ra
 *            ngoài. Kém "hiểu nghĩa" hơn Gemini nhưng đủ để demo, chạy test và làm phương án dự phòng.
 *   off    : tắt AI
 * Gọi Gemini bằng fetch có sẵn của Node (>= 18), không thêm thư viện.
 */
const env = require('../../../config/env');
const { normalize } = require('./vector');

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const GEMINI_BATCH = 100; // tối đa 100 đoạn văn mỗi lần gọi batchEmbedContents
const LOCAL_DIMS = 512;

class AiUnavailableError extends Error {}

// ── local: hashing trick ─────────────────────────────────────────────────
const stripAccents = (s) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');

function tokenize(text) {
  const words = stripAccents(String(text).toLowerCase())
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);
  const tokens = [...words];
  // Cặp từ liền nhau ("leo nui", "doc sach") - tiếng Việt nhiều từ ghép nên cặp từ mang nghĩa hơn từ đơn
  for (let i = 0; i + 1 < words.length; i++) tokens.push(`${words[i]}_${words[i + 1]}`);
  return tokens;
}

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function localEmbed(text, dims = LOCAL_DIMS) {
  const v = new Float32Array(dims);
  for (const t of tokenize(text)) {
    const h = fnv1a(t);
    const weight = t.includes('_') ? 1.5 : 1;
    v[h % dims] += (h & 0x80000000 ? -1 : 1) * weight;
  }
  return normalize(v);
}

// ── gemini ───────────────────────────────────────────────────────────────
async function geminiFetch(path, body, signal) {
  if (!env.ai.geminiApiKey) throw new AiUnavailableError('Chưa cấu hình GEMINI_API_KEY');
  const res = await fetch(`${GEMINI_BASE}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.ai.geminiApiKey },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 200);
    throw new AiUnavailableError(`Gemini ${res.status}: ${detail}`);
  }
  return res.json();
}

async function geminiEmbed(texts, signal) {
  const model = env.ai.embedModel;
  const out = [];
  for (let i = 0; i < texts.length; i += GEMINI_BATCH) {
    const chunk = texts.slice(i, i + GEMINI_BATCH);
    const data = await geminiFetch(
      `${model}:batchEmbedContents`,
      {
        requests: chunk.map((text) => ({
          model: `models/${model}`,
          content: { parts: [{ text }] },
          taskType: 'SEMANTIC_SIMILARITY', // so hồ sơ với hồ sơ và với câu mô tả -> dùng chung 1 loại
          outputDimensionality: env.ai.embedDims,
        })),
      },
      signal,
    );
    const list = data.embeddings || [];
    if (list.length !== chunk.length) throw new AiUnavailableError('Gemini trả thiếu embedding');
    // Số chiều < 3072 thì Gemini không tự chuẩn hoá -> chuẩn hoá lại
    for (const e of list) out.push(normalize(e.values));
  }
  return out;
}

/** Gọi model chat, bắt buộc trả JSON đúng schema. Trả về object đã parse. */
async function geminiJson({ system, user, schema }, signal) {
  const model = env.ai.chatModel;
  if (!model) throw new AiUnavailableError('Chưa cấu hình AI_CHAT_MODEL');
  const data = await geminiFetch(
    `${model}:generateContent`,
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: schema },
    },
    signal,
  );
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  try {
    return JSON.parse(text);
  } catch {
    throw new AiUnavailableError('Model trả về JSON không hợp lệ');
  }
}

// ── giao diện chung ──────────────────────────────────────────────────────
function current() {
  const name = env.ai.provider;
  if (name === 'gemini') {
    return {
      name,
      // Đổi model / số chiều thì key đổi -> vector cũ tự bị tính lại
      modelKey: `gemini:${env.ai.embedModel}:${env.ai.embedDims}`,
      embed: geminiEmbed,
      canParseQuery: Boolean(env.ai.chatModel && env.ai.geminiApiKey),
      json: geminiJson,
    };
  }
  if (name === 'local') {
    return {
      name,
      modelKey: `local:hash:${LOCAL_DIMS}`,
      embed: async (texts) => texts.map((t) => localEmbed(t)),
      canParseQuery: false, // local đọc câu mô tả bằng so khớp nhãn (queryParser.parseLocal)
      json: null,
    };
  }
  return null; // off
}

module.exports = { current, localEmbed, tokenize, stripAccents, AiUnavailableError, LOCAL_DIMS };
