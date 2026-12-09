-- v5: thuật toán gợi ý xét thêm chiều cao, mục tiêu hẹn hò, lối sống
--   preferences: khoảng chiều cao mong muốn (chỉ dùng để chấm điểm, không loại ai)
--   user_taste : gu chiều cao & độ ưa thích từng mục tiêu hẹn hò học từ lịch sử quẹt

ALTER TABLE preferences
  ADD COLUMN min_height SMALLINT UNSIGNED NULL AFTER max_distance_km,
  ADD COLUMN max_height SMALLINT UNSIGNED NULL AFTER min_height;

ALTER TABLE user_taste
  ADD COLUMN height_mean   DECIMAL(5,2) NULL AFTER distance_mean,
  ADD COLUMN height_std    DECIMAL(5,2) NULL AFTER height_mean,
  ADD COLUMN goal_affinity JSON         NULL AFTER interest_affinity;

-- Gu cũ tính theo 3 yếu tố, không còn khớp công thức mới: xoá để hệ thống tự học lại từ lịch sử quẹt
-- (lịch sử quẹt trong bảng swipes vẫn giữ nguyên, gu được tính lại ở lượt quẹt kế tiếp)
DELETE FROM user_taste;
