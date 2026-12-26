/**
 * Thời tiết qua Open-Meteo (miễn phí, không cần API key).
 * Chứa kho câu thoại theo nhiệt độ, mưa, gió, độ ẩm, và logic cron gửi nhắc nhở.
 */
import { sendMessage, escapeHtml, foldVi, pick } from './telegram.js';
import { listReminderGroups, updateGroupField } from './db.js';

const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

export const COLD_THRESHOLD = 20; // dưới 20°C là lạnh
export const HOT_THRESHOLD = 33;  // trên 33°C là nắng nóng
const MAX_GROUPS_PER_RUN = 40;    // giới hạn subrequest của gói Free (50 mỗi lần chạy)

const RAIN_CODES = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]);
const THUNDER_CODES = new Set([95, 96, 99]);

/** Mã thời tiết WMO -> [mô tả, icon] */
const CODE_TEXT = {
  0: ['Trời quang', '☀️'],
  1: ['Ít mây', '🌤️'],
  2: ['Có mây rải rác', '⛅'],
  3: ['Nhiều mây', '☁️'],
  45: ['Sương mù', '🌫️'],
  48: ['Sương mù đóng băng', '🌫️'],
  51: ['Mưa phùn nhẹ', '🌦️'],
  53: ['Mưa phùn', '🌦️'],
  55: ['Mưa phùn dày', '🌧️'],
  56: ['Mưa phùn lạnh', '🌧️'],
  57: ['Mưa phùn lạnh dày', '🌧️'],
  61: ['Mưa nhẹ', '🌦️'],
  63: ['Mưa vừa', '🌧️'],
  65: ['Mưa to', '🌧️'],
  66: ['Mưa đá nhẹ', '🌧️'],
  67: ['Mưa đá to', '🌧️'],
  71: ['Tuyết nhẹ', '🌨️'],
  73: ['Tuyết vừa', '🌨️'],
  75: ['Tuyết dày', '🌨️'],
  77: ['Hạt tuyết', '🌨️'],
  80: ['Mưa rào nhẹ', '🌦️'],
  81: ['Mưa rào', '🌧️'],
  82: ['Mưa rào dữ dội', '⛈️'],
  85: ['Tuyết rào nhẹ', '🌨️'],
  86: ['Tuyết rào dày', '🌨️'],
  95: ['Dông', '⛈️'],
  96: ['Dông kèm mưa đá', '⛈️'],
  99: ['Dông mạnh kèm mưa đá', '⛈️'],
};

export function describeWeather(code) {
  return CODE_TEXT[code] ?? ['Không rõ', '🌡️'];
}

