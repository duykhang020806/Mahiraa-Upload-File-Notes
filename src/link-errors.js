const DATE_FORMAT = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric"
});

export function expirySummary(meta) {
  const createdAt = Number(meta.createdAt) || null;
  const expiresAt = Number(meta.expiresAt);
  const ttl = Number(meta.ttlSeconds);
  return {
    createdAt, expiresAt, kind: meta.kind || null,
    ttlSeconds: ttl > 0 ? ttl :
      (createdAt && expiresAt > createdAt ? Math.max(1, Math.round((expiresAt - createdAt) / 60000)) * 60 : null)
  };
}

function durationLabel(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  for (const [unit, label] of [[86400, "ngày"], [3600, "giờ"], [60, "phút"]]) {
    if (seconds >= unit && seconds % unit === 0) return `${seconds / unit} ${label}`;
  }
  return `${seconds} giây`;
}

export function describeExpiredLink(meta, now = Date.now()) {
  const summary = expirySummary(meta);
  const duration = durationLabel(summary.ttlSeconds);
  let text = duration ? `Liên kết có thời hạn ${duration}` : "Liên kết này";
  if (summary.createdAt) text += `, được tạo ngày ${DATE_FORMAT.format(summary.createdAt)}`;
  const elapsed = Math.max(0, now - summary.expiresAt);
  let ago;
  if (elapsed >= 86400000) ago = `đã hết hạn ${Math.floor(elapsed / 86400000)} ngày trước`;
  else if (elapsed >= 3600000) ago = `đã hết hạn ${Math.floor(elapsed / 3600000)} giờ trước`;
  else if (elapsed >= 60000) ago = `đã hết hạn ${Math.floor(elapsed / 60000)} phút trước`;
  else ago = "vừa hết hạn";
  return `${text}${summary.createdAt ? " và " : " "}${ago}.`;
}

export async function rememberExpiredLink(env, id, meta) {
  // Store dates/duration only, never note content, filenames or destination URLs.
  const summary = expirySummary(meta);
  if (!Number.isFinite(summary.expiresAt) || summary.expiresAt <= 0) return;
  await env.NOTES.put(`expired/${id}.json`, JSON.stringify(summary), {
    httpMetadata: { contentType: "application/json" }
  });
}

export async function getExpiredLink(env, id) {
  const object = await env.NOTES.get(`expired/${id}.json`);
  if (!object) return null;
  try {
    const meta = JSON.parse(await object.text());
    return Number(meta.expiresAt) > 0 && Number(meta.expiresAt) <= Date.now() ? meta : null;
  } catch { return null; }
}

export function expiredCheckResult(meta) {
  return { exists: false, expired: true, ...expirySummary(meta), error: describeExpiredLink(meta) };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);
}

export function linkErrorResponse(id, uploadBase, brand, expiry = null) {
  const heading = expiry ? "Liên kết đã hết hạn" : "Không tìm thấy liên kết";
  const description = expiry ? describeExpiredLink(expiry) :
    "Liên kết này không tồn tại hoặc đã bị xóa. Vui lòng kiểm tra lại mã hoặc liên hệ người chia sẻ.";
  return new Response(`<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${heading} – ${escapeHtml(brand)}</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#f5f8ff;color:#172033;font-family:system-ui,sans-serif}
main{width:min(100%,540px);padding:40px 30px;border:1px solid #dfe6f3;border-radius:24px;background:#fff;text-align:center;box-shadow:0 12px 40px #1720330a}
.brand{color:#64748b;font-size:14px}.icon{display:grid;place-items:center;width:64px;height:64px;margin:24px auto;border-radius:20px;background:#eff4ff;color:#2563eb;font-size:32px}
h1{font-size:25px;line-height:1.3;margin:0 0 16px}p{line-height:1.8;color:#58667d}.code{font-size:14px}code{padding:4px 10px;background:#eff4ff;border-radius:6px;color:#2563eb}
nav{display:flex;justify-content:center;gap:12px;flex-wrap:wrap;margin-top:28px}a{padding:12px 20px;border-radius:12px;background:#2563eb;color:white;text-decoration:none;font-weight:600}a.secondary{background:#eff4ff;color:#2563eb}a:focus-visible{outline:3px solid #93b4ff;outline-offset:3px}
@media(prefers-color-scheme:dark){body{background:#101827;color:#edf3ff}main{background:#172235;border-color:#2c3b52}p,.brand{color:#b0bdd0}.icon,code,a.secondary{background:#233653;color:#a9c7ff}}
</style></head><body><main>
<div class="brand">${escapeHtml(brand)}</div>
<div class="icon" aria-hidden="true">${expiry ? "⌛" : "?"}</div>
<h1>${heading}</h1><p>${escapeHtml(description)}</p>
<p class="code">Mã liên kết: <code>${escapeHtml(id)}</code></p>
<nav aria-label="Tiếp tục"><a href="${escapeHtml(uploadBase)}/#code">Tra cứu mã khác</a><a class="secondary" href="${escapeHtml(uploadBase)}/#txt">Tạo liên kết mới</a></nav>
</main></body></html>`, {
    status: expiry ? 410 : 404,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }
  });
}
