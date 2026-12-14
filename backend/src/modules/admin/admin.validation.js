const { z } = require('zod');

const page = z.string().regex(/^[1-9]\d{0,5}$/).default('1').transform(Number);
const id = z.string().regex(/^[1-9]\d{0,19}$/)
  .refine((value) => value.length < 20 || value <= '18446744073709551615');

exports.id = z.object({ id });
exports.reports = z.object({
  page,
  status: z.enum(['pending', 'reviewed', 'dismissed', 'all']).default('pending'),
});
exports.users = z.object({
  page,
  q: z.string().trim().max(100).default(''),
  status: z.enum(['active', 'banned', 'deleted', 'all']).default('all'),
});
exports.reportStatus = z.object({
  status: z.enum(['reviewed', 'dismissed']),
  banUser: z.boolean().default(false),
}).refine((value) => !value.banUser || value.status === 'reviewed', {
  path: ['banUser'],
  message: 'Chỉ khóa tài khoản khi đánh dấu báo cáo đã xử lý.',
});
exports.userStatus = z.object({ status: z.enum(['active', 'banned', 'deleted']) });

// interests.id là INT UNSIGNED
const interestId = z.string().regex(/^[1-9]\d{0,9}$/).refine((value) => Number(value) <= 4294967295);
exports.interestId = z.object({ id: interestId });
exports.interests = z.object({
  page,
  q: z.string().trim().max(50).default(''),
});
exports.interestBody = z.object({ name: z.string().trim().min(1, 'Tên sở thích không được để trống.').max(50) });
