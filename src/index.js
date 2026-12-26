// src/index.js
import { enqueueTelegramBackup, processTelegramBackups } from "./telegram-backup.js";
import { applyRouteSeo, brandCnoteAsset, CNOTE_TITLE, detectLang, normalizeAppRoute } from "./cnote-branding.js";
import { rememberExpiredLink, getExpiredLink, expiredCheckResult, linkErrorResponse } from "./link-errors.js";
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB
const MAX_FILE_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB
const ID_RE = /^\d{4}$/;
const SHORT_URL_RE = /^[a-z]\d{3}(\.[a-zA-Z0-9]{1,8})?$/i;
const TTL_ALLOWED = new Set([
  0,
  1 * 24 * 60 * 60,   // 1 ngày (86400)
  7 * 24 * 60 * 60,   // 7 ngày (604800)
  15 * 24 * 60 * 60,  // 15 ngày (1296000)
  30 * 24 * 60 * 60   // 30 ngày (2592000)
]);

const MIME_MAP = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "image/bmp": "bmp",
  "image/x-icon": "ico"
};

const EXT_TO_MIME = {
  "jpg": "image/jpeg",
  "jpeg": "image/jpeg",
  "png": "image/png",
  "webp": "image/webp",
  "gif": "image/gif",
  "svg": "image/svg+xml",
  "bmp": "image/bmp",
  "ico": "image/x-icon"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*"
    }
  });
}

function randomId() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

async function createId(env) {
  for (let i = 0; i < 30; i++) {
    const id = randomId();
    if (!await env.NOTES.head(`meta/${id}`)) return id;
  }
  throw new Error("Could not allocate an ID.");
}

function randomShortUrlId() {
  const letters = "abcdefghijklmnopqrstuvwxyz";
  const letter = letters[Math.floor(Math.random() * letters.length)];
  const num = String(Math.floor(1 + Math.random() * 999)).padStart(3, "0");
  return `${letter}${num}`;
}

async function createShortUrlId(env) {
  for (let i = 0; i < 40; i++) {
    const id = randomShortUrlId();
    if (!await env.NOTES.head(`meta/${id}`)) return id;
  }
  throw new Error("Không thể tạo mã rút gọn.");
}

function ttlFromRequest(url) {
  const param = url.searchParams.get("ttl");
  if (param === "0" || param === "never" || param === "forever") {
    return 0;
  }
  const ttl = Number(param ?? 86400);
  return TTL_ALLOWED.has(ttl) ? ttl : 86400;
}

async function hashUrl(url) {
  const enc = new TextEncoder().encode(url.trim());
  const buf = await crypto.subtle.digest("SHA-256", enc);
  const arr = Array.from(new Uint8Array(buf));
  return arr.map(b => b.toString(16).padStart(2, "0")).join("");
}

function validateUrl(input) {
  if (!input || typeof input !== "string") {
    return { valid: false, error: "Vui lòng nhập liên kết trang web cần rút gọn." };
  }
  let str = input.trim();
  if (str.length < 3 || str.length > 4096) {
    return { valid: false, error: "Độ dài liên kết không hợp lệ." };
  }

  // Nếu chưa có protocol, kiểm tra xem có phải tên miền hợp lệ không
  if (!/^https?:\/\//i.test(str)) {
    // Phải có định dạng domain.tld (không chứa khoảng trắng)
    if (/^[a-zA-Z0-9-]+\.[a-zA-Z]{2,}/.test(str)) {
      str = "https://" + str;
    } else {
      return { valid: false, error: "Định dạng URL không hợp lệ. Vui lòng nhập link đầy đủ (ví dụ: https://example.com hoặc example.com)." };
    }
  }

  try {
    const parsed = new URL(str);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { valid: false, error: "Chỉ hỗ trợ giao thức http:// hoặc https://" };
    }
    const host = parsed.hostname;
    if (!host || host.includes(" ") || host.includes("..")) {
      return { valid: false, error: "Tên miền trong URL không hợp lệ." };
    }
    const isIp = /^(\d{1,3}\.){3}\d{1,3}$/.test(host);
    const isLocalhost = host === "localhost";
    const hasValidTld = /^[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+$/.test(host) && host.split(".").pop().length >= 2;
    if (!isIp && !isLocalhost && !hasValidTld) {
      return { valid: false, error: "Tên miền (domain) không hợp lệ (cần có phần mở rộng như .com, .vn, .net...)." };
    }
    return { valid: true, url: parsed.href };
  } catch {
    return { valid: false, error: "Định dạng URL không hợp lệ." };
  }
}

function extFromName(name) {
  const clean = String(name || "file").split(/[\\/]/).pop();
  const m = /\.([a-zA-Z0-9]{1,12})$/.exec(clean);
  return m ? m[1].toLowerCase() : "bin";
}

function safeName(name) {
  return String(name || "file").replace(/[^\w.\- ()\[\]]+/g, "_").slice(0, 180) || "file";
}

function formatBytes(bytes) {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return (bytes / Math.pow(k, i)).toFixed(1) + " " + sizes[i];
}

