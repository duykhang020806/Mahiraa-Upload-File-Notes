// A durable R2 outbox, separate from expiring public uploads.
export const TELEGRAM_MAX_BYTES = 50 * 1024 * 1024;
const PREFIX = "telegram-backup/";
const PENDING = `${PREFIX}pending/`;
const RATE_LIMIT = `${PREFIX}rate-limit.json`;
const JSON_OPTIONS = { httpMetadata: { contentType: "application/json" } };

export function telegramBackupEnabled(env) {
  return env.TELEGRAM_BACKUP_ENABLED === "true" &&
    Boolean(env.TELEGRAM_BOT_TOKEN && /^-\d+$/.test(env.TELEGRAM_CHAT_ID || ""));
}

function pendingKey(time, backupId) {
  return `${PENDING}${String(time).padStart(15, "0")}-${backupId}`;
}

async function readJson(bucket, key) {
  const object = await bucket.get(key);
  return object ? JSON.parse(await object.text()) : null;
}

export async function enqueueTelegramBackup(env, upload, bytes) {
  if (bytes.byteLength > TELEGRAM_MAX_BYTES) {
    return { status: "skipped", reason: "over_50_mb" };
  }
  if (!telegramBackupEnabled(env)) return { status: "disabled" };

  const backupId = crypto.randomUUID();
  const recordKey = `${PREFIX}records/${backupId}.json`;
  const dataKey = `${PREFIX}data/${backupId}`;
  const queuedAt = Date.now();
  const record = {
    ...upload, backupId, dataKey, queuedAt, status: "pending", attempts: 0
  };
  try {
    // Keep independent bytes: deleting the public upload must not erase a retry.
    await env.NOTES.put(dataKey, bytes, {
      httpMetadata: { contentType: upload.contentType }
    });
    await env.NOTES.put(recordKey, JSON.stringify(record), JSON_OPTIONS);
    await env.NOTES.put(pendingKey(queuedAt, backupId), recordKey);
    return { status: "pending" };
  } catch {
    // Never print fetch errors/URLs: they may contain the bot token.
    console.error("telegram_backup_enqueue_failed", { backupId, uploadId: upload.id });
    return { status: "failed", reason: "enqueue_failed" };
  }
}

function formatBackupSize(bytes) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