/** Kho câu thoại. Mỗi nhóm có nhiều biến thể để bot không lặp lại máy móc. */
export const PHRASES = {
  morning: [
    '🌅 Chào buổi sáng cả nhà, ngày mới năng lượng nha!',
    '☕ Sáng rồi đó, ai chưa uống cà phê thì đi liền nha!',
    '🌞 Dậy đi các bạn, trời sáng bạch rồi kìa!',
    '🥐 Sáng nay ăn gì chưa? Có sức mới chiến được cả ngày!',
    '🐓 Gà gáy rồi, cả nhà vươn vai đón ngày mới nào!',
  ],
  noon: [
    '🍱 Trưa rồi, ăn cơm chưa mấy bạn?',
    '😴 Trưa nay nghỉ xíu cho khỏe nha, đừng cày quá sức!',
    '🥗 Đến giờ ăn trưa rồi, đừng bỏ bữa nha cả nhà!',
    '🕛 Giữa trưa nắng gắt, đi đâu nhớ che chắn nha!',
  ],
  evening: [
    '🌇 Chiều tối rồi, nhớ nghỉ ngơi chút nha!',
    '🌙 Tối rồi, ai chưa ăn tối thì lo đi nha!',
    '🌃 Buổi tối vui vẻ nha cả nhà, nhớ ngủ sớm chút!',
    '🍲 Tối nay ăn gì ta, bày ý kiến đi nào!',
  ],
  cold: [
    '🧊 Nay lạnh teo luôn, mặc ấm vào nha cả nhà!',
    '🧣 Gió se se lạnh, khoác áo ấm vào kẻo cảm nha!',
    '🥶 Trời trở lạnh rồi đó, ly trà gừng nóng là hết ý!',
    '🧥 Lạnh căm căm thế này, ai chưa có áo khoác thì lấy ra đi!',
    '❄️ Đông về rồi, uống gì nóng nóng cho ấm bụng nha!',
    '🫖 Lạnh quá, ai rủ nhau ăn lẩu cho ấm không?',
    '🧦 Đi ngủ nhớ đắp chăn, đừng để lạnh chân nha!',
  ],
  hot: [
    '☀️ Nắng cháy máy, nhớ uống nước và bôi kem chống nắng!',
    '🥵 Nóng như lò bánh mì, đi đâu nhớ đội nón nha!',
    '🍧 Nóng ghê, ai còn chưa ăn kem thì đi thôi!',
    '🧴 Nắng gắt quá, kem chống nắng hôm nay là bắt buộc nha!',
    '💦 Nước lọc là bạn thân nhất hôm nay đó, uống đều nha!',
    '🌞 Nóng như đang nướng, tránh nắng 11h–15h giùm nha!',
    '🛵 Đi xe máy mà nắng thế này thì nhớ che chắn kỹ nha!',
  ],
  rain: [
    '🌧️ Ngoài trời đang mưa, ra đường nhớ mang áo mưa kẻo thành súp!',
    '☔ Mưa rồi đó nha, đi đường cẩn thận, lái xe chậm thôi!',
    '🌦️ Mưa lất phất, nhớ mang ô hoặc áo mưa nha!',
    '🌂 Trời mưa thế này, ở nhà đọc truyện là hợp lý nhất!',
    '🐸 Mưa rồi, ếch ngoài kia đang hát đó, mình cũng nên mang áo mưa!',
    '🧺 Mưa rồi, nhớ thu quần áo phơi ngoài sân nha!',
  ],
  thunder: [
    '⚡ Có sấm chớp đó, ở trong nhà cho an toàn nha!',
    '🌩️ Sấm nổ đùng đùng rồi, rút bớt phích cắm thiết bị điện đi nha!',
    '⛈️ Dông to rồi, tránh xa cây cao và cột điện nha!',
  ],
  mild: [
    '🌤️ Thời tiết dễ chịu ghê, ra ngoài đi dạo là hợp lý nhất!',
    '😌 Mát mẻ thế này, rủ nhau cà phê đi!',
    '🍃 Trời đẹp quá, hôm nay làm gì cũng thấy vui!',
    '🌈 Thời tiết ngon thế này mà ngồi nhà là phí lắm nha!',
    '🎵 Trời dễ thương, bật nhạc rồi đi chơi nào!',
  ],
  humid: [
    '💧 Ẩm ướt như ly nước đá đọng sương, mặc đồ thoáng chút nha!',
    '🫠 Độ ẩm cao quá, mồ hôi chảy như mưa, lau mặt đi nha!',
  ],
  windy: [
    '🌬️ Gió to ghê, giữ mũ nón và đồ đạc cẩn thận nha!',
    '🪁 Gió lớn thế này, thả diều là đẹp nhất luôn!',
  ],
};

function foldKey(city) {
  return foldVi(city).replace(/\s+/g, ' ');
}

/** Tra tọa độ thành phố (có cache trong KV). Thử thêm bản không dấu nếu tên có dấu không ra kết quả. */
export async function geocodeCity(env, city) {
  const cleaned = String(city || '').trim().slice(0, 60) || env.DEFAULT_CITY || 'Hải Phòng';
  const key = `geo:${foldKey(cleaned)}`;

  const cached = await env.BOT_KV.get(key, 'json');
  if (cached) return cached;

  const candidates = [...new Set([cleaned, foldVi(cleaned)])];
  for (const name of candidates) {
    try {
      const res = await fetch(`${GEO_URL}?name=${encodeURIComponent(name)}&count=1&language=vi&format=json`);
      if (!res.ok) continue;
      const data = await res.json();
      const hit = data?.results?.[0];
      if (hit) {
        const loc = {
          name: hit.name,
          region: hit.admin1 || hit.country || '',
          lat: hit.latitude,
          lon: hit.longitude,
        };
        await env.BOT_KV.put(key, JSON.stringify(loc));
        return loc;
      }
    } catch (err) {
      console.error('[weather] geocode lỗi:', err);
    }
  }
  return null;
}

