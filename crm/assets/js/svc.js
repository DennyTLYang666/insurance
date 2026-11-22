/* 人頁「服務群組」：這個人有哪些服務的對象——保險公司、產險公司（到期日會提醒）、房仲品牌。
 * 資料：p.svc = { ins:[{id,co,note}], pc:[{id,co,kind,sub,exp,lead,note}], re:[{id,brand,agent,note}] }（見 model.js）。
 * 保險公司另外從保單自動算出（系統裡的保單都是台灣人壽），再加上手動補的其他公司（例如南山、國泰）。
 * 產險到期日：到期前 lead 天（預設 30）起，每天出現在「排程」的自動提醒（種類「產險到期」），到期日之後就不再提醒。
 * 之後的「買房追蹤」會掛在房仲品牌底下（每筆都有 id）。寫入走 Store.set，有改動記錄、可回復。 */
Object.assign(App, {
  /* 系統保單裡的保險公司：{公司: 張數}（這個人當要保人或被保險人的保單） */
  svcOwnIns(p) {
    const D = Store.data, r = Store.idx.roles[p.id] || { holder: [], insured: [] }, m = {};
    new Set([...r.holder, ...r.insured]).forEach(no => { const o = D.policies[no]; if (!o) return; const co = (o.extra && o.extra['保險公司']) || '台灣人壽'; m[co] = (m[co] || 0) + 1; });
    return m;
  },
  svcDays(exp) {
    const e = /^(\d{4})-(\d{2})-(\d{2})$/.exec(exp || ''), t = /^(\d{4})-(\d{2})-(\d{2})/.exec(Store.now()); if (!e) return null;
    return Math.round((new Date(+e[1], +e[2] - 1, +e[3]) - new Date(+t[1], +t[2] - 1, +t[3])) / 86400000);
  },
  svcDueChip(x) {
    const d = this.svcDays(x.exp); if (d == null) return '<span class="chip gray">未填到期日</span>';
    const lead = x.lead !== '' && x.lead != null && Number.isFinite(+x.lead) ? +x.lead : 30;
    return d < 0 ? `<span class="chip bad">已到期 ${-d} 天</span>` : d === 0 ? '<span class="chip bad">今天到期</span>' : `<span class="chip ${d <= lead ? 'warn' : ''}">還有 ${d} 天${d <= lead ? '，已在提醒' : ''}</span>`;
  },
  svcBoxHtml(p) {
    const s = p.svc || { ins: [], pc: [], re: [] }, own = this.svcOwnIns(p), ownN = Object.keys(own), manual = (s.ins || []).map(x => x.co).filter(Boolean);
    const all = [...new Set([...ownN, ...manual])];
    const rows = (g, list, fn) => list.map((x, i) => `<div class="srow" data-sg="${g}" data-si="${i}">${fn(x)}<button type="button" class="ghost sm" data-sdel title="刪除這筆">✕</button></div>`).join('');
    const inp = (f, x, ph, size, extra = '') => `<input data-sf="${f}" size="${size}" placeholder="${E(ph)}" value="${E(x[f] == null ? '' : x[f])}"${extra}>`;
    return `<div class="hst">保險公司 <span class="muted small">${all.length ? `共 ${all.length} 間：${E(all.join('、'))}` : '尚未記錄'}</span></div>
      ${ownN.length ? `<div class="small" style="margin:2px 0">系統保單：${ownN.map(c => `<span class="chip">${E(c)} × ${own[c]} 張</span>`).join(' ')}<span class="muted small">　自動算出，不用填</span></div>` : ''}
      ${rows('ins', s.ins || [], x => inp('co', x, '其他保險公司，例如 南山人壽', 16, ' list="svc-ins"') + inp('note', x, '備註（保單類型、業務員…）', 32))}
      <div class="bar" style="margin:2px 0 8px"><button type="button" class="ghost sm" data-sadd="ins">＋ 新增保險公司</button></div>
      <div data-fu-mount="need"></div>
      <div class="hst">產險公司 <span class="muted small">到期前會出現在「排程」的自動提醒</span></div>
      ${rows('pc', s.pc || [], x => inp('co', x, '產險公司', 12, ' list="svc-pc"') + `<select data-sf="kind"><option value="">（種類）</option>${Model.PC_KINDS.map(k => `<option${k === x.kind ? ' selected' : ''}>${k}</option>`).join('')}</select>` + inp('sub', x, '標的（車牌、地址）', 12) + `<input data-sf="exp" type="date" value="${E(x.exp || '')}" title="到期日">` + `<span class="small">提前</span>${inp('lead', x, '30', 3, ' type="number" min="0"')}<span class="small">天提醒</span>` + inp('note', x, '備註', 18) + `<span class="sdue">${this.svcDueChip(x)}</span>`)}
      <div class="bar" style="margin:2px 0 8px"><button type="button" class="ghost sm" data-sadd="pc">＋ 新增產險</button></div>
      <div class="hst">房仲品牌 <span class="muted small">這位客戶往來或曾經委託的房仲</span></div>
      ${rows('re', s.re || [], x => inp('brand', x, '品牌，例如 信義房屋', 14, ' list="svc-re"') + inp('agent', x, '店名／承辦人', 14) + inp('note', x, '備註', 30))}
      <div class="bar" style="margin:2px 0 0"><button type="button" class="ghost sm" data-sadd="re">＋ 新增房仲品牌</button></div>
      <div data-fu-mount="buy" style="margin-top:8px"></div><div data-fu-mount="ref" style="margin-top:8px"></div>
      <datalist id="svc-ins">${Model.INSURERS.map(n => `<option value="${E(n)}">`).join('')}</datalist><datalist id="svc-pc">${Model.PC_COS.map(n => `<option value="${E(n)}">`).join('')}</datalist><datalist id="svc-re">${Model.RE_BRANDS.map(n => `<option value="${E(n)}">`).join('')}</datalist>`;
  },
  svcMount(box, p0) {
    const P = () => Store.data.persons[p0.id] || p0, svc = () => { const s = P().svc || {}; return { ins: [...(s.ins || [])], pc: [...(s.pc || [])], re: [...(s.re || [])], buy: [...(s.buy || [])], need: [...(s.need || [])], ref: [...(s.ref || [])] }; };
    const draw = () => { box.innerHTML = this.svcBoxHtml(P()); bind(); if (this.fuMountAll) this.fuMountAll(box, P()); }, save = s => Store.set('persons', p0.id, 'svc', s);
    const bind = () => {
      box.querySelectorAll('[data-sadd]').forEach(b => b.onclick = () => {
        const g = b.dataset.sadd, s = svc(), id = Model.nextId(Object.fromEntries(s[g].map(x => [x.id, 1])), g === 'ins' ? 'I' : g === 'pc' ? 'P' : 'R');
        s[g].push(g === 'ins' ? { id, co: '', note: '' } : g === 'pc' ? { id, co: '', kind: '車險', sub: '', exp: '', lead: '', note: '' } : { id, brand: '', agent: '', note: '' }); save(s); draw();
        const last = [...box.querySelectorAll(`[data-sg="${g}"]`)].pop(); if (last) last.querySelector('input').focus();
      });
      box.querySelectorAll('[data-sdel]').forEach(b => b.onclick = () => { const r = b.closest('[data-sg]'), g = r.dataset.sg, s = svc(); s[g].splice(+r.dataset.si, 1); save(s); draw(); });
      box.querySelectorAll('[data-sf]').forEach(i => i.onchange = () => {
        const r = i.closest('[data-sg]'), g = r.dataset.sg, k = +r.dataset.si, f = i.dataset.sf, s = svc(); if (!s[g][k]) return;
        let v = i.value.trim(); if (f === 'lead') v = v === '' ? '' : Math.max(0, Math.round(+v) || 0);
        s[g][k] = { ...s[g][k], [f]: v }; save(s);
        if (g === 'pc' && (f === 'exp' || f === 'lead')) { const c = r.querySelector('.sdue'); if (c) c.innerHTML = this.svcDueChip(s.pc[k]); }
        if (g === 'ins' && f === 'co') draw();   // 上面的「共 N 間」跟著變
      });
    };
    draw();
  },
});