function viewerHtml(id, text, expiresAt, createUrl = "/", titleBrand = "Context", lang = "vi") {
  const isEn = lang === "en";
  const t = isEn
    ? { newNote: "New Note", copyAll: "Copy All", copied: "Copied", enterCode: "Enter Code", codePlaceholder: "4-digit code", go: "Go", invalidCode: "Please enter a 4-digit code." }
    : { newNote: "Tạo mới", copyAll: "Copy All", copied: "Đã sao chép", enterCode: "Nhập 4 số", codePlaceholder: "Nhập 4 số", go: "Đi đến", invalidCode: "Vui lòng nhập đủ 4 chữ số." };
  const safeJson = JSON.stringify(text).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
  return `<!DOCTYPE html>
<html lang="${isEn ? "en" : "vi"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<title>${id} – ${titleBrand}</title>
<meta name="description" content="Context – share whatever you see with others in seconds">
<meta name="robots" content="noindex, nofollow">
<link rel="shortcut icon" href="https://static.ctxt.io/favicon-transparent.png">
<link rel="icon" type="image/png" sizes="32x32" href="https://static.ctxt.io/favicon.png">
<link rel="apple-touch-icon" sizes="180x180" href="https://static.ctxt.io/favicon.png">
<script>
(function() {
  document.addEventListener("contextmenu", function(e) { e.preventDefault(); return false; });
  document.addEventListener("keydown", function(e) {
    if (e.keyCode === 123 || e.key === "F12") { e.preventDefault(); return false; }
    if ((e.ctrlKey || e.metaKey) && (e.keyCode === 85 || e.key === "u" || e.key === "U")) { e.preventDefault(); return false; }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.keyCode === 73 || e.key === "I" || e.key === "i" || e.keyCode === 74 || e.key === "J" || e.key === "j" || e.keyCode === 67 || e.key === "C" || e.key === "c")) { e.preventDefault(); return false; }
    if ((e.ctrlKey || e.metaKey) && (e.keyCode === 83 || e.key === "s" || e.key === "S")) { e.preventDefault(); return false; }
  }, true);
})();
</script>
<script defer src="/glass-rail.js"></script>
<style>
body {
    margin: 0;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #f8fafc;
    color: #1e293b;
}
#topBar {
    position: fixed;
    top: 0; left: 0; right: 0;
    padding: 16px 26px;
    z-index: 999;
    display: flex;
    justify-content: space-between;
    align-items: center;
    pointer-events: none;
}
#topLeft, #topButtons {
    display: flex;
    gap: 10px;
    align-items: center;
    pointer-events: auto;
}
/* A resting glass surface is available before the interactive layer loads. */
.reader-action {
    --face: rgba(250,252,255,.92);
    --edge: #ffffff;
    --ink: #19243a;
    --shade: #13274820;
    position: relative;
    isolation: isolate;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 42px;
    padding: 0 18px;
    border: 0;
    border-radius: 999px;
    font: 600 14px/1.2 system-ui,sans-serif;
    white-space: nowrap;
    background: transparent;
    color: var(--ink);
    text-decoration: none;
    cursor: pointer;
    user-select: none;
    transition: color .16s ease, transform .18s ease;
}
.reader-action .action-content { display:contents; }
.reader-action::before {
    content:"";
    position:absolute;
    inset:0;
    z-index:-1;
    border-radius:inherit;
    background:linear-gradient(150deg,#ffffff25,transparent 65%,#ffffff18),var(--face);
    backdrop-filter:blur(16px) saturate(150%);
    box-shadow:inset 0 0 0 1px var(--edge),inset 0 3px 6px var(--shade),
        inset 0 -2px 3px var(--edge),0 4px 12px -3px var(--shade);
    transition:opacity .16s ease;
}
.reader-action > canvas { opacity:0; transition:opacity .16s ease; }
.reader-action[data-glass-ready]:is(:hover,:focus-visible,:active)::before { opacity:0; }
.reader-action[data-glass-ready]:is(:hover,:focus-visible,:active) > canvas { opacity:1; }
.reader-action[data-glass-tone=dark]:is(:hover,:focus-visible,:active) { color:#fff; }
.reader-action[data-glass-tone=light]:is(:hover,:focus-visible,:active) { color:#14213a; }
.reader-action:focus-visible { outline:2px solid #388bff; outline-offset:3px; }
.reader-action svg { width:17px; height:17px; flex:none; fill:none; stroke:currentColor; stroke-width:1.9; stroke-linecap:round; stroke-linejoin:round; }
.reader-action.btn-primary, #gotoBtn[aria-expanded=true] { --face:#e2eeffed; --ink:#1455be; }
#copyBtn { min-width:137px; }
#copyBtn.copied { --face:#dcfce7; --ink:#086746; }
#copyBtn.copied .copy-icon, #copyBtn:not(.copied) .check-icon { display:none; }
@media (prefers-reduced-motion:no-preference) {
    .reader-action:not([data-glass-ready]):hover { transform:scale(1.04); }
    .reader-action:not([data-glass-ready]):active { transform:scale(.97); }
}
@media (prefers-reduced-motion:reduce) {
    .reader-action, .reader-action::before, .reader-action > canvas { transition:none; }
}
/* Updated Modern 4-Digit Box */
#qrBox {
    position: fixed;
    top: 68px; right: 26px;
    display: none;
    background: #1e293b;
    border: 1px solid rgba(255, 255, 255, 0.15);
    padding: 12px 14px;
    border-radius: 16px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
    z-index: 1000;
    align-items: center;
    gap: 8px;
}
#qrBox input {
    background: #0f172a;
    color: #ffffff;
    border: 1.5px solid rgba(255, 255, 255, 0.18);
    border-radius: 999px;
    padding: 8px 14px;
    font-size: 16px;
    font-weight: 700;
    letter-spacing: 0.18em;
    text-align: center;
    width: 130px;
    outline: none;
    transition: all 0.2s ease;
    box-sizing: border-box;
}
#qrBox input:focus {
    border-color: #00d2ff;
    box-shadow: 0 0 0 3px rgba(0, 210, 255, 0.25);
}
#qrBox input::placeholder {
    color: rgba(255, 255, 255, 0.35);
    letter-spacing: normal;
    font-weight: 500;
    font-size: 13.5px;
}
pre {
    white-space: pre-wrap;
    font-size: 16px;
    background: white;
    padding: 25px;
    border-radius: 8px;
    max-width: 900px;
    margin: 75px auto 40px auto;
    box-shadow: 0 0 10px rgba(0,0,0,0.1);
    line-height: 1.6;
}
@media (max-width: 768px) {
    body {
        background: #0f0f0f;
        color: #e5e5e5;
        padding: 16px;
        margin: 0;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    #topBar { padding: 10px 12px; }
    #topLeft, #topButtons { gap: 6px; }
    .reader-action {
        --face:#262a32ed; --ink:#f4f6fb; --edge:#ffffff26; --shade:#0005;
        font-size:13px; padding:0 12px; gap:6px; min-height:40px;
    }
    .reader-action.btn-primary, #gotoBtn[aria-expanded=true] { --face:#153463ed; --ink:#bbd9ff; }
    #copyBtn { min-width:122px; }
    #copyBtn.copied { --face:#093f35; --ink:#9af4ce; }
    #qrBox {
        top: 56px; right: 12px;
        background: #1e293b;
        border: 1px solid rgba(255, 255, 255, 0.2);
    }
    pre {
        background: #1e1e1e !important;
        color: #e5e5e5 !important;
        padding: 16px !important;
        border-radius: 12px !important;
        font-size: 15px !important;
        line-height: 1.5;
        max-width: 100% !important;
        margin-top: 55px !important;
    }
}
@media (max-width:385px) {
    #topBar { padding-inline:8px; }
    .reader-action { padding-inline:9px; font-size:12px; gap:4px; }
    .reader-action svg { width:15px; height:15px; }
    #copyBtn { min-width:108px; }
}
@media (max-width:345px) {
    #topButtons .reader-action svg { display:none; }
    #copyBtn { min-width:90px; }
}
</style>
</head>
<body>
<div id="topBar">
    <div id="topLeft">
        <a href="${createUrl}" id="newBtn" class="reader-action btn-primary"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>${t.newNote}</a>
    </div>
    <div id="topButtons">
        <button id="copyBtn" class="reader-action"><svg class="copy-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="3"/><path d="M15 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2"/></svg><svg class="check-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m4 12 5 5L20 6"/></svg><span id="copyLabel" aria-live="polite">${t.copyAll}</span></button>
        <button id="gotoBtn" class="reader-action" aria-controls="qrBox" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3 6 21M18 3l-4 18M4 9h17M3 15h17"/></svg>${t.enterCode}</button>
    </div>
</div>
<div id="qrBox">
  <input
    id="noteCode"
    type="text"
    inputmode="numeric"
    pattern="[0-9]{4}"
    maxlength="4"
    placeholder="${t.codePlaceholder}"
    autocomplete="off"
    oninput="this.value = this.value.replace(/[^0-9]/g, '').slice(0, 4)"
  >
  <button id="goNote" class="reader-action btn-primary">${t.go}</button>
</div>
<pre id="contentBox"></pre>
<script>
const copyLabel = document.getElementById("copyLabel");
let resetCopy;
const contentBox = document.getElementById("contentBox");
const copyBtn = document.getElementById("copyBtn");
const gotoBtn = document.getElementById("gotoBtn");
const noteCode = document.getElementById("noteCode");
const goNote = document.getElementById("goNote");
const qrBox = document.getElementById("qrBox");
const text = ${safeJson};
contentBox.textContent = text;

copyBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(text);
  } catch (err) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
  }
  clearTimeout(resetCopy);
  copyLabel.textContent = ${JSON.stringify(t.copied)};
  copyBtn.classList.add("copied");
  resetCopy = setTimeout(() => {
    copyLabel.textContent = ${JSON.stringify(t.copyAll)};
    copyBtn.classList.remove("copied");
  }, 2000);
});

gotoBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  const isVisible = qrBox.style.display === "flex";
  qrBox.style.display = isVisible ? "none" : "flex";
  gotoBtn.setAttribute("aria-expanded", String(!isVisible));
  if (!isVisible) {
    noteCode.focus();
  }
});

document.addEventListener("click", (e) => {
  if (qrBox.style.display === "flex" && !qrBox.contains(e.target) && !gotoBtn.contains(e.target)) {
    qrBox.style.display = "none";
    gotoBtn.setAttribute("aria-expanded", "false");
  }
});

function openNote() {
  const code = noteCode.value.replace(/\\D/g, "").slice(0, 4);
  noteCode.value = code;
  if (code.length !== 4) {
    alert(${JSON.stringify(t.invalidCode)});
    noteCode.focus();
    return;
  }
  window.location.href = "/" + code;
}

goNote.addEventListener("click", openNote);
noteCode.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    openNote();
  }
});
</script>
</body>
</html>`;
}

