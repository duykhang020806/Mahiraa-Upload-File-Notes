// ==========================================================
// ===== MAHIRA UNIFIED APP ENGINE (upload.mahira.top) =====
// ==========================================================

const IS_CNOTE = location.hostname === "cnote.site" || location.hostname.endsWith(".cnote.site");
const SITE_BASE = IS_CNOTE
  ? "https://cnote.site" : "https://mahira.top";

// ===== 1. 3-MODE LIQUID GLASS SWITCHER (LIGHT, DARK, DIM) =====
const switcher = document.querySelector(".switcher");

const trackPrevious = (el) => {
  if (!el) return;
  const radios = el.querySelectorAll('input[type="radio"]');
  let previousValue = null;

  const initiallyChecked = el.querySelector('input[type="radio"]:checked');
  if (initiallyChecked) {
    previousValue = initiallyChecked.getAttribute("c-option");
    el.setAttribute("c-previous", previousValue);
  }

  radios.forEach((radio) => {
    radio.addEventListener("change", () => {
      if (radio.checked) {
        el.setAttribute("c-previous", previousValue ?? "");
        previousValue = radio.getAttribute("c-option");
        applyTheme(radio.value, false);
      }
    });
  });
};

function applyTheme(theme, updateRadio = true) {
  document.documentElement.setAttribute("data-theme", theme);
  document.body.setAttribute("data-theme", theme);

  try {
    localStorage.setItem("context-theme", theme);
  } catch (e) {}

  if (updateRadio && switcher) {
    const radio = switcher.querySelector(`input[value="${theme}"]`);
    if (radio && !radio.checked) {
      radio.checked = true;
      const cOption = radio.getAttribute("c-option");
      switcher.setAttribute("c-previous", cOption);
    }
  }
}

const savedTheme = (() => {
  try {
    return localStorage.getItem("context-theme") || "light";
  } catch (e) {
    return "light";
  }
})();

trackPrevious(switcher);
applyTheme(savedTheme, true);

// ===== 2. TOAST NOTIFICATION =====
const toast = document.querySelector("#toast");
function showToast(message, ok = false) {
  if (!toast) return;
  toast.textContent = message;
  toast.className = "toast show" + (ok ? " success" : " error");
  setTimeout(() => toast.classList.remove("show"), 3500);
}

// ===== 3. HASH ROUTING & SIDE RAIL (.u040) NAVIGATION =====
// Lucian UX/UI Prompt #040 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#040
const validTabs = ['code', 'txt', 'file', 'url'];

function getActiveTabFromHash() {
  const hash = window.location.hash.replace('#', '').toLowerCase();
  if (validTabs.includes(hash)) return hash;
  if (!hash || hash === 'home' || hash === 'code') return 'code';
  return 'code';
}

function updateRailHighlight(targetTab) {
  const railRoot = document.getElementById('mahiraSideRail');
  if (!railRoot) return;
  const hl = railRoot.querySelector('.u040-hl');
  const items = railRoot.querySelectorAll('.u040-it');
  if (!hl || !items.length) return;

  const target = validTabs.includes(targetTab) ? targetTab : 'code';
  let matchedIt = null;

  items.forEach(it => {
    const href = it.getAttribute('href') || '';
    const isTarget = href === '#' + target || (target === 'code' && (href === '#code' || href === '#'));
    if (isTarget) {
      it.setAttribute('aria-current', 'page');
      matchedIt = it;
    } else {
      it.removeAttribute('aria-current');
    }
  });

  if (!matchedIt) matchedIt = items[0];

  function place() {
    if (matchedIt && hl && matchedIt.parentNode) {
      const y = matchedIt.parentNode.offsetTop;
      hl.style.setProperty('--y', y + 'px');
    }
  }

  place();
  requestAnimationFrame(place);
  setTimeout(place, 50);
  setTimeout(place, 200);
}
window.updateRailHighlight = updateRailHighlight;

