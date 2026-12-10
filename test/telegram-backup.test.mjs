import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../src/index.js";
import {
  enqueueTelegramBackup, processTelegramBackups, TELEGRAM_MAX_BYTES
} from "../src/telegram-backup.js";

const encoder = new TextEncoder();
class MemoryBucket {
  objects = new Map();
  async put(key, value, options = {}) {
    const bytes = typeof value === "string" ? encoder.encode(value) : new Uint8Array(value).slice();
    this.objects.set(key, { bytes, options });
  }
  async get(key) {
    const item = this.objects.get(key);
    if (!item) return null;
    return {
      size: item.bytes.length,
      body: new Blob([item.bytes]).stream(),
      text: async () => new TextDecoder().decode(item.bytes),
      arrayBuffer: async () => item.bytes.slice().buffer,
      httpMetadata: item.options.httpMetadata,
      customMetadata: item.options.customMetadata,
      writeHttpMetadata(headers) {
        if (item.options.httpMetadata?.contentType) {
          headers.set("content-type", item.options.httpMetadata.contentType);
        }
      }
    };
  }
  async head(key) { return this.objects.has(key) ? { key } : null; }
  async delete(key) { this.objects.delete(key); }
  async list({ prefix = "", limit = 1000 }) {
    const keys = [...this.objects.keys()].filter(key => key.startsWith(prefix)).sort();
    return { objects: keys.slice(0, limit).map(key => ({ key })), truncated: false };
  }
  keys(prefix) { return [...this.objects.keys()].filter(key => key.startsWith(prefix)); }
  async records() {
    return Promise.all(this.keys("telegram-backup/records/").map(async key =>
      JSON.parse(await (await this.get(key)).text())));
  }
}

function environment() {
  return {
    NOTES: new MemoryBucket(), TELEGRAM_BACKUP_ENABLED: "true",
    TELEGRAM_BOT_TOKEN: "test-token-not-real", TELEGRAM_CHAT_ID: "-1001234567890"
  };
}
const upload = {
  id: "a123", filename: "photo.png", kind: "image",
  contentType: "image/png", size: 4, createdAt: 1800000000000
};
const bytes = new Uint8Array([0, 128, 254, 255]);
function telegramSuccess() {
  return Response.json({ ok: true, result: {
    message_id: 123, chat: { id: -1001234567890 },
    document: { file_id: "telegram-file", file_unique_id: "unique-file" }
  } });
}
function runCron(env, cron) {
  let task;
  worker.scheduled({ cron }, env, { waitUntil(promise) { task = promise; } });
  return task;
}

test("disabled, incomplete configuration and files above 50 MB do not queue data", async () => {
  const env = environment();
  env.TELEGRAM_BACKUP_ENABLED = "false";
  assert.deepEqual(await enqueueTelegramBackup(env, upload, bytes), { status: "disabled" });
  env.TELEGRAM_BACKUP_ENABLED = "true";
  env.TELEGRAM_CHAT_ID = "invalid-chat";
  assert.equal((await enqueueTelegramBackup(env, upload, bytes)).status, "disabled");
  env.TELEGRAM_CHAT_ID = "-1001234567890";
  // A byteLength-only object proves the rejected file is never read/copied.
  assert.deepEqual(await enqueueTelegramBackup(env, upload, { byteLength: TELEGRAM_MAX_BYTES + 1 }), {
    status: "skipped", reason: "over_50_mb"
  });
  assert.equal(env.NOTES.objects.size, 0);
});

test("exactly 50 MB is accepted", async () => {
  const env = environment();
  const file = new Uint8Array(TELEGRAM_MAX_BYTES);
  assert.equal((await enqueueTelegramBackup(env, { ...upload, size: file.length }, file)).status, "pending");
  assert.equal(env.NOTES.keys("telegram-backup/pending/").length, 1);
});

