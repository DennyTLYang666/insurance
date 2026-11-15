/* 內容安全政策（CSP）設成 style-src 'self'，不允許 HTML 裡的 style="…" 行內樣式（瀏覽器會擋下，長條寬度、地圖標記位置都會失效）。
 * 但「用程式設定 el.style」（CSSOM）是允許的。所以這裡監看新加進畫面的元素：有 style 屬性的，改用 el.style.cssText 套用。
 * 在畫面繪製之前（微任務）就處理完，不會閃一下。這樣既不用放寬 CSP（不加 'unsafe-inline'），既有的程式也不必改。 */
(function () {
  const fix = el => { const s = el.getAttribute('style'); if (s && el.__sty !== s) { el.__sty = s; el.style.cssText = s; el.__sty = el.getAttribute('style'); } };
  const scan = n => { if (n.nodeType !== 1) return; if (n.hasAttribute('style')) fix(n); n.querySelectorAll('[style]').forEach(fix); };
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(scan))).observe(document.documentElement, { childList: true, subtree: true });
})();