function imageViewerHtml(id, meta, rawUrl, createUrl = "https://img.mahira.top/") {
  const expiry = meta.expiresAt ? new Date(meta.expiresAt).toLocaleString("vi-VN") : "Vĩnh viễn";
  const sizeFormatted = meta.size ? formatBytes(meta.size) : "";
  const safeFilename = (meta.filename || "image").replace(/[<>"'&]/g, "");

  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<title>${id} – Mahira Image</title>
<meta name="robots" content="noindex, nofollow">
<link rel="icon" type="image/png" sizes="32x32" href="https://static.ctxt.io/favicon.png">
<script>
(function() {
  document.addEventListener("contextmenu", function(e) { e.preventDefault(); return false; });
  document.addEventListener("keydown", function(e) {
    if (e.keyCode === 123 || e.key === "F12") { e.preventDefault(); return false; }
    if ((e.ctrlKey || e.metaKey) && (e.keyCode === 85 || e.key === "u" || e.key === "U")) { e.preventDefault(); return false; }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.keyCode === 73 || e.key === "I" || e.key === "i" || e.keyCode === 74 || e.key === "J" || e.key === "j" || e.keyCode === 67 || e.key === "C" || e.key === "c")) { e.preventDefault(); return false; }
    if ((e.ctrlKey || e.metaKey) && (e.keyCode === 83 || e.key === "s" || e.key === "S")) { e.preventDefault(); return false; }
  }, true);
})();
</script>
<style>
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background-color: #0c0e12;
  color: #f3f4f6;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}
#topBar {
  position: fixed;
  top: 0; left: 0; right: 0;
  padding: 16px 24px;
  z-index: 100;
  display: flex;
  justify-content: space-between;
  align-items: center;
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  background: rgba(12, 14, 18, 0.75);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.btn {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
  border: 1px solid rgba(255, 255, 255, 0.15);
  padding: 8px 16px;
  border-radius: 99em;
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: all 0.2s ease;
}
.btn:hover {
  background: rgba(255, 255, 255, 0.18);
  transform: translateY(-1px);
}
.btn-primary {
  background: #00d2ff;
  color: #000;
  font-weight: 600;
  border: none;
}
.btn-primary:hover {
  background: #38e1ff;
  box-shadow: 0 4px 14px rgba(0, 210, 255, 0.35);
}
.image-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 88px 20px 40px 20px;
}
.image-card {
  max-width: 960px;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  background: rgba(20, 24, 33, 0.7);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 24px;
  padding: 20px;
  box-shadow: 0 20px 40px rgba(0,0,0,0.4);
}
.img-wrap {
  width: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  overflow: hidden;
  border-radius: 16px;
  background: #000;
  max-height: 75vh;
}
.img-wrap img {
  max-width: 100%;
  max-height: 75vh;
  object-fit: contain;
  display: block;
  user-select: none;
  -webkit-user-drag: none;
}
.meta-row {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 16px;
  padding: 10px 14px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.04);
  font-size: 13px;
  color: #9ca3af;
  flex-wrap: wrap;
  gap: 8px;
}
.meta-name {
  font-weight: 600;
  color: #e5e7eb;
}
@media (max-width: 640px) {
  #topBar { padding: 12px 14px; }
  .btn { padding: 7px 12px; font-size: 12.5px; }
  .image-card { padding: 12px; border-radius: 18px; }
  .image-main { padding: 72px 12px 24px 12px; }
}
</style>
</head>
<body>
<header id="topBar">
  <div style="display: flex; gap: 8px; align-items: center;">
    <a href="${createUrl}" class="btn btn-primary">Tải ảnh mới</a>
  </div>
  <div style="display: flex; gap: 8px; align-items: center;">
    <button type="button" id="copyBtn" class="btn">Sao chép link</button>
    <a href="${rawUrl}" target="_blank" class="btn">Ảnh gốc</a>
    <a href="${rawUrl}" download="${safeFilename}" class="btn">Tải về</a>
  </div>
</header>
<main class="image-main">
  <div class="image-card">
    <div class="img-wrap">
      <img src="${rawUrl}" alt="${safeFilename}" id="mainImg">
    </div>
    <div class="meta-row">
      <span class="meta-name">${safeFilename} ${sizeFormatted ? `(${sizeFormatted})` : ""}</span>
      <span>Hết hạn: ${expiry}</span>
    </div>
  </div>
