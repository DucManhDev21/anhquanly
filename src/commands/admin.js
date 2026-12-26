/**
 * Lệnh quản trị. Mọi lệnh đều kiểm tra người gọi có phải creator/administrator không.
 */
import {
  banUser,
  deleteMessages,
  escapeHtml,
  isChatAdmin,
  mention,
  muteUser,
  nowSec,
  pinMessage,
  reply,
  resolveTarget,
  say,
  setLock,
  unbanUser,
  unmuteUser,
  unpinAll,
  unpinMessage,
} from '../services/telegram.js';
import { getGroupConfig, logMod, removeWarn, updateGroupField } from '../services/db.js';
import { applyWarn, WARN_LIMIT } from '../services/moderation.js';
import { geocodeCity } from '../services/weather.js';

const ADMIN_COMMANDS = new Set([
  'warn', 'unwarn', 'mute', 'unmute', 'kick', 'ban', 'clean', 'lock', 'unlock',
  'pin', 'unpin', 'setwelcome', 'setrules', 'setcity', 'reminders', 'anti',
  'badwords', 'settings',
]);

/** "10m" -> 600, "2h" -> 7200, "1d" -> 86400. Trả về null nếu sai định dạng. */
export function parseDuration(token = '') {
  const m = token.trim().toLowerCase().match(/^(\d{1,4})(m|h|d)$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (n === 0) return null;
  const multiplier = { m: 60, h: 3600, d: 86400 }[m[2]];
  return Math.max(60, Math.min(n * multiplier, 366 * 86400));
}

export function formatDuration(sec) {
  if (sec >= 86400) return `${Math.round(sec / 86400)} ngày`;
  if (sec >= 3600) return `${Math.round(sec / 3600)} giờ`;
  return `${Math.round(sec / 60)} phút`;
}

/** Lấy người bị tác động và chặn nếu đó là admin. */
async function requireTarget(env, msg, args, usage) {
  const { target, rest, error } = await resolveTarget(env, msg, args);
  if (!target) {
    await reply(env, msg, error || usage);
    return null;
  }
  if (await isChatAdmin(env, msg.chat.id, target.id)) {
    await reply(env, msg, '🛡️ Không thể áp dụng lệnh này với admin đâu nha!');
    return null;
  }
  return { user: { id: target.id, first_name: target.name }, rest };
}

export async function handleAdmin(env, msg, cmd, args) {
  if (!ADMIN_COMMANDS.has(cmd)) return false;

  if (msg.chat.type === 'private') {
    await say(env, msg, '🔒 Lệnh quản trị chỉ dùng trong nhóm nha!');
    return true;
  }

  if (!msg.from || !(await isChatAdmin(env, msg.chat.id, msg.from.id))) {
    await reply(env, msg, '🚫 Bạn không phải admin nên không dùng được lệnh này đâu nha 😏');
    return true;
  }

  try {
    await runAdminCommand(env, msg, cmd, args);
  } catch (err) {
    console.error(`[admin] lỗi lệnh /${cmd}:`, err);
    await reply(env, msg, '💥 Có lỗi khi xử lý. Kiểm tra bot đã được cấp quyền admin trong nhóm chưa nha!');
  }
  return true;
}

async function runAdminCommand(env, msg, cmd, args) {
  const chatId = msg.chat.id;

  switch (cmd) {
    case 'warn': {
      const t = await requireTarget(env, msg, args, '🎯 Reply tin nhắn hoặc gắn @tên rồi gõ: /warn [lý do]');
      if (!t) return;
      await applyWarn(env, msg, t.user, t.rest || 'Không nêu lý do');
      return;
    }

    case 'unwarn': {
      const t = await requireTarget(env, msg, args, '🎯 Reply tin nhắn hoặc gắn @tên rồi gõ: /unwarn');
      if (!t) return;
      const left = await removeWarn(env, chatId, t.user.id);
      await logMod(env, chatId, t.user.id, 'unwarn', '');
      await say(env, msg, `♻️ Đã gỡ 1 cảnh cáo cho ${mention(t.user)}. Còn <b>${left}/${WARN_LIMIT}</b> 🌟`);
      return;
    }

    case 'mute': {
      const t = await requireTarget(env, msg, args, '🎯 Reply hoặc gắn @tên rồi gõ: /mute [10m|2h|1d]');
      if (!t) return;
      const token = t.rest.split(/\s+/)[0] || '10m';
      const sec = parseDuration(token);
      if (!sec) {
        await reply(env, msg, '⏱️ Thời gian không hợp lệ. Ví dụ: <code>/mute 10m</code>, <code>/mute 2h</code>, <code>/mute 1d</code>');
        return;
      }
      await muteUser(env, chatId, t.user.id, nowSec() + sec);
      await logMod(env, chatId, t.user.id, 'mute', formatDuration(sec));
      await say(env, msg, `🔇 ${mention(t.user)} bị câm <b>${formatDuration(sec)}</b>. Hết giờ sẽ nói lại được nha 🤐`);
      return;
    }

    case 'unmute': {
      const t = await requireTarget(env, msg, args, '🎯 Reply hoặc gắn @tên rồi gõ: /unmute');
      if (!t) return;
      await unmuteUser(env, chatId, t.user.id);
      await logMod(env, chatId, t.user.id, 'unmute', '');
      await say(env, msg, `🔊 Đã gỡ câm cho ${mention(t.user)}. Nói đi nào! 🎤`);
      return;
    }

    case 'kick': {
      const t = await requireTarget(env, msg, args, '🎯 Reply hoặc gắn @tên rồi gõ: /kick [lý do]');
      if (!t) return;
      await banUser(env, chatId, t.user.id);
      await unbanUser(env, chatId, t.user.id); // ban rồi unban: đuổi khỏi nhóm nhưng vẫn vào lại được
      await logMod(env, chatId, t.user.id, 'kick', t.rest || '');
      await say(env, msg, `👢 Đã đuổi ${mention(t.user)} khỏi nhóm. Bye bye nha! 👋`);
      return;
    }

    case 'ban': {
      const t = await requireTarget(env, msg, args, '🎯 Reply hoặc gắn @tên rồi gõ: /ban [lý do]');
      if (!t) return;
      await banUser(env, chatId, t.user.id);
      await logMod(env, chatId, t.user.id, 'ban', t.rest || '');
      await say(env, msg, `🔨 Đã cấm vĩnh viễn ${mention(t.user)}. Hẹn không gặp lại! 🚷`);
      return;
    }

    case 'clean': {
      let ids = [];
      if (msg.reply_to_message) {
        const start = Math.max(msg.reply_to_message.message_id, msg.message_id - 99);
        for (let id = start; id <= msg.message_id; id++) ids.push(id);
      } else {
        const n = Math.min(Math.max(parseInt(args, 10) || 10, 1), 99);
        for (let id = msg.message_id; id >= msg.message_id - n && id > 0; id--) ids.push(id);
      }
      ids = ids.slice(0, 100);
      const res = await deleteMessages(env, chatId, ids);
      if (!res.ok) {
        await reply(env, msg, '🧹 Mình chưa dọn được. Kiểm tra bot có quyền "Xóa tin nhắn" và tin không quá 48 giờ nha!');
        return;
      }
      await say(env, msg, `🧹 Đã gửi lệnh dọn <b>${ids.length}</b> tin nhắn. Tin quá 48 giờ sẽ được bỏ qua ✨`);
      return;
    }

    case 'lock': {
      await setLock(env, chatId, true);
      await say(env, msg, '🔒 Nhóm đã KHÓA chat. Chỉ admin mới nói được nha!');
      return;
    }

    case 'unlock': {
      await setLock(env, chatId, false);
      await say(env, msg, '🔓 Nhóm đã MỞ chat. Mọi người tự do nói chuyện rồi 🎉');
      return;
    }

    case 'pin': {
      if (!msg.reply_to_message) {
        await reply(env, msg, '📌 Hãy reply tin nhắn cần ghim rồi gõ /pin nha!');
        return;
      }
      await pinMessage(env, chatId, msg.reply_to_message.message_id);
      await say(env, msg, '📌 Đã ghim tin nhắn đó lên đầu nhóm!');
      return;
    }

    case 'unpin': {
      if (msg.reply_to_message) {
        await unpinMessage(env, chatId, msg.reply_to_message.message_id);
        await say(env, msg, '📍 Đã bỏ ghim tin nhắn đó.');
      } else {
        await unpinAll(env, chatId);
        await say(env, msg, '📍 Đã bỏ ghim toàn bộ tin nhắn.');
      }
      return;
    }

    case 'setwelcome': {
      const key = `welcome:${chatId}`;
      if (!args) {
        const current = await env.BOT_KV.get(key);
        const shown = current === '__OFF__' ? 'Đang TẮT' : escapeHtml(current || '(mặc định)');
        await reply(env, msg, `👋 Lời chào hiện tại: ${shown}\n\nDùng: <code>/setwelcome Chào {name}! 🎉</code>\nHoặc <code>/setwelcome off</code> để tắt.`);
        return;
      }
      if (args.toLowerCase() === 'off') {
        await env.BOT_KV.put(key, '__OFF__');
        await reply(env, msg, '🔕 Đã tắt lời chào thành viên mới.');
        return;
      }
      await env.BOT_KV.put(key, args.slice(0, 1000));
      await reply(env, msg, '✅ Đã lưu lời chào mới! Dùng {name} để gắn tên thành viên mới.');
      return;
    }

    case 'setrules': {
      const key = `rules:${chatId}`;
      if (!args) {
        const current = await env.BOT_KV.get(key);
        await reply(env, msg, `📜 Nội quy hiện tại:\n${escapeHtml(current || '(chưa có)')}\n\nDùng: <code>/setrules [nội dung]</code>`);
        return;
      }
      await env.BOT_KV.put(key, args.slice(0, 3000));
      await reply(env, msg, '✅ Đã cập nhật nội quy nhóm! Mọi người gõ /rules để xem.');
      return;
    }

    case 'setcity': {
      if (!args) {
        await reply(env, msg, '📍 Cú pháp: <code>/setcity Hà Nội</code>');
        return;
      }
      const loc = await geocodeCity(env, args);
      if (!loc) {
        await reply(env, msg, '🗺️ Mình không tìm thấy thành phố này. Thử tên khác nha!');
        return;
      }
      await updateGroupField(env, chatId, 'city', loc.name);
      await reply(env, msg, `📍 Đã đặt thành phố nhóm là <b>${escapeHtml(loc.name)}</b>. Lệnh /weather và nhắc giờ sẽ dùng nó nha!`);
      return;
    }

    case 'reminders': {
      const v = args.toLowerCase();
      if (v !== 'on' && v !== 'off') {
        await reply(env, msg, '⏰ Cú pháp: <code>/reminders on</code> hoặc <code>/reminders off</code>');
        return;
      }
      await updateGroupField(env, chatId, 'reminders_on', v === 'on' ? 1 : 0);
      await reply(
        env,
        msg,
        v === 'on'
          ? '⏰ Đã BẬT nhắc thời tiết 3 lần mỗi ngày (7h, 12h, 19h)! 🌤️'
          : '🔕 Đã TẮT nhắc thời tiết. Muốn bật lại thì gõ /reminders on nha.'
      );
      return;
    }

    case 'anti': {
      const [kind, state] = args.toLowerCase().split(/\s+/);
      const columns = { link: 'anti_link', spam: 'anti_spam', badword: 'anti_badword' };
      if (!columns[kind] || (state !== 'on' && state !== 'off')) {
        await reply(env, msg, '🛡️ Cú pháp: <code>/anti link|spam|badword on|off</code>');
        return;
      }
      await updateGroupField(env, chatId, columns[kind], state === 'on' ? 1 : 0);
      await reply(env, msg, `🛡️ Chống ${kind} đã ${state === 'on' ? 'BẬT ✅' : 'TẮT ❌'}`);
      return;
    }

    case 'badwords': {
      if (!args) {
        const cfg = await getGroupConfig(env, chatId);
        await reply(env, msg, `🤬 Danh sách từ khóa: ${escapeHtml(cfg.badwords || '(trống)')}\n\nDùng: <code>/badwords từ1, từ2, từ3</code>`);
        return;
      }
      await updateGroupField(env, chatId, 'badwords', args.slice(0, 500));
      await reply(env, msg, '✅ Đã cập nhật danh sách từ khóa. Bật lọc bằng <code>/anti badword on</code> nha!');
      return;
    }

    case 'settings': {
      const cfg = await getGroupConfig(env, chatId);
      const welcome = await env.BOT_KV.get(`welcome:${chatId}`);
      const wordCount = cfg.badwords.split(',').filter((w) => w.trim()).length;
      const onOff = (flag) => (flag ? 'BẬT ✅' : 'TẮT ❌');
      await reply(
        env,
        msg,
        [
          '⚙️ <b>Cấu hình nhóm</b>',
          `📍 Thành phố: ${escapeHtml(cfg.city)}`,
          `⏰ Nhắc thời tiết: ${onOff(cfg.reminders_on)}`,
          `🔗 Chống link: ${onOff(cfg.anti_link)}`,
          `🚫 Chống spam: ${onOff(cfg.anti_spam)}`,
          `🤬 Lọc từ khóa: ${onOff(cfg.anti_badword)} (${wordCount} từ)`,
          `👋 Lời chào: ${welcome === '__OFF__' ? 'TẮT' : welcome ? 'Tùy chỉnh' : 'Mặc định'}`,
        ].join('\n')
      );
      return;
    }

    default:
      return;
  }
}
