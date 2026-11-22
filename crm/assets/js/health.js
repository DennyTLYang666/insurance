/* 人頁「健康與理賠」：疾病（多選，可自己輸入）與理賠記錄（多筆）。
 * 資料：p.diseases = [{ d, since, note }]、p.claims = [{ id, ts, ev, type, reason, detail, pol, st, amt }]（見 model.js）。
 * 理賠記錄放在被保險人身上；新的在上。所有寫入走 Store.set，所以有改動記錄、可回復。
 * 沒填疾病不代表沒有疾病，只是還沒記錄。 */
Object.assign(App, {
  _hpick: false, _hc: null, _hdel: '',   // 疾病挑選面板是否展開；進行中的理賠表單 {pid, id|'new'}；等第二下確認刪除的理賠 id

  /* 所有人用過的疾病名稱（不在內建清單的，放進「自訂」） */
  diseaseCustom() {
    const base = new Set(Model.DISEASE_GROUPS.flatMap(g => g[1])), set = new Set();
    Object.values(Store.data.persons).forEach(p => (p.diseases || []).forEach(x => { if (x.d && !base.has(x.d)) set.add(x.d); }));
    return [...set].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  },
  claimTypes() { const s = new Set(Model.CLAIM_TYPES); Object.values(Store.data.persons).forEach(p => (p.claims || []).forEach(c => { if (c.type) s.add(c.type); })); return [...s]; },
  /* 這個人的保單（被保險人優先，再來是要保人），給理賠記錄選「哪一張」用 */
  claimPols(p) {
    const D = Store.data, r = Store.idx.roles[p.id] || { holder: [], insured: [], bene: [] }, nos = [...new Set([...r.insured, ...r.holder])];
    return nos.map(no => { const o = D.policies[no], it = o && (o.items || [])[0]; return { no, label: `${no}${it && it.name ? '　' + it.name : ''}${o && o.insured !== p.id ? '（要保人）' : ''}` }; });
  },

  healthBoxHtml(p) {
    const ds = p.diseases || [], cl = (p.claims || []).slice().sort((a, b) => String(b.ts).localeCompare(String(a.ts)) || String(b.id).localeCompare(String(a.id), 'en', { numeric: true }));
    const has = new Set(ds.map(x => x.d)), chk = n => `<label class="chk small dchk"><input type="checkbox" data-dp="${E(n)}"${has.has(n) ? ' checked' : ''}>${E(n)}</label>`;
    const cus = this.diseaseCustom(), panel = this._hpick ? `<div class="dpanel">${Model.DISEASE_GROUPS.map(([g, list]) => `<div class="dgrp"><span class="dgn">${E(g)}</span>${list.map(chk).join('')}</div>`).join('')}${cus.length ? `<div class="dgrp"><span class="dgn">自訂</span>${cus.map(chk).join('')}</div>` : ''}</div>` : '';
    const dl = ds.map((x, i) => `<div class="drow" data-dr="${i}"><b>${E(x.d)}</b><input data-ds="${i}" size="12" placeholder="診斷時間，例如 2019" value="${E(x.since || '')}"><input data-dn="${i}" size="30" placeholder="備註（用藥、控制情形…）" value="${E(x.note || '')}"><button type="button" class="ghost sm" data-dx="${i}" title="移除這個疾病">✕</button></div>`).join('');
    const form = this._hc && this._hc.pid === p.id ? this.claimFormHtml(p, this._hc.id === 'new' ? null : cl.find(c => c.id === this._hc.id)) : '';
    return `<div class="hst">疾病 <span class="muted small">${ds.length ? ds.length + ' 項' : '尚未記錄（沒填不代表沒有，只是還沒問）'}</span></div>
      ${dl}<div class="bar" style="margin:4px 0 8px"><button type="button" class="ghost sm" id="dpick">${this._hpick ? '收起挑選' : '＋ 挑選疾病'}</button><input id="dcus" list="dcusl" size="16" placeholder="清單沒有？自己輸入"><button type="button" class="ghost sm" id="dcadd">加入</button></div>
      <datalist id="dcusl">${[...Model.DISEASE_GROUPS.flatMap(g => g[1]), ...cus].map(n => `<option value="${E(n)}">`).join('')}</datalist>${panel}
      <div class="hst" style="margin-top:8px">理賠記錄 <span class="muted small">${cl.length ? cl.length + ' 筆，新的在上' : '尚無記錄'}</span></div>
      <div class="bar" style="margin:2px 0 6px"><button type="button" class="ghost sm" id="cnew">＋ 新增理賠記錄</button></div>
      <datalist id="ctypes">${this.claimTypes().map(n => `<option value="${E(n)}">`).join('')}</datalist>
      ${form && !(this._hc && this._hc.id !== 'new') ? form : ''}
      ${cl.map(c => this._hc && this._hc.pid === p.id && this._hc.id === c.id ? form : this.claimCardHtml(c)).join('')}`;
  },
  claimCardHtml(c) {
    const stc = { '已給付': '', '婉拒': 'bad', '補件中': 'warn' }[c.st] ?? 'gray';
    return `<div class="vcard clm" data-cid="${E(c.id)}"><div class="vh"><b class="vts">${E(c.ts || '')}</b>${c.ev ? `<span class="chip" title="出險日期">出險 ${E(c.ev)}</span>` : ''}${c.type ? `<span class="chip gray">${E(c.type)}</span>` : ''}${c.st ? `<span class="chip ${stc}">${E(c.st)}</span>` : ''}${c.pol ? `<span class="chip gray" title="保單號碼">保單 ${E(c.pol)}</span>` : ''}${c.amt ? `<span class="chip gray">給付 ${E(c.amt)}</span>` : ''}${c.fu && !Model.CLAIM_CLOSED.includes(c.st) ? `<span class="chip ${c.fu < Store.now().slice(0, 10) ? 'bad' : 'warn'}" title="追蹤提醒日">追蹤 ${E(c.fu.slice(5))}</span>` : ''}${c.vref ? `<span class="chip gray" title="從這筆拜訪記錄建立">拜訪 ${E((c.vts || '').slice(0, 16))}</span>` : ''}
        <span class="grow"></span><button type="button" class="ghost sm" data-cedit="${E(c.id)}">修改</button><button type="button" class="ghost sm" data-cdel="${E(c.id)}">${this._hdel === c.id ? '確定刪除？' : '刪除'}</button></div>
      <div><b>${E(c.reason || '（未填事由）')}</b></div>${c.detail ? `<div class="vnote">${E(c.detail)}</div>` : ''}</div>`;
  },
  claimFormHtml(p, c) {
    const o = c || { ts: Store.now(), ev: '', type: '', reason: '', detail: '', pol: '', st: '準備中', amt: '' }, pols = this.claimPols(p);
    return `<div class="vcard edit" id="cform"><div class="form">
        <label>記錄時間</label><input data-cf="ts" size="19" value="${E(o.ts)}" title="你登錄這筆的時間（YYYY-MM-DD HH:MM:SS），預設是現在">
        <label>出險日期</label><input data-cf="ev" type="date" value="${E(o.ev || '')}" title="事故或就診的日期">
        <label>出險類型</label><input data-cf="type" list="ctypes" size="14" value="${E(o.type || '')}" placeholder="例如 住院、意外">
        <label>事由</label><input data-cf="reason" size="40" value="${E(o.reason || '')}" placeholder="例如 右膝半月板手術">
        <label>明細</label><textarea data-cf="detail" rows="3" placeholder="就醫經過、文件、金額、進度…">${E(o.detail || '')}</textarea>
        <label>保單</label><select data-cf="pol"><option value="">（未指定）</option>${pols.map(x => `<option value="${E(x.no)}"${x.no === o.pol ? ' selected' : ''}>${E(x.label)}</option>`).join('')}${o.pol && !pols.some(x => x.no === o.pol) ? `<option value="${E(o.pol)}" selected>${E(o.pol)}</option>` : ''}</select>
        <label>狀態</label><select data-cf="st">${Model.CLAIM_ST.map(s => `<option${s === o.st ? ' selected' : ''}>${s}</option>`).join('')}</select>
        <label>給付金額</label><input data-cf="amt" size="14" value="${E(o.amt || '')}" placeholder="例如 12,000（可空白）">
        <label>下一步</label><input data-cf="act" size="30" value="${E(o.act || '')}" placeholder="選填：例如 補診斷書、追件（會顯示在排程的標題）">
        <label>追蹤提醒</label><div class="bar" style="margin:0">${c ? '' : `<input data-cf="wd" type="number" min="1" max="90" value="${this.fuWd()}" style="width:3.4em" title="幾個工作天後提醒（週六日不算）"><span class="small">個工作天後</span>`}<input data-cf="fu" type="date" value="${E(c ? (o.fu || '') : this.addWorkIso(this.fuWd()))}" title="追蹤提醒日（可直接改；清空＝不提醒）"><span class="muted small">會出現在「排程」；已給付、婉拒、撤件就自動結案</span></div></div>
      <div class="bar" style="margin:0"><button type="button" id="csave">儲存</button><button type="button" class="ghost" id="ccx">取消</button><span class="small warnc" id="cmsg"></span></div></div>`;
  },

  healthMount(box, p0) {
    const P = () => Store.data.persons[p0.id] || p0, draw = () => { box.innerHTML = this.healthBoxHtml(P()); bind(); };
    const setD = list => Store.set('persons', p0.id, 'diseases', list), setC = list => Store.set('persons', p0.id, 'claims', list);
    const bind = () => {
      const D0 = () => P().diseases || [], C0 = () => P().claims || [];   // 一律讀最新的清單（輸入欄改了不重畫，不能用綁定當時的舊清單）
      box.querySelector('#dpick').onclick = () => { this._hpick = !this._hpick; draw(); };
      box.querySelectorAll('[data-dp]').forEach(c => c.onchange = () => {
        const n = c.dataset.dp, ds = D0(); setD(c.checked ? (ds.some(x => x.d === n) ? ds : [...ds, { d: n, since: '', note: '' }]) : ds.filter(x => x.d !== n)); draw();
      });
      const add = () => { const inp = box.querySelector('#dcus'), v = inp.value.trim(), ds = D0(); if (!v) return; if (ds.some(x => x.d === v)) { this.toast('「' + v + '」已經在清單裡了。'); inp.value = ''; return; } setD([...ds, { d: v, since: '', note: '' }]); draw(); };
      box.querySelector('#dcadd').onclick = add; box.querySelector('#dcus').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
      box.querySelectorAll('[data-ds],[data-dn]').forEach(i => i.onchange = () => { const k = i.dataset.ds != null ? 'since' : 'note', idx = +(i.dataset.ds ?? i.dataset.dn); setD(D0().map((x, j) => j === idx ? { ...x, [k]: i.value.trim() } : x)); });
      box.querySelectorAll('[data-dx]').forEach(b => b.onclick = () => { setD(D0().filter((_, j) => j !== +b.dataset.dx)); draw(); });
      /* 理賠 */
      box.querySelector('#cnew').onclick = () => { this._hc = { pid: p0.id, id: 'new' }; this._hdel = ''; draw(); const f = box.querySelector('[data-cf=reason]'); if (f) f.focus(); };
      box.querySelectorAll('[data-cedit]').forEach(b => b.onclick = () => { this._hc = { pid: p0.id, id: b.dataset.cedit }; this._hdel = ''; draw(); });
      box.querySelectorAll('[data-cdel]').forEach(b => b.onclick = () => { const id = b.dataset.cdel; if (this._hdel !== id) { this._hdel = id; draw(); return; } this._hdel = ''; setC(C0().filter(c => c.id !== id)); if (this.fuTaskDrop) this.fuTaskDrop(p0.id, 'claim:' + id); draw(); });
      const wd = box.querySelector('[data-cf=wd]'), fdi = box.querySelector('[data-cf=fu]');
      if (wd && fdi) wd.oninput = wd.onchange = () => { const n = Math.round(+wd.value); if (n >= 1 && n <= 90) fdi.value = this.addWorkIso(n); };
      const cx = box.querySelector('#ccx'); if (cx) cx.onclick = () => { this._hc = null; draw(); };
      const sv = box.querySelector('#csave'); if (sv) sv.onclick = () => {
        const g = k => box.querySelector(`[data-cf=${k}]`).value.trim(), msg = t => { box.querySelector('#cmsg').textContent = t; };
        const reason = g('reason'); if (!reason) return msg('請填事由');
        let ts = g('ts').replace('T', ' '); if (/^\d{4}-\d{2}-\d{2}$/.test(ts)) ts += ' 00:00:00'; else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(ts)) ts += ':00';
        if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(ts)) return msg('記錄時間格式要像 2026-11-22 09:30:00');
        if (wd) this.fuWdSet(wd.value);
        const rec = { ts, ev: g('ev'), type: g('type'), reason, detail: g('detail'), pol: g('pol'), st: g('st'), amt: g('amt'), fu: g('fu'), act: g('act') }, sort = l => l.slice().sort((a, b) => String(b.ts).localeCompare(String(a.ts)) || String(b.id).localeCompare(String(a.id), 'en', { numeric: true }));
        const cl = C0();
        let cid = this._hc.id, fresh = false;
        if (cid === 'new') { cid = Model.nextId(Object.fromEntries(cl.map(c => [c.id, 1])), 'C'); fresh = true; setC(sort([...cl, { id: cid, ...rec }])); }
        else { const old = cl.find(c => c.id === cid) || {}; fresh = Model.CLAIM_CLOSED.includes(old.st) && !Model.CLAIM_CLOSED.includes(rec.st); setC(sort(cl.map(c => c.id === cid ? { ...c, ...rec } : c))); }
        this._hc = null;
        const saved = (P().claims || []).find(c => c.id === cid); if (saved && this.fuSyncClaim) this.fuSyncClaim(p0.id, saved, fresh);   // 追蹤提醒：有日期且還沒結案就在排程建立／更新，結案就標完成
        draw();
      };
    };
    draw();
  },
});
