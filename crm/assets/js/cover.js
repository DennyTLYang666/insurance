/* 保單 › 保險項目（主約／附約）› 險種 › 保障／理賠 這條鏈。
 * 商品保障資料（assets/data/coverage.js）不是個資，來源是舊版 customer/ 的 build_coverage.py 產出；更新時重新複製即可。
 * 優先序：已確認（依條款填的 coverage.yaml）＞ 官網特色（只對在售商品，疾病／意外歸類依商品名稱）＞ 名稱推論 ＞ 未建檔。
 * 主約／附約：第一個項目是主約，其餘是附約（使用者確認的規則）。
 * 理賠試算只是依設定檔估算，不是核保或理賠審核；不處理累計上限、已領過的理賠、多張保單比例分攤。 */
const Coverage = {
  data: (typeof window !== 'undefined' && window.COVERAGE_DATA && window.COVERAGE_DATA.codes) ? window.COVERAGE_DATA : null,
  _c: new Map(), _rules: null,
  ok() { return !!this.data; },
  codes() { return this.data ? this.data.codes : []; },
  label(code) { const c = this.codes().find(x => x[0] === code); return c ? c[1] : code; },
  BASIS_TXT: { sum: '保額', daily: '日額', reimb: '實支實付', lump: '一次給付', text: '有此保障', auto: '依金額' },
  SRC_TXT: { manual: '已確認', catalog: '官網特色', rules: '名稱推論', none: '未建檔' },
  KIND: { life: '壽險', accident: '意外傷害險', health: '健康／醫療險', cancer: '防癌險', ltc: '長照險' },

  norm(name) {
    const s = String(name || '').replace(/【[^】]*】/g, '').replace(/^\s*[（(][0-9A-Za-z]{3,6}[)）]/, '').replace(/[（(]\d{2,3}[)）]/g, '').replace(/\s+/g, '');
    return s.startsWith('台灣人壽') ? s.slice(4) : s;
  },
  rules() { if (!this._rules) this._rules = ((this.data && this.data.rules) || []).map(x => ({ ...x, re: new RegExp(x.pattern) })); return this._rules; },
  /* 商品名稱 → {source, benefits[], note, label}；只做完全比對，不做模糊比對 */
  lookup(name) {
    if (!this.data) return { source: 'none', benefits: [] };
    const k = this.norm(name); if (this._c.has(k)) return this._c.get(k);
    const p = this.data.products[k]; let r;
    if (p && p.benefits && p.benefits.length) r = { source: p.source, benefits: p.benefits, note: p.note || p.basis_note || '', label: p.name };
    else { const hit = this.rules().find(x => x.re.test(name)); r = hit ? { source: 'rules', benefits: hit.benefits, note: hit.note || '', label: hit.label } : { source: 'none', benefits: [] }; }
    this._c.set(k, r); return r;
  },
  /* 主約／附約：一張保單只有一個項目＝主約；有多個時，第一個是主約、其餘是附約 */
  roleAt(p, k) { return k === 0 ? '主約' : '附約'; },
  roleIt(p, it) { return this.roleAt(p, (p.items || []).indexOf(it)); },
  /* 險種：優先用官網分類 kind；沒有就用名稱規則的標籤；都沒有→未歸類 */
  kindOf(name) {
    const p = this.data && this.data.products[this.norm(name)];
    if (p && p.kind && this.KIND[p.kind]) return this.KIND[p.kind];
    const hit = this.rules().find(x => x.re.test(name || '')); return hit ? hit.label : '未歸類';
  },
  parseAmt(s) { const m = String(s || '').replace(/,/g, '').match(/^\s*([\d.]+)\s*(萬|元|[^\d\s.]+)?/); return m ? { n: parseFloat(m[1]), unit: m[2] || '', raw: String(s) } : { n: null, unit: '', raw: String(s || '') }; },
  fmtMoney(n) { return n >= 10000 ? (+(n / 10000).toFixed(2)) + '萬' : n + '元'; },
  inForce(status) { return !/(失效|停效|終止|解約|退保|撤銷|滿期)/.test(status || ''); },
  expand(code) { return code === 'death_all' ? ['death_disease', 'death_accident', 'death_cancer'] : code === 'hosp_all' ? ['hosp_disease', 'hosp_accident', 'hosp_cancer'] : [code]; },
  benLabel(code) { return code === 'death_all' ? '身故（不分原因）' : code === 'hosp_all' ? '住院（不分原因）' : this.label(code); },
  allKind(code) { return code === 'death_all' ? 'death' : code === 'hosp_all' ? 'hosp' : ''; },

  /* 一張保單 → 保障貢獻清單（每個保險項目 × 它的保障項目） */
  contributions(p) {
    const out = [];
    (p.items || []).forEach(it => {
      const lk = this.lookup(it.name), amt = this.parseAmt(it.amount);
      lk.benefits.forEach(b => {
        const pay = b.pay || null, rate = pay && typeof pay.rate === 'number' ? pay.rate : 1;
        this.expand(b.code).forEach(code => {
          let basis = b.basis || 'text';
          if (basis === 'auto') basis = amt.unit === '萬' ? 'sum' : (amt.unit === '元' && code.startsWith('hosp') ? 'daily' : 'text');
          let base = null, byUnit = false;
          if (amt.n != null) {
            if (amt.unit === '萬' && basis !== 'daily') base = amt.n * 10000; else if (amt.unit === '元') base = amt.n;
            else if (b.per_unit && amt.unit && amt.unit !== '萬') { base = amt.n * b.per_unit; byUnit = true; }
          }
          let value = null, daily = null;
          if ((basis === 'sum' || basis === 'lump') && pay && typeof pay.fixed === 'number') value = pay.fixed;
          else if (basis === 'sum' && base != null) value = base * rate;
          else if (basis === 'daily' && base != null) daily = base;
          else if (basis === 'sum' || basis === 'daily') basis = 'text';
          out.push({ code, basis, value, daily, base, rate, byUnit, b, p, it, lk, src: lk.source, raw: it.amount || '', all: this.allKind(b.code), table: !!(pay && pay.table), fixed: !!(pay && typeof pay.fixed === 'number') });
        });
      });
    });
    return out;
  },
  /* 一位被保險人名下的保單 → 各保障項目加總（只算有效保單） */
  ofInsured(policies) {
    const cells = {}, active = [], excluded = [], unknown = [];
    policies.forEach(p => {
      if (!this.inForce(p.status)) { excluded.push(p); return; }
      active.push(p);
      (p.items || []).forEach(it => { if (this.lookup(it.name).source === 'none') unknown.push({ p, it }); });
      this.contributions(p).forEach(c => {
        const x = cells[c.code] || (cells[c.code] = { sum: 0, daily: 0, nText: 0, hasSum: false, hasDaily: false, list: [], inferred: false });
        x.list.push(c);
        if (c.table) x.nText++; else if (c.value != null) { x.sum += c.value; x.hasSum = true; } else if (c.daily != null) { x.daily += c.daily; x.hasDaily = true; } else x.nText++;
        if (c.src === 'rules') x.inferred = true;
      });
    });
    return { cells, active, excluded, unknown };
  },
  cellText(x) {
    if (!x) return ''; const parts = [];
    if (x.hasSum) parts.push(this.fmtMoney(x.sum)); if (x.hasDaily) parts.push(x.daily + '元/日');
    if (x.nText) parts.push(x.hasSum || x.hasDaily ? '＋' + x.nText + '項' : '✔');
    return parts.join('　');
  },
  basisTxt(c) {
    if (c.table) return (c.raw ? c.raw + '｜' : '') + '依給付表';
    const u = c.byUnit ? `（${c.raw}×每單位${c.b.per_unit}元）` : '';
    if (c.value != null) return this.fmtMoney(c.value) + (c.fixed ? '（固定給付）' : c.rate !== 1 ? `（保額×${c.rate}）` : '（保額）') + u;
    if (c.daily != null) return c.daily + '元/日' + u;
    return (c.raw ? c.raw + '｜' : '') + (this.BASIS_TXT[c.basis] || c.basis);
  },
  srcTag(s) { return `<span class="tag${s === 'rules' || s === 'none' ? ' warnt' : ''}" title="${s === 'manual' ? '依條款確認過' : s === 'catalog' ? '官網商品特色欄，疾病／意外歸類依商品名稱' : s === 'rules' ? '只看商品名稱推論，未經條款確認' : '沒有這個商品的保障資料'}">${this.SRC_TXT[s] || s}</span>`; },
};

