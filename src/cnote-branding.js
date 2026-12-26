export const CNOTE_TITLE = "Cnote.site nền tảng chia sẻ";
const CNOTE_TITLE_EN = "Cnote.site – Share Notes, Files & Short Links";
const DESCRIPTION = "Cnote.site là nền tảng chia sẻ ghi chú, tệp tin và hình ảnh, rút gọn liên kết và tra cứu nội dung bằng mã.";
const DESCRIPTION_EN = "Cnote.site is a fast platform to share notes, files and images, shorten URLs, and look up content by 4-character code.";

const ROUTE_SEO = {
  "/": {
    vi: {
      cnoteTitle: CNOTE_TITLE,
      cnoteDesc: DESCRIPTION,
      mahiraTitle: "Mahira – Tra cứu & Chuyển hướng liên kết",
      mahiraDesc: "Nền tảng tra cứu mã 4 ký tự, chia sẻ ghi chú bảo mật, tải tệp tin và rút gọn liên kết siêu tốc."
    },
    en: {
      cnoteTitle: CNOTE_TITLE_EN,
      cnoteDesc: DESCRIPTION_EN,
      mahiraTitle: "Mahira – Quick Code Lookup & Sharing",
      mahiraDesc: "Fast 4-character code lookup, secure self-destructing notes, file sharing, and URL shortening."
    }
  },
  "/txt": {
    vi: {
      cnoteTitle: "Ghi chú (TXT) – Cnote.site",
      cnoteDesc: "Chia sẻ ghi chú văn bản và mã nguồn an toàn, tạo mã 4 số tự hủy linh hoạt trên Cnote.site.",
      mahiraTitle: "Mahira TXT – Chia sẻ ghi chú & mã nguồn",
      mahiraDesc: "Chia sẻ ghi chú văn bản và mã nguồn an toàn, tạo mã 4 số tự hủy linh hoạt trên Mahira."
    },
    en: {
      cnoteTitle: "Notes (TXT) – Cnote.site",
      cnoteDesc: "Share text notes and source code securely with flexible auto-expiring 4-digit codes on Cnote.site.",
      mahiraTitle: "Mahira TXT – Share Notes & Code",
      mahiraDesc: "Share text notes and source code securely with flexible auto-expiring 4-digit codes on Mahira."
    }
  },
  "/file": {
    vi: {
      cnoteTitle: "Tải tệp & Ảnh (FILE) – Cnote.site",
      cnoteDesc: "Tải lên và chia sẻ tệp tin, hình ảnh siêu tốc tối đa 95MB không cần tài khoản trên Cnote.site.",
      mahiraTitle: "Mahira File – Tải tệp tin & hình ảnh siêu tốc",
      mahiraDesc: "Tải lên và chia sẻ tệp tin, hình ảnh siêu tốc tối đa 95MB không cần tài khoản trên Mahira."
    },
    en: {
      cnoteTitle: "File & Image Host (FILE) – Cnote.site",
      cnoteDesc: "Upload and share files and images up to 95MB instantly with no account required on Cnote.site.",
      mahiraTitle: "Mahira File – Fast File & Image Sharing",
      mahiraDesc: "Upload and share files and images up to 95MB instantly with no account required on Mahira."
    }
  },
  "/url": {
    vi: {
      cnoteTitle: "Rút gọn liên kết (URL) – Cnote.site",
      cnoteDesc: "Rút gọn đường dẫn dài thành link ngắn cnote.site kèm mã QR miễn phí chỉ với một chạm.",
      mahiraTitle: "Mahira URL – Rút gọn liên kết & Tạo mã QR",
      mahiraDesc: "Rút gọn đường dẫn dài thành link ngắn mahira.top kèm mã QR miễn phí chỉ với một chạm."
    },
    en: {
      cnoteTitle: "URL Shortener (URL) – Cnote.site",
      cnoteDesc: "Shorten long URLs into compact cnote.site links with free QR codes in one tap.",
      mahiraTitle: "Mahira URL – Instant URL Shortener & QR",
      mahiraDesc: "Shorten long URLs into compact mahira.top links with free QR codes in one tap."
    }
  }
};