function switchTab(tabId) {
  const target = validTabs.includes(tabId) ? tabId : 'code';

  validTabs.forEach(t => {
    const view = document.getElementById('view' + t.charAt(0).toUpperCase() + t.slice(1));
    if (view) view.classList.toggle('active', t === target);
  });

  // Always update rail highlight to the exact active tab
  updateRailHighlight(target);

  // Set focus appropriately
  if (target === 'code') {
    setTimeout(() => document.getElementById('codeRealInput')?.focus(), 100);
  } else if (target === 'txt') {
    setTimeout(() => document.getElementById('textarea')?.focus(), 100);
  } else if (target === 'url') {
    setTimeout(() => document.getElementById('urlInput')?.focus(), 100);
  }

  // Update Page Title
  const titles = {
    code: 'Mahira – Tra cứu & Chuyển hướng liên kết',
    txt: 'Mahira TXT – Chia sẻ ghi chú & mã nguồn',
    file: 'Mahira File – Tải tệp tin & hình ảnh siêu tốc',
    url: 'Mahira URL – Rút gọn liên kết & Tạo mã QR'
  };
  document.title = IS_CNOTE ? "Cnote.site nền tảng chia sẻ" : (titles[target] || titles.code);
}

// Initialize Side Rail controls (toggle, mobile drawer, resize)
(function initSideRailControls() {
  const root = document.getElementById('mahiraSideRail');
  if (!root) return;
  const tog = root.querySelector('.u040-tog');
  const its = Array.prototype.slice.call(root.querySelectorAll('.u040-it'));
  const mobTrigger = document.getElementById('mahiraRailMobTrigger');
  const backdrop = document.getElementById('mahiraRailBackdrop');

  function setWide(w) {
    root.classList.toggle('is-wide', w);
    if (tog) {
      tog.setAttribute('aria-expanded', String(w));
      tog.setAttribute('aria-label', w ? 'Thu gọn menu' : 'Mở rộng menu');
    }
    if (window.innerWidth > 768) {
      try { localStorage.setItem('mahira_rail_wide', w ? '1' : '0'); } catch(e) {}
    }
  }

  try {
    if (window.innerWidth > 768 && localStorage.getItem('mahira_rail_wide') === '1') {
      setWide(true);
    }
  } catch(e) {}

  function openMobile() {
    root.classList.add('is-open-mobile');
    setWide(true);
  }
  function closeMobile() {
    root.classList.remove('is-open-mobile');
    if (window.innerWidth <= 768) setWide(false);
  }

  if (mobTrigger) {
    mobTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      openMobile();
    });
    mobTrigger.addEventListener('touchstart', (e) => {
      e.stopPropagation();
      openMobile();
    }, { passive: true });
  }

  if (backdrop) {
    backdrop.addEventListener('click', (e) => {
      e.stopPropagation();
      closeMobile();
    });
  }

  if (tog) {
    tog.addEventListener('click', (e) => {
      e.stopPropagation();
      if (window.innerWidth <= 768) {
        closeMobile();
      } else {
        setWide(!root.classList.contains('is-wide'));
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMobile();
  });

  its.forEach((it) => {
    it.addEventListener('click', () => {
      const href = it.getAttribute('href') || '';
      const tab = href.replace('#', '');
      if (validTabs.includes(tab)) {
        updateRailHighlight(tab);
      }
      if (window.innerWidth <= 768) closeMobile();
    });
  });

  window.addEventListener('resize', () => {
    updateRailHighlight(getActiveTabFromHash());
  });
})();

window.addEventListener('hashchange', () => {
  switchTab(getActiveTabFromHash());
});

document.addEventListener('DOMContentLoaded', () => {
  switchTab(getActiveTabFromHash());
});

window.addEventListener('load', () => {
  updateRailHighlight(getActiveTabFromHash());
});

