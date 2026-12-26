// public/file.js
// <!-- Lucian UX/UI Prompt #032 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#032 -->
// <!-- Lucian UX/UI Prompt #001 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#001 -->

const SITE_BASE = location.hostname.endsWith("cnote.site")
  ? "https://cnote.site" : "https://mahira.top";

const fileInput = document.querySelector("#fileInput");
const dropzone = document.querySelector("#dropzone");
const u032Uploader = document.querySelector("#u032FileUploader");
const u032List = document.querySelector("#u032List");
const uploadBtn = document.querySelector("#uploadBtn");
const toast = document.querySelector("#toast");

let selectedFile = null;
let currentThumbnailUrl = null;

// ===== 3-MODE LIQUID GLASS SWITCHER (LIGHT, DARK, DIM) =====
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
  } catch (e) {
    // ignore
  }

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

// ===== TOAST NOTIFICATION =====
let toastTimer;
function showToast(message, ok = false) {
  if (!toast) return;
  toast.textContent = message;
  toast.className = "toast show" + (ok ? " success" : " error");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3500);
}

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

// ===== SELECT & DISPLAY SINGLE FILE (REPLACES PREVIOUS) =====
function setFile(file) {
  window.setFile = setFile;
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
      badgeContent = `<img src="${currentThumbnailUrl}" alt="Thumb" />`;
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

// ===== EVENT LISTENERS (CLICK, DRAG & DROP, CLIPBOARD) =====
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

// Clipboard Paste handler (Ctrl + V)
window.addEventListener("paste", (e) => {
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

// ===== CUSTOM DROPDOWN (EXPIRE AFTER) =====
const dropdown = document.querySelector("#expireDropdown");
const trigger = document.querySelector("#expireTrigger");
const menu = document.querySelector("#expireMenu");
const current = document.querySelector("#expireCurrent");
const options = document.querySelectorAll(".dropdown-option");
const nativeSelect = document.querySelector("#ttlSelect");

function closeDropdown() {
  if (!dropdown) return;
  dropdown.classList.remove("open");
  trigger?.setAttribute("aria-expanded", "false");
}

function toggleDropdown() {
  if (!dropdown) return;
  const isOpen = dropdown.classList.contains("open");
  if (isOpen) {
    closeDropdown();
  } else {
    dropdown.classList.add("open");
    trigger?.setAttribute("aria-expanded", "true");
  }
}

trigger?.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleDropdown();
});

options.forEach((opt) => {
  opt.addEventListener("click", (e) => {
    e.stopPropagation();
    selectOption(opt);
    closeDropdown();
  });
});

function selectOption(opt) {
  options.forEach((o) => {
    o.setAttribute("aria-checked", "false");
    o.setAttribute("tabindex", "-1");
  });
  opt.setAttribute("aria-checked", "true");
  opt.setAttribute("tabindex", "0");

  const val = opt.getAttribute("data-value");
  const text = opt.querySelector(".label")?.textContent?.trim() || "";
  if (current) current.textContent = text;
  if (nativeSelect) nativeSelect.value = val;
}

document.addEventListener("click", (e) => {
  if (dropdown && !dropdown.contains(e.target)) {
    closeDropdown();
  }
});

// ===== UPLOAD LOGIC WITH PROGRESS & LIQUID BUTTON SYNC =====
function handleUpload() {
  if (!selectedFile) {
    showToast("Vui lòng chọn hoặc kéo thả tệp cần tải lên trước.", false);
    dropzone?.focus();
    return;
  }

  const row = document.getElementById("selectedFileRow");
  if (!row) return;

  const ttl = nativeSelect ? nativeSelect.value : "86400";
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
      if (sm) sm.textContent = `${formatBytes(selectedFile.size)} · Đã tải lên`;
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

      handleUploadFail(row, st, sm, errMsg);
    }
  };

  xhr.onerror = () => {
    uploadBtn.disabled = false;
    handleUploadFail(row, st, sm, "Mất kết nối máy chủ khi tải lên.");
  };

  xhr.send(formData);
}

function handleUploadFail(row, st, sm, msg) {
  window.setLiquidState_uploadBtn?.("idle");
  row.classList.add("fail");
  if (sm) sm.textContent = msg;
  if (st) {
    st.innerHTML = '<button class="u032-retry" type="button">Thử lại</button>';
    const retryBtn = st.querySelector(".u032-retry");
    retryBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      handleUpload();
    });
  }
  showToast(msg, false);
}

uploadBtn?.addEventListener("click", handleUpload);

// Demo query param for verification & automated visual tests
if (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("demo")) {
  try {
    const fakeFile = new File([new Uint8Array(18400000)], "project-archive.zip", { type: "application/zip" });
    setFile(fakeFile);
  } catch (e) {}
}