const Claim = {
  CAUSES: [['disease', '疾病'], ['accident', '意外'], ['cancer', '癌症']],
  EVENTS: [
    { id: 'death', label: '身故', byCause: 'death_', need: [] },
    { id: 'hosp', label: '住院', byCause: 'hosp_', need: ['days'] },
    { id: 'surgery', label: '手術', code: 'surgery', need: ['key'], anyCause: true },
    { id: 'disability', label: '失能', code: 'disability', need: ['key'], anyCause: true },
    { id: 'outpatient', label: '門診／醫療費用', code: 'outpatient', need: ['amount'], anyCause: true },
    { id: 'cancer_diag', label: '癌症診斷／治療', code: 'cancer_diag', need: [] },
    { id: 'critical', label: '重大傷病／特定傷病', code: 'critical', need: [] },
    { id: 'ltc', label: '長期照顧／失智', code: 'ltc', need: [] },
    { id: 'survival', label: '生存／祝壽／滿期', code: 'survival', need: [] },
  ],
  ev(id) { return this.EVENTS.find(e => e.id === id) || this.EVENTS[0]; },
  codeOf(e, cause) { return e.byCause ? e.byCause + (cause || 'disease') : e.code; },
  contribs(policies, e, cause) { const r = Coverage.ofInsured(policies), cell = r.cells[this.codeOf(e, cause)]; return { list: cell ? cell.list : [], r }; },
  keys(policies, e, cause) { const ks = []; this.contribs(policies, e, cause).list.forEach(c => { if (c.b && c.b.pay && c.b.pay.table) Object.keys(c.b.pay.table).forEach(k => { if (!ks.includes(k)) ks.push(k); }); }); return ks; },
  fmt(n) { return Coverage.fmtMoney(Math.round(n)); },
  num(v, d) { return typeof v === 'number' ? v : d; },
  causeTxt(c) { return (this.CAUSES.find(x => x[0] === c) || [0, c || '不限'])[1]; },

  payout(c, ev) {
    const pay = c.b && c.b.pay, p = pay || {}, notes = [];
    (p.conditions || []).forEach(x => notes.push('條件：' + x)); (p.exclusions || []).forEach(x => notes.push('除外：' + x));
    if (p.note) notes.push(p.note); if (p.once) notes.push('僅給付一次');
    if (p.max_total_days) notes.push(`累計上限 ${p.max_total_days} 日（試算不扣除過去已領的日數）`);
    if (c.p.status && /減額繳清/.test(c.p.status)) notes.push('減額繳清：保額可能已調降，請以保單現況為準');
    const conf = pay ? 'cfg' : 'default';
    const res = (amount, how, extra) => { if (amount != null && p.max_amount != null && amount > p.max_amount) { how += `；單次上限 ${this.fmt(p.max_amount)}`; amount = p.max_amount; } return { amount, how, conf, notes, ...(extra || {}) }; };
    if (c.b && c.b.cause && ev.cause && c.b.cause !== ev.cause && ev.anyCause) return { skip: `此項只在「${this.causeTxt(c.b.cause)}」事故給付`, amount: 0, how: '不適用', conf, notes };
    const base = c.base, rate = this.num(p.rate, 1); let mult = null, keyTxt = '';
    if (p.table) {
      if (!ev.key) return { amount: null, how: '請先選擇給付項目', conf, notes, needKey: true };
      mult = p.table[ev.key]; if (mult === undefined) return { amount: 0, how: `給付表沒有「${ev.key}」`, conf, notes, skip: '給付表沒有這個項目' };
      keyTxt = `「${ev.key}」`;
    }
    if (typeof p.fixed === 'number' && c.basis !== 'daily' && c.basis !== 'reimb') return res(p.fixed, `固定給付 ${this.fmt(p.fixed)}${keyTxt ? '（' + keyTxt + '）' : ''}`);
    switch (c.basis) {
      case 'sum': case 'lump': {
        if (base == null) return { amount: null, how: '金額單位無法換算', conf, notes };
        const m = mult != null ? mult : rate;
        return res(base * m, `${this.fmt(base)} × ${m}${mult != null ? '（給付表' + keyTxt + '）' : rate !== 1 ? '（pay.rate）' : pay ? '' : '（預設 100%）'}`);
      }
      case 'daily': {
        if (base == null) return { amount: null, how: '日額無法換算（單位不是「元」）', conf, notes };
        if (mult != null) return res(base * mult, `日額 ${base} 元 × ${mult} 倍（給付表${keyTxt}）`);
        if (ev.id !== 'hosp') return { amount: null, how: '日額型保障只在「住院」事故試算', conf, notes };
        const days = ev.days, wait = this.num(p.waiting_days, 0), perDay = this.num(p.per_day, 1);
        if (p.min_days != null && days < p.min_days) return res(0, `住院 ${days} 日，未達最低 ${p.min_days} 日`);
        const eff = Math.max(days - wait, 0), paid = p.max_days != null ? Math.min(eff, p.max_days) : eff, bits = [`住院 ${days} 日`];
        if (wait) bits.push(`免責 ${wait} 日`); if (p.max_days != null && eff > p.max_days) bits.push(`每次上限 ${p.max_days} 日`);
        return res(base * paid * perDay, `日額 ${base} 元 × ${paid} 日${perDay !== 1 ? ' × ' + perDay : ''}（${bits.join('，')}）${pay ? '' : '（預設，未含免責日與上限）'}`);
      }
      case 'reimb': {
        if (ev.amount == null) return { amount: null, how: '請輸入實際花費（實支實付）', conf, notes, needAmt: true };
        return res(ev.amount * rate, `實支實付：花費 ${this.fmt(ev.amount)} × ${rate}${p.max_amount == null ? '；⚠ 沒寫單次上限，只是不含上限的上界' : ''}`);
      }
      default: return { amount: null, how: '只標示「有此保障」，金額未知', conf, notes };
    }
  },
  simulate(policies, evIn) {
    const e = this.ev(evIn.id), ev = { ...evIn, id: e.id, anyCause: !!e.anyCause };
    const { list, r } = this.contribs(policies, e, ev.cause);
    const rows = list.map(c => ({ c, ...this.payout(c, ev) })), used = rows.filter(x => !x.skip);
    const sum = f => used.filter(x => x.amount != null && f(x)).reduce((a, x) => a + x.amount, 0);
    return { rows, e, r, total: sum(() => true), totalCfg: sum(x => x.conf === 'cfg'), totalDef: sum(x => x.conf === 'default'), unknown: used.filter(x => x.amount == null).length, skipped: rows.length - used.length };
  },
};