// ===== 4. PROMPT #026: 4-CHARACTER CODE VERIFICATION & REDIRECT =====
// Lucian UX/UI Prompt #026 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#026
(function initPrompt026() {
  const root = document.getElementById('codeVerifBox');
  if (!root) return;
  const input = root.querySelector('.u026-real');
  const cells = Array.prototype.slice.call(root.querySelectorAll('.u026-c'));
  const msg = root.querySelector('.u026-msg');
  const live = root.querySelector('.u026-live');
  function say(t) { if (msg) msg.textContent = t; if (live) live.textContent = t; }
  const rm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let prev = '', timers = [];
  function later(fn, ms) { timers.push(setTimeout(() => { if (root.isConnected) fn(); }, ms)); }
  function clear() { timers.forEach(clearTimeout); timers = []; }

  function paint() {
    const v = input.value;
    cells.forEach((c, i) => {
      const ch = v[i] || '';
      if (ch !== (prev[i] || '')) c.innerHTML = ch ? '<span>' + ch + '</span>' : '';
      c.classList.toggle('has', !!ch);
      c.classList.toggle('cur', document.activeElement === input && (i === Math.min(v.length, 3)));
    });
    prev = v;
  }

  // Tự động xóa sạch ô nhập khi quay lại qua nút Back của trình duyệt
  window.addEventListener('pageshow', () => {
    if (input) {
      input.value = '';
      paint();
      say('Nhập đủ 4 ký tự để tự động chuyển hướng');
      root.classList.remove('is-ok', 'is-bad', 'is-check');
    }
  });

  async function verify() {
    clear();
    const val = input.value.trim();
    if (!/^[a-zA-Z0-9]{4}$/.test(val)) {
      root.classList.add('is-bad');
      say('Mã chỉ gồm 4 chữ cái hoặc số');
      later(() => {
        root.classList.remove('is-bad');
        input.value = '';
        paint();
        say('Nhập đủ 4 ký tự để tự động chuyển hướng');
        input.focus();
      }, rm ? 300 : 750);
      return;
    }

    root.classList.add('is-check');
    say('Đang kiểm tra mã...');

    try {
      const res = await fetch('/api/check?id=' + encodeURIComponent(val));
      const data = await res.json().catch(() => ({ exists: false, error: 'Lỗi kiểm tra mã' }));
      root.classList.remove('is-check');

      if (data.exists) {
        root.classList.add('is-ok');
        say('Mã hợp lệ! Đang mở liên kết...');
        input.blur();
        const targetId = data.id || val;
        // Xóa mã trong ô nhập trước khi chuyển hướng để khi người dùng Back lại ô nhập sạch sẽ
        later(() => {
          input.value = '';
          paint();
          say('Nhập đủ 4 ký tự để tự động chuyển hướng');
          window.location.href = SITE_BASE + '/' + encodeURIComponent(targetId);
        }, rm ? 150 : 500);
      } else {
        root.classList.add('is-bad');
        say(data.error || 'Mã không tồn tại hoặc đã hết hạn');
        later(() => {
          root.classList.remove('is-bad');
          input.value = '';
          paint();
          say('Nhập đủ 4 ký tự để tự động chuyển hướng');
          input.focus();
        }, data.expired ? 8000 : (rm ? 600 : 1200));
      }
    } catch (e) {
      root.classList.remove('is-check');
      root.classList.add('is-bad');
      say('Lỗi kết nối máy chủ');
      later(() => {
        root.classList.remove('is-bad');
        input.value = '';
        paint();
        say('Nhập đủ 4 ký tự để tự động chuyển hướng');
        input.focus();
      }, rm ? 600 : 1000);
    }
  }

  input.addEventListener('input', () => {
    let raw = input.value;
    if (raw.includes('mahira.top/') || raw.includes('cnote.site/')) {
      const match = raw.match(/(?:mahira\.top|cnote\.site)\/([a-zA-Z0-9]{4})/);
      if (match) raw = match[1];
    }
    input.value = raw.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4);
    if (root.classList.contains('is-ok')) root.classList.remove('is-ok');
    if (root.classList.contains('is-bad')) root.classList.remove('is-bad');
    paint();
    if (input.value.length === 4) {
      verify();
    } else {
      say(input.value.length > 0 ? `Còn ${4 - input.value.length} ký tự...` : 'Nhập đủ 4 ký tự để tự động chuyển hướng');
    }
  });

  input.addEventListener('focus', paint);
  input.addEventListener('blur', () => {
    cells.forEach(c => c.classList.remove('cur'));
  });

  paint();
})();

