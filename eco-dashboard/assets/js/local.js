/* 「在地」頁（給 CRM 跑業務看的在地資料狀態）：
   天氣（weather.json：各區 7 天，選日期看各區）、地圖機能資料狀態（poi/index.json：格數、筆數、最舊／最新抓取日）、
   不動產經紀業名冊狀態（meta.json 的 sources.brokers，不載入整份名冊）。
   每份資料都標資料時間；過期標紅。資料缺就顯示「沒有資料」，不影響其他頁。 */
(function () {
  const F = ECO.fmt, esc = F.esc;
  const H = 3600 * 1000, D = 24 * H;
  const WX_STALE = 24 * H;          // 天氣每次更新都抓；超過 1 天沒更新＝過期
  const BROKER_STALE = 14 * D;      // 名冊每 7 天抓一次；超過 14 天＝過期
  let doc = { weather: null, poi: null, meta: null }, day = null;

  const ymd = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const when = (iso) => iso ? F.tpe(new Date(iso), { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
  const date = (iso) => iso ? F.tpe(new Date(iso), { year: "numeric", month: "numeric", day: "numeric" }) : "—";
  const age = (iso) => iso ? Date.now() - new Date(iso).getTime() : Infinity;
  const n = (v) => v == null ? "—" : Number(v).toLocaleString("en-US");
  function ago(ms) {
    if (!isFinite(ms)) return "";
    const h = Math.round(ms / H);
    return h < 1 ? "剛剛" : h < 48 ? h + " 小時前" : Math.round(ms / D) + " 天前";
  }
  function stamp(label, iso, limit) {
    const a = age(iso), old = a > limit;
    return '<p class="lc-time' + (old ? " stale" : "") + '">' + esc(label) + " " + esc(when(iso)) + "（" + esc(ago(a)) + "）" +
      (old ? ' <span class="badge bad">過期</span>' : "") + "</p>";
  }
  const empty = (msg) => '<p class="note">' + esc(msg) + "</p>";

  /* ---------- 天氣 ---------- */
  function weather(w) {
    if (!w || !w.locations || !w.locations.length) return '<h2>天氣預報</h2>' + empty("沒有天氣資料（eco-data 的 weather.json 還沒產生或讀不到）。");
    const today = ymd(new Date());
    const dates = w.locations[0].days.map((x) => x.date).filter((x) => x >= today);
    const all = dates.length ? dates : w.locations[0].days.map((x) => x.date);
    if (!all.includes(day)) day = all[0];
    const src = w.source || {};
    let h = "<h2>天氣預報 <span class=\"mut sm\">" + esc(w.area || "") + "・各區 " + all.length + " 天</span></h2>" +
      stamp("資料時間", w.updated, WX_STALE);
    if (!dates.length) h += '<p class="lc-time stale">預報日期都已經過去，資料已過期，不可當成今天的預報。</p>';
    h += '<div class="seg lc-days" role="group" aria-label="選日期">' + all.map((d) =>
      '<button type="button" data-wxday="' + esc(d) + '"' + (d === day ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + ">" +
      (d === today ? "今天" : esc(F.md(d))) + "<small>（" + esc(F.wd(d)) + "）</small></button>").join("") + "</div>";
    h += '<div class="lc-wx">' + w.locations.map((loc) => {
      const x = (loc.days || []).find((k) => k.date === day);
      if (!x) return '<div class="lc-card"><b>' + esc(loc.id) + '</b><span class="mut">沒有這天的預報</span></div>';
      const wet = (x.pop || 0) >= 60;
      const pct = (v) => v == null ? "—" : v + "%";
      return '<div class="lc-card' + (wet ? " wet" : "") + '"><div class="lc-row"><b>' + esc(loc.id) + "</b><span>" + esc(x.text) + "</span></div>" +
        '<div class="lc-row"><span class="lc-t">' + (x.tmin == null ? "—" : Math.round(x.tmin)) + "–" + (x.tmax == null ? "—" : Math.round(x.tmax)) + "°C</span>" +
        '<span class="lc-pop">☂ ' + pct(x.pop) + "</span></div>" +
        '<div class="lc-row mut"><span>上午 ' + pct(x.am_pop) + "</span><span>下午 " + pct(x.pm_pop) + "</span></div>" +
        (x.rain_mm ? '<div class="lc-row mut"><span>雨量</span><span>' + x.rain_mm + " mm</span></div>" : "") + "</div>";
    }).join("") + "</div>";
    h += '<p class="note">☂＝當天最高降雨機率，60% 以上用藍框標出；上午＝08–12 時、下午＝12–18 時的最高降雨機率。來源 ' +
      (src.url ? '<a href="' + esc(src.url) + '" target="_blank" rel="noopener">' + esc(src.name || "Open-Meteo") + "</a>" : esc(src.name || "")) +
      (src.license ? "（" + esc(src.license) + "）" : "") + "。" + esc(src.note || "") + "</p>";
    return h;
  }

  /* ---------- 地圖機能 ---------- */
  function poi(idx, meta) {
    const ms = meta && meta.sources && meta.sources.poi;
    const s = (idx && idx.summary) || (ms && ms.summary);
    let h = "<h2>地圖機能資料 <span class=\"mut sm\">OpenStreetMap，依格子每天補抓</span></h2>";
    if (!s) return h + empty("還沒有機能資料（eco-data 的 data/site/poi/ 還沒產生或讀不到）。");
    const maxAge = (idx && idx.max_age_days) || 30;
    h += stamp("索引更新", (idx && idx.updated) || (ms && ms.updated), (maxAge + 2) * D);
    const regs = s.regions && s.regions.length ? s.regions : [Object.assign({ name: "全部" }, s)];
    h += '<div class="lc-stats">' + regs.map((r) => {
      const oldNewest = age(r.newest) > maxAge * D;
      return '<div class="lc-card"><div class="lc-row"><b>' + esc(r.name) + '</b><span class="mut">' + n(r.tiles) + " 格</span></div>" +
        '<dl class="lc-dl">' +
        "<dt>機能點</dt><dd><b>" + n(r.pois) + "</b> 筆</dd>" +
        "<dt>已抓格子</dt><dd>" + n(r.done) + "（有資料 " + n(r.with_data) + "）</dd>" +
        "<dt>還沒抓過</dt><dd" + (r.pending ? ' class="warn"' : "") + ">" + n(r.pending) + " 格</dd>" +
        "<dt>過期（>" + maxAge + " 天）</dt><dd" + (r.expired ? ' class="stale"' : "") + ">" + n(r.expired) + " 格</dd>" +
        "<dt>最舊抓取</dt><dd" + (age(r.oldest) > maxAge * D ? ' class="stale"' : "") + ">" + esc(date(r.oldest)) + "</dd>" +
        "<dt>最新抓取</dt><dd" + (oldNewest ? ' class="stale"' : "") + ">" + esc(date(r.newest)) + "</dd></dl></div>";
    }).join("") + "</div>";
    if (ms && ms.ok === false) h += '<p class="lc-time stale">上次補抓有失敗：' + esc(ms.error || "") + "（失敗的格子沿用舊資料，下次再補）</p>";
    h += '<p class="note">每格 ' + maxAge + " 天內抓過就不重抓，每次日更最多補 20 格；還沒抓過的地方顯示「沒有機能資料」。" +
      "OSM 在台灣的小店收錄不完整：<b>沒有資料是「未收錄」，不是「附近沒有」</b>。" +
      '地圖資料 <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>（ODbL）。</p>';
    return h;
  }

  /* ---------- 經紀業名冊 ---------- */
  function brokers(meta) {
    const b = meta && meta.sources && meta.sources.brokers;
    let h = "<h2>不動產經紀業名冊 <span class=\"mut sm\">桃園市，每 7 天更新</span></h2>";
    if (!b || !b.updated) return h + empty("還沒有名冊資料。");
    h += stamp("資料時間", b.updated, BROKER_STALE);
    if (b.count != null) {
      h += '<dl class="lc-dl lc-inline"><dt>經紀業</dt><dd><b>' + n(b.count) + "</b> 家</dd><dt>分處所</dt><dd>" + n(b.branches) + " 處</dd>" +
        "<dt>分處所有座標</dt><dd>" + n(b.branches_geo) + " 處</dd></dl>";
    }
    if (b.ok === false) h += '<p class="lc-time stale">上次更新失敗：' + esc(b.error || "") + "（沿用上一版）</p>";
    h += '<p class="note">來源：政府資料開放平臺（桃園市政府、內政部）。只顯示狀態，名冊內容在 CRM 看。</p>';
    return h;
  }

  function draw() {
    const root = document.getElementById("local");
    if (!root) return;
    root.innerHTML = '<section class="block" id="lc-weather">' + weather(doc.weather) + "</section>" +
      '<div class="two"><section class="block">' + poi(doc.poi, doc.meta) + '</section><section class="block">' + brokers(doc.meta) + "</section></div>";
  }

  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-wxday]");
    if (!b) return;
    day = b.dataset.wxday;
    draw();
  });

  ECO.local = {
    render: function (weatherDoc, poiIndex, meta) {
      doc = { weather: weatherDoc, poi: poiIndex, meta: meta };
      draw();
    },
    refresh: draw  // 只重算「幾小時前」與過期標示
  };
})();
