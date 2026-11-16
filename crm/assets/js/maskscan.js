/* 備註裡的遮罩身分證／生日 → 回填到「身分證遮罩」「生日遮罩」欄；另有「資料檢查」卡（身分證檢查碼、遮罩不完整、生日補值）。
   規則：
   - 載入資料後自動回填「確定的」：同一個人同一欄位只有一個候選，且前面沒有「妻、子、媽…」這類親屬稱謂（可能是家人的）；
     生日還要求前面有「生日／出生」字樣。其餘（多個候選、疑似、可能是家人的）留在掃描預覽，由你勾選。
   - 生日遮罩：年份看得出來（4 碼西元或 3 碼民國）就把「生日」欄填成該年月日，月日看不出來的用 1；
     因為是估計值，生日狀態會顯示「不完整（遮罩補值）」，並且不產生生日／加歲提醒；你自己改生日欄就視為已確認，遮罩註記清掉。
   - 只處理「還沒有完整值、也還沒填遮罩值」的人；備註原文不動；每筆都寫進改動記錄，可回復。 */
Object.assign(App, {
  mk: { rows: null },
  /* 要掃描的文字：備註＋「其他欄位」（extra，轉檔時帶不進正式欄位的都在這）＋其他連絡＋放錯格的生日。每項寫成「欄位：值」，這樣前面的關鍵字也看得到 */
  /* 要掃描的來源：人物資料裡「所有文字欄位」（備註、extra、其他連絡、生日欄放錯格、轉檔留下的任何欄位），
     巢狀的物件／陣列也展開（[名稱, 值] 成對的陣列寫成「名稱：值」，這樣前面的關鍵字也看得到）。姓名、地址、電話、座標、id 不掃。 */
  maskSources(p) {
    const out = [], SKIP = new Set(['id', 'name', 'addrs', 'phones', 'geo', 'idMask', 'birthMask', 'status', 'gender']);
    const walk = (v, path) => {
      if (v == null) return;
      if (typeof v === 'string' || typeof v === 'number') { const t = String(v).trim(); if (t) out.push({ src: path, text: t }); return; }
      if (Array.isArray(v)) {
        if (v.length === 2 && v.every(x => typeof x === 'string' || typeof x === 'number')) { out.push({ src: path, text: v[0] + '：' + v[1] }); return; }
        v.forEach((x, i) => walk(x, path + '[' + i + ']')); return;
      }
      if (typeof v === 'object') Object.entries(v).forEach(([k, x]) => {
        if (x != null && typeof x !== 'object' && !Array.isArray(x) && String(x).trim()) out.push({ src: path + '.' + k, text: (/[：:]/.test(k) ? '' : k + '：') + String(x).trim() });
        else walk(x, path + '.' + k);
      });
    };
    Object.entries(p).forEach(([k, v]) => {
      if (SKIP.has(k)) return;
      if (k === 'birth') { if (v && !Model.validDate(v)) out.push({ src: '生日欄', text: '生日：' + v }); return; }
      if (k === 'note') { if (v) out.push({ src: '備註', text: String(v) }); return; }
      if (k === 'others' && Array.isArray(v)) { v.forEach((x, i) => x && out.push({ src: '其他連絡[' + i + ']', text: String(x) })); return; }
      walk(v, k);
    });
    if (p.id && /[*＊]/.test(p.id)) out.push({ src: '人物代號', text: '身分證字號：' + p.id });   // 代號本身就是遮罩字串
    return out;
  },
  maskText(p) { return this.maskSources(p).map(x => x.text).join('\n'); },
  /* 診斷：這個人掃了哪些來源、找到什麼、為什麼沒套用（人頁底部「遮罩診斷」用） */
  maskDiagHtml(p) {
    const src = this.maskSources(p);
    const rows = src.map(x => { const r = Model.maskScan(x.text); return { ...x, r }; });
    const hit = rows.filter(x => x.r.items.length), idn = !p.idMask && Model.isTemp(p.id), bdn = !p.birth || !Model.validDate(p.birth);
    if (!hit.length && Model.idState(p) === '完整' && Model.birthState(p) === '完整') return '';
    const clip = t => E(t.length > 90 ? t.slice(0, 90) + '…' : t);
    return `<details class="mdiag"><summary class="small muted">遮罩診斷（沒有自動回填時，把這一段貼給開發者）</summary><div class="small">
      <div>目前：id＝${E(Model.isTemp(p.id) ? '(暫時代號)' : p.id.replace(/\d(?=\d{3})/g, '9'))}｜idMask＝${E(p.idMask || '空')}｜birth＝${E(p.birth || '空')}｜birthMask＝${E(p.birthMask || '空')}｜狀態：身分證 ${E(Model.idState(p))}／生日 ${E(Model.birthState(p))}</div>
      <div>掃描了 ${src.length} 個文字欄位，其中 ${hit.length} 個有遮罩候選${idn || bdn ? '' : '（本人欄位已齊全，不需回填）'}</div>
      ${hit.map(x => `<div>• ${E(x.src)}：「${clip(x.text)}」→ ${x.r.items.map(i => E(i.type + ' ' + i.v + (i.rel ? '（關係人）' : i.kw ? '' : '（沒有「生日／身分證」字樣）'))).join('、')}</div>`).join('') || '<div>沒有任何欄位含遮罩值樣式（例如 A123****89、81/04/**）。</div>'}
      ${hit.length ? '' : `<div class="muted">所有欄位名稱：${E(src.map(x => x.src).join('、') || '（沒有文字欄位）')}</div>`}</div></details>`;
  },
  maskScanRows() {
    const D = Store.data, out = [];
    Object.values(D.persons).forEach(p => {
      const text = this.maskText(p); if (!text) return;
      const s = Model.maskScan(text), nm = p.name || p.id;
      const idNeed = Model.isTemp(p.id) && !p.idMask && !(p.extra && p.extra['身分證原值']), bdNeed = (!p.birth || (!Model.validDate(p.birth) && Model.maskScan(p.birth).items.length)) && !p.birthMask;
      const ids = s.items.filter(i => i.type === 'id'), bs = s.items.filter(i => i.type === 'birth'), bm = bs.length ? bs : s.items.filter(i => i.type === 'maybe');
      const add = (field, label, list, ok) => list.forEach(it => out.push({
        id: p.id, name: nm, field, label, v: it.v, ctx: it.ctx, fill: field === 'birthMask' ? Model.birthFromMask(it.v) : '',
        on: list.length === 1 && ok(it),
        why: list.length > 1 ? '備註有多個候選' : it.rel ? '前面有親屬稱謂，可能是家人的' : it.type === 'maybe' ? '日期前沒有生日字樣，疑似' : (field === 'birthMask' && !it.kw) ? '前面沒有生日字樣' : '' }));
      const own = l => l.some(i => !i.rel) ? l.filter(i => !i.rel) : l;   // 有「本人」候選時，關係人的資料不列入（那是別人的）
      if (idNeed) add('idMask', '身分證', own(ids), it => !it.rel);
      if (bdNeed) add('birthMask', '生日', own(bm), it => it.type === 'birth' && it.kw && !it.rel);
    });
    return out;
  },
  /* 套用一筆：寫遮罩欄；生日若年份看得出來，同時把生日欄補成估計值 */
  maskApply(r, source) {
    let n = 0; const p = Store.data.persons[r.id]; if (!p) return 0;
    if (Store.set('persons', r.id, r.field, r.field === 'birthMask' ? Model.maskNorm(r.v) : r.v, source)) n++;
    if (r.field === 'birthMask' && (!p.birth || !Model.validDate(p.birth))) {   // 生日欄是空的，或放了無法解析的遮罩字串 → 換成估計值（原字串已存在遮罩欄）
      if (r.fill ? Store.set('persons', r.id, 'birth', r.fill, source) : (p.birth && Store.set('persons', r.id, 'birth', '', source))) n++;
    }
    return n;
  },
  /* 備註裡「公司系統遮罩資料：…」這一段（轉檔時寫的固定格式）：身分證 → 身分證遮罩欄；生日 → 生日遮罩欄（西元年-月-日，不詳的補 *），
     生日欄同時填估計值（不詳的月、日以 1 代）供年齡計算；處理完的這一段從備註移除（改動記錄可回復）。
     已有完整值且與遮罩相符 → 只移除備註；與現有值衝突 → 不動，留在備註。回傳處理的人數。 */
  maskSys(source = '遮罩自動回填') {
    let n = 0;
    Object.values(Store.data.persons).forEach(p => {
      if (!p.note || !/公司系統遮罩資料/.test(p.note)) return;
      let note = p.note, did = false;
      Model.sysMask(p.note).forEach(seg => {
        let idOk = !seg.id, bdOk = !seg.birth;
        if (seg.id) {
          if (!Model.isTemp(p.id)) idOk = Model.maskFits(seg.id, p.id);
          else if (!p.idMask || p.idMask === seg.id) { if (Store.set('persons', p.id, 'idMask', seg.id, source)) did = true; idOk = true; }
        }
        if (seg.birth) {
          if (p.birth && Model.validDate(p.birth) && !p.birthMask) bdOk = Model.maskFits(seg.birth, p.birth);
          else {
            const full = !seg.birth.includes('*'), fill = full ? seg.birth : Model.birthFromMask(seg.birth);   // 段落裡若寫了完整日期，就是確定的生日，不留遮罩
            if (Store.set('persons', p.id, 'birthMask', full ? '' : seg.birth, source)) did = true;
            if ((p.birth || '') !== fill && Store.set('persons', p.id, 'birth', fill, source)) did = true;
            bdOk = true;
          }
        }
        const keep = [...(idOk ? [] : ['身分證 ' + seg.id]), ...(bdOk ? [] : [seg.braw || '']), ...seg.rest].map(x => x.trim()).filter(Boolean);
        if (idOk && bdOk && !seg.rest.length) note = note.replace(seg.raw, '');
        else if (idOk || bdOk) note = note.replace(seg.raw, '公司系統遮罩資料：' + keep.join('；'));
      });
      note = note.split('\n').map(l => l.replace(/^[\s；;，,]+|[\s；;，,]+$/g, '')).filter(Boolean).join('\n');
      if (note !== p.note && Store.set('persons', p.id, 'note', note, source)) did = true;
      if (did) n++;
    });
    return n;
  },
  /* 載入後自動回填確定的；回傳 {n（人次）, left（還需人工確認的候選數）} */
  maskAuto() {
    if (!Store.data) return { n: 0, left: 0 };
    let n = 0, rows = [];
    Store.batch(() => { n += this.maskSys(); rows = this.maskScanRows(); rows.filter(r => r.on).forEach(r => { if (this.maskApply(r, '遮罩自動回填')) n++; }); });
    return { n, left: rows.filter(r => !r.on).length };
  },
  /* 資料檢查：數量與對應的篩選 */
  dataChecks() {
    const D = Store.data, c = {};
    Object.values(D.persons).forEach(p => {
      const i = Model.idState(p), b = Model.birthState(p);
      if (i !== '完整' && i !== '未填') c['id|' + i] = (c['id|' + i] || 0) + 1;
      if (b !== '完整' && b !== '未填') c['bd|' + b] = (c['bd|' + b] || 0) + 1;
    });
    return c;
  },
  maskCard() {
    const D = Store.data, ck = D ? this.dataChecks() : {};
    const R = { 'id|檢查碼錯誤': ['身分證檢查碼錯誤', 'idst', '檢查碼錯誤', '身分證不是有效的字號，請核對是否打錯'], 'id|格式錯誤': ['身分證格式錯誤', 'idst', '格式錯誤', '轉檔時原值不是 10 碼字號，原值在「其他資料」'], 'id|僅遮罩': ['身分證只有遮罩（不完整）', 'idst', '僅遮罩', '只有部分字號，無法當身分證用'],
      'bd|不完整（遮罩補值）': ['生日不完整（月或日以 1 代）', 'bst', '不完整（遮罩補值）', '年齡可能差幾個月，不產生生日提醒'], 'bd|僅遮罩': ['生日只有遮罩', 'bst', '僅遮罩', '年份看不出來，沒有填入生日'], 'bd|格式錯誤': ['生日格式錯誤', 'bst', '格式錯誤', '不是 YYYY-MM-DD 的有效日期'] };
    const rows = Object.entries(R).filter(([k]) => ck[k]).map(([k, [t, dim, val, tip]]) => `<tr><td>${t}</td><td><b>${ck[k]}</b> 人</td><td class="small muted">${tip}</td><td><button class="ghost sm" data-ck="${dim}|${val}">列出</button></td></tr>`).join('');
    return `<div class="card"><h2>資料檢查</h2>
      ${D ? (rows ? `<table class="rt"><tbody>${rows}</tbody></table>` : '<p class="small">身分證與生日沒有發現問題。</p>') : '<p class="muted small">尚未載入</p>'}
      <h3>備註裡的遮罩身分證／生日</h3>
      <p class="small muted">載入資料時，確定的會自動回填（見上面訊息）。這裡可重新掃描，並處理有多個候選、疑似或可能是家人的那些：勾選後套用到「身分證遮罩」「生日遮罩」欄；備註原文不動。</p>
      <div class="bar"><button id="mkscan"${D ? '' : ' disabled'}>掃描備註</button><span id="mksum" class="muted small"></span></div><div id="mkbox"></div></div>`;
  },
  bindMask() {
    document.querySelectorAll('[data-ck]').forEach(b => b.onclick = () => { const [dim, val] = b.dataset.ck.split('|'); this.gfClear(); this.gfSetCond('p', dim, [val], false); this.pv = 'person'; this.show('people', true); });
    const b = $('#mkscan'); if (!b) return;
    const sum = rows => $('#mksum').textContent = rows.length ? `找到 ${rows.length} 筆需要確認的候選，已勾 ${rows.filter(r => r.on).length} 筆` : '沒有需要處理的（備註沒有遮罩值，或都已自動回填、或這些人已經有值）';
    const draw = () => {
      const rows = this.mk.rows, box = $('#mkbox');
      if (!rows) { box.innerHTML = ''; return; }
      sum(rows);
      box.innerHTML = rows.length ? `<div class="tablewrap"><table class="rt"><thead><tr><th></th><th>人</th><th>欄位</th><th>備註片段</th><th>遮罩值</th><th>將填入</th><th>說明</th></tr></thead><tbody>${rows.slice(0, 300).map((r, i) => `<tr><td class="ck"><input type="checkbox" data-i="${i}"${r.on ? ' checked' : ''}></td><td data-l="人">${E(r.name)}</td><td data-l="欄位">${r.label}</td><td data-l="備註" class="small muted">…${E(r.ctx)}…</td><td data-l="遮罩值"><b>${E(r.v)}</b></td><td data-l="填入" class="small">${r.fill ? E(r.fill) + '（估計' + (/^\s*\d{2}\D/.test(r.v) ? '；2 碼年份視為民國' : '') + '）' : '—'}</td><td data-l="說明" class="small muted">${E(r.why)}</td></tr>`).join('')}</tbody></table></div>
        ${rows.length > 300 ? `<p class="small muted">只列前 300 筆（共 ${rows.length}）；套用後再掃一次可處理其餘。</p>` : ''}
        <div class="bar"><button id="mkall" class="ghost">全選</button><button id="mkno" class="ghost">全不選</button><button id="mkgo">套用勾選的</button></div>` : '';
      box.querySelectorAll('input[data-i]').forEach(c => c.onchange = () => { rows[+c.dataset.i].on = c.checked; sum(rows); });
      const all = v => () => { rows.slice(0, 300).forEach(r => { r.on = v; }); draw(); };
      const a = $('#mkall'); if (a) { a.onclick = all(true); $('#mkno').onclick = all(false); $('#mkgo').onclick = () => {
        const seen = new Set(); let n = 0;
        rows.filter(r => r.on).forEach(r => { const k = r.id + '|' + r.field; if (seen.has(k)) return; seen.add(k); n += this.maskApply(r, '遮罩掃描') ? 1 : 0; });   // 同一人同欄位勾了多個，只套第一個
        this.mk.rows = null; this.msg = `已套用 ${n} 筆`; this.dataPage();
      }; }
    };
    b.onclick = () => { this.mk.rows = this.maskScanRows(); draw(); };
    draw();
  },
});