// ===== 5. TXT NOTE CREATION LOGIC =====
const textarea = document.querySelector("#textarea");
const createButton = document.querySelector("#submitBtn");
const charCount = document.querySelector("#charCount");
const wordCount = document.querySelector("#wordCount");
const pasteBtn = document.querySelector("#pasteBtn");
const clearBtn = document.querySelector("#clearBtn");

function updateCounts() {
  const text = textarea?.value ?? "";
  const chars = text.length;
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;

  if (charCount) charCount.innerHTML = `<i class="fa-solid fa-align-left" aria-hidden="true"></i> ${chars.toLocaleString()} ký tự`;
  if (wordCount) wordCount.innerHTML = `<i class="fa-solid fa-paragraph" aria-hidden="true"></i> ${words.toLocaleString()} từ`;

  if (clearBtn) {
    clearBtn.style.display = chars > 0 ? "inline-flex" : "none";
  }
}

textarea?.addEventListener("input", updateCounts);

pasteBtn?.addEventListener("click", async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      textarea.value = text;
      textarea.focus();
      updateCounts();
      showToast("Đã dán nội dung từ clipboard!", true);
    }
  } catch (err) {
    console.warn("Clipboard access denied or empty", err);
    showToast("Không thể truy cập clipboard.", false);
  }
});

clearBtn?.addEventListener("click", () => {
  if (textarea) {
    textarea.value = "";
    textarea.focus();
    updateCounts();
    showToast("Đã xóa nội dung.", true);
  }
});

// TTL dropdown for TXT
(function initTxtDropdown() {
  const dropdown = document.querySelector("#txtTtlDropdown");
  if (!dropdown) return;
  const trigger = dropdown.querySelector(".dropdown-trigger");
  const menu = dropdown.querySelector(".dropdown-menu");
  const options = dropdown.querySelectorAll(".dropdown-option");
  const label = trigger?.querySelector(".label");
  const hiddenSelect = document.querySelector("#ttlSelect");

  function openMenu() {
    dropdown.classList.add("open");
    trigger?.setAttribute("aria-expanded", "true");
  }
  function closeMenu() {
    dropdown.classList.remove("open");
    trigger?.setAttribute("aria-expanded", "false");
  }

  trigger?.addEventListener("click", (e) => {
    e.stopPropagation();
    dropdown.classList.contains("open") ? closeMenu() : openMenu();
  });

  options.forEach((opt) => {
    opt.addEventListener("click", (e) => {
      e.stopPropagation();
      const val = opt.getAttribute("data-value");
      const text = opt.querySelector(".label")?.textContent || "";
      if (label) label.textContent = text;
      if (hiddenSelect) hiddenSelect.value = val;
      options.forEach(o => {
        const isSel = o === opt;
        o.classList.toggle("selected", isSel);
        o.setAttribute("aria-checked", isSel ? "true" : "false");
      });
      closeMenu();
    });
  });

  document.addEventListener("click", (e) => {
    if (!dropdown.contains(e.target)) closeMenu();
  });
})();

