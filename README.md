# 🤖 Quản Gia Hài Hước — Bot Telegram trên Cloudflare Workers

Bot quản lý nhóm, giải trí và nhắc thời tiết tự động. Chạy 24/7 trên Cloudflare Workers, miễn phí, không cần máy chủ.

## Mục lục
1. Chuẩn bị
2. Cài đặt công cụ
3. Tạo bot Telegram
4. Tạo KV và D1 trên Cloudflare
5. Điền ID vào wrangler.toml
6. Tạo bảng dữ liệu
7. Cài bí mật (token)
8. Deploy
9. Kết nối webhook
10. Thêm bot vào nhóm
11. Bật nhắc thời tiết
12. Danh sách lệnh
13. Kiểm tra và xử lý sự cố
14. Giới hạn gói miễn phí

---

## 1. Chuẩn bị

- Tài khoản **Cloudflare** (miễn phí): https://dash.cloudflare.com/sign-up
- Tài khoản **Telegram**
- Máy tính có **Node.js 18 trở lên**. Kiểm tra bằng lệnh:
  ```bash
  node -v
  ```
  Nếu chưa có, tải tại https://nodejs.org (chọn bản LTS).

---

## 2. Cài đặt công cụ

Giải nén file zip, mở Terminal (macOS/Linux) hoặc PowerShell (Windows), vào thư mục `quan-gia-hai-huoc` rồi chạy:

```bash
npm install
npx wrangler login
```

Lệnh `login` mở trình duyệt. Bấm **Allow** để cho phép Wrangler truy cập tài khoản Cloudflare.

---

## 3. Tạo bot Telegram

1. Mở Telegram, tìm **@BotFather**.
2. Gõ `/newbot`, đặt tên hiển thị và username (phải kết thúc bằng `bot`, ví dụ `QuanGiaHaiHuocBot`).
3. BotFather trả về một **token** dạng `123456:ABC...`. Lưu lại, không chia sẻ cho ai.
4. Quan trọng: gõ `/setprivacy`, chọn bot của bạn, rồi chọn **Disable**. Nhờ vậy bot đọc được mọi tin nhắn trong nhóm để đếm topchat, chống spam và lọc link. Nếu không tắt, bot chỉ thấy lệnh.

---

## 4. Tạo KV và D1 trên Cloudflare

Chạy hai lệnh sau:

```bash
npx wrangler kv namespace create BOT_KV
```

Kết quả có dạng `id = "abc123..."`. Copy giá trị `id` này.

```bash
npx wrangler d1 create quan-gia-db
```

Kết quả có dạng `database_id = "xyz789..."`. Copy giá trị `database_id` này.

---

## 5. Điền ID vào `wrangler.toml`

Mở `wrangler.toml` và thay các chỗ sau:

```toml
BOT_USERNAME = "QuanGiaHaiHuocBot"        # username bot, không có dấu @

[[kv_namespaces]]
binding = "BOT_KV"
id = "abc123..."                          # ID KV vừa copy

[[d1_databases]]
binding = "BOT_DB"
database_name = "quan-gia-db"
database_id = "xyz789..."                 # ID D1 vừa copy
```

---

## 6. Tạo bảng dữ liệu

```bash
npx wrangler d1 execute quan-gia-db --remote --file=schema.sql
```

Thấy thông báo thành công là được. Có thể chạy lại lệnh này an toàn vì các câu lệnh đều có `IF NOT EXISTS`.

---

## 7. Cài bí mật (token)

Token không được ghi vào code. Dùng lệnh sau, rồi dán token từ BotFather vào:

```bash
npx wrangler secret put BOT_TOKEN
```

Tạo một chuỗi bí mật ngẫu nhiên cho webhook. Ví dụ trên macOS/Linux:

```bash
openssl rand -hex 24
```

Trên Windows, bạn có thể tự gõ một chuỗi dài gồm chữ và số. Sau đó:

```bash
npx wrangler secret put WEBHOOK_SECRET
```

Nếu muốn một người (chính bạn) luôn có quyền admin dù không phải admin trong nhóm, lấy User ID của mình bằng lệnh `/id` trong bot rồi chạy:

```bash
npx wrangler secret put OWNER_ID
```

Bước này không bắt buộc.

---

## 8. Deploy

```bash
npx wrangler deploy
```

Khi xong, Wrangler in ra địa chỉ dạng:

```
https://quan-gia-hai-huoc.<tên-tài-khoản>.workers.dev
```

Mở địa chỉ này trên trình duyệt. Nếu thấy dòng *"Quản Gia Hài Hước đang trực 24/7!"* nghĩa là đã deploy thành công.

---

## 9. Kết nối webhook

