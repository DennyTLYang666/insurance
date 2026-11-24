/* 銀行牌告匯率：換外幣＝向銀行買外幣＝看「賣出價」（現鈔／即期）。概覽「匯率」頁。資料缺就不顯示。 */
(function () {
  const F = ECO.fmt, esc = F.esc;
  let root = null;
  const nf = (x, d) => (x == null ? "—" : Number(x).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const gap = (g) => (g == null ? "" : '<span class="bgap">比市價 ' + (g > 0 ? "+" : g < 0 ? "−" : "") + Math.abs(g).toFixed(2) + "%</span>");

  function cell(side, d, g) {
    if (!side) return '<div class="bc mut">無報價</div>';
    return '<div class="bc"><b>' + nf(side.sell, d) + '</b><span class="bbuy">買入 ' + nf(side.buy, d) + "</span>" + gap(g) + "</div>";
  }

  ECO.bankfx = {
    render: function (doc) {
      root = document.getElementById("bankfx-wrap");
      if (!root) return;
      if (!doc || !doc.items || !doc.items.length) { root.hidden = true; root.innerHTML = ""; return; }
      const old = Date.now() - new Date(doc.updated).getTime() > 3 * 86400 * 1000;
      root.innerHTML = '<section class="block bankfx"><h2>換外幣要付多少 <span class="mut cnote">臺灣銀行牌告・每 1 單位外幣</span></h2>' +
        '<div class="bgrid bhead"><div>幣別</div><div class="r">換現鈔<br><small>現金賣出</small></div><div class="r">匯款／帳戶換匯<br><small>即期賣出</small></div></div>' +
        doc.items.map((i) => '<div class="bgrid"><div class="bn"><b>' + esc(i.name) + '</b><span class="mut">' + esc(i.code) + "</span></div>" +
          cell(i.cash, i.dec, i.cash_gap) + cell(i.spot, i.dec, i.spot_gap) + "</div>").join("") +
        '<p class="note">你拿台幣換外幣，銀行是賣方，所以看<b>賣出價</b>；買入價是你把外幣賣回銀行時用的。「比市價」是和國際市場中間價（Yahoo）相比貴多少，代表換匯的隱含成本。' +
        '牌告僅供參考，實際以交易當下為準（網銀常有優惠）。更新 ' + esc(F.tpe(new Date(doc.updated), { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })) +
        (old ? ' <span class="badge warn">舊資料</span>' : "") + "</p></section>";
      root.hidden = false;
    },
    show: function (on) { if (root) root.style.display = on ? "" : "none"; }
  };
})();
