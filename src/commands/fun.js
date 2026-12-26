/**
 * Lệnh giải trí và tương tác: cà khịa nhẹ, khen, ship, game, bói, vibe nhóm.
 */
import {
  displayName,
  escapeHtml,
  foldVi,
  mention,
  pick,
  randInt,
  reply,
  resolveTarget,
} from '../services/telegram.js';
import { countActiveUsers, getGroupConfig, getTopChat } from '../services/db.js';
import { conditionLines, describeWeather, getCityWeather } from '../services/weather.js';

const FUN_COMMANDS = new Set([
  'roast', 'khen', 'ship', 'check', 'choose', 'taixiu', 'baucua', 'coinflip',
  'roll', '8ball', 'fortune', 'quote', 'topchat', 'vibe', 'mood',
]);

/** Thay {name} bằng tag người dùng. Dùng hàm để tránh lỗi ký tự $ trong tên. */
const fill = (template, user) => template.replace('{name}', () => mention(user));

const hashStr = (s) => {
  let h = 5381;
  for (const ch of s) h = ((h << 5) + h + ch.codePointAt(0)) >>> 0;
  return h;
};

const ROASTS = [
  '{name} hôm nay có vẻ đang ở chế độ offline, nạp năng lượng đi nha 🔋',
  '{name} nói chuyện cứ như luật sư, lúc nào cũng có lý do để cãi ⚖️😂',
  '{name} lười như mèo mùa đông, nhưng dễ thương nên bỏ qua 🐱',
  '{name} đi đâu cũng trễ hẹn nhưng luôn đến với nụ cười 🕰️',
  '{name} nấu ăn giỏi chưa? Hay chỉ giỏi gọi đồ ăn thôi 🛵🍜',
  '{name} ngủ dậy là hỏi ngay "ăn gì chưa", có dấu hiệu của người đói 🍚',
  '{name} cà khịa vậy thôi chứ thương bạn lắm nha 💞',
  '{name} ngồi im thì tưởng đang suy nghĩ triết học, hóa ra đang nhìn tường 🧱',
  '{name} nhắn tin kiểu "ok" mà làm người ta đoán cả buổi, bí ẩn ghê 🕵️',
  '{name} có khiếu hát hay, tiếc là chỉ hát trong nhà tắm thôi nha 🚿🎤',
];

const KHEN = [
  '{name} đẹp hơn cả hoa phượng tháng 5 🌺',
  '{name} thông minh tới mức Google phải xin học hỏi 🧠✨',
  '{name} duyên như nắng tháng 3, nhìn là thấy vui 🌞',
  '{name} là người bạn mà ai cũng muốn có, quá đỉnh 👑',
  '{name} nấu ăn ngon đến mức nghe tên đã thèm rồi 🍲',
  '{name} làm việc có trách nhiệm, đáng để vỗ tay 👏',
  '{name} cười lên là cả nhóm sáng bừng lên 😄',
  '{name} giỏi đến mức làm gì cũng ra dáng chuyên gia 🏆',
  '{name} là kiểu người nói một câu mà ấm cả ngày 💛',
  '{name} chất đến mức con mèo nhà bạn cũng phải khen 🐈‍⬛',
];

const EIGHT_BALL = [
  'Chắc chắn luôn! ✅',
  'Không đời nào 🙅',
  'Có vẻ là có 👍',
  'Hỏi lại sau nha, mình đang suy nghĩ 🔮',
  'Đừng mơ 😂',
  'Tôi thấy mờ quá, thử hỏi lại nha 🌫️',
  'Cứ làm đi, đừng do dự! 🚀',
  'Nên nghĩ lại đi nha 🤨',
  'Theo mình thì được đó ✨',
  'Khả năng cao là không 🙃',
  'Tin vào trực giác của bạn đi 💫',
  'Đi ngủ rồi tính tiếp nha 😴',
];

