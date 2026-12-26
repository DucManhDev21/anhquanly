-- Chạy: npx wrangler d1 execute quan-gia-db --remote --file=schema.sql

-- 1) Cảnh cáo
CREATE TABLE IF NOT EXISTS warns (
  chat_id     INTEGER NOT NULL,
  user_id     INTEGER NOT NULL,
  count       INTEGER NOT NULL DEFAULT 0,
  last_reason TEXT,
  updated_at  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (chat_id, user_id)
);

-- 2) Thống kê chat: topchat, vibe, chống spam, tìm người theo @username
CREATE TABLE IF NOT EXISTS chat_stats (
  chat_id      INTEGER NOT NULL,
  user_id      INTEGER NOT NULL,
  name         TEXT    NOT NULL DEFAULT '',
  username     TEXT,
  messages     INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL DEFAULT 0,
  window_count INTEGER NOT NULL DEFAULT 0,
  last_seen    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (chat_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_chat_stats_top  ON chat_stats (chat_id, messages DESC);
CREATE INDEX IF NOT EXISTS idx_chat_stats_seen ON chat_stats (chat_id, last_seen);
CREATE INDEX IF NOT EXISTS idx_chat_stats_user ON chat_stats (chat_id, username);

-- 3) Nhật ký vi phạm và hành động quản trị
CREATE TABLE IF NOT EXISTS mod_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id    INTEGER NOT NULL,
  user_id    INTEGER,
  action     TEXT    NOT NULL,
  reason     TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mod_logs_chat ON mod_logs (chat_id, created_at);

-- 4) Cấu hình từng nhóm
CREATE TABLE IF NOT EXISTS groups_config (
  chat_id      INTEGER PRIMARY KEY,
  title        TEXT    NOT NULL DEFAULT '',
  city         TEXT,
  reminders_on INTEGER NOT NULL DEFAULT 0,
  anti_link    INTEGER NOT NULL DEFAULT 0,
  anti_spam    INTEGER NOT NULL DEFAULT 1,
  anti_badword INTEGER NOT NULL DEFAULT 0,
  badwords     TEXT    NOT NULL DEFAULT '',
  updated_at   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_groups_reminders ON groups_config (reminders_on);
