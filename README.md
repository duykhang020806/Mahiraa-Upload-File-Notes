# Mahira Upload / Cnote

Nền tảng chia sẻ ghi chú, tệp tin, hình ảnh và rút gọn liên kết, chạy trên Cloudflare Workers + R2.

## Tính năng

- Tra cứu nội dung bằng mã 4 ký tự.
- Chia sẻ ghi chú UTF-8, ảnh và tệp; giao diện nhận file tối đa 95 MB, API giới hạn 100 MiB.
- Thời hạn lưu: 1, 7, 15, 30 ngày hoặc không hết hạn.
- Rút gọn URL và tạo mã QR.
- Giao diện sáng, tối và dim; hỗ trợ màn hình di động.
- Nhận diện riêng cho Mahira và Cnote theo hostname.
- Trang lỗi tiếng Việt, hiển thị thông tin hết hạn khi còn dữ liệu thời gian.
- Backup tùy chọn sang nhóm/kênh Telegram riêng cho file tối đa 50 MiB.

## Cài đặt và chạy

Dùng Node.js 24 hoặc mới hơn.

```powershell
git clone https://github.com/duykhang020806/mahira-upload.git
cd mahira-upload
npm ci
npm test
npm run dev
```

## Triển khai lên Cloudflare

1. Sửa tên Worker và bucket R2 trong `wrangler.json` cho tài khoản của bạn.
2. Đăng nhập và tạo bucket (nếu chưa có):

   ```powershell
   npx wrangler login
   npx wrangler r2 bucket create mahira-notes
   ```

3. Deploy:

   ```powershell
   npm run deploy
   ```

4. Trong Cloudflare Dashboard → Workers & Pages → Worker → Settings → Domains & Routes, gắn tên miền cần dùng. Dự án hiện nhận diện `mahira.top` / `upload.mahira.top` và `cnote.site` / `upload.cnote.site`. Khi dùng tên miền khác, cập nhật ánh xạ hostname/URL trong `src/index.js`, `src/cnote-branding.js` và các file `public/`.

Bản công khai đặt `TELEGRAM_BACKUP_ENABLED=false`. Token bot và ID nhóm/kênh được cấu hình riêng bằng Wrangler Secret, không nằm trong repository.

## Lưu ý TTL

Worker kiểm tra TTL mỗi lần truy cập và xóa ngay khi phát hiện hết hạn.
Có thể thêm R2 Lifecycle để dọn rác định kỳ, nhưng lifecycle của R2 không phù hợp để đảm bảo chính xác từng phút; Cloudflare ghi nhận object thường được xóa trong khoảng 24 giờ sau mốc lifecycle.

Trang lỗi được Việt hóa cho cả Mahira và Cnote. Khi có dữ liệu, link hết hạn hiển thị thời hạn, ngày tạo theo giờ Việt Nam và số ngày/giờ/phút đã hết hạn. Trước khi xóa dữ liệu công khai, Worker lưu riêng ngày tạo, ngày hết hạn và thời hạn tại `expired/{id}.json` trong R2; không lưu nội dung/file/tên file/URL đích tại đây. Trang trả HTTP 410 cho link đã xác nhận hết hạn, HTTP 404 cho mã không tồn tại. API `/api/check` cũng trả lời bằng tiếng Việt với thông tin tương ứng. Link đã bị xóa metadata trước bản cập nhật sẽ không thể hiển thị lại ngày tạo/thời hạn nếu không còn bản ghi. Khi mã ngắn được sử dụng lại, link hợp lệ mới được ưu tiên.

## Backup ảnh và file sang Telegram

Tính năng mặc định **tắt** cho tới khi bạn tạo bot/nhóm và cấu hình xong.

- Backup các upload mới qua `/api/image` và `/api/file`, tối đa 50 × 1024 × 1024 byte. File lớn hơn vẫn upload lên web bình thường nhưng không gửi Telegram. Không backup text note/link rút gọn.
- Gửi nguyên file bằng `sendDocument`, kể cả ảnh. Caption chỉ có 4 dòng: `Mahira backup · mã upload`, tên file, dung lượng B/KB/MB và thời điểm upload UTC dạng `HH:mm-dd-MM-yyyy`. Backup ID chỉ lưu trong bản ghi R2.
- Bản Telegram được giữ lại khi bản trên web hết hạn. Không có lệnh xóa Telegram trong luồng dọn file.
- Hàng đợi lưu trong R2, cron chạy mỗi phút, tối đa 5 file/lượt (khoảng 300 file/giờ nếu gửi nhanh). Có giãn cách giữa các lần gửi và thử lại với thời gian chờ tăng dần; phản hồi 429 tuân theo `retry_after`.
- Trong thời gian chờ gửi, một bản tạm độc lập được giữ ở R2 để việc hết hạn file gốc không làm mất backup. Sau khi gửi thành công, xóa bản tạm và giữ bản ghi JSON có Telegram file/message ID. Các thao tác này phát sinh dung lượng và lượt đọc/ghi R2.
- Chỉ áp dụng cho upload mới sau khi bật. Không tự quét lại file cũ.

