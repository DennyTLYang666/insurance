/* 人頁清單的「變窄與變寬」（概念圖 G）：客戶 → 區域 → 年齡層 → 30 天內事件，每一步顯示剩下幾人；
 * 最後可「含家人」把名單變寬到同保單、有關係（依白名單）、同群組的人。條件只是畫面篩選，不存進資料檔。 */
Object.assign(App, {
  pf: { city: '', band: '', evt: '', wide: false },
  ui: { fil: true, lst: true, hint: false },
  /* 右下角浮動「＋」：點開小面板、再點或按 Esc 收起 */
  fabWire() {
    const b = $('#fab'), p = $('#fabpanel'); if (!b || !p) return;
    b.onclick = () => { p.hidden = !p.hidden; b.textContent = p.hidden ? '＋' : '×'; if (!p.hidden) { const i = p.querySelector('input,select'); if (i) i.focus(); } };
    p.onkeydown = e => { if (e.key === 'Escape') { p.hidden = true; b.textContent = '＋'; } };
  },
  BANDS: ['30 歲以下', '30–39 歲', '40–49 歲', '50–59 歲', '60–69 歲', '70 歲以上', '未填生日'],
  FEVT: { 生日: '30 天內生日', 加歲: '30 天內加歲', 繳費: '30 天內繳費' },
  bandOf(age) { if (age == null) return '未填生日'; if (age < 30) return '30 歲以下'; if (age >= 70) return '70 歲以上'; const lo = Math.floor(age / 10) * 10; return `${lo}–${lo + 9} 歲`; },
  placeOf(p) { const g = this.geoOf(p); return g.city ? g.city + g.dist : '未填地址'; },
  evtSet(kind) {
    const today = this.today(), to = SD.iso(SD.addDays(SD.parse(today), 30)), out = new Set();
    this.autoEvents(today, to, new Set([kind])).forEach(e => out.add(e.on.type === 'policy' ? (Store.data.policies[e.on.id] || {}).holder : e.on.id));
    return out;
  },

  people() {
    if (this.need()) return;
    const q = this.pq, f = this.pf;
    const u = this.ui;
    $('#main').innerHTML = `<div class="p360">
      <aside><div class="stack">
        <div class="bar small"><button class="ghost sm" id="ftoggle" title="收合／展開篩選">${u.fil ? '▾' : '▸'} 篩選</button><span id="pcount" class="muted small"></span></div>
        <div id="psf" class="small"></div>
        <div id="pfilters" class="stack"${u.fil ? '' : ' hidden'}>
        <input id="pq" type="search" placeholder="搜尋 姓名／身分證／電話／地址" value="${E(q.q)}">
        <select id="prole"><option value="">客戶（要保人或尚無保單）</option>${Object.entries(ROLE).map(([k, v]) => `<option value="${k}"${q.role === k ? ' selected' : ''}>${v}</option>`).join('')}<option value="all"${q.role === 'all' ? ' selected' : ''}>全部的人</option><option value="temp"${q.role === 'temp' ? ' selected' : ''}>無身分證（暫時 ID）</option></select>
        <select id="pmiss"><option value="">完整度不限</option>${Model.FIELDS.map(x => `<option value="${x}"${q.miss === x ? ' selected' : ''}>缺${x}</option>`).join('')}</select>
        <select id="pcity"></select><select id="pband"></select>
        <select id="pevt"><option value="">事件不限</option>${Object.entries(this.FEVT).map(([k, v]) => `<option value="${k}"${f.evt === k ? ' selected' : ''}>${v}</option>`).join('')}</select>
        <label class="chk small"><input type="checkbox" id="pwide"${f.wide ? ' checked' : ''}>含家人（同保單、有關係、同群組）</label></div>
        <div id="pfun" class="small fun"></div>
        <button class="ghost sm" id="ltoggle" title="收合／展開清單">${u.lst ? '▾' : '▸'} 清單</button></div>
        <div id="plist" class="list"${u.lst ? '' : ' hidden'}></div></aside>
      <section id="pright"></section>
      <button class="fab" id="fab" title="新增人">＋</button>
      <div class="fabpanel" id="fabpanel" hidden><b class="small">新增人</b><div class="bar"><input id="pnew" class="grow" placeholder="姓名"><button id="padd">新增</button></div></div></div>`;
    $('#ftoggle').onclick = () => { u.fil = !u.fil; this.people(); };
    $('#ltoggle').onclick = () => { u.lst = !u.lst; this.people(); };
    this.fabWire();
    const redo = () => { q.n = 200; this.peopleList(); };
    $('#pq').oninput = e => { q.q = e.target.value; redo(); };
    $('#prole').onchange = e => { q.role = e.target.value; redo(); };
    $('#pmiss').onchange = e => { q.miss = e.target.value; redo(); };
    $('#pcity').onchange = e => { f.city = e.target.value; redo(); };
    $('#pband').onchange = e => { f.band = e.target.value; redo(); };
    $('#pevt').onchange = e => { f.evt = e.target.value; redo(); };
    $('#pwide').onchange = e => { f.wide = e.target.checked; redo(); };
    $('#padd').onclick = () => {
      const v = $('#pnew').value.trim();
      if (v) { q.role = 'all'; q.q = ''; this.sel = Store.addPerson(v); this.lens = 'overview'; this.tab = 'people'; this.render(); }
    };
    this.peopleList(); this.peopleRight();
  },

  peopleList() {
    const D = Store.data, ix = Store.idx, q = this.pq, f = this.pf, kw = q.q.trim().toLowerCase();
    const rolesOf = id => ix.roles[id] || { holder: [], insured: [], bene: [] }, sf = this.sfFor('person');
    $('#psf').innerHTML = this.sfChip('person'); this.sfBind($('#psf'), () => { this.peopleList(); });
    let arr = Object.values(D.persons).filter(p => {
      const r = rolesOf(p.id);
      if (sf && !sf.has(p.id)) return false;
      if (kw && !this.pkw(p).includes(kw)) return false;
      if (q.role === '' && !(r.holder.length || !(r.insured.length || r.bene.length))) return false;
      if (q.role === 'temp' && !Model.isTemp(p.id)) return false;
      if (['holder', 'insured', 'bene'].includes(q.role) && !r[q.role].length) return false;
      if (q.miss && !Model.completeness(p).missing.includes(q.miss)) return false;
      return true;
    });
    const roleName = { '': '客戶', all: '全部的人', temp: '無身分證', holder: '要保人', insured: '被保險人', bene: '受益人' }[q.role] || '客戶';
    const steps = [[(this.sf && sf ? '統計：' + this.sf.l : roleName) + (this.gfActive() ? '（含最上方篩選）' : '') + (kw || q.miss ? '（已篩）' : ''), arr.length]];
    // 區域
    const cc = {}; arr.forEach(p => { const k = this.placeOf(p); cc[k] = (cc[k] || 0) + 1; });
    if (f.city && !cc[f.city]) f.city = '';
    $('#pcity').innerHTML = '<option value="">區域不限</option>' + Object.entries(cc).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<option value="${E(k)}"${f.city === k ? ' selected' : ''}>${E(k)}（${n}）</option>`).join('');
    if (f.city) { arr = arr.filter(p => this.placeOf(p) === f.city); steps.push([f.city, arr.length]); }
    // 年齡層
    const bc = {}; arr.forEach(p => { const k = this.bandOf(Model.age(p.birth)); bc[k] = (bc[k] || 0) + 1; });
    if (f.band && !bc[f.band]) f.band = '';
    $('#pband').innerHTML = '<option value="">年齡層不限</option>' + this.BANDS.filter(k => bc[k]).map(k => `<option value="${k}"${f.band === k ? ' selected' : ''}>${k}（${bc[k]}）</option>`).join('');
    if (f.band) { arr = arr.filter(p => this.bandOf(Model.age(p.birth)) === f.band); steps.push([f.band, arr.length]); }
    // 事件
    if (f.evt) { const set = this.evtSet(f.evt); arr = arr.filter(p => set.has(p.id)); steps.push([this.FEVT[f.evt], arr.length]); }
    // 變寬：加入家人
    if (f.wide) {
      const ids = new Set(arr.map(p => p.id));
      arr.forEach(p => this.family(p.id).forEach(m => ids.add(m.id)));
      arr = [...ids].map(id => D.persons[id]).filter(Boolean); steps.push(['＋家人', arr.length]);
    }
    arr.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'zh-Hant'));
    $('#pfun').innerHTML = steps.map(([l, n], i) => `<span class="fstep${l === '＋家人' ? ' wide' : ''}">${E(l)} <b>${n.toLocaleString()}</b></span>`).join(' → ');
    $('#pcount').textContent = `${arr.length.toLocaleString()} 人`;
    const rows = arr.slice(0, q.n).map(p => {
      const c = Model.completeness(p), r = rolesOf(p.id);
      const tags = Object.entries(ROLE).filter(([k]) => r[k].length).map(([k, v]) => `<span class="tag">${v}${r[k].length}</span>`).join('');
      return `<div class="row${p.id === this.sel ? ' on' : ''}" data-id="${E(p.id)}"><b>${E(p.name || '(未填姓名)')}</b> ${tags}<span class="pct${c.pct < 60 ? ' low' : ''}">${c.pct}%</span></div>`;
    }).join('');
    $('#plist').innerHTML = (rows + (arr.length > q.n ? `<button id="more">顯示更多（還有 ${arr.length - q.n}）</button>` : '')) || '<p class="empty">沒有符合的人</p>';
    $('#plist').querySelectorAll('.row').forEach(r => r.onclick = () => { this.sel = r.dataset.id; this.lens = 'overview'; this.peopleList(); this.peopleRight(); });
    const m = $('#more'); if (m) m.onclick = () => { q.n += 200; this.peopleList(); };
  },
});
