/* 全域篩選＋最上方的「範圍」列＋「人事物」的視圖切換與小統計。
 * 想法：先在最上層選好「看哪一群」（例如桃園區的要保人），底下的人事物、地點、統計、排程、表格全部吃同一組篩選，不各自獨立。
 * 篩選只存在這個分頁的記憶體，不寫進資料檔。
 * 語意（容易搞混的地方）：
 *  - 「人」的條件（搜尋、縣市／區、框選、性別年齡…）決定「範圍內的人」。
 *  - 「保單」的條件（狀態、險種、繳別…）先挑出保單；範圍內的人＝跟這些保單有關的人（要保人／被保險人／受益人）。
 *  - 有人的條件時，保單只算「要保人在範圍內」的；家庭只要「任一成員在範圍內」就算。 */
Object.assign(App, {
  gf: { q: '', loc: null, ids: null, idsLabel: '', pc: {}, lc: {} },
  pv: 'person',   // 人事物的視圖：person／family／policy

  gfSig() {
    const G = this.gf, D = Store.data;
    return [D.log.length, Object.keys(D.persons).length, Object.keys(D.policies).length, Object.keys(D.groups).length, G.q, JSON.stringify(G.loc), G.ids ? G.ids.size + '|' + G.idsLabel : '', JSON.stringify(G.pc), JSON.stringify(G.lc)].join('~');
  },
  gfActive() { const G = this.gf; return !!(G.q.trim() || G.loc || G.ids || Object.keys(G.pc).length || Object.keys(G.lc).length); },
  /* 算出範圍：{active, P（人的 id）, L（保單號碼）, F（家庭 id）}；沒有條件 → active:false */
  gfCompute() {
    const D = Store.data, G = this.gf; if (!D) return { active: false };
    const sig = this.gfSig(); if (this._gc && this._gc.D === D && this._gc.sig === sig) return this._gc.r;
    const done = r => { this._gc = { D, sig, r }; return r; };
    const pk = Object.keys(G.pc), lk = Object.keys(G.lc), kw = G.q.trim().toLowerCase(), personAct = !!(kw || G.loc || G.ids || pk.length), polAct = lk.length > 0;
    if (!personAct && !polAct) return done({ active: false });
    const pass = (ds, it) => ds.every(([d, l]) => { const v = d.f(it); return Array.isArray(v) ? v.includes(l) : v === l; });
    let P = null, L = null, F = null;
    if (personAct) {
      const dims = pk.length ? this.stDims('cust') : [], ds = pk.map(k => [dims.find(d => d.k === k), G.pc[k]]).filter(x => x[0]);
      let hit = null;
      if (kw) { hit = new Set(); Object.values(D.policies).forEach(o => { if (String(o.no).toLowerCase().includes(kw)) [o.holder, o.insured, ...(o.beneficiaries || [])].forEach(i => i && hit.add(i)); }); }
      P = new Set();
      Object.values(D.persons).forEach(p => {
        if (G.ids && !G.ids.has(p.id)) return;
        if (G.loc && !this.geoMatch(p, G.loc)) return;
        if (kw && !this.pkw(p).includes(kw) && !(hit && hit.has(p.id))) return;
        if (!pass(ds, p)) return;
        P.add(p.id);
      });
    }
    if (polAct || P) {
      const dims = polAct ? this.stDims('policy') : [], ds = lk.map(k => [dims.find(d => d.k === k), G.lc[k]]).filter(x => x[0]);
      L = new Set();
      Object.values(D.policies).forEach(o => { if (P && !P.has(o.holder)) return; if (!pass(ds, o)) return; L.add(o.no); });
      if (polAct) {
        const Q = new Set(); L.forEach(no => { const o = D.policies[no]; [o.holder, o.insured, ...(o.beneficiaries || [])].forEach(i => i && Q.add(i)); });
        P = P ? new Set([...P].filter(i => Q.has(i))) : Q;
      }
    }
    if (P) { F = new Set(); Object.values(D.groups).forEach(g => { if ((g.kind || '家庭') === '家庭' && g.members.some(m => P.has(m.id))) F.add(g.id); }); }
    return done({ active: true, P, L, F });
  },
  /* 套用全域篩選後的範圍內項目（統計、地點、表格…都從這裡取） */
  stItems(scope) {
    const items = this.stItemsRaw(scope), g = this.gfCompute(); if (!g.active) return items;
    if (scope === 'policy') return g.L ? items.filter(o => g.L.has(o.no)) : items;
    if (scope === 'family') return g.F ? items.filter(x => g.F.has(x.id)) : items;
    return g.P ? items.filter(p => g.P.has(p.id)) : items;
  },
  /* 給人事物各頁用：回傳 Set 或 null（沒有篩選） */
  gfSet(kind) { const g = this.gfCompute(); return !g.active ? null : kind === 'policy' ? g.L : kind === 'family' ? g.F : g.P; },

  gfIds(ids, label) { this.gf.ids = ids && ids.size ? ids : null; this.gf.idsLabel = label || ''; this.gfChanged(); },
  gfSetLoc(path) { this.gf.loc = path && Object.keys(path).length ? path : null; this.gfChanged(); },
  gfClear() { this.gf = { q: '', loc: null, ids: null, idsLabel: '', pc: {}, lc: {} }; this.gfChanged(true); },
  /* 篩選變了：更新最上方、再更新目前頁面（地圖頁只更新點，不重建地圖） */
  gfChanged(full) {
    if (!Store.data) return;
    this.gtopRender();
    if (this.tab === 'place' && this.pl.mode === 'map' && this._mpm && !full) this.mpRefresh(true); else this.render();
  },
  /* 輸入框打字時：不重建最上方（否則游標會跑掉），只更新摘要與頁面 */
  gfTyping() { this.gtopLight(); if (this.tab === 'place' && this.pl.mode === 'map' && this._mpm) this.mpRefresh(true); else this.renderBody(); },
  gfLocLabel(l) { return l ? [l.none, l.city, l.dist, l.circle, l.li, l.road].filter(Boolean).join(' ') : ''; },

  /* 縣市／區的選項（用全部的人算，不受目前篩選影響，選項才穩定） */
  gfPlaces() {
    const D = Store.data; if (this._gp && this._gp.D === D && this._gp.n === Object.keys(D.persons).length + '|' + D.log.length) return this._gp.m;
    const m = new Map(); Object.values(D.persons).forEach(p => { const g = this.geoOf(p); if (!g.city) return; const c = m.get(g.city) || m.set(g.city, { n: 0, d: new Map() }).get(g.city); c.n++; c.d.set(g.dist, (c.d.get(g.dist) || 0) + 1); });
    this._gp = { D, n: Object.keys(D.persons).length + '|' + D.log.length, m }; return m;
  },

  /* ---- 最上方的列 ---- */
  gtopRender() {
    const box = $('#gtop'); if (!box) return;
    if (!Store.data || !['people', 'place', 'stats', 'schedule', 'table'].includes(this.tab)) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    const G = this.gf, pl = this.gfPlaces(), cities = [...pl.entries()].sort((a, b) => b[1].n - a[1].n), city = G.loc && G.loc.city || '', dist = G.loc && G.loc.dist || '';
    const pd = this.stDims('cust'), ld = this.stDims('policy');
    const deeper = G.loc && (G.loc.none || G.loc.road || G.loc.circle || G.loc.li);
    const chips = [
      deeper ? `<span class="chip">地點：${E(this.gfLocLabel(G.loc))}<button type="button" class="ghost sm" data-gx="loc" title="移除">✕</button></span>` : '',
      G.ids ? `<span class="chip">範圍：${E(G.idsLabel || '指定的人')}（${G.ids.size} 位）<button type="button" class="ghost sm" data-gx="ids" title="移除">✕</button></span>` : '',
      ...Object.keys(G.pc).map(k => { const d = pd.find(x => x.k === k); return d ? `<span class="chip">${E(d.name.replace(/（.*?）/g, ''))}＝${E(G.pc[k])}<button type="button" class="ghost sm" data-gx="p:${E(k)}" title="移除">✕</button></span>` : ''; }),
      ...Object.keys(G.lc).map(k => { const d = ld.find(x => x.k === k); return d ? `<span class="chip">保單：${E(d.name.replace(/（.*?）/g, ''))}＝${E(G.lc[k])}<button type="button" class="ghost sm" data-gx="l:${E(k)}" title="移除">✕</button></span>` : ''; }),
    ].join('');
    const strip = ['people', 'place'].includes(this.tab);
    box.innerHTML = `<div class="gtbar"><b class="small">篩選</b><input id="gq" type="search" placeholder="搜尋 姓名／電話／地址／保單號碼" value="${E(G.q)}" size="22">
      <select id="gcity" title="縣市"><option value="">縣市不限</option>${cities.map(([c, v]) => `<option value="${E(c)}"${c === city ? ' selected' : ''}>${E(c)}（${v.n}）</option>`).join('')}</select>
      ${city && pl.get(city) ? `<select id="gdist" title="區"><option value="">區不限</option>${[...pl.get(city).d.entries()].sort((a, b) => b[1] - a[1]).map(([d, n]) => `<option value="${E(d)}"${d === dist ? ' selected' : ''}>${E(d)}（${n}）</option>`).join('')}</select>` : ''}
      <select id="gdim" title="加條件"><option value="">＋ 條件…</option><optgroup label="人">${pd.filter(d => !(d.k in G.pc)).map(d => `<option value="p:${E(d.k)}">${E(d.name.replace(/（.*?）/g, ''))}</option>`).join('')}</optgroup><optgroup label="保單">${ld.filter(d => !(d.k in G.lc)).map(d => `<option value="l:${E(d.k)}">${E(d.name.replace(/（.*?）/g, ''))}</option>`).join('')}</optgroup></select><select id="gval" hidden></select>
      ${chips}<button class="ghost sm" id="gclr"${this.gfActive() ? '' : ' hidden'}>清除全部</button><span class="muted small" id="gsum"></span></div>
      ${this.tab === 'people' ? `<div class="gtbar"><span class="seg">${[['person', '人'], ['family', '家庭'], ['policy', '保單']].map(([k, n]) => `<button class="${this.pv === k ? '' : 'ghost'}" data-pv="${k}">${n}</button>`).join('')}</span><span class="muted small">同一批資料的三種視圖，篩選共用</span></div>` : ''}
      ${strip ? '<div class="gtstrip" id="gstrip"></div>' : ''}`;
    this.gtopBind(box, pl);
    this.gtopLight(); if (this.badgeFam) this.badgeFam();
    if (this._fh) this._fh();
  },
  gtopBind(box, pl) {
    const G = this.gf;
    $('#gq', box).oninput = e => { G.q = e.target.value; this.gfTyping(); };
    $('#gcity', box).onchange = e => { G.loc = e.target.value ? { city: e.target.value } : null; this.gfChanged(); };
    const gd = $('#gdist', box); if (gd) gd.onchange = e => { G.loc = e.target.value ? { city: G.loc.city, dist: e.target.value } : { city: G.loc.city }; this.gfChanged(); };
    const gdim = $('#gdim', box), gval = $('#gval', box);
    gdim.onchange = () => {
      const [t, k] = [gdim.value.slice(0, 1), gdim.value.slice(2)], d = gdim.value && (t === 'p' ? this.stDims('cust') : this.stDims('policy')).find(x => x.k === k);
      if (!d) { gval.hidden = true; return; }
      gval.innerHTML = '<option value="">選擇值…</option>' + this.stLabels(d, this.stItemsRaw(t === 'p' ? 'cust' : 'policy')).map(([l, n]) => `<option value="${E(l)}">${E(l)}（${n}）</option>`).join('');
      gval.hidden = false; gval.focus();
    };
    gval.onchange = () => { if (!gval.value || !gdim.value) return; const t = gdim.value.slice(0, 1), k = gdim.value.slice(2); (t === 'p' ? G.pc : G.lc)[k] = gval.value; this.gfChanged(); };
    box.querySelectorAll('[data-gx]').forEach(b => b.onclick = () => {
      const x = b.dataset.gx;
      if (x === 'loc') G.loc = null; else if (x === 'ids') { G.ids = null; G.idsLabel = ''; } else if (x.startsWith('p:')) delete G.pc[x.slice(2)]; else delete G.lc[x.slice(2)];
      this.gfChanged();
    });
    const clr = $('#gclr', box); if (clr) clr.onclick = () => this.gfClear();
    box.querySelectorAll('[data-pv]').forEach(b => b.onclick = () => { this.pv = b.dataset.pv; this.render(); });
  },
  /* 摘要與小統計（資料修改時也只更新這裡） */
  gfStrip() {
    const cov = typeof Coverage !== 'undefined' && Coverage.ok(), pols = this.stItems('policy');
    const kinds = cov ? new Set(pols.flatMap(o => (o.items || []).map(i => Coverage.kindOf(i.name)))).size : null;
    return [['holder', '要保人', this.stItems('holder').length, '人'], ['insured', '被保險人', this.stItems('insured').length, '人'], ['bene', '受益人', this.stItems('bene').length, '人'],
      ['policy', '保單', pols.length, '張'], ['kind', '險種', kinds == null ? '—' : kinds, '種'], ['family', '家庭', this.stItems('family').length, '個']];
  },
  gtopLight() {
    const D = Store.data, sum = $('#gsum'); if (!D || !$('#gtop') || $('#gtop').hidden) return;
    if (sum) { const g = this.gfCompute(); sum.textContent = g.active ? `範圍內：${(g.P ? g.P.size : Object.keys(D.persons).length).toLocaleString()} 人（全部 ${Object.keys(D.persons).length.toLocaleString()} 人）· ${(g.L ? g.L.size : Object.keys(D.policies).length).toLocaleString()} 張保單 · ${(g.F ? g.F.size : this.stItemsRaw('family').length).toLocaleString()} 個家庭` : '沒有篩選（全部）'; }
    const st = $('#gstrip'); if (!st) return;
    st.innerHTML = this.gfStrip().map(([k, n, v, u]) => `<button type="button" class="gtile${k === 'kind' ? ' static' : ''}" data-gt="${k}" title="${k === 'kind' ? '' : '切換到這一項'}"><span class="muted small">${n}</span><b>${typeof v === 'number' ? v.toLocaleString() : v}</b><span class="muted small">${u}</span></button>`).join('');
    st.querySelectorAll('[data-gt]').forEach(b => b.onclick = () => {
      const k = b.dataset.gt; if (k === 'kind') return;
      if (this.tab === 'place') { this.mp.view = k === 'insured' || k === 'bene' || k === 'holder' || k === 'family' || k === 'policy' ? k : this.mp.view; this.mp.sel = new Set(); this.mp.open = ''; this.mp.kind = ''; this.render(); return; }
      if (k === 'policy' || k === 'family') this.pv = k; else { this.pv = 'person'; this.pq.role = k; this.pq.q = ''; this.pq.n = 200; }
      this.render();
    });
  },
  /* 人事物頁的「家庭」按鈕顯示待確認數 */
  badgeFam() {
    const b = document.querySelector('#gtop [data-pv=family]'); if (!b) return;
    const n = Store.data ? this.hmCands().length : 0;
    b.textContent = '家庭' + (n ? ` (${n})` : '');
  },

  /* ---- 人頁右側「地點」視角：他住哪、附近有哪些客戶 ---- */
  distKm(a, b) {
    const R = 6371, r = x => x * Math.PI / 180, dl = r(b.lat - a.lat), dg = r(b.lng - a.lng), h = Math.sin(dl / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dg / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  },
  pPlace(body, p) {
    const D = Store.data, g = this.geoOf(p), ex = Model.geoOk(p), pt = !ex && g.city ? this.distPt(g.city, g.dist) : null, me = ex ? p.geo : pt;
    const all = this.stItemsRaw('cust').filter(x => x.id !== p.id);
    const same = g.city ? all.filter(x => { const o = this.geoOf(x); return o.city === g.city && o.dist === g.dist; }) : [];
    const na = this.normAddr((p.addrs || [])[0]), sameAddr = na ? all.filter(x => this.normAddr((x.addrs || [])[0]) === na) : [];
    const near = ex ? all.filter(x => Model.geoOk(x)).map(x => ({ x, km: this.distKm(p.geo, x.geo) })).filter(o => o.km <= 3).sort((a, b) => a.km - b.km) : [];
    const loc = { city: g.city, dist: g.dist };
    body.innerHTML = `<div class="sectitle">${E(p.name)} 住哪、附近有誰</div>
      <div class="small">地址：${E((p.addrs || []).join('；') || '（未填）')}</div>
      <div class="small">位置：${ex ? `<span class="chip">精準座標 ${p.geo.lat.toFixed(5)}, ${p.geo.lng.toFixed(5)}${p.geo.src ? '（' + E(p.geo.src) + '）' : ''}</span>` : pt ? `<span class="chip gray">約略：${E(g.city + g.dist)} 行政區中心點</span> <span class="muted">（還沒有精準座標，可到地點頁「標位置」）</span>` : `<span class="chip warn">${E(g.none || '無法定位')}</span>`}${p.circle ? ` <span class="chip gray">生活圈 ${E(p.circle)}</span>` : ''}</div>
      <div class="stats" style="grid-template-columns:repeat(4,minmax(0,1fr));margin:10px 0"><div class="stat"><span class="muted small">同一區的其他客戶</span><span class="big">${same.length}</span></div><div class="stat"><span class="muted small">同一個地址</span><span class="big">${sameAddr.length}</span></div><div class="stat"><span class="muted small">3 公里內（有座標的）</span><span class="big">${ex ? near.length : '—'}</span></div><div class="stat"><span class="muted small">有座標的客戶</span><span class="big">${all.filter(x => Model.geoOk(x)).length}</span></div></div>
      <div class="bar small">${g.city ? `<button class="ghost sm" id="plf">把最上方篩選設成「${E(g.city + g.dist)}」</button><button class="ghost sm" id="plst">看這一區的統計</button>` : ''}<button class="ghost sm" id="plmap">到地點頁看地圖</button></div>
      ${me ? '<div id="plmapm" class="gm" style="height:300px"></div>' : '<p class="muted small">這個人沒有可用的地址，無法在地圖上定位。</p>'}
      ${(sameAddr.length || near.length) ? `<div class="sectitle" style="margin-top:10px">附近的客戶</div><div class="tablewrap"><table><thead><tr><th>姓名</th><th>地址</th><th>距離</th></tr></thead><tbody>${[...sameAddr.map(x => ({ x, km: 0, same: 1 })), ...near.filter(o => !sameAddr.includes(o.x))].slice(0, 15).map(o => `<tr><td><a href="#" data-p="${E(o.x.id)}">${E(o.x.name)}</a></td><td class="small">${E((o.x.addrs || [])[0] || '')}</td><td>${o.same ? '同址' : o.km < 1 ? Math.round(o.km * 1000) + ' 公尺' : o.km.toFixed(1) + ' 公里'}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <p class="muted small">約略位置是行政區中心點，不是住處；3 公里內只算「已有座標」的客戶。底圖與隱私說明見地點頁。</p>`;
    this.pLinks(body);
    const f = $('#plf'); if (f) f.onclick = () => this.gfSetLoc(loc);
    const st = $('#plst'); if (st) st.onclick = () => { this.gf.loc = loc; this.show('stats', true); };
    $('#plmap').onclick = () => { this.mp.view = 'cust'; this.mp.q = ''; this.mp.sel = new Set(); this.mp.open = ''; this.mp.v = null; this.pl.mode = 'map'; this.show('place'); };
    if (me) {
      const m = this.gmake($('#plmapm'), { onMarker: id => { if (id === p.id) return; this.sel = id; this.lens = 'place'; this.peopleList(); this.peopleRight(); } }, 'pl');
      const mk = near.slice(0, 80).map(o => ({ id: o.x.id, lat: o.x.geo.lat, lng: o.x.geo.lng, label: '', title: `${o.x.name}｜${(o.x.addrs || [])[0] || ''}` }));
      m.setMarkers([...mk, ex ? { id: p.id, lat: me.lat, lng: me.lng, label: '', title: `${p.name}（本人）` } : { id: p.id, lat: me.lat, lng: me.lng, bubble: 1, label: '本人', title: `${p.name}：${g.city}${g.dist}（約略位置）` }]);
      m.setSelected([p.id]); m.setView(me.lat, me.lng, ex ? 14 : 12);
      this.tileBind(body);
    }
  },
});
