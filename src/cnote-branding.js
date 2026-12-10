export const CNOTE_TITLE = "Cnote.site nền tảng chia sẻ";
const DESCRIPTION = "Cnote.site là nền tảng chia sẻ ghi chú, tệp tin và hình ảnh, rút gọn liên kết và tra cứu nội dung bằng mã.";

// Only apply to HTML from ASSETS, never to uploaded documents or note content.
export async function brandCnoteAsset(response, requestUrl) {
  if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) {
    return response;
  }
  const url = new URL(requestUrl);
  const canonical = `${url.origin}${url.pathname}`;
  let html = await response.text();
  html = html
    .replaceAll("Mahira Ecosystem", CNOTE_TITLE)
    .replaceAll("Mahira Services", "Cnote.site nền tảng chia sẻ")
    .replaceAll("Mahira", "Cnote.site")
    .replaceAll("mahira.top", "cnote.site")
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${CNOTE_TITLE}</title>`);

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
    name: CNOTE_TITLE, alternateName: "Cnote.site", url: `${url.origin}/`
  }).replaceAll("<", "\\u003c");
  const metadata = `
<meta name="description" content="${DESCRIPTION}">
<link rel="canonical" href="${canonical}">
<meta property="og:site_name" content="${CNOTE_TITLE}">
<meta property="og:title" content="${CNOTE_TITLE}">
<meta property="og:description" content="${DESCRIPTION}">
<meta property="og:url" content="${canonical}">
<meta property="og:type" content="website">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${CNOTE_TITLE}">
<meta name="twitter:description" content="${DESCRIPTION}">
<script type="application/ld+json">${website}</script>
`;
  html = html.replace(/<\/head>/i, `${metadata}</head>`);
  const headers = new Headers(response.headers);
  for (const name of ["content-length", "content-encoding", "etag", "last-modified"]) headers.delete(name);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "no-cache");
  return new Response(html, { status: response.status, statusText: response.statusText, headers });
}
