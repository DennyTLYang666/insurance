/* 「地點」頁的「地圖」模式＋地圖共用函式。地圖元件 GeoMap 在 gmap.js（純 JS、無第三方程式庫）。
 * 以「地點」為觀點：同一個地址的人／保單／家庭合成一個點；沒有座標的人，依地址的縣市＋區，放在「行政區中心點」上（圓形氣泡，約略位置，不是精準地址）。
 * 視角：全客戶／要保人／被保險人／受益人／家庭（取戶長或第一位有位置的成員）／保單（以要保人的地址）／險種（保單依險種篩）。
 * 隱私：客戶座標、姓名、地址只在本頁運算，不會送出；底圖只向圖磚伺服器要「目前畫面的圖磚編號」（約略的看圖位置，加上你的網路位址），
 * 選「不載入底圖」就完全不連外，只看點位分布。底圖是否可用於客戶資料畫面，法遵尚未確認。
 * 行政區中心點資料（assets/data/districts.js）來自中華郵政公開資料的整理版，只用於約略位置。
 * 座標來源：人頁手填、本頁「標位置」（點地圖）、tools/geocode.py（地址會送第三方，須法遵確認）。 */
Object.assign(App, {
  pl: { mode: 'map' },
  mp: { view: 'holder', kind: '', approx: true, heat: false, box: false, q: '', pick: '', sel: new Set(), open: '', v: null, nog: false },
  _gms: [],
  MP_VIEWS: [['cust', '全客戶'], ['holder', '要保人'], ['insured', '被保險人'], ['bene', '受益人'], ['family', '家庭'], ['policy', '保單（以要保人地址）'], ['kind', '險種（保單依險種）']],
  mpUnit(v) { return v === 'family' ? '個家庭' : (v === 'policy' || v === 'kind') ? '張保單' : '位'; },

  /* ---- 行政區中心點 ---- */
  distPt(city, dist) {
    const C = typeof DISTRICTS !== 'undefined' && DISTRICTS[city]; if (!C) return null;
    if (dist && C[dist]) return { lat: C[dist][0], lng: C[dist][1], level: 'dist' };
    const v = Object.values(C); if (!v.length) return null;
    return { lat: v.reduce((a, x) => a + x[0], 0) / v.length, lng: v.reduce((a, x) => a + x[1], 0) / v.length, level: 'city' };
  },

  /* ---- 共用：建立／清除地圖 ---- */
  tileKey() { const v = this.prefGet('tiles'); return v && GeoMap.TILES[v] ? v : 'nlsc'; },
  tileSel() {
    return `<label class="small" title="底圖只向圖磚伺服器要目前畫面的圖磚編號，不含客戶資料；選「不載入底圖」就完全不連外">底圖 <select data-tile>${Object.entries(GeoMap.TILES).map(([k, t]) => `<option value="${k}"${k === this.tileKey() ? ' selected' : ''}>${E(t.name)}</option>`).join('')}</select></label>`;
  },
  tileBind(root) {
    root.querySelectorAll('[data-tile]').forEach(s => s.onchange = () => { this.prefSet('tiles', s.value); this._gms.forEach(m => m.setTiles(s.value)); document.querySelectorAll('[data-tile]').forEach(x => { x.value = s.value; }); });
  },
  /* 同一個 tag 只留一張（重畫時舊的先收掉） */
  gmake(el, opt = {}, tag = '') {
    this._gms = this._gms.filter(m => { if (tag && m.tag === tag) { try { m.destroy(); } catch (e) { /* 略過 */ } return false; } return true; });
    const m = new GeoMap(el, { tiles: this.tileKey(), ...opt }); m.tag = tag; this._gms.push(m); return m;
  },
  gmKill() {
    this._gms.forEach(m => { if (m.tag === 'mp') this.mp.v = { c: m.c, z: m.z }; try { m.destroy(); } catch (e) { /* 略過 */ } });
    this._gms = [];
  },
  tileNote() { return '<details class="small muted"><summary>底圖與隱私說明</summary><p>底圖會向國土測繪中心（或你選的 OpenStreetMap）要圖磚，只送「目前畫面的圖磚編號」（約略的看圖位置）與你的網路位址；客戶座標、姓名、地址不會送出。選「不載入底圖」就完全不連外。底圖的使用法遵尚未確認。圓形氣泡是依行政區中心點放的約略位置，不是客戶的實際住處。</p></details>'; },
  /* 讓地圖（與側欄）高度剛好填滿畫面剩下的空間，不留白 */
  fitH(el, side, min = 360) {
    if (!el) { this._fh = null; return; }
    const f = () => { if (!el.isConnected) return; const h = Math.max(min, Math.round(window.innerHeight - el.getBoundingClientRect().top - 16)); el.style.height = h + 'px'; if (side) side.style.maxHeight = h + 'px'; };
    this._fh = f; f();
  },

  /* ---- 地點頁（地圖／清單樹 兩種顯示方式）---- */
  placePage() {
    if (this.need()) return;
    const P = this.pl;
    $('#main').innerHTML = `<div class="bar"><span class="seg">${[['map', '地圖'], ['tree', '清單樹（縣市→區→路）']].map(([k, n]) => `<button class="${P.mode === k ? '' : 'ghost'}" data-pm="${k}">${n}</button>`).join('')}</span><span class="muted small">以「地點」為觀點。最上方的篩選會套用到所有頁面；在這裡選一塊地方，也能設成篩選，再到人事物、統計、排程看。</span></div><div id="plbody"></div>`;
    $('#main').querySelectorAll('[data-pm]').forEach(b => b.onclick = () => { P.mode = b.dataset.pm; this.render(); });
    if (P.mode === 'tree') this.geoPage(); else this.mapPage();
  },

  /* ---- 站點：把項目依「同一個地址」合在一起 ---- */
  /* 各視角的項目：{id, p（決定位置的人）, ids（相關的人，供篩選）, name, link} */
  siteEntries(view, kind, items) {
    const D = Store.data, cov = typeof Coverage !== 'undefined' && Coverage.ok(), out = [];
    if (view === 'family') {
      (items || this.stItems('family')).forEach(g => {
        const order = [g.members.find(m => m.role === '戶長'), ...g.members].map(m => m && D.persons[m.id]).filter(Boolean);
        const p = order.find(x => Model.geoOk(x)) || order.find(x => (x.addrs || []).length) || order[0];
        out.push({ id: g.id, p, ids: g.members.map(m => m.id), name: g.name, link: 'g:' + g.id });
      });
    } else if (view === 'policy' || view === 'kind') {
      (items || this.stItems('policy')).forEach(o => {
        if (kind && !(cov && (o.items || []).some(i => Coverage.kindOf(i.name) === kind))) return;
        const h = D.persons[o.holder];
        out.push({ id: o.no, p: h, ids: [o.holder], name: `${o.no}（${h ? h.name : ''}）`, link: 'pol:' + o.no, kinds: cov ? [...new Set((o.items || []).map(i => Coverage.kindOf(i.name)))] : [] });
      });
    } else (items || this.stItems(view)).forEach(p => out.push({ id: p.id, p, ids: [p.id], name: p.name || '(未填姓名)', link: 'p:' + p.id }));
    return out;
  },
  /* approx＝沒座標的，放到行政區中心點；回傳 {sites, noloc}。同一個（正規化後的）地址一定在同一個點上 */
  siteGroup(entries, approx = true) {
    const m = new Map(), noloc = [], rest = [];
    const put = (key, lat, lng, level, e) => { let s = m.get(key); if (!s) m.set(key, s = { key, lat, lng, level, n: 0, w: 0, entries: [], ids: new Set() }); s.n++; s.w += e.w || 1; s.entries.push(e); e.ids.forEach(i => s.ids.add(i)); };
    entries.forEach(e => {
      const p = e.p; if (!p) { noloc.push(e); return; }
      if (Model.geoOk(p)) { const na = this.normAddr((p.addrs || [])[0]); put(na ? 'a:' + na : 'g:' + p.geo.lat.toFixed(5) + ',' + p.geo.lng.toFixed(5), p.geo.lat, p.geo.lng, 'exact', e); } else rest.push(e);
    });
    rest.forEach(e => {
      const p = e.p, na = this.normAddr((p.addrs || [])[0]);
      if (na && m.has('a:' + na)) { const s = m.get('a:' + na); s.n++; s.w += e.w || 1; s.entries.push(e); e.ids.forEach(i => s.ids.add(i)); return; }   // 同一個地址，別人已有座標 → 一起放在那個點
      const g = this.geoOf(p), pt = approx && g.city ? this.distPt(g.city, g.dist) : null;
      if (!pt) { noloc.push(e); return; }
      put((pt.level === 'dist' ? 'd:' : 'c:') + g.city + (pt.level === 'dist' ? g.dist : ''), pt.lat, pt.lng, pt.level, e);
    });
    return { sites: [...m.values()], noloc };
  },

  /* ---- 地圖模式 ---- */
  mapPage() {
    if (this.need()) return;
    const M = this.mp, root = $('#plbody') || $('#main'), cov = typeof Coverage !== 'undefined' && Coverage.ok();
    const kinds = cov ? this.polOpts().kinds : [];
    root.innerHTML = `<div class="mpwrap"><aside class="mpside card"><div class="bar small"><label>視角 <select id="mps">${this.MP_VIEWS.map(([k, n]) => `<option value="${k}"${M.view === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      ${M.view === 'policy' || M.view === 'kind' ? `<label>險種 <select id="mpk"><option value="">全部</option>${kinds.map(k => `<option${M.kind === k ? ' selected' : ''}>${E(k)}</option>`).join('')}</select></label>` : ''}
      <input id="mpq" type="search" placeholder="搜尋 姓名／地址" value="${E(M.q)}" size="12"></div>
      <div class="bar small">${this.tileSel()}<label class="chk"><input type="checkbox" id="mph"${M.heat ? ' checked' : ''}>熱力</label><label class="chk" title="沒有座標的，用所在行政區的中心點表示（圓形氣泡）"><input type="checkbox" id="mpa"${M.approx ? ' checked' : ''}>約略位置（以區）</label><button class="ghost sm" id="mpb">${M.box ? '框選中…（點一下結束）' : '框選'}</button></div>
      <div id="mpside"></div></aside><div id="mpmap" class="gm"></div></div>`;
    const map = this.gmake($('#mpmap'), { onMarker: id => { M.open = id; this.mpMarks(); this.mpSide(); }, onFit: () => map.fit(((this._mps || {}).sites || []).map(s => ({ lat: s.lat, lng: s.lng }))) }, 'mp');
    this._mpm = map; map.setHeat(M.heat); map.boxMode(M.box ? (ids, shift) => { M.sel = shift ? new Set([...M.sel, ...ids]) : new Set(ids); this.mpSide(); this.mpMarks(); } : null);
    this.fitH($('#mpmap'), $('.mpside'));
    this.tileBind(root);
    $('#mps').onchange = e => { M.view = e.target.value; M.sel = new Set(); M.open = ''; M.v = null; if (M.view !== 'policy' && M.view !== 'kind') M.kind = ''; this.mapPage(); };
    const k = $('#mpk'); if (k) k.onchange = e => { M.kind = e.target.value; this.mpRefresh(true); this.mapPageHdr(); };
    $('#mpq').oninput = e => { M.q = e.target.value; this.mpRefresh(); };
    $('#mph').onchange = e => { M.heat = e.target.checked; map.setHeat(M.heat); };
    $('#mpa').onchange = e => { M.approx = e.target.checked; this.mpRefresh(true); };
    $('#mpb').onclick = () => { M.box = !M.box; this.mapPage(); };
    this.mpMarks(!M.v); if (M.v) map.setView(M.v.c.lat, M.v.c.lng, M.v.z);
    this.mpSide();
  },
  mapPageHdr() { /* 預留：險種切換後側欄標題更新 */ },
  mpMatch(e) {
    const kw = this.mp.q.trim().toLowerCase(); if (!kw) return true;
    return (e.name || '').toLowerCase().includes(kw) || ((e.p && e.p.addrs) || []).some(a => a.toLowerCase().includes(kw));
  },
  mpCompute() {
    const M = this.mp, all = this.siteEntries(M.view, M.kind).filter(e => this.mpMatch(e)), r = this.siteGroup(all, M.approx);
    r.all = all; return r;
  },
  mpPlace(s) { return s.key.slice(2); },
  mpMarks(fit) {
    const M = this.mp, map = this._mpm; if (!map) return;
    const R = this._mps = this.mpCompute(), unit = this.mpUnit(M.view);
    const markers = R.sites.map(s => {
      const ex = s.level === 'exact', names = s.entries.slice(0, 6).map(e => e.name).join('、') + (s.n > 6 ? '…' : '');
      return { id: s.key, lat: s.lat, lng: s.lng, n: s.n, w: s.n, r: ex ? 34 : s.level === 'dist' ? 64 : 96, bubble: ex ? 0 : s.n, label: (!ex || s.n > 1) ? String(s.n) : '',
        title: ex ? `${(s.entries[0].p.addrs || [])[0] || ''}｜${s.n} ${unit}：${names}` : `${this.mpPlace(s)}（約略位置：行政區中心點）｜${s.n} ${unit}：${names}`, approx: false };
    });
    map.setMarkers(markers);
    map.setSelected([...M.sel, ...(M.open ? [M.open] : [])]);
    if (fit) map.fit(R.sites.map(s => ({ lat: s.lat, lng: s.lng })));
  },
  /* 資料變動（標位置、人頁改座標）或條件改變時，只更新點與側欄，不重建地圖 */
  mpRefresh(fit) { if (this.tab !== 'place' || this.pl.mode !== 'map' || !this._mpm) return; this.mpMarks(!!fit); this.mpSide(); },
  mpLink(a, e) {
    e.preventDefault(); const [t, id] = [a.dataset.lk.split(':')[0], a.dataset.lk.slice(a.dataset.lk.indexOf(':') + 1)];
    if (t === 'p') { this.sel = id; this.pq.q = ''; this.pq.role = 'all'; this.lens = 'overview'; this.show('people'); }
    else if (t === 'g') { this.hm.view = 'group'; this.hm.sel = id; this.show('family'); }
    else { this.lq.q = id; this.show('policies'); }
  },
  mpSide() {
    const M = this.mp, D = Store.data, box = $('#mpside'); if (!box) return;
    const R = this._mps || (this._mps = this.mpCompute()), unit = this.mpUnit(M.view), S = R.sites;
    const ex = S.filter(s => s.level === 'exact'), ap = S.filter(s => s.level !== 'exact'), cover = S.reduce((n, s) => n + s.n, 0);
    const link = e => `<a href="#" data-lk="${E(e.link)}">${E(e.name)}</a>`;
    const addrOf = e => (e.p && (e.p.addrs || [])[0]) || '（未填地址）';
    /* 小統計：依行政區的數量 */
    const byD = new Map(); R.all.forEach(e => { const g = e.p ? this.geoOf(e.p) : null, k = g && g.city ? g.city + '|' + g.dist : ''; byD.set(k, (byD.get(k) || 0) + 1); });
    const top = [...byD.entries()].filter(x => x[0]).sort((a, b) => b[1] - a[1]).slice(0, 8), mx = Math.max(1, ...top.map(x => x[1])), unk = byD.get('') || 0;
    /* 被點的點／框選的點 */
    const cur = M.open && S.find(s => s.key === M.open), selS = S.filter(s => M.sel.has(s.key));
    const grp = s => { const g = new Map(); s.entries.forEach(e => { const k = this.normAddr((e.p.addrs || [])[0]) || addrOf(e); (g.get(k) || g.set(k, { addr: addrOf(e), es: [] }).get(k)).es.push(e); }); return [...g.values()].sort((a, b) => b.es.length - a.es.length); };
    const acts = (ids, lab) => `<div class="bar" style="margin:6px 0 0"><button class="ghost sm" data-gfs="${E(lab)}" data-ids="${E([...ids].join('\n'))}" title="把這些人設成最上方的篩選範圍">設為篩選範圍</button><button class="ghost sm" data-gfs="${E(lab)}" data-ids="${E([...ids].join('\n'))}" data-go="people">→人事物</button><button class="ghost sm" data-gfs="${E(lab)}" data-ids="${E([...ids].join('\n'))}" data-go="stats">→統計</button><button class="ghost sm" data-gfs="${E(lab)}" data-ids="${E([...ids].join('\n'))}" data-go="schedule">→排程</button></div>`;
    const noEx = R.all.filter(e => e.p && !Model.geoOk(e.p));
    const seen = new Set(), pplNo = noEx.filter(e => !seen.has(e.p.id) && seen.add(e.p.id));
    box.innerHTML = `<div class="small"><b>${S.length.toLocaleString()}</b> 個點，涵蓋 <b>${cover.toLocaleString()}</b> ${unit}；精準 ${ex.length}、約略（區）${ap.length}；無法定位 ${R.noloc.length.toLocaleString()} ${unit}</div>
      <div class="small muted">📍＝依地址／座標；圓形氣泡＝以行政區中心點表示的約略位置。同一個地址已合在一起。</div>
      ${top.length ? `<div class="mpst">${top.map(([k, n]) => { const [c, d] = k.split('|'); return `<div class="gn2"><a href="#" data-zd="${E(k)}" title="地圖移到這一區">${E(c + d)}</a><span class="bt"><i style="width:${Math.max(3, Math.round(100 * n / mx))}%"></i></span><span class="bn">${n}</span><button class="ghost sm" data-fd="${E(k)}" title="把最上方篩選設成這一區">篩選</button></div>`; }).join('')}${unk ? `<div class="small muted">未填／無法判讀地址：${unk}</div>` : ''}</div>` : ''}
      ${M.pick && D.persons[M.pick] ? `<div class="card small" style="background:#FFF1DC">請在地圖上點「${E(D.persons[M.pick].name)}」的位置<button class="ghost sm" id="mpcx" style="margin-left:8px">取消</button></div>` : ''}
      ${cur ? `<div class="card small"><div><b>${cur.level === 'exact' ? E((cur.entries[0].p.addrs || [])[0] || '（座標）') : E(this.mpPlace(cur)) + '（約略位置）'}</b> <span class="muted">${cur.n} ${unit}</span></div>
        ${grp(cur).slice(0, 12).map(g => `<div class="gp2"><span class="muted">${E(g.addr)}</span>${g.es.length > 1 ? ` <span class="tag">${g.es.length} 同址</span>` : ''}<div>${g.es.slice(0, 10).map(link).join('、')}${g.es.length > 10 ? '…' : ''}${cur.level !== 'exact' ? g.es.slice(0, 10).map(e => ` <button class="ghost sm" data-pin="${E(e.p.id)}">標位置</button>`).join('') : ''}</div></div>`).join('')}
        ${grp(cur).length > 12 ? `<div class="muted">…另 ${grp(cur).length - 12} 個地址</div>` : ''}${acts(cur.ids, cur.level === 'exact' ? ((cur.entries[0].p.addrs || [])[0] || '地點') : this.mpPlace(cur))}
        <div class="bar" style="margin:6px 0 0"><button class="ghost sm" id="mpx">關閉</button></div></div>` : ''}
      ${selS.length ? `<div class="card small"><b>框選了 ${selS.length} 個點、${selS.reduce((n, s) => n + s.n, 0)} ${unit}</b>${acts(new Set(selS.flatMap(s => [...s.ids])), '框選 ' + selS.length + ' 個點')}<div class="bar" style="margin:6px 0"><button class="ghost sm" id="mpclr">清除框選</button></div>${selS.slice(0, 20).map(s => `<div>${s.entries.slice(0, 4).map(link).join('、')}${s.n > 4 ? '…' : ''} <span class="muted">${E(s.level === 'exact' ? addrOf(s.entries[0]) : this.mpPlace(s))}</span></div>`).join('')}</div>` : ''}
      <details class="card small"${M.nog ? ' open' : ''} id="mpnog"><summary><b>尚無精準座標（${pplNo.length.toLocaleString()} 人）</b> <span class="muted">點「標位置」後在地圖上點一下</span></summary>${pplNo.slice(0, 100).map(e => `<div class="bar" style="margin:3px 0"><a href="#" data-lk="p:${E(e.p.id)}"><b>${E(e.p.name || '(未填姓名)')}</b></a> <span class="muted grow" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${E(addrOf(e))}</span><button class="ghost sm" data-pin="${E(e.p.id)}">標位置</button></div>`).join('')}${pplNo.length > 100 ? '<div class="muted">只列前 100 位，可用上方搜尋縮小</div>' : ''}</details>
      ${this.tileNote()}`;
    box.querySelectorAll('a[data-lk]').forEach(a => a.onclick = e => this.mpLink(a, e));
    box.querySelectorAll('[data-gfs]').forEach(b => b.onclick = () => { this.gfIds(new Set(b.dataset.ids.split('\n').filter(Boolean)), b.dataset.gfs); if (b.dataset.go) this.show(b.dataset.go, true); });
    box.querySelectorAll('[data-zd]').forEach(a => a.onclick = e => { e.preventDefault(); const [c, d] = a.dataset.zd.split('|'), pt = this.distPt(c, d); if (pt && this._mpm) this._mpm.setView(pt.lat, pt.lng, 13); });
    box.querySelectorAll('[data-fd]').forEach(b => b.onclick = () => { const [c, d] = b.dataset.fd.split('|'); this.gfSetLoc({ city: c, dist: d }); });
    const nog = $('#mpnog'); if (nog) nog.ontoggle = () => { M.nog = nog.open; };
    box.querySelectorAll('[data-pin]').forEach(b => b.onclick = () => this.mpPin(b.dataset.pin));
    const x = $('#mpx'); if (x) x.onclick = () => { M.open = ''; this.mpMarks(); this.mpSide(); };
    const cx = $('#mpcx'); if (cx) cx.onclick = () => { M.pick = ''; this._mpm.pickMode(null); this.mpSide(); };
    const clr = $('#mpclr'); if (clr) clr.onclick = () => { M.sel = new Set(); this.mpMarks(); this.mpSide(); };
  },
  /* 標位置：先把地圖移到該人的行政區（若有），再等使用者點一下 */
  mpPin(id) {
    const M = this.mp, p = Store.data.persons[id], map = this._mpm; if (!p || !map) return;
    M.pick = id;
    const g = this.geoOf(p), pt = g.city ? this.distPt(g.city, g.dist) : null; if (pt) map.setView(pt.lat, pt.lng, 15);
    map.pickMode(ll => {
      map.pickMode(null); M.pick = '';
      Store.set('persons', id, 'geo', { lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6), li: (p.geo && p.geo.li) || '', src: '手動' });
    });
    this.mpSide();
  },
});