</main>
<script>
const copyBtn = document.getElementById("copyBtn");
copyBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(window.location.href);
    copyBtn.textContent = "Đã chép link!";
    setTimeout(() => copyBtn.textContent = "Sao chép link", 2000);
  } catch {}
});
</script>
</body>
</html>`;
}

function formatRemainingExpiry(expiresAt, isEn) {
  if (!expiresAt) return isEn ? "Never" : "Vĩnh viễn";
  const remaining = Math.max(0, Number(expiresAt) - Date.now());
  if (remaining >= 86400000) {
    const d = Math.ceil(remaining / 86400000);
    return isEn ? `in ${d} ${d === 1 ? "day" : "days"}` : `${d} ngày nữa`;
  }
  if (remaining >= 3600000) {
    const h = Math.ceil(remaining / 3600000);
    return isEn ? `in ${h} ${h === 1 ? "hour" : "hours"}` : `${h} giờ nữa`;
  }
  if (remaining >= 60000) {
    const m = Math.max(1, Math.ceil(remaining / 60000));
    return isEn ? `in ${m} ${m === 1 ? "minute" : "minutes"}` : `${m} phút nữa`;
  }
  return isEn ? "in <1 minute" : "dưới 1 phút nữa";
}

function fileViewerHtml(id, meta, downloadUrl, createUrl = "https://file.mahira.top/", titleBrand = "Mahira File", lang = "vi") {
  const isEn = lang === "en";
  const expiryText = meta.expiresAt
    ? `${isEn ? "Expires" : "Hết hạn"}: ${formatRemainingExpiry(meta.expiresAt, isEn)}`
    : (isEn ? "Never expires" : "Vĩnh viễn");
  const sizeFormatted = meta.size ? formatBytes(meta.size) : "";
  const safeFilename = (meta.filename || "file").replace(/[<>"'&]/g, "");
  const ext = (safeFilename.split(".").pop() || "").toLowerCase();

  let iconClass = "fa-file";
  let iconBg = "#f8fafc";
  let iconBorder = "#e2e8f0";
  let iconColor = "#2563eb";
  let fileTypeLabel = isEn ? "File" : "Tệp tin";

  if (["zip", "rar", "7z", "tar", "gz", "bz2", "xz", "iso"].includes(ext)) {
    iconClass = "fa-file-zipper";
    iconBg = "#faf5ff";
    iconBorder = "#e9d5ff";
    iconColor = "#9333ea";
    fileTypeLabel = "Tệp nén " + ext.toUpperCase();
  } else if (["pdf"].includes(ext)) {
    iconClass = "fa-file-pdf";
    iconBg = "#fef2f2";
    iconBorder = "#fecaca";
    iconColor = "#dc2626";
    fileTypeLabel = "Tài liệu PDF";
  } else if (["doc", "docx", "odt", "rtf"].includes(ext)) {
    iconClass = "fa-file-word";
    iconBg = "#eff6ff";
    iconBorder = "#bfdbfe";
    iconColor = "#2563eb";
    fileTypeLabel = "Tài liệu Word";
  } else if (["xls", "xlsx", "csv", "ods"].includes(ext)) {
    iconClass = "fa-file-excel";
    iconBg = "#ecfdf5";
    iconBorder = "#a7f3d0";
    iconColor = "#059669";
    fileTypeLabel = "Bảng tính " + ext.toUpperCase();
  } else if (["ppt", "pptx", "odp"].includes(ext)) {
    iconClass = "fa-file-powerpoint";
    iconBg = "#fff7ed";
    iconBorder = "#fed7aa";
    iconColor = "#ea580c";
    fileTypeLabel = "Bản trình chiếu";
  } else if (["mp4", "mkv", "mov", "avi", "webm", "wmv"].includes(ext)) {
    iconClass = "fa-file-video";
    iconBg = "#fff1f2";
    iconBorder = "#fecdd3";
    iconColor = "#e11d48";
    fileTypeLabel = "Tệp Video " + ext.toUpperCase();
  } else if (["mp3", "wav", "flac", "aac", "ogg", "m4a"].includes(ext)) {
    iconClass = "fa-file-audio";
    iconBg = "#fefce8";
    iconBorder = "#fef08a";
    iconColor = "#ca8a04";
    fileTypeLabel = "Tệp Âm thanh " + ext.toUpperCase();
  } else if (["jpg", "jpeg", "png", "webp", "gif", "svg", "bmp"].includes(ext)) {
    iconClass = "fa-file-image";
    iconBg = "#f0fdfa";
    iconBorder = "#99f6e4";
    iconColor = "#0d9488";
    fileTypeLabel = "Hình ảnh " + ext.toUpperCase();
  } else if (["js", "ts", "py", "java", "c", "cpp", "cs", "php", "html", "css", "json", "xml", "sql", "sh"].includes(ext)) {
    iconClass = "fa-file-code";
    iconBg = "#f0f9ff";
    iconBorder = "#bae6fd";
    iconColor = "#0284c7";
    fileTypeLabel = "Mã nguồn " + ext.toUpperCase();
  } else if (["txt", "md", "log", "ini", "conf"].includes(ext)) {
    iconClass = "fa-file-lines";
    iconBg = "#f8fafc";
    iconBorder = "#e2e8f0";
    iconColor = "#475569";
    fileTypeLabel = "Văn bản " + ext.toUpperCase();
  } else if (["apk", "exe", "msi", "dmg"].includes(ext)) {
    iconClass = "fa-cubes";
    iconBg = "#eef2ff";
    iconBorder = "#c7d2fe";
    iconColor = "#4f46e5";
    fileTypeLabel = "Gói cài đặt " + ext.toUpperCase();
  }

  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<title>${safeFilename} – ${titleBrand}</title>
<meta name="robots" content="noindex, nofollow">
<link rel="icon" type="image/png" sizes="32x32" href="https://static.ctxt.io/favicon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/all.min.css">
<script>
(function() {
  document.addEventListener("contextmenu", function(e) { e.preventDefault(); return false; });
  document.addEventListener("keydown", function(e) {
    if (e.keyCode === 123 || e.key === "F12") { e.preventDefault(); return false; }
    if ((e.ctrlKey || e.metaKey) && (e.keyCode === 85 || e.key === "u" || e.key === "U")) { e.preventDefault(); return false; }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.keyCode === 73 || e.key === "I" || e.key === "i" || e.keyCode === 74 || e.key === "J" || e.key === "j" || e.keyCode === 67 || e.key === "C" || e.key === "c")) { e.preventDefault(); return false; }
    if ((e.ctrlKey || e.metaKey) && (e.keyCode === 83 || e.key === "s" || e.key === "S")) { e.preventDefault(); return false; }
  }, true);
})();
</script>
<style>
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background-color: #f8fafc;
  background-image: 
    radial-gradient(at 0% 0%, rgba(224, 231, 255, 0.45) 0px, transparent 50%),
    radial-gradient(at 100% 100%, rgba(241, 245, 249, 0.8) 0px, transparent 50%),
    radial-gradient(at 50% 50%, rgba(255, 255, 255, 0.8) 0px, transparent 100%);
  color: #0f172a;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}
#topBar {
  position: fixed;
  top: 0; left: 0; right: 0;
  padding: 16px 28px;
  z-index: 100;
  display: flex;
  justify-content: flex-start;
  align-items: center;
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  background: rgba(248, 250, 252, 0.82);
  border-bottom: 1px solid rgba(226, 232, 240, 0.8);
}
.btn-top-new {
  background: #ffffff;
  color: #0f172a;
  border: 1px solid #e2e8f0;
  padding: 8px 16px;
  border-radius: 99em;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.05);
  transition: all 0.18s ease;
  user-select: none;
}
.btn-top-new:hover {
  background: #f8fafc;
  border-color: #cbd5e1;
  transform: translateY(-1px);
  box-shadow: 0 3px 8px rgba(15, 23, 42, 0.08);
}
.btn-top-new i {
  color: #2563eb;
  font-size: 12px;
}
.file-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 88px 20px 40px 20px;
}
.file-card {
  max-width: 520px;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 24px;
  padding: 40px 32px;
  box-shadow: 
    0 1px 3px rgba(15, 23, 42, 0.04),
    0 20px 40px -15px rgba(15, 23, 42, 0.08);
  text-align: center;
  position: relative;
}
.file-icon-box {
  width: 88px;
  height: 88px;
  border-radius: 24px;
  display: grid;
  place-items: center;
  font-size: 38px;
  margin-bottom: 22px;
  transition: transform 0.2s ease;
}
.file-card:hover .file-icon-box {
  transform: translateY(-2px);
}
.file-name {
  font-size: 20px;
  font-weight: 700;
  color: #0f172a;
  word-break: break-all;
  line-height: 1.35;
  margin-bottom: 14px;
  max-width: 100%;
  letter-spacing: -0.015em;
}
.file-meta-tags {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 28px;
}
.meta-tag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 500;
  padding: 6px 12px;
  border-radius: 99em;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  color: #475569;
}
.meta-tag.highlight {
  color: #2563eb;
  border-color: #bfdbfe;
  background: #eff6ff;
  font-weight: 600;
}
.download-cta-btn {
  width: 100%;
  padding: 14px 24px;
  border-radius: 14px;
  background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%);
  color: #ffffff;
  font-size: 15px;
  font-weight: 600;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  box-shadow: 0 4px 14px rgba(37, 99, 235, 0.28);
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  cursor: pointer;
  border: none;
  letter-spacing: -0.01em;
}
.download-cta-btn:hover {
  background: linear-gradient(135deg, #1d4ed8 0%, #1e40af 100%);
  transform: translateY(-1.5px);
  box-shadow: 0 8px 22px rgba(37, 99, 235, 0.38);
}
.download-cta-btn:active {
  transform: translateY(0);
  box-shadow: 0 2px 8px rgba(37, 99, 235, 0.2);
}
.secondary-actions {
  display: flex;
  gap: 10px;
  width: 100%;
  margin-top: 12px;
}
.secondary-btn {
  flex: 1;
  padding: 11px 16px;
  border-radius: 12px;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  color: #334155;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  text-decoration: none;
  transition: all 0.18s ease;
  font-family: inherit;
}
.secondary-btn:hover {
  background: #f8fafc;
  border-color: #cbd5e1;
  color: #0f172a;
  transform: translateY(-1px);
}
.secondary-btn:active {
  transform: translateY(0);
}
.secondary-btn.copied {
  background: #ecfdf5;
  border-color: #a7f3d0;
  color: #059669;
}
@media (max-width: 640px) {
  #topBar { padding: 12px 16px; }
  .btn-top-new { padding: 7px 13px; font-size: 13px; }
  .file-main { padding: 76px 16px 24px 16px; }
  .file-card { padding: 28px 18px; border-radius: 20px; }
  .file-name { font-size: 18px; margin-bottom: 12px; }
  .file-icon-box { width: 76px; height: 76px; font-size: 32px; margin-bottom: 18px; border-radius: 20px; }
  .file-meta-tags { gap: 6px; margin-bottom: 22px; }
  .meta-tag { font-size: 12px; padding: 5px 10px; }
  .download-cta-btn { padding: 13px 18px; font-size: 14.5px; }
  .secondary-actions { flex-direction: column; gap: 8px; }
  .secondary-btn { width: 100%; padding: 11px 14px; }
}
.reader-action {
  --face: rgba(250,252,255,.92);
  --edge: #ffffff;
  --ink: #19243a;
  --shade: #13274820;
  position: relative;
  isolation: isolate;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 42px;
  padding: 0 18px;
  border: 0;
  border-radius: 999px;
  font: 600 14px/1.2 system-ui, sans-serif;
  white-space: nowrap;
  background: transparent;
  color: var(--ink);
  text-decoration: none;
  cursor: pointer;
  user-select: none;
  transition: color .16s ease, transform .18s ease;
}
.reader-action .action-content { display: contents; }
.reader-action::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: linear-gradient(150deg, #ffffff25, transparent 65%, #ffffff18), var(--face);
  backdrop-filter: blur(16px) saturate(150%);
  box-shadow: inset 0 0 0 1px var(--edge), inset 0 3px 6px var(--shade),
    inset 0 -2px 3px var(--edge), 0 4px 12px -3px var(--shade);
  transition: opacity .16s ease;
}
.reader-action > canvas { opacity: 0; transition: opacity .16s ease; }
.reader-action[data-glass-ready]:is(:hover, :focus-visible, :active)::before { opacity: 0; }
.reader-action[data-glass-ready]:is(:hover, :focus-visible, :active) > canvas { opacity: 1; }
.reader-action[data-glass-tone=dark]:is(:hover, :focus-visible, :active) { color: #fff; }
.reader-action[data-glass-tone=light]:is(:hover, :focus-visible, :active) { color: #14213a; }
.reader-action.btn-primary { --face: #e2eeffed; --ink: #1455be; }
.reader-action:focus-visible { outline: 2px solid #388bff; outline-offset: 3px; }
@media (prefers-reduced-motion: no-preference) {
  .reader-action:not([data-glass-ready]):hover { transform: scale(1.03); }
  .reader-action:not([data-glass-ready]):active { transform: scale(.97); }
}
.code-pill.reader-action {
  --face: #e2eeffed;
  --ink: #1455be;
  margin: 0 auto 20px;
  min-height: 46px;
  padding: 0 24px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 26px;
  font-weight: 800;
  letter-spacing: 0.1em;
}
.code-pill.reader-action.copied {
  --face: #dcfce7;
  --ink: #086746;
}
.download-glass-btn.reader-action {
  --face: #e2eeffed;
  --ink: #1455be;
  width: 100%;
  min-height: 50px;
  padding: 0 24px;
  font-size: 15px;
  font-weight: 700;
}
</style>
<script defer src="/glass-rail.js"></script>
</head>
<body>
<header id="topBar">
  <div style="display: flex; gap: 8px; align-items: center;">
    <a href="${createUrl}" class="reader-action btn-primary"><i class="fa-solid fa-plus" aria-hidden="true"></i> ${isEn ? "Upload New" : "Tải tệp mới"}</a>
  </div>
</header>

<main class="file-main">
  <div class="file-card">
    <button type="button" class="reader-action code-pill" id="copyCodeBtn" title="${isEn ? "Click to copy code" : "Nhấn để sao chép mã"}">
      <span id="copyCodeLabel">${id}</span>
    </button>

    <div class="file-icon-box" style="background: ${iconBg}; border: 1px solid ${iconBorder}; color: ${iconColor};">
      <i class="fa-solid ${iconClass}"></i>
    </div>
    <h1 class="file-name">${safeFilename}</h1>

    <div class="file-meta-tags">
      <span class="meta-tag highlight"><i class="fa-solid fa-hard-drive"></i> ${sizeFormatted}</span>
      <span class="meta-tag"><i class="fa-regular fa-clock"></i> ${expiryText}</span>
    </div>

    <a href="${downloadUrl}" class="reader-action btn-primary download-glass-btn" download="${safeFilename}">
      <i class="fa-solid fa-cloud-arrow-down" aria-hidden="true"></i>
      <span>${isEn ? `Download File (${sizeFormatted})` : `Tải xuống tệp tin (${sizeFormatted})`}</span>
    </a>
  </div>
</main>

<script>
const copyCodeBtn = document.getElementById("copyCodeBtn");
const copyCodeLabel = document.getElementById("copyCodeLabel");
let resetCodeTimer;
copyCodeBtn?.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(${JSON.stringify(id)});
  } catch {
    const ta = document.createElement("textarea");
    ta.value = ${JSON.stringify(id)};
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
  }
  clearTimeout(resetCodeTimer);
  copyCodeBtn.classList.add("copied");
  if (copyCodeLabel) copyCodeLabel.textContent = ${JSON.stringify((isEn ? "Copied " : "Đã chép ") + id)};
  resetCodeTimer = setTimeout(() => {
    copyCodeBtn.classList.remove("copied");
    if (copyCodeLabel) copyCodeLabel.textContent = ${JSON.stringify(id)};
  }, 1800);
});
</script>
</body>
</html>`;
}

