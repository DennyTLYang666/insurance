/* 排程明細小窗：像 Google 地圖點一個地點、Trello 點一張卡、行事曆點一個行程那樣，點到哪裡都開同一個小窗看細節。
 * 入口：排程頁（看板／日曆／區域／地圖／清單）、人頁的提醒時間軸、拜訪記錄裡的「預定的拜訪」。
 * 手動排程：種類、標題、日期、時間、地點、狀態、備註都能直接改（每一項都走 Store.set，有改動記錄、可回復）；
 *   可看到對象（電話、地址）、連到的那筆拜訪記錄，並能「完成」「完成並記錄」「刪除」「開啟客戶」。
 * 自動提醒（生日／加歲／繳費）由資料推算，只能看，可「轉成待辦」。 */
Object.assign(App, {
  tk: null,
  tkOpen(it) {
    if (!it) return;
    this.tk = it.auto ? { auto: it } : { id: it.task.id };
    let m = document.getElementById('tkmodal');
    if (!m) {
      m = document.createElement('div'); m.id = 'tkmodal'; m.className = 'pmodal tkmodal';
      m.innerHTML = '<div class="pm-card" role="dialog" aria-modal="true"><div class="pm-bar"><b id="tk-h" class="grow"></b><button class="ghost sm" id="tk-x" title="關閉（Esc）" aria-label="關閉">✕</button></div><div class="pm-body" id="tk-body"></div></div>';
      document.body.appendChild(m);
      m.addEventListener('click', e => { if (e.target === m) this.tkClose(); });
      m.querySelector('#tk-x').onclick = () => this.tkClose();
      if (!this._tkKey) {
        this._tkKey = e => { if (e.key === 'Escape' && document.getElementById('tkmodal')) { e.preventDefault(); this.tkClose(); } };
        document.addEventListener('keydown', this._tkKey);
        Store.on(k => { if (k === 'load' && document.getElementById('tkmodal')) this.tkFill(); });   // 排程被刪、資料重載時：項目不在了就關掉
      }
    }
    this.tkFill();
  },
  tkClose() { const m = document.getElementById('tkmodal'); if (m) m.remove(); this.tk = null; },
  tkItem() {
    if (!this.tk) return null;
    if (this.tk.auto) return this.tk.auto;
    const t = Store.data.tasks[this.tk.id]; return t ? this.taskItem(t) : null;
  },
  tkGo(id, lens) {
    if (!id) return; this.tkClose();
    this.sel = id; this.lens = lens || 'overview'; this.pv = 'person'; if (this.pq) { this.pq.q = ''; this.pq.all = true; } this.pdet = true; this.show('people');
  },
  tkHead(it) { const h = document.getElementById('tk-h'); if (h) h.textContent = `${it.kind}　${it.title}`; },
  tkFill() {
    const m = document.getElementById('tkmodal'); if (!m) return;
    const it = this.tkItem(); if (!it) { this.tkClose(); return; }
    const D = Store.data, body = m.querySelector('#tk-body'), pid = this.personOf(it.on), p = D.persons[pid], t = it.task, sp = p && Model.phonesSplit(p);
    const phone = p ? [...(sp.mobiles || []), ...(sp.homes || []), ...(p.workPhones || [])].filter(Boolean) : [], addr = p && (p.addrs || [])[0];
    this.tkHead(it);
    const opt = (list, cur) => (list.includes(cur) ? list : [...list, cur]).map(s => `<option${s === cur ? ' selected' : ''}>${E(s)}</option>`).join('');
    const od = !it.auto && it.status !== '完成' && it.date < this.today();
    let h = '';
    if (it.auto) {
      h += `<div class="form"><label>種類</label><div><span class="tag">${E(it.kind)}</span> <span class="chip gray">自動提醒</span></div><label>日期</label><div>${E(it.date)} <span class="muted small">${E(this.when(it.date))}</span></div>
        <label>內容</label><div>${E(it.title)}</div>${it.note ? `<label>備註</label><div class="small">${E(it.note)}</div>` : ''}</div><p class="muted small">自動提醒由生日、保險始期等資料推算，不能直接改；要追蹤的話按「轉成待辦」，就會變成可修改的排程。</p>`;
    } else {
      h += `<div class="form"><label>種類</label><select data-tf="kind">${opt(TASK_KINDS, t.kind)}</select>
        <label>標題</label><input data-tf="title" value="${E(t.title)}">
        <label>日期</label><div class="bar" style="margin:0"><input type="date" data-tf="due" value="${E(t.due)}"><input type="time" data-tf="time" value="${E(t.time || '')}" title="時間（選填，不填＝整天）"><span class="small ${od ? 'warnc' : 'muted'}">${E(this.when(t.due))}</span>${it.status === '完成' ? '' : this.snzHtml(t.id)}</div>
        <label>地點</label><div><div class="bar" style="margin:0"><input data-tf="place" list="tkpl" value="${E(t.place || '')}" size="30" placeholder="選填（可選住家、公司、地點簿）">${this.pbBtn()}</div><div class="small" data-pbview>${this.pbLink(t.place, pid)}</div>${this.pbDatalist('tkpl', p)}</div>
        <label>狀態</label><select data-tf="status">${opt(TSTATUS, it.status)}</select>
        <label>備註</label><textarea data-tf="note" rows="3">${E(t.note || '')}</textarea></div>`;
    }
    // 對象
    h += `<div class="tkon"><div class="sectitle small">對象</div>`;
    if (p) {
      h += `<div><a href="#" data-tkp><b>${E(this.onLabel(it.on))}</b></a>${it.on.type === 'policy' ? ` <span class="muted small">要保人 ${E(p.name)}</span>` : ''}</div>`
        + (phone.length ? `<div class="small">電話：${phone.map(x => `<a href="${E(this.telHref(x))}" title="撥打">${E(x)}</a>`).join('、')}</div>` : '') + (addr ? `<div class="small">地址：${this.pbLink(addr)}</div>` : '');
      if (it.kind === '拜訪' || (t && t.vref)) { const lv = this.lvOf(p); h += `<div class="small">上次拜訪：<b>${E(this.lvShort(lv))}</b> <span class="muted">${E(this.lvAgo(lv))}</span></div>`; }
    } else h += `<div class="muted small">${E(this.onLabel(it.on))}（找不到這個對象）</div>`;
    h += '</div>';
    // 連到的拜訪記錄
    const v = t && t.vref && p && (p.visits || []).find(x => x.id === t.vref);
    if (v) h += `<div class="tkon"><div class="sectitle small">來自這筆拜訪記錄</div><div class="vcard${Model.isReached(v) ? '' : ' miss'}"><div class="vh"><b class="vts">${E(v.ts)}</b>${v.type ? `<span class="chip">${E(v.type)}</span>` : ''}${Model.isReached(v) ? '' : `<span class="chip warn">${Model.NOREACH}</span>`}${v.place ? `<span class="small muted">地點：${E(v.place)}</span>` : ''}</div>${v.note ? `<div class="vnote">${E(v.note)}</div>` : '<div class="vnote muted small">（沒有填內容）</div>'}</div><button class="ghost sm" data-tkv>到拜訪記錄</button></div>`;
    if (t && t.fu && p) h += `<div class="tkon"><div class="sectitle small">追蹤項目</div><div class="small">${E(({ claim: '理賠', buy: '買房追蹤', need: '保險需求追蹤' })[t.fu.split(':')[0]] || '追蹤')}　<button class="ghost sm" data-tkfu>到客戶資料處理</button></div></div>`;
    if (t) h += this.tkChainHtml(t);   // 前面的工作（附加內容）、已接續到的新工作
    if (t && this.tk.nx && it.status !== '完成') h += this.tkNextHtml(t);
    // 動作
    h += `<div class="bar tkact">${it.auto ? '<button data-tkconv>轉成待辦</button>'
      : `${it.status === '完成' ? '<button data-tkst="待辦">重新開啟</button>' : '<button data-tkst="完成" title="這件事做完了，不用再追">結案</button><button class="ghost" data-tknx title="這件做完，但還有下一步：另外起一筆新的工作，這筆變成它的附加內容">完成並接續…</button>'}${it.kind === '拜訪' && it.status !== '完成' ? '<button class="ghost" data-tkrec title="標成完成，並帶地點到新增拜訪記錄">完成並記錄</button>' : ''}`}${p ? '<button class="ghost" data-tkp>開啟客戶</button>' : ''}<span class="grow"></span>${it.auto ? '' : `<button class="ghost${this.tk.del ? ' warnb' : ''}" data-tkdel>${this.tk.del ? '確定刪除？' : '刪除'}</button>`}</div>`;
    body.innerHTML = h; this.pbBind(body); this.snzBind(body, () => this.tkFill());
    body.querySelectorAll('[data-tkopen]').forEach(b => b.onclick = () => { const x = Store.data.tasks[b.dataset.tkopen]; if (x) { this.tk = { id: x.id }; this.tkFill(); } });
    const bn = body.querySelector('[data-tknx]'); if (bn) bn.onclick = () => { this.tk.nx = true; this.tkFill(); const f = $('[data-nx=res]', body) || document.querySelector('#tkmodal [data-nx=res]'); if (f) f.focus(); };
    if (t) this.tkNextBind(body, t);
    body.querySelectorAll('[data-tkp]').forEach(a => a.onclick = e => { e.preventDefault(); this.tkGo(pid); });
    const bv = body.querySelector('[data-tkv]'); if (bv) bv.onclick = () => { this.vEdit = ''; this.tkGo(pid, 'visit'); };
    const bc = body.querySelector('[data-tkconv]'); if (bc) bc.onclick = () => { Store.addTask({ kind: '追蹤', title: it.title, on: it.on, due: it.date, note: '由自動提醒轉成', from: it.key }); this.tkClose(); };
    const bf = body.querySelector('[data-tkfu]'); if (bf) bf.onclick = () => { this.fuGo(pid); };
    if (it.auto) return;
    body.querySelectorAll('[data-tkst]').forEach(b => b.onclick = () => { Store.set('tasks', t.id, 'status', b.dataset.tkst); this.tkFill(); });
    const br = body.querySelector('[data-tkrec]'); if (br) br.onclick = () => { Store.set('tasks', t.id, 'status', '完成'); this.vPre = { place: t.place || '', type: this.vType || '' }; this.vEdit = ''; this.tkGo(pid, 'visit'); };
    body.querySelector('[data-tkdel]').onclick = () => { if (!this.tk.del) { this.tk.del = true; this.tkFill(); return; } Store.removeTask(t.id); this.tkClose(); };
    body.querySelectorAll('[data-tf]').forEach(f => f.onchange = () => {
      const k = f.dataset.tf, val = f.value.trim(), cur = (Store.data.tasks[t.id] || {})[k] || '';
      if ((k === 'title' || k === 'due' || k === 'kind') && !val) { f.value = cur; return; }   // 這三項不能空
      if (val !== cur) Store.set('tasks', t.id, k, val);
      const n = this.tkItem(); if (n) { this.tkHead(n); const pv = body.querySelector('[data-pbview]'); if (pv) pv.innerHTML = this.pbLink(n.place, pid); if (k === 'due') { const w = f.parentNode.querySelector('span'); if (w) w.textContent = this.when(n.date); } if (k === 'status') this.tkFill(); }
    });
  },
});
