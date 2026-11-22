/* 排程（概念圖 L）：同一份待辦，四種看法（看板／日曆／區域／清單）；也是人頁的「時間軸與提醒」。
 * 兩種來源：
 *  1. 手動排程（存在資料檔的 tasks）：掛在人或保單上，有種類、到期日、狀態、備註。
 *  2. 自動提醒（只推算、不存）：生日、加歲、繳費、產險到期（人頁「服務群組」裡填的產險到期日，到期前 N 天起提醒，預設 30 天）。加歲日＝生日後滿 6 個月的隔天；繳費日＝保險始期＋繳別期距（沿用舊版規則）。
 *     實際以公司通知與各商品條款為準；可按「轉成待辦」存成手動排程。 */
const SD = {
  parse(s) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; },
  iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); },
  addMonths(d, n) { const r = new Date(d.getFullYear(), d.getMonth() + n, 1), last = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate(); r.setDate(Math.min(d.getDate(), last)); return r; },
  addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); },
  days(a, b) { return Math.round((b - a) / 86400000); },
  period(mode) { const s = mode || '年繳'; return /躉|一次/.test(s) ? null : /半年/.test(s) ? 6 : /季/.test(s) ? 3 : /月/.test(s) ? 1 : 12; },
};
const TASK_KINDS = ['拜訪', '回電', '追蹤', '契變提示', '轉介跟進', '自訂'], AUTO_KINDS = ['生日', '加歲', '繳費', '產險到期'], TSTATUS = ['待辦', '進行中', '完成'];
const STOPPED = /(失效|停效|終止|解約|退保|減額繳清|繳費期滿)/;

