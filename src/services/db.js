/**
 * Lớp truy cập D1 (BOT_DB). Mọi câu SQL dùng tham số ?N, không ghép chuỗi từ người dùng.
 */
const nowSec = () => Math.floor(Date.now() / 1000);

const EDITABLE_GROUP_FIELDS = new Set([
  'city',
  'reminders_on',
  'anti_link',
  'anti_spam',
  'anti_badword',
  'badwords',
]);

/** Đăng ký nhóm vào groups_config nếu chưa có (chỉ ghi khi nhóm mới). */
export async function ensureGroup(env, chat) {
  await env.BOT_DB.prepare(
    `INSERT OR IGNORE INTO groups_config (chat_id, title, updated_at) VALUES (?1, ?2, ?3)`
  )
    .bind(chat.id, chat.title || '', nowSec())
    .run();
}

export async function getGroupConfig(env, chatId) {
  const row = await env.BOT_DB.prepare(`SELECT * FROM groups_config WHERE chat_id = ?1`)
    .bind(chatId)
    .first();
  return {
    chat_id: chatId,
    city: row?.city || env.DEFAULT_CITY || 'Hải Phòng',
    reminders_on: row?.reminders_on === 1,
    anti_link: row?.anti_link === 1,
    anti_spam: row ? row.anti_spam === 1 : true,
    anti_badword: row?.anti_badword === 1,
    badwords: row?.badwords || '',
  };
}

/** Cập nhật một cột cấu hình. Tên cột được kiểm tra qua allowlist. */
export async function updateGroupField(env, chatId, field, value) {
  if (!EDITABLE_GROUP_FIELDS.has(field)) throw new Error(`Cột không hợp lệ: ${field}`);
  await env.BOT_DB.prepare(
    `UPDATE groups_config SET ${field} = ?1, updated_at = ?2 WHERE chat_id = ?3`
  )
    .bind(value, nowSec(), chatId)
    .run();
}

/**
 * Ghi nhận một tin nhắn: tăng tổng số tin và bộ đếm cửa sổ chống spam.
 * Trả về số tin của người này trong cửa sổ hiện tại (windowSec giây).
 */
export async function recordActivity(env, chatId, user, windowSec) {
  const t = nowSec();
  const row = await env.BOT_DB.prepare(
    `INSERT INTO chat_stats (chat_id, user_id, name, username, messages, window_start, window_count, last_seen)
     VALUES (?1, ?2, ?3, ?4, 1, ?5, 1, ?5)
     ON CONFLICT(chat_id, user_id) DO UPDATE SET
       name         = excluded.name,
       username     = excluded.username,
       messages     = chat_stats.messages + 1,
       window_count = CASE WHEN ?5 - chat_stats.window_start > ?6 THEN 1 ELSE chat_stats.window_count + 1 END,
       window_start = CASE WHEN ?5 - chat_stats.window_start > ?6 THEN ?5 ELSE chat_stats.window_start END,
       last_seen    = ?5
     RETURNING window_count`
  )
    .bind(chatId, user.id, user.name || '', user.username ?? null, t, windowSec)
    .first();
  return row?.window_count ?? 0;
}

export async function addWarn(env, chatId, userId, reason) {
  const row = await env.BOT_DB.prepare(
    `INSERT INTO warns (chat_id, user_id, count, last_reason, updated_at)
     VALUES (?1, ?2, 1, ?3, ?4)
     ON CONFLICT(chat_id, user_id) DO UPDATE SET
       count       = warns.count + 1,
       last_reason = excluded.last_reason,
       updated_at  = excluded.updated_at
     RETURNING count`
  )
    .bind(chatId, userId, reason, nowSec())
    .first();
  return row?.count ?? 1;
}

export async function removeWarn(env, chatId, userId) {
  const row = await env.BOT_DB.prepare(
    `UPDATE warns SET count = CASE WHEN count > 0 THEN count - 1 ELSE 0 END, updated_at = ?3
     WHERE chat_id = ?1 AND user_id = ?2
     RETURNING count`
  )
    .bind(chatId, userId, nowSec())
    .first();
  return row?.count ?? 0;
}

export async function resetWarns(env, chatId, userId) {
  await env.BOT_DB.prepare(
    `UPDATE warns SET count = 0, updated_at = ?3 WHERE chat_id = ?1 AND user_id = ?2`
  )
    .bind(chatId, userId, nowSec())
    .run();
}

export async function logMod(env, chatId, userId, action, reason = '') {
  await env.BOT_DB.prepare(
    `INSERT INTO mod_logs (chat_id, user_id, action, reason, created_at) VALUES (?1, ?2, ?3, ?4, ?5)`
  )
    .bind(chatId, userId ?? null, action, String(reason).slice(0, 300), nowSec())
    .run();
}

export async function getTopChat(env, chatId, limit = 10) {
  const { results } = await env.BOT_DB.prepare(
    `SELECT name, username, messages FROM chat_stats
     WHERE chat_id = ?1 ORDER BY messages DESC LIMIT ?2`
  )
    .bind(chatId, limit)
    .all();
  return results || [];
}

export async function countActiveUsers(env, chatId, sinceSec) {
  const row = await env.BOT_DB.prepare(
    `SELECT COUNT(*) AS n FROM chat_stats WHERE chat_id = ?1 AND last_seen >= ?2`
  )
    .bind(chatId, nowSec() - sinceSec)
    .first();
  return row?.n ?? 0;
}

export async function findUserByUsername(env, chatId, username) {
  return env.BOT_DB.prepare(
    `SELECT user_id, name FROM chat_stats
     WHERE chat_id = ?1 AND lower(username) = lower(?2) LIMIT 1`
  )
    .bind(chatId, username)
    .first();
}

export async function listReminderGroups(env, limit) {
  const { results } = await env.BOT_DB.prepare(
    `SELECT chat_id, city FROM groups_config WHERE reminders_on = 1 LIMIT ?1`
  )
    .bind(limit)
    .all();
  return results || [];
}
