/* 「人」頁：依概念圖 A（人物 360）與 B（家庭角色矩陣）。
 * 左：人名清單；右上：姓名＋角色＋5 個統計；右下：視角（總覽／要保人／被保險人／受益人／家庭與關係）＋內容＋檢視提示。
 * 「檢視提示」只是提醒業務去跟客戶確認，不是結論；規則只用資料裡確實有的欄位。 */
Object.assign(App, {
  lens: 'overview',

  people() {
    if (this.need()) return;
    const q = this.pq;
    $('#main').innerHTML = `<div class="p360">
      <aside><div class="stack">
        <input id="pq" type="search" placeholder="搜尋 姓名／身分證／電話／地址／客戶編號／LINE" value="${E(q.q)}">
        <select id="prole"><option value="">客戶（要保人或尚無保單）</option>${Object.entries(ROLE).filter(([k]) => k !== 'holder').map(([k, v]) => `<option value="${k}"${q.role === k ? ' selected' : ''}>${v}</option>`).join('')}<option value="all"${q.role === 'all' ? ' selected' : ''}>全部的人</option><option value="temp"${q.role === 'temp' ? ' selected' : ''}>無身分證（暫時 ID）</option></select>
        <select id="pmiss"><option value="">完整度不限</option>${Model.FIELDS.map(f => `<option value="${f}"${q.miss === f ? ' selected' : ''}>缺${f}</option>`).join('')}</select>
        <span id="pcount" class="muted small"></span>
        <div class="bar"><input id="pnew" class="grow" placeholder="新增準客戶（姓名）"><button id="padd">新增</button></div></div>
        <div id="plist" class="list"></div></aside>
      <section id="pright"></section></div>`;
    $('#pq').oninput = e => { q.q = e.target.value; q.n = 200; this.peopleList(); };
    $('#prole').onchange = e => { q.role = e.target.value; q.n = 200; this.peopleList(); };
    $('#pmiss').onchange = e => { q.miss = e.target.value; q.n = 200; this.peopleList(); };
    $('#padd').onclick = () => {
      const v = $('#pnew').value.trim();
      if (v) { q.role = 'all'; q.q = ''; this.sel = Store.addPerson(v); this.lens = 'overview'; this.tab = 'people'; this.render(); }
    };
    this.peopleList(); this.peopleRight();
  },

  peopleList() {
    const D = Store.data, ix = Store.idx, q = this.pq, kw = q.q.trim().toLowerCase();
    const rolesOf = id => ix.roles[id] || { holder: [], insured: [], bene: [] };
    const arr = Object.values(D.persons).filter(p => {
      const r = rolesOf(p.id);
      if (kw && !this.pkw(p).includes(kw)) return false;
      if (q.role === '' && !(r.holder.length || !(r.insured.length || r.bene.length))) return false;
      if (q.role === 'temp' && !Model.isTemp(p.id)) return false;
      if (['holder', 'insured', 'bene'].includes(q.role) && !r[q.role].length) return false;
      if (q.miss && !Model.completeness(p).missing.includes(q.miss)) return false;
      return true;
    }).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'zh-Hant'));
    $('#pcount').textContent = `${arr.length} 人`;
    const rows = arr.slice(0, q.n).map(p => {
      const c = Model.completeness(p), r = rolesOf(p.id);
      const tags = Object.entries(ROLE).filter(([k]) => r[k].length).map(([k, v]) => `<span class="tag">${v}${r[k].length}</span>`).join('');
      return `<div class="row${p.id === this.sel ? ' on' : ''}" data-id="${E(p.id)}"><b>${E(p.name || '(未填姓名)')}</b> ${tags}<span class="pct${c.pct < 60 ? ' low' : ''}">${c.pct}%</span></div>`;
    }).join('');
    $('#plist').innerHTML = (rows + (arr.length > q.n ? `<button id="more">顯示更多（還有 ${arr.length - q.n}）</button>` : '')) || '<p class="empty">沒有符合的人</p>';
    $('#plist').querySelectorAll('.row').forEach(r => r.onclick = () => { this.sel = r.dataset.id; this.lens = 'overview'; this.peopleList(); this.peopleRight(); });
    const m = $('#more'); if (m) m.onclick = () => { q.n += 200; this.peopleList(); };
  },

  /* 這個人涉及的保單：{all:[no…], holder, insured, bene} */
  involved(id) {
    const r = (Store.idx.roles[id]) || { holder: [], insured: [], bene: [] };
    return { ...r, all: [...new Set([...r.holder, ...r.insured, ...r.bene])] };
  },
  pkw(p) { return [p.name, p.id, p.idMask, p.birthMask, p.note, p.custNo, p.occDesc, ...Model.jobsOf(p).map(j => j.company), p.line, p.wechat, p.fb, p.ig, ...(p.phones || []), ...(p.workPhones || []), ...(p.addrs || []), ...(p.others || []), ...Object.values(p.addrInfo || {}).map(x => x.comm), ...Model.jobsOf(p).map(j => j.comm), ...(p.diseases || []).map(x => x.d), ...((p.svc || {}).ins || []).map(x => x.co), ...((p.svc || {}).pc || []).map(x => x.co), ...((p.svc || {}).re || []).map(x => x.brand)].join(' ').toLowerCase(); },
  nm(id) { const p = Store.data.persons[id]; return p ? (p.name || '(未填姓名)') : id; },
  family(id) {
    const D = Store.data, inv = this.involved(id), m = {};
    const add = (pid, role) => { if (!pid) return; (m[pid] || (m[pid] = { id: pid, holder: 0, insured: 0, bene: 0 }))[role]++; };
    m[id] = { id, holder: 0, insured: 0, bene: 0 };
    inv.all.forEach(no => { const p = D.policies[no]; add(p.holder, 'holder'); add(p.insured, 'insured'); (p.beneficiaries || []).forEach(b => add(b, 'bene')); });
    return Object.values(m).sort((a, b) => (b.id === id) - (a.id === id) || (b.holder + b.insured + b.bene) - (a.holder + a.insured + a.bene));
  },

  hints(p) {
    const D = Store.data, ix = Store.idx, H = [], inv = this.involved(p.id), seen = new Set();
    const c = Model.completeness(p);
    if (c.missing.length) H.push({ title: `資料缺項：${c.missing.join('、')}`, body: '補齊後才能完整聯絡與核對身分。', basis: '依據：資料欄位檢查' });
    const ist = Model.idState(p), bst = Model.birthState(p);
    if (ist === '檢查碼錯誤' || ist === '格式錯誤') H.push({ title: `身分證${ist}`, body: '請核對是否打錯；保單核保與申報會用到。', basis: '依據：身分證字號檢查碼規則' });
    if (ist === '僅遮罩') H.push({ title: '身分證只有遮罩，不完整', body: `只有 ${p.idMask}，要取得完整字號才能核對與建檔。`, basis: '依據：備註或欄位裡的遮罩值' });
    if (bst === '不完整（遮罩補值）') H.push({ title: '生日不完整（月或日以 1 代入）', body: `備註只有 ${p.birthMask}。年齡、未成年判斷可能差幾個月；生日與加歲提醒已停用，請向客戶確認。`, basis: '依據：遮罩生日' });
    if (bst === '僅遮罩') H.push({ title: '生日只有遮罩', body: `只有 ${p.birthMask}，沒有填入生日。`, basis: '依據：遮罩生日' });
    if (ix.dups[p.id]) H.push({ title: '可能有重複的人', body: `有 ${ix.dups[p.id].length} 筆同姓名${p.birth ? '、同生日' : ''}的資料，請確認是否同一人（不會自動合併）。`, basis: '依據：姓名＋生日比對' });
    let unknown = 0;
    inv.all.forEach(no => {
      const pol = D.policies[no];
      (pol.beneficiaries || []).forEach(b => {
        const bp = D.persons[b], a = bp ? Model.age(bp.birth) : null, k = 'b' + no + b;
        if (a != null && a < 18 && !seen.has(k)) { seen.add(k); H.push({ title: `受益人 ${this.nm(b)} 未成年（${a} 歲）`, body: `保單 ${no}。建議跟客戶確認受益人的安排。`, basis: '依據：生日欄位；成年年齡 18 歲（民法修正，2023-01-01 起）' }); }
        if (bp && Model.isTemp(b) && !bp.birth) unknown++;
      });
      const ip = D.persons[pol.insured], a = ip ? Model.age(ip.birth) : null, k = 'i' + no;
      if (a != null && a < 18 && !seen.has(k)) { seen.add(k); H.push({ title: `被保險人 ${this.nm(pol.insured)} 未成年（${a} 歲）`, body: `保單 ${no}。建議確認要保人與後續繳費安排。`, basis: '依據：年齡規則（內部作業慣例，未逐項核對）' }); }
    });
    if (unknown) H.push({ title: `${unknown} 筆受益人尚未建檔`, body: '只有姓名、沒有生日或身分證，之後要確認是不是已有檔案的人。', basis: '依據：資料欄位檢查' });
    const noOwner = inv.holder.filter(no => !D.policies[no].owner).length;
    if (noOwner) H.push({ title: `${noOwner} 張保單未填負責業務`, body: '目前視為管理者負責；之後分派時需要這個欄位。', basis: '依據：資料欄位檢查', act: { nos: inv.holder.filter(no => !D.policies[no].owner) } });
    if (this.relHints) H.push(...this.relHints(p, inv));
    if (this.coverHints) H.push(...this.coverHints(p, inv));
    if (this.addrHints) H.push(...this.addrHints(p));
    if (this.visitHints) H.push(...this.visitHints(p));
    if (this.vmHints) H.push(...this.vmHints(p));
    if (this.fuHints) H.push(...this.fuHints(p));
    return H;
  },

  peopleRight() {
    const el = $('#pright'), p = Store.data.persons[this.sel];
    if (!p) { el.innerHTML = '<p class="empty">從左邊選一個人，會看到他的保單、家人與提示</p>'; return; }
    el.innerHTML = `<div class="mback"><button class="ghost sm" id="pback">← 回清單</button></div><div id="phead"></div><div id="pstats" class="stats mini"></div>
      <div class="cols"><nav id="plens" class="lens"></nav><div id="pbody" class="panel"></div><aside id="phints"></aside></div>`;
    $('#pback').onclick = () => { this.pdet = false; const w = $('.p360'); if (w) w.classList.remove('det'); };
    this.pTop(); this.pLens(); this.pBody(); this.pHints();
  },
  pTop() {
    const p = Store.data.persons[this.sel], inv = this.involved(p.id), age = Model.age(p.birth), c = Model.completeness(p), H = this.hints(p);
    $('#phead').innerHTML = `<div class="head"><h1>${E(p.name || '(未填姓名)')}</h1><span class="muted">${age != null ? age + ' 歲 · ' : ''}${E(p.id)}${Model.isTemp(p.id) ? '（暫時 ID）' : ''}</span>
      <span class="chips">${Object.entries(ROLE).filter(([k]) => inv[k].length).map(([k, v]) => `<span class="chip">${v} × ${inv[k].length}</span>`).join('')}${inv.all.length ? '' : '<span class="chip warn" title="還沒有任何保單（要保人、被保險人、受益人都沒有）">準客戶</span>'}</span></div>`;
    const t = (l, v, tip) => `<div class="stat" title="${E(tip || '')}"><span class="muted small">${l}</span><span class="big">${v}</span></div>`;
    $('#pstats').innerHTML = t('要保', inv.holder.length + ' 張', '作為要保人的保單') + t('被保', inv.insured.length + ' 張', '作為被保險人的保單')
      + t('受益', inv.bene.length + ' 張', '作為受益人的保單') + t('完整度', c.pct + '%', c.missing.length ? '缺 ' + c.missing.join('、') : '欄位齊全')
      + t('上次拜訪', this.lvShort(this.lvOf(p)), this.lvTip(this.lvOf(p))) + t('提示', H.length + ' 項', '檢視提示');
  },
  pLens() {
    const p = Store.data.persons[this.sel], inv = this.involved(p.id), fam = this.family(p.id).length;
    const L = [['overview', '總覽', ''], ['visit', '拜訪記錄', (p.visits || []).length || ''], ['holder', '要保人', inv.holder.length], ['insured', '被保險人', inv.insured.length], ['bene', '受益人', inv.bene.length], ['family', '家庭', fam], ['policy', '保單', inv.all.length], ['cover', '保障', ''], ['world', '觀點（他的世界）', this.worldRows(p.id, 1).length], ['time', '提醒', Object.values(Store.data.tasks || {}).filter(t => (t.on && t.on.type === 'person' && t.on.id === p.id) || (t.on && t.on.type === 'policy' && inv.all.includes(t.on.id))).length || ''], ['place', '地點', '']];
    $('#plens').innerHTML = '<div class="muted small lenshd">同一個人，換角度看</div>' + L.map(([k, n, c]) =>
      `<button class="lbtn${this.lens === k ? ' on' : ''}" data-l="${k}"><span>${n}</span><span>${c}</span></button>`).join('');
    $('#plens').querySelectorAll('[data-l]').forEach(b => b.onclick = () => { this.lens = b.dataset.l; this.pLens(); this.pBody(); });
  },
  hintsOpen: false,
  pHints() {
    const H = this.hints(Store.data.persons[this.sel]), open = this.hintsOpen, box = $('#phints');
    $('.cols').classList.toggle('hc', !open);
    box.innerHTML = `<div class="hintbar"><button class="ghost sm${open ? '' : ' vbtn'}" id="htoggle" title="收合／展開檢視提示">${open ? '▾' : '◂'} 檢視提示（${H.length}）</button></div>` + (!open ? '' :
      (H.slice(0, 10).map((h, i) => `<details class="hint"${h.act ? ' open' : ''}><summary class="hit">${E(h.title)}</summary><div class="small">${E(h.body)}</div><div class="basis small">${E(h.basis)}</div>${
        h.go ? `<div class="bar small"><button class="ghost sm" data-hgo="${i}">到「家庭」頁確認</button></div>` : ''}${
        h.act ? `<div class="bar small"><input data-hv="${i}" placeholder="負責業務姓名" size="12"><button class="ghost sm" data-hact="${i}">批次填入 ${h.act.nos.length} 張</button></div>` : ''}</details>`).join('') || '<p class="muted small">目前沒有提示</p>')
      + (H.length > 10 ? `<p class="muted small">還有 ${H.length - 10} 項未顯示</p>` : '')
      + '<p class="muted small">提示只是提醒業務去跟客戶確認，不是結論；規定以公司作業規範與條款為準（尚未逐項核對）。</p>');
    $('#htoggle').onclick = () => { this.hintsOpen = !this.hintsOpen; this.pHints(); };
    box.querySelectorAll('[data-hgo]').forEach(b => b.onclick = () => { this.hm.view = 'review'; this.hm.focus = this.sel; this.show('family'); });
    box.querySelectorAll('[data-hact]').forEach(b => b.onclick = () => {
      const h = H[+b.dataset.hact], v = box.querySelector(`[data-hv="${b.dataset.hact}"]`).value.trim();
      if (v) Store.setMany('policies', h.act.nos, 'owner', v, '批次');
    });
  },
  pBody() {
    this._gms = this._gms.filter(m => m.tag !== 'pl' || (m.destroy(), false));
    const body = $('#pbody'), p = Store.data.persons[this.sel], inv = this.involved(p.id), D = Store.data;
    if (this.lens === 'overview') return this.pOverview(body, p, inv);
    if (this.lens === 'family') return this.pFamily(body, p);
    if (this.lens === 'world') return this.pWorld(body, p);
    if (this.lens === 'time') return this.pTimeline(body, p);
    if (this.lens === 'cover') return this.pCover(body, p, inv);
    if (this.lens === 'place') return this.pPlace(body, p);
    if (this.lens === 'visit') return this.pVisit(body, p);
    const nos = this.lens === 'policy' ? inv.all : (inv[this.lens] || []);
    const title = { holder: '作為要保人', insured: '作為被保險人', bene: '作為受益人', policy: '所有相關保單（要保人、被保險人、受益人合計）' }[this.lens];
    const cell = (id, mine) => `<a href="#" data-p="${E(id)}"${mine ? ' class="mine"' : ''}>${E(this.nm(id))}</a>`;
    body.innerHTML = `<div class="sectitle">${title}：${nos.length} 張保單（受益人已直接帶出）</div><div class="tablewrap"><table><thead><tr><th>保單</th><th>要保人</th><th>被保險人</th><th>受益人</th><th>始期</th><th>狀態</th><th>成交／負責</th><th>提示</th></tr></thead><tbody>${
      nos.slice(0, 300).map(no => {
        const o = D.policies[no], flag = this.polFlag(o);
        return `<tr${flag ? ' class="flag"' : ''}><td><a href="#" data-pol="${E(no)}"><b>${E(no)}</b></a> <span class="muted small">${E((o.items[0] || {}).name || '')}${o.items.length > 1 ? ' 等' + o.items.length + '項' : ''}</span></td>
          <td>${cell(o.holder, o.holder === p.id)}</td><td>${o.insured === o.holder ? '<span class="muted">同要保人</span>' : cell(o.insured, o.insured === p.id)}</td>
          <td>${(o.beneficiaries || []).map(b => cell(b, b === p.id)).join('、') || '<span class="muted">未填</span>'}</td>
          <td>${E(o.start)}</td><td>${E(o.status)}</td><td class="small">${E(o.dealer || '未填')} ／ ${E(o.owner || '未填')}</td>
          <td>${flag ? '<span class="chip warn">待確認</span>' : ''}</td></tr>`;
      }).join('') || '<tr><td colspan="8" class="muted">沒有保單</td></tr>'}</tbody></table></div>`;
    this.pLinks(body);
  },
  polFlag(o) {
    const D = Store.data, minor = id => { const x = D.persons[id]; const a = x ? Model.age(x.birth) : null; return a != null && a < 18; };
    return minor(o.insured) || (o.beneficiaries || []).some(minor);
  },
  pLinks(root) {
    root.querySelectorAll('[data-p]').forEach(a => a.onclick = e => { e.preventDefault(); this.sel = a.dataset.p; this.lens = 'overview'; this.peopleList(); this.peopleRight(); });
    root.querySelectorAll('[data-pol]').forEach(a => a.onclick = e => { e.preventDefault(); this.lq.q = a.dataset.pol; this.show('policies'); });
  },
  pFamily(body, p) {
    const D = Store.data, mem = this.family(p.id), n = v => v || '—';
    body.innerHTML = `<div class="sectitle">${E(p.name)} 的家庭圈 · ${mem.length} 位（同一張保單上出現的人）</div><div class="tablewrap"><table><thead><tr><th>成員</th><th>年齡</th><th>要保人</th><th>被保險人</th><th>受益人</th></tr></thead><tbody>${
      mem.map(m => { const x = D.persons[m.id] || {}, a = Model.age(x.birth);
        return `<tr${m.id === p.id ? ' class="flag"' : ''}><td><a href="#" data-p="${E(m.id)}"><b>${E(this.nm(m.id))}</b></a> ${Model.isTemp(m.id) && !x.birth ? '<span class="chip gray">尚未建檔</span>' : ''}${a != null && a < 18 ? ' <span class="chip warn">未成年</span>' : ''}</td>
          <td>${a != null ? a : '—'}</td><td>${n(m.holder)}</td><td>${n(m.insured)}</td><td>${n(m.bene)}</td></tr>`; }).join('')}</tbody></table></div>
      <p class="muted small">數字＝該成員在這位客戶相關保單裡擔任各角色的次數。「關係」（父母、配偶…）還沒有欄位，之後建立人與人的關係時再加。</p>`;
    this.pLinks(body);
  },
  pOverview(body, p, inv) {
    this.pOverview0(body, p, inv);
    if (this.maskDiagHtml) body.insertAdjacentHTML('beforeend', this.maskDiagHtml(p));
  },
  pOverview0(body, p, inv) {
    const g = Model.genderOf(p), sp = Model.phonesSplit(p), inp = (f, ph = '', w = '') => `<input data-f="${f}" value="${E(p[f])}" placeholder="${E(ph)}"${w ? ` size="${w}"` : ''}>`;
    body.innerHTML = `<div class="sectitle">基本資料（可直接修改，每次修改都會留記錄）</div><div class="fgrp g-id"><div class="fgt">身分</div><div class="form">
        <label>姓名</label><input data-f="name" value="${E(p.name)}">
        <label>身分證</label><div>${Model.isTemp(p.id) ? `<div class="bar" style="margin:0">${p.idMask ? '' : '<span class="muted">尚未取得</span>'}${inp('idMask', '遮罩值，例如 A12****789', 16)}</div>${p.idMask ? '<div class="warnline">⚠ 身分證只有部分字號（遮罩），不完整，不能當身分證用</div>' : ''}${p.extra && p.extra['身分證原值'] ? `<div class="warnline bad">⚠ 匯入時身分證欄不是有效格式：${E(p.extra['身分證原值'])}</div>` : ''}${p.extra && p.extra['ampm原始證號'] ? `<div class="small">公司系統（ampm）上的編號：<b>${E(p.extra['ampm原始證號'])}</b><span class="muted">　公司系統自己編的，不是身分證字號；這位客戶在公司系統沒有身分證資料</span></div>` : ''}` : `${E(p.id)}${Model.idCheck(p.id) ? `<div class="warnline bad">⚠ 身分證${Model.idCheck(p.id)}，請核對是否打錯</div>` : ''}`}</div>
        <label>生日</label><div><div class="bar" style="margin:0"><input data-bd="1" placeholder="YYYY-MM-DD（不詳的部分可打 *，例如 1992-04-**）" size="22" value="${E(p.birthMask || p.birth)}"></div>${!p.birthMask && p.birth && !Model.validDate(p.birth) ? '<div class="warnline bad">⚠ 生日不是有效的 YYYY-MM-DD 日期</div>' : ''}${p.birthMask && p.birth ? `<div class="warnline">⚠ 生日不完整（* 的部分不詳）：年齡以 ${E(p.birth)} 估算，可能差幾個月；不產生生日提醒。改成完整日期＝視為已確認。</div>` : p.birthMask ? '<div class="warnline">⚠ 生日只有遮罩，年份看不出來，無法計算年齡</div>' : ''}</div>
        <label>性別</label><div class="bar" style="margin:0"><select data-f="gender"><option value="">${g.src === '身分證推定' ? `（未填，依身分證推定：${g.v}）` : '（未填）'}</option>${['男', '女'].map(x => `<option${Model.normGender(p.gender) === x ? ' selected' : ''}>${x}</option>`).join('')}</select>${g.src === '身分證推定' ? '<span class="chip gray">推定，未存入資料</span>' : ''}</div>
        </div></div><div class="fgrp g-ct"><div class="fgt">連絡方式</div><div class="form">
        <label>手機</label><textarea data-ph="m" rows="2" placeholder="一行一筆（09 開頭）">${E(sp.mobiles.join('\n'))}</textarea>
        <label>市話／其他</label><textarea data-ph="h" rows="2" placeholder="一行一筆">${E(sp.homes.join('\n'))}</textarea>
        <label>公司電話</label><textarea data-f="workPhones" data-list="1" rows="1" placeholder="一行一筆（可含分機）">${E((p.workPhones || []).join('\n'))}</textarea>
        <label>Email等</label><textarea data-f="others" data-list="1" rows="2" placeholder="Email、其他連絡方式 一行一筆">${E((p.others || []).join('\n'))}</textarea>
        <div class="fsec">社群帳號</div>
        <label>LINE</label>${inp('line', 'LINE ID／名稱')}<label>WeChat</label>${inp('wechat')}<label>FB</label>${inp('fb', '帳號或網址')}<label>IG</label>${inp('ig', '帳號')}
        </div></div><div class="fgrp g-ad"><div class="fgt">地址</div><div class="form">
        <label>地址</label><div id="abox"></div>
        <label>生活圈</label>${inp('circle', '自己登錄的生活圈名稱（區域頁會依此分組）')}
        <label>座標（主要地址）</label><div><div class="bar" style="margin:0"><input data-gx="lat" size="10" placeholder="緯度 24.99" value="${E(p.geo && p.geo.lat != null ? p.geo.lat : '')}"><input data-gx="lng" size="10" placeholder="經度 121.30" value="${E(p.geo && p.geo.lng != null ? p.geo.lng : '')}"><input data-gx="li" size="8" placeholder="里" value="${E(p.geo ? p.geo.li || '' : '')}"><span class="muted small">${p.geo && p.geo.src ? '來源：' + E(p.geo.src) + '　' : ''}來源與清除：把兩格清空即移除座標</span></div>${this.geoSuspect(p) ? `<div class="warnline bad">⚠ 座標疑似有誤：${E(this.geoSuspect(p))}。到「地點」頁可重標或移除。</div>` : ''}</div>
        </div></div><div class="fgrp g-jb"><div class="fgt">職業</div><div class="form">
        <label>職業等級</label><div class="bar" style="margin:0">${inp('occGrade', '例如 1～6', 6)}<span class="muted small">被保險人的核保資料</span></div>
        <label>職業說明</label><textarea data-f="occDesc" rows="2" placeholder="職業內容、工作環境、是否外勤、使用機具…（供判斷職業等級）">${E(p.occDesc)}</textarea>
        <label>任職資料</label><div>${Model.jobsOf(p).map((j, i) => `<div class="jobbox" data-job="${i}"><div class="bar" style="margin:0 0 4px"><input data-jf="occupation" value="${E(j.occupation)}" placeholder="職業" size="12"><input data-jf="company" value="${E(j.company)}" placeholder="公司" size="16"><input data-jf="title" value="${E(j.title)}" placeholder="職稱" size="10"><button class="ghost sm" data-jdel="${i}">刪除</button></div>${this.jobAddrHtml(p, j, i)}
          <textarea data-jf="desc" rows="2" placeholder="工作內容">${E(j.desc)}</textarea></div>`).join('') || '<span class="muted small">尚未填寫</span>'}<div><button class="ghost sm" id="jadd">＋ 新增一筆任職資料</button></div></div>
        ${this.commDatalist('jcomm')}</div></div><div class="fgrp g-hl"><div class="fgt">健康與理賠</div><div id="hbox"></div></div><div class="fgrp g-sv"><div class="fgt">服務群組</div><div id="sbox"></div></div><div class="fgrp g-sr"><div class="fgt">來源與備註</div><div class="form">
        <label>來源</label><input data-f="source" list="srcl" value="${E(p.source)}" placeholder="例如 原業務員離職、轉介、不動產客戶" size="30"><label>系統客戶編號</label>${inp('custNo', '公司系統裡的客戶編號')}
        <label>備註</label><textarea data-f="note" rows="3">${E(p.note)}</textarea><datalist id="srcl">${[...new Set(Object.values(Store.data.persons).map(x => x.source).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant')).map(n => `<option value="${E(n)}">`).join('')}</datalist></div></div>
      ${p.status ? `<div class="small muted">客戶狀態：${E(p.status)}</div>` : ''}
      ${(x => x.length ? `<div class="small muted">匯入時的其他欄位：${E(x.map(([k, v]) => k + '：' + (typeof v === 'object' ? JSON.stringify(v) : v)).join('　'))}</div>` : '')(Object.entries(p.extra || {}).filter(([k, v]) => k !== '類型' && v !== '' && v != null))}`;
    body.querySelectorAll('[data-f]').forEach(i => i.onchange = () => { Store.set('persons', p.id, i.dataset.f, i.dataset.list ? lines(i.value) : i.value.trim()); });
    const bd = body.querySelector('[data-bd]'); if (bd) bd.onchange = () => {   // 生日一格：完整日期＝已確認（清掉遮罩）；含 * ＝遮罩，另存估計值供年齡計算
      const v = bd.value.trim().replace(/＊/g, '*'), full = v.replace(/[/.]/g, '-').replace(/-(\d)(?=-|$)/g, '-0$1');
      Store.batch(() => {
        if (!v || Model.validDate(full)) { Store.set('persons', p.id, 'birthMask', ''); Store.set('persons', p.id, 'birth', v ? full : ''); }
        else if (/[*xX]/.test(v)) { const nm = Model.maskNorm(v); Store.set('persons', p.id, 'birthMask', nm); Store.set('persons', p.id, 'birth', Model.birthFromMask(nm)); }
        else { Store.set('persons', p.id, 'birthMask', ''); Store.set('persons', p.id, 'birth', v); }
      });
    };
    body.querySelectorAll('[data-gx]').forEach(i => i.onchange = () => {
      const q = k => body.querySelector(`[data-gx=${k}]`).value.trim(), lat = q('lat'), lng = q('lng'), li = q('li'), old = p.geo || {};
      if (!lat && !lng && !li) { Store.set('persons', p.id, 'geo', null); return; }
      const g = { ...old, lat: lat === '' ? null : +lat, lng: lng === '' ? null : +lng, li, src: old.src === 'TGOS' && String(old.lat) === lat && String(old.lng) === lng ? 'TGOS' : '手動' };
      if ((g.lat != null && !(g.lat > 21 && g.lat < 27)) || (g.lng != null && !(g.lng > 117 && g.lng < 123))) { this.pOverview(body, p, inv); return; }   // 超出台灣範圍或不是數字：不收，欄位回復原值
      Store.set('persons', p.id, 'geo', g);
    });
    const gxSync = () => { const q = Store.data.persons[p.id] || p; ['lat', 'lng', 'li'].forEach(k => { const e = body.querySelector(`[data-gx=${k}]`); if (e) e.value = q.geo && q.geo[k] != null ? q.geo[k] : ''; }); };
    this.addrMount(body.querySelector('#abox'), p, gxSync);
    if (this.healthMount) this.healthMount(body.querySelector('#hbox'), p);
    if (this.svcMount) this.svcMount(body.querySelector('#sbox'), p);
    const jobs = () => Model.jobsOf(p).map(j => ({ ...j }));
    body.querySelectorAll('[data-jf]').forEach(i => i.onchange = () => {
      const a = jobs(), k = +i.closest('[data-job]').dataset.job, isA = i.dataset.jf === 'addr', v = isA ? i.value.trim().replace(/\s+/g, '') : i.value.trim();
      if (isA && (a[k].addr || '') !== v) delete a[k].geo;   // 公司地址改了，舊座標就不算數
      a[k][i.dataset.jf] = v;
      const jf = i.dataset.jf, prev = jf === 'comm' && v && !a[k].cnote ? this.commIndex().get(v) : '';   // 填的是以前用過的社區／廠區、備註空白：帶入上次的備註
      if (prev) { a[k].cnote = prev; this.toast('已帶入「' + v + '」上次的備註。'); }
      Store.set('persons', p.id, 'jobs', a);
      if (isA || prev) this.pOverview(body, p, inv);
    });
    body.querySelectorAll('[data-jgx]').forEach(i => i.onchange = () => {
      const a = jobs(), k = +i.dataset.jgx, v = i.value.trim(), ll = v ? Model.parseLL(v) : null;
      if (v && !ll) { this.toast('座標格式不對，請貼上像「24.99, 121.30」（緯度, 經度，台灣範圍內）。'); this.pOverview(body, p, inv); return; }
      if (ll) a[k].geo = { ...(a[k].geo || {}), ...ll, src: '手動' }; else delete a[k].geo;
      Store.set('persons', p.id, 'jobs', a); this.pOverview(body, p, inv);
    });
    body.querySelectorAll('[data-jmap]').forEach(b => b.onclick = () => this.personToMap(p.id, 'j' + b.dataset.jmap));
    body.querySelectorAll('[data-jpin]').forEach(b => b.onclick = () => { const t = 'j' + b.dataset.jpin; this.personToMap(p.id, t); this.mpPin(p.id, t); });

    body.querySelectorAll('[data-jdel]').forEach(b => b.onclick = () => { const a = jobs(); a.splice(+b.dataset.jdel, 1); Store.set('persons', p.id, 'jobs', a); this.pOverview(body, p, inv); });
    $('#jadd').onclick = () => { Store.set('persons', p.id, 'jobs', [...jobs(), { occupation: '', company: '', title: '', desc: '' }]); this.pOverview(body, p, inv); };
    body.querySelectorAll('[data-ph]').forEach(i => i.onchange = () => {   // 手機與市話兩格合併存回 phones；手機排前面
      const m = lines(body.querySelector('[data-ph=m]').value), h = lines(body.querySelector('[data-ph=h]').value);
      Store.set('persons', p.id, 'phones', [...m, ...h]);
    });
  },

  /* 編輯後的局部更新：不重畫表單，避免游標跑掉 */
  peopleLight() {
    this.peopleList();
    if (!Store.data.persons[this.sel] || !$('#phead')) return;
    this.pTop(); this.pLens(); this.pHints();
    if (!['overview', 'family', 'world', 'place'].includes(this.lens)) this.pBody();
  },
});
