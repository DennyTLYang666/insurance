/* 保單詳細（點保單列的空白處展開）：摘要＋三種角色＋保險項目與保障＋此保單的保障合計。 */
Object.assign(App, {
  policyDetail(p) {
    const D = Store.data, cov = typeof Coverage !== 'undefined' && Coverage.ok(), on = !cov || Coverage.inForce(p.status), n = this.nm.bind(this);
    const yrs = this.polYears(p), its = p.items || [];
    const who = (id, label, same) => {
      const x = D.persons[id]; if (!id || !x) return `<div class="pd-card"><div class="muted small">${label}</div><span class="muted">未填</span></div>`;
      const a = Model.age(x.birth), g = Model.genderOf(x).v, bits = [a != null ? a + ' 歲' : '', g, x.occGrade ? '職業等級 ' + x.occGrade : '', (Model.jobsOf(x)[0] || {}).occupation, this.placeOf ? this.placeOf(x) : ''].filter(Boolean);
      return `<div class="pd-card"><div class="muted small">${label}${same ? '（同要保人）' : ''}</div><a href="#" data-p="${E(id)}"><b>${E(n(id))}</b></a>${a != null && a < 18 ? ' <span class="chip warn">未成年</span>' : ''}<div class="small muted">${E(bits.join('・')) || '—'}</div></div>`;
    };
    const bene = (p.beneficiaries || []).map(b => { const x = D.persons[b] || {}; return `<a href="#" data-p="${E(b)}">${E(n(b))}</a>${Model.isTemp(b) && !x.birth ? '<span class="chip gray">未建檔</span>' : ''}${Model.age(x.birth) != null && Model.age(x.birth) < 18 ? '<span class="chip warn">未成年</span>' : ''}`; });
    const r = cov && on ? Coverage.ofInsured([p]) : null, chips = r ? Coverage.codes().filter(c => r.cells[c[0]]).map(c => `<span class="chip">${E(c[1])}　${E(Coverage.cellText(r.cells[c[0]]))}</span>`).join(' ') : '';
    const ex = Object.entries(p.extra || {}).filter(([, v]) => v);
    return `<div class="pd">
      <div class="pd-head"><b>${E(p.no)}</b> <span class="chip${on ? '' : ' gray'}">${E(p.status || '狀態未填')}</span>
        <span class="muted small">始期 ${E(p.start || '未填')}${yrs != null ? `（年資 ${yrs} 年）` : ''}｜繳別 ${E(p.payMode || '未填')}｜成交業務 ${E(p.dealer || '未填')}｜負責業務 ${E(p.owner || '未填')}｜${its.length} 個項目</span></div>
      <div class="pd-grid">${who(p.holder, '要保人')}${who(p.insured, '被保險人', p.insured === p.holder)}
        <div class="pd-card"><div class="muted small">受益人（${bene.length}）</div><div class="small">${bene.join('、') || '<span class="warnc">未填</span>'}</div></div></div>
      <div class="sectitle small">保險項目與保障</div>${this.policyItems ? this.policyItems(p) : ''}
      ${chips ? `<div class="sectitle small" style="margin-top:8px">這張保單的保障合計</div><div class="bar small">${chips}</div>` : ''}
      ${ex.length ? `<div class="small muted">其他資料：${E(ex.map(([k, v]) => k + '：' + v).join('　'))}</div>` : ''}</div>`;
  },
});
/* 保單資料變動時，篩選選項（業務、狀態…）要重算 */
Store.on(() => { App._po = null; });
