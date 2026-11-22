/* 待辦的延後、指定時間，以及「回電」待辦的對象連結／電話連結。
 * 延後（下拉「延後…」）：1 小時後、3 小時後（同時改日期與時間）、明天、3 天後、下週一、1 週後（只改日期，原本的時間保留）。
 *   追蹤待辦（task.fu）延後時，連帶把理賠的追蹤日、買房／保險需求的下次追蹤日一起改，不會下次編輯又被改回去。
 * 指定時間：每筆待辦本來就有「時間」欄（待辦明細、新增排程），這裡補在延後裡的「小時後」。
 * 理賠追蹤預設 N 個工作天後（預設 5，可在表單改，並記住上次用的天數）；工作天只排除週六、週日，不含國定假日。 */
Object.assign(App, {
  SNZ: [['h1', '1 小時後'], ['h3', '3 小時後'], ['d1', '明天'], ['d3', '3 天後'], ['mon', '下週一'], ['w1', '1 週後']],
  /* ---------- 工作天 ---------- */
  addWorkIso(n, from) {
    const d = SD.parse(from || this.today()); let k = Math.max(0, Math.round(+n) || 0);
    while (k > 0) { d.setDate(d.getDate() + 1); const w = d.getDay(); if (w !== 0 && w !== 6) k--; }
    return SD.iso(d);
  },
  fuWd() { let n = 5; try { const v = +localStorage.getItem('crm.fuWd'); if (v >= 1 && v <= 90) n = Math.round(v); } catch (e) { /* 沒有 localStorage 就用預設 */ } return n; },
  fuWdSet(n) { n = Math.round(+n); if (!(n >= 1 && n <= 90)) return; try { localStorage.setItem('crm.fuWd', String(n)); } catch (e) { /* 略 */ } },
  /* ---------- 延後 ---------- */
  snzHtml(id) { return `<select class="snz" data-snz="${E(id)}" title="延後這筆待辦"><option value="">延後…</option>${this.SNZ.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select>`; },
  snzCalc(spec) {
    const now = new Date(Store.now().replace(' ', 'T')), td = this.today();
    if (spec[0] === 'h') {
      const d = new Date(now.getTime() + (+spec.slice(1)) * 3600000); d.setSeconds(0, 0); d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5);
      return { due: SD.iso(d), time: String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') };
    }
    if (spec === 'd1') return { due: this.addDaysIso(1) };
    if (spec === 'd3') return { due: this.addDaysIso(3) };
    if (spec === 'w1') return { due: this.addDaysIso(7) };
    const w = SD.parse(td).getDay(); return { due: this.addDaysIso(((8 - w) % 7) || 7) };   // 下週一
  },
  snzApply(id, spec) {
    const t = Store.data.tasks[id]; if (!t || !spec) return;
    const r = this.snzCalc(spec);
    Store.batch(() => {
      if (t.fu && this.fuSetDue) this.fuSetDue(this.personOf(t.on), t.fu, r.due);
      if (t.due !== r.due) Store.set('tasks', id, 'due', r.due);
      if (r.time && (t.time || '') !== r.time) Store.set('tasks', id, 'time', r.time);
      if (t.status === '完成') Store.set('tasks', id, 'status', '待辦');
    });
    this.toast(`已延到 ${r.due}${r.time ? ' ' + r.time : ''}。`);
  },
  snzBind(root, after) {
    root.querySelectorAll('[data-snz]').forEach(s => { s.onclick = e => e.stopPropagation(); s.onchange = e => { e.stopPropagation(); const v = s.value; s.value = ''; if (!v) return; this.snzApply(s.dataset.snz, v); if (after) after(); }; });
    root.querySelectorAll('[data-vmgo]').forEach(a => a.onclick = e => { e.preventDefault(); e.stopPropagation(); this.tkGo(a.dataset.vmgo, 'overview'); });
  },
  /* ---------- 追蹤待辦延後：改回追蹤項目自己的日期 ---------- */
  fuSetDue(pid, key, due) {
    const [g, id] = String(key).split(':'), p = Store.data.persons[pid]; if (!p) return;
    if (g === 'claim') { const c = (p.claims || []).find(x => x.id === id); if (!c) return; const n = { ...c, fu: due }; Store.set('persons', pid, 'claims', p.claims.map(x => x.id === id ? n : x)); }
    else { const l = this.fuSvc(p)[g], x = l.find(y => y.id === id); if (!x) return; this.fuPut(pid, g, l.map(y => y.id === id ? { ...y, next: due } : y)); }
  },

  /* ---------- 完成：結案，或「接續新的工作」 ----------
   * 接續：原待辦標成完成（t.nx＝新待辦 id、t.res＝完成說明），新待辦記住來源（t.prev＝原待辦 id）。
   * 原待辦成為新待辦的「附加內容」（待辦明細的「前面的工作」），且不再出現在看板／日曆／區域／地圖（清單仍看得到，標「已接續」）。
   * 追蹤待辦（理賠／買房／保險需求，t.fu）接續時，新待辦接手同一個追蹤項目：追蹤項目的「下一步」「下次追蹤日」（買房、保險需求還有階段與進度記錄）一起更新。 */
  NXSUG: ['再找其他物件', '約帶看', '與客人討論', '議價／出價', '打建議書', '送建議書', '約說明', '核保／送件', '補件', '電話追蹤', 'LINE 關心'],
  tkNext(t) { return t && t.nx && Store.data.tasks[t.nx] ? Store.data.tasks[t.nx] : null; },
  tkChain(t) { const out = [], seen = new Set([t.id]); let c = t; while (c && c.prev && Store.data.tasks[c.prev] && !seen.has(c.prev)) { c = Store.data.tasks[c.prev]; seen.add(c.id); out.unshift(c); } return out; },
  tkNextDefault(t) {
    const k = String(t.fu || '').split(':')[0];
    return k === 'buy' ? '再找其他物件' : k === 'need' ? '打建議書' : k === 'claim' ? '補件／追蹤進度' : '';
  },
  tkChainHtml(t) {
    const ch = this.tkChain(t), nx = this.tkNext(t), card = c => `<div class="vcard small"><div class="vh"><b>${E(c.due)}${c.time ? ' ' + E(c.time) : ''}</b><span class="tag">${E(c.kind)}</span><span>${E(c.title)}</span><span class="grow"></span><button class="ghost sm" data-tkopen="${E(c.id)}">開啟</button></div>${c.res ? `<div class="vnote"><b>完成說明：</b>${E(c.res)}</div>` : ''}${c.note ? `<div class="muted small">${E(c.note)}</div>` : ''}</div>`;
    return (ch.length ? `<div class="tkon"><div class="sectitle small">前面的工作（附加內容）</div>${ch.map(card).join('')}</div>` : '')
      + (nx ? `<div class="tkon"><div class="sectitle small">已接續到新的工作</div><div class="vcard small"><div class="vh"><b>${E(nx.due)}${nx.time ? ' ' + E(nx.time) : ''}</b><span class="tag">${E(nx.kind)}</span><span>${E(nx.title)}</span><span class="chip${nx.status === '完成' ? ' gray' : ''}">${E(nx.status)}</span><span class="grow"></span><button class="ghost sm" data-tkopen="${E(nx.id)}">開啟</button></div></div></div>` : '');
  },
  tkNextHtml(t) {
    const key = t.fu || '', g = key.split(':')[0], F = this.FU, pid = this.personOf(t.on), p = Store.data.persons[pid], it = key && p ? (g === 'claim' ? null : this.fuSvc(p)[g].find(x => x.id === key.split(':')[1])) : null;
    const stages = (g === 'buy' || g === 'need') ? F.stages[g].filter(s => !F.closedStage.includes(s)) : null;
    return `<div class="tkon tknext"><div class="sectitle small">完成並接續新的工作</div><div class="form">
      <label>完成說明</label><textarea data-nx="res" rows="2" placeholder="這次做了什麼、結果如何（會留在新工作的附加內容）"></textarea>
      ${stages ? `<label>階段</label><select data-nx="stage">${stages.map(s => `<option${it && s === it.stage ? ' selected' : ''}>${s}</option>`).join('')}</select>` : ''}
      <label>新的工作</label><input data-nx="title" list="tk-nxl" size="30" value="${E(this.tkNextDefault(t))}" placeholder="例如：再找其他物件、打建議書"><datalist id="tk-nxl">${this.NXSUG.map(x => `<option value="${E(x)}">`).join('')}</datalist>
      <label>日期</label><div class="bar" style="margin:0"><input type="date" data-nx="due" value="${E(this.addDaysIso(3))}"><input type="time" data-nx="time" title="時間（選填）"></div>
      ${key ? '' : `<label>種類</label><select data-nx="kind">${TASK_KINDS.map(k => `<option${k === t.kind ? ' selected' : ''}>${k}</option>`).join('')}</select>`}
      <label>備註</label><input data-nx="note" size="30" placeholder="選填"></div>
      <div class="bar"><button data-nxok>建立新工作，並完成原工作</button><button class="ghost" data-nxcx>取消</button><span class="small warnc" data-nxmsg></span></div></div>`;
  },
  tkNextBind(body, t) {
    const v = k => ((body.querySelector(`[data-nx="${k}"]`) || {}).value || '').trim();
    const ok = body.querySelector('[data-nxok]'); if (!ok) return;
    body.querySelector('[data-nxcx]').onclick = () => { this.tk.nx = false; this.tkFill(); };
    ok.onclick = () => {
      const title = v('title'), due = v('due'), msg = m => { body.querySelector('[data-nxmsg]').textContent = m; };
      if (!title) return msg('請填新的工作'); if (!due) return msg('請選日期');
      const nid = this.tkContinue(t.id, { res: v('res'), title, due, time: v('time'), kind: v('kind'), note: v('note'), stage: v('stage') });
      if (nid) { this.tk = { id: nid }; this.tkFill(); this.toast('已建立新的工作，原工作已完成並成為它的附加內容。'); }
    };
  },
  tkContinue(tid, o) {
    const t = Store.data.tasks[tid]; if (!t) return null;
    const pid = this.personOf(t.on), key = t.fu || '', now = Store.now(), [g, fid] = key.split(':'); let nid = null;
    Store.batch(() => {
      if (key) { Store.set('tasks', tid, 'fu', ''); Store.set('tasks', tid, 'fu0', key); }   // 追蹤項目改由新待辦接手
      Store.set('tasks', tid, 'res', o.res || ''); Store.set('tasks', tid, 'status', '完成');
      nid = Store.addTask({ kind: key ? '追蹤' : (o.kind || t.kind), title: o.title, on: t.on, due: o.due, note: o.note || '', prev: tid, ...(o.time ? { time: o.time } : {}), ...(t.place ? { place: t.place } : {}), ...(key ? { fu: key } : {}) });
      Store.set('tasks', tid, 'nx', nid);
      const p = Store.data.persons[pid];
      if (key && p && g === 'claim') {
        const c = (p.claims || []).find(x => x.id === fid);
        if (c) { const n = { ...c, act: o.title, fu: o.due }; Store.set('persons', pid, 'claims', p.claims.map(x => x.id === fid ? n : x)); this.fuSyncClaim(pid, n, true); }
      } else if (key && p && (g === 'buy' || g === 'need')) {
        const l = this.fuSvc(p)[g], x = l.find(y => y.id === fid);
        if (x) { const stage = o.stage || x.stage, n = { ...x, act: o.title, next: o.due, stage, st: '進行中', log: [...(x.log || []), { ts: now, stage, note: `完成「${(String(t.title).split('：').slice(1).join('：')) || t.title}」${o.res ? '：' + o.res : ''}；接下來：${o.title}` }] }; this.fuPut(pid, g, l.map(y => y.id === fid ? n : y)); this.fuSyncItem(pid, g, n, true); }
      }
    });
    return nid;
  },
  /* ---------- 回電：看得到是誰、電話，可連結 ---------- */
  telHref(s) { return 'tel:' + String(s).replace(/[^\d+]/g, ''); },
  vmInfo(t) {
    const pid = this.personOf(t.on), p = Store.data.persons[pid]; if (!p) return '';
    const ph = this.vmPhones(p);
    return `<span class="vminfo"><a href="#" data-vmgo="${E(pid)}" title="開啟這位客戶">${E(p.name)}</a>${ph.slice(0, 3).map(x => ` <a href="${E(this.telHref(x))}" title="撥打">${E(x)}</a>`).join('')}</span>`;
  },
});
