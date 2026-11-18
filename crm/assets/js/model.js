/* 資料模型 v1（領域無關的底層 + 保險用的欄位）
 *   persons : { id: {id, name, birth, gender, phones[], addrs[], others[], note, status, extra{},
 *              source, custNo, occGrade, occDesc, jobs[{occupation, company, title, desc}], line, wechat, fb, ig, idMask, birthMask} }
 *     idMask／birthMask：只有「遮罩過」的身分證／生日（例如 A12 加星號再接 789，或 1980 年某月某日被星號遮住），常從備註裡整理出來；真正的身分證是人的 id、生日是 birth。
 *     職業等級（occGrade）是被保險人的核保資料，一個人一個；職業說明 jobs 可以有多筆（例如本業與兼職）。
 *     workPhones[] 是公司電話（另外一欄，不混進 phones）。
 *     phones 是全部號碼；手機／市話由號碼格式判斷（不另存）。性別沒填時依身分證第 2 碼推定（只顯示，不存）。
 *   policies: { 保單號碼: {no, holder, insured, beneficiaries[], status, start, payMode, items[{name,amount}], dealer, owner, extra{}} }
 *   relations: []   預留（人與人的關係），這一版不使用
 *   log: []         改動記錄，跟著加密檔走；日後分包給組員時不放進去
 * 人的 id＝身分證字號；沒有身分證的人用暫時 id（T1、T2…）。同名同生日只提示「可能重複」，不自動合併。 */
