const urlInput = document.querySelector("#urlInput");
const shortenBtn = document.querySelector("#shortenBtn");
const createQrBtn = document.querySelector("#createQrBtn");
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
const toast = document.querySelector("#toast");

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

// Khởi tạo theme từ localStorage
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

// ===== COPY TO CLIPBOARD =====
async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const success = document.execCommand("copy");
    document.body.removeChild(ta);
    return success;
  }
}

// ===== QR CODE ENGINE =====
let currentShortUrl = "";
let currentTargetUrl = "";
let currentActiveQrUrl = "";

function renderQr(text) {
  currentActiveQrUrl = text;
  const container = document.getElementById("qrCodeContainer");
  if (!container) return;
  container.innerHTML = "";

  if (typeof QRCode !== "undefined") {
    new QRCode(container, {
      text: text,
      width: 220,
      height: 220,
      colorDark: "#000000",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.H,
    });
  }

  // Loại bỏ thẻ img nếu qrcodejs sinh ra trùng lặp để chỉ hiển thị 1 canvas vuông duy nhất
  setTimeout(() => {
    const img = container.querySelector("img");
    if (img) img.style.display = "none";
    const canvas = container.querySelector("canvas");
    if (canvas) canvas.style.display = "block";
  }, 10);

  if (qrTargetText) {
    qrTargetText.textContent = text;
  }
}

function downloadQrImage() {
  const container = document.getElementById("qrCodeContainer");
  if (!container) return;

  const canvas = container.querySelector("canvas");
  if (!canvas) {
    showToast("Chưa thể xuất ảnh QR, vui lòng thử lại.", false);
    return;
  }

  // Tạo canvas chất lượng cao 512x512 với viền trắng quiet-zone chuẩn quốc tế
  const size = 512;
  const padding = 36;
  const outCanvas = document.createElement("canvas");
  outCanvas.width = size;
  outCanvas.height = size;
  const ctx = outCanvas.getContext("2d");

  // Nền trắng vuông
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);

  // Vẽ QR code vuông sắc nét vào giữa
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvas, padding, padding, size - padding * 2, size - padding * 2);

  const dataUrl = outCanvas.toDataURL("image/png");

  let slug = "qr";
  if (currentActiveQrUrl) {
    try {
      const u = new URL(currentActiveQrUrl);
      slug = u.pathname.replace(/^\/+/, "").replace(/[^a-zA-Z0-9_-]/g, "_") || u.hostname;
    } catch {
      slug = "qr";
    }
  }

  const link = document.createElement("a");
  link.download = `qr-${slug}.png`;
  link.href = dataUrl;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  showToast("Đã tải ảnh mã QR vuông sắc nét!", true);
}

downloadQrBtn?.addEventListener("click", downloadQrImage);

// Tabs chuyển đổi giữa QR link ngắn và QR link gốc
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

// ===== CLIENT-SIDE URL VALIDATION =====
function validateClientUrl(input) {
  if (!input || typeof input !== "string") {
    return { valid: false, error: "Vui lòng nhập liên kết trang web cần rút gọn." };
  }
  let str = input.trim();
  if (str.length < 3 || str.length > 4096) {
    return { valid: false, error: "Độ dài liên kết không hợp lệ." };
  }

  if (!/^https?:\/\//i.test(str)) {
    if (/^[a-zA-Z0-9-]+\.[a-zA-Z]{2,}/.test(str)) {
      str = "https://" + str;
    } else {
      return { valid: false, error: "Định dạng URL không hợp lệ. Vui lòng nhập link website (ví dụ: https://example.com hoặc example.com)" };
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
      return { valid: false, error: "Tên miền không hợp lệ (cần có đuôi như .com, .vn, .net...)" };
    }
    return { valid: true, url: parsed.href };
  } catch {
    return { valid: false, error: "Định dạng URL không hợp lệ." };
  }
}

// ===== SERVICE SWITCHER DROPDOWN =====
const serviceSwitcher = document.querySelector("#serviceSwitcher");
const serviceSwitcherBtn = document.querySelector("#serviceSwitcherBtn");

serviceSwitcherBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  serviceSwitcher?.classList.toggle("open");
});

document.addEventListener("click", (e) => {
  if (serviceSwitcher && !serviceSwitcher.contains(e.target)) {
    serviceSwitcher.classList.remove("open");
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && serviceSwitcher) {
    serviceSwitcher.classList.remove("open");
  }
});

