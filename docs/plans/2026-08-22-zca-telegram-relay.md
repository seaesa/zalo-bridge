# Plan: Zalo → Telegram relay với sliding-window aggregation

> Cập nhật theo phản hồi: bỏ E2E thủ công nặng; **unit test chỉ cho core logic thực sự cần thiết** (`MessageWindowService`); chạy smoke thủ công tối giản một lần khi go-live.

## 1. Mục tiêu

Nhận tin nhắn riêng (DM) từ người dùng Zalo gửi tới tài khoản cá nhân, gom các tin nhắn liên tiếp theo cửa sổ trượt (sliding window) per-user, rồi đẩy một batch duy nhất lên Telegram kèm nút ✅ Xác nhận / ❌ Từ chối. Khi xác nhận → forward batch tới destination (chưa chốt → stub log); khi từ chối → đánh dấu hủy.

## 2. Luồng dữ liệu

```
ZaloService (listener zca-js)
   │  filter: ThreadType.User && !msg.isSelf && typeof content === 'string'
   ▼
MessageWindowService.push(normalizedMessage)
   │  debounce per threadId:
   │    - quietTimer: reset mỗi tin mới, flush sau WINDOW_QUIET_MS im lặng
   │    - maxTimer : set 1 lần khi buffer trống, flush cưỡng bức sau WINDOW_MAX_WAIT_MS
   │    - cap      : flush ngay khi đủ WINDOW_MAX_MESSAGES tin
   ▼  onFlush(handler): {batchId: randomUUID(), threadId, messages}
RelayOrchestrator (OnApplicationBootstrap wiring)
   │
   ├──► TelegramService.notifyBatch(batch) → sendMessage + inline_keyboard
   │       callback_data: `cfm:${batchId}` / `rej:${batchId}`
   │       startPolling(): getUpdates long-poll timeout=25s + offset,
   │         dispatch callback_query → answerCallbackQuery + editMessageText trạng thái
   │         pending Map<batchId,{threadId,messages,messageId,TTLtimer}>; TTL hết hạn → "hết hạn"
   │         lỗi fetch/network → log + backoff, KHÔNG crash process
   ▼
RelayDestination.send(threadId, messages)
   └── impl v1: LogDestination (log JSON) — destination thật chốt sau
```

## 3. Config (env)

| Key | Bắt buộc | Mặc định (.env.example) | Ý nghĩa |
|---|---|---|---|
| `TELEGRAM_BOT_TOKEN` | yes | — | Bot token từ @BotFather |
| `TELEGRAM_CHAT_ID` | yes | — | Chat đích nhận notification |
| `ZALO_CREDENTIALS_PATH` | yes | `./credentials/zalo.json` | File credentials zca-js (gitignored) |
| `WINDOW_QUIET_MS` | yes | `15000` | Im lặng bao lâu thì flush |
| `WINDOW_MAX_MESSAGES` | yes | `20` | Cap số tin trong 1 batch |
| `WINDOW_MAX_WAIT_MS` | yes | `300000` | Chờ tối đa kể cả user còn gõ |
| `TELEGRAM_CONFIRM_TTL_MS` | no | `600000` | TTL nút confirm trước khi hết hạn |

Đọc qua `Config` interface (`src/modules/common/model/config.ts`) + Joi schema (`config.provider.ts`). Không gọi `process.env` rải rác.

## 4. Tasks

### T1 — Config plumbing
Thêm field vào `Config`, Joi schema (`.unknown()` giữ nguyên), `.env.example` có comment 1 dòng/key, `.gitignore` thêm `/credentials`.

### T2 — Login script `src/scripts/zalo-login.ts`
- Đặt trong `src/` vì tsc `rootDir`-less include `src/**/*`; chạy: `npx env-cmd -f .env npx ts-node src/scripts/zalo-login.ts`.
- Flow: `new Zalo().loginQR()` → quét QR → `api.getContext()` → persist `{ cookie: ctx.cookie.toJSON()?.cookies ?? [], imei, userAgent }` validate đủ truthy → `fs.promises.writeFile(ZALO_CREDENTIALS_PATH)`.