const Model = (() => {
  const REAL_ID = /^[A-Z][A-D0-9]\d{8}$/;
  const FIELDS = ['身分證', '生日', '電話', '地址'];

  const isTemp = id => !REAL_ID.test(id);
  const PKEYS = ['source', 'custNo', 'occGrade', 'occDesc', 'circle', 'line', 'wechat', 'fb', 'ig', 'idMask', 'birthMask'];
  const newPerson = (id, name, o = {}) => ({ id, name, birth: '', gender: '', phones: [], workPhones: [], addrs: [], others: [], note: '', status: '', extra: {},
    source: '', custNo: '', occGrade: '', occDesc: '', circle: '', geo: null, addrInfo: {}, addrHist: [], jobs: [], line: '', wechat: '', fb: '', ig: '', idMask: '', birthMask: '', ...o });
  const jobsOf = p => p.jobs || [];
  /* 座標：p.geo = { lat, lng, li（里）, match（比對到的地址）, src（manual／TGOS）, at }；台灣含離島的合理範圍才收 */
  const geoValid = g => !!g && Number.isFinite(g.lat) && Number.isFinite(g.lng) && g.lat > 21 && g.lat < 27 && g.lng > 117 && g.lng < 123;
  const geoOk = p => geoValid(p.geo);
  /* 地址現況：p.addrInfo[地址] = { st, note, geo }；st '' 未確認（預設）／'住' 已確認本人住這／'家人' 本人已搬離・家人仍住／'離' 全家都搬離
   * 座標：主要地址（addrs[0]）＝p.geo；其他地址＝addrInfo[地址].geo；公司＝jobs[i].geo。tgt：''＝主要、'a:地址'＝其他地址、'j數字'＝第幾筆任職的公司地址 */
  const ADDR_ST = [['', '未確認'], ['住', '已確認（本人住這）'], ['家人', '本人已搬離・家人仍住'], ['離', '已搬離（全家都不在）']];
  const ADDR_WHY = ['搬家', '地址更正', '門牌整編', '其他'];
  const addrStOf = (p, a) => (((p.addrInfo || {})[a]) || {}).st || '';
  const addrStName = st => (ADDR_ST.find(x => x[0] === st) || ADDR_ST[0])[1];
  const placeAddr = (p, tgt) => !tgt ? (p.addrs || [])[0] || '' : tgt[0] === 'j' ? ((jobsOf(p)[+tgt.slice(1)] || {}).addr || '') : tgt.slice(2);
  const placeGeo = (p, tgt) => !tgt ? p.geo : tgt[0] === 'j' ? (jobsOf(p)[+tgt.slice(1)] || {}).geo : (((p.addrInfo || {})[tgt.slice(2)]) || {}).geo;
  /* 座標存到哪個欄位：回傳 [欄位, 新值]，給 Store.set 用 */
  const placeGeoPatch = (p, tgt, g) => {
    if (!tgt) return ['geo', g || null];
    if (tgt[0] === 'j') { const a = jobsOf(p).map(j => ({ ...j })), i = +tgt.slice(1); if (!a[i]) return null; if (g) a[i].geo = g; else delete a[i].geo; return ['jobs', a]; }
    const k = tgt.slice(2), m = { ...(p.addrInfo || {}) }, x = { ...(m[k] || {}) }; if (g) x.geo = g; else delete x.geo;
    if (x.st || x.note || x.geo) m[k] = x; else delete m[k]; return ['addrInfo', m];
  };
  /* 解析「24.99, 121.30」「24.99 121.30」之類貼上的座標；不合理回 null */
  const parseLL = s => { const m = String(s || '').replace(/[，、]/g, ',').match(/(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/); if (!m) return null; let a = +m[1], b = +m[2]; if (a > 100 && b < 60) [a, b] = [b, a]; return geoValid({ lat: a, lng: b }) ? { lat: +a.toFixed(6), lng: +b.toFixed(6) } : null; };
  /* 地址清單的快照／套用：不論主要地址是誰，座標都跟著地址走 */
  const addrSnap = p => { const m = {}, ai = p.addrInfo || {}; (p.addrs || []).forEach((a, i) => { const x = { ...(ai[a] || {}) }; if (i === 0) { if (p.geo) x.geo = p.geo; else delete x.geo; } m[a] = x; }); return m; };
  const addrPatch = (p, list, m) => {
    const info = {}; list.forEach((a, i) => { const x = { ...(m[a] || {}) }; if (!x.st) delete x.st; if (!x.note) delete x.note; if (!x.geo) delete x.geo; if (i === 0) delete x.geo; if (x.st || x.note || x.geo) info[a] = x; });
    return { addrs: list, addrInfo: info, geo: list.length ? ((m[list[0]] || {}).geo || null) : (p.geo || null) };
  };
  const jobText = j => [j.occupation, [j.company, j.title].filter(Boolean).join(' ')].filter(Boolean).join('（') + (j.occupation && (j.company || j.title) ? '）' : '');
  const normGender = g => { const s = String(g || '').trim().toLowerCase(); return /^(男|男性|m|male)$/.test(s) ? '男' : /^(女|女性|f|female)$/.test(s) ? '女' : ''; };
  /* 身分證第 2 碼：1＝男、2＝女（其他寫法不推定） */
  const idGender = id => { const m = /^[A-Z]([12])\d{8}$/.exec(id || ''); return m ? (m[1] === '1' ? '男' : '女') : ''; };
  const genderOf = p => { const g = normGender(p.gender); if (g) return { v: g, src: '填寫' }; const v = idGender(p.id); return v ? { v, src: '身分證推定' } : { v: '', src: '' }; };
  /* 手機：09 開頭 10 碼（含 +886／886 寫法）；其餘歸「市話／其他」 */
  const phoneKind = s => { let d = String(s || '').replace(/[^\d+]/g, ''); if (d.startsWith('+886')) d = '0' + d.slice(4); else if (d.startsWith('886')) d = '0' + d.slice(3); return /^09\d{8}$/.test(d) ? '手機' : '市話'; };
  const phonesSplit = p => { const a = p.phones || []; return { mobiles: a.filter(x => phoneKind(x) === '手機'), homes: a.filter(x => phoneKind(x) !== '手機') }; };

  /* ---- 身分證檢查（格式＋檢查碼）：回傳 ''＝正確，否則原因 ---- */
  const LV = { A: 10, B: 11, C: 12, D: 13, E: 14, F: 15, G: 16, H: 17, I: 34, J: 18, K: 19, L: 20, M: 21, N: 22, O: 35, P: 23, Q: 24, R: 25, S: 26, T: 27, U: 28, V: 29, W: 32, X: 30, Y: 31, Z: 33 };
  const idCheck = id => {
    const x = String(id || '').toUpperCase();
    if (!/^[A-Z][A-D0-9]\d{8}$/.test(x)) return '格式不符';
    const v = LV[x[0]]; let sum = Math.floor(v / 10) + (v % 10) * 9;
    for (let i = 1; i <= 9; i++) {
      const c = x[i], n = /[A-D]/.test(c) ? LV[c] % 10 : +c;   // 舊式居留證第 2 碼是 A–D
      sum += n * (i === 9 ? 1 : 9 - i);
    }
    return sum % 10 === 0 ? '' : '檢查碼錯誤';
  };

  /* ---- 遮罩值：備註裡常寫被星號遮住的身分證或生日 ---- */
  const MASKC = '*＊xX○●◯□Ｘ', MASK_RE = new RegExp('[' + MASKC + ']');
  // 身分證遮罩：標準 A123****89；來源資料另有第一碼被轉成「/」「@」的，以及居留證式的兩個英文字母＋8碼（OD1234****）
  const ID_RE = new RegExp('(?<![A-Za-z0-9])(?:[A-Za-z/@＠][0-9' + MASKC + ']{9}|[A-Za-z]{2}[0-9' + MASKC + ']{8})(?![A-Za-z0-9' + MASKC + '])', 'g');
  const BD_RE = new RegExp('(?<![0-9' + MASKC + '])([0-9' + MASKC + ']{1,4})\\s*[/\\-.年]\\s*([0-9' + MASKC + ']{1,2})\\s*[/\\-.月]\\s*([0-9' + MASKC + ']{1,2})\\s*日?', 'g');
  const BD8_RE = new RegExp('(?<![0-9' + MASKC + '])([0-9]{4})([0-9' + MASKC + ']{2})([0-9' + MASKC + ']{2})(?![0-9' + MASKC + '])', 'g');   // 19800501 這種連寫
  const hasMask = s => MASK_RE.test(s);
  const KW_ID = /身分證|身份證|證號|證字號|\bID\b|統編/i, KW_BD = /生日|出生|生|birth|dob/i;
  const REL = /妻|夫|子|女|兒|媽|爸|母|父|配偶|老婆|老公|太太|先生|孩|弟|妹|姐|哥|孫|岳|婆|公公|親/;   // 前面有這些字 → 可能是家人的，不自動套用
  /* 掃描一段文字：items＝[{type:'id'|'birth'|'maybe', v, kw（前面有關鍵字）, rel（前面有親屬稱謂）, ctx（前後文）}]；
     ids／births／maybe 是去重後的值（相容舊用法）。只收「確實有遮罩字元」的，完整的身分證／日期不算。 */
  const maskScan = text => {
    const t = String(text || ''), items = [], seen = new Set();
    const add = (type, v, idx, len, kwre) => {
      const key = type + '|' + v; if (seen.has(key)) return; seen.add(key);
      const ls = t.lastIndexOf('\n', idx - 1) + 1, pre = t.slice(Math.max(ls, idx - 8), idx), pre40 = t.slice(Math.max(ls, idx - 40), idx);   // 同一行、前 40 字內有「關係」＝關係人的資料（例：吳美華 關係：其它 身分證字號：…）
      items.push({ type, v, kw: kwre.test(pre), rel: REL.test(pre) || /關係/.test(pre40), ctx: t.slice(Math.max(0, idx - 10), idx + len + 6).replace(/\s+/g, ' ') });
    };
    let m; ID_RE.lastIndex = 0;
    while ((m = ID_RE.exec(t))) if (hasMask(m[0].slice(1))) add('id', m[0], m.index, m[0].length, KW_ID);
    [BD_RE, BD8_RE].forEach(re => {
      re.lastIndex = 0;
      while ((m = re.exec(t))) { const x = m[0].trim(); if (!hasMask(x)) continue; const kw = KW_BD.test(t.slice(Math.max(0, m.index - 8), m.index)); add(kw ? 'birth' : 'maybe', x, m.index, m[0].length, KW_BD); }
    });
    const vals = ty => items.filter(i => i.type === ty).map(i => i.v);
    return { items, ids: vals('id'), births: vals('birth'), maybe: vals('maybe') };
  };
  /* 把遮罩生日拆成 {y,m,d}（看不出來的是 null）：4 碼西元；2～3 碼視為民國（+1911）。2 碼年份（如 81/04/**）是保險系統的民國年寫法，來源資料實際長這樣；仍屬估計值，狀態會標「不完整」 */
  const maskBirth = str => {
    const x = String(str || '').replace(/\s+/g, ''); let y, mo, d, m;
    if ((m = /^([0-9*＊xX○●◯□Ｘ]{1,4})[/\-.年]([0-9*＊xX○●◯□Ｘ]{1,2})[/\-.月]([0-9*＊xX○●◯□Ｘ]{1,2})日?$/.exec(x))) [y, mo, d] = [m[1], m[2], m[3]];
    else if ((m = /^(\d{4})([0-9*＊xX○●◯□Ｘ]{2})([0-9*＊xX○●◯□Ｘ]{2})$/.exec(x))) [y, mo, d] = [m[1], m[2], m[3]];
    else return { y: null, m: null, d: null };
    const num = (s, lo, hi) => (!hasMask(s) && /^\d+$/.test(s) && +s >= lo && +s <= hi) ? +s : null;
    const yy = !hasMask(y) && y.length === 4 ? num(y, 1900, 2100) : (!hasMask(y) && (y.length === 3 || y.length === 2) ? (num(y, 1, 150) != null ? +y + 1911 : null) : null);
    return { y: yy, m: num(mo, 1, 12), d: num(d, 1, 31) };
  };
  /* 要寫進「生日」欄的值：年份看得出來才填，月、日看不出來就用 1；回傳 '' 表示不填 */
  const birthFromMask = str => { const b = maskBirth(str); return b.y ? `${b.y}-${String(b.m || 1).padStart(2, '0')}-${String(b.d || 1).padStart(2, '0')}` : ''; };
  /* 遮罩生日的標準寫法：西元年-月-日，看不出來的部分補 *（例：81/04/** → 1992-04-**；年看不出來 → ****-04-12）。解析不了就原樣回傳 */
  const maskFmt = b => (b.y || b.m || b.d) ? `${b.y || '****'}-${b.m ? String(b.m).padStart(2, '0') : '**'}-${b.d ? String(b.d).padStart(2, '0') : '**'}` : '';
  const maskNorm = str => { const s = String(str || '').trim(); if (!s) return ''; return maskFmt(maskBirth(s.replace(/^(\d{4}[/\-.]\d{1,2}[/\-.])[*＊]$/, '$1**'))) || s; };
  /* 轉檔寫進備註的固定段落：「公司系統遮罩資料：身分證 P123****38；生日 民國81年4月（西元1992年4月，日不詳）」
     回傳 [{raw（整段原文）, id（遮罩身分證或 ''）, birth（標準寫法的遮罩生日或 ''）, rest（看不懂、要留下的部分）}] */
  const sysMask = text => {
    const out = [], re = /公司系統遮罩資料\s*[：:]\s*([^\n]*)/g; let m;
    while ((m = re.exec(String(text || '')))) {
      const seg = { raw: m[0], id: '', birth: '', rest: [] };
      m[1].split(/[；;]/).map(x => x.trim()).filter(Boolean).forEach(part => {
        if (/^(身分證|身份證|證號)/.test(part) && !seg.id) { ID_RE.lastIndex = 0; const x = ID_RE.exec(part); if (x) { seg.id = x[0].toUpperCase().replace(/＊/g, '*'); return; } }
        if (/^(生日|出生)/.test(part) && !seg.birth) {
          const ad = /西元\s*(\d{4})\s*年/.exec(part), roc = /民國\s*(\d{1,3})\s*年/.exec(part), mo = /(\d{1,2})\s*月/.exec(part), d = /(\d{1,2})\s*日/.exec(part);
          let b = { y: ad ? +ad[1] : roc ? +roc[1] + 1911 : null, m: mo && +mo[1] >= 1 && +mo[1] <= 12 ? +mo[1] : null, d: d && +d[1] >= 1 && +d[1] <= 31 ? +d[1] : null };
          if (!b.y && !b.m && !b.d) { BD_RE.lastIndex = 0; const x = BD_RE.exec(part); if (x) b = maskBirth(x[0]); }
          if (b.y || b.m || b.d) { seg.birth = maskFmt(b); seg.braw = part; return; }
          if (/不詳|無/.test(part)) return;   // 「生日 不詳」：沒有可用的資訊，視為已處理
        }
        seg.rest.push(part);
      });
      out.push(seg);
    }
    return out;
  };
  /* 遮罩值與完整值是否相容（遮住的位置不比） */
  const maskFits = (mask, full) => { const a = String(mask || ''), b = String(full || ''); return a.length === b.length && [...a].every((c, i) => MASKC.includes(c) || c.toUpperCase() === b[i].toUpperCase()); };
  const validDate = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); if (!m) return false; const d = new Date(+m[1], +m[2] - 1, +m[3]); return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3]; };
  /* 身分證／生日目前的狀態。身分證：完整／檢查碼錯誤／格式錯誤／僅遮罩／未填；生日：完整／不完整（遮罩補日）／格式錯誤／僅遮罩／未填 */
  const idState = p => !isTemp(p.id) ? (idCheck(p.id) ? '檢查碼錯誤' : '完整') : (p.extra && p.extra['身分證原值']) ? '格式錯誤' : p.idMask ? '僅遮罩' : '未填';
  const birthState = p => p.birth ? (!validDate(p.birth) ? '格式錯誤' : p.birthMask ? '不完整（遮罩補值）' : '完整') : p.birthMask ? '僅遮罩' : '未填';
  const blank = () => ({ v: 1, persons: {}, policies: {}, relations: {}, groups: {}, tasks: {}, dismissed: {}, log: [] });
  /* 關係只存一次：{a, type, b} 表示「b 是 a 的 {type}」（例：a 的子女是 b）；從 b 看就是反方向的稱呼 */
  const INVERSE = { 配偶: '配偶', 伴侶: '伴侶', 子女: '父母', 父母: '子女', 兄弟姊妹: '兄弟姊妹', 朋友: '朋友', 同事: '同事', 轉介人: '被轉介人', 被轉介人: '轉介人' };

  function upgrade(o) {
    if (!o || o.v !== 1) throw new Error('資料檔版本不符（需要 v1）');
    const asMap = (x, pre) => Array.isArray(x) ? Object.fromEntries(x.map((e, i) => [e.id || pre + (i + 1), e])) : (x || {});
    const persons = o.persons || {};
    for (const p of Object.values(persons)) {   // 舊檔：來源、職業原本放在 extra；性別 male/female 改成 男／女
      const x = p.extra;
      if (x) { if (x.source && !p.source) { p.source = x.source; delete x.source; } if (x.occupation && !p.occupation) { p.occupation = x.occupation; delete x.occupation; } }
      if (!p.jobs) {   // 舊檔：單一職業欄位 → 職業說明（多筆）
        const j = { occupation: p.occupation || '', company: p.company || '', title: p.title || '', desc: p.jobDesc || '' };
        p.jobs = (j.occupation || j.company || j.title || j.desc) ? [j] : [];
      }
      delete p.occupation; delete p.company; delete p.title; delete p.jobDesc;
      if (!p.addrInfo || typeof p.addrInfo !== 'object') p.addrInfo = {}; if (!Array.isArray(p.addrHist)) p.addrHist = [];
      if (p.gender && normGender(p.gender)) p.gender = normGender(p.gender);
      if (p.birthMask) p.birthMask = maskNorm(p.birthMask);   // 舊檔的 81/04/** → 1992-04-**
    }
    return { ...blank(), ...o, persons, policies: o.policies || {}, relations: asMap(o.relations, 'R'), groups: asMap(o.groups, 'G'), tasks: asMap(o.tasks, 'K'), dismissed: o.dismissed || {}, log: o.log || [] };
  }

  /* 完整度：缺的欄位逐步補，不阻擋其他功能 */
  function completeness(p) {
    const has = [!isTemp(p.id) && !idCheck(p.id), !!p.birth && !p.birthMask && validDate(p.birth), !!((p.phones && p.phones.length) || (p.workPhones && p.workPhones.length)), !!(p.addrs && p.addrs.length)];
    return { have: FIELDS.filter((_, i) => has[i]), missing: FIELDS.filter((_, i) => !has[i]),
             pct: Math.round(100 * has.filter(Boolean).length / FIELDS.length) };
  }

  /* 索引：每個人在哪些保單扮演什麼角色；可能重複的人 */
  function index(D) {
    const roles = {}, r = id => roles[id] || (roles[id] = { holder: [], insured: [], bene: [] });
    for (const p of Object.values(D.policies)) {
      if (p.holder) r(p.holder).holder.push(p.no);
      if (p.insured) r(p.insured).insured.push(p.no);
      (p.beneficiaries || []).forEach(b => r(b).bene.push(p.no));
    }
    const groups = {}, dups = {};
    for (const p of Object.values(D.persons)) {
      if (!p.name) continue;
      const k = p.name + '|' + (p.birth || '');
      (groups[k] || (groups[k] = [])).push(p.id);
    }
    for (const g of Object.values(groups)) if (g.length > 1) g.forEach(id => { dups[id] = g.filter(x => x !== id); });
    const rel = {}, push = (x, e) => (rel[x] || (rel[x] = [])).push(e);
    for (const r of Object.values(D.relations || {})) {
      push(r.a, { id: r.id, other: r.b, label: r.type, start: r.start, end: r.end || '', note: r.note });
      push(r.b, { id: r.id, other: r.a, label: INVERSE[r.type] || r.type, start: r.start, end: r.end || '', note: r.note });
    }
    return { roles, dups, rel };
  }

  function nextId(map, pre) {
    let n = 0;
    for (const id of Object.keys(map || {})) { const m = new RegExp('^' + pre + '(\\d+)$').exec(id); if (m) n = Math.max(n, +m[1]); }
    return pre + (n + 1);
  }

  function nextTemp(D) {
    let n = 0;
    for (const id of Object.keys(D.persons)) { const m = /^T(\d+)$/.exec(id); if (m) n = Math.max(n, +m[1]); }
    return 'T' + (n + 1);
  }

  function age(birth, today = new Date()) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birth || '');
    if (!m) return null;
    let a = today.getFullYear() - +m[1];
    if (today.getMonth() + 1 < +m[2] || (today.getMonth() + 1 === +m[2] && today.getDate() < +m[3])) a--;
    return a;
  }

  return { PKEYS, maskNorm, sysMask, maskFits, maskScan, maskBirth, birthFromMask, idCheck, validDate, idState, birthState, geoOk, geoValid, ADDR_ST, ADDR_WHY, addrStOf, addrStName, placeAddr, placeGeo, placeGeoPatch, parseLL, addrSnap, addrPatch, jobsOf, jobText, newPerson, normGender, idGender, genderOf, phoneKind, phonesSplit, blank, upgrade, completeness, index, nextTemp, nextId, isTemp, age, FIELDS, INVERSE };
})();