// ===== SHORTEN URL LOGIC =====
async function handleShorten() {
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
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ url: target }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: "Rút gọn thất bại" }));
      throw new Error(err.error || `Lỗi máy chủ (${res.status})`);
    }

    const data = await res.json();
    currentShortUrl = data.url;
    currentTargetUrl = target;

    // Hiển thị phần link rút gọn và QR section
    if (shortLinkSection) shortLinkSection.style.display = "block";
    if (qrSection) qrSection.style.display = "flex";
    shortLinkDisplay.textContent = currentShortUrl;
    shortLinkDisplay.href = currentShortUrl;
    openUrlBtn.href = currentShortUrl;

    // Bật tab chuyển đổi QR
    if (qrTabs) qrTabs.style.display = "inline-flex";
    tabQrShort?.classList.add("active");
    tabQrOriginal?.classList.remove("active");

    // Tạo mã QR cho link ngắn
    renderQr(currentShortUrl);

    urlResultBox.classList.add("show");
    
    if (data.reused) {
      showToast("Liên kết đã tồn tại! Tái sử dụng mã rút gọn thành công.", true);
    } else {
      showToast("Đã tạo liên kết ngắn và mã QR thành công!", true);
    }

    // Tự động sao chép ngay để người dùng tiện dán
    const copied = await copyToClipboard(currentShortUrl);
    if (copied) {
      const btnText = copyUrlBtn.querySelector(".btn-text");
      if (btnText) btnText.textContent = "Đã sao chép";
      copyUrlBtn.classList.add("copied");
      setTimeout(() => {
        if (btnText) btnText.textContent = "Sao chép";
        copyUrlBtn.classList.remove("copied");
      }, 2500);
    }

    window.setLiquidState_shortenBtn?.("ok");
    setTimeout(() => {
      shortenBtn.disabled = false;
      window.setLiquidState_shortenBtn?.("idle");
    }, 1800);
  } catch (error) {
    console.error(error);
    showToast(error.message || "Không thể rút gọn liên kết.", false);
    shortenBtn.disabled = false;
    window.setLiquidState_shortenBtn?.("idle");
  }
}

// ===== TẠO QR TRỰC TIẾP TỪ LINK ĐÃ DÁN =====
function handleDirectQr() {
  const rawInput = urlInput?.value || "";
  const val = validateClientUrl(rawInput);
  if (!val.valid) {
    showToast(val.error, false);
    urlInput?.focus();
    return;
  }
  const target = val.url;

  currentTargetUrl = target;
  currentShortUrl = "";

  // Ẩn phần link rút gọn vì chưa rút gọn, hiện QR section
  if (shortLinkSection) shortLinkSection.style.display = "none";
  if (qrTabs) qrTabs.style.display = "none";
  if (qrSection) qrSection.style.display = "flex";

  renderQr(target);
  urlResultBox.classList.add("show");

  showToast("Đã tạo mã QR cho liên kết thành công!", true);
  urlResultBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// ===== ĐÓNG BẢNG KẾT QUẢ (DẤU X) =====
closeResultBoxBtn?.addEventListener("click", () => {
  urlResultBox?.classList.remove("show");
});

shortenBtn?.addEventListener("click", handleShorten);
createQrBtn?.addEventListener("click", handleDirectQr);

urlInput?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    handleShorten();
  }
});

copyUrlBtn?.addEventListener("click", async () => {
  if (!currentShortUrl) return;
  const ok = await copyToClipboard(currentShortUrl);
  if (ok) {
    const btnText = copyUrlBtn.querySelector(".btn-text");
    if (btnText) btnText.textContent = "Đã sao chép";
    copyUrlBtn.classList.add("copied");
    showToast("Đã sao chép liên kết vào bộ nhớ tạm!", true);
    setTimeout(() => {
      if (btnText) btnText.textContent = "Sao chép";
      copyUrlBtn.classList.remove("copied");
    }, 2500);
  } else {
    showToast("Không thể sao chép tự động, vui lòng chọn và copy liên kết.", false);
  }
});

// Nút dán nhanh từ clipboard
const pasteUrlBtn = document.querySelector("#pasteUrlBtn");
pasteUrlBtn?.addEventListener("click", async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      urlInput.value = text.trim();
      urlInput.focus();
      showToast("Đã dán liên kết từ clipboard!", true);
    }
  } catch (err) {
    console.warn("Clipboard access denied", err);
    showToast("Vui lòng cấp quyền truy cập clipboard.", false);
  }
});