Object.assign(App, {
  sc: { view: 'board', days: 30, kinds: new Set([...TASK_KINDS, ...AUTO_KINDS]), q: '', month: '', day: '', msg: '',
    // 各種看法的預設：放進看板（待辦／進行中）的才拿來排程；日曆另外可看近期生日；清單要完整，全部都列
    vf: { cal: { st: new Set(['待辦', '進行中']), au: new Set(['生日']) }, area: { st: new Set(['待辦', '進行中']), au: new Set() }, map: { st: new Set(['待辦', '進行中']), au: new Set() }, list: { st: new Set(TSTATUS), au: new Set(AUTO_KINDS) } } },
  scV() { return this.sc.vf[this.sc.view]; },
  scScope() {
    const g = this.gfCompute(), n = Object.keys(Store.data.persons).length;
    return g.active ? `範圍：上方篩選後 ${(g.P ? g.P.size : n).toLocaleString()}／${n.toLocaleString()} 位客戶` : `範圍：全部 ${n.toLocaleString()} 位客戶（上方沒有篩選）`;
  },
  scVfRender() {
    const S = this.sc, V = this.scV(), box = $('#svf'); if (!box) return;
    box.innerHTML = `<span class="small muted" id="sscope">${E(this.scScope())}</span>` + (V ? `<span class="grow"></span>
      <span class="small muted">看板狀態</span>${TSTATUS.map(t => `<label class="chk small"><input type="checkbox" data-vs="${t}"${V.st.has(t) ? ' checked' : ''}>${t}</label>`).join('')}
      <span class="small muted">加上自動提醒</span>${AUTO_KINDS.map(k => `<label class="chk small"><input type="checkbox" data-va="${k}"${V.au.has(k) ? ' checked' : ''}>${k}</label>`).join('')}` : '<span class="grow"></span><span class="small muted">看板：三個狀態全列，自動提醒放最右欄</span>');
    box.querySelectorAll('[data-vs]').forEach(c => c.onchange = () => { if (c.checked) V.st.add(c.dataset.vs); else V.st.delete(c.dataset.vs); this.scBody(); });
    box.querySelectorAll('[data-va]').forEach(c => c.onchange = () => { if (c.checked) V.au.add(c.dataset.va); else V.au.delete(c.dataset.va); this.scBody(); });
  },
  today() { return Store.now().slice(0, 10); },
  personOf(on) { if (!on) return ''; if (on.type === 'policy') { const p = Store.data.policies[on.id]; return p ? p.holder : ''; } return on.id; },
  onLabel(on) { if (on.type === 'policy') { const p = Store.data.policies[on.id]; return p ? `保單 ${on.id}（${this.nm(p.holder)}）` : `保單 ${on.id}`; } return this.nm(on.id); },
  when(date) { const d = SD.days(SD.parse(this.today()), SD.parse(date)); return d < 0 ? `逾期 ${-d} 天` : d === 0 ? '今天' : `${d} 天後`; },

  /* ---------- 資料：手動排程＋自動提醒 ---------- */
  taskItem(t) { return { key: 'T' + t.id, kind: t.kind, date: t.due, title: t.title, on: t.on, task: t, status: t.status || '待辦', note: t.note || '', time: t.time || '', place: t.place || '' }; },
  dk(it) { return it.date + ' ' + (it.time || ''); },   // 排序用：日期＋時間
  taskItems() { return Object.values(Store.data.tasks || {}).map(t => this.taskItem(t)); },

  /* 自動提醒：pids／nos 有給就只算這些人、這些保單（人頁時間軸用）；沒給＝全部客戶（要保人） */
  autoEvents(from, to, kinds, pids = null, nos = null) {
    const D = Store.data, ix = Store.idx, out = [], f = SD.parse(from), t = SD.parse(to), ids = pids || Object.keys(ix.roles);
    if (kinds.has('產險到期')) {   // 產險到期日：到期前 lead 天起每天都在「今天」提醒，直到到期日；已過期的不再提醒
      const td = SD.parse(this.today());
      for (const id of (pids || Object.keys(D.persons))) {
        const p = D.persons[id]; if (!p || !p.svc) continue;
        (p.svc.pc || []).forEach(x => {
          const e = SD.parse(x.exp); if (!e || e < td) return;
          const lead = x.lead !== '' && x.lead != null && Number.isFinite(+x.lead) ? Math.max(0, +x.lead) : 30, r0 = SD.addDays(e, -lead), d = r0 < td ? td : r0;
          if (d >= f && d <= t) out.push({ key: `產險-${id}-${x.id}-${x.exp}`, kind: '產險到期', date: SD.iso(d), title: `產險到期 ${p.name}：${[x.kind, x.co].filter(Boolean).join('／')}${x.sub ? '（' + x.sub + '）' : ''}，到期日 ${x.exp}`, on: { type: 'person', id }, auto: true, note: x.note || '' });
        });
      }
    }
    for (const id of ids) {
      const p = D.persons[id], r = ix.roles[id], b = p && !p.birthMask && SD.parse(p.birth);   // 生日是遮罩補的估計值 → 不產生生日／加歲提醒
      if (!b) continue;
      if (kinds.has('生日') && (pids || (r && r.holder.length))) {
        for (let y = f.getFullYear(); y <= t.getFullYear(); y++) {
          const d = new Date(y, b.getMonth(), b.getDate());
          if (d >= f && d <= t) out.push({ key: `生日-${id}-${SD.iso(d)}`, kind: '生日', date: SD.iso(d), title: `生日 ${p.name}`, on: { type: 'person', id }, auto: true });
        }
      }
      if (kinds.has('加歲') && r && r.insured.length) {
        for (let y = f.getFullYear() - 1; y <= t.getFullYear(); y++) {
          const d = SD.addDays(SD.addMonths(new Date(y, b.getMonth(), b.getDate()), 6), 1), n = y - b.getFullYear();
          if (d >= f && d <= t) out.push({ key: `加歲-${id}-${SD.iso(d)}`, kind: '加歲', date: SD.iso(d), title: `加歲 ${p.name}（保險年齡 ${n}→${n + 1}）`, on: { type: 'person', id }, auto: true });
        }
      }
    }
    if (kinds.has('繳費')) {
      for (const p of (nos ? nos.map(n => D.policies[n]).filter(Boolean) : Object.values(D.policies))) {
        const s = SD.parse(p.start), per = SD.period(p.payMode);
        if (!s || !per || STOPPED.test(p.status || '')) continue;
        let k = Math.max(1, Math.floor(((f.getFullYear() - s.getFullYear()) * 12 + f.getMonth() - s.getMonth()) / per));
        for (let d = SD.addMonths(s, k * per); d <= t; d = SD.addMonths(s, ++k * per)) {
          if (d >= f) out.push({ key: `繳費-${p.no}-${SD.iso(d)}`, kind: '繳費', date: SD.iso(d), title: `繳費 ${this.nm(p.holder)}／${p.no}`, on: { type: 'policy', id: p.no }, auto: true });
        }
      }
    }
    return out;
  },
  /* 已轉成待辦的自動提醒不再列出（待辦的 from 記著來源 key；刪掉待辦後自動提醒會再出現） */
  autos(from, to, kinds, pids = null, nos = null) {
    const D = Store.data, cv = new Set(Object.values(D.tasks || {}).map(t => t.from).filter(Boolean));
    const raw = this.autoEvents(from, to, kinds, pids, nos).filter(it => !cv.has(it.key)), out = [], grp = new Map();
    // 同一天、同一位要保人有多張保單要繳費 → 收成一筆（「繳費 王小明（3 張：…）」），不要一張一筆
    raw.forEach(it => { const o = it.kind === '繳費' && D.policies[it.on.id]; if (!o) { out.push(it); return; } const k = o.holder + '\n' + it.date; (grp.get(k) || grp.set(k, []).get(k)).push(it); });
    grp.forEach((arr, k) => {
      if (arr.length === 1) { out.push(arr[0]); return; }
      const [h, date] = k.split('\n'), key = `繳費-${h}-${date}`; if (cv.has(key)) return;
      const nos = arr.map(x => x.on.id);
      out.push({ key, kind: '繳費', date, title: `繳費 ${this.nm(h)}（${nos.length} 張：${nos.join('、')}）`, on: { type: 'person', id: h }, auto: true, nos });
    });
    return out;
  },
  pass(it) {
    const S = this.sc, q = S.q.trim().toLowerCase();
    if (!S.kinds.has(it.kind)) return false;
    const g = this.gfCompute();   // 最上方的全域篩選：對象（保單看要保人）要在範圍內
    if (g.active) {
      if (g.P && !g.P.has(this.personOf(it.on))) return false;
      if (g.L && it.on && it.on.type === 'policy' && !g.L.has(it.on.id)) return false;
      if (g.L && it.nos && !it.nos.some(n => g.L.has(n))) return false;
    }
    return true && (!q || (it.title + ' ' + this.onLabel(it.on) + ' ' + (it.note || '')).toLowerCase().includes(q));
  },
  badge() {
    const b = document.querySelector('#nav [data-tab=schedule]'); if (!b) return;
    const lim = SD.iso(SD.addDays(SD.parse(this.today()), 7));
    const n = Store.data ? Object.values(Store.data.tasks || {}).filter(t => t.status !== '完成' && t.due <= lim).length : 0;
    const t = b.querySelector('i') || b; t.textContent = '排程' + (n ? ` (${n})` : '');
  },

  /* ---------- 共用元件 ---------- */
  rowActions(it) {
    return it.auto ? `<button class="ghost sm" data-conv="${E(it.key)}">轉成待辦</button>`
      : `${it.status === '完成' ? '' : this.snzHtml(it.task.id) + `<button class="sm" data-qdone="${E(it.task.id)}" title="做完了，結案">結案</button><button class="ghost sm" data-qnx="${E(it.task.id)}" title="做完但還有下一步：起一筆新的工作">接續…</button>`}<button class="ghost sm" data-mv="${E(it.task.id)}:-1" title="往前一個狀態">◀</button><button class="ghost sm" data-mv="${E(it.task.id)}:1" title="往後一個狀態">▶</button><button class="ghost sm" data-tdel="${E(it.task.id)}">刪除</button>`;
  },
  bindItems(root, map) {
    root.querySelectorAll('[data-mv]').forEach(b => b.onclick = e => {
      e.stopPropagation(); const [id, d] = b.dataset.mv.split(':'), t = Store.data.tasks[id], i = TSTATUS.indexOf(t.status || '待辦') + +d;
      if (i >= 0 && i < TSTATUS.length) Store.set('tasks', id, 'status', TSTATUS[i]);
    });
    root.querySelectorAll('[data-tdel]').forEach(b => b.onclick = e => { e.stopPropagation(); Store.removeTask(b.dataset.tdel); });
    root.querySelectorAll('[data-qdone]').forEach(b => b.onclick = e => { e.stopPropagation(); Store.set('tasks', b.dataset.qdone, 'status', '完成'); });
    root.querySelectorAll('[data-qnx]').forEach(b => b.onclick = e => { e.stopPropagation(); const t = Store.data.tasks[b.dataset.qnx]; if (!t) return; this.tkOpen(this.taskItem(t)); this.tk.nx = true; this.tkFill(); });
    root.querySelectorAll('[data-conv]').forEach(b => b.onclick = e => {
      e.stopPropagation(); const it = map.get(b.dataset.conv); if (it) Store.addTask({ kind: '追蹤', title: it.title, on: it.on, due: it.date, note: '由自動提醒轉成', from: it.key });
    });
    root.querySelectorAll('[data-open]').forEach(a => a.onclick = e => { e.preventDefault(); const id = this.personOf(JSON.parse(a.dataset.open)); if (id) { this.sel = id; this.lens = 'overview'; this.show('people'); } });
    root.querySelectorAll('[data-ik]').forEach(el => el.onclick = e => {   // 點卡片／列／日曆上的項目＝開明細（點到按鈕、連結、輸入欄不算）
      if (e.target.closest('button,a,select,input,textarea,label,summary')) return;
      e.stopPropagation(); const it = map && map.get(el.dataset.ik); if (it) this.tkOpen(it);
    });
    this.snzBind(root);
  },
  /* 日曆格子裡一個項目的提示字（滑過去看全部） */
  ikTip(it) { return [it.kind + '　' + it.date + (it.time ? ' ' + it.time : ''), it.title, this.onLabel(it.on), it.place ? '地點：' + this.pbFull(it.place, this.personOf(it.on)) : '', it.note].filter(Boolean).join('\n'); },
  onLink(on) { return `<a href="#" data-open='${E(JSON.stringify(on))}'>${E(this.onLabel(on))}</a>`; },

  /* ---------- 排程頁 ---------- */
  schedule() {
    if (this.need()) return;
    const S = this.sc; if (!S.month) S.month = this.today().slice(0, 7);
    $('#main').innerHTML = `<div class="bar"><span class="seg">${[['board', '看板'], ['cal', '日曆'], ['area', '區域'], ['map', '地圖'], ['list', '清單']].map(([k, n]) => `<button class="${S.view === k ? '' : 'ghost'}" data-sv="${k}">${n}</button>`).join('')}</span>
        <span class="small muted">範圍</span><select id="sdays">${[7, 14, 30, 60, 90, 180].map(d => `<option value="${d}"${S.days === d ? ' selected' : ''}>${d} 天內</option>`).join('')}</select>
        <input id="sq" type="search" placeholder="搜尋 內容／對象／備註" value="${E(S.q)}">
        <details class="kinds"><summary>種類（${S.kinds.size}/${TASK_KINDS.length + AUTO_KINDS.length}）</summary><div class="pop">${[...TASK_KINDS, ...AUTO_KINDS].map(k => `<label class="chk"><input type="checkbox" data-sk="${k}"${S.kinds.has(k) ? ' checked' : ''}>${k}${AUTO_KINDS.includes(k) ? '<span class="muted">（自動）</span>' : ''}</label>`).join('')}</div></details>
        <button class="ghost sm" id="svm" title="只看還沒完成的回電（拜訪時留了語音信箱的客人）">等回電（${this.vmCount()}）</button>
        <span class="grow"></span><label class="chk small"><input type="checkbox" id="smask" checked>行事曆不含姓名</label><button class="ghost sm" id="sics" title="下載 .ics，匯入手機／電腦行事曆（會提前一天提醒）">匯出行事曆（.ics）</button></div>
      
      <div class="bar" id="svf" style="margin:2px 0"></div>
      <div id="sbody"></div>
      <button class="fab" id="fab" title="新增排程">＋</button><div class="fabpanel" id="fabpanel" hidden><b class="small">新增排程</b><div id="sadd"></div></div>`;
    this.fabWire();
    $('#main').querySelectorAll('[data-sv]').forEach(b => b.onclick = () => { S.view = b.dataset.sv; this.schedule(); });
    $('#svm').onclick = () => this.vmShowList();
    $('#sdays').onchange = e => { S.days = +e.target.value; this.scBody(); };
    $('#sq').oninput = e => { S.q = e.target.value; this.scBody(); };
    $('#main').querySelectorAll('[data-sk]').forEach(c => c.onchange = () => { if (c.checked) S.kinds.add(c.dataset.sk); else S.kinds.delete(c.dataset.sk); $('.kinds summary').textContent = `種類（${S.kinds.size}/${TASK_KINDS.length + AUTO_KINDS.length}）`; this.scBody(); });
    $('#sics').onclick = () => this.scIcs($('#smask').checked);
    this.scAdd(); this.scBody();
  },
  scAdd() {
    const S = this.sc;
    $('#sadd').innerHTML = `<div class="bar small"><select id="nk">${TASK_KINDS.map(k => `<option>${k}</option>`).join('')}</select>
      <input id="nt" placeholder="標題（例如：送建議書）" size="22"><input id="nw" placeholder="掛在：姓名／身分證／保單號碼" size="24"><input id="nd" type="date" value="${E(S.day || '')}"><input id="nti" type="time" title="時間（選填）"><input id="npl" list="npl-l" placeholder="地點（選填）" size="14">${this.pbBtn()}${this.pbDatalist('npl-l', null)}<input id="nn" placeholder="備註（選填）" size="16"><button id="nadd">新增</button></div>
      <div id="nmsg" class="small warnc">${E(S.msg)}</div>`;
    this.pbBind($('#npl').parentNode);
    $('#nadd').onclick = () => {
      const D = Store.data, title = $('#nt').value.trim(), txt = $('#nw').value.trim(), due = $('#nd').value, say = t => { S.msg = t; $('#nmsg').textContent = t; };
      if (!title) return say('請填標題'); if (!due) return say('請選到期日');
      let on; if (D.policies[txt]) on = { type: 'policy', id: txt }; else { const f = this.findPerson(txt); if (f.id) on = { type: 'person', id: f.id }; else return say(f.many ? '同名有多人，請輸入身分證或「姓名（ID）」' : '找不到掛的對象（姓名、身分證或保單號碼）'); }
      S.msg = ''; Store.addTask({ kind: $('#nk').value, title, on, due, note: $('#nn').value.trim(), ...($('#nti').value ? { time: $('#nti').value } : {}), ...($('#npl').value.trim() ? { place: $('#npl').value.trim() } : {}) });
    };
  },
  scBody() {
    const S = this.sc, box = $('#sbody'), today = this.today(), map = new Map(), V = this.scV();
    const end = SD.iso(SD.addDays(SD.parse(today), S.days));
    this.scVfRender();
    // 排程（放進看板的）：非看板的看法依「看板狀態」勾選；自動提醒另外勾選，且受「種類」限制
    let tasks = this.taskItems().filter(it => this.pass(it)), autoK = new Set(AUTO_KINDS.filter(k => S.kinds.has(k)));
    if (S.view !== 'list') tasks = tasks.filter(it => !(it.task && this.tkNext(it.task)));   // 已接續新工作的原待辦：不再出現在看板／日曆／區域／地圖（清單仍看得到）
    if (V) { tasks = tasks.filter(it => V.st.has(it.status)); autoK = new Set([...autoK].filter(k => V.au.has(k))); }
    let autos = [];
    if (S.view === 'cal') {
      const [y, m] = S.month.split('-').map(Number), first = SD.iso(new Date(y, m - 1, 1)), last = SD.iso(new Date(y, m, 0));
      autos = this.autos(first, last, autoK).filter(it => this.pass(it));
      const soon = autoK.has('生日') ? this.autos(today, end, new Set(['生日'])).filter(it => this.pass(it)).sort((a, b) => this.dk(a).localeCompare(this.dk(b))) : null;
      return this.scCal(box, tasks.filter(t => t.date >= first && t.date <= last), autos, first, last, map, soon);
    }
    autos = this.autos(today, end, autoK).filter(it => this.pass(it));
    const keep = S.view === 'board' || S.view === 'list' ? tasks.filter(it => it.status !== '完成' || it.date >= SD.iso(SD.addDays(SD.parse(today), -30))) : tasks;
    [...keep, ...autos].forEach(it => map.set(it.key, it));
    if (S.view === 'board') this.scBoard(box, keep, autos);
    else if (S.view === 'area') this.scArea(box, keep, autos);
    else if (S.view === 'map') this.scMap(box, keep, autos, map);
    else this.scList(box, keep, autos);
    this.bindItems(box, map);
  },

  scPhone(it) { const p = Store.data.persons[this.personOf(it.on)], sp = p && Model.phonesSplit(p); return sp ? (sp.mobiles[0] || sp.homes[0] || (p.workPhones || [])[0] || '') : ''; },
  scPlace(it) { const p = Store.data.persons[this.personOf(it.on)], a = p && (p.addrs || [])[0], m = a && /^(.{2,3}[市縣])(.{1,3}?[區鄉鎮市])/.exec(a); return m ? m[1] + m[2] : ''; },
  age1(it) { const p = Store.data.persons[it.on.id], b = p && SD.parse(p.birth); return b ? `滿 ${SD.parse(it.date).getFullYear() - b.getFullYear()} 歲` : ''; },
  scCard(it) {
    const od = !it.auto && it.status !== '完成' && it.date < this.today();
    return `<div class="kcard clk${od ? ' od' : ''}${it.auto ? ' auto' : ''}" data-ik="${E(it.key)}" title="點一下看明細"><div class="small muted"><span class="tag">${E(it.kind)}</span> ${E(it.date)}${it.time ? ' ' + E(it.time) : ''}（${E(this.when(it.date))}）</div>
      <div><b>${E(it.title)}</b></div>${it.kind === '回電' && it.task ? `<div class="small">${this.vmInfo(it.task)}</div>` : ''}${it.place ? `<div class="small">地點：${this.pbLink(it.place, this.personOf(it.on))}</div>` : ''}<div class="small">${this.onLink(it.on)}</div>${it.note ? `<div class="small muted">${E(it.note)}</div>` : ''}<div class="kact">${this.rowActions(it)}</div></div>`;
  },
  scBoard(box, tasks, autos) {
    const cols = TSTATUS.map(s => [s, tasks.filter(t => t.status === s).sort((a, b) => this.dk(a).localeCompare(this.dk(b)))]);
    const au = autos.sort((a, b) => this.dk(a).localeCompare(this.dk(b)));
    box.innerHTML = `<div class="kb">${cols.map(([s, xs]) => `<div class="kcol"><div class="sectitle">${s}（${xs.length}）</div>${xs.map(it => this.scCard(it)).join('') || '<p class="muted small">無</p>'}</div>`).join('')}
      <div class="kcol"><div class="sectitle">自動提醒（${au.length}）</div>${au.slice(0, 40).map(it => this.scCard(it)).join('') || '<p class="muted small">這段期間沒有</p>'}${au.length > 40 ? `<p class="muted small">還有 ${au.length - 40} 筆，請縮小範圍或改用清單</p>` : ''}</div></div>
      <p class="muted small">卡片上的 ◀ ▶ 可改狀態；自動提醒由資料推算，實際以公司通知與條款為準。</p>`;
  },
  scList(box, tasks, autos) {
    const all = [...tasks, ...autos].sort((a, b) => this.dk(a).localeCompare(this.dk(b))), CAP = 500;
    box.innerHTML = `<div class="tablewrap"><table><thead><tr><th>日期</th><th>種類</th><th>內容</th><th>對象</th><th>電話</th><th>地區</th><th>狀態</th><th></th></tr></thead><tbody>${
      all.slice(0, CAP).map(it => `<tr class="clk${!it.auto && it.status !== '完成' && it.date < this.today() ? ' flag' : ''}" data-ik="${E(it.key)}" title="點一下看明細"><td>${E(it.date)}${it.time ? ' ' + E(it.time) : ''} <span class="muted small">${E(this.when(it.date))}</span></td><td><span class="tag">${E(it.kind)}</span></td>
        <td>${E(it.title)}${it.task && this.tkNext(it.task) ? ` <span class="chip gray" title="已接續到：${E(this.tkNext(it.task).title)}">已接續</span>` : ''}${it.place ? ` <span class="muted small">地點：${this.pbLink(it.place, this.personOf(it.on))}</span>` : ''}${it.note ? ` <span class="muted small">${E(it.note)}</span>` : ''}</td><td>${this.onLink(it.on)}</td><td class="small nowrap">${(ph => ph ? `<a href="${E(this.telHref(ph))}">${E(ph)}</a>` : '')(this.scPhone(it))}</td><td class="small nowrap">${E(this.scPlace(it))}</td><td>${it.auto ? '<span class="muted small">自動</span>' : E(it.status)}</td><td class="nowrap">${this.rowActions(it)}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">沒有項目</td></tr>'}</tbody></table></div>${all.length > CAP ? `<p class="muted small">只顯示前 ${CAP} 筆，共 ${all.length} 筆</p>` : ''}`;
  },
  scArea(box, tasks, autos) {
    const D = Store.data, G = {};
    const place = it => { const p = D.persons[this.personOf(it.on)], a = p && (p.addrs || [])[0], m = a && /^(.{2,3}[市縣])(.{1,3}?[區鄉鎮市])/.exec(a); return m ? [m[1], m[2]] : ['未填地址', '']; };
    [...tasks, ...autos].forEach(it => { const [c, d] = place(it); ((G[c] || (G[c] = {}))[d] || (G[c][d] = [])).push(it); });
    const cities = Object.keys(G).sort((a, b) => (a === '未填地址') - (b === '未填地址') || a.localeCompare(b, 'zh-Hant'));
    box.innerHTML = cities.map(c => `<details open class="card"><summary><b>${E(c)}</b> <span class="muted small">${Object.values(G[c]).reduce((n, x) => n + x.length, 0)} 筆</span></summary>${
      Object.keys(G[c]).sort((a, b) => a.localeCompare(b, 'zh-Hant')).map(d => `<div class="sectitle" style="margin-top:8px">${E(d || '（無區別）')}（${G[c][d].length}）</div><div class="kgrid">${G[c][d].sort((a, b) => this.dk(a).localeCompare(this.dk(b))).map(it => this.scCard(it)).join('')}</div>`).join('')}</details>`).join('')
      || '<p class="empty">這段期間沒有項目</p>';
    box.insertAdjacentHTML('beforeend', '<p class="muted small">依「對象的第一個地址」分組（保單看要保人）；完成的不列入。</p>');
  },
  /* 地圖：排程的對象（保單看要保人）依地址合成地點；沒有座標的放在所在行政區的中心點（虛線標記＝約略位置）。點標記列出那個地點的排程。 */
  scMap(box, tasks, autos, map) {
    const S = this.sc, D = Store.data, by = new Map();
    const locs = new Map();   // 位置 → { 客戶, 用來定位的「人」}：地點是指標（公司地址）、別名或地址時，依那個地址定位，否則用住家
    [...tasks, ...autos].forEach(it => { const id = this.personOf(it.on), p = D.persons[id]; if (!p) return; const L = this.pbLoc(it, p); if (!locs.has(L.key)) locs.set(L.key, { id, p: L.p }); (by.get(L.key) || by.set(L.key, []).get(L.key)).push(it); });
    const ents = [...by.entries()].map(([key, a]) => { const l = locs.get(key); return { id: l.id, p: l.p, ids: [l.id], name: l.p.name, w: a.length, items: a, link: 'p:' + l.id }; });
    const R = this.siteGroup(ents, this.mp.approx !== false), total = [...by.values()].reduce((n, a) => n + a.length, 0), lost = R.noloc.reduce((n, e) => n + (e.w || 1), 0);
    const sels = [].concat(S.mapSel || []).filter(k => R.sites.some(s => s.key === k)), selSites = R.sites.filter(s => sels.includes(s.key)), site = selSites[0], shown = selSites.flatMap(s => s.entries.flatMap(e => e.items));
    shown.forEach(it => map.set(it.key, it));
    const nEx = R.sites.filter(s => s.level === 'exact').length;
    box.innerHTML = `<div class="bar small"><span class="muted">${R.sites.length} 個地點（精準 ${nEx}、約略 ${R.sites.length - nEx}）；共 ${total - lost} 筆可定位，${lost} 筆無法定位（沒填地址）</span><span class="grow"></span>${this.tileSel()}<label class="chk" title="沒有座標的，用所在行政區的中心點表示"><input type="checkbox" id="sma"${this.mp.approx !== false ? ' checked' : ''}>約略位置（以區）</label><label class="chk"><input type="checkbox" id="smh"${this.mp.heat ? ' checked' : ''}>熱力（依筆數）</label></div>
      ${R.sites.length ? `<div id="scmapm" class="gm" style="height:420px"></div>${this.tileNote()}` : '<p class="empty">這段期間的排程對象都沒有可定位的地址。座標可在「地點」頁點一下標位置、人頁手動填，或用 tools/geocode.py 補。</p>'}
      ${site ? `<div class="sectitle" style="margin-top:8px">${E(selSites.flatMap(s => s.entries).slice(0, 4).map(e => e.name).join('、'))}${selSites.reduce((n, s) => n + s.n, 0) > 4 ? ' 等' : ''}（${shown.length} 筆）<button class="ghost sm" id="smx">取消選取</button></div><div class="kgrid">${shown.sort((a, b) => this.dk(a).localeCompare(this.dk(b))).map(it => this.scCard(it)).join('')}</div>` : ''}`;
    if (R.sites.length) {
      const pts = R.sites.map(x => ({ lat: x.lat, lng: x.lng })), m = this.gmake($('#scmapm'), { onMarker: id => { S.mapSel = id; S.mapV = { c: m.c, z: m.z }; this.scBody(); }, onCluster: ids => { S.mapSel = ids; S.mapV = { c: m.c, z: m.z }; this.scBody(); }, onFit: () => m.fit(pts) }, 'sc');
      const mxw = Math.max(0, ...R.sites.map(x => x.entries.reduce((n, e) => n + (e.w || 1), 0)));
      m.setMarkers(R.sites.map(x => { const ex = x.level === 'exact', w = x.entries.reduce((n, e) => n + (e.w || 1), 0); return { id: x.key, lat: x.lat, lng: x.lng, w, n: w, r: ex ? 24 : x.level === 'dist' ? 56 : 90, bubble: 0, approx: !ex, label: w > 1 ? String(w) : '', title: `${x.entries.slice(0, 5).map(e => e.name).join('、')}${x.n > 5 ? '…' : ''}（${w} 筆）${ex ? '' : '｜約略位置：' + x.key.slice(2)}` }; }));
      m.setHeatInfo({ what: '排程筆數', hi: mxw ? mxw + ' 筆' : '' });
      m.setHeat(!!this.mp.heat); m.setSelected(sels); if (S.mapV) { m.setView(S.mapV.c.lat, S.mapV.c.lng, S.mapV.z); S.mapV = null; } else m.fit(pts);
      this.tileBind(box);
    }
    const keepV = () => { const gm = this._gms.find(x => x.tag === 'sc'); if (gm) S.mapV = { c: gm.c, z: gm.z }; };
    $('#smh').onchange = e => { this.mp.heat = e.target.checked; keepV(); this.scBody(); };
    $('#sma').onchange = e => { this.mp.approx = e.target.checked; this.scBody(); };
    const x = $('#smx'); if (x) x.onclick = () => { S.mapSel = ''; this.scBody(); };
  },
  scCal(box, tasks, autos, first, last, map, soon) {
    const S = this.sc, [y, m] = S.month.split('-').map(Number), all = [...tasks, ...autos], by = {};
    all.forEach(it => { map.set(it.key, it); (by[it.date] || (by[it.date] = [])).push(it); });
    const lead = new Date(y, m - 1, 1).getDay(), n = new Date(y, m, 0).getDate(), cells = [];
    for (let i = 0; i < lead; i++) cells.push('<div class="cday off"></div>');
    for (let d = 1; d <= n; d++) {
      const iso = SD.iso(new Date(y, m - 1, d)), xs = by[iso] || [];
      cells.push(`<div class="cday${iso === this.today() ? ' today' : ''}${iso === S.day ? ' sel' : ''}" data-day="${iso}"><div class="dn">${d}</div>${xs.slice(0, 3).map(it => `<div class="citem clk${it.auto ? ' auto' : ''}" data-ik="${E(it.key)}" title="${E(this.ikTip(it))}">${it.time ? E(it.time) + ' ' : ''}${it.auto ? '' : E(this.nm(this.personOf(it.on))) + '　'}${E(it.title)}</div>`).join('')}${xs.length > 3 ? `<div class="muted small">+${xs.length - 3}</div>` : ''}</div>`);
    }
    const sel = S.day && by[S.day] ? by[S.day] : [];
    box.innerHTML = `<div class="bar"><button class="ghost sm" id="cprev">◀</button><b>${y} 年 ${m} 月</b><button class="ghost sm" id="cnext">▶</button><button class="ghost sm" id="ctoday">本月</button><span class="muted small">點日期可看當天、並預填新增排程的日期</span></div>
      <div class="cal">${['日', '一', '二', '三', '四', '五', '六'].map(w => `<div class="cw">${w}</div>`).join('')}${cells.join('')}</div>
      ${S.day ? `<div class="sectitle" style="margin-top:12px">${E(S.day)}（${sel.length} 筆）</div><div class="kgrid">${sel.map(it => this.scCard(it)).join('') || '<p class="muted small">這天沒有項目</p>'}</div>` : ''}
      ${soon ? `<div class="sectitle" style="margin-top:12px">近 ${S.days} 天生日（${soon.length} 位）</div>${soon.length ? `<div class="tablewrap"><table><tbody>${soon.slice(0, 60).map(it => { soon.forEach(x => map.set(x.key, x)); return `<tr class="clk" data-ik="${E(it.key)}" title="點一下看明細"><td class="nowrap">${E(it.date)} <span class="muted small">${E(this.when(it.date))}</span></td><td>${this.onLink(it.on)}</td><td class="small muted">${E(this.age1(it))}</td><td class="nowrap">${this.rowActions(it)}</td></tr>`; }).join('')}</tbody></table></div>${soon.length > 60 ? `<p class="muted small">還有 ${soon.length - 60} 位，請縮小範圍</p>` : ''}` : '<p class="muted small">這段期間沒有</p>'}` : ''}`;
    const go = dm => { const d = new Date(y, m - 1 + dm, 1); S.month = SD.iso(d).slice(0, 7); S.day = ''; this.scBody(); };
    $('#cprev').onclick = () => go(-1); $('#cnext').onclick = () => go(1);
    $('#ctoday').onclick = () => { S.month = this.today().slice(0, 7); S.day = ''; this.scBody(); };
    box.querySelectorAll('[data-day]').forEach(c => c.onclick = () => { S.day = c.dataset.day; this.scBody(); const nd = $('#nd'); if (nd) nd.value = S.day; });
    this.bindItems(box, map);
  },

  /* 匯出 .ics：目前篩選下、未完成的排程＋範圍內的自動提醒。行事曆常同步到雲端（海外服務），預設不寫姓名，只寫種類與日期。 */
  /* 有指定時間的排程：本機時間（不帶時區），預設 1 小時 */
  icsTimed(it) {
    const [y, m, d] = it.date.split('-').map(Number), [h, mi] = it.time.split(':').map(Number), f = x => x.getFullYear() + String(x.getMonth() + 1).padStart(2, '0') + String(x.getDate()).padStart(2, '0') + 'T' + String(x.getHours()).padStart(2, '0') + String(x.getMinutes()).padStart(2, '0') + '00';
    return ['DTSTART:' + f(new Date(y, m - 1, d, h, mi)), 'DTEND:' + f(new Date(y, m - 1, d, h, mi + 60))];
  },
  scIcs(mask) {
    const S = this.sc, today = this.today(), end = SD.iso(SD.addDays(SD.parse(today), S.days));
    const items = [...this.taskItems().filter(it => this.pass(it) && it.status !== '完成'),
      ...this.autos(today, end, new Set(AUTO_KINDS.filter(k => S.kinds.has(k)))).filter(it => this.pass(it))];
    const esc = t => String(t || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    const ymd = d => d.replace(/-/g, ''), nxt = d => ymd(SD.iso(SD.addDays(SD.parse(d), 1))), stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//crm//ZH-TW', 'CALSCALE:GREGORIAN'];
    items.forEach(it => {
      const who = mask || it.auto ? '' : this.nm(this.personOf(it.on)), title = mask ? `${it.kind}提醒（見客戶管理）` : (who && !it.title.includes(who) ? who + '：' : '') + it.title;
      lines.push('BEGIN:VEVENT', `UID:${esc(it.key)}@crm.local`, 'DTSTAMP:' + stamp, ...(it.time ? this.icsTimed(it) : ['DTSTART;VALUE=DATE:' + ymd(it.date), 'DTEND;VALUE=DATE:' + nxt(it.date)]),
        'SUMMARY:' + esc(title), ...(mask ? [] : ['DESCRIPTION:' + esc(it.note)]), ...(mask || !it.place ? [] : ['LOCATION:' + esc(this.pbFull(it.place, this.personOf(it.on))), ...((i => i && i.url ? ['URL:' + i.url] : [])(this.pbInfo(it.place, this.personOf(it.on))))]), 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(title), 'TRIGGER:-P1D', 'END:VALARM', 'END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' }));
    a.download = `排程_${today}.ics`; a.click();
    S.msg = `已匯出 ${items.length} 筆${mask ? '（不含姓名）' : '（含姓名；行事曆若同步到雲端，請先確認公司規定）'}`; $('#nmsg').textContent = S.msg;
    return items.length;
  },

  /* ---------- 人頁：時間軸與提醒 ---------- */
  pTimeline(body, p) {
    const D = Store.data, inv = this.involved(p.id), nos = new Set(inv.all), today = this.today(), to = SD.iso(SD.addMonths(SD.parse(today), 12)), map = new Map();
    const tasks = this.taskItems().filter(it => (it.on.type === 'person' && it.on.id === p.id) || (it.on.type === 'policy' && nos.has(it.on.id)));
    const autos = this.autos(today, to, new Set(AUTO_KINDS), [p.id], inv.holder);
    const all = [...tasks, ...autos].sort((a, b) => this.dk(a).localeCompare(this.dk(b)));
    all.forEach(it => map.set(it.key, it));
    const tlv = this.tlv || 'list', row = it => `<tr class="clk${!it.auto && it.status !== '完成' && it.date < today ? ' flag' : ''}" data-ik="${E(it.key)}" title="點一下看明細"><td>${E(it.date)}${it.time ? ' ' + E(it.time) : ''} <span class="muted small">${E(this.when(it.date))}</span></td><td><span class="tag">${E(it.kind)}</span></td><td>${E(it.title)}${it.kind === '回電' && it.task ? ' ' + this.vmInfo(it.task) : ''}${it.place ? ` <span class="muted small">地點：${this.pbLink(it.place, this.personOf(it.on))}</span>` : ''}${it.note ? ` <span class="muted small">${E(it.note)}</span>` : ''}</td>
          <td class="small">${E(this.onLabel(it.on))}</td><td>${it.auto ? '<span class="muted small">自動</span>' : `<select data-st="${E(it.task.id)}">${TSTATUS.map(s => `<option${s === it.status ? ' selected' : ''}>${s}</option>`).join('')}</select>`}</td>
          <td class="nowrap">${it.auto ? this.rowActions(it) : `${it.status === '完成' ? '' : this.snzHtml(it.task.id)}<button class="ghost sm" data-tdel="${E(it.task.id)}">刪除</button>`}</td></tr>`;
    const head = '<thead><tr><th>日期</th><th>種類</th><th>內容</th><th>掛在</th><th>狀態</th><th></th></tr></thead>', empty = '<tr><td colspan="6" class="muted">沒有排程，也沒有未來 12 個月的自動提醒（缺生日或保險始期時推算不出來）</td></tr>';
    const table = tlv === 'group'
      ? [...TASK_KINDS, ...AUTO_KINDS].map(k => [k, all.filter(it => it.kind === k)]).filter(x => x[1].length).map(([k, xs]) => `<details open class="card"><summary><b>${E(k)}</b> <span class="muted small">${xs.length} 筆${AUTO_KINDS.includes(k) ? '（自動）' : ''}</span></summary><div class="tablewrap"><table>${head}<tbody>${xs.map(row).join('')}</tbody></table></div></details>`).join('') || `<div class="tablewrap"><table>${head}<tbody>${empty}</tbody></table></div>`
      : `<div class="tablewrap"><table>${head}<tbody>${all.map(row).join('') || empty}</tbody></table></div>`;
    body.innerHTML = `<div class="sectitle">提醒（排程＋未來 12 個月的自動提醒）</div>
      <div class="bar small"><span class="seg">${[['list', '清單'], ['group', '分類']].map(([k, n]) => `<button class="${tlv === k ? '' : 'ghost'}" data-tlv="${k}">${n}</button>`).join('')}</span><select id="tk">${TASK_KINDS.map(k => `<option>${k}</option>`).join('')}</select><input id="tt" placeholder="標題" size="20"><input id="td" type="date"><input id="tti" type="time" title="時間（選填）"><input id="tpl" list="tpl-l" placeholder="地點（選填）" size="12">${this.pbBtn()}${this.pbDatalist('tpl-l', p)}<input id="tn" placeholder="備註（選填）" size="16"><button id="tadd">新增排程</button><span id="tmsg" class="warnc"></span></div>
      ${table}
      <p class="muted small">生日、加歲、繳費由資料推算（加歲日＝生日後滿 6 個月的隔天；繳費日＝保險始期＋繳別；同一天多張保單的繳費合成一筆），實際以公司通知與條款為準。</p>`;
    body.querySelectorAll('[data-tlv]').forEach(b => b.onclick = () => { this.tlv = b.dataset.tlv; this.pTimeline(body, p); });
    $('#tadd').onclick = () => {
      const title = $('#tt').value.trim(), due = $('#td').value;
      if (!title || !due) { $('#tmsg').textContent = '請填標題與到期日'; return; }
      Store.addTask({ kind: $('#tk').value, title, on: { type: 'person', id: p.id }, due, note: $('#tn').value.trim(), ...($('#tti').value ? { time: $('#tti').value } : {}), ...($('#tpl').value.trim() ? { place: $('#tpl').value.trim() } : {}) });
    };
    this.pbBind(body);
    body.querySelectorAll('[data-st]').forEach(s => s.onchange = () => Store.set('tasks', s.dataset.st, 'status', s.value));
    this.bindItems(body, map);
  },
});
