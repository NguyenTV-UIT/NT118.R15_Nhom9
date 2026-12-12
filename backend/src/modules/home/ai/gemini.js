/**
 * Gọi Gemini API (Google AI Studio) và bắt model trả JSON đúng schema.
 * Dùng fetch có sẵn của Node >= 18, không cần cài thêm thư viện.
 *
 * Có model dự phòng (AI_MODEL_FALLBACKS): model chính hết lượt (429), quá tải (5xx) hoặc không tồn tại (404)
 * thì thử model kế tiếp. Model vừa lỗi 429 / 5xx bị tạm bỏ qua một lúc (AI_MODEL_COOLDOWN_SECONDS).
 */
const aiConfig = require('../../../config/ai.config');

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

class AiUnavailableError extends Error {}

/** Lỗi của riêng 1 model: thử model khác có thể được. */
class ModelError extends AiUnavailableError {
  constructor(message, { cooldown = false } = {}) {
    super(message);
    this.cooldown = cooldown;
  }
}

const cooldownUntil = new Map(); // model -> thời điểm (ms) được dùng lại

/** Danh sách model theo thứ tự thử: model chính trước, model đang tạm nghỉ xếp cuối. */
function modelsToTry(now = Date.now()) {
  const all = [...new Set([aiConfig.model, ...(aiConfig.fallbackModels || [])])];
  const ready = all.filter((m) => !(cooldownUntil.get(m) > now));
  const resting = all.filter((m) => cooldownUntil.get(m) > now);
  return [...ready, ...resting];
}

async function callModel(model, { system, user, schema }, signal) {
  let res;
  try {
    res = await fetch(`${BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': aiConfig.geminiApiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: schema },
      }),
      signal,
    });
  } catch (err) {
    // Hết giờ thì dừng hẳn (không thử model khác); lỗi mạng khác cũng không đổi model được
    throw new AiUnavailableError(err.name === 'AbortError' ? 'Quá thời gian chờ AI' : `Không gọi được Gemini: ${err.message}`);
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 200);
    if (res.status === 429) throw new ModelError(`${model}: hết lượt gọi AI miễn phí`, { cooldown: true });
    if (res.status >= 500) throw new ModelError(`${model}: Gemini quá tải (${res.status})`, { cooldown: true });
    if (res.status === 404) throw new ModelError(`${model}: không có model này (kiểm tra tên trên AI Studio)`);
    if (res.status === 401 || res.status === 403) throw new AiUnavailableError(`Key Gemini không hợp lệ (${res.status}): ${detail}`);
    if (res.status === 400) throw new ModelError(`${model}: yêu cầu không hợp lệ (400): ${detail}`);
    throw new AiUnavailableError(`Gemini lỗi ${res.status}: ${detail}`);
  }
  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  try {
    return JSON.parse(text);
  } catch {
    throw new ModelError(`${model}: AI trả về dữ liệu không đúng định dạng`);
  }
}

/**
 * system: hướng dẫn cho model; user: dữ liệu; schema: responseSchema (OpenAPI subset).
 * Trả về object đã parse. out (tuỳ chọn) nhận out.model = model đã trả lời.
 * Mọi model đều lỗi -> AiUnavailableError (lỗi của model cuối cùng).
 */
async function generateJson(req, signal, out = {}) {
  if (!aiConfig.geminiApiKey) throw new AiUnavailableError('Chưa cấu hình GEMINI_API_KEY');
  let lastError;
  for (const model of modelsToTry()) {
    try {
      const json = await callModel(model, req, signal);
      cooldownUntil.delete(model);
      out.model = model;
      return json;
    } catch (err) {
      if (!(err instanceof ModelError)) throw err; // key sai / hết giờ / mất mạng: đổi model cũng vô ích
      if (err.cooldown) cooldownUntil.set(model, Date.now() + aiConfig.modelCooldownSeconds * 1000);
      console.warn('[ai] model lỗi, thử model dự phòng:', err.message);
      lastError = err;
    }
  }
  throw lastError || new AiUnavailableError('Không có model AI nào để gọi');
}

module.exports = { generateJson, AiUnavailableError, _modelsToTry: modelsToTry, _cooldown: cooldownUntil };
