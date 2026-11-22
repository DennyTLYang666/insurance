/* 人頁（人事物的「人」視圖）：左邊人名清單（只有關鍵字搜尋；其他條件都在最上方的全域篩選），右邊是這個人的資料。
 * 預設只列「客戶」（要保人或尚無保單的人）；有搜尋字或最上方篩選時列出所有符合的人。手機：清單與內容分兩屏，點人進內容、按「回清單」返回。 */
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
    const q = this.pq, u = this.ui;
    $('#main').innerHTML = `<div class="p360${this.pdet && this.sel ? ' det' : ''}">
      <aside class="pside"><div class="pstool">
        <input id="pq" type="search" placeholder="搜尋 姓名／身分證／電話／地址／備註" value="${E(q.q)}">
        <div class="bar small"><span id="pcount" class="muted"></span><span id="pall"></span><span id="psf"></span></div></div>
        <div id="plist" class="list"></div></aside>
      <section id="pright" class="pright"></section>
      <button class="fab" id="fab" title="新增準客戶">＋</button>
      <div class="fabpanel" id="fabpanel" hidden><b class="small">新增準客戶</b><div class="bar"><input id="pnew" class="grow" placeholder="姓名（沒有保單就是準客戶）"><button id="padd">新增</button></div></div></div>`;
    this.fabWire();
    $('#pq').oninput = e => { q.q = e.target.value; q.n = 200; this.peopleList(); };
    $('#padd').onclick = () => {
      const v = $('#pnew').value.trim();
      if (v) { q.all = true; q.q = ''; this.sel = Store.addPerson(v); this.lens = 'overview'; this.pdet = true; this.tab = 'people'; this.render(); }
    };
    this.peopleList(); this.peopleRight();
  },

  peopleList() {
    const D = Store.data, ix = Store.idx, q = this.pq, kw = q.q.trim().toLowerCase();
    const rolesOf = id => ix.roles[id] || { holder: [], insured: [], bene: [] }, sf = this.sfFor('person');
    $('#psf').innerHTML = this.sfChip('person'); this.sfBind($('#psf'), () => { this.peopleList(); });
    const wide = !!(q.all || kw || this.gfActive() || this.sf || ['all', 'holder', 'insured', 'bene', 'temp'].includes(q.role));
    let nonCust = 0;
    const arr = Object.values(D.persons).filter(p => {
      const r = rolesOf(p.id);
      if (sf && !sf.has(p.id)) return false;
      if (kw && !this.pkw(p).includes(kw)) return false;
      if (q.role === 'temp' && !Model.isTemp(p.id)) return false;
      if (['holder', 'insured', 'bene'].includes(q.role) && !r[q.role].length) return false;
      if (q.miss && !Model.completeness(p).missing.includes(q.miss)) return false;
      if (!wide && !(r.holder.length || !(r.insured.length || r.bene.length))) { nonCust++; return false; }
      return true;
    }).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'zh-Hant'));
    $('#pcount').textContent = `${arr.length.toLocaleString()} 人${wide ? '' : '（客戶）'}`;
    $('#pall').innerHTML = !wide && nonCust ? `<a href="#" id="pallgo" title="含只當被保險人或受益人的人">＋另有 ${nonCust.toLocaleString()} 位</a>` : q.all && !kw && !this.gfActive() ? '<a href="#" id="pallgo" title="只看客戶">只看客戶</a>' : '';
    const ag = $('#pallgo'); if (ag) ag.onclick = e => { e.preventDefault(); q.all = !q.all; q.n = 200; this.peopleList(); };
    const tg = k => this.us.tag === 'long' ? ROLE[k] : { holder: '要', insured: '被', bene: '受' }[k];
    const rows = arr.slice(0, q.n).map(p => {
      const c = Model.completeness(p), r = rolesOf(p.id);
      const tags = this.us.tag === 'off' ? '' : Object.keys(ROLE).filter(k => r[k].length).map(k => `<span class="tag" title="${ROLE[k]} ${r[k].length} 張">${tg(k)}${r[k].length}</span>`).join('');
      return `<div class="row${p.id === this.sel ? ' on' : ''}" data-id="${E(p.id)}"><b>${E(p.name || '(未填姓名)')}</b>${tags ? `<span class="tags">${tags}</span>` : ''}${this.us.pct ? `<span class="pct${c.pct < 60 ? ' low' : ''}">${c.pct}%</span>` : ''}</div>`;
    }).join('');
    $('#plist').innerHTML = (rows + (arr.length > q.n ? `<button id="more" class="ghost">顯示更多（還有 ${arr.length - q.n}）</button>` : '')) || '<p class="empty">沒有符合的人</p>';
    $('#plist').querySelectorAll('.row').forEach(r => r.onclick = () => { this.sel = r.dataset.id; this.lens = 'overview'; this.pdet = true; const w = $('.p360'); if (w) w.classList.add('det'); this.peopleList(); this.peopleRight(); });
    const m = $('#more'); if (m) m.onclick = () => { q.n += 200; this.peopleList(); };
  },
});