test("sends exact original bytes as document, saves Telegram IDs and cleans only temporary data", async t => {
  const env = environment();
  const documentBytes = new Uint8Array(168298);
  documentBytes.set(bytes);
  await env.NOTES.put("images/a123.png", documentBytes);
  await enqueueTelegramBackup(env, {
    ...upload, size: documentBytes.length, createdAt: Date.UTC(2026, 11, 9, 14, 29, 28)
  }, documentBytes);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls++;
    assert.equal(url, "https://api.telegram.org/bottest-token-not-real/sendDocument");
    const form = await new Response(init.body, { headers: init.headers }).formData();
    assert.equal(form.get("chat_id"), env.TELEGRAM_CHAT_ID);
    assert.equal(form.get("document").name, "photo.png");
    assert.deepEqual(new Uint8Array(await form.get("document").arrayBuffer()), documentBytes);
    assert.equal(form.get("caption"), [
      "Mahira backup · a123",
      "File: photo.png",
      "Size: 164.4KB",
      "Uploaded: 14:29-09-12-2026"
    ].join("\n"));
    return telegramSuccess();
  });
  await processTelegramBackups(env);
  const [record] = await env.NOTES.records();
  assert.equal(record.status, "sent");
  assert.equal(record.fileId, "telegram-file");
  assert.equal(record.messageId, 123);
  assert.equal(calls, 1);
  assert.equal(env.NOTES.keys("telegram-backup/data/").length, 0);
  assert.equal(env.NOTES.keys("telegram-backup/pending/").length, 0);
  assert.ok(await env.NOTES.get("images/a123.png"));
  await processTelegramBackups(env);
  assert.equal(calls, 1);
});

test("expired public file is deleted while queued bytes survive and can still be sent", async t => {
  const env = environment();
  await env.NOTES.put("files/a123.png", bytes);
  await env.NOTES.put("meta/a123", JSON.stringify({
    key: "files/a123.png", kind: "file", expiresAt: Date.now() - 1
  }));
  await enqueueTelegramBackup(env, upload, bytes);
  await runCron(env, "0 */6 * * *");
  assert.equal(await env.NOTES.get("meta/a123"), null);
  assert.equal(await env.NOTES.get("files/a123.png"), null);
  assert.equal(env.NOTES.keys("telegram-backup/data/").length, 1);
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    await new Response(init.body).arrayBuffer();
    return telegramSuccess();
  });
  await runCron(env, "* * * * *");
  assert.equal((await env.NOTES.records())[0].status, "sent");
  // A later expiry sweep does not delete the successful backup record.
  await runCron(env, "0 */6 * * *");
  assert.equal((await env.NOTES.records())[0].status, "sent");
});

test("429 keeps payload, honors retry_after and stops sending other jobs", async t => {
  const env = environment();
  await enqueueTelegramBackup(env, upload, bytes);
  await enqueueTelegramBackup(env, { ...upload, id: "b456" }, bytes);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    calls++;
    await new Response(init.body).arrayBuffer();
    return Response.json({ ok: false, error_code: 429, parameters: { retry_after: 600 } }, { status: 429 });
  });
  const before = Date.now();
  await processTelegramBackups(env);
  assert.equal(calls, 1);
  const record = (await env.NOTES.records()).find(item => item.status === "retrying");
  assert.equal(record.attempts, 1);
  assert.ok(record.nextAttemptAt >= before + 600000);
  assert.equal(env.NOTES.keys("telegram-backup/data/").length, 2);
  assert.equal(env.NOTES.keys("telegram-backup/pending/").length, 2);
  await processTelegramBackups(env);
  assert.equal(calls, 1, "retry_after pauses the whole group across cron ticks");
});

