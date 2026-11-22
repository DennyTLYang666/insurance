/* 「地點」頁的「清單樹」模式（原「區域」頁）：把客戶依第一筆地址的 縣市 → 區 →（生活圈／里）→ 路名 逐層歸類，算筆數；有座標的人可畫「點位圖」（無底圖）。
 * 全程在本機、已解密的資料內計算：不查座標、不連外（CSP 也是 connect-src 'none'）、不載入底圖。
 * 地址只做文字比對（去掉郵遞區號與空白、「臺」視同「台」）；解析不出縣市區或路名的，歸到「未填／無法判讀」，不猜。
 * 生活圈是人頁上自己登錄的欄位（沒填就歸「未登錄」），不依任何外部資料推定。
 * 座標（p.geo）只能手動填，或用 tools/geocode.py 在本機補（只送地址文字去查，座標存回加密檔）；網頁本身不連外。底圖仍沒有做（要載入圖磚須法遵確認並放寬 CSP）。
 * 另含「偏好設定」：表格頁、區域頁的勾選會自動記在這台電腦的瀏覽器（localStorage，只存選項，不存任何客戶資料）。 */
Object.assign(App, {
  geo: { scope: 'cust', mode: 'road', open: new Set(), q: '', _pl: 0 },
  GEO_SCOPES: [['cust', '全客戶'], ['holder', '要保人'], ['insured', '被保險人'], ['bene', '受益人']],

  /* ---- 偏好設定（localStorage；不可用時靜默略過）---- */
  prefGet(k) { try { return JSON.parse(localStorage.getItem('crm.pref.' + k) || 'null'); } catch (e) { return null; } },
  prefSet(k, v) { try { localStorage.setItem('crm.pref.' + k, JSON.stringify(v)); } catch (e) { /* 略過 */ } },
  tbPrefLoad() {
    const v = this.prefGet('tb'), t = this.tb; if (!v || typeof v !== 'object') return;
    const ok = new Set(this.TCOLS().map(c => c[0]));
    if (this.UNITS.some(u => u[0] === v.unit)) t.unit = v.unit;
    if (typeof v.all === 'boolean') t.all = v.all;
    if (typeof v.mask === 'boolean') t.mask = v.mask;
    if (Array.isArray(v.cols)) t.cols = new Set(v.cols.filter(k => ok.has(k)));
  },
  tbPrefSave() { const t = this.tb; this.prefSet('tb', { unit: t.unit, all: !!t.all, mask: !!t.mask, cols: [...t.cols] }); },

  /* ---- 地址解析（只做文字比對）---- */
  geoOf(p) {
    const raw = (p.addrs || [])[0];
    const o = { city: '', dist: '', road: '', circle: p.circle || '', li: (p.geo && p.geo.li) || '', none: raw ? '地址無法判讀' : '未填地址' };
    if (!raw) return o;
    const a = String(raw).replace(/^\s*\d{3,6}\s*/, '').replace(/\s+/g, '').replace(/臺/g, '台');
    const m = /^(.{2,3}[市縣])(.{1,3}?[區鄉鎮市])(.*)$/.exec(a); if (!m) return o;
    o.city = m[1]; o.dist = m[2]; o.none = '';
    const r = /^[^\d巷弄號之]{1,12}?(?:路|街|大道)(?:[一二三四五六七八九十\d]+段)?/.exec(m[3]);
    o.road = r ? r[0] : '（路名無法判讀）';
    return o;
  },
  /* path 欄位：none｜city／dist／circle／road（沒指定的欄位不限） */
  geoMatch(p, g) {
    const o = this.geoOf(p);
    if (g.none) return o.none === g.none;
    if (o.none) return false;
    return o.city === g.city && (g.dist == null || o.dist === g.dist) && (g.circle == null || (o.circle || '（未登錄）') === g.circle) && (g.li == null || (o.li || '（無里資料）') === g.li) && (g.road == null || o.road === g.road);
  },
  /* 建樹：{ label, n, path, kids[], ppl[] } */
  geoTree() {
    const G = this.geo, items = this.stItems(G.scope), D = Store.data;
    const key = G.scope + '|' + G.mode + '|' + D.log.length + '|' + Object.keys(D.persons).length;
    if (this._gt && this._gt.D === D && this._gt.key === key) return this._gt.t;
    const circ = G.mode === 'circle', vil = G.mode === 'village', root = new Map(), none = new Map();
    const node = (m, label, path) => m.get(label) || m.set(label, { label, path, n: 0, kids: new Map(), ppl: [] }).get(label);
    items.forEach(p => {
      const o = this.geoOf(p);
      if (o.none) { const n = node(none, o.none, { none: o.none }); n.n++; n.ppl.push(p); return; }
      let n = node(root, o.city, { city: o.city }); n.n++;
      n = node(n.kids, o.dist, { city: o.city, dist: o.dist }); n.n++;
      if (circ) { const c = o.circle || '（未登錄）'; n = node(n.kids, c, { city: o.city, dist: o.dist, circle: c }); n.n++; }
      if (vil) { const c = o.li || '（無里資料）'; n = node(n.kids, c, { city: o.city, dist: o.dist, li: c }); n.n++; }
      n = node(n.kids, o.road, { ...n.path, road: o.road }); n.n++; n.ppl.push(p);
    });
    const fin = m => [...m.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, 'zh-Hant')).map(x => (x.kids = fin(x.kids), x));
    const t = { cities: fin(root), none: fin(none), total: items.length }; this._gt = { D, key, t }; return t;
  },
  /* 同一條路上的人：依巷、門牌排序（只用文字裡的數字，沒有座標） */
  geoSortPpl(arr) {
    const k = p => { const a = String((p.addrs || [])[0] || '').replace(/\s+/g, ''), al = /(\d+)巷/.exec(a), no = /(\d+)(?:之\d+)?號/.exec(a); return [al ? +al[1] : -1, no ? +no[1] : 1e9]; };
    return arr.slice().sort((a, b) => { const x = k(a), y = k(b); return x[0] - y[0] || x[1] - y[1] || a.name.localeCompare(b.name, 'zh-Hant'); });
  },
  /* ---- 點位圖／熱力圖（共用）：純 SVG、無底圖、不連外；x＝經度（依緯度縮放）、y＝緯度，上北下南 ---- */
  /* pts：[{id, name, lat, lng, w?}]；回傳投影與比例，多張圖共用同一個範圍才能互相比較 */
  plotGeom(pts, W = 720, H = 440, M = 36) {
    const lat0 = pts.reduce((a, p) => a + p.lat, 0) / (pts.length || 1), kx = Math.cos(lat0 * Math.PI / 180);
    const xs = pts.map(p => p.lng * kx), ys = pts.map(p => p.lat);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const span = Math.max(x1 - x0, y1 - y0, 0.002), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, sc = (Math.min(W, H) - 2 * M) / span;
    return { W, H, M, kx, span, sc, X: v => W / 2 + (v - cx) * sc, Y: v => H / 2 - (v - cy) * sc, xmin: cx - W / 2 / sc, ymin: cy - H / 2 / sc };
  },
  plotScale(g) {
    const km = g.span * 111.32, nice = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100].filter(v => v <= km * 0.5).pop() || 0.1;
    return `<line x1="${g.M}" y1="${g.H - 14}" x2="${g.M + nice / 111.32 * g.sc}" y2="${g.H - 14}" stroke="#54606C" stroke-width="2"/><text x="${g.M}" y="${g.H - 20}" font-size="12" fill="#54606C">${nice} 公里</text><text x="${g.W - 22}" y="22" font-size="14" fill="#54606C">北↑</text>`;
  },
  dotSvg(pts, g, label = '點位圖') {
    const dots = pts.slice(0, 3000).map(p => `<circle data-p="${E(p.id)}" cx="${g.X(p.lng * g.kx).toFixed(1)}" cy="${g.Y(p.lat).toFixed(1)}" r="${Math.min(9, (pts.length > 400 ? 3 : 5) + ((p.w || 1) - 1) * 1.5).toFixed(1)}"><title>${E(p.name)}${p.w > 1 ? '（' + p.w + ' 筆）' : ''}</title></circle>`).join('');
    return `<svg viewBox="0 0 ${g.W} ${g.H}" role="img" aria-label="${E(label)}">${dots}${this.plotScale(g)}</svg>`;
  },
  /* 密度熱力圖：把點落在格子裡數人數，再做 3×3 平滑；顏色只用同一色相的深淺（越深越密），每張圖各自以最密處為最深 */
  heatSvg(pts, g, label = '熱力圖', N = 30) {
    const s = g.span / N, nx = Math.ceil((g.W / g.sc) / s) + 2, ny = Math.ceil((g.H / g.sc) / s) + 2, raw = new Float32Array(nx * ny);
    let top = 0;
    pts.forEach(p => { const i = Math.floor((p.lng * g.kx - g.xmin) / s), j = Math.floor((p.lat - g.ymin) / s); if (i >= 0 && j >= 0 && i < nx && j < ny) { const v = ++raw[j * nx + i]; if (v > top) top = v; } });
    const K = [[1, 2, 1], [2, 4, 2], [1, 2, 1]], sm = new Float32Array(nx * ny); let mx = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let v = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < nx && jj < ny) v += raw[jj * nx + ii] * K[b + 1][a + 1]; } v /= 16; sm[j * nx + i] = v; if (v > mx) mx = v; }
    let rects = '';
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const v = sm[j * nx + i]; if (!mx || v < mx * 0.04) continue;
      rects += `<rect x="${g.X(g.xmin + i * s).toFixed(1)}" y="${g.Y(g.ymin + (j + 1) * s).toFixed(1)}" width="${(s * g.sc + 0.5).toFixed(1)}" height="${(s * g.sc + 0.5).toFixed(1)}" fill="#1B5E8C" fill-opacity="${(0.1 + 0.85 * v / mx).toFixed(2)}"/>`;
    }
    return { top, svg: `<svg viewBox="0 0 ${g.W} ${g.H}" role="img" aria-label="${E(label)}"><rect x="0.5" y="0.5" width="${g.W - 1}" height="${g.H - 1}" fill="none" stroke="#D9DEE4"/>${rects}${this.plotScale(g)}</svg>` };
  },
  geoPage() {
    if (this.need()) return;
    const root = $('#plbody') || $('#main'), G = this.geo, t = this.geoTree(), max = Math.max(1, ...t.cities.map(c => c.n), ...t.none.map(c => c.n));
    if (!G._pl) { G._pl = 1; const v = this.prefGet('geo'); if (v) { if (this.GEO_SCOPES.some(s => s[0] === v.scope)) G.scope = v.scope; if (['road', 'circle', 'village'].includes(v.mode)) G.mode = v.mode; return this.geoPage(); } }
    const ids = [], row = (n, lv) => {
      const id = 'g' + ids.length; ids.push(n.path); const open = G.open.has(JSON.stringify(n.path)), leaf = !n.kids.length;
      let h = `<div class="gn" data-gi="${id}"><button type="button" class="tg" data-gt="${id}" title="${leaf ? '展開名單' : '展開'}">${open ? '▾' : '▸'}</button><span class="bl">${E(n.label)}</span><span class="bt"><i style="width:${Math.max(3, Math.round(100 * n.n / max))}%"></i></span><span class="bn">${n.n} 人</span><button type="button" class="ghost sm" data-gg="${id}" title="把最上方篩選設成這個範圍，並到人事物看">篩選並看人</button>${n.path.none ? '' : `<button type="button" class="ghost sm" data-gm="${id}" title="篩選這個範圍，並切到地圖">地圖</button>`}</div>`;
      if (open) {
        h += `<div class="gk">`;
        if (leaf) h += this.geoSortPpl(n.ppl).slice(0, 60).map(p => `<div class="gp"><a data-p="${E(p.id)}">${E(p.name)}</a><span class="muted">${this.pbLink((p.addrs || [])[0] || '')}</span></div>`).join('') + (n.ppl.length > 60 ? `<div class="gp muted">…另 ${n.ppl.length - 60} 人，請按「到人頁看」</div>` : '');
        else h += n.kids.map(k => row(k, lv + 1)).join('');
        h += `</div>`;
      }
      return h;
    };
    const kw = G.q.trim();
    root.innerHTML = `<div class="geo"><div class="bar"><label class="small">範圍 <select id="gsc">${this.GEO_SCOPES.map(([k, n]) => `<option value="${k}"${G.scope === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="small">分組 <select id="gmd"><option value="road"${G.mode === 'road' ? ' selected' : ''}>縣市 → 區 → 路名</option><option value="circle"${G.mode === 'circle' ? ' selected' : ''}>縣市 → 區 → 生活圈 → 路名</option><option value="village"${G.mode === 'village' ? ' selected' : ''}>縣市 → 區 → 里 → 路名（里來自座標資料）</option></select></label>
      <span class="muted small">共 ${t.total} 人（依第一筆地址）；已有精準座標 ${this.stItems(G.scope).filter(p => Model.geoOk(p)).length} 人</span><span class="grow"></span><button class="ghost sm" id="gall">全部展開到區</button><button class="ghost sm" id="gnone">全部收合</button></div>
      <p class="small muted">只在本機算筆數與排序，不查座標、不連外。生活圈請到人頁自己登錄；解析不出縣市區或路名的會單獨列出，不猜。按「篩選並看人」會把最上方的篩選設成這個範圍，底下各頁都跟著變。</p>
      <div class="card">${t.cities.map(c => row(c, 0)).join('') || '<span class="muted">沒有可解析的地址。</span>'}${t.none.length ? '<hr>' + t.none.map(c => row(c, 0)).join('') : ''}</div></div>`;
    const save = () => this.prefSet('geo', { scope: G.scope, mode: G.mode });
    $('#gsc').onchange = e => { G.scope = e.target.value; G.open.clear(); save(); this.geoPage(); };
    $('#gmd').onchange = e => { G.mode = e.target.value; G.open.clear(); save(); this.geoPage(); };
    $('#gall').onclick = () => { t.cities.forEach(c => { G.open.add(JSON.stringify(c.path)); c.kids.forEach(d => G.open.add(JSON.stringify(d.path))); }); this.geoPage(); };
    $('#gnone').onclick = () => { G.open.clear(); this.geoPage(); };
    root.querySelectorAll('[data-gt]').forEach(b => b.onclick = () => { const k = JSON.stringify(ids[+b.dataset.gt.slice(1)]); if (G.open.has(k)) G.open.delete(k); else G.open.add(k); this.geoPage(); });
    root.querySelectorAll('[data-gg]').forEach(b => b.onclick = () => { this.gf.loc = ids[+b.dataset.gg.slice(1)]; Object.assign(this.pq, { q: '', all: false, n: 200 }); this.pv = 'person'; Object.assign(this.pf, { city: '', band: '', evt: '', wide: false }); this.show('people'); });
    root.querySelectorAll('[data-gm]').forEach(b => b.onclick = () => { this.gf.loc = ids[+b.dataset.gm.slice(1)]; this.mp.view = G.scope; this.mp.sel = new Set(); this.mp.open = ''; this.mp.v = null; this.pl.mode = 'map'; this.show('place'); });
    root.querySelectorAll('a[data-p]').forEach(a => a.onclick = e => { e.preventDefault(); this.sel = a.dataset.p; this.show('people'); });
  },
});