Webhook là đường để Telegram gửi tin nhắn đến bot. Thay `<TOKEN>`, `<URL>` và `<WEBHOOK_SECRET>` bằng giá trị của bạn. URL phải kết thúc bằng `/webhook`:

```bash
curl -X POST "https://api.telegram.org/bot<TOKEN>/setWebhook" \
  -d "url=https://quan-gia-hai-huoc.<tên-tài-khoản>.workers.dev/webhook" \
  -d "secret_token=<WEBHOOK_SECRET>"
```

Kết quả phải là `{"ok":true,"result":true,...}`.

Kiểm tra lại webhook:

```bash
curl "https://api.telegram.org/bot<TOKEN>/getWebhookInfo"
```

Nếu có trường `last_error_message`, đọc nội dung để biết lỗi (thường là sai `WEBHOOK_SECRET` hoặc sai URL).

---

## 10. Thêm bot vào nhóm

1. Mở nhóm Telegram, bấm tên nhóm, chọn **Thêm thành viên** và tìm bot của bạn.
2. Vào **Quản trị viên**, bấm **Thêm quản trị viên** rồi chọn bot.
3. Cấp các quyền sau:
   - Xóa tin nhắn
   - Chặn hoặc cấm thành viên (cần cho /mute, /ban, /kick, /warn)
   - Ghim tin nhắn (cần cho /pin)
   - Quản lý chat và quyền (cần cho /lock)
4. Bot sẽ gửi lời cảm ơn khi được thêm vào nhóm.

Lưu ý: nếu bot không có quyền admin, các lệnh quản trị sẽ báo lỗi.

---

## 11. Bật nhắc thời tiết

Trong nhóm, admin gõ lần lượt:

```
/setcity Hải Phòng
/reminders on
```

Bot sẽ tự nhắc lúc **7h sáng, 12h trưa và 19h tối** (giờ Việt Nam). Mỗi nhắc kèm nhiệt độ và câu thoại phù hợp:

| Điều kiện | Ví dụ câu thoại |
|---|---|
| Dưới 20°C | 🧊 Nay lạnh teo luôn, mặc ấm vào nha cả nhà! |
| Trên 33°C | ☀️ Nắng cháy máy, nhớ uống nước và bôi kem chống nắng! |
| Đang mưa | 🌧️ Ngoài trời đang mưa, ra đường nhớ mang áo mưa kẻo thành súp! |

Mỗi điều kiện có nhiều câu khác nhau nên bot không lặp lại máy móc.

---

## 12. Danh sách lệnh

Các lệnh có dấu `[ ]` là tùy chọn. Lệnh có `|` nghĩa là chọn một trong các giá trị.

### 🛡️ Quản trị (chỉ admin)

| Lệnh | Cách dùng | Ví dụ |
|---|---|---|
| `/warn` | Reply tin nhắn hoặc gắn @tên, kèm lý do | `/warn spam link` |
| `/unwarn` | Gỡ 1 cảnh cáo | Reply rồi gõ `/unwarn` |
| `/mute` | Câm người dùng 10 phút, 2 giờ hoặc 1 ngày | `/mute 2h` |
| `/unmute` | Gỡ câm | `/unmute @ten` |
| `/kick` | Đuổi khỏi nhóm, vẫn vào lại được | Reply rồi gõ `/kick` |
| `/ban` | Cấm vĩnh viễn | `/ban 123456789` |
| `/clean` | Dọn số tin nhắn gần nhất (mặc định 10). Reply tin nhắn để dọn từ tin đó | `/clean 20` |
| `/lock` · `/unlock` | Khóa hoặc mở chat | `/lock` |
| `/pin` · `/unpin` | Ghim hoặc bỏ ghim. Reply tin nhắn cần ghim | Reply rồi gõ `/pin` |
| `/setwelcome` | Đặt lời chào, `{name}` là tên thành viên mới. Gõ `off` để tắt | `/setwelcome Chào {name}! 🎉` |
| `/setrules` | Đặt nội quy | `/setrules 1. Không spam 2. Tôn trọng nhau` |
| `/setcity` | Đặt thành phố của nhóm | `/setcity Đà Nẵng` |
| `/reminders` | Bật tắt nhắc thời tiết | `/reminders off` |
| `/anti` | Bật tắt bộ lọc link, spam, từ khóa | `/anti link on` |
| `/badwords` | Đặt danh sách từ khóa cấm, cách nhau bằng dấu phẩy | `/badwords cá độ, vay nhanh` |
| `/settings` | Xem cấu hình nhóm | `/settings` |

> Khi dùng `/warn`, `/mute`... bằng cách reply, bot ưu tiên người được reply. Nếu cần gắn tên, hãy đảm bảo không reply ai khác.

### 🎉 Giải trí

