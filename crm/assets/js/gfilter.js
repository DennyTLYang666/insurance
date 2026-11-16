/* 全域篩選＋最上方的「範圍」列＋「人事物」的視圖切換與小統計。
 * 想法：先在最上層選好「看哪一群」（例如桃園區、不是壽險的客戶），底下的人事物、地點、統計、排程、表格全部吃同一組篩選，不各自獨立。
 * 篩選只存在這個分頁的記憶體，不寫進資料檔。
 * 每個條件可選「是」（符合其中任一個值）或「不是」（排除這些值）。
 * 語意（容易搞混的地方）：
 *  - 「人」的條件（搜尋、縣市／區、框選、性別年齡…）決定「範圍內的人」。
 *  - 「保單」的條件（狀態、險種、繳別…）先挑出保單；範圍內的人＝跟這些保單有關的人（要保人／被保險人／受益人）。
 *  - 有人的條件時，保單只算「要保人在範圍內」的；家庭只要「任一成員在範圍內」就算。 */
Object.assign(App, {
  gf: { q: '', loc: null, ids: null, idsLabel: '', idv: 0, pc: {}, lc: {} },
  pv: 'person',   // 人事物的視圖：person／family／policy
  gd: { t: 'p', k: '' },   // 篩選面板正在編輯哪一項
  gopen: false,
  /* 顯示設定（存在這台電腦的瀏覽器，不含客戶資料） */
  us: { strip: true, tag: 'short', pct: true, nomark: true },
  usLoad() { const v = this.prefGet('ui'); if (v && typeof v === 'object') { ['strip', 'pct', 'nomark'].forEach(k => { if (typeof v[k] === 'boolean') this.us[k] = v[k]; }); if (['off', 'short', 'long'].includes(v.tag)) this.us.tag = v.tag; } },
  usSave() { this.prefSet('ui', { ...this.us }); },

  gfSig() {
    const G = this.gf, D = Store.data;
    return [D.log.length, Object.keys(D.persons).length, Object.keys(D.policies).length, Object.keys(D.groups).length, G.q, JSON.stringify(G.loc), G.ids ? G.ids.size + '|' + G.idsLabel + '|' + G.idv : '', JSON.stringify(G.pc), JSON.stringify(G.lc)].join('~');
  },
  gfActive() { const G = this.gf; return !!(G.q.trim() || G.loc || G.ids || Object.keys(G.pc).length || Object.keys(G.lc).length); },
  /* 條件的統一寫法：{v:[值…], not:是否排除}；舊的字串寫法也接受 */
  gcond(c) { return typeof c === 'string' ? { v: [c], not: false } : c; },
  gcPass(ds, it) {
    return ds.every(([d, c]) => {
      const v = d.f(it), a = v == null || v === '' ? [] : Array.isArray(v) ? v : [v], hit = a.some(x => c.v.includes(x));
      return c.not ? !hit : hit;
    });
  },
  /* 算出範圍：{active, P（人的 id）, L（保單號碼）, F（家庭 id）}；沒有條件 → active:false */
  gfCompute() {
    const D = Store.data, G = this.gf; if (!D) return { active: false };
    const sig = this.gfSig(); if (this._gc && this._gc.D === D && this._gc.sig === sig) return this._gc.r;
    const done = r => { this._gc = { D, sig, r }; return r; };
    const pk = Object.keys(G.pc), lk = Object.keys(G.lc), kw = G.q.trim().toLowerCase(), personAct = !!(kw || G.loc || G.ids || pk.length), polAct = lk.length > 0;
    if (!personAct && !polAct) return done({ active: false });
    let P = null, L = null, F = null;
    if (personAct) {
      const dims = pk.length ? this.stDims('gp') : [], ds = pk.map(k => [dims.find(d => d.k === k), this.gcond(G.pc[k])]).filter(x => x[0]);
      let hit = null;
      if (kw) { hit = new Set(); Object.values(D.policies).forEach(o => { if (String(o.no).toLowerCase().includes(kw)) [o.holder, o.insured, ...(o.beneficiaries || [])].forEach(i => i && hit.add(i)); }); }
      P = new Set();
      Object.values(D.persons).forEach(p => {
        if (G.ids && !G.ids.has(p.id)) return;
        if (G.loc && !this.geoMatch(p, G.loc)) return;
        if (kw && !this.pkw(p).includes(kw) && !(hit && hit.has(p.id))) return;
        if (!this.gcPass(ds, p)) return;
        P.add(p.id);
      });
    }
    if (polAct || P) {
      const dims = polAct ? this.stDims('policy') : [], ds = lk.map(k => [dims.find(d => d.k === k), this.gcond(G.lc[k])]).filter(x => x[0]);
      L = new Set();
      Object.values(D.policies).forEach(o => { if (P && !P.has(o.holder)) return; if (!this.gcPass(ds, o)) return; L.add(o.no); });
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

  gfIds(ids, label) { const G = this.gf; G.ids = ids && ids.size ? ids : null; G.idsLabel = label || ''; G.idv = (G.idv || 0) + 1; this.gfChanged(); },
  gfSetLoc(path) { this.gf.loc = path && Object.keys(path).length ? path : null; if (this.gf.loc) { this.gf.ids = null; this.gf.idsLabel = ''; } this.gfChanged(); },
  gfClear() { this.gf = { q: '', loc: null, ids: null, idsLabel: '', idv: (this.gf.idv || 0) + 1, pc: {}, lc: {} }; this.gfChanged(true); },
  /* 設定一個條件：vals 空陣列＝移除 */
  gfSetCond(t, k, vals, not) { const m = t === 'p' ? this.gf.pc : this.gf.lc; if (!vals || !vals.length) delete m[k]; else m[k] = { v: [...vals], not: !!not }; this.gfChanged(); },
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
  gfCount() { const G = this.gf; return (G.loc ? 1 : 0) + (G.ids ? 1 : 0) + Object.keys(G.pc).length + Object.keys(G.lc).length; },
  /* 條件的一小段文字，例如「性別＝男」「險種 ≠ 壽險、醫療」 */
  gcText(t, k) {
    const d = (t === 'p' ? this.stDims('gp') : this.stDims('policy')).find(x => x.k === k), c = this.gcond((t === 'p' ? this.gf.pc : this.gf.lc)[k]); if (!d || !c) return '';
    const v = c.v.length > 2 ? c.v.slice(0, 2).join('、') + `…等 ${c.v.length} 項` : c.v.join('、');
    return `${t === 'l' ? '保單 ' : ''}${d.name}${c.not ? ' ≠ ' : ' ＝ '}${v}`;
  },

  /* ---- 最上方：搜尋＋「篩選」按鈕（在標題列）；條件標籤列；篩選面板；人事物的視圖與小統計 ---- */
  gvisible() { return !!Store.data && ['people', 'place', 'stats', 'schedule', 'table'].includes(this.tab); },
  gtopRender() {
    const box = $('#gtop'), chips = $('#gchips'), bar = $('#pgbar'), pan = $('#gpanel'); if (!box) return;
    if (!this.gvisible()) { box.hidden = true; chips.hidden = true; bar.hidden = true; pan.hidden = true; pan.innerHTML = ''; this.gopen = false; this.hdrH(); return; }
    box.hidden = false;
    if (!$('#gq', box)) {
      box.innerHTML = `<input id="gq" type="search" placeholder="搜尋 姓名／電話／地址／保單號碼" value="${E(this.gf.q)}"><button id="gbtn" class="ghost" title="篩選：可選「是」或「不是」">篩選<span class="gnum" id="gnum"></span></button>`;
      $('#gq', box).oninput = e => { this.gf.q = e.target.value; this.gfTyping(); };
      $('#gbtn', box).onclick = e => { e.stopPropagation(); this.gopen = !this.gopen; this.gpanelRender(); };
    } else if (document.activeElement !== $('#gq', box)) $('#gq', box).value = this.gf.q;
    this.gchipsRender();
    this.gpanelRender();
    this.pgbarRender();
    this.gtopLight(); if (this.badgeFam) this.badgeFam();
    this.hdrH();
    if (this._fh) this._fh();
  },
  hdrH() { const h = $('header'); if (h) document.documentElement.style.setProperty('--hh', h.offsetHeight + 'px'); },
  gchipsRender() {
    const box = $('#gchips'), G = this.gf, act = this.gfActive(), n = this.gfCount();
    const num = $('#gnum'); if (num) { num.textContent = n ? n : ''; num.hidden = !n; }
    box.hidden = !act; if (!act) { box.innerHTML = ''; return; }
    const x = (a, tip) => `<button type="button" class="ghost sm cx" data-gx="${E(a)}" title="${tip || '移除'}" aria-label="移除">✕</button>`;
    const c = [];
    if (G.loc) c.push(`<span class="chip gc" data-ge="loc">地點：${E(this.gfLocLabel(G.loc))}${x('loc')}</span>`);
    if (G.ids) c.push(`<span class="chip gc warnc2" title="固定名單：不會因為其他篩選改變，要換範圍請按 ✕">${E(G.idsLabel || '指定的人')}（${G.ids.size} 位）${x('ids')}</span>`);
    Object.keys(G.pc).forEach(k => { const t = this.gcText('p', k); if (t) c.push(`<span class="chip gc${this.gcond(G.pc[k]).not ? ' not' : ''}" data-ge="p:${E(k)}" title="按一下修改">${E(t)}${x('p:' + k)}</span>`); });
    Object.keys(G.lc).forEach(k => { const t = this.gcText('l', k); if (t) c.push(`<span class="chip gc${this.gcond(G.lc[k]).not ? ' not' : ''}" data-ge="l:${E(k)}" title="按一下修改">${E(t)}${x('l:' + k)}</span>`); });
    if (G.q.trim()) c.push(`<span class="chip gc">搜尋：${E(G.q.trim())}${x('q')}</span>`);
    box.innerHTML = `<div class="gcs">${c.join('')}</div><span class="muted small gsum" id="gsum"></span><button class="ghost sm" id="gclr">清除全部</button>`;
    box.querySelectorAll('[data-gx]').forEach(b => b.onclick = e => {
      e.stopPropagation(); const a = b.dataset.gx;
      if (a === 'loc') G.loc = null; else if (a === 'ids') { G.ids = null; G.idsLabel = ''; G.idv++; } else if (a === 'q') G.q = ''; else if (a.startsWith('p:')) delete G.pc[a.slice(2)]; else delete G.lc[a.slice(2)];
      this.gfChanged();
    });
    box.querySelectorAll('[data-ge]').forEach(ch => ch.onclick = () => { const a = ch.dataset.ge; if (a === 'loc') this.gd = { t: 'p', k: '' }; else this.gd = { t: a[0], k: a.slice(2) }; this.gopen = true; this.gpanelRender(); });
    $('#gclr', box).onclick = () => this.gfClear();
  },
  gpanelRender() {
    const box = $('#gpanel'); if (!box) return; box.hidden = !this.gopen || !this.gvisible();
    if (box.hidden) { box.innerHTML = ''; return; }
    const keep = box.querySelector('.gvals'), top = keep ? keep.scrollTop : 0, G = this.gf, pl = this.gfPlaces(), cities = [...pl.entries()].sort((a, b) => b[1].n - a[1].n), city = G.loc && G.loc.city || '', dist = G.loc && G.loc.dist || '';
    const dims = { p: this.stDims('gp'), l: this.stDims('policy') }, cur = this.gd, d = cur.k && dims[cur.t].find(x => x.k === cur.k);
    const mapOf = t => t === 'p' ? G.pc : G.lc, cond = d && mapOf(cur.t)[d.k] ? this.gcond(mapOf(cur.t)[d.k]) : null, sel = new Set(cond ? cond.v : []), not = cond ? cond.not : !!cur.not;
    const grp = (t, lab) => { const m = new Map(); dims[t].forEach(x => { const g = x.g || '其他'; (m.get(g) || m.set(g, []).get(g)).push(x); }); return [...m].map(([g, a]) => `<optgroup label="${lab}・${E(g)}">${a.map(x => `<option value="${t}:${E(x.k)}"${cur.t === t && cur.k === x.k ? ' selected' : ''}>${E(x.name)}${mapOf(t)[x.k] ? ' ✓' : ''}</option>`).join('')}</optgroup>`).join(''); };
    let vals = '';
    if (d) {
      const labs = this.stLabels(d, this.stItemsRaw(cur.t === 'p' ? 'gp' : 'policy')), nulls = labs.filter(([l]) => sel.has(l)).length;
      vals = `<div class="gvh small"><span class="seg"><button class="${!not ? '' : 'ghost'}" data-gn="0" title="符合所選的任一個值">是</button><button class="${not ? '' : 'ghost'}" data-gn="1" title="排除所選的值（沒有這個值的也算符合）">不是</button></span>
        <span class="muted">${d.tip ? E(d.tip) : '勾選一個以上的值；多選＝其中任一個'}</span></div>
        ${labs.length > 14 ? '<input id="gvq" type="search" placeholder="找值…" class="gvq">' : ''}
        <div class="gvals">${labs.map(([l, n]) => `<label class="gv${sel.has(l) ? ' on' : ''}" data-l="${E(l.toLowerCase())}"><input type="checkbox" data-gv="${E(l)}"${sel.has(l) ? ' checked' : ''}><span>${E(l)}</span><span class="muted">${n.toLocaleString()}</span></label>`).join('') || '<span class="muted small">沒有可選的值</span>'}</div>
        ${sel.size && !nulls ? '<p class="small warnc">已選的值目前不在資料裡</p>' : ''}`;
    }
    box.innerHTML = `<div class="gph"><b>篩選</b><span class="grow"></span><button class="ghost sm" id="gclr2"${this.gfActive() ? '' : ' disabled'}>清除全部</button><button class="sm" id="gdone">完成</button></div>
      <div class="gsec"><div class="small muted">地點</div><div class="bar" style="margin:0"><select id="gcity" title="縣市"><option value="">縣市不限</option>${cities.map(([c, v]) => `<option value="${E(c)}"${c === city ? ' selected' : ''}>${E(c)}（${v.n}）</option>`).join('')}</select>
        ${city && pl.get(city) ? `<select id="gdist" title="區"><option value="">區不限</option>${[...pl.get(city).d.entries()].sort((a, b) => b[1] - a[1]).map(([x, n]) => `<option value="${E(x)}"${x === dist ? ' selected' : ''}>${E(x)}（${n}）</option>`).join('')}</select>` : ''}</div></div>
      <div class="gsec"><div class="small muted">條件（人的資料、保單的資料都可以；每個條件可選「是」或「不是」）</div>
        <select id="gdim"><option value="">＋ 選一個項目…</option>${grp('p', '人')}${grp('l', '保單')}</select>${vals}</div>`;
    const gv = box.querySelector('.gvals'); if (gv) gv.scrollTop = top;
    $('#gdone', box).onclick = () => { this.gopen = false; this.gpanelRender(); };
    $('#gclr2', box).onclick = () => this.gfClear();
    $('#gcity', box).onchange = e => { G.ids = null; G.idsLabel = ''; G.loc = e.target.value ? { city: e.target.value } : null; this.gfChanged(); };
    const gd = $('#gdist', box); if (gd) gd.onchange = e => { G.ids = null; G.idsLabel = ''; G.loc = e.target.value ? { city: G.loc.city, dist: e.target.value } : { city: G.loc.city }; this.gfChanged(); };
    $('#gdim', box).onchange = e => { const v = e.target.value; this.gd = v ? { t: v[0], k: v.slice(2) } : { t: 'p', k: '' }; this.gpanelRender(); };
    box.querySelectorAll('[data-gn]').forEach(b => b.onclick = () => { const nn = b.dataset.gn === '1'; if (cond) this.gfSetCond(cur.t, d.k, cond.v, nn); else { this.gd = { ...cur, not: nn }; this.gpanelRender(); } });
    box.querySelectorAll('[data-gv]').forEach(c => c.onchange = () => { const v = [...box.querySelectorAll('[data-gv]')].filter(x => x.checked).map(x => x.dataset.gv); this.gfSetCond(cur.t, d.k, v, not); });
    const q = $('#gvq', box); if (q) q.oninput = () => { const k = q.value.trim().toLowerCase(); box.querySelectorAll('.gv').forEach(l => { l.hidden = !!k && !l.dataset.l.includes(k); }); };
  },
  /* 人事物：視圖切換＋小統計（一行，可在「⚙ 顯示」關掉） */
  pgbarRender() {
    const bar = $('#pgbar'), on = ['people', 'place'].includes(this.tab);
    if (!on) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    bar.innerHTML = `${this.tab === 'people' ? `<span class="seg" id="pvseg">${[['person', '人'], ['family', '家庭'], ['policy', '保單']].map(([k, n]) => `<button class="${this.pv === k ? '' : 'ghost'}" data-pv="${k}">${n}</button>`).join('')}</span>` : ''}<div class="gstrip" id="gstrip"${this.us.strip ? '' : ' hidden'}></div>`;
    bar.querySelectorAll('[data-pv]').forEach(b => b.onclick = () => { this.pv = b.dataset.pv; this.render(); });
  },
  /* 摘要與小統計（資料修改時也只更新這裡） */
  gfStrip() {
    const cov = typeof Coverage !== 'undefined' && Coverage.ok(), pols = this.stItems('policy');
    const kinds = cov ? new Set(pols.flatMap(o => (o.items || []).map(i => Coverage.kindOf(i.name)))).size : null;
    return [['holder', '要保人', this.stItems('holder').length, '人'], ['insured', '被保險人', this.stItems('insured').length, '人'], ['bene', '受益人', this.stItems('bene').length, '人'],
      ['policy', '保單', pols.length, '張'], ['kind', '險種', kinds == null ? '—' : kinds, '種'], ['family', '家庭', this.stItems('family').length, '個']];
  },
  gtopLight() {
    const D = Store.data; if (!D || !$('#gtop') || $('#gtop').hidden) return;
    const sum = $('#gsum');
    if (sum) { const g = this.gfCompute(), np = Object.keys(D.persons).length; sum.textContent = g.active ? `${(g.P ? g.P.size : np).toLocaleString()}／${np.toLocaleString()} 人 · ${(g.L ? g.L.size : Object.keys(D.policies).length).toLocaleString()} 張保單 · ${(g.F ? g.F.size : this.stItemsRaw('family').length).toLocaleString()} 個家庭` : ''; }
    const st = $('#gstrip'); if (!st) return;
    const act = k => this.tab === 'people' && ((this.pv === 'policy' && k === 'policy') || (this.pv === 'family' && k === 'family') || (this.pv === 'person' && this.gf.pc.alsoH && this.gcond(this.gf.pc.alsoH).v.includes({ holder: '要保人', insured: '被保險人', bene: '受益人' }[k])));
    st.innerHTML = this.gfStrip().map(([k, n, v, u]) => `<button type="button" class="gtile${k === 'kind' ? ' static' : ''}${act(k) ? ' on' : ''}" data-gt="${k}" title="${k === 'kind' ? '' : (k === 'policy' || k === 'family') ? '切換到這個視圖' : '只看' + n + '（再按一次取消）'}"><span>${n}</span><b>${typeof v === 'number' ? v.toLocaleString() : v}</b></button>`).join('');
    st.querySelectorAll('[data-gt]').forEach(b => b.onclick = () => {
      const k = b.dataset.gt; if (k === 'kind') return;
      if (this.tab === 'place') { this.mp.view = ['insured', 'bene', 'holder', 'family', 'policy'].includes(k) ? k : this.mp.view; this.mp.sel = new Set(); this.mp.open = ''; this.mp.kind = ''; this.render(); return; }
      if (k === 'policy' || k === 'family') { this.pv = k; this.render(); return; }
      const nm = { holder: '要保人', insured: '被保險人', bene: '受益人' }[k], c = this.gf.pc.alsoH ? this.gcond(this.gf.pc.alsoH) : null;
      this.pv = 'person'; this.pq.q = '';
      if (c && !c.not && c.v.length === 1 && c.v[0] === nm) this.gfSetCond('p', 'alsoH', [], false); else this.gfSetCond('p', 'alsoH', [nm], false);
    });
  },
  /* 人事物頁的「家庭」按鈕顯示待確認數 */
  badgeFam() {
    const b = document.querySelector('#pgbar [data-pv=family]'); if (!b) return;
    const n = Store.data ? this.hmCands().length : 0;
    b.textContent = '家庭' + (n ? ` (${n})` : '');
  },
  /* 顯示設定（⚙） */
  setRender() {
    const box = $('#setpanel'); if (!box) return;
    const u = this.us;
    const D = Store.data;
    box.innerHTML = `<div class="gph"><b>設定</b><span class="grow"></span><button class="sm" id="setdone">完成</button></div>
      <div class="small">${D ? `${Object.keys(D.persons).length} 人 · ${Object.keys(D.policies).length} 張保單` : '尚未載入資料'}${Store.dirty ? ` <b class="warnc">⚠ 有 ${Store.unsaved()} 筆尚未匯出的修改</b>` : ''}</div>
      ${D ? `<div class="small muted">目前開啟：${E(Store.file || '（未知）')}${Store.openedAt ? '，' + E(Store.openedAt.slice(5, 16)) + ' 載入' : ''}${Store.lastExport ? `<br>最近匯出：<b>${E(Store.lastExport)}</b>（下次請開這個檔）` : ''}</div>` : ''}
      <div class="bar" style="margin:4px 0"><button class="sm" id="qexp"${D ? '' : ' disabled'}>匯出成新檔（${Store.dirty ? '有修改' : '無修改'}）</button><span class="muted small">存到瀏覽器下載資料夾，檔名 crm-日期-時分.crmv（每次不同，不會和舊檔混淆）；原檔不會被改</span></div>
      <button class="ghost sm" id="godata">資料頁（載入／匯出／資料檢查）</button>
      <div class="small muted" style="margin-top:4px">顯示</div>
      <label class="chk small"><input type="checkbox" data-us="strip"${u.strip ? ' checked' : ''}>顯示上方統計列（要保人、被保險人、受益人、保單…）</label>
      <label class="chk small"><input type="checkbox" data-us="pct"${u.pct ? ' checked' : ''}>人的清單顯示資料完整度 %</label>
      <label class="chk small"><input type="checkbox" data-us="nomark"${u.nomark ? ' checked' : ''}>地圖開熱力時，隱藏標記與氣泡（只看熱力）</label>
      <div class="small" style="margin-top:6px">人的清單，角色標籤：<select id="ustag"><option value="off"${u.tag === 'off' ? ' selected' : ''}>不顯示</option><option value="short"${u.tag === 'short' ? ' selected' : ''}>縮寫（要2 被2 受1）</option><option value="long"${u.tag === 'long' ? ' selected' : ''}>完整（要保人2 …）</option></select></div>
      <p class="muted small">設定只存在這台電腦的瀏覽器，不含任何客戶資料。</p>`;
    box.querySelectorAll('[data-us]').forEach(c => c.onchange = () => { this.us[c.dataset.us] = c.checked; this.usSave(); this.usApply(); });
    $('#ustag', box).onchange = e => { this.us.tag = e.target.value; this.usSave(); this.usApply(); };
    $('#setdone', box).onclick = () => { box.hidden = true; };
    const qe = $('#qexp', box); if (qe) qe.onclick = async () => {
      if (!Store.pw) { box.hidden = true; this.show('data', true); return; }
      try { const fn = await this.exportNow(Store.pw); this.toast(`已匯出成「${fn}」，在瀏覽器的下載資料夾。`, 8000); box.hidden = true; } catch (e) { this.toast('匯出失敗：' + e.message, 8000); }
    };
    $('#godata', box).onclick = () => { box.hidden = true; this.show('data', true); };
  },
  usApply() { const st = $('#gstrip'); if (st) st.hidden = !this.us.strip; if (this._mpm) { this._mpm.hideMarks = this.us.nomark; this._mpm.setHeat(this._mpm.heat); } if (this.tab === 'people' && this.pv === 'person' && $('#plist')) this.peopleList(); if (this._fh) this._fh(); this.hdrH(); },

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
