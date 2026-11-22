/* 拜訪記錄：人頁的「拜訪記錄」視角。資料在 p.visits（見 model.js），所有寫入走 Store.set／Store.addTask，所以有改動記錄、可回復。
 * 方式（電話／面談…）可自己輸入新的，用過的會自動出現在選單；時間存到秒，預設是按下「新增」的那一刻。
 * 結果「沒連絡到」：不算拜訪、不刷新「上次拜訪」，並預設在 3 天後的日曆排一個再訪（排程裡的「拜訪」）。
 * 任何拜訪都可以選時間／地點加到日曆（排程的 time／place 欄位）。
 * 「上次拜訪」是算出來的（不另存）：有記錄＝最新一筆「有連絡到」的；沒有＝要保人名下最近一張保單的生效日＋1 年（推估）。 */
Object.assign(App, {
  vEdit: '', vDel: '', vMsg: '', vOwner: '', vFu: '', vType: '', vPre: null, REVISIT_DAYS: 3,
  lvOf(p) { return Model.lastVisit(p, Store.data, Store.idx.roles, this.today()); },
  /* 小標籤用：2026-05-12／2026-05-12（推估）／— */
  lvShort(l) { return l.date ? l.date + (l.src === '推估' ? '（推估）' : '') : '—'; },
  lvTip(l) {
    if (!l.date) return '尚無拜訪記錄，也沒有可推估的保單';
    return l.src === '記錄' ? '最近一筆有連絡到的拜訪：' + l.ts + (l.type ? '（' + l.type + '）' : '') : `無拜訪記錄，依保單 ${l.base} 生效日 ${l.start} ＋1 年推估`;
  },
  /* 距今：N 天前／約 N 個月前／約 N 年前；推估日期還沒到＝尚未到期 */
  lvAgo(l) {
    const d = l.days; if (d == null) return '';
    return d < 0 ? '推估日期還沒到' : d === 0 ? '今天' : d < 60 ? d + ' 天前' : d < 730 ? '約 ' + Math.round(d / 30.4) + ' 個月前' : '約 ' + (d / 365.25).toFixed(1) + ' 年前';
  },
  /* 方式選單：預設清單＋資料裡用過的（含自己輸入的新方式） */
  vtypes() {
    const set = new Set(Model.VISIT_TYPES); Object.values(Store.data.persons).forEach(p => (p.visits || []).forEach(v => { if (v.type) set.add(v.type); }));
    return [...set];
  },
  /* 地點選單：這個人的地址、公司地址，加上他以前拜訪用過的地點 */
  vplaces(p) { return [...new Set([...(p.addrs || []), ...Model.jobsOf(p).map(j => j.addr), ...(p.visits || []).map(v => v.place), ...Object.values(Store.data.tasks || {}).filter(t => t.place && this.personOf(t.on) === p.id).map(t => t.place)].filter(Boolean))]; },
  vSave(p, list) { Store.set('persons', p.id, 'visits', list.slice().sort((a, b) => b.ts.localeCompare(a.ts) || String(b.id).localeCompare(String(a.id), 'en', { numeric: true }))); },

  /* 還沒完成的「拜訪」排程：{人id: [task…]}（依日期、時間）；保單上的排程算在要保人身上 */
  vplanMap() {
    const D = Store.data, key = D.log.length + '|' + Object.keys(D.tasks || {}).length;
    if (this._vp && this._vp.D === D && this._vp.key === key) return this._vp.m;
    const m = {}; Object.values(D.tasks || {}).forEach(t => { if (t.kind === '拜訪' && t.status !== '完成' && t.due && t.on) { const id = this.personOf(t.on); if (id) (m[id] || (m[id] = [])).push(t); } });
    Object.values(m).forEach(a => a.sort((x, y) => (x.due + ' ' + (x.time || '')).localeCompare(y.due + ' ' + (y.time || ''))));
    this._vp = { D, key, m }; return m;
  },
  vplansOf(id) { return this.vplanMap()[id] || []; },
  addDaysIso(n) { return SD.iso(SD.addDays(SD.parse(this.today()), n)); },
  /* 日曆上的標題：有連絡到、約好了＝「已約訪」；沒連絡到＝「再訪」。方式（LINE、電話…）是怎麼連絡的，放在備註，不放標題；碰面的地方放在排程的「地點」。 */
  vPlanTitle(result) { return result === Model.NOREACH ? '再訪' : '已約訪'; },
  vPlanNote(result, type, ts) { return `${type ? type + ' ' : ''}${result === Model.NOREACH ? '沒連絡到，再訪' : '連絡約訪'}（接續 ${String(ts || '').slice(0, 16)} 的記錄）`; },
  /* 這筆拜訪記錄對應的日曆排程（用 vref＋對象比對；不同人的記錄編號會重複，所以要連人一起比） */
  vLink(p, vid) { return Object.values(Store.data.tasks || {}).find(t => t.vref === vid && this.personOf(t.on) === p.id) || null; },
  vLinkOpen(p, vid) { const t = this.vLink(p, vid); return !!t && t.status !== '完成'; },
  vLinkChip(p, vid) { const t = this.vLink(p, vid); return t ? `<button class="ghost sm" data-ktk="${E(t.id)}" title="開啟這筆日曆排程的明細">日曆 ${E(t.due.slice(5))}${t.time ? ' ' + E(t.time) : ''}${t.status === '完成' ? '（完成）' : ''}</button>` : ''; },
  vCalRows(p, v, d3) {
    const lk = this.vLink(p, v.id);
    return `<label>日曆</label><div><label class="chk"><input type="checkbox" data-vf="cal"${lk ? ' checked' : ''}>有加到日曆（已約訪／再訪）</label><div class="bar" data-vcalbox${lk ? '' : ' hidden'}><input type="date" data-vf="cd" value="${E(lk ? lk.due : d3)}" title="日期"><input type="time" data-vf="ct" value="${E((lk && lk.time) || '')}" title="時間（選填，不填＝整天）"><input data-vf="cp" list="vpl" size="22" placeholder="地點（選填）" value="${E(lk ? lk.place || '' : v.place || '')}">${this.pbBtn()}</div>${lk && lk.status === '完成' ? '<div class="muted small">這筆排程已標成完成</div>' : ''}</div>`;
  },
  /* 修改拜訪記錄後，同步日曆上對應的排程：日期、時間、地點跟著改；標題、備註若還是系統自動寫的，也跟著新的結果／方式重寫；取消勾選就刪掉排程；新勾選就新增 */
  vSyncPlan(p, vid, o) {
    const lk = this.vLink(p, vid);
    if (!o.cal) { if (lk) Store.removeTask(lk.id); return; }
    const title = this.vPlanTitle(o.result), note = this.vPlanNote(o.result, o.type, o.ts);
    if (!lk) { this.vAddPlan(p, { date: o.date, time: o.time, place: o.place, vref: vid, title, note }); return; }
    const set = (f, v) => { if ((lk[f] || '') !== v) Store.set('tasks', lk.id, f, v); };
    set('due', o.date); set('time', o.time || ''); set('place', o.place || '');
    if (/^(再訪|已約訪|下次拜訪)/.test(lk.title)) set('title', title);
    if (!lk.note || /（接續 .* 的記錄）$|接續 .* 的拜訪記錄$/.test(lk.note)) set('note', note);
  },
  /* 加一筆拜訪排程到日曆 */
  vAddPlan(p, o) {
    return Store.addTask({ kind: '拜訪', title: o.title || '拜訪', on: { type: 'person', id: p.id }, due: o.date, note: o.note || '', ...(o.time ? { time: o.time } : {}), ...(o.place ? { place: o.place } : {}), ...(o.vref ? { vref: o.vref } : {}) });
  },
  visitHints(p) {
    const l = this.lvOf(p); if (!l.miss) return [];
    if (this.vplansOf(p.id).length) return [];
    return [{ title: '上次沒連絡到，還沒有排再訪', body: `${l.miss.ts.slice(0, 16)} 嘗試聯絡${l.miss.type ? '（' + l.miss.type + '）' : ''}沒連絡到，不計入上次拜訪。到「拜訪記錄」按「${this.REVISIT_DAYS} 天後再訪」就會排進日曆。`, basis: '依據：拜訪記錄' }];
  },

  pVisit(body, p) {
    if (this.vOwner !== p.id) { this.vOwner = p.id; this.vEdit = ''; this.vDel = ''; this.vMsg = ''; this.vFu = ''; }
    const NO = Model.NOREACH, vs = Model.visitsOf(p), lv = this.lvOf(p), types = this.vtypes(), places = this.vplaces(p), now = Store.now().replace(' ', 'T'), tv = ts => ts.replace(' ', 'T');
    const pre = this.vPre || {}; this.vPre = null; const today = this.today(), d3 = this.addDaysIso(this.REVISIT_DAYS), plans = this.vplansOf(p.id);
    const dl = '<datalist id="vtl">' + types.map(t => `<option value="${E(t)}">`).join('') + '</datalist>' + this.pbDatalist('vpl', p);
    const sel = (cur, extra = '') => `<select ${extra}>${Model.VISIT_RESULTS.map(r => `<option${(cur || '已連絡') === r ? ' selected' : ''}>${r}</option>`).join('')}</select>`;
    const sum = (lv.date
      ? `上次拜訪：<b>${E(lv.date)}</b> <span class="chip${lv.src === '推估' ? ' gray' : ''}">${lv.src === '記錄' ? '記錄' : '推估'}</span> <span class="muted">${E(this.lvAgo(lv))}</span><div class="muted small">${E(this.lvTip(lv))}</div>`
      : `上次拜訪：<b>—</b> <div class="muted small">${E(this.lvTip(lv))}</div>`)
      + (lv.miss ? `<div class="small warnc">最近一次嘗試（${E(lv.miss.ts.slice(0, 16))}${lv.miss.type ? '・' + E(lv.miss.type) : ''}）沒連絡到，不計入上次拜訪。${plans.length ? '' : `<button class="sm" id="vquick">${this.REVISIT_DAYS} 天後再訪（${E(d3.slice(5))}）</button>`}</div>` : '');
    const plan = t => { const dd = SD.days(SD.parse(today), SD.parse(t.due)), od = dd < 0; return `<div class="vplan clk${od ? ' od' : ''}" title="點一下看明細" data-t="${E(t.id)}"><b>${E(t.due)}${t.time ? ' ' + E(t.time) : ''}</b> <span class="small ${od ? 'warnc' : 'muted'}">${E(this.when(t.due))}</span>${t.place ? ` <span class="small">地點：${this.pbLink(t.place, p.id)}</span>` : ''} <span>${E(t.title)}</span>${t.note ? ` <span class="muted small">${E(t.note)}</span>` : ''}
        <span class="grow"></span>${this.snzHtml(t.id)}<input type="date" data-pdue="${E(t.id)}" value="${E(t.due)}" title="改日期"><input type="time" data-ptime="${E(t.id)}" value="${E(t.time || '')}" title="改時間（清空＝整天）"><button class="sm" data-pdone="${E(t.id)}" title="標成完成，並帶地點到下面的新增表單">完成並記錄</button><button class="ghost sm" data-pdel="${E(t.id)}">刪除</button></div>`; };
    const card = v => this.vEdit === v.id
      ? `<div class="vcard edit" data-v="${E(v.id)}"><div class="form"><label>時間</label><input type="datetime-local" step="1" data-vf="ts" value="${E(tv(v.ts))}">
          <label>方式</label><input data-vf="type" list="vtl" value="${E(v.type)}" size="14" placeholder="電話、面談…">
          <label>結果</label><div class="bar" style="margin:0">${sel(v.result, 'data-vf="result"')}<label class="chk" data-vmw${v.result === NO ? '' : ' hidden'}><input type="checkbox" data-vf="vm"${v.vm ? ' checked' : ''}>已留語音信箱</label></div><label>地點</label><div class="bar" style="margin:0"><input data-vf="place" list="vpl" value="${E(v.place || '')}" size="30" placeholder="選填">${this.pbBtn()}</div>
          <label>內容</label><textarea data-vf="note" rows="3">${E(v.note)}</textarea>${this.vCalRows(p, v, d3)}</div>
          <div class="bar"><button class="sm" data-vsave="${E(v.id)}">儲存</button><button class="ghost sm" data-vcancel>取消</button><span class="small warnc" data-vmsg></span></div></div>`
      : `<div class="vcard${Model.isReached(v) ? '' : ' miss'}" data-v="${E(v.id)}"><div class="vh"><b class="vts">${E(v.ts)}</b>${v.type ? `<span class="chip">${E(v.type)}</span>` : ''}${Model.isReached(v) ? '' : `<span class="chip warn">${NO}</span>`}${this.vmChip(p, v)}${v.place ? `<span class="small muted">地點：${this.pbLink(v.place, p.id)}</span>` : ''}${this.fuChips(p, v.id)}<span class="grow"></span>
          ${this.vLinkChip(p, v.id)}<button class="ghost sm" data-vfu="${E(v.id)}" title="這次拜訪之後：申請理賠、想買房、想買保險、轉介紹">＋ 後續事項</button><button class="ghost sm" data-vedit="${E(v.id)}">修改</button><button class="ghost sm${this.vDel === v.id ? ' warnb' : ''}" data-vdel="${E(v.id)}">${this.vDel === v.id ? (this.vLinkOpen(p, v.id) ? '確定刪除（連日曆）？' : '確定刪除？') : '刪除'}</button></div>
          ${v.note ? `<div class="vnote">${E(v.note)}</div>` : '<div class="vnote muted small">（沒有填內容）</div>'}</div>`;
    body.innerHTML = `<div class="sectitle">拜訪記錄（新的在上）</div>
      <div class="vsum">${sum}</div>
      ${this.vmBannerHtml(p)}
      ${this.fuSummaryHtml(p)}
      ${plans.length ? `<div class="vplans"><div class="sectitle small">預定的拜訪（在排程的日曆上）</div>${plans.map(plan).join('')}</div>` : ''}
      <div class="vcard add"><div class="sectitle small">新增拜訪記錄</div><div class="form"><label>時間</label><div class="bar" style="margin:0"><input type="datetime-local" step="1" id="vts" value="${E(now)}"><span class="muted small" id="vtsh">沒改動時間＝按「新增」那一刻（含秒）</span></div>
        <label>方式</label><input id="vtype" list="vtl" value="${E(pre.type || this.vType || (types.includes('電話') ? '電話' : types[0] || ''))}" size="14" placeholder="電話、面談…可自己輸入新的方式">${dl}
        <label>結果</label><div class="bar" style="margin:0">${sel('', 'id="vres"')}<span class="muted small">沒連絡到＝不算拜訪、不刷新上次拜訪，預設 ${this.REVISIT_DAYS} 天後再訪</span><label class="chk" id="vvmw" hidden><input type="checkbox" id="vvm">已留語音信箱（等對方回電）</label></div>
        <label>地點</label><div class="bar" style="margin:0"><input id="vplace" list="vpl" value="${E(pre.place || '')}" size="30" placeholder="選填：在哪裡見面（可選住家、公司、地點簿）">${this.pbBtn()}</div>
        <label>內容</label><textarea id="vnote" rows="3" placeholder="談了什麼、客戶反應、下次要做什麼…（Ctrl＋Enter 新增）"></textarea>
        <label>日曆</label><div><label class="chk"><input type="checkbox" id="vcal">同時加到日曆（下次拜訪／再訪）</label>
          <div class="bar" id="vcalbox" hidden><input type="date" id="vcd" value="${E(d3)}" title="日期"><input type="time" id="vct" title="時間（選填，不填＝整天）"><input id="vcp" list="vpl" placeholder="地點（選填）" size="22">${this.pbBtn()}</div></div>
        <label>後續事項</label><div id="fun">${this.fuFormHtml()}</div></div>
        <div class="bar"><button id="vadd">新增拜訪記錄</button><span class="small warnc" id="vamsg">${E(this.vMsg)}</span></div></div>
      <div class="vcard add"><div class="sectitle small">預約拜訪（只加到日曆，不記錄）</div><div class="bar small"><input type="date" id="pd" title="日期"><input type="time" id="pt" title="時間（選填）"><input id="pp" list="vpl" placeholder="地點（選填）" size="22">${this.pbBtn()}<input id="pn" placeholder="備註（選填）" size="18"><button id="padd">加到日曆</button><span class="warnc" id="pamsg"></span></div></div>
      ${vs.length ? vs.map(v => card(v) + (this.vFu === v.id ? this.fuPanelHtml(v.id) : '')).join('') : '<p class="muted small">還沒有拜訪記錄。有記錄之後，「上次拜訪」就以最新一筆有連絡到的為準；現在是依保單推估。</p>'}
      <p class="muted small">時間用這台電腦的本機時間，存到秒。修改、刪除都會留在改動記錄（資料頁）可回復。日曆上的拜訪在「排程」頁，可匯出 .ics。</p>`;
    let auto = true, calManual = false; const ts = $('#vts', body), cal = $('#vcal', body), box = $('#vcalbox', body), res = $('#vres', body);
    ts.oninput = () => { auto = false; $('#vtsh', body).textContent = '已指定時間'; };
    const vp = $('#vplace', body), vc = $('#vcp', body); let pMan = false;   // 日曆的地點預設跟著上面的「地點」；自己改過就不再動它
    vc.oninput = () => { pMan = vc.value !== ''; }; vp.oninput = vp.onchange = () => { if (!pMan) vc.value = vp.value; };
    const vmw = $('#vvmw', body), vmc = $('#vvm', body), syncVm = () => { vmw.hidden = res.value !== NO; if (res.value !== NO) vmc.checked = false; };
    const syncCal = () => { if (!calManual) cal.checked = res.value === NO; box.hidden = !cal.checked; if (cal.checked && !$('#vcd', body).value) $('#vcd', body).value = d3; if (cal.checked && !pMan) vc.value = vp.value; };
    res.onchange = () => { calManual = false; syncCal(); syncVm(); }; cal.onchange = () => { calManual = true; syncCal(); }; syncCal(); syncVm();
    const add = () => {
      const t = auto ? Store.now() : Model.visitTs(ts.value), type = $('#vtype', body).value.trim(), note = $('#vnote', body).value.trim(), place = $('#vplace', body).value.trim(), result = res.value, say = m => { $('#vamsg', body).textContent = m; };
      if (!t) return say('時間看不懂，請重新選');
      if (cal.checked && !$('#vcd', body).value) return say('要加到日曆的話，請選日期');
      const fu = this.fuRead($('#fun', body)); if (fu.err) return say(fu.err);
      const id = Model.nextId(Object.fromEntries((p.visits || []).map(v => [v.id, 1])), 'V'); this.vMsg = ''; this.vType = type;
      if (cal.checked) this.vAddPlan(p, { date: $('#vcd', body).value, time: $('#vct', body).value, place: $('#vcp', body).value.trim() || place, vref: id, title: this.vPlanTitle(result), note: this.vPlanNote(result, type, t) });
      this.fuCreate(p, id, t, fu.items);   // 後續事項：理賠、買房、保險需求、轉介紹，各自放到對應的地方
      const vm = result === NO && vmc.checked; if (vm) this.vmCreate(p, id, t); else if (result !== NO) this.vmReached(p);   // 留了語音信箱→建回電待辦；有連絡到→完成這位客人未完成的回電
      this.vSave(p, [...(p.visits || []), { id, ts: t, type, result, ...(vm ? { vm: true } : {}), ...(place ? { place } : {}), note }]);
    };
    $('#vadd', body).onclick = add;
    $('#vnote', body).onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add(); } };
    const q = $('#vquick', body); if (q) q.onclick = () => { this.vAddPlan(p, { date: d3, title: this.vPlanTitle(NO), note: this.vPlanNote(NO, lv.miss.type, lv.miss.ts) }); };
    $('#padd', body).onclick = () => { const d = $('#pd', body).value; if (!d) { $('#pamsg', body).textContent = '請選日期'; return; } this.vAddPlan(p, { date: d, time: $('#pt', body).value, place: $('#pp', body).value.trim(), note: $('#pn', body).value.trim() }); };
    body.querySelectorAll('[data-pdue]').forEach(i => i.onchange = () => { if (i.value) Store.set('tasks', i.dataset.pdue, 'due', i.value); });
    body.querySelectorAll('[data-ptime]').forEach(i => i.onchange = () => { Store.set('tasks', i.dataset.ptime, 'time', i.value); });
    this.snzBind(body);
    body.querySelectorAll('[data-pdone]').forEach(b => b.onclick = () => { const t = Store.data.tasks[b.dataset.pdone]; this.vPre = { place: t.place || '', type: this.vType || '' }; Store.set('tasks', t.id, 'status', '完成'); });
    body.querySelectorAll('[data-pdel]').forEach(b => b.onclick = () => Store.removeTask(b.dataset.pdel));
    body.querySelectorAll('[data-vedit]').forEach(b => b.onclick = () => { this.vEdit = b.dataset.vedit; this.vDel = ''; this.pBody(); });
    body.querySelectorAll('[data-vcancel]').forEach(b => b.onclick = () => { this.vEdit = ''; this.pBody(); });
    this.pbBind(body);
    body.querySelectorAll('[data-vmdone]').forEach(b => b.onclick = () => { this.vmDone(b.dataset.vmdone); });
    body.querySelectorAll('[data-vmdel]').forEach(b => b.onclick = () => { Store.removeTask(b.dataset.vmdel); });
    body.querySelectorAll('[data-vf=result]').forEach(s => s.onchange = () => { const w = $('[data-vmw]', s.closest('.vcard')); if (w) { w.hidden = s.value !== NO; if (s.value !== NO) $('[data-vf=vm]', w).checked = false; } });
    this.fuBind(body);
    body.querySelectorAll('[data-fugo]').forEach(e => e.onclick = ev => { ev.stopPropagation(); this.fuGo(p.id); });
    body.querySelectorAll('[data-vfu]').forEach(b => b.onclick = () => { this.vFu = this.vFu === b.dataset.vfu ? '' : b.dataset.vfu; this.pBody(); });
    body.querySelectorAll('[data-vfucx]').forEach(b => b.onclick = () => { this.vFu = ''; this.pBody(); });
    body.querySelectorAll('[data-vfuadd]').forEach(b => b.onclick = () => {
      const bx = b.closest('.fupanel'), vid = b.dataset.vfuadd, v = (p.visits || []).find(x => x.id === vid), r = this.fuRead(bx);
      if (r.err) { bx.querySelector('[data-fumsg]').textContent = r.err; return; } if (!r.items.length) { bx.querySelector('[data-fumsg]').textContent = '請勾選要加的後續事項'; return; }
      this.vFu = ''; this.fuCreate(p, vid, v ? v.ts : Store.now(), r.items); this.pBody();
    });
    body.querySelectorAll('[data-vf=cal]').forEach(c => c.onchange = () => { $('[data-vcalbox]', c.closest('.vcard')).hidden = !c.checked; });
    body.querySelectorAll('[data-ktk]').forEach(b => b.onclick = () => { const t = Store.data.tasks[b.dataset.ktk]; if (t) this.tkOpen(this.taskItem(t)); });
    body.querySelectorAll('.vplan').forEach(r => r.onclick = e => { if (e.target.closest('button,a,select,input')) return; const t = Store.data.tasks[r.dataset.t]; if (t) this.tkOpen(this.taskItem(t)); });
    body.querySelectorAll('[data-vsave]').forEach(b => b.onclick = () => {
      const bx = b.closest('.vcard'), vid = b.dataset.vsave, t = Model.visitTs($('[data-vf=ts]', bx).value), msg = m => { $('[data-vmsg]', bx).textContent = m; };
      if (!t) return msg('時間看不懂');
      const type = $('[data-vf=type]', bx).value.trim(), note = $('[data-vf=note]', bx).value.trim(), place = $('[data-vf=place]', bx).value.trim(), result = $('[data-vf=result]', bx).value,
        cal = $('[data-vf=cal]', bx).checked, cd = $('[data-vf=cd]', bx).value, ct = $('[data-vf=ct]', bx).value, cp = $('[data-vf=cp]', bx).value.trim();
      if (cal && !cd) return msg('要加到日曆的話，請選日期');
      this.vEdit = '';
      this.vSyncPlan(p, vid, { cal, date: cd, time: ct, place: cp || place, result, type, ts: t });   // 先改日曆排程，再存記錄
      const vm = result === NO && $('[data-vf=vm]', bx).checked; this.vmSync(p, vid, vm, t);
      this.vSave(p, (p.visits || []).map(v => { if (v.id !== vid) return v; const n = { ...v, ts: t, type, result, note }; if (vm) n.vm = true; else delete n.vm; if (place) n.place = place; else delete n.place; return n; })); this.pBody();
    });
    body.querySelectorAll('[data-vdel]').forEach(b => b.onclick = () => {
      const vid = b.dataset.vdel;
      if (this.vDel !== vid) { this.vDel = vid; this.pBody(); return; }   // 第一次按：先確認
      this.vDel = ''; this.vmSync(p, vid, false); const lk = this.vLink(p, vid); if (lk && lk.status !== '完成') Store.removeTask(lk.id);   // 連動刪掉還沒完成的日曆排程
      this.vSave(p, (p.visits || []).filter(v => v.id !== vid)); this.pBody();
    });
  },
});