const FORTUNES = [
  'Hôm nay có chuyện vui đến từ người lạ 😄',
  'Tiền vào như nước, nhớ tiết kiệm chút nha 💸',
  'Có người đang nghĩ về bạn đó 💌',
  'Đi ngủ sớm hôm nay sẽ có may mắn bất ngờ 🌙',
  'Việc đang lo sẽ có lối ra nhanh hơn bạn nghĩ 🧭',
  'Ăn món gì đó ngon một chút là tâm trạng lên liền 🍜',
  'Hôm nay nên nói lời cảm ơn, sẽ được đáp lại gấp đôi 🙏',
  'Đừng chọn đường tắt, hôm nay đi đường thẳng là an toàn 🛣️',
  'Có tin nhắn quan trọng đang chờ bạn mở ra 📩',
  'Mặc đồ màu vàng hôm nay, sẽ được chú ý đó 💛',
];

const QUOTES = [
  'Đừng để hôm nay trôi qua mà chẳng có gì vui, dù chỉ là một tin nhắn hài hước.',
  'Người biết cười trước khó khăn là người đi xa hơn.',
  'Việc nhỏ làm đều đặn thường tốt hơn việc lớn làm một lần rồi bỏ.',
  'Ngủ đủ giấc là cách rẻ nhất để có một ngày đẹp.',
  'Nói tử tế một chút, nhóm sẽ dễ thương hơn nhiều.',
  'Chậm mà chắc, nhưng đừng quên đi nhanh khi cần.',
  'Uống nước đi bạn ơi, não cần nước hơn bạn nghĩ đấy 💧',
];

const MOOD_HYPE = [
  'Nhóm đang sôi nổi ghê, giữ năng lượng này nha 🔥',
  'Ai cũng đang vui, mình chúc cả nhóm một ngày thật tốt! 🎉',
  'Nói nhiều vậy là có chuyện hay đúng không? Kể ra đi! 🗣️',
];

const MOOD_CHILL = [
  'Nhóm đang nhẹ nhàng, ai kể chuyện gì vui đi nào ☕',
  'Không khí dễ chịu quá, mình thích kiểu này 😌',
];

const MOOD_TEASE = [
  'Nhóm im ru thế này, mọi người có sống không đó? 👀',
  'Ai hô một tiếng coi, không thì mình tưởng cả nhóm đi ngủ hết rồi 😂',
  'Yên ắng quá, chắc ai cũng đang lướt điện thoại đúng không? 📱',
];

const CHECK_VERDICT = {
  low: ['Kết luận: cần cải thiện thêm nha 😅', 'Kết luận: hơi thấp, nhưng có tiềm năng đó 🌱'],
  mid: ['Kết luận: tạm ổn, đi đường dài sẽ tốt hơn 🙂', 'Kết luận: trung bình khá, ai cũng có lúc như vậy 🤷'],
  high: ['Kết luận: khá ổn rồi, giữ phong độ nha 👍', 'Kết luận: đạt chuẩn luôn 😎'],
  max: ['Kết luận: MAX LEVEL, không ai qua mặt được 🏆', 'Kết luận: xuất sắc tuyệt đối, vỗ tay đi! 👏'],
};

const FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

const BAU_CUA = [
  { key: 'bau', emoji: '🎃', name: 'Bầu' },
  { key: 'cua', emoji: '🦀', name: 'Cua' },
  { key: 'tom', emoji: '🦐', name: 'Tôm' },
  { key: 'ca', emoji: '🐟', name: 'Cá' },
  { key: 'ga', emoji: '🐓', name: 'Gà' },
  { key: 'nai', emoji: '🦌', name: 'Nai' },
];

function shipVerdict(score) {
  if (score < 30) return '💔 Chỉ hợp làm bạn thân thôi nha';
  if (score < 60) return '🤝 Có duyên nhưng cần thêm chút thời gian';
  if (score < 85) return '💕 Cặp đôi tiềm năng đó nha!';
  return '💞 Trời sinh một cặp, nhớ mời mình đám cưới nha! 🎊';
}

function checkVerdict(score) {
  if (score < 30) return pick(CHECK_VERDICT.low);
  if (score < 60) return pick(CHECK_VERDICT.mid);
  if (score < 90) return pick(CHECK_VERDICT.high);
  return pick(CHECK_VERDICT.max);
}

function vibeLevel(active) {
  if (active >= 15) return '🔥 Nóng hổi như lò rèn!';
  if (active >= 6) return '😄 Sôi nổi, vui vẻ ghê!';
  if (active >= 2) return '🙂 Rôm rả nhẹ nhàng';
  return '😴 Yên ắng như ao làng, ai hô một tiếng coi!';
}

