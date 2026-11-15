/* 「統計」頁：全客戶／要保人／被保險人／受益人／家庭／保單 六種範圍。
 * 每個統計項目是一組長條；點任一長條，右側列出是哪些人（家庭、保單），可再點進去。
 * 數字都是依目前載入的資料即時計算，沒有另外存。「可複選」的項目（例如連絡方式）各長條加起來會超過 100%。
 * 全客戶＝要保人＋尚無保單的人（和人頁預設的「客戶」相同）；被保險人、受益人＝在任一保單上擔任該角色的人。 */
Object.assign(App, {
  st: { scope: 'cust', pick: null, n: 150, flt: {}, view: 'bar', hx: { row: '', col: '' }, hg: '', size: 'big', empty: false },
  sf: null,   // 統計篩選：{scope, d, l, name, sname}；由統計頁的長條帶到人頁／保單頁／家庭頁，按 ✕ 解除
  sfKind(s) { return s === 'policy' ? 'policy' : s === 'family' ? 'family' : 'person'; },
  /* 目前統計篩選的名單（人的 id／家庭 id／保單號碼），資料有變動時重算 */
  sfSet() {
    const f = this.sf, D = Store.data; if (!f || !D) return null;
    const rev = D.log.length + '|' + Object.keys(D.persons).length + '|' + this.gfSig();
    if (this._sfc && this._sfc.D === D && this._sfc.rev === rev && this._sfc.f === f) return this._sfc.set;
    if (f.ids) return f.ids;
    if (f.geo) { const set = new Set(this.stItems(f.scope).filter(p => this.geoMatch(p, f.geo)).map(p => p.id)); this._sfc = { D, rev, f, set }; return set; }
    if (f.d === 'flt') { const set = new Set(this.stItemsF(f.scope, f.flt).map(it => it.id || it.no)); this._sfc = { D, rev, f, set }; return set; }
    const dim = this.stDims(f.scope).find(d => d.k === f.d), hit = dim && this.stBuckets(dim, this.stItemsF(f.scope, f.flt)).find(b => b[0] === f.l);
    const set = new Set((hit ? hit[1] : []).map(it => it.id || it.no));
    this._sfc = { D, rev, f, set }; return set;
  },
  /* 這個頁面（person／policy／family）要套用的統計篩選；沒有則回傳 null */
  sfFor(kind) { const a = this.sf && this.sfKind(this.sf.scope) === kind ? this.sfSet() : null, g = this.gfSet(kind); return a && g ? new Set([...a].filter(x => g.has(x))) : (a || g); },
  sfChip(kind) { const f = this.sf; return f && this.sfKind(f.scope) === kind ? `<span class="chip sfc" title="來自統計頁">統計篩選：${E(f.name)}＝${E(f.l)}${f.d !== 'flt' && f.flt && Object.keys(f.flt).length ? '，另加 ' + Object.keys(f.flt).length + ' 個條件' : ''}（${E(f.sname)}）<button type="button" class="ghost sm" data-sfx title="解除統計篩選">✕</button></span>` : ''; },
  sfBind(root, redo) { root.querySelectorAll('[data-sfx]').forEach(b => b.onclick = () => { this.sf = null; redo(); }); },
  /* 統計頁選到的長條 → 跳到對應畫面並套用篩選 */
  stGo() {
    const S = this.st, pk = S.pick, dim = pk && this.stDims(S.scope).find(d => d.k === pk.d); if (!dim) return;
    this.sf = { scope: S.scope, flt: { ...S.flt }, d: pk.d, l: pk.l, name: dim.name.replace(/（.*?）/g, ''), sname: this.ST_SCOPES.find(x => x[0] === S.scope)[1] };
    const k = this.sfKind(S.scope);
    if (k === 'person') { Object.assign(this.pq, { q: '', role: 'all', miss: '', n: 200 }); Object.assign(this.pf, { city: '', band: '', evt: '', wide: false }); this.show('people'); }
    else if (k === 'policy') { Object.assign(this.lq, { q: '', f: '', n: 200, ...this.LQ0 }); this.lpend = null; this.show('policies'); }
    else { Object.assign(this.hm, { view: 'group', q: '', sel: '' }); this.show('family'); }
  },
  /* 小統計：每個範圍只看最常用的幾項 */
  ST_SMALL: { cust: ['role', 'gender', 'age', 'city', 'pct', 'nh'], holder: ['gender', 'age', 'city', 'nh', 'owner', 'pct'], insured: ['gender', 'age', 'city', 'grade', 'kinds', 'ni'], bene: ['stub', 'alsoH', 'gender', 'age', 'city', 'nb'], family: ['size', 'leadAge', 'area', 'minor', 'np', 'addr'], policy: ['kind', 'on', 'pay', 'yr', 'ser', 'harea'] },
  ST_SCOPES: [['cust', '全客戶'], ['holder', '要保人'], ['insured', '被保險人'], ['bene', '受益人'], ['family', '家庭'], ['policy', '保單']],

  /* ---- 範圍內的項目 ---- */
  /* 套用「統計條件」（維度＝值，彼此取交集；可複選的維度只要包含該值就算） */
  stItemsF(scope, flt) {
    const items = this.stItems(scope), ks = Object.keys(flt || {}); if (!ks.length) return items;
    const dims = this.stDims(scope), ds = ks.map(k => [dims.find(d => d.k === k), flt[k]]).filter(x => x[0]);
    return items.filter(it => ds.every(([d, l]) => { const v = d.f(it); return Array.isArray(v) ? v.includes(l) : v === l; }));
  },
  /* 某維度所有出現過的值（不折成「其他」），給條件下拉選單用 */
  stLabels(dim, items) {
    const m = new Map(); items.forEach(it => { const v = dim.f(it); if (v == null || v === '') return; (Array.isArray(v) ? v : [v]).forEach(l => m.set(l, (m.get(l) || 0) + 1)); });
    let a = [...m.entries()]; const s = dim.sort;
    if (Array.isArray(s)) a.sort((x, y) => (s.indexOf(x[0]) + 1 || 99) - (s.indexOf(y[0]) + 1 || 99) || y[1] - x[1]);
    else if (s === 'label') a.sort((x, y) => String(x[0]).localeCompare(String(y[0]), 'zh-Hant', { numeric: true }));
    else a.sort((x, y) => y[1] - x[1]);
    return a.slice(0, 300);
  },
  stItemsRaw(scope) {   // 全部（未套用最上方的全域篩選）；套用後的版本是 gfilter.js 的 stItems
    const D = Store.data, ix = Store.idx, R = id => ix.roles[id] || { holder: [], insured: [], bene: [] };
    if (scope === 'family') return Object.values(D.groups).filter(g => (g.kind || '家庭') === '家庭');
    if (scope === 'policy') return Object.values(D.policies);
    const keep = { cust: r => r.holder.length || !(r.insured.length || r.bene.length), holder: r => r.holder.length, insured: r => r.insured.length, bene: r => r.bene.length }[scope];
    return Object.values(D.persons).filter(p => keep(R(p.id)));
  },

  /* ---- 統計項目（f 回傳一個標籤、標籤陣列，或空值＝不計）---- */
  stDims(scope) {
    const D = Store.data, ix = Store.idx, R = id => ix.roles[id] || { holder: [], insured: [], bene: [] }, cov = typeof Coverage !== 'undefined' && Coverage.ok();
    const num = (n, top) => n >= top ? top + ' 以上' : String(n), NUM = top => Array.from({ length: top + 1 }, (_, i) => num(i, top));
    const fam = new Map(); Object.values(D.groups).filter(g => (g.kind || '家庭') === '家庭').forEach(g => g.members.forEach(m => fam.set(m.id, (fam.get(m.id) || 0) + 1)));
    const age = p => Model.age(p.birth), band = p => this.bandOf(age(p));
    const pct = p => { const c = Model.completeness(p).pct; return c === 100 ? '100%（四項齊全）' : c >= 75 ? '75%' : c >= 50 ? '50%' : '25% 以下'; };
    const miss = p => { const m = Model.completeness(p).missing; return m.length ? m.map(x => '缺' + x) : ['四項齊全']; };
    const contact = p => { const sp = Model.phonesSplit(p), a = []; if (sp.mobiles.length) a.push('手機'); if (sp.homes.length) a.push('市話／其他'); if ((p.others || []).length) a.push('Email等'); ['line', 'wechat', 'fb', 'ig'].forEach(k => { if (p[k]) a.push({ line: 'LINE', wechat: 'WeChat', fb: 'FB', ig: 'IG' }[k]); }); return a.length ? a : ['沒有任何連絡方式']; };
    const kinds = p => { if (!cov) return null; const act = R(p.id).insured.map(n => D.policies[n]).filter(o => Coverage.inForce(o.status)); return act.length ? [...new Set(act.flatMap(o => (o.items || []).map(i => Coverage.kindOf(i.name))))] : ['沒有有效保單']; };
    const P = {
      gender: { k: 'gender', name: '性別（含依身分證推定）', f: p => Model.genderOf(p).v || '未知' },
      gsrc: { k: 'gsrc', name: '性別資料來源', f: p => Model.genderOf(p).src || '未知' },
      age: { k: 'age', name: '年齡層', f: band, sort: this.BANDS },
      area: { k: 'area', name: '區域（第一筆地址）', f: p => this.placeOf(p) },
      city: { k: 'city', name: '縣市', f: p => this.geoOf(p).city || '未填地址' },
      bmonth: { k: 'bmonth', name: '生日月份', f: p => p.birth && /^\d{4}-\d{2}/.test(p.birth) ? (+p.birth.slice(5, 7)) + ' 月' : '未填生日', sort: [...Array.from({ length: 12 }, (_, i) => (i + 1) + ' 月'), '未填生日'] },
      minor: { k: 'minor', name: '是否未成年（18 歲）', f: p => { const a = age(p); return a == null ? '未填生日' : a < 18 ? '未成年' : '成年'; } },
      nact: { k: 'nact', name: '有效保單數（作為要保人）', f: p => cov ? num(R(p.id).holder.filter(n => Coverage.inForce(D.policies[n].status)).length, 4) : '—', sort: NUM(4) },
      hasgeo: { k: 'hasgeo', name: '是否已有座標', f: p => Model.geoOk(p) ? '已有座標' : '沒有座標' },
      li: { k: 'li', name: '里（來自座標查詢或手動登錄）', f: p => (p.geo && p.geo.li) || '未登錄' },
      circle: { k: 'circle', name: '生活圈（自己登錄的）', f: p => p.circle || '未登錄' },
      pct: { k: 'pct', name: '資料完整度（身分證、生日、電話、地址）', f: pct, sort: ['100%（四項齊全）', '75%', '50%', '25% 以下'] },
      miss: { k: 'miss', name: '缺少的欄位', multi: 1, f: miss },
      contact: { k: 'contact', name: '連絡方式', multi: 1, f: contact },
      grade: { k: 'grade', name: '職業等級（被保險人核保資料）', f: p => p.occGrade || '未填', sort: 'label' },
      occ: { k: 'occ', name: '職業（可複選）', multi: 1, f: p => { const a = Model.jobsOf(p).map(j => j.occupation).filter(Boolean); return a.length ? [...new Set(a)] : ['未填']; } },
      src: { k: 'src', name: '來源', f: p => p.source || '未填' },
      nh: { k: 'nh', name: '作為要保人的保單數', f: p => num(R(p.id).holder.length, 4), sort: NUM(4) },
      ni: { k: 'ni', name: '作為被保險人的保單數', f: p => num(R(p.id).insured.length, 4), sort: NUM(4) },
      nb: { k: 'nb', name: '作為受益人的保單數', f: p => num(R(p.id).bene.length, 4), sort: NUM(4) },
      kinds: { k: 'kinds', name: '被保險人的有效保單險種', multi: 1, f: kinds },
      fam: { k: 'fam', name: '是否已有家庭', f: p => fam.has(p.id) ? '已加入家庭' : '還沒有家庭' },
      role: { k: 'role', name: '角色（可複選）', multi: 1, f: p => { const r = R(p.id), a = []; if (r.holder.length) a.push('要保人'); if (r.insured.some(n => D.policies[n].holder !== p.id)) a.push('另為別人的被保險人'); if (r.bene.length) a.push('另為受益人'); return a.length ? a : ['尚無保單']; } },
      owner: { k: 'owner', name: '負責業務（要保人的保單）', multi: 1, f: p => [...new Set(R(p.id).holder.map(n => D.policies[n].owner || '未填'))] },
      stub: { k: 'stub', name: '是否已建檔（受益人常只有姓名）', f: p => Model.isTemp(p.id) && !p.birth ? '尚未建檔（只有姓名）' : '已建檔' },
      alsoH: { k: 'alsoH', name: '同時也是…', multi: 1, f: p => { const r = R(p.id), a = []; if (r.holder.length) a.push('要保人'); if (r.insured.length) a.push('被保險人'); return a.length ? a : ['只是受益人']; } },
    };
    const byScope = {
      cust: ['role', 'gender', 'gsrc', 'age', 'area', 'circle', 'li', 'hasgeo', 'grade', 'occ', 'src', 'pct', 'miss', 'contact', 'nh', 'fam'],
      holder: ['gender', 'age', 'area', 'circle', 'li', 'hasgeo', 'src', 'occ', 'pct', 'miss', 'contact', 'nh', 'owner', 'fam'],
      insured: ['gender', 'gsrc', 'age', 'grade', 'occ', 'area', 'circle', 'li', 'hasgeo', 'ni', 'kinds', 'pct', 'miss', 'fam'],
      bene: ['stub', 'alsoH', 'gender', 'age', 'area', 'nb', 'pct', 'miss', 'fam'],
    };
    ['cust', 'holder', 'insured', 'bene'].forEach(k => { byScope[k] = [...byScope[k], 'city', 'bmonth', 'minor', ...(k === 'cust' || k === 'holder' ? ['nact'] : []), ...(k === 'bene' ? ['hasgeo'] : [])].filter((x, i, a) => a.indexOf(x) === i); });
    if (byScope[scope]) return byScope[scope].map(k => P[k]);
    if (scope === 'family') {
      const mem = g => g.members.map(m => D.persons[m.id]).filter(Boolean), lead = g => { const m = g.members.find(x => x.role === '戶長') || g.members[0]; return m ? D.persons[m.id] : null; };
      const pols = g => { const ids = new Set(g.members.map(m => m.id)); return Object.values(D.policies).filter(o => ids.has(o.holder)); };
      const same = g => { const s = new Set(mem(g).map(p => this.normAddr ? this.normAddr((p.addrs || [])[0]) : '').filter(Boolean)); const n = mem(g).filter(p => (p.addrs || []).length).length; return n < 2 ? '地址資料不足' : s.size <= 1 ? '成員住址一致' : '成員住址不一致'; };
      return [
        { k: 'size', name: '家庭人數', f: g => num(g.members.length, 5), sort: NUM(5) },
        { k: 'single', name: '單人家庭', f: g => g.members.length === 1 ? '單人家庭' : '多人家庭' },
        { k: 'leadAge', name: '戶長年齡層（無戶長則取第一位）', f: g => { const p = lead(g); return p ? band(p) : '沒有成員'; }, sort: this.BANDS },
        { k: 'area', name: '戶長區域', f: g => { const p = lead(g); return p ? this.placeOf(p) : '沒有成員'; } },
        { k: 'mage', name: '成員年齡層（可複選）', multi: 1, f: g => [...new Set(mem(g).map(band))], sort: this.BANDS },
        { k: 'minor', name: '是否有未成年成員', f: g => mem(g).some(p => age(p) != null && age(p) < 18) ? '有未成年' : '沒有（或未填生日）' },
        { k: 'addr', name: '成員住址', f: same },
        { k: 'np', name: '成員作為要保人的保單數合計', f: g => { const n = pols(g).length; return n === 0 ? '0' : n <= 1 ? '1' : n <= 3 ? '2～3' : n <= 5 ? '4～5' : '6 以上'; }, sort: ['0', '1', '2～3', '4～5', '6 以上'] },
        { k: 'par', name: '所屬群組', f: g => (D.groups[g.parent] || {}).name || '沒有群組' },
        { k: 'lead', name: '有沒有標戶長', f: g => g.members.some(m => m.role === '戶長') ? '有戶長' : '沒標戶長' },
      ];
    }
    const ab = id => { const x = D.persons[id]; return this.bandOf(x ? Model.age(x.birth) : null); };
    return [
      { k: 'st', name: '狀態', f: p => p.status || '未填' },
      { k: 'on', name: '是否有效（計入保障）', f: p => cov ? (Coverage.inForce(p.status) ? '有效' : '失效／終止等') : '—' },
      { k: 'pay', name: '繳別', f: p => p.payMode || '未填' },
      { k: 'yr', name: '始期年', f: p => (p.start || '').slice(0, 4) || '未填', sort: 'labelDesc' },
      { k: 'ser', name: '保單年資', f: p => { const y = this.polYears(p); return y == null ? '未填始期' : y < 1 ? '未滿 1 年' : y < 5 ? '1～4 年' : y < 10 ? '5～9 年' : y < 20 ? '10～19 年' : '20 年以上'; }, sort: ['未滿 1 年', '1～4 年', '5～9 年', '10～19 年', '20 年以上', '未填始期'] },
      { k: 'kind', name: '險種（可複選）', multi: 1, f: p => cov ? [...new Set((p.items || []).map(i => Coverage.kindOf(i.name)))] : null },
      { k: 'ni', name: '保險項目數', f: p => num((p.items || []).length, 4), sort: NUM(4) },
      { k: 'rider', name: '有沒有附約', f: p => (p.items || []).length > 1 ? '有附約' : '只有主約' },
      { k: 'same', name: '要保人與被保險人', f: p => p.insured === p.holder ? '同一人' : '不同人' },
      { k: 'nb', name: '受益人人數', f: p => num((p.beneficiaries || []).length, 3), sort: NUM(3) },
      { k: 'iage', name: '被保險人年齡層', f: p => ab(p.insured), sort: this.BANDS },
      { k: 'igr', name: '被保險人職業等級', f: p => (D.persons[p.insured] || {}).occGrade || '未填', sort: 'label' },
      { k: 'harea', name: '要保人區域', f: p => this.placeOf(D.persons[p.holder] || {}) },
      { k: 'own', name: '負責業務', f: p => p.owner || '未填' },
      { k: 'deal', name: '成交業務', f: p => p.dealer || '未填' },
    ];
  },

  /* 一個統計項目 → [[標籤, [項目…]]…]（排序後；太多種時尾端合併成「其他」） */
  stBuckets(dim, items) {
    const m = new Map();
    items.forEach(it => { let v = dim.f(it); if (v == null || v === '') return; (Array.isArray(v) ? v : [v]).forEach(l => (m.get(l) || m.set(l, []).get(l)).push(it)); });
    let arr = [...m.entries()];
    const s = dim.sort;
    if (Array.isArray(s)) arr.sort((a, b) => (s.indexOf(a[0]) + 1 || 99) - (s.indexOf(b[0]) + 1 || 99) || b[1].length - a[1].length);
    else if (s === 'label') arr.sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'zh-Hant', { numeric: true }));
    else if (s === 'labelDesc') arr.sort((a, b) => String(b[0]).localeCompare(String(a[0])));
    else {
      arr.sort((a, b) => b[1].length - a[1].length);
      if (arr.length > 14) { const tail = arr.slice(13); arr = [...arr.slice(0, 13), [`其他（${tail.length} 種）`, [...new Set(tail.flatMap(x => x[1]))]]]; }
    }
    return arr;
  },

  statsPage() {
    if (this.need()) return;
    const S = this.st, D = Store.data, items = this.stItemsF(S.scope, S.flt), dims = this.stDims(S.scope), total = items.length, all = this.stItems(S.scope).length;
    const kpi = [[total.toLocaleString(), this.ST_SCOPES.find(x => x[0] === S.scope)[1] + '（' + (S.scope === 'family' ? '個' : S.scope === 'policy' ? '張' : '人') + '）']];
    if (['cust', 'holder', 'insured', 'bene'].includes(S.scope) && total) {
      const inf = items.filter(p => Model.genderOf(p).src === '身分證推定').length;
      kpi.push([Math.round(items.reduce((a, p) => a + Model.completeness(p).pct, 0) / total) + '%', '平均資料完整度']);
      kpi.push([inf.toLocaleString(), '性別依身分證推定的人數']);
    } else if (S.scope === 'family' && total) {
      kpi.push([(items.reduce((a, g) => a + g.members.length, 0) / total).toFixed(1), '平均家庭人數']);
      kpi.push([items.filter(g => g.members.length === 1).length.toLocaleString(), '單人家庭']);
    } else if (S.scope === 'policy' && total && typeof Coverage !== 'undefined' && Coverage.ok()) {
      const on = items.filter(p => Coverage.inForce(p.status)).length;
      kpi.push([on.toLocaleString(), '有效保單']); kpi.push([(total - on).toLocaleString(), '失效／終止等']);
    }
    this._stB = {};
    const NOINFO = /^(未填|未知|未登錄|沒有|還沒有|—|地址資料不足|無)/, SMALL = this.ST_SMALL[S.scope] || [];
    let nHide = 0;
    const cards = dims.map(d => {
      const bs = this.stBuckets(d, items); this._stB[d.k] = bs;
      if (S.size === 'small' && !SMALL.includes(d.k)) return '';
      if (!bs.length || (bs.length === 1 && NOINFO.test(bs[0][0]))) { nHide++; if (!S.empty) return ''; }   // 這個項目沒有任何有值的資料：預設不呈現
      const max = Math.max(1, ...bs.map(b => b[1].length));
      return `<div class="card stc"><div class="sectitle small">${E(d.name)}${d.multi ? ' <span class="muted">（可複選）</span>' : ''}</div>${bs.map(([l, a]) => {
        const on = S.pick && S.pick.d === d.k && S.pick.l === l;
        return `<button type="button" class="brow${on ? ' on' : ''}" data-d="${E(d.k)}" data-l="${E(l)}" title="${E(l)}：${a.length}（${total ? Math.round(100 * a.length / total) : 0}%）"><span class="bl">${E(l)}</span><span class="bt"><i style="width:${Math.max(2, Math.round(100 * a.length / max))}%"></i></span><span class="bn">${a.length.toLocaleString()}　${total ? Math.round(100 * a.length / total) : 0}%</span></button>`; }).join('') || '<span class="muted small">沒有資料</span>'}</div>`;
    }).join('');
    const fk = Object.keys(S.flt), flt = `<div class="bar small" id="stflt"><b>篩選條件</b><select id="fd"><option value="">＋ 加入條件…</option>${dims.filter(d => !(d.k in S.flt)).map(d => `<option value="${E(d.k)}">${E(d.name)}</option>`).join('')}</select><select id="fv" hidden></select>
      ${fk.map(k => { const d = dims.find(x => x.k === k); return d ? `<span class="chip">${E(d.name.replace(/（.*?）/g, ''))}＝${E(S.flt[k])}<button type="button" class="ghost sm" data-fx="${E(k)}" title="移除這個條件">✕</button></span>` : ''; }).join('')}
      ${fk.length ? `<button class="ghost sm" id="fclr">清除全部條件</button><span class="muted">從 ${all.toLocaleString()} 篩出 ${total.toLocaleString()}</span>` : '<span class="muted">可疊加多個條件（取交集），下面的統計、熱力圖都會跟著變</span>'}</div>`;
    $('#main').innerHTML = `<div class="bar">${this.ST_SCOPES.map(([k, n]) => `<button class="${S.scope === k ? '' : 'ghost'}" data-sc="${k}">${n}</button>`).join('')}<span class="grow"></span>${S.view === 'bar' ? `<span class="seg" title="大統計＝全部項目；小統計＝只看最常用的幾項">${[['big', '大統計'], ['small', '小統計']].map(([k, n]) => `<button class="${S.size === k ? '' : 'ghost'}" data-ss="${k}">${n}</button>`).join('')}</span>${nHide || S.empty ? `<label class="chk small" title="沒有任何資料的項目（例如全部未填）預設不顯示"><input type="checkbox" id="stempty"${S.empty ? ' checked' : ''}>顯示沒資料的項目${nHide ? '（' + nHide + '）' : ''}</label>` : ''}` : ''}<span class="seg">${[['bar', '長條'], ['heat', '熱力圖']].map(([k, n]) => `<button class="${S.view === k ? '' : 'ghost'}" data-sv="${k}">${n}</button>`).join('')}</span></div>${flt}
      <div class="stats" style="grid-template-columns:repeat(${kpi.length},minmax(0,1fr))">${kpi.map(([v, t]) => `<div class="stat"><span class="big">${E(v)}</span><span class="muted small">${E(t)}</span></div>`).join('')}</div>
      ${S.view === 'heat' ? '<div id="stheat"></div>' : `<div class="stgrid"><div class="stcards">${total ? cards : '<p class="empty">這個範圍沒有資料</p>'}</div><aside id="stpick" class="card"></aside></div>`}
      <p class="muted small">全客戶＝要保人＋尚無保單的人（同人頁預設「客戶」）。性別沒填時依身分證第 2 碼推定（1 男、2 女），只用於統計與顯示，不會存進資料。點長條可看是誰。</p>`;
    $('#main').querySelectorAll('[data-sc]').forEach(b => b.onclick = () => { S.scope = b.dataset.sc; S.pick = null; S.n = 150; S.flt = {}; S.hx = { row: '', col: '' }; S.hg = ''; this.statsPage(); });
    $('#main').querySelectorAll('[data-ss]').forEach(b => b.onclick = () => { S.size = b.dataset.ss; this.statsPage(); });
    const se = $('#stempty'); if (se) se.onchange = () => { S.empty = se.checked; this.statsPage(); };
    $('#main').querySelectorAll('[data-sv]').forEach(b => b.onclick = () => { S.view = b.dataset.sv; S.pick = null; this.statsPage(); });
    $('#main').querySelectorAll('[data-fx]').forEach(b => b.onclick = () => { delete S.flt[b.dataset.fx]; S.pick = null; this.statsPage(); });
    const fc = $('#fclr'); if (fc) fc.onclick = () => { S.flt = {}; S.pick = null; this.statsPage(); };
    const fd = $('#fd'), fv = $('#fv');
    fd.onchange = () => { const d = dims.find(x => x.k === fd.value); if (!d) { fv.hidden = true; return; } fv.innerHTML = '<option value="">選擇值…</option>' + this.stLabels(d, items).map(([l, n]) => `<option value="${E(l)}">${E(l)}（${n}）</option>`).join(''); fv.hidden = false; fv.focus(); };
    fv.onchange = () => { if (!fv.value || !fd.value) return; S.flt[fd.value] = fv.value; S.pick = null; S.n = 150; this.statsPage(); };
    if (S.view === 'heat') return this.stHeat(items, dims);
    $('#main').querySelectorAll('.brow').forEach(b => b.onclick = () => { S.pick = (S.pick && S.pick.d === b.dataset.d && S.pick.l === b.dataset.l) ? null : { d: b.dataset.d, l: b.dataset.l }; S.n = 150; $('#main').querySelectorAll('.brow').forEach(x => x.classList.toggle('on', !!S.pick && x.dataset.d === S.pick.d && x.dataset.l === S.pick.l)); this.stPick(); });
    this.stPick();
  },

  /* ---- 熱力圖：①座標密度（人的範圍）②交叉表（任兩個統計項目）---- */
  stHeat(items, dims) {
    const S = this.st, box = $('#stheat'), isP = ['cust', 'holder', 'insured', 'bene'].includes(S.scope), key = it => it.id || it.no;
    let h = '';
    {
      const view = S.scope, gdim = dims.find(d => d.k === S.hg), unit = this.mpUnit(view);
      const panels = [['全部', items]]; if (gdim) this.stBuckets(gdim, items).slice(0, 6).forEach(([l, a]) => panels.push([l, a]));
      const rs = panels.map(([l, a]) => [l, a, this.siteGroup(this.siteEntries(view, '', a), true)]), allp = rs[0][2];
      h += `<div class="card"><div class="bar small"><b>位置熱力圖</b><span class="muted">${items.length.toLocaleString()} ${unit}中，精準 ${allp.sites.filter(s => s.level === 'exact').reduce((n, s) => n + s.n, 0)}、約略（區）${allp.sites.filter(s => s.level !== 'exact').reduce((n, s) => n + s.n, 0)}、無法定位 ${allp.noloc.length}</span><span class="grow"></span>${this.tileSel()}<label>分開看 <select id="hg"><option value="">不分（全部一張）</option>${dims.filter(d => !d.multi).map(d => `<option value="${E(d.k)}"${d.k === S.hg ? ' selected' : ''}>${E(d.name.replace(/（.*?）/g, ''))}</option>`).join('')}</select></label></div>`;
      if (!allp.sites.length) h += '<p class="empty">目前範圍內沒有可定位的地址（沒有座標、地址也解析不出縣市區）。</p>';
      else h += `<div class="hmgrid">${rs.map(([l, a, r], i) => `<figure class="hmf"><figcaption class="small"><b>${E(l)}</b> <span class="muted">${a.length.toLocaleString()} ${unit}；可定位 ${r.sites.reduce((n, s) => n + s.n, 0).toLocaleString()}</span></figcaption><div class="gm gmh" id="sthm${i}" style="height:300px"></div></figure>`).join('')}</div>`;
      h += `<p class="muted small">這是真的地圖（可拖曳、縮放）。顏色由淡黃到深紅，越紅越密；每張圖各自以最密處為最紅，所以不同圖的顏色不能直接比數量，請看標題的數量。沒有精準座標的人，用所在行政區的中心點代表，會在該區中心形成一團紅，只代表「這區有幾位」，不是住處。</p></div>`;
      this._stHM = { rs, ok: allp.sites.length > 0 };
    }
    const rk = (dims.find(d => d.k === S.hx.row) || dims.find(d => d.k === 'area') || dims[0]).k, ck = (dims.find(d => d.k === S.hx.col && d.k !== rk) || dims.find(d => d.k !== rk && d.k === 'gender') || dims.find(d => d.k !== rk)).k;
    const rd = dims.find(d => d.k === rk), cd = dims.find(d => d.k === ck), rb = this.stBuckets(rd, items), cb = this.stBuckets(cd, items).slice(0, 9);
    const cs = cb.map(([, a]) => new Set(a.map(key)));
    const cell = rb.map(([, a]) => cs.map(s => a.reduce((n, it) => n + (s.has(key(it)) ? 1 : 0), 0)));
    const mx = Math.max(1, ...cell.flat()), opt = (cur, ex) => dims.filter(d => d.k !== ex).map(d => `<option value="${E(d.k)}"${d.k === cur ? ' selected' : ''}>${E(d.name.replace(/（.*?）/g, ''))}</option>`).join('');
    const fold = l => /^其他（\d+ 種）$/.test(l);
    h += `<div class="card"><div class="bar small"><b>交叉表熱力圖</b><label>列 <select id="hxr">${opt(rk, ck)}</select></label><label>欄 <select id="hxc">${opt(ck, rk)}</select></label><span class="muted">格子裡是數量，顏色由淡黃到深紅，越紅越多；點格子到對應頁面看是誰</span></div>
      <div class="tablewrap"><table class="xt"><thead><tr><th></th>${cb.map(([l]) => `<th>${E(l)}</th>`).join('')}<th>合計</th></tr></thead><tbody>${rb.map(([rl, a], i) => `<tr><th>${E(rl)}</th>${cell[i].map((v, j) => { const t = v ? 0.12 + 0.88 * v / mx : 0, k = Math.round(t * 255) * 4, RP = GeoMap.ramp(), ok = v && !fold(rl) && !fold(cb[j][0]); return `<td class="${ok ? 'xc' : ''}" style="${v ? `background:rgba(${Math.round(RP[k])},${Math.round(RP[k + 1])},${Math.round(RP[k + 2])},${Math.max(.6, RP[k + 3] / 255).toFixed(2)});color:${t > 0.7 ? '#fff' : 'inherit'}` : ''}"${ok ? ` data-xi="${i}" data-xj="${j}" title="${E(rl)} × ${E(cb[j][0])}：${v}"` : ''}>${v || ''}</td>`; }).join('')}<td class="muted">${a.length}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted small">${S.scope === 'family' || S.scope === 'policy' ? '' : '可複選的項目，一個人會出現在多格。'}欄最多列 9 種；「其他」與合計欄不能點。</p></div>`;
    box.innerHTML = h;
    if (this._stHM && this._stHM.ok) {
      const bounds = this._stHM.rs[0][2].sites.map(x => ({ lat: x.lat, lng: x.lng }));
      this._stHM.rs.forEach(([l, a, r], i) => {
        const el = $('#sthm' + i); if (!el) return;
        const m = this.gmake(el, { onFit: () => m.fit(bounds) }, 'sth' + i);
        m.setMarkers(r.sites.map(x => ({ id: x.key, lat: x.lat, lng: x.lng, w: x.n, r: x.level === 'exact' ? 34 : x.level === 'dist' ? 64 : 96 }))); m.setHeat(true); m.fit(bounds);
      });
      this.tileBind(box);
    }
    const hg = $('#hg'); if (hg) hg.onchange = () => { S.hg = hg.value; this.statsPage(); };
    $('#hxr').onchange = e => { S.hx.row = e.target.value; this.statsPage(); };
    $('#hxc').onchange = e => { S.hx.col = e.target.value; this.statsPage(); };
    box.querySelectorAll('td.xc').forEach(td => td.onclick = () => {
      const rl = rb[+td.dataset.xi][0], cl = cb[+td.dataset.xj][0], k = this.sfKind(S.scope);
      this.sf = { scope: S.scope, d: 'flt', flt: { ...S.flt, [rk]: rl, [ck]: cl }, l: `${rl} × ${cl}`, name: rd.name.replace(/（.*?）/g, '') + ' × ' + cd.name.replace(/（.*?）/g, ''), sname: this.ST_SCOPES.find(x => x[0] === S.scope)[1] };
      if (k === 'person') { Object.assign(this.pq, { q: '', role: 'all', miss: '', n: 200 }); Object.assign(this.pf, { city: '', band: '', evt: '', wide: false }); this.show('people'); }
      else if (k === 'policy') { Object.assign(this.lq, { q: '', f: '', n: 200, ...this.LQ0 }); this.lpend = null; this.show('policies'); }
      else { Object.assign(this.hm, { view: 'group', q: '', sel: '' }); this.show('family'); }
    });
  },

  /* 右側：被點選的長條是哪些項目 */
  stPick() {
    const S = this.st, box = $('#stpick'); if (!box) return;
    const bs = S.pick && this._stB && this._stB[S.pick.d], hit = bs && bs.find(x => x[0] === S.pick.l);
    if (!hit) { box.innerHTML = '<div class="muted small">點左邊任一長條，這裡會列出是哪些人（家庭、保單）。</div>'; return; }
    const D = Store.data, arr = hit[1], dim = this.stDims(S.scope).find(d => d.k === S.pick.d);
    const label = it => S.scope === 'family' ? `<a href="#" data-g="${E(it.id)}"><b>${E(it.name)}</b></a> <span class="muted small">${it.members.length} 人</span>`
      : S.scope === 'policy' ? `<a href="#" data-pol="${E(it.no)}"><b>${E(it.no)}</b></a> <span class="muted small">${E((D.persons[it.holder] || {}).name || '')}</span>`
      : `<a href="#" data-p="${E(it.id)}"><b>${E(it.name || '(未填姓名)')}</b></a>`;
    box.innerHTML = `<div class="bar small"><b>${E(dim ? dim.name : '')}＝${E(S.pick.l)}</b><span class="muted">${arr.length.toLocaleString()}</span><button class="ghost sm" id="stx">取消</button></div>
      <div class="bar"><button id="stgo">到${{ person: '人頁', policy: '保單頁', family: '家庭頁' }[this.sfKind(S.scope)]}看這 ${arr.length.toLocaleString()} ${S.scope === 'policy' ? '張' : S.scope === 'family' ? '個' : '位'}（套用為篩選）</button></div>
      <div class="stlist">${arr.slice(0, S.n).map(it => `<div class="row">${label(it)}</div>`).join('')}</div>${arr.length > S.n ? '<button class="ghost sm" id="stmore">顯示更多</button>' : ''}`;
    $('#stx').onclick = () => { S.pick = null; this.statsPage(); };
    $('#stgo').onclick = () => this.stGo();
    const m = $('#stmore'); if (m) m.onclick = () => { S.n += 150; this.stPick(); };
    box.querySelectorAll('[data-p]').forEach(a => a.onclick = e => { e.preventDefault(); this.sel = a.dataset.p; this.pq.q = ''; this.pq.role = 'all'; this.lens = 'overview'; this.show('people'); });
    box.querySelectorAll('[data-g]').forEach(a => a.onclick = e => { e.preventDefault(); this.hm.view = 'group'; this.hm.sel = a.dataset.g; this.show('family'); });
    box.querySelectorAll('[data-pol]').forEach(a => a.onclick = e => { e.preventDefault(); this.lq.q = a.dataset.pol; this.show('policies'); });
  },
});