export function detectLang(request) {
  const url = new URL(request.url);
  const param = (url.searchParams.get("lang") || "").toLowerCase();
  if (param === "vi" || param === "en") return param;
  const cookie = request.headers.get("cookie") || "";
  const m = /(?:^|;\s*)mahira_lang=(vi|en)(?:;|$)/i.exec(cookie);
  if (m) return m[1].toLowerCase();
  const accept = (request.headers.get("accept-language") || "").toLowerCase();
  const country = (request.cf?.country || "").toUpperCase();
  if (/\bvi\b|vi-vn/.test(accept) || country === "VN") return "vi";
  if (accept || country) return "en";
  return "vi";
}

export function normalizeAppRoute(pathname) {
  const clean = pathname.toLowerCase().replace(/\/+$/, "") || "/";
  return Object.prototype.hasOwnProperty.call(ROUTE_SEO, clean) ? clean : null;
}

export function applyRouteSeo(response, requestUrl, isCnote, lang = "vi") {
  if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) {
    return response;
  }
  const resolvedLang = lang === "en" ? "en" : "vi";
  const url = new URL(requestUrl);
  const route = normalizeAppRoute(url.pathname) || "/";
  const seo = ROUTE_SEO[route][resolvedLang];
  const canonical = `${url.origin}${route}`;
  const title = isCnote ? seo.cnoteTitle : seo.mahiraTitle;
  const description = isCnote ? seo.cnoteDesc : seo.mahiraDesc;
  const siteName = isCnote ? (resolvedLang === "en" ? "Cnote.site" : CNOTE_TITLE) : "Mahira";

  return response.text().then(rawHtml => {
    let html = rawHtml
      .replace(/<html\b([^>]*)>/i, (_, attrs) => {
        const cleaned = attrs
          .replace(/\s+lang=["'][^"']*["']/i, "")
          .replace(/\s+data-lang=["'][^"']*["']/i, "");
        return `<html lang="${resolvedLang}" data-lang="${resolvedLang}"${cleaned}>`;
      })
      .replace(/(<button\b[^>]*id=["']langToggleBtn["'][^>]*>)\s*(?:Vietnamese|English|VI|EN)\s*(<\/button>)/i, `$1${resolvedLang === "en" ? "English" : "Vietnamese"}$2`);

    if (isCnote) {
      html = html
        .replaceAll('d="M4 19.5V4.5l8 6 8-6v15"', 'd="M17.5 6.9A7.5 7.5 0 1 0 17.5 17.1"')
        .replaceAll("Mahira Ecosystem", CNOTE_TITLE)
        .replaceAll("Mahira Services", "Cnote.site nền tảng chia sẻ")
        .replaceAll("Mahira", "Cnote.site")
        .replaceAll("mahira.top", "cnote.site");
    }
    html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`);

    const replacedMeta = new Set([
      "description", "og:site_name", "og:title", "og:description", "og:url", "og:type",
      "twitter:title", "twitter:description", "twitter:card"
    ]);
    html = html.replace(/<meta\b[^>]*>/gi, tag => {
      const name = /\b(?:name|property)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1].toLowerCase();
      return replacedMeta.has(name) ? "" : tag;
    }).replace(/<link\b[^>]*\brel\s*=\s*["']canonical["'][^>]*>/gi, "");

    const website = JSON.stringify({
      "@context": "https://schema.org", "@type": "WebSite",
      name: siteName, alternateName: isCnote ? "Cnote.site" : "Mahira", url: `${url.origin}/`
    }).replaceAll("<", "\\u003c");
    const metadata = `
<meta name="description" content="${description}">
<link rel="canonical" href="${canonical}">
<meta property="og:site_name" content="${siteName}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${canonical}">
<meta property="og:type" content="website">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<script type="application/ld+json">${website}</script>
`;
    html = html.replace(/<\/head>/i, `${metadata}</head>`);
    const headers = new Headers(response.headers);
    for (const name of ["content-length", "content-encoding", "etag", "last-modified"]) headers.delete(name);
    headers.set("content-type", "text/html; charset=utf-8");
    headers.set("cache-control", "no-cache");
    headers.set("vary", "Accept-Language, Cookie");
    return new Response(html, { status: response.status, statusText: response.statusText, headers });
  });
}

// Only apply to HTML from ASSETS, never to uploaded documents or note content.
export async function brandCnoteAsset(response, requestUrl, lang = "vi") {
  return applyRouteSeo(response, requestUrl, true, lang);
}