test("one cron tick sends at most five jobs and spaces requests", async t => {
  const env = environment();
  for (let i = 0; i < 6; i++) {
    await enqueueTelegramBackup(env, { ...upload, id: `a12${i}` }, bytes);
  }
  const pauses = [];
  t.mock.method(globalThis, "setTimeout", (callback, ms) => {
    pauses.push(ms);
    callback();
  });
  const fetchMock = t.mock.method(globalThis, "fetch", async (_url, init) => {
    await new Response(init.body).arrayBuffer();
    return telegramSuccess();
  });
  await processTelegramBackups(env);
  assert.equal(fetchMock.mock.callCount(), 5);
  assert.equal(pauses.length, 4);
  assert.ok(pauses.every(ms => ms > 2500 && ms <= 3100));
  assert.equal(env.NOTES.keys("telegram-backup/pending/").length, 1);
});

test("network failure retries later without leaking token and later succeeds", async t => {
  const env = environment();
  await enqueueTelegramBackup(env, upload, bytes);
  const errors = [];
  t.mock.method(console, "error", (...args) => errors.push(args));
  const fetchMock = t.mock.method(globalThis, "fetch", async (_url, init) => {
    await new Response(init.body).arrayBuffer();
    throw new Error(`Failed request containing ${env.TELEGRAM_BOT_TOKEN}`);
  });
  await processTelegramBackups(env);
  let [record] = await env.NOTES.records();
  assert.equal(record.status, "retrying");
  assert.ok(!JSON.stringify(errors).includes(env.TELEGRAM_BOT_TOKEN));
  await processTelegramBackups(env);
  assert.equal(fetchMock.mock.callCount(), 1, "future job must not send early");
  t.mock.method(Date, "now", () => record.nextAttemptAt + 1);
  fetchMock.mock.mockImplementation(async (_url, init) => {
    await new Response(init.body).arrayBuffer();
    return telegramSuccess();
  });
  await processTelegramBackups(env);
  [record] = await env.NOTES.records();
  assert.equal(record.status, "sent");
  assert.equal(record.attempts, 2);
});

test("cleanup failure after confirmed send does not send the file twice", async t => {
  const env = environment();
  await enqueueTelegramBackup(env, upload, bytes);
  const realDelete = env.NOTES.delete.bind(env.NOTES);
  let failCleanup = true;
  t.mock.method(env.NOTES, "delete", async key => {
    if (failCleanup && key.startsWith("telegram-backup/data/")) throw new Error("R2 unavailable");
    return realDelete(key);
  });
  const fetchMock = t.mock.method(globalThis, "fetch", async (_url, init) => {
    await new Response(init.body).arrayBuffer();
    return telegramSuccess();
  });
  await assert.rejects(processTelegramBackups(env), /R2 unavailable/);
  assert.equal((await env.NOTES.records())[0].status, "sent");
  failCleanup = false;
  await processTelegramBackups(env);
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal(env.NOTES.keys("telegram-backup/pending/").length, 0);
});

test("both upload routes queue backup without making a Telegram request", async t => {
  const env = environment();
  const fetchMock = t.mock.method(globalThis, "fetch", () => { throw new Error("must not send inline"); });
  for (const path of ["/api/image", "/api/file"]) {
    const response = await worker.fetch(new Request(`https://upload.mahira.top${path}?ttl=86400`, {
      method: "POST", headers: { "content-type": "image/png", "x-filename": "photo.png" }, body: bytes
    }), env);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.backup.status, "pending");
    assert.ok(result.url);
    assert.ok(result.rawUrl);
    assert.ok(await env.NOTES.get(`meta/${result.id}`));
  }
  assert.equal(env.NOTES.keys("telegram-backup/pending/").length, 2);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("outbox failure does not break successful public upload", async t => {
  const env = environment();
  const realPut = env.NOTES.put.bind(env.NOTES);
  t.mock.method(env.NOTES, "put", async (key, ...args) => {
    if (key.startsWith("telegram-backup/")) throw new Error("R2 write failed");
    return realPut(key, ...args);
  });
  t.mock.method(console, "error", () => {});
  const response = await worker.fetch(new Request("https://upload.mahira.top/api/file", {
    method: "POST", headers: { "content-type": "application/octet-stream" }, body: bytes
  }), env);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.backup.status, "failed");
  assert.ok(await env.NOTES.get(`meta/${result.id}`));
});
