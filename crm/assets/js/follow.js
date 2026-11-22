/* 活動記錄：拜訪後的「後續事項」。一筆拜訪可以帶出四種後續，資訊依特性放到對應的地方：
 *   申請理賠   → 這位客人（被保險人）的理賠記錄（p.claims，狀態「準備中」）＋追蹤提醒日（claim.fu）
 *   想買房     → 服務群組的「買房追蹤」p.svc.buy：需求、階段、下一步、下次追蹤，每次更新進度留一行記錄（log）
 *   想買保險   → 服務群組的「保險需求追蹤」p.svc.need：同上（階段不同，例如 準備建議書、已送建議書）
 *   轉介紹可能 → 服務群組的「轉介紹」p.svc.ref：何時提出、對象、關係；以提醒為主，下次拜訪時顯示在拜訪記錄頁最上面
 * 追蹤提醒＝排程裡的「追蹤」待辦（task.fu = 'buy:B1'／'need:N1'／'claim:C2'），日期、標題跟著追蹤項目走；結案（成交、暫停、已給付…）就標成完成。
 * 從拜訪記錄建的項目有 vref（該筆拜訪的 id）與 vts（拜訪時間），拜訪記錄卡上會標出來。所有寫入走 Store，有改動記錄、可回復。 */
Object.assign(App, {
  FU: {
    name: { claim: '理賠', buy: '買房', need: '保險需求', ref: '轉介紹' }, pre: { buy: 'B', need: 'N', ref: 'F' },
    stages: { buy: ['提出需求', '找尋中', '找到物件', '與客人互動', '已帶看', '客人反應', '後續處理', '成交', '暫停／放棄'], need: ['提出需求', '準備建議書', '已送建議書', '討論中', '核保／送件', '成交', '暫停／放棄'] },
    closedStage: ['成交', '暫停／放棄'], claimClosed: ['已給付', '婉拒', '撤件'], REL: ['朋友', '同事', '親戚', '家人', '客戶', '鄰居', '其他'],
    hint: { buy: ['區域、預算、坪數、格局、時程…', '例如 找物件、約帶看'], need: ['想了解什麼保障、預算…', '例如 打建議書'] },
  },
  _fud: '',
  fuSvc(p) { const s = p.svc || {}; return { ins: [...(s.ins || [])], pc: [...(s.pc || [])], re: [...(s.re || [])], buy: [...(s.buy || [])], need: [...(s.need || [])], ref: [...(s.ref || [])] }; },
  fuPut(pid, g, list) { const s = this.fuSvc(Store.data.persons[pid]); s[g] = list; Store.set('persons', pid, 'svc', s); },
  fuOpen(g, x) { return g === 'ref' ? x.st !== '已處理' : x.st !== '結案'; },

  /* ---------- 追蹤提醒（排程裡的「追蹤」待辦） ---------- */
  fuTaskOf(pid, key) { return Object.values(Store.data.tasks || {}).find(x => x.fu === key && this.personOf(x.on) === pid) || null; },
  /* spec＝null：結案（待辦標完成）；有 spec：新增或更新。日期改了、或明確重新開啟，才把已完成的待辦改回待辦 */
  fuTask(pid, key, spec) {
    const t = this.fuTaskOf(pid, key);
    if (!spec) { if (t && t.status !== '完成') Store.set('tasks', t.id, 'status', '完成'); return; }
    if (!t) { Store.addTask({ kind: '追蹤', title: spec.title, on: { type: 'person', id: pid }, due: spec.due, note: spec.note || '', fu: key }); return; }
    const dueChanged = t.due !== spec.due;
    if (t.title !== spec.title) Store.set('tasks', t.id, 'title', spec.title);
    if (dueChanged) Store.set('tasks', t.id, 'due', spec.due);
    if ((t.note || '') !== (spec.note || '')) Store.set('tasks', t.id, 'note', spec.note || '');
    if ((dueChanged || spec.reopen) && t.status !== '待辦') Store.set('tasks', t.id, 'status', '待辦');
  },
  fuTaskDrop(pid, key) { const t = this.fuTaskOf(pid, key); if (t && t.status !== '完成') Store.removeTask(t.id); },
  fuSyncItem(pid, g, x, reopen) {
    this.fuTask(pid, g + ':' + x.id, this.fuOpen(g, x) && x.next ? { title: `${this.FU.name[g]}追蹤：${x.act || x.stage}`, due: x.next, note: `${x.need || ''}（階段：${x.stage}）`, reopen } : null);
  },
  fuSyncClaim(pid, c, reopen) {
    this.fuTask(pid, 'claim:' + c.id, c.fu && !this.FU.claimClosed.includes(c.st) ? { title: `理賠追蹤：${c.act || c.reason}（${c.st || '準備中'}）`, due: c.fu, note: [c.ev ? '出險 ' + c.ev : '', c.type, c.detail].filter(Boolean).join('　'), reopen } : null);
  },

  /* ---------- 從拜訪記錄建立後續事項 ---------- */
  fuFormHtml() {
    const d = n => this.addDaysIso(n), F = this.FU, k = (key, label) => `<label class="chk"><input type="checkbox" data-fuk="${key}">${label}</label>`;
    const f = (key, n, ph, size, extra = '') => `<input data-fuf="${key}.${n}" size="${size}" placeholder="${E(ph)}"${extra}>`;
    return `<div class="fuform"><div class="bar" style="margin:0">${k('claim', '申請理賠')}${k('buy', '想買房')}${k('need', '想買保險')}${k('ref', '轉介紹可能')}<span class="muted small">勾了才會建立；各自放到對應的地方並設追蹤提醒</span></div>
      <div class="fusub" data-fus="claim" hidden><b class="small">理賠</b> ${f('claim', 'reason', '事由（必填）', 22)}<input type="date" data-fuf="claim.ev" title="出險日期">${f('claim', 'type', '出險類型', 10, ' list="ctypes"')}<span class="small">追蹤：</span><input type="number" min="1" max="90" data-fuf="claim.wd" value="${this.fuWd()}" style="width:3.4em" title="幾個工作天後提醒（週六日不算）"><span class="small">個工作天後</span><input type="date" data-fuf="claim.fu" value="${E(this.addWorkIso(this.fuWd()))}" title="追蹤提醒日（可直接改；清空＝不提醒）"><span class="muted small">→ 被保險人的理賠記錄</span></div>
      <div class="fusub" data-fus="buy" hidden><b class="small">買房</b> ${f('buy', 'need', '需求（必填）：區域、預算、坪數…', 30)}${f('buy', 'act', '下一步', 14, ' value="找物件"')}<span class="small">追蹤</span><input type="date" data-fuf="buy.next" value="${E(d(7))}"><span class="muted small">→ 服務群組「買房追蹤」</span></div>
      <div class="fusub" data-fus="need" hidden><b class="small">保險</b> ${f('need', 'need', '需求（必填）：想了解什麼…', 30)}${f('need', 'act', '下一步', 14, ' value="打建議書"')}<span class="small">追蹤</span><input type="date" data-fuf="need.next" value="${E(d(3))}"><span class="muted small">→ 服務群組「保險需求追蹤」</span></div>
      <div class="fusub" data-fus="ref" hidden><b class="small">轉介紹</b> ${f('ref', 'who', '對象（必填）：姓名或描述', 20)}${f('ref', 'rel', '關係', 8, ' list="fu-rel"')}${f('ref', 'note', '備註', 22)}<span class="muted small">→ 服務群組「轉介紹」，下次拜訪時提醒</span></div>
      <datalist id="fu-rel">${F.REL.map(n => `<option value="${E(n)}">`).join('')}</datalist></div>`;
  },
  fuBind(root) {
    root.querySelectorAll('[data-fuk]').forEach(c => c.onchange = () => { const s = root.querySelector(`[data-fus="${c.dataset.fuk}"]`); if (s) s.hidden = !c.checked; });
    const wd = root.querySelector('[data-fuf="claim.wd"]'), fd = root.querySelector('[data-fuf="claim.fu"]');
    if (wd && fd) wd.oninput = wd.onchange = () => { const n = Math.round(+wd.value); if (n >= 1 && n <= 90) fd.value = this.addWorkIso(n); };   // 改天數→追蹤日跟著算；直接改日期也可以
  },
  /* 讀表單：{ items:[{k,…}], err } */
  fuRead(root) {
    const items = []; let err = '';
    root.querySelectorAll('[data-fuk]').forEach(c => {
      if (!c.checked) return; const k = c.dataset.fuk, g = n => ((root.querySelector(`[data-fuf="${k}.${n}"]`) || {}).value || '').trim();
      if (k === 'claim') { if (!g('reason')) err = err || '申請理賠：請填事由'; this.fuWdSet(g('wd')); items.push({ k, reason: g('reason'), ev: g('ev'), type: g('type'), fu: g('fu') }); }
      else if (k === 'ref') { if (!g('who')) err = err || '轉介紹：請填對象'; items.push({ k, who: g('who'), rel: g('rel'), note: g('note') }); }
      else { if (!g('need')) err = err || (k === 'buy' ? '想買房：請填需求' : '想買保險：請填需求'); items.push({ k, need: g('need'), act: g('act'), next: g('next') }); }
    });
    return { items, err };
  },
  fuCreate(p, vid, ts, items) {
    if (!items.length) return;
    const pid = p.id;
    Store.batch(() => items.forEach(it => {
      const cur = Store.data.persons[pid];
      if (it.k === 'claim') {
        const cl = cur.claims || [], id = Model.nextId(Object.fromEntries(cl.map(c => [c.id, 1])), 'C'), c = { id, ts, ev: it.ev, type: it.type, reason: it.reason, detail: '', pol: '', st: '準備中', amt: '', fu: it.fu, vref: vid, vts: ts };
        Store.set('persons', pid, 'claims', [...cl, c].sort((a, b) => String(b.ts).localeCompare(String(a.ts)) || String(b.id).localeCompare(String(a.id), 'en', { numeric: true }))); this.fuSyncClaim(pid, c);
      } else if (it.k === 'ref') {
        const l = this.fuSvc(cur).ref, id = Model.nextId(Object.fromEntries(l.map(c => [c.id, 1])), 'F');
        this.fuPut(pid, 'ref', [{ id, ts, who: it.who, rel: it.rel, note: it.note, st: '待處理', pid: '', vref: vid, vts: ts }, ...l]);
      } else {
        const g = it.k, l = this.fuSvc(cur)[g], id = Model.nextId(Object.fromEntries(l.map(c => [c.id, 1])), this.FU.pre[g]), x = { id, ts, need: it.need, stage: '提出需求', act: it.act, next: it.next, st: '進行中', log: [{ ts, stage: '提出需求', note: it.need }], vref: vid, vts: ts };
        this.fuPut(pid, g, [x, ...l]); this.fuSyncItem(pid, g, x);
      }
    }));
  },
  /* 拜訪記錄卡上：這筆拜訪帶出了哪些後續 */
  fuChips(p, vid) {
    const s = p.svc || {}, out = [];
    (p.claims || []).filter(c => c.vref === vid).forEach(c => out.push(`理賠：${c.reason}（${c.st || '準備中'}）`));
    (s.buy || []).filter(x => x.vref === vid).forEach(x => out.push(`買房：${x.stage}`));
    (s.need || []).filter(x => x.vref === vid).forEach(x => out.push(`保險需求：${x.stage}`));
    (s.ref || []).filter(x => x.vref === vid).forEach(x => out.push(`轉介紹：${x.who}`));
    return out.map(t => `<span class="chip fulink" data-fugo title="到客戶的資料看追蹤情形">${E(t)}</span>`).join('');
  },
  fuPanelHtml(vid) { return `<div class="vcard add fupanel" data-fup="${E(vid)}"><div class="sectitle small">這筆拜訪的後續事項</div>${this.fuFormHtml()}<div class="bar"><button class="sm" data-vfuadd="${E(vid)}">加入</button><button class="ghost sm" data-vfucx>取消</button><span class="small warnc" data-fumsg></span></div></div>`; },
  fuGo(pid) { this.tkGo(pid, 'overview'); setTimeout(() => { const e = document.getElementById('sbox'); if (e && e.scrollIntoView) e.scrollIntoView({ block: 'start' }); }, 0); },

  /* ---------- 拜訪記錄頁最上面：追蹤中的後續事項 ---------- */
  fuOpenList(p) {
    const s = p.svc || {}, today = this.today(), out = [], F = this.FU;
    (p.claims || []).filter(c => !F.claimClosed.includes(c.st)).forEach(c => out.push({ k: '理賠', t: c.reason, s: c.st || '準備中', d: c.fu || '' }));
    (s.buy || []).filter(x => this.fuOpen('buy', x)).forEach(x => out.push({ k: '買房', t: x.need, s: x.stage, d: x.next || '', a: x.act }));
    (s.need || []).filter(x => this.fuOpen('need', x)).forEach(x => out.push({ k: '保險需求', t: x.need, s: x.stage, d: x.next || '', a: x.act }));
    (s.ref || []).filter(x => this.fuOpen('ref', x)).forEach(x => out.push({ k: '轉介紹', t: `${x.who}${x.rel ? '（' + x.rel + '）' : ''}`, s: '待處理', d: '', since: (x.ts || '').slice(0, 10), n: x.note }));
    return out.map(o => ({ ...o, od: !!o.d && o.d < today }));
  },
  fuSummaryHtml(p) {
    const L = this.fuOpenList(p); if (!L.length) return '';
    return `<div class="vplans fusum"><div class="sectitle small">追蹤中的後續事項（${L.length}）<span class="muted small">　點一列到客戶資料處理</span></div>${L.map(o => `<div class="vplan clk" data-fugo><span class="tag">${E(o.k)}</span> <b>${E(o.t)}</b> <span class="chip gray">${E(o.s)}</span>${o.a ? `<span class="small">下一步：${E(o.a)}</span>` : ''}${o.d ? `<span class="small ${o.od ? 'warnc' : 'muted'}">追蹤 ${E(o.d)}${o.od ? '（已逾期）' : ''}</span>` : ''}${o.since ? `<span class="small muted">${E(o.since)} 提出</span>` : ''}${o.n ? `<span class="small muted">${E(o.n)}</span>` : ''}</div>`).join('')}</div>`;
  },
  fuHints(p) {
    const H = [], r = ((p.svc || {}).ref || []).filter(x => this.fuOpen('ref', x));
    if (r.length) H.push({ title: `${r.length} 筆轉介紹可能待處理`, body: r.map(x => `${x.who}${x.rel ? '（' + x.rel + '）' : ''}，${(x.ts || '').slice(0, 10)} 提出`).slice(0, 4).join('；') + '。下次拜訪時可以問一下。', basis: '依據：拜訪後記下的轉介紹' });
    const od = this.fuOpenList(p).filter(o => o.od); if (od.length) H.push({ title: `${od.length} 項後續事項追蹤逾期`, body: od.map(o => `${o.k}：${o.t}`).slice(0, 4).join('；'), basis: '依據：追蹤提醒日' });
    return H;
  },

  /* ---------- 服務群組裡的追蹤區塊 ---------- */
  fuMountAll(box, p) { box.querySelectorAll('[data-fu-mount]').forEach(el => this.fuMount(el, p, el.dataset.fuMount)); },
  fuTrackHtml(p, g) {
    const list = (p.svc || {})[g] || [], F = this.FU, ttl = g === 'buy' ? '買房追蹤' : '保險需求追蹤', today = this.today(), n = list.filter(x => this.fuOpen(g, x)).length;
    const card = (x, i) => {
      const open = this.fuOpen(g, x), od = open && x.next && x.next < today, log = (x.log || []).slice().reverse();
      return `<div class="vcard fucard${open ? '' : ' done'}" data-fi="${i}"><div class="vh"><b>提出 ${E((x.ts || '').slice(0, 10))}</b><span class="chip${open ? '' : ' gray'}">${E(x.stage)}</span>${open && x.next ? `<span class="chip ${od ? 'bad' : 'warn'}">追蹤 ${E(x.next.slice(5))}${od ? '（逾期）' : ''}</span>` : ''}${x.vref ? `<span class="chip gray" title="從這筆拜訪記錄建立">拜訪 ${E((x.vts || '').slice(0, 16))}</span>` : ''}<span class="grow"></span>
          <button type="button" class="ghost sm" data-fclose>${open ? '結案' : '重新開啟'}</button><button type="button" class="ghost sm${this._fud === g + i ? ' warnb' : ''}" data-fdel>${this._fud === g + i ? '確定刪除？' : '✕'}</button></div>
        <div class="form"><label>需求</label><textarea data-ff="need" rows="2" placeholder="${E(F.hint[g][0])}">${E(x.need || '')}</textarea>
          <label>下一步</label><div class="bar" style="margin:0"><input data-ff="act" size="26" placeholder="${E(F.hint[g][1])}" value="${E(x.act || '')}"><span class="small">下次追蹤</span><input type="date" data-ff="next" value="${E(x.next || '')}" title="清空＝不提醒"><span class="small">提出</span><input type="date" data-ff="tsd" value="${E((x.ts || '').slice(0, 10))}" title="什麼時候提出的"></div></div>
        <div class="fulog">${log.map(l => `<div class="small"><b>${E((l.ts || '').slice(5, 16))}</b> <span class="chip gray">${E(l.stage)}</span> ${E(l.note || '')}</div>`).join('')}
          <div class="bar small" style="margin:4px 0 0"><select data-flst>${F.stages[g].map(s => `<option${s === x.stage ? ' selected' : ''}>${s}</option>`).join('')}</select><input data-flnote size="34" placeholder="更新進度：說明（例如 找到 3 間、帶看後客人覺得…）"><button type="button" class="sm" data-flog>加入進度</button></div></div></div>`;
    };
    return `<div class="hst">${ttl} <span class="muted small">${list.length ? `${n} 項進行中，共 ${list.length} 項` : '尚無記錄'}　下次追蹤日會出現在「排程」</span></div>${list.map(card).join('')}<div class="bar" style="margin:2px 0 8px"><button type="button" class="ghost sm" data-fadd>＋ 新增${g === 'buy' ? '買房' : '保險需求'}追蹤</button></div>`;
  },
  fuRefHtml(p) {
    const list = (p.svc || {}).ref || [], n = list.filter(x => this.fuOpen('ref', x)).length;
    return `<div class="hst">轉介紹 <span class="muted small">${list.length ? `${n} 筆待處理` : '尚無記錄'}　待處理的會在下次拜訪時提醒</span></div>${list.map((x, i) => `<div class="srow" data-ri="${i}"><span class="small muted" title="提出時間">${E((x.ts || '').slice(0, 10))}</span><input data-rf="who" size="14" placeholder="對象（姓名或描述）" value="${E(x.who || '')}"><input data-rf="rel" list="fu-rel" size="8" placeholder="關係" value="${E(x.rel || '')}"><input data-rf="note" size="26" placeholder="備註" value="${E(x.note || '')}"><label class="chk small"><input type="checkbox" data-rf="done"${x.st === '已處理' ? ' checked' : ''}>已處理</label>${x.pid && Store.data.persons[x.pid] ? `<button type="button" class="ghost sm" data-ropen="${E(x.pid)}" title="開啟這位客戶">開啟 ${E(Store.data.persons[x.pid].name)}</button>` : `<button type="button" class="ghost sm" data-rmk title="用這個名字建立一位新客戶（來源填「轉介：${E(p.name)}」）">建成客戶</button>`}<button type="button" class="ghost sm" data-rdel title="刪除">✕</button></div>`).join('')}
      <div class="bar" style="margin:2px 0 0"><button type="button" class="ghost sm" data-radd>＋ 新增轉介紹可能</button></div><datalist id="fu-rel">${this.FU.REL.map(n => `<option value="${E(n)}">`).join('')}</datalist>`;
  },
  fuMount(el, p0, g) {
    const P = () => Store.data.persons[p0.id] || p0, L = () => this.fuSvc(P())[g];
    const draw = () => { el.innerHTML = g === 'ref' ? this.fuRefHtml(P()) : this.fuTrackHtml(P(), g); bind(); };
    const bind = () => {
      const pid = p0.id, F = this.FU, now = () => Store.now();
      if (g === 'ref') {
        el.querySelector('[data-radd]').onclick = () => { const l = L(), id = Model.nextId(Object.fromEntries(l.map(c => [c.id, 1])), 'F'); this.fuPut(pid, 'ref', [{ id, ts: now(), who: '', rel: '', note: '', st: '待處理', pid: '' }, ...l]); draw(); const f = el.querySelector('[data-rf=who]'); if (f) f.focus(); };
        el.querySelectorAll('[data-ri]').forEach(r => {
          const i = +r.dataset.ri, upd = f => { const l = L(); l[i] = { ...l[i], ...f }; this.fuPut(pid, 'ref', l); };
          r.querySelectorAll('[data-rf]').forEach(inp => inp.onchange = () => { const k = inp.dataset.rf; if (k === 'done') upd({ st: inp.checked ? '已處理' : '待處理' }); else upd({ [k]: inp.value.trim() }); });
          const del = r.querySelector('[data-rdel]'); if (del) del.onclick = () => { this.fuPut(pid, 'ref', L().filter((_, j) => j !== i)); draw(); };
          const mk = r.querySelector('[data-rmk]'); if (mk) mk.onclick = () => {
            const x = L()[i], name = (x.who || '').trim(); if (!name) { this.toast('先填對象的姓名。'); return; }
            const nid = Store.addPerson(name); Store.set('persons', nid, 'source', '轉介：' + P().name); Store.set('persons', nid, 'note', `${P().name} 轉介紹${x.rel ? '（關係：' + x.rel + '）' : ''}，${(x.ts || '').slice(0, 10)} 提出。${x.note || ''}`.trim());
            const l = L(); l[i] = { ...l[i], pid: nid }; this.fuPut(pid, 'ref', l); this.toast('已建立客戶「' + name + '」（尚無身分證，暫時 ID）。');
          };
          const op = r.querySelector('[data-ropen]'); if (op) op.onclick = () => this.tkGo(op.dataset.ropen, 'overview');
        });
        return;
      }
      el.querySelector('[data-fadd]').onclick = () => { const l = L(), id = Model.nextId(Object.fromEntries(l.map(c => [c.id, 1])), F.pre[g]), t = now(); this.fuPut(pid, g, [{ id, ts: t, need: '', stage: '提出需求', act: '', next: '', st: '進行中', log: [{ ts: t, stage: '提出需求', note: '' }] }, ...l]); draw(); const f = el.querySelector('[data-ff=need]'); if (f) f.focus(); };
      el.querySelectorAll('[data-fi]').forEach(c => {
        const i = +c.dataset.fi, upd = f => { const l = L(); l[i] = { ...l[i], ...f }; this.fuPut(pid, g, l); return l[i]; };
        c.querySelectorAll('[data-ff]').forEach(inp => inp.onchange = () => {
          const k = inp.dataset.ff; let x;
          if (k === 'tsd') { if (!inp.value) { draw(); return; } x = upd({ ts: inp.value + ' ' + ((L()[i].ts || '').slice(11) || '00:00:00') }); } else x = upd({ [k]: inp.value.trim() });
          this.fuSyncItem(pid, g, x);
        });
        c.querySelector('[data-fclose]').onclick = () => { const x0 = L()[i], open = this.fuOpen(g, x0), x = upd({ st: open ? '結案' : '進行中' }); this.fuSyncItem(pid, g, x, !open); draw(); };
        c.querySelector('[data-fdel]').onclick = () => { if (this._fud !== g + i) { this._fud = g + i; draw(); return; } this._fud = ''; const x = L()[i]; this.fuPut(pid, g, L().filter((_, j) => j !== i)); this.fuTaskDrop(pid, g + ':' + x.id); draw(); };
        c.querySelector('[data-flog]').onclick = () => {
          const st = c.querySelector('[data-flst]').value, note = c.querySelector('[data-flnote]').value.trim(), x0 = L()[i], closed = F.closedStage.includes(st);
          const x = upd({ stage: st, st: closed ? '結案' : '進行中', log: [...(x0.log || []), { ts: now(), stage: st, note }] }); this.fuSyncItem(pid, g, x, !closed && x0.st === '結案'); draw();
        };
      });
    };
    draw();
  },
});
