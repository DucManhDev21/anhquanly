/**
 * Kiểm duyệt: lọc link, từ khóa, chống spam theo tần suất, cảnh cáo 3 lần thì câm 1 giờ.
 * Admin và OWNER_ID luôn được bỏ qua.
 */
import { deleteMessage, escapeHtml, foldVi, isChatAdmin, mention, muteUser, nowSec, say } from './telegram.js';
import { addWarn, logMod, resetWarns } from './db.js';

export const SPAM_WINDOW_SEC = 10; // cửa sổ đo tần suất
export const SPAM_LIMIT = 7;       // quá 7 tin trong 10 giây là spam
export const WARN_LIMIT = 3;       // 3 cảnh cáo thì bị câm
export const AUTO_MUTE_SEC = 3600; // câm 1 giờ

const LINK_RE = /(https?:\/\/|www\.|t\.me\/|telegram\.me\/|\b[a-z0-9-]+\.(com|net|org|xyz|top|click|info|vip|live|site|online|shop|bet|io|me|vn|cc|ru)\b)/i;

/** Trả về vi phạm đầu tiên tìm được, hoặc null. */
export function detectViolation(msg, cfg) {
  const text = msg.text || msg.caption || '';
  const lower = foldVi(text);

  if (cfg.anti_link) {
    const entities = msg.entities || msg.caption_entities || [];
    const hasLinkEntity = entities.some((e) => e.type === 'url' || e.type === 'text_link');
    if (hasLinkEntity || LINK_RE.test(text)) {
      return { type: 'link', reason: 'Gửi link không được phép' };
    }
  }

  if (cfg.anti_badword && cfg.badwords) {
    const words = cfg.badwords
      .split(',')
      .map((w) => foldVi(w.trim()))
      .filter(Boolean);
    if (words.some((w) => lower.includes(w))) {
      return { type: 'badword', reason: 'Dùng từ khóa bị cấm' };
    }
  }

  return null;
}

/** Cảnh cáo một người dùng. Đủ WARN_LIMIT thì tự câm và reset bộ đếm. */
export async function applyWarn(env, msg, user, reason = 'Không nêu lý do') {
  const chatId = msg.chat.id;
  const count = await addWarn(env, chatId, user.id, reason);
  await logMod(env, chatId, user.id, 'warn', reason);

  if (count >= WARN_LIMIT) {
    await muteUser(env, chatId, user.id, nowSec() + AUTO_MUTE_SEC);
    await resetWarns(env, chatId, user.id);
    await logMod(env, chatId, user.id, 'auto_mute', `Đủ ${WARN_LIMIT} cảnh cáo`);
    return say(
      env,
      msg,
      `🔇 ${mention(user)} đủ <b>${WARN_LIMIT}/${WARN_LIMIT}</b> cảnh cáo nên bị câm 1 tiếng. Ngoan nha! 🤐`
    );
  }

  return say(
    env,
    msg,
    `⚠️ ${mention(user)} nhận cảnh cáo <b>${count}/${WARN_LIMIT}</b>\n📝 Lý do: ${escapeHtml(reason)}`
  );
}

/**
 * Chạy kiểm duyệt cho một tin nhắn nhóm.
 * Trả về true nếu tin đã bị xử lý (xóa), để index.js dừng lại.
 */
export async function moderate(env, msg, cfg, windowCount) {
  const user = msg.from;
  if (!user || user.is_bot) return false;

  const violation = detectViolation(msg, cfg);
  const spam = cfg.anti_spam && windowCount >= SPAM_LIMIT;
  if (!violation && !spam) return false;

  // Chỉ gọi getChatMember khi thật sự có vi phạm, để tiết kiệm request
  if (await isChatAdmin(env, msg.chat.id, user.id)) return false;

  await deleteMessage(env, msg.chat.id, msg.message_id);

  if (violation) {
    await applyWarn(env, msg, user, violation.reason);
  } else if (windowCount === SPAM_LIMIT) {
    // Chỉ cảnh cáo đúng một lần khi vừa chạm ngưỡng, các tin sau chỉ bị xóa âm thầm
    await applyWarn(env, msg, user, 'Spam tin nhắn quá nhanh');
  }

  return true;
}