function dailySeedKey(date) {
  return new Date(date.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

export async function handleFun(env, msg, cmd, args) {
  if (!FUN_COMMANDS.has(cmd)) return false;
  try {
    await runFunCommand(env, msg, cmd, args);
  } catch (err) {
    console.error(`[fun] lỗi lệnh /${cmd}:`, err);
    await reply(env, msg, '😵 Mình bị choáng xíu, thử lại sau nha!');
  }
  return true;
}

async function runFunCommand(env, msg, cmd, args) {
  switch (cmd) {
    case 'roast': {
      const { target, error } = await resolveTarget(env, msg, args);
      if (error) return reply(env, msg, error);
      const user = target ? { id: target.id, first_name: target.name } : msg.from;
      return reply(env, msg, `🔥 ${fill(pick(ROASTS), user)}`);
    }

    case 'khen': {
      const { target, error } = await resolveTarget(env, msg, args);
      if (error) return reply(env, msg, error);
      const user = target ? { id: target.id, first_name: target.name } : msg.from;
      return reply(env, msg, `💐 ${fill(pick(KHEN), user)}`);
    }

    case 'ship': {
      let a;
      let b;
      const replied = msg.reply_to_message?.from;
      if (replied && !replied.is_bot && msg.from) {
        a = displayName(msg.from);
        b = displayName(replied);
      } else {
        const parts = args.split(/\s*\+\s*/).map((s) => s.trim()).filter(Boolean);
        if (parts.length < 2) {
          return reply(env, msg, '💘 Cú pháp: <code>/ship Tên1 + Tên2</code> hoặc reply tin nhắn của ai đó rồi gõ /ship');
        }
        [a, b] = parts;
      }
      const score = hashStr([foldVi(a), foldVi(b)].sort().join('|')) % 101;
      const filled = Math.round(score / 10);
      const bar = '❤️'.repeat(filled) + '🤍'.repeat(10 - filled);
      return reply(
        env,
        msg,
        `💘 <b>${escapeHtml(a)}</b> ✖️ <b>${escapeHtml(b)}</b>\n${bar}\n<b>${score}%</b> — ${shipVerdict(score)}`
      );
    }

    case 'check': {
      if (!args) return reply(env, msg, '🧪 Cú pháp: <code>/check [chủ đề]</code>, ví dụ: /check độ đẹp trai của tôi');
      const score = randInt(0, 100);
      return reply(
        env,
        msg,
        `🧪 Máy đo <b>${escapeHtml(args.slice(0, 80))}</b>\n📊 Kết quả: <b>${score}%</b>\n💬 ${checkVerdict(score)}`
      );
    }

    case 'choose': {
      const options = args.split(/[|,]/).map((s) => s.trim()).filter(Boolean);
      if (options.length < 2) return reply(env, msg, '🎯 Cú pháp: <code>/choose A | B | C</code>');
      return reply(env, msg, `🎯 Quản gia chọn: <b>${escapeHtml(pick(options))}</b> ✨`);
    }

    case 'taixiu': {
      const dice = [randInt(1, 6), randInt(1, 6), randInt(1, 6)];
      const total = dice[0] + dice[1] + dice[2];
      const triple = dice[0] === dice[1] && dice[1] === dice[2];
      const result = triple ? 'BÃO 💥 (nhà cái ăn hết)' : total >= 11 ? 'TÀI 🔴' : 'XỈU 🔵';

      const guess = foldVi(args); // "tai" hoặc "xiu"
      let line = '';
      if (guess === 'tai' || guess === 'xiu') {
        if (triple) line = '\n💥 Bão thì nhà cái ăn sạch, không ai thắng nha!';
        else if (guess === (total >= 11 ? 'tai' : 'xiu')) line = '\n🎉 Bạn đoán đúng, quá đỉnh!';
        else line = '\n😭 Sai rồi, thử lại ván sau nha!';
      }
      return reply(
        env,
        msg,
        `🎲 ${dice.map((d) => FACES[d - 1]).join(' ')}  =  <b>${total}</b>\n🏁 Kết quả: <b>${result}</b>${line}`
      );
    }

    case 'baucua': {
      const rolls = [pick(BAU_CUA), pick(BAU_CUA), pick(BAU_CUA)];
      const guess = foldVi(args);
      let line = '';
      if (guess) {
        if (!BAU_CUA.some((b) => b.key === guess)) {
          line = '\n🤔 Gõ tên: bầu, cua, tôm, cá, gà hoặc nai nha';
        } else {
          const hits = rolls.filter((r) => r.key === guess).length;
          line = hits
            ? `\n🎯 Trúng <b>${hits}</b> con! Tỷ lệ cao ghê 🤑`
            : '\n😅 Không trúng con nào, ván sau nha!';
        }
      }
      return reply(env, msg, `🎲 ${rolls.map((r) => `${r.emoji} ${r.name}`).join(' | ')}${line}`);
    }

    case 'coinflip': {
      const side = pick([
        { name: 'Ngửa', icon: '🌕' },
        { name: 'Sấp', icon: '🌑' },
      ]);
      return reply(env, msg, `🪙 Đồng xu rơi xuống: <b>${side.name}</b> ${side.icon}`);
    }

    case 'roll': {
      let max = parseInt(args, 10);
      if (!Number.isFinite(max) || max < 1) max = 100;
      max = Math.min(max, 1_000_000_000);
      return reply(env, msg, `🎰 Roll từ 1 đến ${max}: <b>${randInt(1, max)}</b>`);
    }

    case '8ball': {
      if (!args) return reply(env, msg, '🎱 Hỏi gì đi chứ, ví dụ: <code>/8ball tối nay có ăn lẩu không?</code>');
      return reply(env, msg, `🎱 <i>${escapeHtml(args.slice(0, 200))}</i>\n→ ${pick(EIGHT_BALL)}`);
    }

    case 'fortune': {
      const seed = hashStr(`${msg.from.id}|${dailySeedKey(new Date())}`);
      const stars = (seed % 5) + 1;
      return reply(
        env,
        msg,
        `🔮 <b>Vận may hôm nay</b> của ${mention(msg.from)}\n${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}\n${FORTUNES[seed % FORTUNES.length]}`
      );
    }

    case 'quote':
      return reply(env, msg, `💬 <b>Quản gia nói:</b>\n<i>${pick(QUOTES)}</i>`);

    case 'topchat': {
      const rows = await getTopChat(env, msg.chat.id, 10);
      if (!rows.length) return reply(env, msg, '📭 Chưa có dữ liệu. Mọi người nói chuyện nhiều vào nha 😆');
      const medals = ['🥇', '🥈', '🥉'];
      const lines = rows.map(
        (r, i) => `${medals[i] ?? `${i + 1}.`} <b>${escapeHtml(r.name || 'Ẩn danh')}</b> — ${r.messages} tin 💬`
      );
      return reply(env, msg, `🏆 <b>Top nói nhiều nhất</b>\n${lines.join('\n')}`);
    }

    case 'vibe': {
      const active = await countActiveUsers(env, msg.chat.id, 3600);
      return reply(
        env,
        msg,
        `🌡️ <b>Vibe nhóm lúc này</b>\n${vibeLevel(active)}\n👥 ${active} người đã nói chuyện trong 1 giờ qua`
      );
    }

    case 'mood': {
      const active = await countActiveUsers(env, msg.chat.id, 3600);
      const cfg = await getGroupConfig(env, msg.chat.id);

      let weatherLine = '';
      try {
        const w = await getCityWeather(env, cfg.city);
        if (w) {
          const [desc, icon] = describeWeather(w.code);
          weatherLine = `\n${icon} ${escapeHtml(cfg.city)}: ${w.temp}°C, ${desc}\n${pick(conditionLines(w))}`;
        }
      } catch (err) {
        console.error('[mood] lấy thời tiết lỗi:', err);
      }

      const tail = active >= 6 ? pick(MOOD_HYPE) : active >= 2 ? pick(MOOD_CHILL) : pick(MOOD_TEASE);
      return reply(env, msg, `🧠 <b>Đoán vibe nhóm</b>\n${vibeLevel(active)}${weatherLine}\n\n${tail}`);
    }

    default:
      return;
  }
}