async function getMeta(env, id) {
  const obj = await env.NOTES.get(`meta/${id}`);
  if (!obj) return null;
  try {
    return JSON.parse(await obj.text());
  } catch {
    return null;
  }
}

async function deleteExpired(env, id, meta) {
  await rememberExpiredLink(env, id, meta);
  if (meta.key) {
    await env.NOTES.delete(meta.key);
  }
  if (meta.urlHash) {
    await env.NOTES.delete(`url_idx/${meta.urlHash}`);
  }
  if (meta.textHash) {
    await env.NOTES.delete(`text_idx/${meta.textHash}`);
  }
  await env.NOTES.delete(`meta/${id}`);
}

async function sweepExpired(env) {
  const now = Date.now();
  let cursor;
  let deleted = 0;

  do {
    const listed = await env.NOTES.list({ prefix: "meta/", cursor, limit: 1000 });

    for (const obj of listed.objects) {
      const id = obj.key.slice("meta/".length);

      let meta = null;
      try {
        const got = await env.NOTES.get(obj.key);
        if (!got) continue;
        meta = JSON.parse(await got.text());
      } catch (e) {
        continue;
      }

      const expiresAt = Number((meta && meta.expiresAt) || 0);
      if (expiresAt && now >= expiresAt) {
        await deleteExpired(env, id, meta);
        deleted++;
      }
    }

    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);

  return deleted;
}

