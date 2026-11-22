/* 這一批：保障概覽與關係提示（人頁）、表格（欄位彙整＋CSV）、關係 CSV 匯入（資料頁）、分派與轉出／收回（分派頁）。
 * 全部走 Store 寫入，所以都有改動記錄。轉出包含客戶個資：傳給他人前請確認公司規定（法遵尚未確認）。 */

const validDate = t => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t); if (!m) return false; const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]; };

Object.assign(App, {
  /* 以這個人為被保險人、仍有效的保單 */
  activeInsured(inv) { const D = Store.data; return inv.insured.map(n => D.policies[n]).filter(o => o && !STOPPED.test(o.status || '')); },

  /* ---------- 關係建立後的提示 ---------- */
  relHints(p, inv) {
    const D = Store.data, H = [], rels = Store.idx.rel[p.id] || [], act = this.activeInsured(inv), nm = id => this.nm(id);
    const basis = '依據：關係資料＋受益人欄位；內部作業慣例，未逐項核對規定';
    const uniq = arr => arr.filter((e, i) => arr.findIndex(x => x.other === e.other) === i);
    uniq(rels.filter(e => e.label === '配偶' && !e.end)).forEach(e => {
      const nos = act.filter(o => (o.beneficiaries || []).length && !o.beneficiaries.includes(e.other)).map(o => o.no);
      if (nos.length) H.push({ title: `配偶 ${nm(e.other)} 不在 ${nos.length} 張保單的受益人裡`, body: `保單 ${nos.slice(0, 5).join('、')}${nos.length > 5 ? ' 等' : ''}。受益人安排依客戶意願，不一定有問題；婚姻狀況變動後可以跟客戶確認。`, basis });
    });
    uniq(rels.filter(e => (e.label === '配偶' || e.label === '伴侶') && e.end && !rels.some(x => x.other === e.other && !x.end))).forEach(e => {
      const nos = act.filter(o => (o.beneficiaries || []).includes(e.other)).map(o => o.no);
      if (nos.length) H.push({ title: `與 ${nm(e.other)} 的關係已結束（${e.end}），仍是 ${nos.length} 張保單的受益人`, body: `保單 ${nos.slice(0, 5).join('、')}${nos.length > 5 ? ' 等' : ''}。建議跟客戶確認受益人是否要調整。`, basis });
    });
    return H;
  },

  /* ---------- 表格：欄位彙整 ---------- */
  tb: { unit: 'person', q: '', all: false, mask: true, n: 300, cols: new Set(['name', 'id', 'birth', 'age', 'city', 'nh', 'ni', 'nb', 'owners', 'pct']) },
  /* 畫面上看到完整資料（身分證、生日…）；下載 CSV 時（mode='csv'）才依「去識別化」遮罩 */
  TCOLS(mode = 'screen') {
    const ix = () => Store.idx, D = () => Store.data, mk = mode === 'csv' && this.tb.mask;
    const hide = (s, f) => mk ? f(s) : s, tail = s => s ? '*'.repeat(Math.max(0, s.length - 3)) + s.slice(-3) : '', head1 = s => s ? s.slice(0, 1) + '***' : '';
    const sp = p => Model.phonesSplit(p), roles = p => ix().roles[p.id] || { holder: [], insured: [], bene: [] };
    return [
      ['name', '姓名', p => p.name], ['id', '身分證', p => Model.isTemp(p.id) ? '(暫時 ID)' : hide(p.id, s => s.slice(0, 1) + '*****' + s.slice(-3))],
      ['birth', '生日', p => mk ? (p.birth || '').slice(0, 4) : (p.birthMask || p.birth)], ['age', '年齡', p => { const a = Model.age(p.birth); return a == null ? '' : a; }],
      ['gender', '性別', p => { const g = Model.genderOf(p); return g.v + (g.src === '身分證推定' ? '（推定）' : ''); }],
      ['mobile', '手機', p => hide(sp(p).mobiles[0] || '', tail)], ['home', '市話／其他', p => hide(sp(p).homes[0] || '', tail)], ['work', '公司電話', p => hide((p.workPhones || [])[0] || '', tail)],
      ['city', '區域', p => this.placeOf ? this.placeOf(p) : ''], ['addr', '地址', p => hide((p.addrs || [])[0] || '', s => (/^.{2,3}[市縣].{1,3}?[區鄉鎮市]/.exec(s) || [''])[0])],
      ['email', 'Email等', p => hide((p.others || []).join('；'), head1)],
      ['line', 'LINE', p => hide(p.line || '', head1)], ['wechat', 'WeChat', p => hide(p.wechat || '', head1)], ['fb', 'FB', p => hide(p.fb || '', head1)], ['ig', 'IG', p => hide(p.ig || '', head1)],
      ['occGrade', '職業等級', p => p.occGrade || ''], ['occDesc', '職業說明', p => p.occDesc || ''], ['circle', '生活圈', p => p.circle || ''], ['coord', '座標', p => Model.geoOk(p) ? (mk ? p.geo.lat.toFixed(2) + ',' + p.geo.lng.toFixed(2) : p.geo.lat + ',' + p.geo.lng) : ''], ['li', '里', p => (p.geo && p.geo.li) || ''], ['occupation', '職業', p => Model.jobsOf(p).map(j => j.occupation).filter(Boolean).join('；')], ['company', '公司', p => Model.jobsOf(p).map(j => j.company).filter(Boolean).join('；')], ['title', '職稱', p => Model.jobsOf(p).map(j => j.title).filter(Boolean).join('；')], ['jobDesc', '工作內容', p => Model.jobsOf(p).map(j => j.desc).filter(Boolean).join('；')],
      ['lastv', '上次拜訪', p => this.lvOf(p).date], ['lastvsrc', '上次拜訪依據', p => this.lvTip(this.lvOf(p))], ['nvisit', '拜訪次數（不含沒連絡到）', p => (p.visits || []).filter(Model.isReached).length], ['vres', '最近一次結果', p => { const a = Model.visitsOf(p); return a.length ? (Model.isReached(a[0]) ? '已連絡' : '沒連絡到') : ''; }],
      ['source', '來源', p => p.source || ''], ['custNo', '系統客戶編號', p => hide(p.custNo || '', tail)],
      ['fam', '家庭', p => (this.famsOf ? this.famsOf(p.id) : []).map(g => g.name).join('、')],
      ['nh', '要保人保單數', p => roles(p).holder.length], ['ni', '被保險人保單數', p => roles(p).insured.length], ['nb', '受益人保單數', p => roles(p).bene.length],
      ['owners', '負責業務', p => [...new Set(roles(p).holder.map(n => D().policies[n].owner || '(未填)'))].join('、')],
      ['nrel', '關係數', p => (ix().rel[p.id] || []).length], ['pct', '資料完整度%', p => Model.completeness(p).pct], ['status', '狀態', p => p.status],
    ];
  },
  tbRows() {
    const D = Store.data, ix = Store.idx, t = this.tb, kw = t.q.trim().toLowerCase(), gp = this.gfSet('person');   // 最上方的全域篩選
    return Object.values(D.persons).filter(p => {
      if (gp && !gp.has(p.id)) return false;
      const r = ix.roles[p.id];
      if (!t.all && !(r && r.holder.length)) return false;
      return !kw || this.pkw(p).includes(kw);
    }).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'zh-Hant'));
  },
  UNITS: [['person', '人'], ['visit', '拜訪記錄（每筆一列）'], ['policy', '保單'], ['item', '保險項目（主／附約、險種）'], ['cover', '被保險人保障彙總']],
  tablePage() {
    if (this.need()) return;
    const t = this.tb; if (!t.unit) t.unit = 'person';
    if (!t._pl) { t._pl = 1; this.tbPrefLoad(); }
    $('#main').innerHTML = `<div class="bar"><label class="small">單位 <select id="tunit">${this.UNITS.map(([k, n]) => `<option value="${k}"${t.unit === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <input id="tq" type="search" placeholder="搜尋 姓名／保單號碼／商品" value="${E(t.q)}">
      ${t.unit === 'person' ? `<label class="chk small"><input type="checkbox" id="tall"${t.all ? ' checked' : ''}>含非要保人</label>
      <label class="chk small"><input type="checkbox" id="tmask"${t.mask ? ' checked' : ''}>下載時去識別化（身分證、電話、地址、生日只留部分；畫面上仍顯示完整）</label>` : ''}
      <span id="tcount" class="muted small"></span><span class="grow"></span><button class="ghost sm" id="tcsv">下載 CSV</button></div>
      ${t.unit === 'person' ? `<div class="bar small"><span class="muted">欄位：</span>${this.TCOLS().map(([k, n]) => `<label class="chk"><input type="checkbox" data-tc="${k}"${t.cols.has(k) ? ' checked' : ''}>${n}</label>`).join('')}</div>` : `<p class="small muted">${t.unit === 'visit' ? '這個單位的匯出含姓名與拜訪內容，不含身分證、電話、地址、生日；拜訪內容可能有個資，請當成機密處理。' : '這個單位的匯出只含姓名與保單資料，不含身分證、電話、地址、生日。'}</p>`}
      <p class="small warnc">CSV 是<b>未加密</b>的純文字檔，含個資時請自行妥善保管、用完刪除；不要放到雲端或寄出（公司規定／法遵尚未確認）。</p>
      <div id="tbody" class="tablewrap"></div>`;
    $('#tunit').onchange = e => { t.unit = e.target.value; t.n = 300; this.tbPrefSave(); this.tablePage(); };
    $('#tq').oninput = e => { t.q = e.target.value; t.n = 300; this.tbBody(); };
    const al = $('#tall'); if (al) al.onchange = e => { t.all = e.target.checked; t.n = 300; this.tbPrefSave(); this.tbBody(); };
    const mk = $('#tmask'); if (mk) mk.onchange = e => { t.mask = e.target.checked; this.tbPrefSave(); };
    $('#main').querySelectorAll('[data-tc]').forEach(c => c.onchange = () => { if (c.checked) t.cols.add(c.dataset.tc); else t.cols.delete(c.dataset.tc); this.tbPrefSave(); this.tbBody(); });
    $('#tcsv').onclick = () => this.tbCsv();
    this.tbBody();
  },
  /* 目前單位的表頭與資料列（二維陣列），畫面與 CSV 共用 */
  tbData(mode = 'screen') {
    const D = Store.data, t = this.tb, kw = t.q.trim().toLowerCase(), nm = id => (D.persons[id] || {}).name || id || '';
    if (t.unit === 'person') { const cols = this.TCOLS(mode).filter(c => t.cols.has(c[0])); const pr = this.tbRows(); return { head: cols.map(c => c[1]), rows: pr.map(p => cols.map(c => c[2](p))), keys: pr.map(p => ({ p: p.id })) }; }
    if (t.unit === 'visit') {   // 每筆拜訪記錄一列，新的在上
      const gv = this.gfSet('person'), rows = [], ks = [];
      Object.values(D.persons).forEach(p => { if (gv && !gv.has(p.id)) return; Model.visitsOf(p).forEach(v => { if (!kw || [p.name, v.type, v.note].join(' ').toLowerCase().includes(kw)) { rows.push([p.name, v.ts, v.type || '', Model.isReached(v) ? '已連絡' : '沒連絡到', v.place || '', v.note || '']); ks.push({ p: p.id, lens: 'visit' }); } }); });
      const ord = rows.map((_, i) => i).sort((a, b) => rows[b][1].localeCompare(rows[a][1]));
      return { head: ['姓名', '時間', '方式', '結果', '地點', '內容'], rows: ord.map(i => rows[i]), keys: ord.map(i => ks[i]) };
    }
    const gl = this.gfSet('policy'), gp = this.gfSet('person');
    const pols = Object.values(D.policies).filter(p => (!gl || gl.has(p.no)) && (!kw || [p.no, nm(p.holder), nm(p.insured), p.dealer, p.owner, ...(p.items || []).map(i => i.name)].join(' ').toLowerCase().includes(kw))).sort((a, b) => a.no.localeCompare(b.no));
    if (t.unit === 'policy') {
      return { head: ['保單號碼', '要保人', '被保險人', '受益人', '狀態', '始期', '繳別', '主約', '附約', '險種', '成交業務', '負責業務'], rows: pols.map(p => {
        const its = p.items || [];
        return [p.no, nm(p.holder), nm(p.insured), (p.beneficiaries || []).map(nm).join('、'), p.status, p.start, p.payMode,
          its.slice(0, 1).map(i => i.name).join('；'), its.slice(1).map(i => i.name).join('；'),
          [...new Set(its.map(i => Coverage.kindOf(i.name)))].join('、'), p.dealer, p.owner];
      }), keys: pols.map(p => ({ n: p.no })) };
    }
    if (t.unit === 'item') {
      const rows = [], ks = []; pols.forEach(p => (p.items || []).forEach((i, k) => { ks.push({ n: p.no }); const lk = Coverage.lookup(i.name); rows.push([p.no, nm(p.holder), nm(p.insured), p.status, k + 1, i.name, Coverage.roleAt(p, k), i.amount || '', Coverage.kindOf(i.name), [...new Set(lk.benefits.map(b => Coverage.benLabel(b.code)))].join('、'), Coverage.SRC_TXT[lk.source]]); }));
      return { head: ['保單號碼', '要保人', '被保險人', '狀態', '項目序', '保險名稱', '主／附約', '保額', '險種', '保障項目', '依據'], rows, keys: ks };
    }
    // cover：每位被保險人一列，各保障項目的合計（只算有效保單）
    const by = {}; Object.values(D.policies).forEach(p => { if (p.insured && (!gl || gl.has(p.no)) && (!gp || gp.has(p.insured))) (by[p.insured] || (by[p.insured] = [])).push(p); });
    const list = Object.keys(by).map(id => ({ id, name: nm(id), r: Coverage.ofInsured(by[id]), n: by[id].length })).filter(x => !kw || x.name.toLowerCase().includes(kw)).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
    const used = Coverage.codes().filter(c => list.some(x => x.r.cells[c[0]]));
    return { head: ['被保險人', '保單數', '有效保單數', '無保障資料的項目數', ...used.map(c => c[1])], rows: list.map(x => [x.name, x.n, x.r.active.length, x.r.unknown.length, ...used.map(c => Coverage.cellText(x.r.cells[c[0]]))]), keys: list.map(x => ({ p: x.id })) };
  },
  tbBody() {
    const t = this.tb, d = this.tbData();
    $('#tcount').textContent = `${d.rows.length.toLocaleString()} 列${this.gfActive() ? '（已套用最上方的篩選）' : ''}`;
    $('#tbody').innerHTML = `<table><thead><tr>${d.head.map(h => `<th>${E(h)}</th>`).join('')}</tr></thead><tbody>${d.rows.slice(0, t.n).map((r, i) => `<tr${d.keys && d.keys[i] ? ` class="clk" data-rk="${i}" title="點一下開啟明細"` : ''}>${r.map(v => `<td>${E(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>${d.rows.length > t.n ? '<button id="tmore">顯示更多</button>' : ''}`;
    const ord = [...new Set((d.keys || []).map(k => k.n).filter(Boolean))];   // 點一列：人＝開人頁（拜訪記錄單位直接到拜訪記錄）；保單＝開保單小窗，上一張／下一張照表上的順序
    $('#tbody').querySelectorAll('tr[data-rk]').forEach(tr => tr.onclick = () => { const k = d.keys[+tr.dataset.rk]; if (!k) return; if (k.n) this.polModal(k.n, ord); else if (k.p) this.tkGo(k.p, k.lens); });
    const m = $('#tmore'); if (m) m.onclick = () => { t.n += 300; this.tbBody(); };
  },
  tbCsv() {
    const t = this.tb, d = this.tbData('csv');
    const cell = v => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };   // 開頭是 = + - @ 的字加 ' 避免試算表當公式
    const csv = '\ufeff' + [d.head.map(cell).join(','), ...d.rows.map(r => r.map(cell).join(','))].join('\r\n') + '\r\n';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const un = { person: '客戶表', policy: '保單表', item: '保險項目表', cover: '被保險人保障彙總', visit: '拜訪記錄' }[t.unit];
    a.download = `${un}_${Store.now().slice(0, 10)}.csv`; a.click();
    $('#tcount').textContent = `${d.rows.length.toLocaleString()} 列（已下載 CSV${t.unit === 'person' ? (t.mask ? '，已遮罩' : '，未遮罩') : ''}）`;
    return d.rows.length;
  },

  /* ---------- 資料頁：關係 CSV 匯入 ---------- */
  RSYN: { 兒子: '子女', 女兒: '子女', 父親: '父母', 母親: '父母', 丈夫: '配偶', 妻子: '配偶' },
  csvRows(text) {
    const rows = []; let row = [], cur = '', q = false;
    const t = text.replace(/^﻿/, '');
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === ',' || c === '\t') { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); if (row.some(x => x.trim())) rows.push(row.map(x => x.trim())); row = []; cur = ''; }
      else cur += c;
    }
    row.push(cur); if (row.some(x => x.trim())) rows.push(row.map(x => x.trim()));
    return rows;
  },
  /* 解析並核對，不寫入；回傳 {ok:[...], bad:[{line,why}], make:Set(新建名字)} */
  relParse(text, create) {
    const D = Store.data, rows = this.csvRows(text), ok = [], bad = [], make = new Set();
    const norm = t => this.RSYN[t] || t;
    rows.forEach((r, i) => {
      const [A, T, B, S, N] = r, type = norm(T || '');
      if (i === 0 && !Model.INVERSE[type]) return;                 // 第一列是標題
      if (!A || !B) return bad.push({ line: i + 1, why: '缺 A 或 B' });
      if (!Model.INVERSE[type]) return bad.push({ line: i + 1, why: `關係「${T}」不在清單內` });
      if (S && !validDate(S)) return bad.push({ line: i + 1, why: '起日格式要 YYYY-MM-DD' });
      const res = x => { const f = this.findPerson(x); if (f.id) return f.id; if (f.many) return { err: `「${x}」有多位同名，請改用身分證` }; if (create) { make.add(x); return { name: x }; } return { err: `找不到「${x}」` }; };
      const a = res(A), b = res(B);
      if (a.err || b.err) return bad.push({ line: i + 1, why: a.err || b.err });
      ok.push({ a, type, b, start: S || '', note: N || '' });
    });
    return { ok, bad, make };
  },
  relImportCard() {
    return `<div class="card"><h2>匯入人與人的關係（CSV）</h2>
      <p class="small muted">每列：<code>A,關係,B,起日,備註</code>（起日、備註可空）。意思是「<b>B 是 A 的 關係</b>」，例如 <code>王大明,子女,王小明</code> ＝ 王小明是王大明的子女。A、B 可填身分證或姓名（同名多人請用身分證）。關係種類：${Object.keys(Model.INVERSE).join('、')}（另接受 兒子、女兒→子女；父親、母親→父母；丈夫、妻子→配偶）。第一列若是標題會自動略過。</p>
      <div class="bar small"><input type="file" id="rfile" accept=".csv,.txt"><label class="chk"><input type="checkbox" id="rmake">找不到的人建立為「尚未建檔」的人</label></div>
      <textarea id="rtext" rows="4" placeholder="也可以直接貼上" style="width:100%"></textarea>
      <div class="bar small"><button class="ghost" id="rcheck">先檢查</button><button id="rgo" disabled>匯入</button><span id="rres" class="small"></span></div></div>`;
  },
  bindRelImport() {
    if (!$('#rtext')) return;
    let cur = null;
    const check = () => {
      if (!Store.data) return $('#rres').textContent = '尚未載入資料';
      cur = this.relParse($('#rtext').value, $('#rmake').checked);
      const bad = cur.bad.slice(0, 5).map(b => `第 ${b.line} 列：${b.why}`).join('；');
      $('#rres').textContent = `可匯入 ${cur.ok.length} 筆；有問題 ${cur.bad.length} 筆${cur.make.size ? `；將新建 ${cur.make.size} 位人` : ''}${bad ? '（' + bad + (cur.bad.length > 5 ? '…' : '') + '）' : ''}`;
      $('#rgo').disabled = !cur.ok.length;
    };
    $('#rfile').onchange = async e => { const f = e.target.files[0]; if (f) { $('#rtext').value = await f.text(); check(); } };
    $('#rcheck').onclick = check;
    $('#rgo').onclick = () => {
      if (!cur || !cur.ok.length) return;
      const r = Store.addRelations(cur.ok); this.msg = `已匯入 ${r.added} 筆關係（重複略過 ${r.dup}${r.made ? `，新建 ${r.made} 位人` : ''}）；有問題的 ${cur.bad.length} 筆未匯入。每筆都有記錄、可回復。`;
      this.render();
    };
  },

  /* ---------- 分派（D）與轉出／收回（M） ---------- */
  as: { owner: null, q: '', n: 300, sel: new Set(), pend: null, msg: '', tmsg: '', pack: null },
  ownerStats() {
    const m = {}; Object.values(Store.data.policies).forEach(p => { const o = m[p.owner || ''] || (m[p.owner || ''] = { n: 0, h: new Set() }); o.n++; o.h.add(p.holder); });
    return m;
  },
  assign() {
    if (this.need()) return;
    const A = this.as, st = this.ownerStats(), keys = Object.keys(st).sort((a, b) => st[b].n - st[a].n);
    if (A.owner == null || !(A.owner in st)) A.owner = keys[0] == null ? '' : keys[0];
    $('#main').innerHTML = `<div class="p360"><aside><div class="muted small">負責業務（分派單位＝保單；空白視為管理者）</div>
        <div id="olist" class="list">${keys.map(k => `<div class="row${k === A.owner ? ' on' : ''}" data-o="${E(k)}"><b>${E(k || '未填（管理者）')}</b><span class="pct">${st[k].n} 張／${st[k].h.size} 人</span></div>`).join('') || '<p class="empty">沒有保單</p>'}</div></aside>
      <section><div class="card batch"><div class="bar small"><input id="aq" type="search" placeholder="搜尋 保單號碼／要保人／商品" value="${E(A.q)}"><span id="acount" class="muted"></span></div><div id="abar"></div></div>
        <div id="atable" class="tablewrap"></div>
        <div class="card"><h2>轉出給別人</h2><div id="aout"></div></div>
        <div class="card"><h2>收回／合併</h2><div id="ain"></div></div></section></div>`;
    $('#olist').querySelectorAll('[data-o]').forEach(r => r.onclick = () => { A.owner = r.dataset.o; A.sel.clear(); A.pend = null; this.assign(); });
    $('#aq').oninput = e => { A.q = e.target.value; A.n = 300; A.pend = null; this.asBody(); };
    this.asBody(); this.asOut(); this.asIn();
  },
  asList() {
    const D = Store.data, A = this.as, kw = A.q.trim().toLowerCase(), nm = id => (D.persons[id] || {}).name || id || '';
    return Object.values(D.policies).filter(p => (p.owner || '') === A.owner && (!kw || [p.no, nm(p.holder), nm(p.insured), ...(p.items || []).map(i => i.name)].join(' ').toLowerCase().includes(kw)));
  },
  asBody() {
    if (!$('#atable')) return;
    const D = Store.data, A = this.as, arr = this.asList(), nm = id => (D.persons[id] || {}).name || id || '';
    $('#acount').textContent = `${arr.length} 張`;
    const owners = [...new Set(Object.values(D.policies).map(p => p.owner).filter(Boolean))];
    $('#abar').innerHTML = `<div class="bar small">已勾選 <b>${A.sel.size}</b> 張<button class="ghost sm" id="apick">勾選目前清單全部</button><button class="ghost sm" id="aclr">清除</button>
        　轉給 <input id="ato" list="aowners" placeholder="負責業務姓名（留空＝改回管理者）" size="22"><datalist id="aowners">${owners.map(o => `<option value="${E(o)}">`).join('')}</datalist>
        <button id="aset"${A.sel.size ? '' : ' disabled'}>分派已勾選</button></div>
      ${A.pend ? `<div class="bar small warnc">將把 <b>${A.pend.nos.length}</b> 張保單的負責業務改為「${E(A.pend.to) || '（管理者）'}」；每張都有記錄、可回復。<button id="aok">確定</button><button class="ghost" id="ano">取消</button></div>` : ''}<div class="small muted">${E(A.msg)}</div>`;
    $('#atable').innerHTML = `<table><thead><tr><th></th><th>保單</th><th>要保人</th><th>被保險人</th><th>狀態</th><th>成交業務</th><th>明細</th></tr></thead><tbody>${arr.slice(0, A.n).map(p =>
      `<tr><td><input type="checkbox" data-s="${E(p.no)}"${A.sel.has(p.no) ? ' checked' : ''}></td><td><a href="#" data-pn="${E(p.no)}">${E(p.no)}</a></td><td>${E(nm(p.holder))}</td><td>${p.insured === p.holder ? '<span class="muted">同要保人</span>' : E(nm(p.insured))}</td><td>${E(p.status)}</td><td>${E(p.dealer || '')}</td><td class="small">${E((p.items || []).map(i => i.name).join('；'))}</td></tr>`).join('')}</tbody></table>${arr.length > A.n ? '<button id="amore">顯示更多</button>' : ''}`;
    $('#atable').querySelectorAll('[data-pn]').forEach(a => a.onclick = e => { e.preventDefault(); this.polModal(a.dataset.pn, arr.map(x => x.no)); });
    $('#atable').querySelectorAll('[data-s]').forEach(c => c.onchange = () => { if (c.checked) A.sel.add(c.dataset.s); else A.sel.delete(c.dataset.s); this.asBody(); });
    $('#apick').onclick = () => { arr.forEach(p => A.sel.add(p.no)); this.asBody(); };
    $('#aclr').onclick = () => { A.sel.clear(); A.pend = null; this.asBody(); };
    $('#aset').onclick = () => { A.msg = ''; A.pend = { nos: [...A.sel].filter(n => D.policies[n]), to: $('#ato').value.trim() }; this.asBody(); };
    if (A.pend) {
      $('#ano').onclick = () => { A.pend = null; this.asBody(); };
      $('#aok').onclick = () => { const n = Store.setMany('policies', A.pend.nos, 'owner', A.pend.to, '分派'); A.msg = `已分派 ${n} 張`; A.pend = null; A.sel.clear(); this.assign(); };
    }
    const m = $('#amore'); if (m) m.onclick = () => { A.n += 300; this.asBody(); };
  },

  /* 轉出包：被勾選（沒勾就是目前清單全部）的保單＋相關的人、這些人之間的關係、掛在這些人／保單上的排程；不含改動記錄。 */
  buildPack(nos, to) {
    const D = Store.data, P = { v: 1, persons: {}, policies: {}, relations: {}, groups: {}, tasks: {}, places: JSON.parse(JSON.stringify(D.places || {})), log: [] }, ids = new Set(), set = new Set(nos);
    nos.forEach(n => { const o = D.policies[n]; if (!o) return; P.policies[n] = JSON.parse(JSON.stringify(o)); if (to) P.policies[n].owner = to; [o.holder, o.insured, ...(o.beneficiaries || [])].forEach(x => x && ids.add(x)); });
    ids.forEach(id => { if (D.persons[id]) P.persons[id] = JSON.parse(JSON.stringify(D.persons[id])); });
    Object.values(D.relations).forEach(r => { if (ids.has(r.a) && ids.has(r.b)) P.relations[r.id] = { ...r }; });
    Object.values(D.tasks).forEach(t => { if (t.on && ((t.on.type === 'person' && ids.has(t.on.id)) || (t.on.type === 'policy' && set.has(t.on.id)))) P.tasks[t.id] = JSON.parse(JSON.stringify(t)); });
    P.pack = { from: Store.who, at: Store.now(), policies: nos.length };
    return P;
  },
  asOut() {
    const A = this.as;
    $('#aout').innerHTML = `<p class="small muted">把勾選的保單（沒勾＝目前清單全部）連同相關的人、關係、排程，包成另一個<b>加密檔</b>給對方；不含改動記錄。這個檔含客戶個資，<b>傳給他人前請確認公司規定（法遵尚未確認）</b>，密碼請另外告知，不要和檔案放在一起。</p>
      <div class="bar small"><input id="opw" type="password" placeholder="轉出包密碼（8 字以上）" autocomplete="off"><input id="opw2" type="password" placeholder="再輸入一次" autocomplete="off">
      <input id="oto" placeholder="轉給誰（選填：填了會把這些保單的負責業務改成此名）" size="30"><button id="oexp">產生轉出包</button></div><div id="omsg" class="small warnc">${E(A.tmsg)}</div>`;
    $('#oexp').onclick = async () => {
      const say = t => { A.tmsg = t; $('#omsg').textContent = t; }, pw = $('#opw').value;
      if (pw.length < 8) return say('密碼至少 8 個字'); if (pw !== $('#opw2').value) return say('兩次密碼不一樣');
      const nos = A.sel.size ? [...A.sel].filter(n => Store.data.policies[n]) : this.asList().map(p => p.no);
      if (!nos.length) return say('沒有可轉出的保單');
      const to = $('#oto').value.trim(), pack = this.buildPack(nos, to);
      if (to) pack.pack.to = to;
      const buf = await Vault.seal(pack, pw);
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf])); a.download = `轉出包_${(to || '未指定')}_${Store.now().slice(0, 10)}.crmv`; a.click();
      if (to) Store.setMany('policies', nos, 'owner', to, '轉出');
      say(`已產生轉出包：${nos.length} 張保單、${Object.keys(pack.persons).length} 人${to ? `；本機這些保單的負責業務已改為「${to}」` : ''}。請先確認對方能開啟，再處理這份檔。`);
    };
  },

  /* 收回：讀入對方回傳的轉出包，核對後合併。保單以保單號碼對應；人以 id 對應（不覆蓋我方已有的值，只補空白欄位與新增電話／地址）。 */
  mergePack(P, apply) {
    const D = Store.data, R = { newPol: 0, chgPol: 0, chgFields: 0, newPer: 0, fillPer: 0, conflict: 0, newRel: 0, newTask: 0, newPlace: 0 };
    const log = (obj, f, o, n) => { if (apply) Store._log(obj, f, o, n, '收回'); };
    const PF = ['holder', 'insured', 'beneficiaries', 'status', 'start', 'payMode', 'items', 'dealer', 'owner'];
    Object.values(P.policies || {}).forEach(np => {
      const cur = D.policies[np.no];
      if (!cur) { R.newPol++; if (apply) { D.policies[np.no] = np; Store._log('policies/' + np.no, '(新增)', '', np.no, '收回'); } return; }
      let ch = false;
      PF.forEach(f => { if (!Store.same(cur[f], np[f])) { ch = true; R.chgFields++; log('policies/' + np.no, f, cur[f], np[f]); if (apply) cur[f] = np[f]; } });
      if (ch) R.chgPol++;
    });
    Object.values(P.persons || {}).forEach(np => {
      const cur = D.persons[np.id];
      if (!cur) { R.newPer++; if (apply) { D.persons[np.id] = np; Store._log('persons/' + np.id, '(新增)', '', np.name, '收回'); } return; }
      let ch = false;
      ['name', 'birth', 'gender', 'note', ...Model.PKEYS].forEach(f => { if (np[f] && !cur[f]) { ch = true; log('persons/' + np.id, f, cur[f], np[f]); if (apply) cur[f] = np[f]; } else if (np[f] && cur[f] && np[f] !== cur[f]) R.conflict++; });
      if (np.geo && !cur.geo) { ch = true; log('persons/' + np.id, 'geo', cur.geo, np.geo); if (apply) cur.geo = np.geo; }
      if ((np.visits || []).length) { const cur0 = cur.visits || [], add = np.visits.filter(v => !cur0.some(c => c.ts === v.ts && c.type === v.type && c.note === v.note)); if (add.length) { ch = true; const used = Object.fromEntries(cur0.map(c => [c.id, 1])), nv = [...cur0]; add.forEach(v => { const id = used[v.id] ? Model.nextId(used, 'V') : v.id; used[id] = 1; nv.push({ ...v, id }); }); nv.sort((a, b) => b.ts.localeCompare(a.ts)); log('persons/' + np.id, 'visits', cur0, nv); if (apply) cur.visits = nv; } }
      if ((np.diseases || []).length) { const cur0 = cur.diseases || [], add = np.diseases.filter(x => !cur0.some(c => c.d === x.d)); if (add.length) { ch = true; const nv = [...cur0, ...add]; log('persons/' + np.id, 'diseases', cur0, nv); if (apply) cur.diseases = nv; } }
      if ((np.claims || []).length) { const cur0 = cur.claims || [], add = np.claims.filter(x => !cur0.some(c => c.ts === x.ts && c.reason === x.reason && c.ev === x.ev)); if (add.length) { ch = true; const used = Object.fromEntries(cur0.map(c => [c.id, 1])), nv = [...cur0]; add.forEach(x => { const id = used[x.id] ? Model.nextId(used, 'C') : x.id; used[id] = 1; nv.push({ ...x, id }); }); nv.sort((a, b) => b.ts.localeCompare(a.ts)); log('persons/' + np.id, 'claims', cur0, nv); if (apply) cur.claims = nv; } }
      if (np.svc) { const cs = cur.svc || {}, key = { ins: x => x.co, pc: x => [x.co, x.kind, x.sub, x.exp].join('|'), re: x => x.brand, buy: x => x.ts + '|' + x.need, need: x => x.ts + '|' + x.need, ref: x => x.ts + '|' + x.who }, pre = { ins: 'I', pc: 'P', re: 'R', buy: 'B', need: 'N', ref: 'F' }; let sc = false; const ns = {}; ['ins', 'pc', 're', 'buy', 'need', 'ref'].forEach(g => { ns[g] = [...(cs[g] || [])]; }); ['ins', 'pc', 're', 'buy', 'need', 'ref'].forEach(g => (np.svc[g] || []).forEach(x => { if (!ns[g].some(c => key[g](c) === key[g](x))) { const used = Object.fromEntries(ns[g].map(c => [c.id, 1])); ns[g].push({ ...x, id: used[x.id] ? Model.nextId(used, pre[g]) : x.id }); sc = true; } })); if (sc) { ch = true; log('persons/' + np.id, 'svc', cs, ns); if (apply) cur.svc = ns; } }
      if ((np.jobs || []).length) { const cur0 = cur.jobs || [], add = np.jobs.filter(j => !cur0.some(c => Store.same(c, j))); if (add.length) { ch = true; const nv = [...cur0, ...add]; log('persons/' + np.id, 'jobs', cur0, nv); if (apply) cur.jobs = nv; } }
      ['phones', 'addrs', 'others'].forEach(f => { const add = (np[f] || []).filter(x => !(cur[f] || []).includes(x)); if (add.length) { ch = true; const nv = [...(cur[f] || []), ...add]; log('persons/' + np.id, f, cur[f], nv); if (apply) cur[f] = nv; } });
      if (ch) R.fillPer++;
    });
    const seen = new Set(Object.values(D.relations).map(r => [r.a, r.type, r.b, r.start].join('|')));
    Object.values(P.relations || {}).forEach(r => {
      const inv = Model.INVERSE[r.type]; if (!inv || !D.persons[r.a] && !(P.persons || {})[r.a] || !D.persons[r.b] && !(P.persons || {})[r.b]) return;
      if (seen.has([r.a, r.type, r.b, r.start].join('|')) || seen.has([r.b, inv, r.a, r.start].join('|'))) return;
      seen.add([r.a, r.type, r.b, r.start].join('|')); R.newRel++;
      if (apply) { const id = Model.nextId(D.relations, 'R'); D.relations[id] = { ...r, id }; Store._log('relations/' + id, '(新增)', '', D.relations[id], '收回'); }
    });
    const tk = new Set(Object.values(D.tasks).map(t => [t.on && t.on.type, t.on && t.on.id, t.title, t.due].join('|')));
    Object.values(P.tasks || {}).forEach(t => {
      const k = [t.on && t.on.type, t.on && t.on.id, t.title, t.due].join('|'); if (tk.has(k)) return; tk.add(k); R.newTask++;
      if (apply) { const id = Model.nextId(D.tasks, 'K'); D.tasks[id] = { ...t, id }; Store._log('tasks/' + id, '(新增)', '', D.tasks[id], '收回'); }
    });
    const pn = new Set(Object.values(D.places || {}).map(x => x.name));   // 地點簿：依名稱合併，同名的保留我方
    Object.values(P.places || {}).forEach(x => {
      if (!x || !x.name || pn.has(x.name)) return; pn.add(x.name); R.newPlace++;
      if (apply) { if (!D.places) D.places = {}; const id = Model.nextId(D.places, 'L'); D.places[id] = { id, name: x.name, addr: x.addr || '', url: x.url || '', note: x.note || '' }; Store._log('places/' + id, '(新增)', '', D.places[id], '收回'); }
    });
    if (apply) { Store.reindex(); Store.dirty = true; Store.emit('load'); }
    return R;
  },
  asIn() {
    const A = this.as, show = R => `新增保單 ${R.newPol}；有異動的保單 ${R.chgPol}（${R.chgFields} 個欄位）；新增人 ${R.newPer}；補充既有的人 ${R.fillPer}（衝突 ${R.conflict} 個欄位，保留我方）；新增關係 ${R.newRel}；新增排程 ${R.newTask}；新增常用地點 ${R.newPlace || 0}`;
    $('#ain').innerHTML = `<p class="small muted">讀入對方回傳的加密檔，先看會改什麼，確定後才合併。保單以保單號碼對應：包內的值會<b>覆蓋</b>我方同號保單的對應欄位；人只補空白欄位、不覆蓋我方已有的值。合併的每項改動都有記錄（來源「收回」）；新增的保單與人不能一鍵回復。</p>
      <div class="bar small"><input type="file" id="ifile" accept=".crmv"><input type="password" id="ipw" placeholder="轉出包密碼" autocomplete="off"><button id="ichk">先看會改什麼</button><button id="igo" disabled>確定合併</button></div><div id="imsg" class="small">${E(A.imsg || '')}</div>`;
    const say = t => { A.imsg = t; $('#imsg').textContent = t; };
    $('#ichk').onclick = async () => {
      const f = $('#ifile').files[0]; if (!f) return say('請先選擇檔案');
      try { A.pack = await Vault.open(await f.arrayBuffer(), $('#ipw').value); } catch (e) { A.pack = null; $('#igo').disabled = true; return say(e.message); }
      if (!A.pack || A.pack.v !== 1) return say('不是有效的轉出包');
      const R = this.mergePack(A.pack, false); say(`預覽（尚未寫入）：${show(R)}`); $('#igo').disabled = false;
    };
    $('#igo').onclick = () => { if (!A.pack) return; const R = this.mergePack(A.pack, true); A.pack = null; A.imsg = `已合併：${show(R)}`; this.assign(); };
  },
});
