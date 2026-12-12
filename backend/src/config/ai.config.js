/**
 * ============================================================================
 *  CẤU HÌNH "GỢI Ý BẰNG AI" (màn Bộ lọc -> công tắc "Gợi ý bằng AI")
 * ============================================================================
 *
 *  ┌──────────────────────────────────────────────────────────────────────┐
 *  │  CHỖ ĐỂ KEY GOOGLE AI STUDIO                                         │
 *  │                                                                      │
 *  │  1. Lấy key tại https://aistudio.google.com/apikey  (Create API key) │
 *  │  2. Mở file backend/.env trên server (EC2), điền vào dòng:           │
 *  │                                                                      │
 *  │         GEMINI_API_KEY=<dán key vào đây>                             │
 *  │                                                                      │
 *  │  3. pm2 restart dating-api                                           │
 *  │                                                                      │
 *  │  Để key trong .env (đã có trong .gitignore), KHÔNG dán thẳng vào     │
 *  │  file code này: push lên GitHub là lộ key, Google sẽ tự khoá key.    │
 *  └──────────────────────────────────────────────────────────────────────┘
 *
 *  Chưa có key -> app vẫn chạy bình thường, bật AI thì trả kết quả thuật toán gốc
 *  kèm meta.ai.reason = "Chưa cấu hình GEMINI_API_KEY".
 */
require('./env'); // nạp backend/.env (dotenv) trước khi đọc biến môi trường

const num = (v, def) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? def : Number(v));

module.exports = {
  // >>> KEY GOOGLE AI STUDIO: đọc từ biến môi trường GEMINI_API_KEY trong backend/.env <<<
  geminiApiKey: process.env.GEMINI_API_KEY || '',

  // Model đọc tiêu chí + chọn người. Bản "flash-lite" nhanh, rẻ, có gói miễn phí - đủ cho đồ án
  model: process.env.AI_MODEL || 'gemini-3.5-flash-lite',

  // Model dự phòng, thử lần lượt khi model chính hết lượt (429), quá tải (5xx) hoặc không tồn tại (404).
  // Ghi tên model đúng như trên AI Studio, cách nhau bằng dấu phẩy. Để trống = không dự phòng.
  // Mỗi model có hạn mức miễn phí riêng, nên thêm dự phòng cũng là có thêm lượt gọi.
  fallbackModels: (process.env.AI_MODEL_FALLBACKS || '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean),

  // Model vừa bị 429 / 5xx thì tạm bỏ qua bấy nhiêu giây, đi thẳng tới model dự phòng cho nhanh
  modelCooldownSeconds: num(process.env.AI_MODEL_COOLDOWN_SECONDS, 60),

  // Số ứng viên (đã qua bộ lọc, lấy theo điểm thuật toán gốc) gửi cho AI đọc mỗi lần tìm.
  // Nhiều hơn = chọn kỹ hơn nhưng chậm & tốn token hơn.
  maxCandidates: num(process.env.AI_MAX_CANDIDATES, 40),

  // Quá thời gian -> trả kết quả thuật toán gốc. App đang chờ tối đa 15 giây nên để dưới 15000
  timeoutMs: num(process.env.AI_TIMEOUT_MS, 10000),

  // Cùng người xem + cùng tiêu chí + cùng danh sách ứng viên thì dùng lại kết quả (đỡ gọi AI, đỡ tốn quota)
  cacheSeconds: num(process.env.AI_CACHE_SECONDS, 600),

  // Đặt AI_ENABLED=false để tắt hẳn (công tắc trên app vẫn hiện nhưng luôn dùng thuật toán gốc)
  enabled: process.env.AI_ENABLED !== 'false',
};
