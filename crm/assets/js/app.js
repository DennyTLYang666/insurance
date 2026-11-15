/* 畫面：入口＝人事物（人／家庭／保單三種視圖）· 地點（地圖／清單樹）· 統計 · 排程 · 分派 · 表格 · 資料；最上方有一組全域篩選（gfilter.js）。所有寫入都走 Store.set，所以每次修改都有記錄。 */
const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s, r = document) => r.querySelector(s);
const lines = t => t.split('\n').map(x => x.trim()).filter(Boolean);
const ROLE = { holder: '要保人', insured: '被保險人', bene: '受益人' };

const App = {
  tab: 'data', sel: null, msg: '',
  pq: { q: '', role: '', miss: '', n: 200 }, lq: { q: '', f: '', n: 200 },

  init() {
    document.querySelectorAll('#nav [data-tab]').forEach(b => b.onclick = () => this.show(b.dataset.tab, true));
    window.addEventListener('resize', () => { if (this._fh) this._fh(); });
    Store.on(k => { if (k === 'edit') this.light(); else this.render(); });
    this.show('data');
  },
  /* keep＝來自導覽按鈕：留在人事物原本的視圖；其他地方跳到「人」時一律切到人視圖 */
  show(t, keep) { if (t === 'people' && !keep) this.pv = 'person'; this.tab = t; this.render(); },
  /* 舊的頁籤名稱（保單／家庭／地圖／區域）對應到新的導覽 */
  normTab() {
    const m = { policies: ['people', 'policy'], family: ['people', 'family'], geo: ['place', 'tree'], map: ['place', 'map'] }[this.tab];
    if (m) { this.tab = m[0]; if (m[0] === 'people') this.pv = m[1]; else this.pl.mode = m[1]; }
  },
  render() {
    this.normTab();
    document.querySelectorAll('#nav [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === this.tab));
    this.status();
    this.gtopRender();
    this.renderBody();
    if (this.badge) this.badge();
    if (this.badgeFam) this.badgeFam();
  },
  renderBody() {
    if (this.gmKill) this.gmKill();
    const f = { people: { person: this.people, family: this.homePage, policy: this.policies }[this.pv] || this.people, place: this.placePage, schedule: this.schedule, stats: this.statsPage, assign: this.assign, table: this.tablePage, data: this.dataPage }[this.tab];
    f.call(this);
  },
  status() {
    const D = Store.data;
    $('#status').textContent = D ? `${Object.keys(D.persons).length} 人 · ${Object.keys(D.policies).length} 張保單${Store.dirty ? ' · ⚠ 有尚未匯出的修改' : ''}` : '尚未載入資料';
  },
  light() { this.status(); if (this.gtopLight) this.gtopLight(); if (this.tab === 'place' && this.mpRefresh) this.mpRefresh(); if (this.tab === 'people' && this.pv === 'person') this.peopleLight();
    if (this.tab === 'schedule') { this.scBody(); this.badge(); } if (this.tab === 'data') this.logList(); if (this.tab === 'assign') this.asBody();
    if (this.tab === 'people' && this.pv === 'family' && this.hmList) this.hmList(); if (this.badgeFam) this.badgeFam(); },
  /* 載入新資料時，把全域篩選、地圖選取等畫面狀態歸零（舊的 id 在新資料裡沒有意義） */
  resetView() {
    this.pv = 'person'; this.gf = { q: '', loc: null, ids: null, idsLabel: '', pc: {}, lc: {} }; this.sf = null;
    Object.assign(this.mp, { sel: new Set(), open: '', pick: '', v: null, q: '', kind: '' }); this.pl.mode = 'map'; this._gc = null;
  },
  need() {
    if (Store.data) return false;
    $('#main').innerHTML = '<p class="empty">尚未載入資料，請先到「資料」頁載入加密檔，或載入示範資料。</p>';
    return true;
  },

  /* ---------- 保單 ---------- */
  lsel: new Set(), lpend: null, lopen: new Set(),
  LQ0: { st: '', kind: '', pay: '', yr: '', ser: '', role: '', own: '', deal: '', bene: '', who: '', sort: 'no' },
  /* 篩選選項（依目前資料的實際內容產生） */
  polOpts() {
    const D = Store.data; if (this._po && this._po.D === D) return this._po;
    const st = new Set(), pay = new Set(), yr = new Set(), own = new Set(), deal = new Set(), kinds = new Set();
    Object.values(D.policies).forEach(p => {
      st.add(p.status || ''); pay.add(p.payMode || ''); yr.add((p.start || '').slice(0, 4)); own.add(p.owner || ''); deal.add(p.dealer || '');
    });
    if (typeof Coverage !== 'undefined' && Coverage.ok()) Object.values(D.policies).forEach(p => (p.items || []).forEach(i => kinds.add(Coverage.kindOf(i.name))));
    const srt = s => [...s].filter(Boolean).sort((a, b) => String(a).localeCompare(String(b), 'zh-Hant'));
    return (this._po = { D, st: srt(st), pay: srt(pay), yr: srt(yr).reverse(), own: srt(own), deal: srt(deal), kinds: srt(kinds) });
  },
  polYears(p) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(p.start || ''); if (!m) return null; const t = this.today(), y = +t.slice(0, 4) - +m[1] - ((t.slice(5) < m[2] + '-' + m[3]) ? 1 : 0); return y; },
  policies() {
    if (this.need()) return;
    const q = Object.assign(this.lq, { ...this.LQ0, ...this.lq }), O = this.polOpts();
    const sel = (id, label, val, opts) => `<label class="fl small"><span class="muted">${label}</span><select id="${id}">${opts.map(([v, t]) => `<option value="${E(v)}"${val === v ? ' selected' : ''}>${E(t)}</option>`).join('')}</select></label>`;
    const un = (all, none) => [['', all], ['__none', none]];
    $('#main').innerHTML = `<div class="bar"><input id="lq" type="search" placeholder="搜尋 保單號碼／人名／業務／商品" value="${E(q.q)}" size="30">
      <label class="fl small"><span class="muted">待補</span><select id="lf"><option value="">全部</option><option value="noOwner"${q.f === 'noOwner' ? ' selected' : ''}>負責業務未填</option><option value="noDealer"${q.f === 'noDealer' ? ' selected' : ''}>成交業務未填</option></select></label>
      <button class="ghost sm" id="lclr">清除篩選</button><span id="lcount" class="muted"></span>${this.sfChip('policy')}</div>
      <div class="bar fbar">
        ${sel('f-st', '狀態', q.st, [['', '全部'], ['__on', '有效（計入保障）'], ['__off', '失效／終止等'], ...O.st.map(x => [x, x])])}
        ${sel('f-kind', '險種', q.kind, [['', '全部'], ...O.kinds.map(x => [x, x])])}
        ${sel('f-role', '主／附約', q.role, [['', '全部'], ['rider', '有附約'], ['main', '只有主約']])}
        ${sel('f-pay', '繳別', q.pay, [['', '全部'], ...O.pay.map(x => [x, x])])}
        ${sel('f-yr', '始期年', q.yr, [['', '全部'], ['__none', '未填'], ...O.yr.map(x => [x, x + ' 年'])])}
        ${sel('f-ser', '保單年資', q.ser, [['', '全部'], ['0', '未滿 1 年'], ['1', '1～4 年'], ['5', '5～9 年'], ['10', '10～19 年'], ['20', '20 年以上']])}
        ${sel('f-who', '要保人／被保險人', q.who, [['', '全部'], ['same', '同一人'], ['diff', '不同人'], ['minor', '被保險人未成年']])}
        ${sel('f-bene', '受益人', q.bene, [['', '全部'], ['none', '未填'], ['has', '已填'], ['temp', '含尚未建檔的人']])}
        ${sel('f-own', '負責業務', q.own, [['', '全部'], ['__none', '未填'], ...O.own.map(x => [x, x])])}
        ${sel('f-deal', '成交業務', q.deal, [['', '全部'], ['__none', '未填'], ...O.deal.map(x => [x, x])])}
        ${sel('f-sort', '排序', q.sort, [['no', '保單號碼'], ['new', '始期（新→舊）'], ['old', '始期（舊→新）'], ['holder', '要保人姓名']])}
      </div><div id="lbatch" class="card batch"></div><div id="ltable" class="tablewrap"></div>`;
    const go = () => { q.n = 200; this.lpend = null; this.policyTable(); };
    $('#lq').oninput = e => { q.q = e.target.value; go(); };
    $('#lf').onchange = e => { q.f = e.target.value; go(); };
    Object.keys(this.LQ0).forEach(k => { const el = $('#f-' + k); if (el) el.onchange = e => { q[k] = e.target.value; go(); }; });
    $('#lclr').onclick = () => { Object.assign(q, { q: '', f: '', ...this.LQ0 }); this.policies(); };
    this.sfBind($('#main'), () => this.policies());
    this.policyTable();
  },
  policyList() {
    const D = Store.data, q = Object.assign(this.lq, { ...this.LQ0, ...this.lq }), kw = q.q.trim().toLowerCase(), nm = id => (D.persons[id] || {}).name || id || '';
    const age = id => { const x = D.persons[id]; return x ? Model.age(x.birth) : null; }, cov = typeof Coverage !== 'undefined' && Coverage.ok();
    const eq = (v, want) => want === '' || (want === '__none' ? !v : v === want);
    const sf = this.sfFor('policy');
    const arr = Object.values(D.policies).filter(p => {
      if (sf && !sf.has(p.no)) return false;
      if (q.f === 'noOwner' && p.owner) return false;
      if (q.f === 'noDealer' && p.dealer) return false;
      if (q.st === '__on' ? !Coverage.inForce(p.status) : q.st === '__off' ? Coverage.inForce(p.status) : q.st && p.status !== q.st) return false;
      if (!eq(p.payMode, q.pay) || !eq(p.owner, q.own) || !eq(p.dealer, q.deal)) return false;
      if (q.yr && (q.yr === '__none' ? p.start : (p.start || '').slice(0, 4) !== q.yr)) return false;
      if (q.role === 'rider' && (p.items || []).length < 2) return false;
      if (q.role === 'main' && (p.items || []).length >= 2) return false;
      if (q.kind && (!cov || !(p.items || []).some(i => Coverage.kindOf(i.name) === q.kind))) return false;
      if (q.ser !== '') { const y = this.polYears(p); if (y == null) return false; const lo = +q.ser, hi = { 0: 0, 1: 4, 5: 9, 10: 19, 20: 999 }[q.ser]; if (y < lo || y > hi) return false; }
      if (q.who === 'same' && p.insured !== p.holder) return false;
      if (q.who === 'diff' && p.insured === p.holder) return false;
      if (q.who === 'minor') { const a = age(p.insured); if (a == null || a >= 18) return false; }
      const b = p.beneficiaries || [];
      if (q.bene === 'none' && b.length) return false;
      if (q.bene === 'has' && !b.length) return false;
      if (q.bene === 'temp' && !b.some(x => Model.isTemp(x) && !(D.persons[x] || {}).birth)) return false;
      return !kw || [p.no, nm(p.holder), nm(p.insured), p.dealer, p.owner, ...(p.items || []).map(i => i.name)].join(' ').toLowerCase().includes(kw);
    });
    const by = { no: (a, b) => a.no.localeCompare(b.no), new: (a, b) => (b.start || '').localeCompare(a.start || ''), old: (a, b) => (a.start || '9').localeCompare(b.start || '9'), holder: (a, b) => nm(a.holder).localeCompare(nm(b.holder), 'zh-Hant') };
    return q.sort === 'no' ? arr : arr.sort(by[q.sort]);
  },
  policyTable() {
    const D = Store.data, q = this.lq, nm = id => (D.persons[id] || {}).name || id || '', arr = this.policyList(), sel = this.lsel, cov = typeof Coverage !== 'undefined' && Coverage.ok();
    $('#lcount').textContent = `${arr.length} 張`;
    $('#ltable').innerHTML = `<table class="ptab"><thead><tr><th><input type="checkbox" id="lall" title="勾選／取消這一頁顯示的"></th><th>保單號碼</th><th>要保人</th><th>被保險人</th><th>狀態</th><th>始期</th><th>繳別</th><th>險種</th><th>成交業務</th><th>負責業務</th><th>保險項目（點空白處看詳細）</th></tr></thead><tbody>${
      arr.slice(0, q.n).map(p => { const open = this.lopen.has(p.no), on = !cov || Coverage.inForce(p.status);
        return `<tr data-no="${E(p.no)}" class="prow${open ? ' open' : ''}"><td><input type="checkbox" data-sel="${E(p.no)}"${sel.has(p.no) ? ' checked' : ''}></td><td><b>${E(p.no)}</b></td><td><a href="#" data-p="${E(p.holder)}">${E(nm(p.holder))}</a></td>
        <td>${p.insured === p.holder ? '<span class="muted">同要保人</span>' : `<a href="#" data-p="${E(p.insured)}">${E(nm(p.insured))}</a>`}</td>
        <td><span class="chip${on ? '' : ' gray'}">${E(p.status || '—')}</span></td><td>${E(p.start)}</td><td>${E(p.payMode)}</td>
        <td class="small">${cov ? E([...new Set((p.items || []).map(i => Coverage.kindOf(i.name)))].join('、')) : ''}</td>
        <td><input data-f="dealer" value="${E(p.dealer)}" placeholder="未填"></td>
        <td><input data-f="owner" value="${E(p.owner)}" placeholder="未填（視為管理者）"></td>
        <td class="small"><a href="#" data-det="${E(p.no)}">${open ? '▾' : '▸'} ${E((p.items || []).map(i => i.name + (i.amount ? ' ' + i.amount : '')).join('；'))}</a></td></tr>${open && this.policyDetail ? `<tr class="det"><td></td><td colspan="10">${this.policyDetail(p)}</td></tr>` : ''}`; }).join('')
      || '<tr><td colspan="11" class="muted">沒有符合的保單</td></tr>'}</tbody></table>${arr.length > q.n ? `<button id="lmore">顯示更多（還有 ${arr.length - q.n}）</button>` : ''}`;
    const T = $('#ltable'), flip = n => { if (this.lopen.has(n)) this.lopen.delete(n); else this.lopen.add(n); this.policyTable(); };
    T.querySelectorAll('input[data-f]').forEach(i => i.onchange = () => Store.set('policies', i.closest('tr').dataset.no, i.dataset.f, i.value.trim()));
    T.querySelectorAll('a[data-det]').forEach(x => x.onclick = e => { e.preventDefault(); flip(x.dataset.det); });
    T.querySelectorAll('tr.prow').forEach(r => r.onclick = e => { if (e.target.closest('input,a,button,select,textarea,label')) return; flip(r.dataset.no); });   // 空白處也能展開
    T.querySelectorAll('a[data-p]').forEach(a => a.onclick = e => { e.preventDefault(); this.sel = a.dataset.p; this.show('people'); });
    T.querySelectorAll('input[data-sel]').forEach(c => c.onchange = () => { if (c.checked) sel.add(c.dataset.sel); else sel.delete(c.dataset.sel); this.batchBar(arr); });
    $('#lall').onchange = e => { T.querySelectorAll('input[data-sel]').forEach(c => { c.checked = e.target.checked; if (c.checked) sel.add(c.dataset.sel); else sel.delete(c.dataset.sel); }); this.batchBar(arr); };
    const m = $('#lmore'); if (m) m.onclick = () => { q.n += 200; this.policyTable(); };
    this.batchBar(arr);
  },
  batchBar(arr) {
    const box = $('#lbatch'), sel = this.lsel, P = this.lpend, FN = { owner: '負責業務', dealer: '成交業務' };
    box.innerHTML = `<div class="bar small">已勾選 <b>${sel.size}</b> 張　目前篩選 <b>${arr.length}</b> 張　<button class="ghost sm" id="bpick">勾選目前篩選的全部</button><button class="ghost sm" id="bclr">清除勾選</button></div>
      <div class="bar small">批次設定：<select id="bfield"><option value="owner">負責業務</option><option value="dealer">成交業務</option></select> 改為
        <input id="bval" placeholder="（留空＝清空）" value="${E(P ? P.val : '')}" size="14">
        <button id="bsel"${sel.size ? '' : ' disabled'}>套用到已勾選</button><button class="ghost" id="ball"${arr.length ? '' : ' disabled'}>套用到目前篩選的全部</button></div>
      ${P ? `<div class="bar small warnc">將把 <b>${P.nos.length}</b> 張保單的「${FN[P.field]}」改為「${E(P.val) || '（清空）'}」，每張都會留記錄、可回復。<button id="bok">確定</button><button class="ghost" id="bno">取消</button></div>` : ''}
      <div id="bmsg" class="small muted">${E(this.bmsg || '')}</div>`;
    if (P) $('#bfield').value = P.field;
    $('#bpick').onclick = () => { arr.forEach(p => sel.add(p.no)); this.policyTable(); };
    $('#bclr').onclick = () => { sel.clear(); this.lpend = null; this.policyTable(); };
    const ask = nos => { this.bmsg = ''; this.lpend = { nos, field: $('#bfield').value, val: $('#bval').value.trim() }; this.batchBar(arr); };
    $('#bsel').onclick = () => ask([...sel].filter(n => Store.data.policies[n]));
    $('#ball').onclick = () => ask(arr.map(p => p.no));
    if (P) {
      $('#bno').onclick = () => { this.lpend = null; this.batchBar(arr); };
      $('#bok').onclick = () => { const n = Store.setMany('policies', P.nos, P.field, P.val, '批次'); this.lpend = null; this.bmsg = `已修改 ${n} 張（原本就是這個值的 ${P.nos.length - n} 張略過）`; this.policyTable(); };
    }
  },

  /* ---------- 資料 ---------- */
  dataPage() {
    const D = Store.data;
    $('#main').innerHTML = `<div class="card"><h2>載入</h2>
      <p class="small muted">資料只以加密檔存在，網頁程式裡沒有任何個資；密碼只留在這個分頁的記憶體，關閉就消失。這一版不會自動重讀，每次開啟請重新選檔。</p>
      <div class="bar"><input type="file" id="ffile" accept=".crmv"><input type="password" id="fpw" placeholder="密碼" autocomplete="off"><button id="fopen">載入</button>
      <span class="grow"></span><button id="fdemo" class="ghost">載入示範資料（虛構）</button></div></div>
      <div class="card"><h2>匯出</h2><p class="small muted">修改只在記憶體裡，必須匯出成新的加密檔才會保留。請沿用原檔名另存新檔，不要覆蓋唯一的備份。</p>
      <div class="bar"><input type="password" id="epw" placeholder="加密密碼" autocomplete="off" value="${E(Store.pw)}"><button id="eexp"${D ? '' : ' disabled'}>匯出加密檔</button></div></div>
      ${this.relImportCard ? this.relImportCard() : ''}
      <div class="card"><h2>改動記錄 <span class="muted small">（目前只有管理者；內含個資）</span></h2><div id="logbox"></div></div>
      <p id="msg" class="small">${E(this.msg)}</p>`;
    const say = t => { this.msg = t; $('#msg').textContent = t; };
    $('#fopen').onclick = async () => {
      const f = $('#ffile').files[0], pw = $('#fpw').value;
      if (!f) return say('請先選擇加密檔');
      try { say('解密中…'); this.sel = null; await Store.importFile(await f.arrayBuffer(), pw); this.resetView(); this.tab = 'people'; this.render(); }
      catch (e) { say(e.message); }
    };
    $('#fdemo').onclick = () => { this.sel = null; Store.load(Demo.make()); this.resetView(); this.tab = 'people'; this.render(); };
    $('#eexp').onclick = async () => {
      const pw = $('#epw').value;
      try {
        const buf = await Store.exportFile(pw);
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf]));
        a.download = 'crm-' + Store.now().slice(0, 10).replace(/-/g, '') + '.crmv'; a.click();
        Store.pw = pw; Store.dirty = false; this.status(); say('已匯出。請確認檔案可以重新載入後，再刪除舊檔。');
      } catch (e) { say(e.message); }
    };
    this.logList(); if (this.bindRelImport) this.bindRelImport();
  },
  logList() {
    const box = $('#logbox'); if (!box) return;
    const D = Store.data;
    if (!D) { box.innerHTML = '<p class="muted small">尚未載入</p>'; return; }
    const nm = o => { const [k, id] = o.split('/'); const x = D[k] && D[k][id]; return k === 'persons' ? (x ? x.name : id) : id; };
    const cut = v => { const s = Array.isArray(v) ? v.join('、') : (v && typeof v === 'object') ? JSON.stringify(v) : String(v); return s.length > 24 ? s.slice(0, 24) + '…' : s; };
    const L = D.log.slice(-100).reverse();
    box.innerHTML = L.length ? `<div class="tablewrap"><table><thead><tr><th></th><th>#</th><th>時間</th><th>物件</th><th>欄位</th><th>舊值 → 新值</th><th>來源</th></tr></thead><tbody>${L.map(e =>
      `<tr><td><input type="checkbox" data-id="${e.id}"${(e.field === '(新增)' || e.field === '(刪除)') && !/^(relations|groups|tasks|dismissed)\//.test(e.obj) ? ' disabled' : ''}></td><td>${e.id}</td><td>${E(e.ts)}</td><td>${E(nm(e.obj))}</td><td>${E(e.field)}</td><td>${E(cut(e.old))} → ${E(cut(e.new))}</td><td>${E(e.source)}</td></tr>`).join('')}</tbody></table></div>
      <button id="lrev">回復勾選的改動</button> <span class="small muted">只顯示最近 100 筆；回復＝把欄位寫回舊值，並新增一筆記錄。</span>` : '<p class="muted small">還沒有改動</p>';
    const b = $('#lrev'); if (b) b.onclick = () => {
      const ids = [...box.querySelectorAll('input:checked')].map(i => +i.dataset.id);
      if (ids.length) { const n = Store.revert(ids); this.msg = `已回復 ${n} 個欄位`; }
    };
  },
};
window.addEventListener('DOMContentLoaded', () => App.init());