export default {
  async scheduled(event, env, ctx) {
    if (event.cron === "* * * * *") {
      ctx.waitUntil(processTelegramBackups(env));
    } else {
      ctx.waitUntil(sweepExpired(env));
    }
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    const host = (request.headers.get("host") || url.hostname).split(":")[0].toLowerCase();
    const path = url.pathname;
    // The note viewer also runs on the apex domains, before their upload redirects.
    if (path === "/glass-rail.js" && (request.method === "GET" || request.method === "HEAD")) {
      return env.ASSETS.fetch(request);
    }

    // Phân tích mã rút gọn: hỗ trợ cả /a284 và /a284.png
    const isNotePath = ID_RE.test(path.slice(1));
    const isShortUrlPath = SHORT_URL_RE.test(path.slice(1));

    // 1. Chuyển hướng các subdomain cũ (txt, url, file, img) về trang thống nhất upload.mahira.top
    const isApiPath = path.startsWith("/api/");
    if (!isApiPath) {
      if (host === "url.mahira.top") {
        return Response.redirect("https://upload.mahira.top/#url", 301);
      }
      if (host === "img.mahira.top") {
        return Response.redirect("https://upload.mahira.top/#file", 301);
      }
      if (host === "file.mahira.top") {
        return Response.redirect("https://upload.mahira.top/#file", 301);
      }
      if (host === "txt.mahira.top") {
        return Response.redirect("https://upload.mahira.top/#txt", 301);
      }
    }

    const isCnote = host === "cnote.site" || host.endsWith(".cnote.site");
    const siteBase = isCnote ? "https://cnote.site" : "https://mahira.top";
    const uploadBase = isCnote ? "https://cnote.site" : "https://upload.mahira.top";
    const lang = detectLang(request);

    if ((host === "www.cnote.site" || host === "upload.cnote.site") && !isApiPath) {
      const cleanPath = path.toLowerCase().replace(/\/+$/, "");
      if (cleanPath === "/img") return Response.redirect("https://cnote.site/file", 301);
      return Response.redirect(`https://cnote.site${path}${url.search}`, 301);
    }

    if (host === "cnote.site") {
      const cleanPath = path.toLowerCase().replace(/\/+$/, "");
      if (cleanPath === "/img") return Response.redirect("https://cnote.site/file", 301);
    }

    if (host === "mahira.top" || host === "www.mahira.top") {
      const cleanPath = path.toLowerCase().replace(/\/+$/, "");
      if (cleanPath === "/txt") return Response.redirect("https://upload.mahira.top/#txt", 301);
      if (cleanPath === "/url") return Response.redirect("https://upload.mahira.top/#url", 301);
      if (cleanPath === "/img") return Response.redirect("https://upload.mahira.top/#file", 301);
    }

    // workaround: tab #code của upload.cnote.site hard-code mahira.top
    if ((host === "mahira.top" || host === "www.mahira.top") && (isNotePath || isShortUrlPath)) {
      const ref = request.headers.get("referer") || "";
      if (/cnote\.site/i.test(ref)) return Response.redirect(`https://cnote.site${path}`, 302);
    }

    // 5. Nếu vào domain gốc mahira.top hoặc www.mahira.top:
    // Chỉ xử lý nếu là mã xem note (4 số), mã redirect URL / ảnh / file (chữ + 3 số) hoặc API.
    // Tất cả các request còn lại (bao gồm trang chủ /) chuyển tiếp về origin gốc
    const isAllowedApiPath = (path === "/api/text" || path === "/api/url" || path === "/api/image" || path === "/api/file" || path === "/api/check");
    if ((host === "mahira.top" || host === "www.mahira.top") && !isNotePath && !isShortUrlPath && !isAllowedApiPath) {
      return fetch(request);
    }

    // 4. API kiểm tra mã tồn tại & còn hạn: GET /api/check?id=xxxx
    if (request.method === "GET" && path === "/api/check") {
      const rawId = (url.searchParams.get("id") || "").trim();
      if (!rawId || rawId.length < 3 || rawId.length > 20) {
        return json({ exists: false, error: "Mã không hợp lệ" }, 400);
      }
      let meta = await getMeta(env, rawId);
      let canonicalId = rawId;
      if (!meta && rawId !== rawId.toLowerCase()) {
        meta = await getMeta(env, rawId.toLowerCase());
        if (meta) canonicalId = rawId.toLowerCase();
      }
      if (!meta) {
        const expiry = await getExpiredLink(env, rawId.toLowerCase());
        if (expiry) return json(expiredCheckResult(expiry));
        return json({ exists: false, error: "Mã không tồn tại trên hệ thống" });
      }
      if (meta.expiresAt && Date.now() >= meta.expiresAt) {
        await deleteExpired(env, canonicalId, meta);
        return json(expiredCheckResult(meta));
      }
      return json({ exists: true, id: canonicalId, kind: meta.kind || "unknown" });
    }

    // 5. API tạo liên kết rút gọn: POST /api/url
    // Bổ sung: kiểm tra nghiêm ngặt chỉ cho phép link hợp lệ, và tái sử dụng mã rút gọn cũ nếu link đã tồn tại
    if (request.method === "POST" && path === "/api/url") {
      let rawUrl = "";
      const rawBody = (await request.text()).trim();
      if (!rawBody) {
        return json({ error: "Vui lòng nhập đường dẫn URL cần rút gọn" }, 400);
      }
      try {
        if (rawBody.startsWith("{")) {
          const data = JSON.parse(rawBody);
          rawUrl = (data?.url || "").trim();
        } else {
          rawUrl = rawBody;
        }
      } catch {
        rawUrl = rawBody;
      }

      const val = validateUrl(rawUrl);
      if (!val.valid) {
        return json({ error: val.error }, 400);
      }
      const targetUrl = val.url;

      // Kiểm tra trong cơ sở dữ liệu đã có liên kết này rút gọn trước đó chưa
      const urlHash = await hashUrl(targetUrl);
      const idxKey = `url_idx/${urlHash}`;
      const existingIdx = await env.NOTES.get(idxKey);

      if (existingIdx) {
        try {
          const idxData = JSON.parse(await existingIdx.text());
          const existingId = idxData?.id;
          if (existingId) {
            const meta = await getMeta(env, existingId);
            if (meta && meta.kind === "url" && meta.targetUrl === targetUrl) {
              const shortLink = `${siteBase}/${existingId}`;
              return json({
                id: existingId,
                url: shortLink,
                targetUrl,
                reused: true
              });
            }
          }
        } catch {
          // Lỗi parse index thì tiếp tục tạo mới bên dưới
        }
      }

      // Tạo mã rút gọn mới dạng a001-z999
      const id = await createShortUrlId(env);
      const metaObj = {
        kind: "url",
        targetUrl,
        urlHash,
        createdAt: Date.now()
      };

      await env.NOTES.put(`meta/${id}`, JSON.stringify(metaObj));
      await env.NOTES.put(idxKey, JSON.stringify({
        id,
        targetUrl,
        createdAt: Date.now()
      }));

      const shortLink = `${siteBase}/${id}`;
      return json({ id, url: shortLink, targetUrl, reused: false });
    }

    if (request.method === "POST" && (path === "/api/image" || path === "/api/file")) {
      const declared = Number(request.headers.get("content-length") || 0);
      const cap = path === "/api/image" ? MAX_UPLOAD_BYTES : MAX_FILE_UPLOAD_BYTES;
      if (declared > cap + 2 * 1024 * 1024) {
        return json({ error: `Tệp vượt quá giới hạn ${Math.round(cap / 1048576)}MB.` }, 413);
      }
    }

    // 6. API tải ảnh lên: POST /api/image
    if (request.method === "POST" && path === "/api/image") {
      let fileBuffer = null;
      let filename = "image.png";
      let contentType = "image/png";
      let ttl = ttlFromRequest(url);

      const reqContentType = request.headers.get("content-type") || "";

      if (reqContentType.includes("multipart/form-data")) {
        const formData = await request.formData();
        const file = formData.get("file") || formData.get("image");
        if (!file || typeof file === "string") {
          return json({ error: "Không tìm thấy tệp ảnh tải lên." }, 400);
        }
        filename = safeName(file.name || "image.png");
        contentType = file.type || "image/png";
        if (formData.has("ttl")) {
          const parsedTtl = Number(formData.get("ttl"));
          if (TTL_ALLOWED.has(parsedTtl)) {
            ttl = parsedTtl;
          }
        }
        fileBuffer = await file.arrayBuffer();
      } else {
        // Direct binary stream
        fileBuffer = await request.arrayBuffer();
        if (request.headers.get("x-filename")) {
          filename = safeName(request.headers.get("x-filename"));
        }
        if (reqContentType && reqContentType.startsWith("image/")) {
          contentType = reqContentType;
        }
      }

      if (!fileBuffer || fileBuffer.byteLength === 0) {
        return json({ error: "Tệp ảnh rỗng, vui lòng chọn lại." }, 400);
      }

      if (fileBuffer.byteLength > MAX_UPLOAD_BYTES) {
        return json({ error: "Kích thước ảnh vượt quá giới hạn 100MB." }, 400);
      }

      // Xác định phần mở rộng
      let ext = MIME_MAP[contentType.toLowerCase()] || extFromName(filename);
      if (!EXT_TO_MIME[ext]) {
        ext = "png";
        contentType = "image/png";
      }

      const id = await createShortUrlId(env);
      const expiresAt = ttl > 0 ? Date.now() + ttl * 1e3 : null;
      const key = `images/${id}.${ext}`;

      await env.NOTES.put(key, fileBuffer, {
        httpMetadata: { contentType },
        customMetadata: { expiresAt: expiresAt ? String(expiresAt) : "", kind: "image", filename }
      });

      await env.NOTES.put(`meta/${id}`, JSON.stringify({
        key,
        kind: "image",
        filename,
        contentType,
        size: fileBuffer.byteLength,
        expiresAt,
        ttlSeconds: ttl,
        createdAt: Date.now()
      }));

      const shortLink = `${siteBase}/${id}`;
      const rawUrl = `${siteBase}/${id}.${ext}`;
      const backup = await enqueueTelegramBackup(env, {
        id, filename, contentType, size: fileBuffer.byteLength,
        kind: "image", createdAt: Date.now()
      }, fileBuffer);

      return json({
        id,
        url: shortLink,
        rawUrl,
        backup,
        filename,
        size: fileBuffer.byteLength,
        expiresAt
      });
    }

    // 7. API tải tệp tin lên: POST /api/file
    if (request.method === "POST" && path === "/api/file") {
      let fileBuffer = null;
      let filename = "file.bin";
      let contentType = "application/octet-stream";
      let ttl = ttlFromRequest(url);

      const reqContentType = request.headers.get("content-type") || "";

      if (reqContentType.includes("multipart/form-data")) {
        const formData = await request.formData();
        const file = formData.get("file");
        if (!file || typeof file === "string") {
          return json({ error: "Không tìm thấy tệp tin tải lên." }, 400);
        }
        filename = safeName(file.name || "file.bin");
        contentType = file.type || "application/octet-stream";
        if (formData.has("ttl")) {
          const parsedTtl = Number(formData.get("ttl"));
          if (TTL_ALLOWED.has(parsedTtl)) {
            ttl = parsedTtl;
          }
        }
        fileBuffer = await file.arrayBuffer();
      } else {
        fileBuffer = await request.arrayBuffer();
        if (request.headers.get("x-filename")) {
          filename = safeName(request.headers.get("x-filename"));
        }
        if (reqContentType) {
          contentType = reqContentType;
        }
      }

      if (!fileBuffer || fileBuffer.byteLength === 0) {
        return json({ error: "Tệp tin tải lên rỗng, vui lòng chọn lại." }, 400);
      }

      if (fileBuffer.byteLength > MAX_FILE_UPLOAD_BYTES) {
        return json({ error: "Kích thước tệp vượt quá giới hạn 100MB." }, 400);
      }

      const ext = extFromName(filename);
      const isImg = (contentType && contentType.startsWith("image/")) ||
        /\.(png|jpe?g|webp|gif|svg|bmp|ico)$/i.test(filename);
      const kind = isImg ? "image" : "file";
      const id = await createShortUrlId(env);
      const expiresAt = ttl > 0 ? Date.now() + ttl * 1e3 : null;
      const key = isImg ? `images/${id}.${ext}` : `files/${id}.${ext}`;

      if (isImg && (!contentType || contentType === "application/octet-stream")) {
        contentType = EXT_TO_MIME[ext] || "image/png";
      }

      await env.NOTES.put(key, fileBuffer, {
        httpMetadata: { contentType },
        customMetadata: { expiresAt: expiresAt ? String(expiresAt) : "", kind, filename }
      });

      await env.NOTES.put(`meta/${id}`, JSON.stringify({
        key,
        kind,
        filename,
        contentType,
        size: fileBuffer.byteLength,
        expiresAt,
        ttlSeconds: ttl,
        createdAt: Date.now()
      }));

      const shortLink = `${siteBase}/${id}`;
      const rawUrl = isImg ? `${siteBase}/${id}.${ext}` : `${siteBase}/${id}?download=1`;
      const backup = await enqueueTelegramBackup(env, {
        id, filename, contentType, size: fileBuffer.byteLength,
        kind, createdAt: Date.now()
      }, fileBuffer);

      return json({
        id,
        url: shortLink,
        rawUrl,
        backup,
        filename,
        size: fileBuffer.byteLength,
        expiresAt
      });
    }

    // 8. API tạo Text Note: POST /api/text
    if (request.method === "POST" && path === "/api/text") {
      const textBody = await request.text();
      if (!textBody) return json({ error: "Empty body" }, 400);
      const ttl = ttlFromRequest(url);
      const expiresAt = ttl > 0 ? Date.now() + ttl * 1e3 : null;

      // Kiểm tra trùng lặp nội dung ghi chú bằng SHA-256
      const textHash = await hashUrl(textBody);
      const idxKey = `text_idx/${textHash}`;
      const existingIdx = await env.NOTES.get(idxKey);

      if (existingIdx) {
        try {
          const idxData = JSON.parse(await existingIdx.text());
          const existingId = idxData?.id;
          if (existingId) {
            let meta = await getMeta(env, existingId);
            if (meta && meta.kind === "text") {
              const existingObj = await env.NOTES.get(meta.key || `pastes/${existingId}.txt`);
              if (existingObj) {
                // Nội dung trùng khớp: dùng lại mã cũ và reset/gia hạn thời gian hết hạn theo lựa chọn mới
                meta.expiresAt = expiresAt;
                meta.ttlSeconds = ttl;
                meta.createdAt = meta.createdAt || idxData.createdAt || Date.now();
                await env.NOTES.put(`meta/${existingId}`, JSON.stringify(meta));
                const targetUrl = `${siteBase}/${existingId}`;
                return json({ id: existingId, url: targetUrl, expiresAt, reused: true });
              }
            }
          }
        } catch {
          // Bỏ qua lỗi parse index, tạo mới bên dưới
        }
      }

      const id = await createId(env);
      const key = `pastes/${id}.txt`;
      await env.NOTES.put(key, textBody, {
        httpMetadata: { contentType: "text/plain; charset=utf-8" },
        customMetadata: { expiresAt: expiresAt ? String(expiresAt) : "", kind: "text", textHash }
      });
      await env.NOTES.put(`meta/${id}`, JSON.stringify({
        key,
        kind: "text",
        textHash,
        contentType: "text/plain; charset=utf-8",
        expiresAt,
        ttlSeconds: ttl,
        createdAt: Date.now()
      }));
      await env.NOTES.put(idxKey, JSON.stringify({
        id,
        textHash,
        createdAt: Date.now()
      }));

      const targetUrl = `${siteBase}/${id}`;
      return json({ id, url: targetUrl, expiresAt, reused: false });
    }

    // 8. Xử lý liên kết rút gọn URL hoặc Image: GET /a284 hoặc /a284.png
    if (isShortUrlPath) {
      const rawPath = path.slice(1);
      const hasExtension = rawPath.includes(".");
      const id = rawPath.split(".")[0].toLowerCase();
      const meta = await getMeta(env, id);

      if (!meta) {
        return linkErrorResponse(id, uploadBase, isCnote ? CNOTE_TITLE : "Mahira", await getExpiredLink(env, id), lang);
      }
      if (meta.expiresAt && Date.now() >= meta.expiresAt) {
        await deleteExpired(env, id, meta);
        return linkErrorResponse(id, uploadBase, isCnote ? CNOTE_TITLE : "Mahira", meta, lang);
      }

      // Xử lý loại URL rút gọn
      if (meta.kind === "url") {
        if (!meta.targetUrl) {
          return linkErrorResponse(id, uploadBase, isCnote ? CNOTE_TITLE : "Mahira", null, lang);
        }
        return Response.redirect(meta.targetUrl, 301);
      }

      // Xử lý loại Ảnh: Trả về trực tiếp file ảnh
      if (meta.kind === "image") {
        const obj = await env.NOTES.get(meta.key);
        if (!obj) {
          return linkErrorResponse(id, uploadBase, isCnote ? CNOTE_TITLE : "Mahira", null, lang);
        }

        const headers = new Headers();
        headers.set("content-type", meta.contentType || "image/png");
        headers.set("cache-control", "public, max-age=86400");
        return new Response(obj.body, { headers });
      }

      // Xử lý loại Tệp tin: GET /f289 hoặc /f289.zip
      if (meta.kind === "file") {
        const obj = await env.NOTES.get(meta.key);
        if (!obj) {
          return linkErrorResponse(id, uploadBase, isCnote ? CNOTE_TITLE : "Mahira", null, lang);
        }

        const isDirectDownload = url.searchParams.has("download") ||
          url.searchParams.has("raw") ||
          hasExtension;

        // Nếu tệp này là ảnh và không yêu cầu download trực tiếp -> hiển thị ảnh trực tiếp luôn (như img)
        const isImgFile = (meta.contentType && meta.contentType.startsWith("image/")) ||
          /\.(png|jpe?g|webp|gif|svg|bmp|ico)$/i.test(meta.filename || meta.key || "");

        if (isImgFile && !isDirectDownload) {
          const headers = new Headers();
          headers.set("content-type", meta.contentType || "image/png");
          headers.set("cache-control", "public, max-age=86400");
          return new Response(obj.body, { headers });
        }

        if (isDirectDownload) {
          const headers = new Headers();
          headers.set("content-type", meta.contentType || "application/octet-stream");
          const safeAscii = (meta.filename || "file").replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "");
          const encodedName = encodeURIComponent(meta.filename || "file");
          headers.set("content-disposition", `attachment; filename="${safeAscii}"; filename*=UTF-8''${encodedName}`);
          headers.set("cache-control", "public, max-age=86400");
          return new Response(obj.body, { headers });
        }

        // Trả về trang giao diện xem & tải tệp tin
        const downloadUrl = `${siteBase}/${id}?download=1`;
        return new Response(fileViewerHtml(id, meta, downloadUrl, `${uploadBase}/file`, isCnote ? CNOTE_TITLE : "Mahira File", lang), {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "vary": "Accept-Language, Cookie" }
        });
      }
    }

    // 9. Xử lý xem Text Note: GET /1234
    if (isNotePath) {
      const id = path.slice(1);
      const meta = await getMeta(env, id);
      if (!meta) return linkErrorResponse(id, uploadBase, isCnote ? CNOTE_TITLE : "Mahira", await getExpiredLink(env, id), lang);
      if (meta.expiresAt && Date.now() >= meta.expiresAt) {
        await deleteExpired(env, id, meta);
        return linkErrorResponse(id, uploadBase, isCnote ? CNOTE_TITLE : "Mahira", meta, lang);
      }
      const object = await env.NOTES.get(meta.key);
      if (!object) return linkErrorResponse(id, uploadBase, isCnote ? CNOTE_TITLE : "Mahira", null, lang);
      if (meta.kind === "text") {
        const text = await object.text();
        const createUrl = `${uploadBase}/txt`;
        return new Response(viewerHtml(id, text, meta.expiresAt, createUrl, isCnote ? CNOTE_TITLE : "Context", lang), {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "vary": "Accept-Language, Cookie" }
        });
      }
      const headers = new Headers();
      object.writeHttpMetadata(headers);
      headers.set("cache-control", "private, max-age=0, no-store");
      return new Response(object.body, { headers });
    }

    if (path === "/sitemap.xml" && (request.method === "GET" || request.method === "HEAD")) {
      const origin = url.origin;
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${origin}/</loc><priority>1.0</priority></url>
  <url><loc>${origin}/txt</loc><priority>0.9</priority></url>
  <url><loc>${origin}/file</loc><priority>0.9</priority></url>
  <url><loc>${origin}/url</loc><priority>0.9</priority></url>
</urlset>`;
      return new Response(xml, {
        headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" }
      });
    }

    if (path === "/robots.txt" && (request.method === "GET" || request.method === "HEAD")) {
      const robots = `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${url.origin}/sitemap.xml\n`;
      return new Response(robots, {
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" }
      });
    }

    const appRoute = normalizeAppRoute(path);
    if (appRoute && (request.method === "GET" || request.method === "HEAD")) {
      const indexReq = new Request(new URL("/", request.url), request);
      const asset = await env.ASSETS.fetch(indexReq);
      return applyRouteSeo(asset, request.url, isCnote, lang);
    }

    const asset = await env.ASSETS.fetch(request);
    return isCnote ? brandCnoteAsset(asset, request.url, lang) : asset;
  }
};
