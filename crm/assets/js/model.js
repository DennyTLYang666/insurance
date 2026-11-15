/* 資料模型 v1（領域無關的底層 + 保險用的欄位）
 *   persons : { id: {id, name, birth, gender, phones[], addrs[], others[], note, status, extra{},
 *              source, custNo, occGrade, occDesc, jobs[{occupation, company, title, desc}], line, wechat, fb, ig} }
 *     職業等級（occGrade）是被保險人的核保資料，一個人一個；職業說明 jobs 可以有多筆（例如本業與兼職）。
 *     phones 是全部號碼；手機／市話由號碼格式判斷（不另存）。性別沒填時依身分證第 2 碼推定（只顯示，不存）。
 *   policies: { 保單號碼: {no, holder, insured, beneficiaries[], status, start, payMode, items[{name,amount}], dealer, owner, extra{}} }
 *   relations: []   預留（人與人的關係），這一版不使用
 *   log: []         改動記錄，跟著加密檔走；日後分包給組員時不放進去
 * 人的 id＝身分證字號；沒有身分證的人用暫時 id（T1、T2…）。同名同生日只提示「可能重複」，不自動合併。 */
const Model = (() => {
  const REAL_ID = /^[A-Z][A-D0-9]\d{8}$/;
  const FIELDS = ['身分證', '生日', '電話', '地址'];

  const isTemp = id => !REAL_ID.test(id);
  const PKEYS = ['source', 'custNo', 'occGrade', 'occDesc', 'circle', 'line', 'wechat', 'fb', 'ig'];
  const newPerson = (id, name, o = {}) => ({ id, name, birth: '', gender: '', phones: [], addrs: [], others: [], note: '', status: '', extra: {},
    source: '', custNo: '', occGrade: '', occDesc: '', circle: '', geo: null, jobs: [], line: '', wechat: '', fb: '', ig: '', ...o });
  const jobsOf = p => p.jobs || [];
  /* 座標：p.geo = { lat, lng, li（里）, match（比對到的地址）, src（manual／TGOS）, at }；台灣含離島的合理範圍才收 */
  const geoOk = p => !!p.geo && Number.isFinite(p.geo.lat) && Number.isFinite(p.geo.lng) && p.geo.lat > 21 && p.geo.lat < 27 && p.geo.lng > 117 && p.geo.lng < 123;
  const jobText = j => [j.occupation, [j.company, j.title].filter(Boolean).join(' ')].filter(Boolean).join('（') + (j.occupation && (j.company || j.title) ? '）' : '');
  const normGender = g => { const s = String(g || '').trim().toLowerCase(); return /^(男|男性|m|male)$/.test(s) ? '男' : /^(女|女性|f|female)$/.test(s) ? '女' : ''; };
  /* 身分證第 2 碼：1＝男、2＝女（其他寫法不推定） */
  const idGender = id => { const m = /^[A-Z]([12])\d{8}$/.exec(id || ''); return m ? (m[1] === '1' ? '男' : '女') : ''; };
  const genderOf = p => { const g = normGender(p.gender); if (g) return { v: g, src: '填寫' }; const v = idGender(p.id); return v ? { v, src: '身分證推定' } : { v: '', src: '' }; };
  /* 手機：09 開頭 10 碼（含 +886／886 寫法）；其餘歸「市話／其他」 */
  const phoneKind = s => { let d = String(s || '').replace(/[^\d+]/g, ''); if (d.startsWith('+886')) d = '0' + d.slice(4); else if (d.startsWith('886')) d = '0' + d.slice(3); return /^09\d{8}$/.test(d) ? '手機' : '市話'; };
  const phonesSplit = p => { const a = p.phones || []; return { mobiles: a.filter(x => phoneKind(x) === '手機'), homes: a.filter(x => phoneKind(x) !== '手機') }; };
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
      if (p.gender && normGender(p.gender)) p.gender = normGender(p.gender);
    }
    return { ...blank(), ...o, persons, policies: o.policies || {}, relations: asMap(o.relations, 'R'), groups: asMap(o.groups, 'G'), tasks: asMap(o.tasks, 'K'), dismissed: o.dismissed || {}, log: o.log || [] };
  }

  /* 完整度：缺的欄位逐步補，不阻擋其他功能 */
  function completeness(p) {
    const has = [!isTemp(p.id), !!p.birth, !!(p.phones && p.phones.length), !!(p.addrs && p.addrs.length)];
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

  return { PKEYS, geoOk, jobsOf, jobText, newPerson, normGender, idGender, genderOf, phoneKind, phonesSplit, blank, upgrade, completeness, index, nextTemp, nextId, isTemp, age, FIELDS, INVERSE };
})();
