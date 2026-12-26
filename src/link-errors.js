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

function durationLabel(seconds, lang = "vi") {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  if (lang === "en") {
    for (const [unit, singular, plural] of [[86400, "day", "days"], [3600, "hour", "hours"], [60, "minute", "minutes"]]) {
      if (seconds >= unit && seconds % unit === 0) {
        const n = seconds / unit;
        return `${n} ${n === 1 ? singular : plural}`;
      }
    }
    return `${seconds} seconds`;
  }
  for (const [unit, label] of [[86400, "ngày"], [3600, "giờ"], [60, "phút"]]) {
    if (seconds >= unit && seconds % unit === 0) return `${seconds / unit} ${label}`;
  }
  return `${seconds} giây`;
}

export function describeExpiredLink(meta, now = Date.now(), lang = "vi") {
  const summary = expirySummary(meta);
  const duration = durationLabel(summary.ttlSeconds, lang);
  const elapsed = Math.max(0, now - summary.expiresAt);
  if (lang === "en") {
    let text = duration ? `This ${duration} link` : "This link";
    if (summary.createdAt) text += `, created on ${DATE_FORMAT.format(summary.createdAt)},`;
    let ago;
    if (elapsed >= 86400000) {
      const d = Math.floor(elapsed / 86400000);
      ago = `expired ${d} ${d === 1 ? "day" : "days"} ago`;
    } else if (elapsed >= 3600000) {
      const h = Math.floor(elapsed / 3600000);
      ago = `expired ${h} ${h === 1 ? "hour" : "hours"} ago`;
    } else if (elapsed >= 60000) {
      const m = Math.floor(elapsed / 60000);
      ago = `expired ${m} ${m === 1 ? "minute" : "minutes"} ago`;
    } else {
      ago = "just expired";
    }
    return `${text} ${ago}.`;
  }
  let text = duration ? `Liên kết có thời hạn ${duration}` : "Liên kết này";
  if (summary.createdAt) text += `, được tạo ngày ${DATE_FORMAT.format(summary.createdAt)}`;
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

export function linkErrorResponse(id, uploadBase, brand, expiry = null, lang = "vi") {
  const isEn = lang === "en";
  const heading = expiry
    ? (isEn ? "Link Expired" : "Liên kết đã hết hạn")
    : (isEn ? "Link Not Found" : "Không tìm thấy liên kết");
  const description = expiry
    ? describeExpiredLink(expiry, Date.now(), isEn ? "en" : "vi")
    : (isEn ? "This link does not exist or was deleted." : "Mã này không tồn tại hoặc đã bị xóa.");
  const lookupLabel = isEn ? "Look up code" : "Tra cứu mã khác";
  const createLabel = isEn ? "Create new" : "Tạo mới";
  const navLabel = isEn ? "Continue" : "Tiếp tục";
  const iconSvg = expiry
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/><path d="M9.5 9.5a2 2 0 1 1 2.7 1.85c-.7.3-.95.75-.95 1.4"/><circle cx="11.25" cy="15.2" r=".6" fill="currentColor" stroke="none"/></svg>`;

  return new Response(`<!DOCTYPE html>
<html lang="${isEn ? "en" : "vi"}" data-theme="light"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${heading} – ${escapeHtml(brand)}</title>
<script>try{var t=localStorage.getItem('context-theme');if(t==='dark'||t==='dim'||t==='light')document.documentElement.dataset.theme=t;}catch(e){}</script>
<style>
:root,[data-theme="light"]{--bg:#f8fafc;--card:#ffffff;--border:#e2e8f0;--ink:#0f172a;--muted:#64748b;--accent:#1455be;--soft:#eff6ff;--soft-border:#dbeafe;--shadow:0 20px 44px -16px rgba(15,23,42,.08),0 2px 6px rgba(15,23,42,.04);--face:rgba(250,252,255,.92);--edge:#ffffff;--btn-ink:#19243a;--shade:#13274820;--pface:#e2eeffed;--pink:#1455be}
[data-theme="dark"]{--bg:#0f0f0f;--card:#1a1c22;--border:rgba(255,255,255,.1);--ink:#f3f4f6;--muted:#9ca3af;--accent:#60a5fa;--soft:rgba(96,165,250,.12);--soft-border:rgba(96,165,250,.25);--shadow:0 24px 60px -16px rgba(0,0,0,.6);--face:#262a32ed;--edge:#ffffff26;--btn-ink:#f4f6fb;--shade:#0005;--pface:#153463ed;--pink:#bbd9ff}
[data-theme="dim"]{--bg:#0a111e;--card:#131d31;--border:rgba(153,222,255,.16);--ink:#f1f5f9;--muted:#94a3b8;--accent:#60a5fa;--soft:rgba(96,165,250,.14);--soft-border:rgba(153,222,255,.22);--shadow:0 24px 60px -16px rgba(2,6,23,.65);--face:#1b2942ed;--edge:#99deff2b;--btn-ink:#f1f5f9;--shade:#0006;--pface:#153463ed;--pink:#bbd9ff}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--ink);font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
main{width:min(100%,420px);padding:34px 28px 30px;border-radius:26px;background:var(--card);border:1px solid var(--border);box-shadow:var(--shadow);text-align:center}
.code{display:inline-flex;align-items:center;justify-content:center;margin:0 auto 18px;padding:6px 18px;border-radius:999px;background:var(--soft);border:1px solid var(--soft-border);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:20px;font-weight:800;letter-spacing:.08em;color:var(--accent)}
.icon{display:grid;place-items:center;width:58px;height:58px;margin:0 auto 16px;border-radius:18px;background:var(--soft);border:1px solid var(--soft-border);color:var(--accent)}
.icon svg{width:26px;height:26px}
h1{font-size:21px;font-weight:750;letter-spacing:-.02em;line-height:1.3;margin:0 0 8px}
p{margin:0;font-size:14.5px;line-height:1.6;color:var(--muted)}
nav{display:flex;justify-content:center;gap:10px;flex-wrap:wrap;margin-top:24px}
.reader-action{position:relative;isolation:isolate;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:42px;padding:0 18px;border:0;border-radius:999px;font:600 14px/1.2 system-ui,sans-serif;white-space:nowrap;background:transparent;color:var(--btn-ink);text-decoration:none;cursor:pointer;user-select:none;transition:color .16s ease,transform .18s ease}
.reader-action .action-content{display:contents}
.reader-action::before{content:"";position:absolute;inset:0;z-index:-1;border-radius:inherit;background:linear-gradient(150deg,#ffffff25,transparent 65%,#ffffff18),var(--face);backdrop-filter:blur(16px) saturate(150%);box-shadow:inset 0 0 0 1px var(--edge),inset 0 3px 6px var(--shade),inset 0 -2px 3px var(--edge),0 4px 12px -3px var(--shade);transition:opacity .16s ease}
.reader-action>canvas{opacity:0;transition:opacity .16s ease}
.reader-action[data-glass-ready]:is(:hover,:focus-visible,:active)::before{opacity:0}
.reader-action[data-glass-ready]:is(:hover,:focus-visible,:active)>canvas{opacity:1}
.reader-action[data-glass-tone=dark]:is(:hover,:focus-visible,:active){color:#fff}
.reader-action[data-glass-tone=light]:is(:hover,:focus-visible,:active){color:#14213a}
.reader-action.btn-primary{--face:var(--pface);--btn-ink:var(--pink)}
.reader-action:focus-visible{outline:2px solid #388bff;outline-offset:3px}
@media(prefers-reduced-motion:no-preference){.reader-action:not([data-glass-ready]):hover{transform:scale(1.04)}.reader-action:not([data-glass-ready]):active{transform:scale(.97)}}
@media(max-width:480px){main{padding:28px 20px 24px;border-radius:22px}nav{flex-direction:column}.reader-action{width:100%}}
</style>
<script defer src="/glass-rail.js"></script>
</head><body><main>
<div class="code">${escapeHtml(id)}</div>
<div class="icon" aria-hidden="true">${iconSvg}</div>
<h1>${heading}</h1><p>${escapeHtml(description)}</p>
<nav aria-label="${navLabel}"><a class="reader-action btn-primary" href="${escapeHtml(uploadBase)}/">${lookupLabel}</a><a class="reader-action" href="${escapeHtml(uploadBase)}/txt">${createLabel}</a></nav>
</main></body></html>`, {
    status: expiry ? 410 : 404,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "vary": "Accept-Language, Cookie" }
  });
}
