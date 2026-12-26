/**
 * Tiện ích: /id /afk /rules /weather /time /ping /help /start,
 * chào mừng và tạm biệt thành viên, trả lời hộ khi tag người AFK.
 */
import {
  displayName,
  escapeHtml,
  mention,
  mentionById,
  nowSec,
  pick,
  reply,
  say,
} from '../services/telegram.js';
import { getGroupConfig } from '../services/db.js';
import { conditionLines, getCityWeather, weatherCard } from '../services/weather.js';

const UTILITY_COMMANDS = new Set(['id', 'afk', 'rules', 'weather', 'time', 'ping', 'help', 'start']);
const AFK_TTL_SEC = 7 * 24 * 3600;

const afkKey = (chatId, userId) => `afk:${chatId}:${userId}`;
const afkNameKey = (chatId, username) => `afkname:${chatId}:${String(username).toLowerCase()}`;

const HELP_TEXT = `🤖 <b>QUẢN GIA HÀI HƯỚC</b> — gõ lệnh bắt đầu bằng /

🛡️ <b>Quản trị (chỉ admin)</b>
/warn [lý do] — cảnh cáo, đủ 3 lần tự câm 1 giờ
/unwarn — gỡ 1 cảnh cáo
/mute [10m|2h|1d] — câm người dùng
/unmute — gỡ câm
/kick — đuổi khỏi nhóm
/ban — cấm vĩnh viễn
/clean [số] — dọn tin nhắn (hoặc reply để dọn từ tin đó)
/lock · /unlock — khóa hoặc mở chat
/pin · /unpin — ghim hoặc bỏ ghim (reply tin nhắn)
/setwelcome [nội dung] — lời chào, dùng {name}
/setrules [nội dung] — đặt nội quy
/setcity [tỉnh/thành] — thành phố của nhóm
/reminders [on|off] — bật tắt nhắc thời tiết
/anti [link|spam|badword] [on|off] — bật tắt bộ lọc
/badwords [từ1, từ2] — danh sách từ cấm
/settings — xem cấu hình nhóm

🎉 <b>Giải trí</b>
/roast [@tên] — cà khịa nhẹ 🔥
/khen [@tên] — khen cho vui 💐
/ship Tên1 + Tên2 — đo độ hợp nhau 💘
/check [chủ đề] — máy đo ngẫu nhiên 🧪
/choose A | B | C — chọn giúp bạn 🎯
/taixiu [tài|xỉu] — tung xúc xắc 🎲
/baucua [bầu|cua|tôm|cá|gà|nai] — bầu cua 🦀
/coinflip — tung đồng xu 🪙
/roll [max] — quay số ngẫu nhiên 🎰
/8ball [câu hỏi] — quả cầu thần 🎱
/fortune — vận may hôm nay 🔮
/quote — câu nói hay 💬
/topchat — top nói nhiều nhất 🏆
/vibe — đo nhiệt độ nhóm 🌡️
/mood — đoán vibe kèm thời tiết 🧠

🧰 <b>Tiện ích</b>
/id — xem ID chat và người dùng 🆔
/afk [lý do] — báo bận, bot sẽ trả lời hộ khi ai tag bạn 😴
/rules — xem nội quy 📜
/weather [tỉnh/thành] — thời tiết 🌤️
/time — giờ Việt Nam 🕒
/ping — kiểm tra độ trễ 🏓
/help — xem hướng dẫn này 📖`;

/** Gợi ý trang phục theo nhiệt độ. */
function outfitFor(temp) {
  if (temp < 20) return pick(['Áo khoác dày và khăn quàng cho ấm nha', 'Áo len, quần dài, đừng quên tất']);
  if (temp <= 27) return pick(['Áo dài tay mỏng là chuẩn bài', 'Áo khoác nhẹ là vừa đẹp']);
  if (temp <= 33) return pick(['Áo thun và nón lá, đi đâu cũng mát', 'Đồ cotton thoáng, nhớ mang nước theo']);
  return pick(['Đồ thoáng, kem chống nắng và nước lọc bên người', 'Nắng quá, đội nón rộng vành vào nha']);
}

export async function handleUtility(env, msg, cmd, args) {
  if (!UTILITY_COMMANDS.has(cmd)) return false;

  try {
    await runUtilityCommand(env, msg, cmd, args);
  } catch (err) {
    console.error(`[utility] lỗi lệnh /${cmd}:`, err);
    await reply(env, msg, '🛠️ Có lỗi nhỏ, bạn thử lại sau nha!');
  }
  return true;
}

