import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../src/index.js";
import { describeExpiredLink } from "../src/link-errors.js";

class MemoryNotes {
  data = new Map();
  async put(key, value) { this.data.set(key, String(value)); }
  async get(key) {
    const text = this.data.get(key);
    return text === undefined ? null : { text: async () => text };
  }
  async delete(key) { this.data.delete(key); }
  async head(key) { return this.data.has(key) ? { key } : null; }
  async list({ prefix }) {
    return { objects: [...this.data.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })), truncated: false };
  }
}

const createdAt = Date.UTC(2026, 9, 10, 18); // 11/10 in Vietnam.
const expiresAt = createdAt + 3600000;
const now = expiresAt + 58 * 86400000;
const expected = "Liên kết có thời hạn 1 giờ, được tạo ngày 11/10/2026 và đã hết hạn 58 ngày trước.";
const expiredMeta = { key: "files/a123.txt", kind: "file", createdAt, expiresAt, ttlSeconds: 3600, filename: "secret.txt", targetUrl: "https://private.example/" };

function fetchPage(env, path, host = "cnote.site") {
  return worker.fetch(new Request(`https://${host}${path}`), env);
}

test("Vietnamese expiry description uses Vietnam dates and actual elapsed time", () => {
  assert.equal(describeExpiredLink(expiredMeta, now), expected);
  assert.equal(describeExpiredLink({ ...expiredMeta, ttlSeconds: undefined, createdAt: createdAt + 1500 }, now), expected);
  assert.match(describeExpiredLink(expiredMeta, expiresAt + 3 * 3600000), /3 giờ trước\.$/);
  assert.match(describeExpiredLink(expiredMeta, expiresAt + 4 * 60000), /4 phút trước\.$/);
  assert.match(describeExpiredLink(expiredMeta, expiresAt), /vừa hết hạn\.$/);
  assert.equal(describeExpiredLink({ expiresAt }, now), "Liên kết này đã hết hạn 58 ngày trước.");
});

test("expired file returns 410 and still explains expiry after its content and metadata are deleted", async t => {
  t.mock.method(Date, "now", () => now);
  const env = { NOTES: new MemoryNotes() };
  await env.NOTES.put("meta/a123", JSON.stringify(expiredMeta));
  await env.NOTES.put(expiredMeta.key, "private document content");
  for (let i = 0; i < 2; i++) {
    const response = await fetchPage(env, "/a123");
    assert.equal(response.status, 410);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const html = await response.text();
    assert.ok(html.includes(expected));
    assert.ok(html.includes("Cnote.site nền tảng chia sẻ"));
    assert.ok(html.includes('https://upload.cnote.site/#code'));
    assert.ok(!html.includes("private document content"));
  }
  assert.equal(await env.NOTES.get("meta/a123"), null);
  assert.equal(await env.NOTES.get(expiredMeta.key), null);
  const history = JSON.parse(await (await env.NOTES.get("expired/a123.json")).text());
  assert.deepEqual(Object.keys(history).sort(), ["createdAt", "expiresAt", "kind", "ttlSeconds"]);
});

test("API lookup preserves expiry details for a later page visit, including uppercase lookup", async t => {
  t.mock.method(Date, "now", () => now);
  const env = { NOTES: new MemoryNotes() };
  await env.NOTES.put("meta/a123", JSON.stringify(expiredMeta));
  const first = await (await fetchPage(env, "/api/check?id=A123")).json();
  assert.equal(first.exists, false);
  assert.equal(first.expired, true);
  assert.equal(first.error, expected);
  const again = await (await fetchPage(env, "/api/check?id=A123")).json();
  assert.equal(again.error, expected);
  assert.equal((await fetchPage(env, "/a123")).status, 410);
});

test("cron cleanup retains expiry history and a valid reused ID takes precedence", async t => {
  t.mock.method(Date, "now", () => now);
  const env = { NOTES: new MemoryNotes() };
  await env.NOTES.put("meta/a123", JSON.stringify(expiredMeta));
  let task;
  await worker.scheduled({ cron: "0 */6 * * *" }, env, { waitUntil(promise) { task = promise; } });
  await task;
  assert.equal((await fetchPage(env, "/a123")).status, 410);
  await env.NOTES.put("meta/a123", JSON.stringify({ kind: "url", targetUrl: "https://example.com/", expiresAt: null }));
  const live = await fetchPage(env, "/a123");
  assert.equal(live.status, 301);
  assert.equal(live.headers.get("location"), "https://example.com/");
  assert.equal((await (await fetchPage(env, "/api/check?id=a123")).json()).exists, true);
});

test("missing links return Vietnamese 404 without inventing dates on either brand", async () => {
  const env = { NOTES: new MemoryNotes() };
  for (const host of ["cnote.site", "mahira.top"]) {
    for (const path of ["/9999", "/z999"]) {
      const response = await fetchPage(env, path, host);
      assert.equal(response.status, 404);
      const html = await response.text();
      assert.ok(html.includes("Không tìm thấy liên kết"));
      assert.ok(!html.includes("được tạo ngày"));
      assert.ok(html.includes(host === "cnote.site" ? "Cnote.site nền tảng chia sẻ" : "Mahira"));
    }
  }
});

test("legacy notes lacking creation time show only known expiry facts", async t => {
  t.mock.method(Date, "now", () => now);
  const env = { NOTES: new MemoryNotes() };
  await env.NOTES.put("meta/1234", JSON.stringify({ kind: "text", key: "pastes/1234.txt", expiresAt }));
  const response = await fetchPage(env, "/1234");
  assert.equal(response.status, 410);
  const html = await response.text();
  assert.ok(html.includes("Liên kết này đã hết hạn 58 ngày trước."));
  assert.ok(!html.includes("được tạo ngày"));
});