### T3 — Module `src/modules/zalo/`
- `service/zalo.service.ts`: `start(onMessage)` / `stop()`.
  - Load credentials (ENOENT → throw hướng dẫn chạy login script).
  - Restart: `zalo.login(credentials)`; fallback `loginQR()` nếu login fail.
  - Listener: `api.listener.on('message', handler)` + `.start()`; filter User && !isSelf && string content.
  - Chuẩn hóa → `NormalizedMessage { threadId, msgId, content, receivedAt: number }` (`model/zalo-message.model.ts`).
- Provider `ZaloApi` qua token `Service.ZALO_API` (factory đọc credentials). Type: `type ZaloApi = Awaited<ReturnType<Zalo['loginQR']>>` — không cast.
- Barrels: `service/index.ts`, `model/index.ts`, module export qua `zalo/index.ts`.

### T4 — Module `src/modules/window/` ⭐ core logic
- `service/message-window.service.ts`:
  - `push(msg)`: append buffer per `threadId`; reset quietTimer; set maxTimer nếu buffer mới tạo; flush ngay khi đủ cap.
  - `registerFlushHandler(handler)`.
  - `flush(threadId)`: clear timers, emit `{ batchId: randomUUID(), threadId, messages }`, xóa entry.
  - `onModuleDestroy()`: clear toàn bộ timers.
  - Inject số liệu window qua `Config` (readonly DI).
- **Unit test** `message-window.service.spec.ts` — phần DUY NHẤT được viết unit test (core logic): quiet-flush, max-wait flush, cap flush, reset timer đúng khi tin liên tiếp, cleanup timers khi destroy. Fake timer của jest.

### T5 — Module `src/modules/telegram/`
- `service/telegram.service.ts`: native `fetch` lên `https://api.telegram.org/bot{token}/...`.
  - `notifyBatch(batch)`: text = tên/ngắn gọn + số tin + preview nội dung (truncate), `reply_markup.inline_keyboard` 2 nút; trả về `message_id`.
  - `startPolling()`: vòng lặp `getUpdates?timeout=25&offset=…`; xử lý `callback_query` → parse prefix `cfm:`/`rej:` → `answerCallbackQuery` + `editMessageText` trạng thái; pending Map + TTL timer.
  - Timeout fetch bằng `AbortController` (~10s); catch-all + log + backoff; `stopPolling()` dừng flag.
- Không unit test HTTP/polling (không phải core logic thuần).

### T6 — Module `src/modules/wiring`
- `src/modules/relay/`: `relay.module.ts` + `service/relay-orchestrator.service.ts` (OnApplicationBootstrap: window.onFlush → telegram.notifyBatch; callback → RelayDestination.send hoặc discard) + `model/relay-destination.model.ts` (interface) + `service/log-destination.service.ts`.
- Token mới: `Service.RELAY_DESTINATION = 'relay.destination'`, `Service.ZALO_API = 'zalo.api'` (đã thêm sẵn trong tokens.ts).
- `app.module.ts`: imports alphabetical `CommonModule, PassengerModule, ZaloModule, WindowModule, TelegramModule, RelayModule`.
- Event-driven services start ở bootstrap lifecycle, dọn timers/listener ở `OnModuleDestroy`.

## 5. Chính sách kiểm thử (mới)

- ❌ Bỏ kịch bản E2E thủ công nhiều bước như bản cũ.
- ✅ Unit test **duy nhất** cho `MessageWindowService` (debounce/max-cap/timers/cleanup) — dùng `jest.useFakeTimers()`.
- ✅ Gate tự động: `npm run lint && npm run build && npm test` exit 0.
- ✅ Smoke thủ công tối giản (làm 1 lần khi có env thật):
  1. Điền env → chạy login script quét QR.
  2. `npm run dev` → gửi vài tin DM từ Zalo → nhận **1** notification Telegram sau ~15s im lặng.
  3. Nhấn ✅ thấy log forward; ❌ thấy discard; để quá TTL thấy "hết hạn".

## 6. Ràng buộc chung

Tuân thủ `AGENTS.md`: không `any`, không default export, barrels, token DI cho custom provider, LoggerService thay console.*, explicit accessibility + readonly DI, member ordering, import order, single quotes, max-len 180, không commit khi chưa được yêu cầu.
