/* 「地點」頁的「地圖」模式＋地圖共用函式。地圖元件 GeoMap 在 gmap.js（純 JS、無第三方程式庫）。
 * 以「地點」為觀點：同一個地址的人／保單／家庭合成一個點；沒有座標的人，依地址的縣市＋區，放在「行政區中心點」上（圓形氣泡，約略位置，不是精準地址）。
 * 視角：全客戶／要保人／被保險人／受益人／家庭（取戶長或第一位有位置的成員）／保單（以要保人的地址）／險種（保單依險種篩）。
 * 隱私：客戶座標、姓名、地址只在本頁運算，不會送出；底圖只向圖磚伺服器要「目前畫面的圖磚編號」（約略的看圖位置，加上你的網路位址），
 * 選「不載入底圖」就完全不連外，只看點位分布。
 * 行政區中心點資料（assets/data/districts.js）來自中華郵政公開資料的整理版，只用於約略位置。
 * 座標來源：人頁手填、本頁「標位置」（點地圖）、tools/geocode.py（本機補座標）。 */
Object.assign(App, {
  pl: { mode: 'map' },
  mp: { view: 'holder', kind: '', src: 'home', gone: false, approx: true, heat: false, hw: 'n', box: false, q: '', pick: '', sel: new Set(), open: '', v: null, nog: false },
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
    const m = new GeoMap(el, { tiles: this.tileKey(), ...opt }); m.tag = tag; m.hideMarks = this.us.nomark; this._gms.push(m); return m;
  },
  /* 從人頁的地址跳到地點頁地圖：以這個人為中心並選取他所在的點 */
  personToMap(id, tgt = '') {
    const p = Store.data.persons[id]; if (!p) return;
    const R = Store.idx.roles[id] || { holder: [], insured: [], bene: [] }, M = this.mp, g = this.geoOf({ addrs: [Model.placeAddr(p, tgt)], geo: null, circle: p.circle || '' }), eg = Model.placeGeo(p, tgt), ex = Model.geoValid(eg), pt = ex ? eg : g.city ? this.distPt(g.city, g.dist) : null;
    M.src = !tgt ? 'home' : tgt[0] === 'j' ? 'work' : 'other';
    M.view = (R.holder.length || !(R.insured.length || R.bene.length)) ? 'cust' : R.insured.length ? 'insured' : 'bene';
    Object.assign(M, { q: '', sel: new Set(), open: '', kind: '', v: pt ? { c: { lat: pt.lat, lng: pt.lng }, z: ex ? 17 : 13 } : null }); if (!ex) M.approx = true;
    this.pl.mode = 'map'; this.show('place');
    const hit = (((this._mps || {}).sites) || []).find(s => s.ids.has(id));
    if (hit) { M.open = hit.key; this.mpMarks(); this.mpSide(); }
    else this.toast('這個人不在目前的篩選範圍內（或無法定位），地圖上沒有他的點。', 6000);
  },
  gmKill() {
    this._gms.forEach(m => { if (m.tag === 'mp') this.mp.v = { c: m.c, z: m.z }; try { m.destroy(); } catch (e) { /* 略過 */ } });
    this._gms = [];
  },
  tileNote() { return '<details class="small muted"><summary>底圖與隱私說明</summary><p>底圖會向國土測繪中心（或你選的 OpenStreetMap）要圖磚，只送「目前畫面的圖磚編號」（約略的看圖位置）與你的網路位址；客戶座標、姓名、地址不會送出。選「不載入底圖」就完全不連外。沒有精準座標的人，會放在所在行政區的中心點（虛線標記），不是住處。</p></details>'; },
  /* 地圖與側欄的高度改由 CSS（固定視窗高度的 flex／grid）決定，不再用 JS 量 */
  fitH() { this._fh = null; },

  /* ---- 地點頁（地圖／清單樹 兩種顯示方式）---- */
  placePage() {
    if (this.need()) return;
    const P = this.pl;
    $('#main').innerHTML = `<div class="bar"><span class="seg">${[['map', '地圖'], ['tree', '清單樹（縣市→區→路）']].map(([k, n]) => `<button class="${P.mode === k ? '' : 'ghost'}" data-pm="${k}">${n}</button>`).join('')}</span><span class="muted small">最上方的篩選全站共用；在地圖框選或點一個點，可「設為篩選範圍」。</span></div><div id="plbody"></div>`;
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
      <label title="位置用誰的地址：主要地址、其他地址（第 2 筆起）、或任職資料裡的公司地址；家庭／保單／險種視角只看主要地址">位置 <select id="mpsrc"${['family', 'policy', 'kind'].includes(M.view) ? ' disabled' : ''}>${[['home', '主要住所'], ['other', '其他地址'], ['work', '公司']].map(([k, n]) => `<option value="${k}"${M.src === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label><label class="chk" title="地址現況標成「已搬離（全家都不在）」的預設不放進地圖"><input type="checkbox" id="mpgone"${M.gone ? ' checked' : ''}>含已搬離</label>
      ${M.view === 'policy' || M.view === 'kind' ? `<label>險種 <select id="mpk"><option value="">全部</option>${kinds.map(k => `<option${M.kind === k ? ' selected' : ''}>${E(k)}</option>`).join('')}</select></label>` : ''}
      <input id="mpq" type="search" placeholder="搜尋 姓名／地址" value="${E(M.q)}" size="12"></div>
      <div class="bar small">${this.tileSel()}<label class="chk"><input type="checkbox" id="mph"${M.heat ? ' checked' : ''}>熱力</label><label class="chk" title="熱力的深淺依什麼加權：人數／保單數／有效保額（只加總單位是萬或元的項目，粗估）／年繳保費（要保單資料有保費欄位才有）"><select id="mphw"${M.heat ? '' : ' disabled'}>${this.mpHW().map(([k, n]) => `<option value="${k}"${M.hw === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label><label class="chk" title="沒有座標的，用所在行政區的中心點表示（圓形氣泡）"><input type="checkbox" id="mpa"${M.approx ? ' checked' : ''}>約略位置（以區）</label><button class="ghost sm" id="mpb">${M.box ? '框選中…（點一下結束）' : '框選'}</button></div>
      <div id="mpside"></div></aside><div id="mpmap" class="gm"></div></div>`;
    const map = this.gmake($('#mpmap'), { onCluster: keys => { M.sel = new Set(keys); M.open = ''; this.mpMarks(); this.mpSide(); }, onMarker: id => { M.open = id; this.mpMarks(); this.mpSide(); }, onFit: () => map.fit(((this._mps || {}).sites || []).map(s => ({ lat: s.lat, lng: s.lng }))) }, 'mp');
    this._mpm = map; map.hideMarks = this.us.nomark; map.setHeat(M.heat); map.boxMode(M.box ? (ids, shift) => { M.sel = shift ? new Set([...M.sel, ...ids]) : new Set(ids); this.mpSide(); this.mpMarks(); } : null);
    this.fitH($('#mpmap'), $('.mpside'));
    this.tileBind(root);
    $('#mps').onchange = e => { M.view = e.target.value; M.sel = new Set(); M.open = ''; M.v = null; if (M.view !== 'policy' && M.view !== 'kind') M.kind = ''; this.mapPage(); };
    const k = $('#mpk'); if (k) k.onchange = e => { M.kind = e.target.value; this.mpRefresh(true); this.mapPageHdr(); };
    $('#mpq').oninput = e => { M.q = e.target.value; this.mpRefresh(); };
    $('#mpsrc').onchange = e => { M.src = e.target.value; M.sel = new Set(); M.open = ''; M.v = null; this.mapPage(); };
    $('#mpgone').onchange = e => { M.gone = e.target.checked; this.mpRefresh(true); };
    $('#mph').onchange = e => { M.heat = e.target.checked; $('#mphw').disabled = !M.heat; map.setHeat(M.heat); this.mpMarks(); };
    $('#mphw').onchange = e => { M.hw = e.target.value; this.mpMarks(); };
    $('#mpa').onchange = e => { M.approx = e.target.checked; this.mpRefresh(true); };
    $('#mpb').onclick = () => { M.box = !M.box; this.mapPage(); };
    this.mpMarks(!M.v); if (M.v) map.setView(M.v.c.lat, M.v.c.lng, M.v.z);
    this.mpSide();
  },
  mapPageHdr() { /* 預留：險種切換後側欄標題更新 */ },
  /* 座標明顯有問題的人：離登錄的行政區中心太遠（>25 公里）、不在台灣、或 TGOS 比對到的路名和登錄的不同 */
  geoSuspect(p) {
    const g = p.geo; if (!Model.geoOk(p)) return '';
    if (!(g.lat > 21.5 && g.lat < 25.6 && g.lng > 119 && g.lng < 122.2)) return '座標不在台灣範圍內';
    const o = this.geoOf(p), pt = o.city ? this.distPt(o.city, o.dist) : null;
    if (pt) { const d = this.distKm(g, pt); if (d > 25) return `座標離「${o.city}${o.dist}」中心約 ${Math.round(d)} 公里`; }
    if (g.match && o.road && !/無法判讀/.test(o.road)) {
      const rd = x => this.geoOf({ addrs: [x], geo: {} }).road.replace(/[一二三四五六七八九十\d]+段$/, '');
      const a = rd(g.match), b = o.road.replace(/[一二三四五六七八九十\d]+段$/, '');
      if (a && !/無法判讀/.test(a) && a !== b) return `比對到的路名「${a}」與登錄的「${b}」不同`;
    }
    return '';
  },
  mpMatch(e) {
    const kw = this.mp.q.trim().toLowerCase(); if (!kw) return true;
    return (e.name || '').toLowerCase().includes(kw) || ((e.p && e.p.addrs) || []).some(a => a.toLowerCase().includes(kw));
  },
  /* 熱力的加權方式；保費要資料裡真的有才列出 */
  mpHW() { return [['n', '人數／筆數'], ['pol', '保單數'], ['amt', '有效保額'], ...(this.hasPrem() ? [['prem', '年繳保費']] : [])]; },
  /* 一個項目相關的保單（有效的）：保單視角＝它自己；家庭＝成員名下；被保險人／受益人視角＝該身分的保單；其餘＝要保人名下 */
  mpPols(e, v = this.mp.view) {
    const D = Store.data, ix = Store.idx, cov = typeof Coverage !== 'undefined' && Coverage.ok();
    const nos = v === 'policy' || v === 'kind' ? [e.id] : e.ids.flatMap(i => { const r = (ix.roles[i] || {}); return v === 'insured' ? r.insured || [] : v === 'bene' ? r.bene || [] : r.holder || []; });
    return [...new Set(nos)].map(n => D.policies[n]).filter(o => o && (!cov || Coverage.inForce(o.status)));
  },
  mpWeight(e, v = this.mp.view) {
    const hw = this.mp.hw; if (hw === 'n') return 1;
    const ps = this.mpPols(e, v);
    return hw === 'pol' ? ps.length : ps.reduce((a, o) => { const m = this.polMoney(o); return a + (hw === 'amt' ? m.amt || 0 : m.prem || 0); }, 0);
  },
  mpFmt(v) { const hw = this.mp.hw; return hw === 'pol' ? v.toLocaleString() + ' 張' : hw === 'amt' ? (v >= 1e8 ? (v / 1e8).toFixed(1) + ' 億' : Math.round(v / 1e4).toLocaleString() + ' 萬') : hw === 'prem' ? (v >= 1e4 ? (v / 1e4).toFixed(1) + ' 萬/年' : Math.round(v).toLocaleString() + ' 元/年') : v.toLocaleString(); },
  /* 位置來源：home＝主要地址；other＝其他地址；work＝公司（每筆任職一個）。非「人」的視角（家庭／保單／險種）只看主要地址。
     其他地址、公司拆成假的人 {id,name,addrs:[地址],geo}，點位模型照用。地址現況「已搬離（全家）」預設不放進地圖（可勾「含已搬離」），改列在側欄。 */
  mpEntries() {
    const M = this.mp, base = this.siteEntries(M.view, M.kind).filter(e => this.mpMatch(e)), pv = !['family', 'policy', 'kind'].includes(M.view), src = pv ? M.src : 'home', gone = [], out = [];
    const lst = p => src === 'home' ? [{ tgt: '', a: (p.addrs || [])[0] || '' }] : src === 'other' ? (p.addrs || []).slice(1).map(a => ({ tgt: 'a:' + a, a })) : Model.jobsOf(p).map((j, i) => ({ tgt: 'j' + i, a: j.addr || '' })).filter(x => x.a);
    base.forEach(e => {
      const p = e.p; if (!p) { out.push(e); return; }
      const L = lst(p);
      if (!L.length) { return; }
      L.forEach(x => {
        const inf = (p.addrInfo || {})[x.a] || {}, st = x.tgt && x.tgt[0] === 'j' ? '' : inf.st || '';
        if (st === '離' && !M.gone) { gone.push({ e, p, a: x.a, note: inf.note || '' }); return; }
        const pseudo = src === 'home' ? p : { id: p.id, name: p.name, circle: p.circle, addrs: [x.a], geo: Model.placeGeo(p, x.tgt) || null };
        out.push({ ...e, p: pseudo, tgt: x.tgt, id: e.id + (src === 'home' ? '' : '#' + x.tgt),
          name: e.name + (st === '家人' ? '（本人已搬離，家人住' + (inf.note ? '：' + inf.note : '') + '）' : st === '離' ? '（已搬離）' : '') + (src === 'work' ? '（公司）' : '') });
      });
    });
    this._mpgone = gone; return out;
  },
  geoPut(id, tgt, g) { const p = Store.data.persons[id]; if (!p) return; const pt = Model.placeGeoPatch(p, tgt || '', g); if (pt) Store.set('persons', id, pt[0], pt[1]); },
  mpCompute() {
    const M = this.mp; if (!this.mpHW().some(x => x[0] === M.hw)) M.hw = 'n';
    const all = this.mpEntries();
    if (M.heat && M.hw !== 'n') all.forEach(e => { e.w = this.mpWeight(e); });
    const r = this.siteGroup(all, M.approx);
    r.all = all; return r;
  },
  mpPlace(s) { return s.key.slice(2); },
  mpMarks(fit) {
    const M = this.mp, map = this._mpm; if (!map) return;
    const R = this._mps = this.mpCompute(), unit = this.mpUnit(M.view);
    const markers = R.sites.map(s => {
      const ex = s.level === 'exact', names = s.entries.slice(0, 6).map(e => e.name).join('、') + (s.n > 6 ? '…' : '');
      return { id: s.key, lat: s.lat, lng: s.lng, n: s.n, w: M.heat && M.hw !== 'n' ? s.w : s.n, r: ex ? 24 : s.level === 'dist' ? 56 : 90, bubble: 0, label: s.n > 1 ? String(s.n) : '',
        title: ex ? `${(s.entries[0].p.addrs || [])[0] || ''}｜${s.n} ${unit}：${names}` : `${this.mpPlace(s)}（約略位置：行政區中心點）｜${s.n} ${unit}：${names}`, approx: !ex };
    });
    if (M.pend) markers.push({ id: '__pend', lat: M.pend.lat, lng: M.pend.lng, n: 1, w: 0, r: 1, label: '？', title: '暫定位置（按確定才會寫入）', cls: 'pend', stop: true });
    if (M.heat) { const mx = Math.max(0, ...markers.map(m => m.w || 0)), fmt = { n: v => v.toLocaleString() + ' ' + unit, pol: v => v.toLocaleString() + ' 張', amt: v => v >= 1e8 ? (v / 1e8).toFixed(1) + ' 億' : Math.round(v / 1e4).toLocaleString() + ' 萬', prem: v => v >= 1e4 ? (v / 1e4).toFixed(1) + ' 萬/年' : Math.round(v).toLocaleString() + ' 元/年' }[M.hw]; map.setHeatInfo({ what: this.mpHW().find(x => x[0] === M.hw)[1], hi: mx ? fmt(mx) : '' }); }
    map.setMarkers(markers);
    map.setSelected([...M.sel, ...(M.open ? [M.open] : [])]);
    if (fit) map.fit(R.sites.map(s => ({ lat: s.lat, lng: s.lng })));
  },
  /* 資料變動（標位置、人頁改座標）或條件改變時，只更新點與側欄，不重建地圖 */
  mpRefresh(fit) { if (this.tab !== 'place' || this.pl.mode !== 'map' || !this._mpm) return; this.mpMarks(!!fit); this.mpSide(); },
  mpLink(a, e) {
    e.preventDefault(); const [t, id] = [a.dataset.lk.split(':')[0], a.dataset.lk.slice(a.dataset.lk.indexOf(':') + 1)];
    if (t === 'p') { this.sel = id; this.pq.q = ''; this.pq.all = true; this.pdet = true; this.lens = 'overview'; this.pv = 'person'; this.show('people'); }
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
    const sseen = new Set(), sus = R.all.filter(e => e.p && !sseen.has(e.p.id + '|' + (e.tgt || '')) && sseen.add(e.p.id + '|' + (e.tgt || ''))).map(e => ({ p: e.p, tgt: e.tgt || '', why: this.geoSuspect(e.p) })).filter(x => x.why);
    const seen = new Set(), pplNo = noEx.filter(e => !seen.has(e.p.id + '|' + (e.tgt || '')) && seen.add(e.p.id + '|' + (e.tgt || ''))), goneL = this._mpgone || [];
    box.innerHTML = `<div class="small"><b>${S.length.toLocaleString()}</b> 個點，涵蓋 <b>${cover.toLocaleString()}</b> ${unit}；精準 ${ex.length}、約略（區）${ap.length}；無法定位 ${R.noloc.length.toLocaleString()} ${unit}</div>
      <div class="small muted">📍精準位置；圓圈＝只知道行政區，放在區中心（約略）。同址已合併。</div>
      ${top.length ? `<div class="mpst">${top.map(([k, n]) => { const [c, d] = k.split('|'); return `<div class="gn2"><a href="#" data-zd="${E(k)}" title="地圖移到這一區">${E(c + d)}</a><span class="bt"><i style="width:${Math.max(3, Math.round(100 * n / mx))}%"></i></span><span class="bn">${n}</span><button class="ghost sm" data-fd="${E(k)}" title="把最上方篩選設成這一區">篩選</button></div>`; }).join('')}${unk ? `<div class="small muted">未填／無法判讀地址：${unk}</div>` : ''}</div>` : ''}
      ${M.pick && D.persons[M.pick] ? `<div class="card small pickbox"><b>標位置：${E(D.persons[M.pick].name)}${M.pickT ? (M.pickT[0] === 'j' ? '（公司）' : '（其他地址）') : ''}</b><div>${E(Model.placeAddr(D.persons[M.pick], M.pickT) || '（沒有地址）')}</div>
        ${M.pend ? `<div class="muted">暫定點 ${M.pend.lat}, ${M.pend.lng}。確認落在上面這個地址的位置再按確定；不對就再點一次。</div><div class="bar" style="margin:6px 0 0"><button id="mpok">確定</button><button class="ghost" id="mpcx">取消</button></div>`
          : `<div class="muted">在地圖上點一下放暫定點，路名請對照上面的地址。${this.tileKey() === 'none' ? '<b>目前底圖是「不載入」，看不到路名，請先改成 NLSC 或 OSM。</b>' : ''}</div><div class="bar" style="margin:6px 0 0"><button class="ghost" id="mpcx">取消</button></div>`}</div>` : ''}
      ${cur ? `<div class="card small"><div><b>${cur.level === 'exact' ? ((a => a ? this.pbLink(a) : '（座標）')((cur.entries[0].p.addrs || [])[0])) : E(this.mpPlace(cur)) + '（約略位置）'}</b> <span class="muted">${cur.n} ${unit}</span></div>
        ${grp(cur).slice(0, 12).map(g => `<div class="gp2"><span class="muted">${E(g.addr)}</span>${g.es.length > 1 ? ` <span class="tag">${g.es.length} 同址</span>` : ''}<div>${g.es.slice(0, 10).map(link).join('、')}${g.es.length > 10 ? '…' : ''}${cur.level !== 'exact' ? g.es.slice(0, 10).map(e => ` <button class="ghost sm" data-pin="${E(e.p.id)}" data-tgt="${E(e.tgt || '')}">標位置</button>`).join('') : ''}</div></div>`).join('')}
        ${grp(cur).length > 12 ? `<div class="muted">…另 ${grp(cur).length - 12} 個地址</div>` : ''}${acts(cur.ids, cur.level === 'exact' ? ((cur.entries[0].p.addrs || [])[0] || '地點') : this.mpPlace(cur))}
        <div class="bar" style="margin:6px 0 0"><button class="ghost sm" id="mpx">關閉</button></div></div>` : ''}
      ${selS.length ? `<div class="card small"><b>框選了 ${selS.length} 個點、${selS.reduce((n, s) => n + s.n, 0)} ${unit}</b>${acts(new Set(selS.flatMap(s => [...s.ids])), '框選 ' + selS.length + ' 個點')}<div class="bar" style="margin:6px 0"><button class="ghost sm" id="mpclr">清除框選</button></div>${selS.slice(0, 20).map(s => `<div>${s.entries.slice(0, 4).map(link).join('、')}${s.n > 4 ? '…' : ''} <span class="muted">${E(s.level === 'exact' ? addrOf(s.entries[0]) : this.mpPlace(s))}</span></div>`).join('')}</div>` : ''}
      ${sus.length ? `<details class="card small" id="mpsus" open><summary><b>座標疑似有誤（${sus.length} 人）</b> <span class="muted">可重標或移除</span></summary>${sus.slice(0, 50).map(x => `<div class="gp2"><a href="#" data-lk="p:${E(x.p.id)}"><b>${E(x.p.name || x.p.id)}</b></a> <span class="muted">${E(x.why)}</span><div class="bar" style="margin:2px 0 0"><button class="ghost sm" data-zp="${E(x.p.id)}" data-tgt="${E(x.tgt)}">看位置</button><button class="ghost sm" data-pin="${E(x.p.id)}" data-tgt="${E(x.tgt)}">重標位置</button><button class="ghost sm" data-clr="${E(x.p.id)}" data-tgt="${E(x.tgt)}">移除座標</button></div></div>`).join('')}${sus.length > 50 ? `<div class="muted">…另 ${sus.length - 50} 人</div>` : ''}</details>` : ''}
      ${pplNo.length ? `<details class="card small"${M.nog ? ' open' : ''} id="mpnog"><summary><b>尚無精準座標（${pplNo.length.toLocaleString()} 人）</b> <span class="muted">點「標位置」後在地圖上點一下</span></summary>${pplNo.slice(0, 100).map(e => `<div class="bar" style="margin:3px 0"><a href="#" data-lk="p:${E(e.p.id)}"><b>${E(e.p.name || '(未填姓名)')}</b></a> <span class="muted grow" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${E(addrOf(e))}</span><button class="ghost sm" data-pin="${E(e.p.id)}" data-tgt="${E(e.tgt || '')}">標位置</button></div>`).join('')}${pplNo.length > 100 ? '<div class="muted">只列前 100 位，可用上方搜尋縮小</div>' : ''}</details>` : ''}
      ${goneL.length ? `<details class="card small" id="mpgonel"><summary><b>已搬離、待更新地址（${goneL.length}）</b> <span class="muted">不在地圖上；到人頁改地址或確認現況</span></summary>${goneL.slice(0, 80).map(g => `<div class="bar" style="margin:3px 0"><a href="#" data-lk="p:${E(g.p.id)}"><b>${E(g.e.name)}</b></a> <span class="muted grow" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${E(g.a)}${g.note ? '　→ ' + E(g.note) : ''}</span></div>`).join('')}${goneL.length > 80 ? '<div class="muted">只列前 80 位</div>' : ''}</details>` : ''}
      ${this.tileNote()}`;
    box.querySelectorAll('a[data-lk]').forEach(a => a.onclick = e => this.mpLink(a, e));
    box.querySelectorAll('[data-gfs]').forEach(b => b.onclick = () => { this.gfIds(new Set(b.dataset.ids.split('\n').filter(Boolean)), b.dataset.gfs); if (b.dataset.go) this.show(b.dataset.go, true); });
    box.querySelectorAll('[data-zd]').forEach(a => a.onclick = e => { e.preventDefault(); const [c, d] = a.dataset.zd.split('|'), pt = this.distPt(c, d); if (pt && this._mpm) this._mpm.setView(pt.lat, pt.lng, 13); });
    box.querySelectorAll('[data-fd]').forEach(b => b.onclick = () => { const [c, d] = b.dataset.fd.split('|'); this.gfSetLoc({ city: c, dist: d }); });
    const nog = $('#mpnog'); if (nog) nog.ontoggle = () => { M.nog = nog.open; };
    box.querySelectorAll('[data-pin]').forEach(b => b.onclick = () => this.mpPin(b.dataset.pin, b.dataset.tgt || ''));
    box.querySelectorAll('[data-clr]').forEach(b => b.onclick = () => { this.geoPut(b.dataset.clr, b.dataset.tgt || '', null); });   // 移除座標 → 立刻重算（Store 的 edit 事件會刷新地圖與側欄）
    box.querySelectorAll('[data-zp]').forEach(b => b.onclick = () => { const q = Store.data.persons[b.dataset.zp], g = q && Model.placeGeo(q, b.dataset.tgt || ''); if (Model.geoValid(g) && this._mpm) this._mpm.setView(g.lat, g.lng, 16); });
    const x = $('#mpx'); if (x) x.onclick = () => { M.open = ''; this.mpMarks(); this.mpSide(); };
    const cx = $('#mpcx'); if (cx) cx.onclick = () => this.mpPinEnd(false);
    const ok = $('#mpok'); if (ok) ok.onclick = () => this.mpPinEnd(true);
    const clr = $('#mpclr'); if (clr) clr.onclick = () => { M.sel = new Set(); this.mpMarks(); this.mpSide(); };
  },
  /* 標位置：先把地圖移到該人的行政區（若有）並放大到街道，點一下先放「暫定點」，看清楚路名再按「確定」；可重點、可取消。
     （底圖選「不載入」時看不到路名，無法對位，所以提醒先開底圖。） */
  mpPin(id, tgt = '') {
    const M = this.mp, p = Store.data.persons[id], map = this._mpm; if (!p || !map) return;
    M.pick = id; M.pickT = tgt; M.pend = null;
    const g = this.geoOf({ addrs: [Model.placeAddr(p, tgt)], geo: null, circle: p.circle || '' }), pt = g.city ? this.distPt(g.city, g.dist) : null; if (pt) map.setView(pt.lat, pt.lng, 16);
    map.pickMode(ll => { M.pend = { id, t: tgt, lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6) }; this.mpMarks(); this.mpSide(); });
    this.mpMarks(); this.mpSide();
  },
  mpPinEnd(ok) {
    const M = this.mp, map = this._mpm, pd = M.pend, p = pd && Store.data.persons[pd.id];
    if (map) map.pickMode(null);
    const id = M.pick; M.pick = ''; M.pend = null;
    if (ok && pd && p) this.geoPut(pd.id, pd.t || '', { lat: pd.lat, lng: pd.lng, li: (Model.placeGeo(p, pd.t || '') || {}).li || '', src: '手動' });
    else if (id) { this.mpMarks(); this.mpSide(); }
  },
});