Object.assign(App, {
  cl: { ev: 'death', cause: 'disease', days: 5, key: '', amount: '' },
  insuredPolicies(inv) { const D = Store.data; return inv.insured.map(n => D.policies[n]).filter(Boolean); },


  /* 保單頁點開的明細：保險項目（主／附約）、險種、保障項目與金額、依據 */
  policyItems(p) {
    if (!Coverage.ok()) return '<p class="muted small">找不到商品保障資料</p>';
    const its = p.items || [], con = Coverage.contributions(p);
    if (!its.length) return '<p class="muted small">沒有保險項目資料</p>';
    return `<table class="dt"><thead><tr><th>保險項目</th><th>主／附</th><th>保額</th><th>險種</th><th>保障項目</th><th>依據</th></tr></thead><tbody>${its.map((it, i) => {
      const lk = Coverage.lookup(it.name), mine = con.filter(c => c.it === it), seen = new Set();
      const bens = mine.filter(c => { const k = c.code + '|' + c.b.code; if (seen.has(k)) return false; seen.add(k); return true; });
      return `<tr><td>${E(it.name)}</td><td><span class="tag${i ? ' warnt' : ''}">${Coverage.roleAt(p, i)}</span></td><td>${E(it.amount || '')}</td><td>${E(Coverage.kindOf(it.name))}</td>
        <td class="small">${bens.map(c => `${E(Coverage.label(c.code))}：${E(Coverage.basisTxt(c))}`).join('<br>') || '<span class="muted">無保障資料</span>'}</td><td>${Coverage.srcTag(lk.source)}</td></tr>`;
    }).join('')}</tbody></table><p class="small muted">${Coverage.inForce(p.status) ? '' : '此保單狀態為「' + E(p.status) + '」，不計入保障彙總。'}保障金額來自商品保障資料，官網特色／名稱推論／未建檔未經條款確認；細節以條款為準。</p>`;
  },

  /* 人頁「保障概覽」：保單 › 保險項目 › 險種 › 保障，加上保障彙總與理賠試算 */
  pCover(body, p, inv) {
    if (!Coverage.ok()) { body.innerHTML = '<p class="empty">找不到商品保障資料（assets/data/coverage.js）</p>'; return; }
    const pols = this.insuredPolicies(inv), r = Coverage.ofInsured(pols), cl = this.cl, e = Claim.ev(cl.ev);
    if (e.byCause && !cl.cause) cl.cause = 'disease';
    const keys = e.need.includes('key') ? Claim.keys(pols, e, cl.cause) : [];
    if (cl.key && !keys.includes(cl.key)) cl.key = '';
    const ev = { id: cl.ev, cause: e.byCause ? cl.cause : (cl.cause || ''), days: +cl.days || 0, key: cl.key, amount: cl.amount === '' ? null : +cl.amount };
    const sim = Claim.simulate(pols, ev);
    const chain = pols.map(o => {
      const on = Coverage.inForce(o.status), its = o.items || [];
      return `<tr class="grp${on ? '' : ' flag'}"><td colspan="5"><b>${E(o.no)}</b> <span class="muted small">要保人 ${E(this.nm(o.holder))}｜${E(o.status || '')}${on ? '' : '（不計入彙總與試算）'}｜始期 ${E(o.start || '')}｜${E(o.payMode || '')}</span></td></tr>`
        + (its.length ? its.map((it, i) => {
          const lk = Coverage.lookup(it.name), role = Coverage.roleAt(o, i);
          return `<tr><td class="ind">${E(it.name)}</td><td><span class="tag${role === '附約' ? ' warnt' : ''}">${role}</span></td><td class="small">${E(it.amount || '')}</td><td class="small">${E(Coverage.kindOf(it.name))}</td>
            <td class="small">${[...new Set(lk.benefits.map(b => Coverage.benLabel(b.code)))].map(E).join('、') || '<span class="muted">無保障資料</span>'} ${Coverage.srcTag(lk.source)}</td></tr>`;
        }).join('') : '<tr><td class="ind muted" colspan="5">沒有保險項目資料</td></tr>');
    }).join('');
    const codes = Coverage.codes().filter(c => r.cells[c[0]]);
    const causeSel = `<select id="clcause">${(e.byCause ? Claim.CAUSES : [['', '原因不限'], ...Claim.CAUSES]).map(([k, t]) => `<option value="${k}"${cl.cause === k ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
    const rows = sim.rows.map(x => `<tr${x.skip ? ' class="muted"' : ''}><td>${E(x.c.p.no)}<br><span class="small">${E(x.c.it.name)}（${Coverage.roleIt(x.c.p, x.c.it)}）</span></td><td class="small">${E(Coverage.basisTxt(x.c))}</td>
      <td>${x.skip ? '—' : x.amount == null ? '<span class="warnc">？</span>' : '<b>' + E(Claim.fmt(x.amount)) + '</b>'}</td><td class="small">${E(x.skip || x.how)}${x.notes.length ? '<br><span class="muted">' + E(x.notes.join('；')) + '</span>' : ''}</td><td>${x.conf === 'cfg' ? '依設定檔' : '預設算法'} ${Coverage.srcTag(x.c.src)}</td></tr>`).join('');
    body.innerHTML = `<div class="sectitle">保障概覽：${E(p.name)} 作為被保險人，${pols.length} 張保單（有效 ${r.active.length} 張）</div>
      <p class="small muted">保單 › 保險項目（主約／附約）› 險種 › 保障。主約／附約：第一個項目是主約、其餘是附約；險種與保障來自商品保障資料，標示來源：已確認＝依條款確認；官網特色／名稱推論／未建檔＝<b>未經條款確認</b>，以條款為準。</p>
      <div class="tablewrap"><table><thead><tr><th>保單／保險項目</th><th>主／附</th><th>保額</th><th>險種</th><th>保障項目</th></tr></thead><tbody>${chain || '<tr><td colspan="5" class="empty">沒有以此人為被保險人的保單</td></tr>'}</tbody></table></div>
      ${r.unknown.length ? `<div class="notice2 small">有 ${r.unknown.length} 個項目沒有保障資料（${E([...new Set(r.unknown.map(u => u.it.name))].join('、'))}），不在彙總與試算內。</div>` : ''}
      <div class="sectitle">保障彙總（有效保單）</div>
      <div class="tablewrap"><table><thead><tr><th>保障</th><th>合計</th><th>來自</th></tr></thead><tbody>${codes.map(c => { const x = r.cells[c[0]]; return `<tr><td>${E(c[1])}</td><td>${E(Coverage.cellText(x))}${x.inferred ? ' <span class="muted small">含名稱推論</span>' : ''}</td><td class="small">${E(x.list.map(i => i.p.no + '：' + i.it.name).join('；'))}</td></tr>`; }).join('') || '<tr><td colspan="3" class="empty">沒有可彙總的保障</td></tr>'}</tbody></table></div>
      <div class="sectitle">理賠試算（${E(p.name)}）</div>
      <div class="bar small"><label>事故 <select id="clev">${Claim.EVENTS.map(x => `<option value="${x.id}"${x.id === cl.ev ? ' selected' : ''}>${x.label}</option>`).join('')}</select></label>${e.byCause || e.anyCause ? causeSel : ''}
        ${e.need.includes('days') ? `<label>住院日數 <input id="cldays" type="number" min="0" value="${E(cl.days)}" style="width:70px"></label>` : ''}
        ${keys.length ? `<label>給付項目 <select id="clkey"><option value="">請選擇</option>${keys.map(k => `<option${k === cl.key ? ' selected' : ''}>${E(k)}</option>`).join('')}</select></label>` : ''}
        ${e.need.includes('amount') ? `<label>實際花費（元） <input id="clamt" type="number" min="0" value="${E(cl.amount)}" style="width:110px"></label>` : ''}</div>
      <div class="card batch"><b>試算合計：${sim.rows.some(x => x.amount != null && !x.skip) ? E(Claim.fmt(sim.total)) : '—'}</b> <span class="small muted">${sim.totalCfg && sim.totalDef ? `依設定檔 ${E(Claim.fmt(sim.totalCfg))}＋預設算法 ${E(Claim.fmt(sim.totalDef))}` : sim.totalDef ? '全部是預設算法（保額×100%、日額×天數）' : sim.totalCfg ? '全部依設定檔' : ''}${sim.unknown ? `｜另有 ${sim.unknown} 筆金額無法計算（？）` : ''}${sim.skipped ? `｜${sim.skipped} 筆不適用` : ''}</span></div>
      <div class="tablewrap"><table><thead><tr><th>保單／項目</th><th>保障</th><th>試算金額</th><th>算式與條件</th><th>依據</th></tr></thead><tbody>${rows || `<tr><td colspan="5" class="empty">有效保單中沒有「${E(Coverage.label(Claim.codeOf(e, cl.cause)))}」保障</td></tr>`}</tbody></table></div>
      <p class="small muted">試算只是依設定檔估算，<b>不是核保或理賠審核</b>；不處理累計上限、已領過的理賠、等待期與除外責任細節、多張保單比例分攤。實際給付以條款與公司審核為準。</p>`;
    const on = (id, f) => { const n = body.querySelector(id); if (n) n.onchange = () => { f(n.value); this.pBody(); }; };
    on('#clev', v => { cl.ev = v; cl.key = ''; cl.cause = Claim.ev(v).byCause ? (cl.cause || 'disease') : ''; });
    on('#clcause', v => cl.cause = v); on('#cldays', v => cl.days = v); on('#clkey', v => cl.key = v); on('#clamt', v => cl.amount = v);
  },

  /* 需求訊號：有效保單的保障項目中完全沒有某類（依商品保障資料，含名稱推論） */
  coverHints(p, inv) {
    if (!Coverage.ok()) return [];
    const r = Coverage.ofInsured(this.insuredPolicies(inv)); if (!r.active.length) return [];
    if (!r.active.some(o => (o.items || []).some(it => Coverage.lookup(it.name).source !== 'none'))) return [];
    const miss = [['住院醫療', ['hosp_disease', 'hosp_accident', 'hosp_cancer']], ['意外身故', ['death_accident']]].filter(([, cs]) => !cs.some(c => r.cells[c])).map(x => x[0]);
    return miss.length ? [{ title: `有效保單的保障中未見：${miss.join('、')}`, body: '可以順便跟客戶聊聊這方面的保障是否已有安排（可能在別家，或商品保障資料沒涵蓋）。', basis: '依據：商品保障資料（含名稱推論，未經條款確認）；僅供需求訊號，不代表保障不足' }] : [];
  },
});