async function createPaste() {
  const ttlVal = document.querySelector("#ttlSelect")?.value;
  const ttl = ttlVal !== undefined && ttlVal !== "" ? Number(ttlVal) : 86400;
  const text = textarea?.value ?? "";

  if (text.length === 0) {
    throw new Error("Vui lòng nhập nội dung văn bản.");
  }

  const response = await fetch(`/api/text?ttl=${ttl}`, {
    method: "POST",
    headers: { "Content-Type": "text/plain; charset=utf-8" },
    body: text,
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Tạo link thất bại (${response.status})`);
  }

  return await response.json();
}

createButton?.addEventListener("click", async () => {
  const text = textarea?.value ?? "";
  if (text.trim().length === 0) {
    showToast("Vui lòng nhập nội dung văn bản.", false);
    textarea?.focus();
    return;
  }

  createButton.disabled = true;
  window.setLiquidState_submitBtn?.("load");

  try {
    const data = await createPaste();
    window.setLiquidState_submitBtn?.("ok");
    setTimeout(() => {
      location.href = data.url;
    }, 650);
  } catch (error) {
    console.error(error);
    showToast(error?.message || "Không thể tạo liên kết.", false);
    createButton.disabled = false;
    window.setLiquidState_submitBtn?.("idle");
  }
});

textarea?.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    createButton?.click();
  }
});

// ===== 6. FILE UPLOAD LOGIC (PROMPT #032) =====
// Lucian UX/UI Prompt #032 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#032
let selectedFile = null;
let currentThumbnailUrl = null;
const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("fileInput");
const u032Uploader = document.getElementById("u032FileUploader");
const u032List = document.getElementById("u032List");
const uploadBtn = document.querySelector("#uploadBtn");

const TYPE_COLORS = {
  pdf: "#E5484D",
  png: "#3D8BFF",
  jpg: "#22A06B",
  jpeg: "#22A06B",
  webp: "#00B4D8",
  gif: "#F59E0B",
  svg: "#EC4899",
  bmp: "#10B981",
  ico: "#6366F1",
  zip: "#8B5CF6",
  rar: "#8B5CF6",
  "7z": "#8B5CF6",
  tar: "#8B5CF6",
  gz: "#8B5CF6",
  doc: "#2563EB",
  docx: "#2563EB",
  xls: "#10B981",
  xlsx: "#10B981",
  ppt: "#F97316",
  pptx: "#F97316",
  mp4: "#EF4444",
  mov: "#EF4444",
  mkv: "#EF4444",
  mp3: "#F59E0B",
  wav: "#F59E0B",
  txt: "#64748B"
};

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return "0 B";
  return bytes > 1048576
    ? (bytes / 1048576).toFixed(1) + " MB"
    : Math.max(1, Math.round(bytes / 1024)) + " KB";
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function setFile(file) {
  if (!file) return;

  if (file.size > 95 * 1024 * 1024) {
    showToast("Kích thước tệp vượt quá giới hạn tối đa 95MB.", false);
    return;
  }

  if (currentThumbnailUrl) {
    URL.revokeObjectURL(currentThumbnailUrl);
    currentThumbnailUrl = null;
  }

  selectedFile = file;

  if (u032List) {
    u032List.innerHTML = "";
  }

  const name = file.name || "file.bin";
  const ext = (name.split(".").pop() || "").toLowerCase();
  const isImage = file.type?.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "gif", "svg", "bmp", "ico"].includes(ext);

  const li = document.createElement("li");
  li.className = "u032-row";
  li.id = "selectedFileRow";

  const color = TYPE_COLORS[ext] || "#0066ff";
  let badgeContent = ext.slice(0, 4).toUpperCase() || "FILE";

  if (isImage) {
    try {
      currentThumbnailUrl = URL.createObjectURL(file);
      badgeContent = `<img src="${currentThumbnailUrl}" alt="Thumb" style="width: 100%; height: 100%; object-fit: cover; border-radius: 10px;" />`;
    } catch (e) {
      badgeContent = ext.slice(0, 4).toUpperCase();
    }
  }

  li.innerHTML = `
    <span class="u032-ic" style="--c:${color}" aria-hidden="true">${badgeContent}</span>
    <span class="u032-meta">
      <b>${escapeHtml(name)}</b>
      <small>${formatBytes(file.size)} · Sẵn sàng tải lên</small>
    </span>
    <span class="u032-st">
      <button type="button" class="u032-remove" id="u032RemoveBtn" title="Hủy chọn tệp này" aria-label="Hủy chọn tệp này">
        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
      </button>
    </span>
    <span class="u032-bar" aria-hidden="true"></span>
  `;

  u032List.appendChild(li);

  const removeBtn = li.querySelector("#u032RemoveBtn");
  removeBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    resetSelection();
  });
}

function resetSelection() {
  selectedFile = null;
  if (fileInput) fileInput.value = "";
  if (currentThumbnailUrl) {
    URL.revokeObjectURL(currentThumbnailUrl);
    currentThumbnailUrl = null;
  }
  if (u032List) {
    u032List.innerHTML = "";
  }
}

dropzone?.addEventListener("click", () => fileInput?.click());

fileInput?.addEventListener("change", (e) => {
  if (e.target.files && e.target.files[0]) {
    setFile(e.target.files[0]);
  }
});

let dragDepth = 0;
dropzone?.addEventListener("dragenter", (e) => {
  e.preventDefault();
  dragDepth++;
  u032Uploader?.classList.add("is-over");
});

dropzone?.addEventListener("dragover", (e) => {
  e.preventDefault();
});

dropzone?.addEventListener("dragleave", (e) => {
  e.preventDefault();
  dragDepth--;
  if (dragDepth <= 0) {
    dragDepth = 0;
    u032Uploader?.classList.remove("is-over");
  }
});

dropzone?.addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0;
  u032Uploader?.classList.remove("is-over");
  if (e.dataTransfer?.files && e.dataTransfer.files[0]) {
    setFile(e.dataTransfer.files[0]);
  }
});

window.addEventListener("paste", (e) => {
  // Chỉ nhận paste file khi đang ở tab FILE
  const activeTab = getActiveTabFromHash();
  if (activeTab !== 'file') return;
  const items = e.clipboardData?.items;
  if (!items) return;

  for (let i = 0; i < items.length; i++) {
    if (items[i].kind === "file") {
      const blob = items[i].getAsFile();
      if (blob) {
        setFile(blob);
        showToast("Đã chọn tệp từ bộ nhớ tạm (Clipboard)!", true);
        return;
      }
    }
  }
});

// Dropdown thời gian hết hạn của FILE
(function initFileExpireDropdown() {
  const dropdown = document.querySelector("#expireDropdown");
  const trigger = document.querySelector("#expireTrigger");
  const menu = document.querySelector("#expireMenu");
  const current = document.querySelector("#expireCurrent");
  const options = document.querySelectorAll("#expireMenu .dropdown-option");
  const nativeSelect = document.querySelector("#fileTtlSelect");

  function closeDropdown() {
    dropdown?.classList.remove("open");
    trigger?.setAttribute("aria-expanded", "false");
  }

  function openDropdown() {
    dropdown?.classList.add("open");
    trigger?.setAttribute("aria-expanded", "true");
  }

  trigger?.addEventListener("click", (e) => {
    e.stopPropagation();
    dropdown?.classList.contains("open") ? closeDropdown() : openDropdown();
  });

  options.forEach((opt) => {
    opt.addEventListener("click", (e) => {
      e.stopPropagation();
      const val = opt.getAttribute("data-value");
      const label = opt.querySelector(".label")?.textContent || "";
      if (current) current.textContent = label;
      if (nativeSelect) nativeSelect.value = val;
      options.forEach(o => {
        const isSel = o === opt;
        o.classList.toggle("selected", isSel);
        o.setAttribute("aria-checked", isSel ? "true" : "false");
      });
      closeDropdown();
    });
  });

  document.addEventListener("click", (e) => {
    if (dropdown && !dropdown.contains(e.target)) closeDropdown();
  });
})();

uploadBtn?.addEventListener("click", () => {
  if (!selectedFile) {
    showToast("Vui lòng chọn hoặc kéo thả tệp cần tải lên trước.", false);
    dropzone?.focus();
    return;
  }

  const row = document.getElementById("selectedFileRow");
  if (!row) return;

  const ttlVal = document.querySelector("#fileTtlSelect")?.value;
  const ttl = ttlVal !== undefined && ttlVal !== "" ? ttlVal : "86400";
  uploadBtn.disabled = true;
  window.setLiquidState_uploadBtn?.("load");

  row.className = "u032-row";
  const st = row.querySelector(".u032-st");
  const sm = row.querySelector(".u032-meta small");
  if (st) st.innerHTML = '<span class="u032-spin" aria-hidden="true"></span>';
  if (sm) sm.textContent = "Đang tải lên...";

  const formData = new FormData();
  formData.append("file", selectedFile);
  formData.append("ttl", ttl);

  const xhr = new XMLHttpRequest();
  xhr.open("POST", `/api/file?ttl=${ttl}`);

  xhr.upload.onprogress = (e) => {
    if (e.lengthComputable) {
      const p = Math.min(0.95, e.loaded / e.total);
      row.style.setProperty("--p", p.toFixed(3));
      if (sm) sm.textContent = `${formatBytes(e.loaded)} / ${formatBytes(e.total)} · ${Math.round(p * 100)}%`;
    }
  };

  xhr.onload = async () => {
    uploadBtn.disabled = false;
    if (xhr.status >= 200 && xhr.status < 300) {
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch (e) {}

      row.style.setProperty("--p", "1");
      row.classList.add("done");
      if (sm) sm.textContent = `${formatBytes(selectedFile.size)} · Đã tải lên thành công`;
      if (st) st.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.4l3 3 6-6.4"/></svg>';

      window.setLiquidState_uploadBtn?.("ok");
      const targetUrl = data.url || `${SITE_BASE}/${data.id}`;

      setTimeout(() => {
        window.location.href = targetUrl;
      }, 650);
    } else {
      let errMsg = "Tải tệp lên thất bại.";
      try {
        const errObj = JSON.parse(xhr.responseText);
        if (errObj.error) errMsg = errObj.error;
      } catch (e) {}
      window.setLiquidState_uploadBtn?.("idle");
      row.classList.add("fail");
      if (sm) sm.textContent = errMsg;
      showToast(errMsg, false);
    }
  };

  xhr.onerror = () => {
    uploadBtn.disabled = false;
    window.setLiquidState_uploadBtn?.("idle");
    row.classList.add("fail");
    if (sm) sm.textContent = "Mất kết nối máy chủ khi tải lên.";
    showToast("Mất kết nối máy chủ.", false);
  };

  xhr.send(formData);
});

// ===== 7. URL SHORTENER LOGIC =====
const urlInput = document.querySelector("#urlInput");
const shortenBtn = document.querySelector("#shortenBtn");
const createQrBtn = document.querySelector("#createQrBtn");
const pasteUrlBtn = document.querySelector("#pasteUrlBtn");
const urlResultBox = document.querySelector("#urlResultBox");
const closeResultBoxBtn = document.querySelector("#closeResultBoxBtn");
const shortLinkSection = document.querySelector("#shortLinkSection");
const shortLinkDisplay = document.querySelector("#shortLinkDisplay");
const copyUrlBtn = document.querySelector("#copyUrlBtn");
const openUrlBtn = document.querySelector("#openUrlBtn");
const qrSection = document.querySelector("#qrSection");
const qrTabs = document.querySelector("#qrTabs");
const tabQrShort = document.querySelector("#tabQrShort");
const tabQrOriginal = document.querySelector("#tabQrOriginal");
const qrTargetText = document.querySelector("#qrTargetText");
const downloadQrBtn = document.querySelector("#downloadQrBtn");
const qrCodeContainer = document.querySelector("#qrCodeContainer");

let currentShortUrl = "";
let currentTargetUrl = "";

function validateClientUrl(raw) {
  const str = (raw || "").trim();
  if (!str) return { valid: false, error: "Vui lòng nhập đường dẫn URL." };
  try {
    const parsed = new URL(str.includes("://") ? str : "https://" + str);
    if (!["http:", "https:"].includes(parsed.protocol)) {
      return { valid: false, error: "Chỉ hỗ trợ giao thức http:// hoặc https://" };
    }
    return { valid: true, url: parsed.toString() };
  } catch (e) {
    return { valid: false, error: "Định dạng URL không hợp lệ." };
  }
}

pasteUrlBtn?.addEventListener("click", async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      urlInput.value = text;
      urlInput.focus();
      showToast("Đã dán liên kết từ clipboard!", true);
    }
  } catch (err) {
    showToast("Không thể truy cập clipboard.", false);
  }
});

closeResultBoxBtn?.addEventListener("click", () => {
  urlResultBox?.classList.remove("show");
});

function renderQr(text) {
  if (!qrCodeContainer) return;
  qrCodeContainer.innerHTML = "";
  if (typeof QRCode !== "undefined") {
    new QRCode(qrCodeContainer, {
      text: text,
      width: 180,
      height: 180,
      colorDark: "#000000",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.H,
    });
  }
  if (qrTargetText) {
    qrTargetText.textContent = text;
  }
}

tabQrShort?.addEventListener("click", () => {
  if (!currentShortUrl) return;
  tabQrShort.classList.add("active");
  tabQrOriginal?.classList.remove("active");
  renderQr(currentShortUrl);
});

tabQrOriginal?.addEventListener("click", () => {
  if (!currentTargetUrl) return;
  tabQrOriginal.classList.add("active");
  tabQrShort?.classList.remove("active");
  renderQr(currentTargetUrl);
});

copyUrlBtn?.addEventListener("click", async () => {
  if (!currentShortUrl) return;
  try {
    await navigator.clipboard.writeText(currentShortUrl);
    showToast("Đã sao chép liên kết ngắn!", true);
  } catch (e) {
    showToast("Không thể sao chép liên kết.", false);
  }
});

downloadQrBtn?.addEventListener("click", () => {
  const canvas = qrCodeContainer?.querySelector("canvas");
  if (canvas) {
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = "mahira-qr.png";
    a.click();
    return;
  }
  const img = qrCodeContainer?.querySelector("img");
  if (img && img.src) {
    const a = document.createElement("a");
    a.href = img.src;
    a.download = "mahira-qr.png";
    a.click();
  }
});

async function handleShorten(showOnlyQr = false) {
  const rawInput = urlInput?.value || "";
  const val = validateClientUrl(rawInput);
  if (!val.valid) {
    showToast(val.error, false);
    urlInput?.focus();
    return;
  }
  const target = val.url;

  shortenBtn.disabled = true;
  window.setLiquidState_shortenBtn?.("load");

  try {
    const res = await fetch("/api/url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: target }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: "Rút gọn thất bại" }));
      throw new Error(err.error || `Lỗi máy chủ (${res.status})`);
    }

    const data = await res.json();
    currentShortUrl = data.url;
    currentTargetUrl = target;

    if (shortLinkDisplay) {
      shortLinkDisplay.textContent = currentShortUrl;
      shortLinkDisplay.href = currentShortUrl;
    }
    if (openUrlBtn) openUrlBtn.href = currentShortUrl;

    if (showOnlyQr) {
      if (shortLinkSection) shortLinkSection.style.display = "none";
      if (qrSection) qrSection.style.display = "flex";
      renderQr(target);
    } else {
      if (shortLinkSection) shortLinkSection.style.display = "block";
      if (qrSection) qrSection.style.display = "flex";
      tabQrShort?.classList.add("active");
      tabQrOriginal?.classList.remove("active");
      renderQr(currentShortUrl);
    }

    urlResultBox?.classList.add("show");
    showToast(showOnlyQr ? "Đã tạo mã QR thành công!" : "Đã rút gọn liên kết thành công!", true);
    window.setLiquidState_shortenBtn?.("ok");
    setTimeout(() => {
      shortenBtn.disabled = false;
      window.setLiquidState_shortenBtn?.("idle");
    }, 1800);
  } catch (error) {
    console.error(error);
    showToast(error.message || "Không thể xử lý liên kết.", false);
    shortenBtn.disabled = false;
    window.setLiquidState_shortenBtn?.("idle");
  }
}

shortenBtn?.addEventListener("click", () => handleShorten(false));
createQrBtn?.addEventListener("click", () => handleShorten(true));

urlInput?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    shortenBtn?.click();
  }
});
