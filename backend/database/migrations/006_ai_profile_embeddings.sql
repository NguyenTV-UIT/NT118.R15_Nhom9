-- v6: Gợi ý bằng AI (lựa chọn thêm ở màn Bộ lọc, chạy song song thuật toán gốc)
--   Lưu vector (embedding) của từng hồ sơ để không phải gọi AI lại mỗi lần tìm kiếm.
--   Tự tính lại khi hồ sơ đổi nội dung (text_hash) hoặc đổi model (model_key).

CREATE TABLE IF NOT EXISTS profile_embeddings (
  user_id     BIGINT UNSIGNED PRIMARY KEY,
  model_key   VARCHAR(64)  NOT NULL,           -- VD gemini:gemini-embedding-001:768 hoặc local:hash:512
  text_hash   CHAR(64)     NOT NULL,           -- sha256 của đoạn văn hồ sơ đã đưa cho AI
  dims        SMALLINT UNSIGNED NOT NULL,
  vector      BLOB         NOT NULL,           -- Float32 little-endian, dims * 4 byte
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_pe_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