### Tạo bot và nhóm riêng

1. Mở [@BotFather](https://t.me/BotFather) trong Telegram, gửi `/newbot`, đặt tên và username cho bot. Giữ kín token được cấp.
2. Tạo một nhóm riêng tư, thêm bot vào nhóm và cho phép gửi tin nhắn/tài liệu. Không cần cấp quyền quản trị nếu nhóm đã cho phép bot gửi file. Tắt chế độ tự xóa tin nhắn của nhóm.
3. Trong nhóm, gửi `/start@username_bot_cua_ban`.
4. Trên máy cá nhân, dùng PowerShell để lấy ID nhóm (token nhập ẩn, không dán vào chat hay URL trình duyệt):

   ```powershell
   $telegramTokenSecure = Read-Host 'Bot token' -AsSecureString
   $telegramToken = [System.Net.NetworkCredential]::new('', $telegramTokenSecure).Password
   try {
     $telegramUpdates = Invoke-RestMethod -Method Post -Uri ('https://api.telegram.org/bot' + $telegramToken + '/getUpdates')
     $telegramUpdates.result | ForEach-Object { $_.message.chat } |
       Where-Object { $_.type -in @('group', 'supergroup') } |
       Select-Object id, title -Unique
   } finally {
     Remove-Variable telegramToken, telegramTokenSecure -ErrorAction SilentlyContinue
   }
   ```

   Lấy `id` của đúng nhóm, bao gồm dấu âm (thường dạng `-100...`). Nếu chưa thấy, gửi lại lệnh có nhắc username bot rồi chạy lại. Dùng bot mới riêng cho backup; không cài webhook cho bot này.

Với kênh riêng tư (Channel), thêm bot tại **Administrators → Add Administrator** và bật **Post Messages**. ID kênh có thể lấy từ link tin nhắn: ví dụ `https://t.me/c/1234567890/5` tương ứng ID Bot API `-1001234567890`. Dùng ID của đúng nhóm/kênh của bạn khi cấu hình secret.

### Cấu hình và bật

Trong thư mục chứa `wrangler.json`, chạy lần lượt và nhập giá trị ở lời nhắc:

```powershell
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
```

Đổi `TELEGRAM_BACKUP_ENABLED` trong `wrangler.json` từ `"false"` thành `"true"`, rồi chạy `npm run deploy`.
Nếu muốn dừng gửi, đổi lại `"false"` và deploy; file đang chờ vẫn ở R2 và sẽ được gửi tiếp khi bật lại. Các upload mới trong lúc tắt không được xếp hàng.

### Kiểm tra hoạt động

1. Upload một file nhỏ; API trả thêm `backup.status`: `pending`, `disabled`, `skipped` (trên 50 MB), hoặc `failed` (ghi hàng đợi lỗi). `pending` nghĩa là đã xếp hàng, chưa xác nhận Telegram đã nhận.
2. Chờ cron chạy (thường vài phút sau khi cron mới được kích hoạt), mở nhóm để kiểm tra file gốc và caption.
3. Trong R2 Dashboard, xem `telegram-backup/records/`: bản ghi `sent` chứa `chatId`, `messageId`, `fileId`; `retrying` chứa số lần thử, mã lỗi và thời điểm thử tiếp. Có thể dùng `npx wrangler tail` để xem sự kiện `telegram_backup_retry` / `telegram_backup_enqueue_failed`.
4. Upload file lớn hơn 50 MB: vẫn nhận link web, `backup.status` là `skipped`, không có file mới trong nhóm.

Không đặt R2 Lifecycle xóa toàn bucket theo tuổi: phải loại trừ prefix `telegram-backup/` và `expired/`, hoặc chỉ áp dụng cho prefix dữ liệu công khai. Hàng đợi/bản ghi không được công khai qua các route của web.

Nếu Telegram đã nhận file nhưng kết nối bị ngắt trước khi Worker lưu xác nhận, lần thử lại có thể tạo bản trùng; đối chiếu mã upload/thời gian trong caption và bản ghi R2 để nhận biết. Đây là backup phụ, không phải cơ chế gửi đúng một lần tuyệt đối.

Telegram Bot API thông thường có giới hạn tải tự động `getFile` là 20 MB; các file lớn hơn vẫn có thể tải thủ công trong ứng dụng Telegram. Xem [Bot API](https://core.telegram.org/bots/api#senddocument).

Chạy `npm test` để kiểm tra luồng backup và hết hạn bằng R2/Telegram giả lập; không gửi file thật.