async function runUtilityCommand(env, msg, cmd, args) {
  switch (cmd) {
    case 'start':
      return say(env, msg, '👋 Xin chào! Mình là <b>Quản Gia Hài Hước</b>. Gõ /help để xem mình làm được gì nha!');

    case 'help':
      return say(env, msg, HELP_TEXT);

    case 'id': {
      const lines = [`🆔 Chat ID: <code>${msg.chat.id}</code>`];
      if (msg.from) lines.push(`👤 User ID: <code>${msg.from.id}</code>`);
      const replied = msg.reply_to_message?.from;
      if (replied) lines.push(`↩️ ID người được reply: <code>${replied.id}</code>`);
      return reply(env, msg, lines.join('\n'));
    }

    case 'afk': {
      const user = msg.from;
      const reason = args || 'bận chút';
      await env.BOT_KV.put(
        afkKey(msg.chat.id, user.id),
        JSON.stringify({ reason, since: nowSec(), name: displayName(user) }),
        { expirationTtl: AFK_TTL_SEC }
      );
      if (user.username) {
        await env.BOT_KV.put(afkNameKey(msg.chat.id, user.username), String(user.id), {
          expirationTtl: AFK_TTL_SEC,
        });
      }
      return reply(env, msg, `😴 ${mention(user)} đã AFK: <i>${escapeHtml(reason)}</i>. Ai tag sẽ được mình báo nha!`);
    }

    case 'rules': {
      const rules = await env.BOT_KV.get(`rules:${msg.chat.id}`);
      const body = rules
        ? escapeHtml(rules)
        : 'Chưa có nội quy nha. Admin dùng /setrules [nội dung] để đặt nhé!';
      return reply(env, msg, `📜 <b>Nội quy nhóm</b>\n${body}`);
    }

    case 'weather': {
      let city = args;
      if (!city && msg.chat.type !== 'private') {
        const cfg = await getGroupConfig(env, msg.chat.id);
        city = cfg.city;
      }
      city = city || env.DEFAULT_CITY || 'Hải Phòng';

      let w = null;
      try {
        w = await getCityWeather(env, city);
      } catch (err) {
        console.error('[weather] lỗi:', err);
      }
      if (!w) {
        return reply(
          env,
          msg,
          `🗺️ Mình không tìm thấy thời tiết của "<b>${escapeHtml(city)}</b>". Thử tên khác như "Hà Nội" hoặc "Đà Nẵng" nha!`
        );
      }

      return reply(
        env,
        msg,
        [
          weatherCard(w, w.city),
          '',
          ...conditionLines(w),
          '',
          `👕 <i>${escapeHtml(outfitFor(w.temp))}</i>`,
        ].join('\n')
      );
    }

    case 'time': {
      const tz = env.TIMEZONE || 'Asia/Ho_Chi_Minh';
      const text = new Intl.DateTimeFormat('vi-VN', {
        timeZone: tz,
        weekday: 'long',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(new Date());
      return reply(env, msg, `🕒 Bây giờ ở Việt Nam là: <b>${escapeHtml(text)}</b>`);
    }

    case 'ping': {
      const lag = Math.max(0, Date.now() / 1000 - msg.date);
      return reply(env, msg, `🏓 Pong! Tin của bạn đến mình sau khoảng <b>${lag.toFixed(1)} giây</b> (ước lượng)`);
    }

    default:
      return;
  }
}

/** Chào mừng thành viên mới, báo tạm biệt người rời nhóm. */
export async function handleMembership(env, msg) {
  const chatId = msg.chat.id;
  const welcomeTpl = await env.BOT_KV.get(`welcome:${chatId}`);

  if (msg.new_chat_members?.length) {
    for (const member of msg.new_chat_members) {
      if (member.is_bot) {
        const botName = String(env.BOT_USERNAME || '').replace(/^@/, '').toLowerCase();
        if (member.username && botName && member.username.toLowerCase() === botName) {
          await say(env, msg, '🤖 Cảm ơn đã thêm mình vào nhóm! Nhớ cấp quyền admin để mình làm việc nha 🛠️');
        }
        continue;
      }
      if (welcomeTpl === '__OFF__') continue;

      const text = welcomeTpl
        ? escapeHtml(welcomeTpl).replaceAll('{name}', () => mention(member))
        : `👋 Chào mừng ${mention(member)} đến với nhóm! Đọc /rules rồi cùng vui vẻ nha 🎉`;
      await say(env, msg, text);
    }
  }

  if (msg.left_chat_member && !msg.left_chat_member.is_bot) {
    await say(env, msg, `🚪 ${mention(msg.left_chat_member)} vừa rời nhóm. Bye bye nha, hẹn gặp lại! 👋`);
  }
}

/**
 * Xử lý AFK:
 *  - Người đang AFK nhắn lại thì tự động gỡ AFK và chào mừng quay lại.
 *  - Ai tag hoặc reply người đang AFK thì bot báo trước (tối đa 3 người mỗi tin).
 */
export async function handleAfk(env, msg, cmd) {
  const chatId = msg.chat.id;
  const user = msg.from;
  if (!user) return;

  if (cmd !== 'afk') {
    const own = await env.BOT_KV.get(afkKey(chatId, user.id), 'json');
    if (own) {
      await env.BOT_KV.delete(afkKey(chatId, user.id));
      if (user.username) await env.BOT_KV.delete(afkNameKey(chatId, user.username));
      const minutes = Math.max(1, Math.round((nowSec() - own.since) / 60));
      await say(env, msg, `🎉 Chào mừng ${mention(user)} quay lại! Vắng ${minutes} phút nha 😆`);
    }
  }

  const targets = new Map(); // userId -> tên hiển thị
  const text = msg.text || msg.caption || '';
  const entities = msg.entities || msg.caption_entities || [];

  for (const e of entities) {
    if (e.type === 'text_mention' && e.user) {
      targets.set(e.user.id, displayName(e.user));
    } else if (e.type === 'mention') {
      const uname = text.slice(e.offset + 1, e.offset + e.length);
      const id = await env.BOT_KV.get(afkNameKey(chatId, uname));
      if (id) targets.set(Number(id), uname);
    }
  }

  const replied = msg.reply_to_message?.from;
  if (replied && !replied.is_bot) targets.set(replied.id, displayName(replied));

  targets.delete(user.id); // không tự báo chính mình

  let notified = 0;
  for (const [id, name] of targets) {
    if (notified >= 3) break;
    const afk = await env.BOT_KV.get(afkKey(chatId, id), 'json');
    if (!afk) continue;
    const minutes = Math.max(1, Math.round((nowSec() - afk.since) / 60));
    await say(
      env,
      msg,
      `😴 ${mentionById(id, name)} đang AFK từ ${minutes} phút trước: <i>${escapeHtml(afk.reason)}</i>. Đợi chút nha!`
    );
    notified++;
  }
}
