/**
 * Router chính: nhận webhook Telegram và xử lý cron nhắc nhở.
 * - Xác thực X-Telegram-Bot-Api-Secret-Token.
 * - Trả 200 OK ngay, phần xử lý chạy nền bằng ctx.waitUntil (tránh timeout và giới hạn CPU).
 */
import { handleAdmin } from './commands/admin.js';
import { handleFun } from './commands/fun.js';
import { handleUtility, handleAfk, handleMembership } from './commands/utility.js';
import { moderate, SPAM_WINDOW_SEC } from './services/moderation.js';
import { ensureGroup, getGroupConfig, recordActivity } from './services/db.js';
import { displayName, parseCommand, say } from './services/telegram.js';
import { sendScheduledReminders } from './services/weather.js';

const SLOT_BY_CRON = {
  '0 0 * * *': 'morning',
  '0 5 * * *': 'noon',
  '0 12 * * *': 'evening',
};

/** So sánh chuỗi theo thời gian hằng số, tránh timing attack. */
function safeEqual(a = '', b = '') {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Điều phối lệnh theo thứ tự: tiện ích -> giải trí -> quản trị. */
async function dispatch(env, msg, info) {
  const expected = String(env.BOT_USERNAME || '').toLowerCase();
  if (info.bot && expected && info.bot.toLowerCase() !== expected) return; // lệnh dành cho bot khác

  if (await handleUtility(env, msg, info.cmd, info.args)) return;
  if (await handleFun(env, msg, info.cmd, info.args)) return;
  await handleAdmin(env, msg, info.cmd, info.args);
}

async function handleGroupMessage(env, msg) {
  await ensureGroup(env, msg.chat);

  // Sự kiện thành viên vào/ra nhóm
  if (msg.new_chat_members || msg.left_chat_member) {
    await handleMembership(env, msg);
    return;
  }

  // Bỏ qua tin từ bot khác và tin ẩn danh (sender_chat)
  if (!msg.from || msg.from.is_bot) return;

  const cfg = await getGroupConfig(env, msg.chat.id);
  const windowCount = await recordActivity(
    env,
    msg.chat.id,
    { id: msg.from.id, name: displayName(msg.from), username: msg.from.username },
    SPAM_WINDOW_SEC
  );

  // Lọc link, từ khóa, spam. Admin được bỏ qua trong moderate().
  if (await moderate(env, msg, cfg, windowCount)) return;

  const info = parseCommand(msg.text || '');
  await handleAfk(env, msg, info?.cmd);
  if (info) await dispatch(env, msg, info);
}

async function handlePrivateMessage(env, msg) {
  if (!msg.from || msg.from.is_bot) return;
  const info = parseCommand(msg.text || '');
  if (!info) {
    await say(env, msg, '🤖 Xin chào! Gõ /help để xem mình làm được gì nha.');
    return;
  }
  await dispatch(env, msg, info);
}

async function processUpdate(env, update) {
  const msg = update.message;
  if (!msg?.chat) return;

  if (msg.chat.type === 'private') return handlePrivateMessage(env, msg);
  if (msg.chat.type === 'group' || msg.chat.type === 'supergroup') return handleGroupMessage(env, msg);
  // Kênh (channel) không xử lý
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/') {
      return new Response('🤖 Quản Gia Hài Hước đang trực 24/7!', {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    if (request.method !== 'POST' || url.pathname !== '/webhook') {
      return new Response('Not found', { status: 404 });
    }

    const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
    if (!env.WEBHOOK_SECRET || !safeEqual(secret, env.WEBHOOK_SECRET)) {
      return new Response('Unauthorized', { status: 401 });
    }

    let update;
    try {
      update = await request.json();
    } catch {
      return new Response('OK', { status: 200 });
    }

    ctx.waitUntil(
      processUpdate(env, update).catch((err) => console.error('[webhook] lỗi xử lý:', err))
    );

    // Telegram luôn nhận 200 OK, không bị gửi lại update
    return new Response('OK', { status: 200 });
  },

  async scheduled(event, env, ctx) {
    const slot = SLOT_BY_CRON[event.cron] ?? 'noon';
    ctx.waitUntil(
      sendScheduledReminders(env, slot).catch((err) => console.error('[cron] lỗi nhắc nhở:', err))
    );
  },
};
