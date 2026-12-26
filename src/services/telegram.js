/**
 * Bọc Telegram Bot API: gửi tin, parse lệnh, kiểm tra quyền, mute/ban, escape HTML.
 * Quy tắc: mọi lỗi đều được bắt, không ném exception ra ngoài để Worker không bị sập.
 */
import { findUserByUsername } from './db.js';

const API_BASE = 'https://api.telegram.org';

export const nowSec = () => Math.floor(Date.now() / 1000);
export const pick = (list) => list[Math.floor(Math.random() * list.length)];
export const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

/** Escape để đưa nội dung người dùng vào parse_mode HTML an toàn. */
export function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Bỏ thẻ HTML, dùng làm phương án dự phòng khi Telegram không parse được HTML. */
export function stripHtml(html = '') {
  return String(html)
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

/** Bỏ dấu tiếng Việt và viết thường, dùng để so khớp lệnh và từ khóa. */
export function foldVi(text = '') {
  return String(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export function displayName(user = {}) {
  const full = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
  return full || user.username || String(user.id ?? '???');
}

export function mentionById(id, name) {
  return `<a href="tg://user?id=${Number(id)}">${escapeHtml(name)}</a>`;
}

export function mention(user = {}) {
  return mentionById(user.id, displayName(user));
}

/**
 * Tách lệnh: "/warn@Bot lý do" -> { cmd: 'warn', bot: 'Bot', args: 'lý do' }
 */
export function parseCommand(text = '') {
  const match = String(text).match(/^\/([A-Za-z0-9_]{1,32})(?:@([A-Za-z0-9_]{3,64}))?(?:\s+([\s\S]*))?$/);
  if (!match) return null;
  return {
    cmd: match[1].toLowerCase(),
    bot: match[2] || null,
    args: (match[3] || '').trim(),
  };
}

export function isAdminStatus(status) {
  return status === 'creator' || status === 'administrator';
}

export async function callApi(env, method, body = {}) {
  try {
    const res = await fetch(`${API_BASE}/bot${env.BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({ ok: false, description: 'Phản hồi không phải JSON' }));
    if (!data.ok) console.warn(`[telegram] ${method}: ${data.description}`);
    return data;
  } catch (err) {
    console.error(`[telegram] ${method} lỗi mạng:`, err);
    return { ok: false, description: String(err?.message || err) };
  }
}

/** Gửi tin HTML. Nếu Telegram không parse được HTML thì gửi lại dạng chữ thường. */
export async function sendMessage(env, chatId, text, extra = {}) {
  const body = {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    ...extra,
  };
  const res = await callApi(env, 'sendMessage', body);
  if (!res.ok && /can't parse entities/i.test(res.description || '')) {
    return callApi(env, 'sendMessage', { ...body, text: stripHtml(text), parse_mode: undefined });
  }
  return res;
}

/** Gửi tin vào đúng chủ đề (topic) nếu nhóm bật Forum. */
export function say(env, msg, text, extra = {}) {
  const thread = msg.message_thread_id ? { message_thread_id: msg.message_thread_id } : {};
  return sendMessage(env, msg.chat.id, text, { ...thread, ...extra });
}

/** Trả lời (reply) đúng tin nhắn gốc. */
export function reply(env, msg, text, extra = {}) {
  const thread = msg.message_thread_id ? { message_thread_id: msg.message_thread_id } : {};
  return sendMessage(env, msg.chat.id, text, {
    reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true },
    ...thread,
    ...extra,
  });
}

export const deleteMessage = (env, chatId, messageId) =>
  callApi(env, 'deleteMessage', { chat_id: chatId, message_id: messageId });

export const deleteMessages = (env, chatId, ids) =>
  callApi(env, 'deleteMessages', { chat_id: chatId, message_ids: ids.slice(0, 100) });

export const getChatMember = (env, chatId, userId) =>
  callApi(env, 'getChatMember', { chat_id: chatId, user_id: userId });

/** Kiểm tra creator/administrator. OWNER_ID (secret) luôn được coi là admin. */
export async function isChatAdmin(env, chatId, userId) {
  if (env.OWNER_ID && String(userId) === String(env.OWNER_ID)) return true;
  const res = await getChatMember(env, chatId, userId);
  return Boolean(res.ok && isAdminStatus(res.result?.status));
}

const MUTED_PERMS = {
  can_send_messages: false,
  can_send_audios: false,
  can_send_documents: false,
  can_send_photos: false,
  can_send_videos: false,
  can_send_video_notes: false,
  can_send_voice_notes: false,
  can_send_polls: false,
  can_send_other_messages: false,
  can_add_web_page_previews: false,
};

const FREE_PERMS = {
  can_send_messages: true,
  can_send_audios: true,
  can_send_documents: true,
  can_send_photos: true,
  can_send_videos: true,
  can_send_video_notes: true,
  can_send_voice_notes: true,
  can_send_polls: true,
  can_send_other_messages: true,
  can_add_web_page_previews: true,
  can_invite_users: true,
};

export const muteUser = (env, chatId, userId, untilDate) =>
  callApi(env, 'restrictChatMember', {
    chat_id: chatId,
    user_id: userId,
    permissions: MUTED_PERMS,
    use_independent_chat_permissions: true,
    until_date: untilDate,
  });

export const unmuteUser = (env, chatId, userId) =>
  callApi(env, 'restrictChatMember', {
    chat_id: chatId,
    user_id: userId,
    permissions: FREE_PERMS,
    use_independent_chat_permissions: true,
  });

export const banUser = (env, chatId, userId) =>
  callApi(env, 'banChatMember', { chat_id: chatId, user_id: userId, revoke_messages: false });

export const unbanUser = (env, chatId, userId) =>
  callApi(env, 'unbanChatMember', { chat_id: chatId, user_id: userId, only_if_banned: true });

export const setLock = (env, chatId, locked) =>
  callApi(env, 'setChatPermissions', {
    chat_id: chatId,
    permissions: locked ? MUTED_PERMS : FREE_PERMS,
    use_independent_chat_permissions: true,
  });

export const pinMessage = (env, chatId, messageId) =>
  callApi(env, 'pinChatMessage', { chat_id: chatId, message_id: messageId, disable_notification: true });

export const unpinMessage = (env, chatId, messageId) =>
  callApi(env, 'unpinChatMessage', { chat_id: chatId, message_id: messageId });

export const unpinAll = (env, chatId) =>
  callApi(env, 'unpinAllChatMessages', { chat_id: chatId });

/**
 * Xác định người bị tác động theo thứ tự ưu tiên:
 * 1) Reply tin nhắn  2) text_mention / @username  3) ID số
 * Trả về { target: {id, name} | null, rest: chuỗi còn lại sau khi bỏ phần người dùng, error? }
 */
export async function resolveTarget(env, msg, args = '') {
  const replied = msg.reply_to_message?.from;
  if (replied && !replied.is_bot) {
    return { target: { id: replied.id, name: displayName(replied) }, rest: args };
  }

  const text = msg.text || '';
  const entity = (msg.entities || []).find(
    (e) => e.offset > 0 && (e.type === 'text_mention' || e.type === 'mention')
  );

  if (entity) {
    const rest = text.slice(entity.offset + entity.length).trim();
    if (entity.type === 'text_mention' && entity.user) {
      return { target: { id: entity.user.id, name: displayName(entity.user) }, rest };
    }
    const username = text.slice(entity.offset + 1, entity.offset + entity.length);
    const row = await findUserByUsername(env, msg.chat.id, username);
    if (row) return { target: { id: row.user_id, name: row.name }, rest };
    return {
      target: null,
      rest,
      error: `🔎 Mình chưa thấy <b>@${escapeHtml(username)}</b> trong nhóm này. Hãy reply tin nhắn của họ nhé!`,
    };
  }

  const tokens = args.split(/\s+/).filter(Boolean);
  if (tokens[0] && /^\d{5,15}$/.test(tokens[0])) {
    return { target: { id: Number(tokens[0]), name: tokens[0] }, rest: tokens.slice(1).join(' ') };
  }

  return { target: null, rest: args };
}