| Lệnh | Tác dụng | Ví dụ |
|---|---|---|
| `/roast` | Cà khịa nhẹ | `/roast @ten` hoặc `/roast` để tự cà khịa 😂 |
| `/khen` | Khen cho vui | `/khen @ten` |
| `/ship` | Đo độ hợp nhau | `/ship An + Bình` hoặc reply rồi gõ `/ship` |
| `/check` | Máy đo ngẫu nhiên | `/check độ đẹp trai của tôi` |
| `/choose` | Chọn giúp | `/choose ăn phở | ăn bún | ăn cơm` |
| `/taixiu` | Tài xỉu với 3 xúc xắc | `/taixiu tài` |
| `/baucua` | Bầu cua | `/baucua cua` |
| `/coinflip` | Tung đồng xu | `/coinflip` |
| `/roll` | Quay số | `/roll 1000` |
| `/8ball` | Hỏi quả cầu thần | `/8ball tối nay đi chơi không?` |
| `/fortune` | Vận may trong ngày, mỗi người một kết quả | `/fortune` |
| `/quote` | Câu nói hay | `/quote` |
| `/topchat` | Top nói nhiều nhất | `/topchat` |
| `/vibe` | Đo nhiệt độ nhóm trong 1 giờ qua | `/vibe` |
| `/mood` | Đoán vibe nhóm kèm thời tiết | `/mood` |

### 🧰 Tiện ích

| Lệnh | Tác dụng | Ví dụ |
|---|---|---|
| `/id` | Xem ID chat và người dùng | `/id` |
| `/afk` | Báo bận, bot tự trả lời khi ai tag bạn | `/afk đi ăn cơm` |
| `/rules` | Xem nội quy | `/rules` |
| `/weather` | Thời tiết kèm gợi ý trang phục | `/weather Hà Nội` |
| `/time` | Giờ Việt Nam | `/time` |
| `/ping` | Kiểm tra độ trễ | `/ping` |
| `/help` | Xem danh sách lệnh | `/help` |

### 🤖 Tự động

- Chào mừng thành viên mới theo `/setwelcome`.
- Báo tạm biệt khi có người rời nhóm.
- Trả lời hộ khi ai tag hoặc reply người đang AFK.
- Tự gỡ AFK và chào mừng khi người AFK nhắn lại.
- Lọc link và từ khóa khi bật `/anti`.
- Chống spam: gửi quá 7 tin trong 10 giây sẽ bị xóa và cảnh cáo.
- Cảnh cáo đủ 3 lần thì tự câm 1 giờ.
- Admin và chủ bot không bị kiểm duyệt.

---

## 13. Kiểm tra và xử lý sự cố

Xem log trực tiếp để debug:

```bash
npx wrangler tail
```

| Triệu chứng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| Bot không trả lời | Sai webhook hoặc sai secret | Chạy lại bước 9, kiểm tra `getWebhookInfo` |
| Lỗi 401 trong log | `WEBHOOK_SECRET` không khớp | Đặt lại secret và chạy lại `setWebhook` |
| Lệnh admin báo "không đủ quyền" | Bot chưa được cấp quyền admin | Làm lại bước 10 |
| Không có nhắc thời tiết | Chưa bật `/reminders on` hoặc chưa có `/setcity` | Gõ lại hai lệnh ở bước 11 |
| `/weather` báo không tìm thấy | Tên thành phố sai | Thử tên khác, ví dụ "Hà Nội" |
| Không đếm được topchat | Chưa tắt privacy mode | Làm lại bước 3, `/setprivacy` → Disable |
| Cảnh cáo không tự câm | Bot thiếu quyền chặn thành viên | Cấp lại quyền admin |

---

## 14. Giới hạn gói miễn phí

- **Workers**: 100.000 request mỗi ngày.
- **Cron Triggers**: miễn phí, bot dùng 3 lịch.
- **D1**: 100.000 lượt ghi và 5 triệu lượt đọc mỗi ngày. Mỗi tin nhắn trong nhóm tốn khoảng 1–2 lượt ghi.
- **KV**: 1.000 lượt ghi mỗi ngày. Bot chỉ ghi KV khi đổi cấu hình, đặt AFK hoặc lần đầu tra thành phố, nên hầu như không chạm giới hạn.
- **Subrequest**: mỗi lần chạy nhắc nhở gửi tối đa 40 nhóm để không vượt 50 subrequest của gói miễn phí.
- **Chống spam theo cửa sổ thời gian** dựa trên D1 nên chính xác với nhóm vừa và nhỏ. Với nhóm rất lớn, nên nâng cấp lên gói trả phí và dùng Durable Objects.

Nếu nhóm có nhiều hơn 40 chat bật nhắc, hãy nâng cấp gói Workers Paid để tăng giới hạn.