function formatBackupTime(timestamp) {
  // Preserve the existing UTC time; only change its presentation.
  const iso = new Date(timestamp).toISOString();
  return `${iso.slice(11, 16)}-${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
}

function documentBody(record, object, chatId) {
  const boundary = `mahira-${crypto.randomUUID()}`;
  const encoder = new TextEncoder();
  const caption = [
    `Mahira backup · ${record.id}`,
    `File: ${record.filename}`,
    `Size: ${formatBackupSize(record.size)}`,
    `Uploaded: ${formatBackupTime(record.createdAt)}`
  ].join("\n");
  const filename = record.filename.replace(/["\\\r\n]/g, "_");
  const type = /^[\w.+-]+\/[\w.+-]+$/.test(record.contentType)
    ? record.contentType : "application/octet-stream";
  const header = encoder.encode(
    `--${boundary}\r\nContent-Disposition: form-data; name="chat_id"\r\n\r\n${chatId}\r\n` +
    `--${boundary}\r\nContent-Disposition: form-data; name="caption"\r\n\r\n${caption}\r\n` +
    `--${boundary}\r\nContent-Disposition: form-data; name="document"; filename="${filename}"\r\n` +
    `Content-Type: ${type}\r\n\r\n`
  );
  const footer = encoder.encode(`\r\n--${boundary}--\r\n`);
  const reader = object.body.getReader();
  let started = false;
  const body = new ReadableStream({
    async pull(controller) {
      if (!started) {
        started = true;
        controller.enqueue(header);
        return;
      }
      const { value, done } = await reader.read();
      if (!done) controller.enqueue(value);
      else {
        controller.enqueue(footer);
        controller.close();
        reader.releaseLock();
      }
    },
    cancel(reason) { return reader.cancel(reason); }
  });
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

export async function processTelegramBackups(env) {
  if (!telegramBackupEnabled(env)) return;
  const startedAt = Date.now();
  const rateLimit = await readJson(env.NOTES, RATE_LIMIT);
  if (rateLimit?.until > startedAt) return;
  // Bound each run to avoid overlapping minute ticks and stay below R2 limits.
  const listed = await env.NOTES.list({ prefix: PENDING, limit: 5 });
  let lastSendAt = 0;
  for (const entry of listed.objects) {
    if (Date.now() - startedAt > 35000) break;
    const dueAt = Number(entry.key.slice(PENDING.length, PENDING.length + 15));
    if (dueAt > Date.now()) break;
    const pointer = await env.NOTES.get(entry.key);
    if (!pointer) continue;
    const recordKey = await pointer.text();
    const record = await readJson(env.NOTES, recordKey);
    if (!record) {
      console.error("telegram_backup_record_missing", { key: entry.key });
      continue;
    }
    // A previous send may have succeeded just before cleanup failed.
    if (record.status === "sent") {
      await env.NOTES.delete(record.dataKey);
      await env.NOTES.delete(entry.key);
      continue;
    }
    if (record.nextAttemptAt > Date.now()) {
      // Recover a retry whose old marker survived a failed delete.
      await env.NOTES.put(pendingKey(record.nextAttemptAt, record.backupId), recordKey);
      if (entry.key !== pendingKey(record.nextAttemptAt, record.backupId)) {
        await env.NOTES.delete(entry.key);
      }
      continue;
    }

    let retryAfter = 0;
    let errorCode = "send_failed";
    try {
      const object = await env.NOTES.get(record.dataKey);
      if (!object) throw new Error("missing_payload");
      if (object.size > TELEGRAM_MAX_BYTES) throw new Error("oversize_payload");
      // At most five documents/minute, spaced below Telegram's group rate limit.
      const pause = Math.max(0, 3100 - (Date.now() - lastSendAt));
      if (pause) await new Promise(resolve => setTimeout(resolve, pause));
      const { body, contentType } = documentBody(record, object, env.TELEGRAM_CHAT_ID);
      lastSendAt = Date.now();
      const response = await fetch(
        `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendDocument`, {
          method: "POST", headers: { "content-type": contentType },
          body, duplex: "half",
          signal: AbortSignal.timeout(Math.max(1000, Math.min(25000, 45000 - (Date.now() - startedAt))))
        }
      );
      const result = await response.json();
      retryAfter = Math.max(0, Number(result.parameters?.retry_after) || 0);
      const message = result.result;
      const media = message?.document || message?.audio || message?.animation ||
        message?.video || message?.voice || message?.video_note || message?.sticker ||
        (Array.isArray(message?.photo) ? message.photo[message.photo.length - 1] : null);
      if (!response.ok || !result.ok || !media?.file_id) {
        errorCode = `telegram_${Number(result.error_code) || response.status}`;
        throw new Error(errorCode);
      }
      // Save Telegram IDs before deleting payload; expiry only touches public keys.
      await env.NOTES.put(recordKey, JSON.stringify({
        ...record, status: "sent", attempts: record.attempts + 1,
        errorCode: null, nextAttemptAt: null,
        sentAt: Date.now(), chatId: message.chat.id,
        messageId: message.message_id, fileId: media.file_id,
        fileUniqueId: media.file_unique_id
      }), JSON_OPTIONS);
    } catch {
      const attempts = record.attempts + 1;
      const delaySeconds = Math.max(retryAfter, Math.min(21600, 60 * 2 ** Math.min(attempts - 1, 9)));
      const nextAttemptAt = Date.now() + delaySeconds * 1000;
      if (retryAfter) {
        await env.NOTES.put(RATE_LIMIT, JSON.stringify({
          until: Date.now() + retryAfter * 1000
        }), JSON_OPTIONS);
      }
      await env.NOTES.put(recordKey, JSON.stringify({
        ...record, status: "retrying", attempts, nextAttemptAt, errorCode
      }), JSON_OPTIONS);
      // New marker first: a failed move cannot lose the backup job.
      await env.NOTES.put(pendingKey(nextAttemptAt, record.backupId), recordKey);
      await env.NOTES.delete(entry.key);
      console.error("telegram_backup_retry", { backupId: record.backupId, errorCode, attempts });
      // Respect a group-wide flood limit before attempting any more files.
      if (retryAfter) break;
      continue;
    }
    await env.NOTES.delete(record.dataKey);
    await env.NOTES.delete(entry.key);
  }
}