export async function fetchForecast(loc) {
  const params = new URLSearchParams({
    latitude: String(loc.lat),
    longitude: String(loc.lon),
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'Asia/Ho_Chi_Minh',
    forecast_days: '1',
  });
  const res = await fetch(`${FORECAST_URL}?${params.toString()}`);
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);

  const data = await res.json();
  const c = data.current || {};
  const d = data.daily || {};
  return {
    temp: Math.round(c.temperature_2m),
    feels: Math.round(c.apparent_temperature),
    humidity: Math.round(c.relative_humidity_2m ?? 0),
    precip: c.precipitation ?? 0,
    code: c.weather_code ?? 0,
    wind: Math.round(c.wind_speed_10m ?? 0),
    max: Math.round(d.temperature_2m_max?.[0] ?? c.temperature_2m),
    min: Math.round(d.temperature_2m_min?.[0] ?? c.temperature_2m),
    rainChance: d.precipitation_probability_max?.[0] ?? null,
  };
}

export async function getCityWeather(env, city) {
  const loc = await geocodeCity(env, city);
  if (!loc) return null;
  const w = await fetchForecast(loc);
  return { ...w, city: loc.name, region: loc.region };
}

export function classify(w) {
  return {
    rainy: w.precip > 0 || RAIN_CODES.has(w.code),
    thunder: THUNDER_CODES.has(w.code),
    cold: w.temp < COLD_THRESHOLD,
    hot: w.temp > HOT_THRESHOLD,
    humid: w.humidity >= 85,
    windy: w.wind >= 25,
  };
}

/** Sinh danh sách câu thoại phù hợp với thời tiết hiện tại. */
export function conditionLines(w) {
  const c = classify(w);
  const lines = [];
  if (c.thunder) lines.push(pick(PHRASES.thunder));
  else if (c.rainy) lines.push(pick(PHRASES.rain));
  if (c.cold) lines.push(pick(PHRASES.cold));
  if (c.hot) lines.push(pick(PHRASES.hot));
  if (c.humid && !c.rainy) lines.push(pick(PHRASES.humid));
  if (c.windy) lines.push(pick(PHRASES.windy));
  if (lines.length === 0) lines.push(pick(PHRASES.mild));
  return lines;
}

/** Thẻ thời tiết đầy đủ dùng cho /weather. */
export function weatherCard(w, label) {
  const [desc, icon] = describeWeather(w.code);
  const rain = w.rainChance != null ? ` · ☔ Khả năng mưa ${w.rainChance}%` : '';
  return [
    `${icon} <b>${escapeHtml(label)}</b>: ${escapeHtml(desc)}`,
    `🌡️ ${w.temp}°C (cảm giác ${w.feels}°C) · 💧 ${w.humidity}% · 🌬️ ${w.wind} km/h`,
    `📈 Cao nhất ${w.max}°C · 📉 Thấp nhất ${w.min}°C${rain}`,
  ].join('\n');
}

/** Nội dung nhắc nhở tự động theo buổi (sáng/trưa/tối). */
export function buildReminder(slot, city, w) {
  const greeting = pick(PHRASES[slot] || PHRASES.noon);
  if (!w) {
    return `<b>${greeting}</b>\n🗺️ Hôm nay chưa lấy được dữ liệu thời tiết, mọi người tự xem ngoài trời nha!`;
  }
  const [desc, icon] = describeWeather(w.code);
  return [
    `<b>${greeting}</b>`,
    `${icon} ${escapeHtml(city)}: ${w.temp}°C, ${escapeHtml(desc)}`,
    ...conditionLines(w),
  ].join('\n');
}

/** Gửi nhắc nhở cho mọi nhóm đã bật /reminders on. Mỗi thành phố chỉ gọi API một lần mỗi lượt. */
export async function sendScheduledReminders(env, slot) {
  const groups = await listReminderGroups(env, MAX_GROUPS_PER_RUN);
  const cache = new Map();

  for (const g of groups) {
    const city = g.city || env.DEFAULT_CITY || 'Hải Phòng';
    const key = foldKey(city);

    if (!cache.has(key)) {
      try {
        cache.set(key, await getCityWeather(env, city));
      } catch (err) {
        console.error('[weather] lấy dữ liệu lỗi:', err);
        cache.set(key, null);
      }
    }

    const res = await sendMessage(env, g.chat_id, buildReminder(slot, city, cache.get(key)));

    // Bot bị kick hoặc nhóm không còn tồn tại thì tắt nhắc để khỏi gọi lại
    if (!res.ok && /kicked|not found|forbidden|blocked/i.test(res.description || '')) {
      await updateGroupField(env, g.chat_id, 'reminders_on', 0);
    }
  }
}
