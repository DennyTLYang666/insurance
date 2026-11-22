/* 地點簿：約訪、排程的「地點」可以挑住家／公司／常用地點，也可以自己寫；常用地點能取別名（例：南崁麥當勞），
 * 別名背後是地址和／或 Google 地圖連結。任何地方看到地點，都能一鍵在 Google 地圖開啟。
 * 資料：Store.data.places = { L1: { id, name, addr, url, note } }（全客戶共用；轉出包會帶著，收回時依名稱合併）。
 * 排程、拜訪記錄裡的 place 仍然只是一段文字（別名或地址）；顯示時才去地點簿對照，所以舊資料不用轉檔。
 * 連結只接受 http／https（擋掉 javascript: 之類）；含遮罩（*）的地址不做連結。 */
Object.assign(App, {
  plb: { edit: '', del: '', msg: '', isel: '', pid: '', prefill: '', cur: '' },
  /* 欄位用選擇器記著（頁面重畫後原本的元素會換掉，不能存元素本身） */
  pbSel(el) { return !el || el.tagName !== 'INPUT' ? '' : el.id ? '#' + el.id : el.dataset.vf ? `[data-vf="${el.dataset.vf}"]` : el.dataset.tf ? `[data-tf="${el.dataset.tf}"]` : ''; },
  pbInput() { const s = this.plb.isel; return s ? document.querySelector(s) : null; },
  pbPut(v) { const i = this.pbInput(); if (!i) return; i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); },
  pbSearch: t => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(t),
  /* 從一段文字（例如工作內容）找出像台灣地址的片段（有縣市、路街巷弄段、號）；找不到回空字串 */
  pbDescAddr(t) {
    return String(t || '').split(/[\n；;，,、]/).map(x => x.trim().replace(/^(公司|工作|上班)?地址[:：]?\s*/, '')).find(x => /[縣市].{0,14}(路|街|大道|巷|弄|段).*號/.test(x)) || '';
  },
  pbUrlOk: u => /^https?:\/\/[^\s<>"']+$/i.test(String(u || '').trim()),
  pbFind(text) { const t = String(text || '').trim(); return t ? Object.values(Store.data.places || {}).find(x => x.name === t) || null : null; },
  /* ---- 指標：地點欄位可以存「住家地址」「公司地址」這種參照，而不是複製地址文字 ----
   * 存的是 "住家地址"（主要地址）、"住家地址2"（第 2 個地址）、"公司地址"（第 1 筆有地址的任職資料）、"公司地址2"…；
   * 要顯示、開 Google 地圖、匯出、定位時，才依「這筆排程／記錄所屬的客戶」去查目前的地址。
   * 客戶改了地址，所有指到它的排程、拜訪記錄自動跟著走。這幾個名稱是系統保留的，不能拿來當常用地點的別名。 */
  PB_REF: /^(住家|公司)地址(\d*)$/,
  /* 這個人有地址的任職資料（公司地址欄有填的用它；沒填的從工作內容找像地址的片段） */
  pbJobAddrs(p) { return Model.jobsOf(p).map((j, i) => ({ i, addr: j.addr || this.pbDescAddr(j.desc), real: !!j.addr, company: j.company || '' })).filter(x => x.addr); },
  pbRef(text, pid) {
    const m = this.PB_REF.exec(String(text || '').trim()); if (!m) return null;
    const p = Store.data.persons[pid], k = m[2] ? Math.max(0, +m[2] - 1) : 0, kind = m[1] === '住家' ? 'home' : 'work', r = { tok: m[0], kind, k, addr: '', i: -1, tgt: '' };
    if (!p) return r;
    if (kind === 'home') { r.addr = (p.addrs || [])[k] || ''; r.tgt = k && r.addr ? 'a:' + r.addr : ''; }
    else { const x = this.pbJobAddrs(p)[k]; if (x) { r.addr = x.addr; r.i = x.i; r.tgt = 'j' + x.i; r.company = x.company; r.real = x.real; } }
    return r;
  },
  pbRefTok(kind, k) { return (kind === 'home' ? '住家地址' : '公司地址') + (k > 0 ? k + 1 : ''); },
  /* 一段地點文字 → { text, alias, ref, addr, url }；url 空＝不做連結。pid＝這段文字所屬的客戶（解析「公司地址」這類指標要用） */
  pbInfo(text, pid) {
    const t = String(text || '').trim(); if (!t) return null;
    const a = this.pbFind(t);
    if (a) return { text: t, alias: a, ref: null, addr: a.addr || '', url: this.pbUrlOk(a.url) ? a.url.trim() : this.pbSearch(a.addr || a.name) };
    const r = this.pbRef(t, pid);
    if (r) return { text: t, alias: null, ref: r, addr: r.addr, url: r.addr && !/[*＊]/.test(r.addr) ? this.pbSearch(r.addr) : '' };
    if (this.pbUrlOk(t)) return { text: t, alias: null, ref: null, addr: '', url: t };
    if (/[*＊]/.test(t)) return { text: t, alias: null, ref: null, addr: t, url: '' };
    return { text: t, alias: null, ref: null, addr: t, url: this.pbSearch(t) };
  },
  /* 顯示用：地點文字做成連到 Google 地圖的連結；別名、指標後面接小字地址 */
  pbLink(text, pid) {
    const i = this.pbInfo(text, pid); if (!i) return '';
    const label = !i.alias && !i.ref && this.pbUrlOk(i.text) ? 'Google 地圖連結' : i.text;
    const tail = (i.alias || i.ref) ? (i.addr ? ` <span class="muted small">${E(i.addr)}</span>` : i.ref ? ' <span class="muted small">（客戶資料裡還沒有這個地址）</span>' : '') : '';
    if (!i.url) return E(label) + tail;
    return `<a class="plc" href="${E(i.url)}" target="_blank" rel="noopener noreferrer" title="在 Google 地圖開啟${i.addr && i.addr !== i.text ? '：' + E(i.addr) : ''}">${E(label)}</a>${tail}`;
  },
  /* 匯出（.ics／推到 Google 行事曆）用的完整地點文字：別名＝名稱（地址）；指標＝地址（公司／住家）；只有連結的別名＝名稱＋連結 */
  pbFull(text, pid) {
    const i = this.pbInfo(text, pid); if (!i) return '';
    if (i.ref) return i.addr ? `${i.addr}（${i.ref.kind === 'home' ? '住家' : '公司'}${i.ref.k > 0 ? i.ref.k + 1 : ''}）` : i.text;
    if (!i.alias) return i.text; const a = i.alias; return a.addr ? `${a.name}（${a.addr}）` : this.pbUrlOk(a.url) ? `${a.name} ${a.url.trim()}` : a.name;
  },
  /* 這段地點文字對應的實際地址（定位、地圖用）：指標／別名／本身就是地址的文字；其他（例如「中國信託」）回空字串 */
  pbAddrOf(text, pid) {
    const i = this.pbInfo(text, pid); if (!i) return '';
    if (i.ref || i.alias) return i.addr || '';
    return this.pbUrlOk(i.text) ? '' : this.pbDescAddr(i.text);
  },
  /* 排程在地圖上的位置：地點能對應到地址（指標、別名、地址文字）就用那個地址定位，否則用客戶住家（主要地址） */
  pbLoc(it, p) {
    const a = it.auto || !it.place ? '' : this.pbAddrOf(it.place, p.id);
    if (!a || a === (p.addrs || [])[0]) return { key: p.id, p };
    const ji = Model.jobsOf(p).findIndex(j => j.addr === a), tgt = ji >= 0 ? 'j' + ji : (p.addrs || []).includes(a) ? 'a:' + a : '', geo = tgt ? Model.placeGeo(p, tgt) : null;
    return { key: p.id + '#' + a, p: { id: p.id, name: p.name, circle: p.circle, addrs: [a], geo: geo || null } };
  },
  /* 選單選項：{v: 填進欄位的文字, l: 類別, a: 地址}。住家、公司地址放的是「指標」，不是地址文字 */
  pbOpts(p) {
    const D = Store.data, out = [], seen = new Set(), add = (v, l, a, job) => { v = String(v || '').trim(); if (v && !seen.has(v)) { seen.add(v); out.push({ v, l, a: a || '', ...(job != null ? { job } : {}) }); } };
    Object.values(D.places || {}).forEach(x => add(x.name, '地點簿', x.addr));
    if (p) {
      (p.addrs || []).forEach((a, k) => add(this.pbRefTok('home', k), k === 0 ? '住家（主要）' : '住家', a));
      this.pbJobAddrs(p).forEach((x, k) => add(this.pbRefTok('work', k), '公司地址' + (x.company ? '：' + x.company : ''), x.addr, x.real ? null : x.i));
      const same = new Set([...(p.addrs || []), ...this.pbJobAddrs(p).map(x => x.addr)]);   // 跟住家、公司地址一樣的舊文字，不再重複列（改用指標）
      (p.visits || []).forEach(v => { if (!same.has(v.place)) add(v.place, '用過', ''); });
      Object.values(D.tasks || {}).forEach(t => { if (t.place && this.personOf(t.on) === p.id && !same.has(t.place)) add(t.place, '用過', ''); });
    }
    return out;
  },
  pbOptHtml(p) { return this.pbOpts(p).map(o => `<option value="${E(o.v)}" label="${E(o.l + (o.a ? '：' + o.a : ''))}">`).join(''); },
  pbDatalist(id, p) { return `<datalist id="${E(id)}" data-pbl data-pid="${E(p ? p.id : '')}">${this.pbOptHtml(p)}</datalist>`; },
  /* 地點簿有變動（新增、改名、刪除）：畫面上已經畫好的選單跟著更新，不必重畫整頁（免得填到一半的表單被洗掉） */
  pbRefreshLists() { document.querySelectorAll('datalist[data-pbl]').forEach(d => { d.innerHTML = this.pbOptHtml(Store.data.persons[d.dataset.pid] || null); }); },
  pbBtn() { return '<button type="button" class="ghost sm" data-pb title="地點簿：選用、新增常用地點（可取別名，例如南崁麥當勞）">地點簿</button>'; },
  pbBind(root) {
    root.querySelectorAll('[data-pb]').forEach(b => b.onclick = () => {
      const inp = b.previousElementSibling, dl = inp && inp.getAttribute && document.getElementById(inp.getAttribute('list') || ''); let pid = (dl && dl.dataset.pid) || '';
      if (!pid && inp && inp.id === 'npl') { const nw = document.getElementById('nw'), f = nw && nw.value.trim() && this.findPerson ? this.findPerson(nw.value.trim()) : null; if (f && f.id) pid = f.id; }   // 排程頁新增：用已填的對象
      this.pbOpen({ input: inp, pid });
    });
  },
  pbUsage(name) {
    let n = 0; Object.values(Store.data.persons).forEach(p => (p.visits || []).forEach(v => { if (v.place === name) n++; })); Object.values(Store.data.tasks || {}).forEach(t => { if (t.place === name) n++; }); return n;
  },

  /* ---------- 地點簿視窗 ---------- */
  pbOpen(o = {}) {
    const S = this.plb; S.isel = this.pbSel(o.input); S.pid = o.pid || ''; S.del = ''; S.msg = '';
    const cur = this.pbInput() ? this.pbInput().value.trim() : '';
    S.edit = ''; S.prefill = ''; S.cur = cur && !this.pbFind(cur) && !this.PB_REF.test(cur) ? cur : '';   // 欄位裡已有的文字若不在地點簿：只提供「存成常用地點」按鈕，不直接開表單（否則選不到住家、公司）
    let m = document.getElementById('plmodal');
    if (!m) {
      m = document.createElement('div'); m.id = 'plmodal'; m.className = 'pmodal plmodal';
      m.innerHTML = '<div class="pm-card" role="dialog" aria-modal="true"><div class="pm-bar"><b class="grow">地點簿</b><button class="ghost sm" id="pb-x" title="關閉（Esc）" aria-label="關閉">✕</button></div><div class="pm-body" id="pb-body"></div></div>';
      document.body.appendChild(m);
      m.addEventListener('click', e => { if (e.target === m) this.pbClose(); });
      m.querySelector('#pb-x').onclick = () => this.pbClose();
      if (!this._pbKey) { this._pbKey = e => { if (e.key === 'Escape' && document.getElementById('plmodal')) { e.preventDefault(); e.stopPropagation(); this.pbClose(); } }; document.addEventListener('keydown', this._pbKey, true); }
    }
    this.pbFill();
  },
  pbClose() { const m = document.getElementById('plmodal'); if (m) m.remove(); },
  pbFill() {
    this.pbRefreshLists();
    const m = document.getElementById('plmodal'); if (!m) return;
    const S = this.plb, D = Store.data, body = m.querySelector('#pb-body'), list = Object.values(D.places || {}).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant')), ed = S.edit && S.edit !== 'new' ? D.places[S.edit] : null;
    const per = D.persons[S.pid] || null, mine = per ? this.pbOpts(per).filter(o => !/^地點簿/.test(o.l)) : [];
    const mrow = o => { const i = this.pbInfo(o.v, S.pid); return `<div class="plrow"><div class="plh"><span class="chip">${E(o.l)}</span><b>${E(o.v)}</b>${o.a ? ` <span class="small">${E(o.a)}</span>` : ''}${this.PB_REF.test(o.v) ? ' <span class="muted small">（選用＝指向客戶資料，地址改了會跟著變）</span>' : ''}</div><div class="bar small" style="margin:2px 0 0">${S.isel ? `<button class="sm" data-plmine="${E(o.v)}">選用</button>` : ''}${o.job != null ? `<button class="ghost sm" data-pljob="${o.job}" title="把這個地址存到「任職資料」的公司地址欄（工作內容的文字不動），之後地圖、座標等功能才用得到">設為公司地址</button>` : ''}${i && i.url ? `<a class="btnlink" href="${E(i.url)}" target="_blank" rel="noopener noreferrer">在 Google 地圖開啟</a>` : ''}</div></div>`; };
    const mineHtml = per ? `<div class="sectitle small">${E(per.name)} 的地點（住家、公司、用過的）</div>${mine.map(mrow).join('') || '<p class="muted small">這位客戶還沒有地址、公司地址或用過的地點。</p>'}<div class="sectitle small" style="margin-top:10px">地點簿（常用地點）</div>` : '';
    const row = x => { const n = this.pbUsage(x.name), i = this.pbInfo(x.name);
      return `<div class="plrow" data-pl="${E(x.id)}"><div class="plh"><b>${E(x.name)}</b>${x.addr ? `<span class="small">${E(x.addr)}</span>` : ''}<span class="muted small">用過 ${n} 次</span></div>
        ${x.note ? `<div class="small muted">${E(x.note)}</div>` : ''}
        <div class="bar small" style="margin:2px 0 0">${S.isel ? `<button class="sm" data-plpick="${E(x.id)}">選用</button>` : ''}<a class="btnlink" href="${E(i.url)}" target="_blank" rel="noopener noreferrer">在 Google 地圖開啟</a><button class="ghost sm" data-pledit="${E(x.id)}">修改</button><button class="ghost sm${S.del === x.id ? ' warnb' : ''}" data-pldel="${E(x.id)}">${S.del === x.id ? (n ? `確定刪除？（${n} 筆仍留著這個名稱）` : '確定刪除？') : '刪除'}</button></div></div>`; };
    const form = S.edit ? `<div class="card plform"><div class="sectitle small">${ed ? '修改常用地點' : '新增常用地點'}</div><div class="form">
        <label>名稱</label><input id="pbn" size="24" placeholder="別名，例如 南崁麥當勞" value="${E(ed ? ed.name : '')}">
        <label>地址</label><input id="pba" size="34" placeholder="地址（可空白，有連結的話）" value="${E(ed ? ed.addr || '' : S.prefill && !this.pbUrlOk(S.prefill) ? S.prefill : '')}">
        <label>地圖連結</label><input id="pbu" size="34" placeholder="貼上 Google 地圖連結（可空白）" value="${E(ed ? ed.url || '' : this.pbUrlOk(S.prefill) ? S.prefill : '')}">
        <label>備註</label><input id="pbo" size="34" placeholder="停車、樓層、營業時間…（可空白）" value="${E(ed ? ed.note || '' : '')}"></div>
        <div class="bar"><button id="pbsave">儲存</button><button class="ghost" id="pbcancel">取消</button><span class="small warnc" id="pbmsg">${E(S.msg)}</span></div>
        <p class="muted small">地址和連結至少填一個。別名之後可在所有排程、拜訪記錄的「地點」欄位直接輸入或從選單選用；點地點就會在 Google 地圖開啟。</p></div>`
      : `<div class="bar"><button id="pbnew">＋ 新增常用地點</button>${S.cur ? `<button class="ghost" id="pbsavecur" title="帶入目前欄位裡的文字，取個名字存起來">把「${E(S.cur.length > 16 ? S.cur.slice(0, 16) + '…' : S.cur)}」存成常用地點</button>` : ''}<span class="muted small">共 ${list.length} 個${S.isel ? '；按「選用」會把名稱填進剛才的地點欄位' : ''}</span></div>`;
    body.innerHTML = `${S.edit ? '' : mineHtml}${form}${list.length ? list.map(row).join('') : (S.edit ? '' : '<p class="muted small">還沒有常用地點。例如客人住南崁，約在附近的麥當勞：名稱「南崁麥當勞」，填地址或貼上 Google 地圖連結，之後大家都能直接選。</p>')}
      ${per ? '' : '<p class="muted small">住家、公司地址不用另外建：從客戶頁開啟地點簿，就會列出這位客戶的住家、公司。</p>'}`;
    const $b = s => body.querySelector(s);
    const nb = $b('#pbnew'); if (nb) nb.onclick = () => { S.edit = 'new'; S.prefill = ''; S.msg = ''; this.pbFill(); };
    const sc = $b('#pbsavecur'); if (sc) sc.onclick = () => { S.edit = 'new'; S.prefill = S.cur; S.msg = ''; this.pbFill(); };
    const cb = $b('#pbcancel'); if (cb) cb.onclick = () => { S.edit = ''; S.msg = ''; this.pbFill(); };
    const sv = $b('#pbsave'); if (sv) sv.onclick = () => this.pbSave(ed);
    body.querySelectorAll('[data-pledit]').forEach(b => b.onclick = () => { S.edit = b.dataset.pledit; S.msg = ''; S.del = ''; this.pbFill(); });
    body.querySelectorAll('[data-pldel]').forEach(b => b.onclick = () => { if (S.del !== b.dataset.pldel) { S.del = b.dataset.pldel; this.pbFill(); return; } S.del = ''; Store.removePlace(b.dataset.pldel); this.pbFill(); });
    body.querySelectorAll('[data-pljob]').forEach(b => b.onclick = () => {
      const q = D.persons[S.pid], i = +b.dataset.pljob, j = q && Model.jobsOf(q)[i], a = j && this.pbDescAddr(j.desc); if (!a) return;
      Store.setQuiet('persons', q.id, 'jobs', Model.jobsOf(q).map((x, k) => k === i ? { ...x, addr: a } : x)); this.pbFill();
    });
    body.querySelectorAll('[data-plmine]').forEach(b => b.onclick = () => { this.pbPut(b.dataset.plmine); this.pbClose(); });
    body.querySelectorAll('[data-plpick]').forEach(b => b.onclick = () => { const x = D.places[b.dataset.plpick]; if (!x) return; this.pbPut(x.name); this.pbClose(); });
  },
  pbSave(ed) {
    const S = this.plb, D = Store.data, g = id => document.getElementById(id).value.trim(), say = t => { S.msg = t; const e = document.getElementById('pbmsg'); if (e) e.textContent = t; };
    const name = g('pbn'), addr = g('pba').replace(/\s+/g, ''), url = g('pbu'), note = g('pbo');
    if (!name) return say('請填名稱'); if (this.PB_REF.test(name)) return say('「住家地址」「公司地址」是系統保留的名稱（指向客戶資料裡的地址），請換一個名稱'); if (!addr && !url) return say('地址和地圖連結至少要填一個');
    if (url && !this.pbUrlOk(url)) return say('地圖連結要是 http:// 或 https:// 開頭的網址');
    if (Object.values(D.places || {}).some(x => x.name === name && (!ed || x.id !== ed.id))) return say('已經有同名的常用地點了');
    S.msg = ''; S.edit = '';
    if (!ed) { const id = Store.addPlace({ name, addr, url, note }); if (S.prefill) this.pbPut(name); this.pbFill(); return id; }
    const old = ed.name;
    Store.batch(() => {
      ['name', 'addr', 'url', 'note'].forEach(k => Store.set('places', ed.id, k, { name, addr, url, note }[k]));
      if (old !== name) {   // 改名：已經用這個名稱的拜訪記錄、排程一起改
        Object.values(D.persons).forEach(p => { if ((p.visits || []).some(v => v.place === old)) Store.set('persons', p.id, 'visits', p.visits.map(v => v.place === old ? { ...v, place: name } : v)); });
        Object.values(D.tasks || {}).forEach(t => { if (t.place === old) Store.set('tasks', t.id, 'place', name); });
      }
    });
    this.pbFill();
  },
});
