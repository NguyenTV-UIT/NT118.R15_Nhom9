const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const ApiError = require('../utils/ApiError');

const UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

const storage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ALLOWED[file.mimetype]}`),
});

const multerImage = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED[file.mimetype]) return cb(null, true);
    cb(ApiError.badRequest('Chỉ chấp nhận ảnh JPG, PNG hoặc WEBP'));
  },
});

/** Đúng là ảnh JPG / PNG / WebP không - xem vài byte đầu file (mimetype do app tự khai, không tin được). */
function looksLikeImage(head) {
  const jpg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const png = head.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const webp = head.slice(0, 4).toString('ascii') === 'RIFF' && head.slice(8, 12).toString('ascii') === 'WEBP';
  return jpg || png || webp;
}

/** Sau khi multer lưu file: không phải ảnh thật thì xoá file và báo lỗi. */
async function verifyImageContent(req, res, next) {
  if (!req.file) return next();
  let head = Buffer.alloc(0);
  try {
    const fh = await fs.promises.open(req.file.path, 'r');
    try {
      const buf = Buffer.alloc(12);
      const { bytesRead } = await fh.read(buf, 0, 12, 0);
      head = buf.slice(0, bytesRead);
    } finally {
      await fh.close();
    }
  } catch {
    /* đọc lỗi -> coi như không hợp lệ */
  }
  if (head.length >= 12 && looksLikeImage(head)) return next();
  await fs.promises.unlink(req.file.path).catch(() => {});
  next(ApiError.badRequest('File tải lên không phải ảnh JPG, PNG hoặc WEBP hợp lệ'));
}

// Dùng như multer: uploadImage.single('photo') -> [nhận file, kiểm tra nội dung file]
const uploadImage = {
  single: (field) => [multerImage.single(field), verifyImageContent],
};

module.exports = { uploadImage, UPLOAD_DIR, looksLikeImage };
