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
    this.stJump(S.scope, { ...S.flt, [pk.d]: pk.l }, dim.name, pk.l);
  },
  /* 統計頁選到的項目 → 變成最上方的篩選條件（人、保單），再到對應畫面；家庭沒有對應的條件，仍用固定名單 */
  stJump(scope, entries, name, label) {
    const k = this.sfKind(scope), sname = this.ST_SCOPES.find(x => x[0] === scope)[1], fold = v => /^其他（\d+ 種）$/.test(String(this.gcond(v).v[0]));
    if (k === 'family' || Object.values(entries).some(fold)) {   // 家庭、或選到「其他（n 種）」：沒辦法變成條件，用固定名單
      const flt = { ...entries }, d = Object.keys(flt).length === 1 && !fold(Object.values(flt)[0]) ? Object.keys(flt)[0] : 'flt';
      this.sf = { scope, flt: d === 'flt' ? flt : {}, d, l: label, name: name.replace(/（.*?）/g, ''), sname };
      if (k === 'person') { Object.assign(this.pq, { q: '', n: 200 }); this.pv = 'person'; this.show('people', true); }
      else if (k === 'policy') { this.pv = 'policy'; this.show('people', true); }
      else { Object.assign(this.hm, { view: 'group', q: '', sel: '' }); this.pv = 'family'; this.show('people', true); }
      return;
    }
    const t = k === 'policy' ? 'l' : 'p', M = t === 'p' ? this.gf.pc : this.gf.lc, ok = new Set((t === 'p' ? this.stDims('gp') : this.stDims('policy')).map(d => d.k));
    Object.keys(entries).forEach(key => { if (!ok.has(key)) return; const c = this.gcond(entries[key]); M[key] = { v: [...c.v], not: c.not }; });
    const role = { holder: '要保人', insured: '被保險人', bene: '受益人' }[scope];
    if (role && !('alsoH' in entries)) this.gf.pc.alsoH = { v: [role], not: false };
    this.sf = null; this.pv = k === 'policy' ? 'policy' : 'person'; Object.assign(this.pq, { q: '', n: 200 }); this.show('people', true);
  },
  /* 小統計：每個範圍只看最常用的幾項 */
  ST_SMALL: { cust: ['role', 'gender', 'age', 'city', 'pct', 'nh'], holder: ['gender', 'age', 'city', 'nh', 'tenure', 'owner', 'pct'], insured: ['gender', 'age', 'city', 'grade', 'kinds', 'ni'], bene: ['stub', 'alsoH', 'gender', 'age', 'city', 'nb'], family: ['size', 'leadAge', 'area', 'minor', 'np', 'addr'], policy: ['kind', 'on', 'pay', 'yr', 'ser', 'harea'] },
  ST_SCOPES: [['cust', '全客戶'], ['holder', '要保人'], ['insured', '被保險人'], ['bene', '受益人'], ['family', '家庭'], ['policy', '保單']],

  /* ---- 範圍內的項目 ---- */
  /* 套用「統計條件」（維度＝值，彼此取交集；可複選的維度只要包含該值就算） */
  stItemsF(scope, flt) {
    const items = this.stItems(scope), ks = Object.keys(flt || {}); if (!ks.length) return items;
    const dims = this.stDims(scope), ds = ks.map(k => [dims.find(d => d.k === k), this.gcond(flt[k])]).filter(x => x[0]);
    return items.filter(it => this.gcPass(ds, it));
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
    if (scope === 'gp') return Object.values(D.persons);   // 篩選用：全部的人
    const keep = { cust: r => r.holder.length || !(r.insured.length || r.bene.length), holder: r => r.holder.length, insured: r => r.insured.length, bene: r => r.bene.length }[scope];
    return Object.values(D.persons).filter(p => keep(R(p.id)));
  },

  AMT_BANDS: ['100 萬以下', '100～299 萬', '300～499 萬', '500～999 萬', '1000 萬以上', '保額無法換算', '沒有有效保單'],
  PREM_BANDS: ['1 萬以下', '1～3 萬', '3～6 萬', '6～12 萬', '12 萬以上', '沒有保費資料'],
  bandAmt(v) { return v < 1e6 ? '100 萬以下' : v < 3e6 ? '100～299 萬' : v < 5e6 ? '300～499 萬' : v < 1e7 ? '500～999 萬' : '1000 萬以上'; },
  bandPrem(v) { return v < 1e4 ? '1 萬以下' : v < 3e4 ? '1～3 萬' : v < 6e4 ? '3～6 萬' : v < 12e4 ? '6～12 萬' : '12 萬以上'; },
  /* 一張保單的金額：amt＝各項目保額加總（元；只算單位是「萬」或「元」的，日額型、其他單位不計）；prem＝年繳保費（保單資料裡有「保費」欄位才有，依繳別換算；沒有則 null） */
  polMoney(o) {
    const c = this._pm || (this._pm = new Map()); let r = c.get(o); if (r && r.k === o.items) return r;
    let amt = 0;
    (o.items || []).forEach(i => { const m = String(i.amount || '').replace(/,/g, '').match(/^\s*([\d.]+)\s*(萬|元)\s*$/); if (m) amt += parseFloat(m[1]) * (m[2] === '萬' ? 1e4 : 1); });
    let prem = null; const ex = o.extra || {}, key = Object.keys(ex).find(k => /保費/.test(k) && !/繳費|別/.test(k));
    if (key) { const v = parseFloat(String(ex[key]).replace(/[^\d.]/g, '')); if (isFinite(v) && v > 0) prem = v * ({ 年繳: 1, 半年繳: 2, 季繳: 4, 月繳: 12 }[o.payMode] || 1); }
    r = { k: o.items, amt, prem }; if (c.size > 60000) c.clear(); c.set(o, r); return r;
  },
  hasPrem() { return Object.values(Store.data.policies).some(o => this.polMoney(o).prem != null); },
  /* 30 天內事件（生日／加歲／繳費）：{人id: [事件…]}；依今天與資料筆數快取 */
  evtMap() {
    const D = Store.data, key = this.today() + '|' + D.log.length + '|' + Object.keys(D.policies).length + '|' + Object.keys(D.persons).length;
    if (this._em && this._em.D === D && this._em.key === key) return this._em.m;
    const m = {}; Object.keys(this.FEVT).forEach(kind => this.evtSet(kind).forEach(id => { if (id) (m[id] || (m[id] = [])).push(this.FEVT[kind]); }));
    this._em = { D, key, m }; return m;
  },

  /* ---- 統計項目（f 回傳一個標籤、標籤陣列，或空值＝不計）---- */
  stDims(scope) {
    const D = Store.data, ix = Store.idx, R = id => ix.roles[id] || { holder: [], insured: [], bene: [] }, cov = typeof Coverage !== 'undefined' && Coverage.ok();
    const num = (n, top) => n >= top ? top + ' 以上' : String(n), NUM = top => Array.from({ length: top + 1 }, (_, i) => num(i, top));
    const fam = new Map(); Object.values(D.groups).filter(g => (g.kind || '家庭') === '家庭').forEach(g => g.members.forEach(m => fam.set(m.id, (fam.get(m.id) || 0) + 1)));
    const age = p => Model.age(p.birth), band = p => this.bandOf(age(p));
    const pct = p => { const c = Model.completeness(p).pct; return c === 100 ? '100%（四項齊全）' : c >= 75 ? '75%' : c >= 50 ? '50%' : '25% 以下'; };
    const miss = p => { const m = Model.completeness(p).missing; return m.length ? m.map(x => '缺' + x) : ['四項齊全']; };
    const contact = p => { const sp = Model.phonesSplit(p), a = []; if (sp.mobiles.length) a.push('手機'); if (sp.homes.length) a.push('市話／其他'); if ((p.workPhones || []).length) a.push('公司電話'); if ((p.others || []).length) a.push('Email等'); ['line', 'wechat', 'fb', 'ig'].forEach(k => { if (p[k]) a.push({ line: 'LINE', wechat: 'WeChat', fb: 'FB', ig: 'IG' }[k]); }); return a.length ? a : ['沒有任何連絡方式']; };
    const kinds = p => { if (!cov) return null; const act = R(p.id).insured.map(n => D.policies[n]).filter(o => Coverage.inForce(o.status)); return act.length ? [...new Set(act.flatMap(o => (o.items || []).map(i => Coverage.kindOf(i.name))))] : ['沒有有效保單']; };
    const evt = () => this.evtMap(), today = this.today(), lv = p => Model.lastVisit(p, D, ix.roles, today);
    const money = id => (R(id).holder || []).map(n => D.policies[n]).filter(o => cov && Coverage.inForce(o.status)).reduce((a, o) => { const m = this.polMoney(o); return { amt: a.amt + (m.amt || 0), prem: a.prem + (m.prem || 0), hasP: a.hasP || m.prem != null }; }, { amt: 0, prem: 0, hasP: false });
    // g＝在篩選選單裡的分類；name＝短名稱；tip＝說明（滑鼠移上去看）
    const P = {
      gender: { k: 'gender', g: '基本', name: '性別', tip: '沒填時依身分證第 2 碼推定（1 男、2 女）', f: p => Model.genderOf(p).v || '未知' },
      gsrc: { k: 'gsrc', g: '基本', name: '性別依據', f: p => Model.genderOf(p).src || '未知' },
      age: { k: 'age', g: '基本', name: '年齡層', f: band, sort: this.BANDS },
      bmonth: { k: 'bmonth', g: '基本', name: '生日月份', f: p => p.birth && /^\d{4}-\d{2}/.test(p.birth) ? (+p.birth.slice(5, 7)) + ' 月' : '未填生日', sort: [...Array.from({ length: 12 }, (_, i) => (i + 1) + ' 月'), '未填生日'] },
      minor: { k: 'minor', g: '基本', name: '未成年', tip: '以 18 歲為界', f: p => { const a = age(p); return a == null ? '未填生日' : a < 18 ? '未成年' : '成年'; } },
      evt: { k: 'evt', g: '基本', name: '30 天內事件', tip: '生日、加歲、繳費（自動提醒的規則，未逐項核對）', multi: 1, f: p => { const m = evt()[p.id]; return m && m.length ? m : ['無']; } },
      lastv: { k: 'lastv', g: '拜訪', name: '上次拜訪', tip: '有拜訪記錄用最新一筆；沒有記錄先用保單生效日＋1 年推估（要保人名下最近一張保單）。「以上」是累計的：選「半年以上」也包含一年以上、二年以上', multi: 1, f: p => Model.visitBands(lv(p).date, today), sort: ['未滿一個月', '一個月以上', '三個月以上', '半年以上', '一年以上', '二年以上', '無法推估'] },
      vsrc: { k: 'vsrc', g: '拜訪', name: '有沒有拜訪記錄', f: p => { const a = p.visits || []; return a.some(Model.isReached) ? '有拜訪記錄' : a.length ? '只有沒連絡到的記錄' : lv(p).src === '推估' ? '沒有記錄（用保單推估）' : '沒有記錄也推估不出來'; }, sort: ['有拜訪記錄', '只有沒連絡到的記錄', '沒有記錄（用保單推估）', '沒有記錄也推估不出來'] },
      vres: { k: 'vres', g: '拜訪', name: '最近一次的結果', tip: '最新一筆拜訪記錄是連絡上了，還是沒連絡到（找「待再聯絡」的人）', f: p => { const a = Model.visitsOf(p); return a.length ? (Model.isReached(a[0]) ? '已連絡' : '沒連絡到') : '沒有記錄'; }, sort: ['沒連絡到', '已連絡', '沒有記錄'] },
      vplan: { k: 'vplan', g: '拜訪', name: '預定的拜訪（日曆）', tip: '日曆上還沒完成的「拜訪」排程（含沒連絡到時自動排的再訪）；以最早的一筆為準', f: p => { const t = (this.vplanMap()[p.id] || [])[0], d = t && SD.parse(t.due) ? SD.days(SD.parse(today), SD.parse(t.due)) : null; return d == null ? '沒有預定' : d < 0 ? '已逾期' : d === 0 ? '今天' : d <= 7 ? '7 天內' : '更久之後'; }, sort: ['已逾期', '今天', '7 天內', '更久之後', '沒有預定'] },
      vcnt: { k: 'vcnt', g: '拜訪', name: '拜訪次數（不含沒連絡到）', f: p => num((p.visits || []).filter(Model.isReached).length, 5), sort: NUM(5) },
      vtype: { k: 'vtype', g: '拜訪', name: '拜訪方式（曾用過）', multi: 1, f: p => { const a = [...new Set((p.visits || []).filter(Model.isReached).map(v => v.type || '未填'))]; return a.length ? a : ['沒有記錄']; } },
      city: { k: 'city', g: '地點', name: '縣市', f: p => this.geoOf(p).city || '未填地址' },
      area: { k: 'area', g: '地點', name: '縣市區', tip: '第一筆地址', f: p => this.placeOf(p) },
      road: { k: 'road', g: '地點', name: '路名', f: p => { const o = this.geoOf(p); return o.city ? o.city + o.dist + o.road : '未填地址'; } },
      li: { k: 'li', g: '地點', name: '里', tip: '來自座標查詢或手動登錄', f: p => (p.geo && p.geo.li) || '未登錄' },
      circle: { k: 'circle', g: '地點', name: '生活圈', tip: '自己登錄的', f: p => p.circle || '未登錄' },
      hasgeo: { k: 'hasgeo', g: '地點', name: '有無座標', f: p => Model.geoOk(p) ? '已有座標' : '沒有座標' },
      pct: { k: 'pct', g: '資料', name: '完整度', tip: '身分證、生日、電話、地址四項', f: pct, sort: ['100%（四項齊全）', '75%', '50%', '25% 以下'] },
      miss: { k: 'miss', g: '資料', name: '缺少欄位', multi: 1, f: miss },
      idst: { k: 'idst', g: '資料', name: '身分證狀態', tip: '完整＝有效的身分證字號；檢查碼錯誤／格式錯誤＝可能打錯；僅遮罩＝只有被星號遮住的值，不完整', f: p => Model.idState(p), sort: ['完整', '檢查碼錯誤', '格式錯誤', '僅遮罩', '未填'] },
      bst: { k: 'bst', g: '資料', name: '生日狀態', tip: '不完整（遮罩補值）＝備註只有部分日期，月或日以 1 代入，是估計值', f: p => Model.birthState(p), sort: ['完整', '不完整（遮罩補值）', '格式錯誤', '僅遮罩', '未填'] },
      note: { k: 'note', g: '資料', name: '備註', f: p => (p.note || '').trim() ? '有備註' : '沒有備註' },
      notemask: { k: 'notemask', g: '資料', name: '備註含遮罩值', tip: '備註裡有被星號遮住的身分證或生日，還沒整理進欄位的', f: p => { if (!(p.note || '').trim()) return '沒有備註'; const m = Model.maskScan(p.note); return (m.ids.length && !p.idMask && Model.isTemp(p.id)) || ((m.births.length || m.maybe.length) && !p.birthMask && !p.birth) ? '有，尚未整理' : '沒有（或已整理）'; } },
      contact: { k: 'contact', g: '連絡', name: '連絡方式（全部）', tip: '手機、市話、Email、LINE 等；可複選，找「沒有任何連絡方式」的人', multi: 1, f: contact },
      hasmob: { k: 'hasmob', g: '連絡', name: '手機', tip: '09 開頭的 10 碼號碼（含 +886）', f: p => Model.phonesSplit(p).mobiles.length ? '有手機' : '沒有手機', sort: ['有手機', '沒有手機'] },
      hashome: { k: 'hashome', g: '連絡', name: '市話', tip: '不是手機格式的號碼都算（含分機、其他）', f: p => Model.phonesSplit(p).homes.length ? '有市話' : '沒有市話', sort: ['有市話', '沒有市話'] },
      haswork: { k: 'haswork', g: '連絡', name: '公司電話', f: p => (p.workPhones || []).length ? '有公司電話' : '沒有公司電話', sort: ['有公司電話', '沒有公司電話'] },
      hasline: { k: 'hasline', g: '連絡', name: 'LINE', f: p => p.line ? '有 LINE' : '沒有 LINE', sort: ['有 LINE', '沒有 LINE'] },
      hasmail: { k: 'hasmail', g: '連絡', name: 'Email／其他', tip: '「其他連絡方式」欄有填的', f: p => (p.others || []).length ? '有' : '沒有', sort: ['有', '沒有'] },
      src: { k: 'src', g: '資料', name: '來源', f: p => p.source || '未填' },
      grade: { k: 'grade', g: '職業', name: '職業等級', tip: '被保險人的核保資料', f: p => p.occGrade || '未填', sort: 'label' },
      occ: { k: 'occ', g: '職業', name: '職業', multi: 1, f: p => { const a = Model.jobsOf(p).map(j => j.occupation).filter(Boolean); return a.length ? [...new Set(a)] : ['未填']; } },
      comp: { k: 'comp', g: '職業', name: '任職公司', multi: 1, f: p => { const a = Model.jobsOf(p).map(j => j.company).filter(Boolean); return a.length ? [...new Set(a)] : ['未填']; } },
      role: { k: 'role', g: '保單關係', name: '角色', multi: 1, f: p => { const r = R(p.id), a = []; if (r.holder.length) a.push('要保人'); if (r.insured.some(n => D.policies[n].holder !== p.id)) a.push('另為別人的被保險人'); if (r.bene.length) a.push('另為受益人'); return a.length ? a : ['尚無保單']; } },
      alsoH: { k: 'alsoH', g: '保單關係', name: '兼任角色', multi: 1, f: p => { const r = R(p.id), a = []; if (r.holder.length) a.push('要保人'); if (r.insured.length) a.push('被保險人'); if (r.bene.length) a.push('受益人'); return a.length ? a : ['沒有保單']; } },
      nh: { k: 'nh', g: '保單關係', name: '要保保單數', f: p => num(R(p.id).holder.length, 4), sort: NUM(4) },
      ni: { k: 'ni', g: '保單關係', name: '被保保單數', f: p => num(R(p.id).insured.length, 4), sort: NUM(4) },
      nb: { k: 'nb', g: '保單關係', name: '受益保單數', f: p => num(R(p.id).bene.length, 4), sort: NUM(4) },
      nact: { k: 'nact', g: '保單關係', name: '有效保單數', tip: '作為要保人、仍有效的保單', f: p => cov ? num(R(p.id).holder.filter(n => Coverage.inForce(D.policies[n].status)).length, 4) : '—', sort: NUM(4) },
      kinds: { k: 'kinds', g: '保單關係', name: '有效險種', tip: '作為被保險人，有效保單的險種', multi: 1, f: kinds },
      tenure: { k: 'tenure', g: '保單關係', name: '投保年資', tip: '名下最早一張保單的始期到今天幾年（客戶累計的投保時間）', f: p => { const ys = R(p.id).holder.map(n => this.polYears(D.policies[n])).filter(y => y != null); if (!ys.length) return R(p.id).holder.length ? '未填始期' : '沒有保單'; const y = Math.max(...ys); return y < 1 ? '未滿 1 年' : y < 5 ? '1～4 年' : y < 10 ? '5～9 年' : y < 20 ? '10～19 年' : '20 年以上'; }, sort: ['未滿 1 年', '1～4 年', '5～9 年', '10～19 年', '20 年以上', '未填始期', '沒有保單'] },
      hamt: { k: 'hamt', g: '保單關係', name: '有效保額級距', tip: '名下有效保單的保額合計（只加總單位為萬／元的項目；日額型不計），是粗估', f: p => { const m = money(p.id); return m.amt ? this.bandAmt(m.amt) : (cov && R(p.id).holder.length ? '保額無法換算' : '沒有有效保單'); }, sort: this.AMT_BANDS },
      hprem: { k: 'hprem', g: '保單關係', name: '年繳保費級距', tip: '名下有效保單的保費換算成年繳（需要保單資料裡有「保費」欄位）', f: p => { const m = money(p.id); return m.hasP ? this.bandPrem(m.prem) : '沒有保費資料'; }, sort: this.PREM_BANDS },
      stub: { k: 'stub', g: '保單關係', name: '受益人建檔', tip: '受益人常只有姓名', f: p => Model.isTemp(p.id) && !p.birth ? '尚未建檔（只有姓名）' : '已建檔' },
      owner: { k: 'owner', g: '保單關係', name: '負責業務', tip: '要保人保單上的負責業務', multi: 1, f: p => [...new Set(R(p.id).holder.map(n => D.policies[n].owner || '未填'))] },
      fam: { k: 'fam', g: '家庭', name: '家庭歸屬', f: p => fam.has(p.id) ? '已加入家庭' : '還沒有家庭' },
    };
    const byScope = {
      cust: ['role', 'gender', 'gsrc', 'age', 'area', 'circle', 'li', 'hasgeo', 'grade', 'occ', 'src', 'pct', 'miss', 'hasmob', 'hashome', 'hasline', 'contact', 'nh', 'fam'],
      holder: ['gender', 'age', 'area', 'circle', 'li', 'hasgeo', 'src', 'occ', 'pct', 'miss', 'hasmob', 'hashome', 'hasline', 'contact', 'nh', 'owner', 'fam'],
      insured: ['gender', 'gsrc', 'age', 'grade', 'occ', 'area', 'circle', 'li', 'hasgeo', 'ni', 'kinds', 'pct', 'miss', 'fam'],
      bene: ['stub', 'alsoH', 'gender', 'age', 'area', 'nb', 'pct', 'miss', 'fam'],
    };
    ['cust', 'holder', 'insured', 'bene'].forEach(k => { byScope[k] = [...byScope[k], 'city', 'bmonth', 'minor', ...(k === 'cust' || k === 'holder' ? ['nact', 'tenure', 'lastv', 'vsrc'] : []), ...(k === 'bene' ? ['hasgeo'] : []), 'idst', 'bst', 'note'].filter((x, i, a) => a.indexOf(x) === i); });
    // 篩選用：所有「人」的項目，依分類排好（不分範圍）
    byScope.gp = ['gender', 'gsrc', 'age', 'bmonth', 'minor', 'evt', 'city', 'area', 'road', 'li', 'circle', 'hasgeo', 'pct', 'miss', 'idst', 'bst', 'note', 'notemask', 'hasmob', 'hashome', 'haswork', 'hasline', 'hasmail', 'contact', 'lastv', 'vsrc', 'vcnt', 'vtype', 'vres', 'vplan', 'src', 'grade', 'occ', 'comp', 'role', 'alsoH', 'nh', 'ni', 'nb', 'nact', 'kinds', 'hamt', 'hprem', 'stub', 'owner', 'fam'];
    if (byScope[scope]) return byScope[scope].map(k => P[k]);
    if (scope === 'family') {
      const mem = g => g.members.map(m => D.persons[m.id]).filter(Boolean), lead = g => { const m = g.members.find(x => x.role === '戶長') || g.members[0]; return m ? D.persons[m.id] : null; };
      const pols = g => [...new Set(g.members.map(m => m.id))].flatMap(id => R(id).holder);   // 用索引查，不逐張掃全部保單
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
      { k: 'st', g: '狀態', name: '保單狀態', f: p => p.status || '未填' },
      { k: 'on', g: '狀態', name: '有效與否', tip: '有效才計入保障', f: p => cov ? (Coverage.inForce(p.status) ? '有效' : '失效／終止等') : '—' },
      { k: 'yr', g: '狀態', name: '始期年', f: p => (p.start || '').slice(0, 4) || '未填', sort: 'labelDesc' },
      { k: 'ser', g: '狀態', name: '保單年資', tip: '這張保單的始期到今天幾年（不是客戶累計的投保年資）', f: p => { const y = this.polYears(p); return y == null ? '未填始期' : y < 1 ? '未滿 1 年' : y < 5 ? '1～4 年' : y < 10 ? '5～9 年' : y < 20 ? '10～19 年' : '20 年以上'; }, sort: ['未滿 1 年', '1～4 年', '5～9 年', '10～19 年', '20 年以上', '未填始期'] },
      { k: 'kind', g: '內容', name: '險種', multi: 1, f: p => cov ? [...new Set((p.items || []).map(i => Coverage.kindOf(i.name)))] : null },
      { k: 'pay', g: '內容', name: '繳別', f: p => p.payMode || '未填' },
      { k: 'amt', g: '內容', name: '保額級距', tip: '各項目保額加總（只加總單位為萬／元的項目；日額型不計），是粗估', f: p => { const m = this.polMoney(p); return m.amt ? this.bandAmt(m.amt) : '保額無法換算'; }, sort: this.AMT_BANDS },
      { k: 'prem', g: '內容', name: '年繳保費級距', tip: '需要保單資料裡有「保費」欄位；依繳別換算成年繳', f: p => { const m = this.polMoney(p); return m.prem != null ? this.bandPrem(m.prem) : '沒有保費資料'; }, sort: this.PREM_BANDS },
      { k: 'ni', g: '內容', name: '項目數', f: p => num((p.items || []).length, 4), sort: NUM(4) },
      { k: 'rider', g: '內容', name: '附約', f: p => (p.items || []).length > 1 ? '有附約' : '只有主約' },
      { k: 'same', g: '關係人', name: '要保人與被保險人', f: p => p.insured === p.holder ? '同一人' : '不同人' },
      { k: 'nb', g: '關係人', name: '受益人數', f: p => num((p.beneficiaries || []).length, 3), sort: NUM(3) },
      { k: 'iminor', g: '關係人', name: '被保險人未成年', f: p => { const x = D.persons[p.insured], a = x ? Model.age(x.birth) : null; return a == null ? '未填生日' : a < 18 ? '未成年' : '成年'; } },
      { k: 'bnew', g: '關係人', name: '受益人建檔', tip: '受益人常只有姓名、尚未建檔', f: p => { const b = p.beneficiaries || []; return !b.length ? '沒有受益人' : b.some(x => Model.isTemp(x) && !(D.persons[x] || {}).birth) ? '含尚未建檔的人' : '都已建檔'; } },
      { k: 'iage', g: '關係人', name: '被保險人年齡層', f: p => ab(p.insured), sort: this.BANDS },
      { k: 'igr', g: '關係人', name: '被保險人職業等級', f: p => (D.persons[p.insured] || {}).occGrade || '未填', sort: 'label' },
      { k: 'harea', g: '關係人', name: '要保人縣市區', f: p => this.placeOf(D.persons[p.holder] || {}) },
      { k: 'own', g: '業務', name: '負責業務', f: p => p.owner || '未填' },
      { k: 'deal', g: '業務', name: '成交業務', f: p => p.dealer || '未填' },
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
    this._stB = {}; this._stD = dims;
    const NOINFO = /^(未填|未知|未登錄|沒有|還沒有|—|地址資料不足|無)/, SMALL = this.ST_SMALL[S.scope] || [];
    let nHide = 0;
    const cards = dims.map(d => {
      const bs = this.stBuckets(d, items); this._stB[d.k] = bs;
      if (S.size === 'small' && !SMALL.includes(d.k)) return '';
      if (!bs.length || (bs.length === 1 && NOINFO.test(bs[0][0]))) { nHide++; if (!S.empty) return ''; }   // 這個項目沒有任何有值的資料：預設不呈現
      const max = Math.max(1, ...bs.map(b => b[1].length));
      return `<div class="card stc"><div class="sectitle small">${E(d.name)}${d.multi ? ' <span class="muted" title="一個人（或保單）可以同時屬於好幾項，所以各長條加起來可能超過 100%">（可重複計）</span>' : ''}</div>${bs.map(([l, a]) => {
        const on = S.pick && S.pick.d === d.k && S.pick.l === l;
        return `<button type="button" class="brow${on ? ' on' : ''}" data-d="${E(d.k)}" data-l="${E(l)}" title="${E(l)}：${a.length}（${total ? Math.round(100 * a.length / total) : 0}%）"><span class="bl">${E(l)}</span><span class="bt"><i style="width:${Math.max(2, Math.round(100 * a.length / max))}%"></i></span><span class="bn">${a.length.toLocaleString()}　${total ? Math.round(100 * a.length / total) : 0}%</span></button>`; }).join('') || '<span class="muted small">沒有資料</span>'}</div>`;
    }).join('');
    const fk = Object.keys(S.flt), flt = `<div class="bar small" id="stflt"><b>篩選條件</b><select id="fd"><option value="">＋ 加入條件…</option>${dims.filter(d => !(d.k in S.flt)).map(d => `<option value="${E(d.k)}">${E(d.name)}</option>`).join('')}</select><select id="fn" hidden title="是＝符合；不是＝排除"><option value="0">是</option><option value="1">不是</option></select><select id="fv" hidden></select>
      ${fk.map(k => { const d = dims.find(x => x.k === k), c = d && this.gcond(S.flt[k]); return d ? `<span class="chip gc${c.not ? ' not' : ''}">${E(d.name)}${c.not ? ' ≠ ' : ' ＝ '}${E(c.v.join('、'))}<button type="button" class="ghost sm cx" data-fx="${E(k)}" title="移除這個條件">✕</button></span>` : ''; }).join('')}
      ${fk.length ? `<button class="ghost sm" id="fclr">清除全部條件</button><span class="muted">從 ${all.toLocaleString()} 篩出 ${total.toLocaleString()}</span>` : '<span class="muted">可疊加多個條件（取交集），下面的統計、熱力圖都會跟著變</span>'}</div>`;
    const VIEWS = [['bar', '長條圖'], ['heat', '地圖熱力'], ['cross', '交叉表']], SIZES = [['big', '全部項目'], ['small', '精選項目（約 6 項）']], opts = (L, cur) => L.map(([k, n]) => `<option value="${k}"${cur === k ? ' selected' : ''}>${n}</option>`).join('');
    $('#main').innerHTML = `<div class="sttool"><span class="seg stsc">${this.ST_SCOPES.map(([k, n]) => `<button class="${S.scope === k ? '' : 'ghost'}" data-sc="${k}">${n}</button>`).join('')}</span><label class="stsel stscm"><span>範圍</span><select id="stscs">${opts(this.ST_SCOPES, S.scope)}</select></label><span class="grow"></span><label class="stsel"><span>呈現</span><select id="stvs">${opts(VIEWS, S.view)}</select></label>${S.view === 'bar' ? `<label class="stsel" title="全部項目＝這個範圍所有統計項目；精選＝只看最常用的約 6 項（只差在項目數量，數字算法一樣）"><span>項目</span><select id="stss">${opts(SIZES, S.size)}</select></label>${nHide || S.empty ? `<label class="chk small stemp" title="沒有任何資料的項目（例如全部未填）預設不顯示"><input type="checkbox" id="stempty"${S.empty ? ' checked' : ''}>含沒資料的項目${nHide ? '（' + nHide + '）' : ''}</label>` : ''}` : ''}</div>${flt}
      <div class="stats" style="grid-template-columns:repeat(${kpi.length},minmax(0,1fr))">${kpi.map(([v, t]) => `<div class="stat"><span class="big">${E(v)}</span><span class="muted small">${E(t)}</span></div>`).join('')}</div>
      ${S.view !== 'bar' ? '<div id="stheat"></div>' : `<div class="stcards">${total ? cards : '<p class="empty">這個範圍沒有資料</p>'}</div>`}
      <p class="muted small">全客戶＝要保人＋尚無保單的人（同人頁預設「客戶」）。性別沒填時依身分證第 2 碼推定（1 男、2 女），只用於統計與顯示，不會存進資料。點長條可看是誰。</p>`;
    const setSc = k => { S.scope = k; S.pick = null; S.n = 150; S.flt = {}; S.hx = { row: '', col: '' }; S.hg = ''; this.statsPage(); };
    $('#main').querySelectorAll('[data-sc]').forEach(b => b.onclick = () => setSc(b.dataset.sc));
    $('#stscs').onchange = e => setSc(e.target.value);
    $('#stvs').onchange = e => { S.view = e.target.value; S.pick = null; this.statsPage(); };
    const ss = $('#stss'); if (ss) ss.onchange = () => { S.size = ss.value; this.statsPage(); };
    const se = $('#stempty'); if (se) se.onchange = () => { S.empty = se.checked; this.statsPage(); };
    $('#main').querySelectorAll('[data-fx]').forEach(b => b.onclick = () => { delete S.flt[b.dataset.fx]; S.pick = null; this.statsPage(); });
    const fc = $('#fclr'); if (fc) fc.onclick = () => { S.flt = {}; S.pick = null; this.statsPage(); };
    const fd = $('#fd'), fv = $('#fv');
    fd.onchange = () => { const d = dims.find(x => x.k === fd.value); if (!d) { fv.hidden = true; $('#fn').hidden = true; return; } fv.innerHTML = '<option value="">選擇值…</option>' + this.stLabels(d, items).map(([l, n]) => `<option value="${E(l)}">${E(l)}（${n}）</option>`).join(''); fv.hidden = false; $('#fn').hidden = false; fv.focus(); };
    fv.onchange = () => { if (!fv.value || !fd.value) return; S.flt[fd.value] = { v: [fv.value], not: $('#fn').value === '1' }; S.pick = null; S.n = 150; this.statsPage(); };
    if (S.view !== 'bar') return this.stHeat(items, dims);
    $('#main').querySelectorAll('.brow').forEach(b => b.onclick = () => { S.pick = (S.pick && S.pick.d === b.dataset.d && S.pick.l === b.dataset.l) ? null : { d: b.dataset.d, l: b.dataset.l }; S.n = 150; $('#main').querySelectorAll('.brow').forEach(x => x.classList.toggle('on', !!S.pick && x.dataset.d === S.pick.d && x.dataset.l === S.pick.l)); this.stPick(); });
    if (S.pick) this.stPick();
  },

  /* ---- 熱力圖：①座標密度（人的範圍）②交叉表（任兩個統計項目）---- */
  stHeat(items, dims) {
    const S = this.st, box = $('#stheat'), isP = ['cust', 'holder', 'insured', 'bene'].includes(S.scope), key = it => it.id || it.no;
    let h = ''; this._stHM = null;
    if (S.view === 'heat') {
      const view = S.scope, gdim = dims.find(d => d.k === S.hg), unit = this.mpUnit(view);
      const panels = [['全部', items]]; if (gdim) this.stBuckets(gdim, items).slice(0, 6).forEach(([l, a]) => panels.push([l, a]));
      if (!this.mpHW().some(x => x[0] === this.mp.hw)) this.mp.hw = 'n';
      const wtd = this.mp.hw !== 'n', rs = panels.map(([l, a]) => [l, a, this.siteGroup(this.siteEntries(view, '', a).map(e => { if (wtd) e.w = this.mpWeight(e, view); return e; }), true)]), allp = rs[0][2];
      h += `<div class="card"><div class="bar small"><b>位置熱力圖</b><span class="muted">${items.length.toLocaleString()} ${unit}中，精準 ${allp.sites.filter(s => s.level === 'exact').reduce((n, s) => n + s.n, 0)}、約略（區）${allp.sites.filter(s => s.level !== 'exact').reduce((n, s) => n + s.n, 0)}、無法定位 ${allp.noloc.length}</span><span class="grow"></span><label title="熱力的深淺依什麼加權（與「地點」頁共用）">加權 <select id="hhw">${this.mpHW().map(([k, n]) => `<option value="${k}"${this.mp.hw === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>${this.tileSel()}<label>分開看 <select id="hg"><option value="">不分（全部一張）</option>${dims.filter(d => !d.multi).map(d => `<option value="${E(d.k)}"${d.k === S.hg ? ' selected' : ''}>${E(d.name.replace(/（.*?）/g, ''))}</option>`).join('')}</select></label></div>`;
      if (!allp.sites.length) h += '<p class="empty">目前範圍內沒有可定位的地址（沒有座標、地址也解析不出縣市區）。</p>';
      else h += `<div class="hmgrid">${rs.map(([l, a, r], i) => `<figure class="hmf"><figcaption class="small"><b>${E(l)}</b> <span class="muted">${a.length.toLocaleString()} ${unit}；可定位 ${r.sites.reduce((n, s) => n + s.n, 0).toLocaleString()}</span></figcaption><div class="gm gmh" id="sthm${i}" style="height:300px"></div></figure>`).join('')}</div>`;
      h += `<p class="muted small">這是真的地圖（可拖曳、縮放）。顏色由淡黃到深紅，越紅越密；每張圖各自以最密處為最紅，所以不同圖的顏色不能直接比數量，請看標題的數量。沒有精準座標的人，用所在行政區的中心點代表，會在該區中心形成一團紅，只代表「這區有幾位」，不是住處。</p></div>`;
      this._stHM = { rs, ok: allp.sites.length > 0, wtd };
    }
    let rk, ck, rd, cd, rb, cb;
    if (S.view === 'cross') {
    rk = (dims.find(d => d.k === S.hx.row) || dims.find(d => d.k === 'area') || dims[0]).k;
    ck = (dims.find(d => d.k === S.hx.col && d.k !== rk) || dims.find(d => d.k !== rk && d.k === 'gender') || dims.find(d => d.k !== rk)).k;
    rd = dims.find(d => d.k === rk); cd = dims.find(d => d.k === ck); rb = this.stBuckets(rd, items); cb = this.stBuckets(cd, items).slice(0, 9);
    const cs = cb.map(([, a]) => new Set(a.map(key)));
    const cell = rb.map(([, a]) => cs.map(s => a.reduce((n, it) => n + (s.has(key(it)) ? 1 : 0), 0)));
    const mx = Math.max(1, ...cell.flat()), opt = (cur, ex) => dims.filter(d => d.k !== ex).map(d => `<option value="${E(d.k)}"${d.k === cur ? ' selected' : ''}>${E(d.name.replace(/（.*?）/g, ''))}</option>`).join('');
    const fold = l => /^其他（\d+ 種）$/.test(l);
    h += `<div class="card"><div class="bar small"><b>交叉表熱力圖</b><label>列 <select id="hxr">${opt(rk, ck)}</select></label><label>欄 <select id="hxc">${opt(ck, rk)}</select></label><span class="muted">格子裡是數量，顏色由淡黃到深紅，越紅越多；點格子到對應頁面看是誰</span></div>
      <div class="tablewrap"><table class="xt"><thead><tr><th></th>${cb.map(([l]) => `<th>${E(l)}</th>`).join('')}<th>合計</th></tr></thead><tbody>${rb.map(([rl, a], i) => `<tr><th>${E(rl)}</th>${cell[i].map((v, j) => { const t = v ? 0.12 + 0.88 * v / mx : 0, k = Math.round(t * 255) * 4, RP = GeoMap.ramp(), ok = v && !fold(rl) && !fold(cb[j][0]); return `<td class="${ok ? 'xc' : ''}" style="${v ? `background:rgba(${Math.round(RP[k])},${Math.round(RP[k + 1])},${Math.round(RP[k + 2])},${Math.max(.6, RP[k + 3] / 255).toFixed(2)});color:${t > 0.7 ? '#fff' : 'inherit'}` : ''}"${ok ? ` data-xi="${i}" data-xj="${j}" title="${E(rl)} × ${E(cb[j][0])}：${v}"` : ''}>${v || ''}</td>`; }).join('')}<td class="muted">${a.length}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted small">${S.scope === 'family' || S.scope === 'policy' ? '' : '可複選的項目，一個人會出現在多格。'}欄最多列 9 種；「其他」與合計欄不能點。</p></div>`;
    }
    box.innerHTML = h;
    if (this._stHM && this._stHM.ok) {
      const wtd = this._stHM.wtd, bounds = this._stHM.rs[0][2].sites.map(x => ({ lat: x.lat, lng: x.lng }));
      this._stHM.rs.forEach(([l, a, r], i) => {
        const el = $('#sthm' + i); if (!el) return;
        const m = this.gmake(el, { onFit: () => m.fit(bounds) }, 'sth' + i);
        const mxw = Math.max(0, ...r.sites.map(x => x.w)); m.setMarkers(r.sites.map(x => ({ id: x.key, lat: x.lat, lng: x.lng, w: wtd ? x.w : x.n, r: x.level === 'exact' ? 24 : x.level === 'dist' ? 56 : 90 }))); m.setHeatInfo({ what: this.mpHW().find(x => x[0] === this.mp.hw)[1], hi: mxw ? (wtd ? this.mpFmt(mxw) : mxw.toLocaleString() + ' ' + this.mpUnit(this.st.scope)) : '' }); m.setHeat(true); m.fit(bounds);
      });
      this.tileBind(box);
    }
    const hw = $('#hhw'); if (hw) hw.onchange = () => { this.mp.hw = hw.value; this.statsPage(); };
    const hg = $('#hg'); if (hg) hg.onchange = () => { S.hg = hg.value; this.statsPage(); };
    const hxr = $('#hxr'); if (hxr) { hxr.onchange = e => { S.hx.row = e.target.value; this.statsPage(); }; $('#hxc').onchange = e => { S.hx.col = e.target.value; this.statsPage(); }; }
    box.querySelectorAll('td.xc').forEach(td => td.onclick = () => {
      const rl = rb[+td.dataset.xi][0], cl = cb[+td.dataset.xj][0];
      this.stJump(S.scope, { ...S.flt, [rk]: rl, [ck]: cl }, rd.name + ' × ' + cd.name, `${rl} × ${cl}`);
    });
  },

  /* 被點選的長條是哪些項目：小窗（桌機置中、手機從下方滑出）；✕／Esc／點背景關閉。關閉不重畫整頁。 */
  stClose(keep) {
    const m = document.getElementById('stmodal'); if (m) m.remove();
    if (!keep && this.st.pick) { this.st.pick = null; document.querySelectorAll('#main .brow.on').forEach(x => x.classList.remove('on')); }
  },
  stPick() {
    const S = this.st;
    const bs = S.pick && this._stB && this._stB[S.pick.d], hit = bs && bs.find(x => x[0] === S.pick.l);
    if (!hit) { this.stClose(true); return; }
    let m = document.getElementById('stmodal');
    if (!m) {
      m = document.createElement('div'); m.id = 'stmodal'; m.className = 'pmodal stmodal';
      m.innerHTML = '<div class="pm-card" role="dialog" aria-modal="true"><div id="stpick" class="stpk"></div></div>';
      m.addEventListener('click', e => { if (e.target === m) this.stClose(); });
      document.body.appendChild(m);
      if (!this._stEsc) { this._stEsc = 1; document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.getElementById('stmodal')) { e.preventDefault(); this.stClose(); } }); }
    }
    const box = m.querySelector('#stpick');
    const D = Store.data, arr = hit[1], dim = (this._stD || this.stDims(S.scope)).find(d => d.k === S.pick.d);
    const label = it => S.scope === 'family' ? `<a href="#" data-g="${E(it.id)}"><b>${E(it.name)}</b></a> <span class="muted small">${it.members.length} 人</span>`
      : S.scope === 'policy' ? `<a href="#" data-pol="${E(it.no)}"><b>${E(it.no)}</b></a> <span class="muted small">${E((D.persons[it.holder] || {}).name || '')}</span>`
      : `<a href="#" data-p="${E(it.id)}"><b>${E(it.name || '(未填姓名)')}</b></a>`;
    box.innerHTML = `<div class="pm-bar"><b>${E(dim ? dim.name : '')}＝${E(S.pick.l)}</b><span class="muted small">${arr.length.toLocaleString()} ${S.scope === 'policy' ? '張' : S.scope === 'family' ? '個' : '位'}</span><span class="grow"></span><button class="ghost sm" id="stx" title="關閉（Esc）" aria-label="關閉">✕</button></div>
      <div class="bar stgo"><button id="stgo">到${{ person: '人頁', policy: '保單頁', family: '家庭頁' }[this.sfKind(S.scope)]}看這 ${arr.length.toLocaleString()} ${S.scope === 'policy' ? '張' : S.scope === 'family' ? '個' : '位'}（套用為篩選）</button></div>
      <div class="stlist">${arr.slice(0, S.n).map(it => `<div class="row">${label(it)}</div>`).join('')}${arr.length > S.n ? `<button class="ghost sm" id="stmore">顯示更多（還有 ${(arr.length - S.n).toLocaleString()}）</button>` : ''}</div>`;
    $('#stx').onclick = () => this.stClose();
    $('#stgo').onclick = () => this.stGo();
    const mo = $('#stmore'); if (mo) mo.onclick = () => { S.n += 150; this.stPick(); };
    box.querySelectorAll('[data-p]').forEach(a => a.onclick = e => { e.preventDefault(); this.sel = a.dataset.p; this.pq.q = ''; this.pq.all = true; this.pdet = true; this.pv = 'person'; this.lens = 'overview'; this.show('people'); });
    box.querySelectorAll('[data-g]').forEach(a => a.onclick = e => { e.preventDefault(); this.hm.view = 'group'; this.hm.sel = a.dataset.g; this.show('family'); });
    box.querySelectorAll('[data-pol]').forEach(a => a.onclick = e => { e.preventDefault(); this.lq.q = a.dataset.pol; this.show('policies'); });
  },
});
