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
    const ex = Object.entries(p.extra || {}).filter(([k, v]) => v && k !== 'ampm' && !(Array.isArray(v) && !v.length)).map(([k, v]) => [k, typeof v === 'object' ? (Array.isArray(v) ? v.map(x => Array.isArray(x) ? x.join(' ') : typeof x === 'object' ? JSON.stringify(x) : x).join('；') : JSON.stringify(v)) : v]);
    return `<div class="pd">
      <div class="pd-head"><b>${E(p.no)}</b> <span class="chip${on ? '' : ' gray'}">${E(p.status || '狀態未填')}</span>
        <span class="muted small">始期 ${E(p.start || '未填')}${yrs != null ? `（年資 ${yrs} 年）` : ''}｜繳別 ${E(p.payMode || '未填')}｜成交業務 ${E(p.dealer || '未填')}｜負責業務 ${E(p.owner || '未填')}｜${its.length} 個項目</span></div>
      <div class="pd-grid">${who(p.holder, '要保人')}${who(p.insured, '被保險人', p.insured === p.holder)}
        <div class="pd-card"><div class="muted small">受益人（${bene.length}）</div><div class="small">${bene.join('、') || '<span class="warnc">未填</span>'}</div></div></div>
      <div class="sectitle small">保險項目與保障</div>${this.policyItems ? this.policyItems(p) : ''}
      ${chips ? `<div class="sectitle small" style="margin-top:8px">這張保單的保障合計</div><div class="bar small">${chips}</div>` : ''}
      ${this.polAmpm(p)}
      ${ex.length ? `<div class="small muted">其他資料：${E(ex.map(([k, v]) => k + '：' + v).join('　'))}</div>` : ''}</div>`;
  },
});
/* 公司系統（ampm 保單查詢）抓回來的各分頁資料：存在 p.extra.ampm = { 查詢日, 區塊: [{ t: 標題, kv: {欄位:值}, rows: [[...]]（第一列是表頭）, n: 筆數 }] }。
 * 只是把查詢當天畫面上的內容整理後原樣列出，不參與保障試算。 */
Object.assign(App, {
  polAmpm(p) {
    const a = p.extra && p.extra.ampm; if (!a || !Array.isArray(a.區塊) || !a.區塊.length) return '';
    const tb = rows => !rows || !rows.length ? '' : `<div class="tablewrap"><table class="small"><thead><tr>${rows[0].map(h => `<th>${E(h)}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map(r => `<tr>${r.map(c => `<td>${E(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    const kv = o => !o ? '' : `<div class="small">${Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `<span class="muted">${E(k)}</span> ${E(v)}`).join('　')}</div>`;
    const secs = a.區塊.map(s => `<details class="card ampm"${s.open ? ' open' : ''}><summary><b>${E(s.t)}</b>${s.n != null ? ` <span class="muted small">${s.n} 筆</span>` : ''}</summary>${kv(s.kv)}${(s.tabs || (s.rows ? [s.rows] : [])).map(tb).join('')}</details>`).join('');
    return `<div class="sectitle small" style="margin-top:8px">公司系統資料（ampm 保單查詢，查詢日 ${E(a.查詢日 || '')}）</div>${secs}<p class="small muted">以上是查詢當天系統畫面的內容，之後的異動不會自動更新。</p>`;
  },
});
/* 保單小窗：點保單列開啟；上一張／下一張依目前篩選與排序的順序；← → 切換、Esc 或 ✕ 關閉。 */
Object.assign(App, {
  lcur: '',
  polModal(no, order) {
    const D = Store.data; if (!D || !D.policies[no]) return;
    this._pm2 = { order: order || (this._pm2 && this._pm2.order) || [no], no };
    let m = document.getElementById('pmodal');
    if (!m) {
      m = document.createElement('div'); m.id = 'pmodal'; m.className = 'pmodal';
      m.innerHTML = '<div class="pm-card" role="dialog" aria-modal="true"><div class="pm-bar"><button class="ghost sm" id="pm-prev" title="上一張（←）">‹ 上一張</button><span id="pm-pos" class="muted small"></span><button class="ghost sm" id="pm-next" title="下一張（→）">下一張 ›</button><span class="grow"></span><button class="ghost sm" id="pm-x" title="關閉（Esc）" aria-label="關閉">✕</button></div><div class="pm-body" id="pm-body"></div></div>';
      document.body.appendChild(m);
      m.addEventListener('click', e => { if (e.target === m) this.polClose(); });
      m.querySelector('#pm-x').onclick = () => this.polClose();
      m.querySelector('#pm-prev').onclick = () => this.polStep(-1);
      m.querySelector('#pm-next').onclick = () => this.polStep(1);
      this._pmKey = e => {
        if (!document.getElementById('pmodal')) return;
        if (e.key === 'Escape') { e.preventDefault(); this.polClose(); }
        else if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName || '')) return;
        else if (e.key === 'ArrowLeft') { e.preventDefault(); this.polStep(-1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); this.polStep(1); }
      };
      document.addEventListener('keydown', this._pmKey);
    }
    this.polFill();
  },
  polFill() {
    const m = document.getElementById('pmodal'); if (!m) return;
    const { order, no } = this._pm2, D = Store.data, p = D.policies[no]; if (!p) { this.polClose(); return; }
    const i = order.indexOf(no), body = m.querySelector('#pm-body');
    m.querySelector('#pm-pos').textContent = `${i + 1} / ${order.length}`;
    m.querySelector('#pm-prev').disabled = i <= 0; m.querySelector('#pm-next').disabled = i < 0 || i >= order.length - 1;
    body.innerHTML = this.policyDetail(p); body.scrollTop = 0;
    body.querySelectorAll('a[data-p]').forEach(a => a.onclick = e => { e.preventDefault(); const id = a.dataset.p; this.polClose(); this.sel = id; this.pq.q = ''; this.pq.all = true; this.pdet = true; this.lens = 'overview'; this.pv = 'person'; this.show('people'); });
    this.lcur = no;
    document.querySelectorAll('#ltable tr.prow').forEach(r => { const on = r.dataset.no === no; r.classList.toggle('cur', on); if (on && r.scrollIntoView) r.scrollIntoView({ block: 'nearest' }); });
  },
  polStep(d) {
    const { order, no } = this._pm2 || {}; if (!order) return;
    const j = order.indexOf(no) + d; if (j < 0 || j >= order.length) return;
    this._pm2.no = order[j]; this.polFill();
  },
  polClose() {
    const m = document.getElementById('pmodal'); if (m) m.remove();
    if (this._pmKey) { document.removeEventListener('keydown', this._pmKey); this._pmKey = null; }
  },
});
/* 保單資料變動時，篩選選項（業務、狀態…）要重算 */
Store.on(() => { App._po = null; });
