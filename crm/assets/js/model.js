/* 資料模型 v1（領域無關的底層 + 保險用的欄位）
 *   persons : { id: {id, name, birth, gender, phones[], addrs[], others[], note, status, extra{},
 *              source, custNo, occGrade, occDesc, jobs[{occupation, company, title, desc}], line, wechat, fb, ig, idMask, birthMask} }
 *     idMask／birthMask：只有「遮罩過」的身分證／生日（例如 A12 加星號再接 789，或 1980 年某月某日被星號遮住），常從備註裡整理出來；真正的身分證是人的 id、生日是 birth。
 *     職業等級（occGrade）是被保險人的核保資料，一個人一個；職業說明 jobs 可以有多筆（例如本業與兼職）。
 *     visits[] 是拜訪記錄 {id, ts:'YYYY-MM-DD HH:MM:SS'（本機時間，含秒）, type（方式，可自訂）, result（已連絡／沒連絡到）, place, note}；顯示時新的在上。上次拜訪＝最新一筆「有連絡到」的；沒有記錄時用保單生效日＋1 年推估。沒連絡到不刷新上次拜訪。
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
  const newPerson = (id, name, o = {}) => ({ id, name, birth: '', gender: '', phones: [], workPhones: [], addrs: [], others: [], note: '', status: '', extra: {}, diseases: [], claims: [], svc: { ins: [], pc: [], re: [], buy: [], need: [], ref: [] },
    source: '', custNo: '', occGrade: '', occDesc: '', circle: '', geo: null, addrInfo: {}, addrHist: [], visits: [], jobs: [], line: '', wechat: '', fb: '', ig: '', idMask: '', birthMask: '', ...o });
  const jobsOf = p => p.jobs || [];
  /* 健康與理賠、服務群組（2026-11-22）
   *   p.diseases = [{ d: '高血壓', since: '診斷時間（自由填）', note }]：這個人有的疾病，從 DISEASE_GROUPS 挑，也可自己輸入（用過的會自動出現在選單）。
   *   p.claims   = [{ id:'C1', ts:'YYYY-MM-DD HH:MM:SS' 記錄時間, ev:'YYYY-MM-DD' 出險日期, type 出險類型, reason 事由, detail 明細, pol 保單號碼（選填）, st 狀態, amt 給付金額（自由填） }]：理賠記錄放在被保險人身上，新的在上。
   *   p.svc      = { ins:[{id,co,note}] 其他保險公司, pc:[{id,co,kind,sub,exp,lead,note}] 產險（exp 到期日、lead 提前幾天提醒）, re:[{id,brand,agent,note}] 房仲品牌,
   *                  buy:[{id,ts,need,stage,act,next,st,log[{ts,stage,note}],vref,vts}] 買房追蹤, need:（同 buy）保險需求追蹤, ref:[{id,ts,who,rel,note,st,pid,vref,vts}] 轉介紹 }。保險公司另會從保單自動算出（台灣人壽…），不另存。
   *   p.claims 另有 fu（追蹤提醒日）、vref／vts（從哪筆拜訪建立）。排程裡的追蹤待辦有 fu 欄位（'buy:B1'、'need:N1'、'claim:C2'）。見 follow.js。 */
  const DISEASE_GROUPS = [
    ['癌症', ['乳癌', '肺癌', '大腸直腸癌', '肝癌', '胃癌', '攝護腺癌', '甲狀腺癌', '子宮頸癌', '卵巢癌', '口腔癌', '血液癌（白血病／淋巴瘤）', '其他癌症']],
    ['心血管', ['高血壓', '高血脂', '冠狀動脈疾病', '心肌梗塞', '心律不整', '心臟瓣膜疾病', '心衰竭', '周邊血管疾病']],
    ['腦與神經', ['中風', '失智症', '帕金森氏症', '癲癇', '偏頭痛']],
    ['代謝與內分泌', ['糖尿病', '痛風', '甲狀腺疾病', '肥胖']],
    ['呼吸', ['氣喘', '慢性阻塞性肺病', '睡眠呼吸中止']],
    ['肝腎與消化', ['B 型肝炎', 'C 型肝炎', '脂肪肝', '肝硬化', '胃潰瘍／胃食道逆流', '慢性腎臟病', '腎結石', '洗腎']],
    ['骨骼與風濕', ['退化性關節炎', '椎間盤突出', '骨質疏鬆', '類風濕性關節炎', '紅斑性狼瘡']],
    ['精神與睡眠', ['憂鬱症', '焦慮症', '躁鬱症', '失眠']],
    ['眼耳鼻喉與其他', ['白內障', '青光眼', '視網膜病變', '聽力障礙', '過敏性鼻炎', '子宮肌瘤', '乳房纖維囊腫', '攝護腺肥大']],
  ];
  const CLAIM_CLOSED = ['已給付', '婉拒', '撤件'];
  const CLAIM_TYPES = ['意外', '住院', '手術', '門診', '癌症', '重大傷病', '失能', '身故', '其他'], CLAIM_ST = ['準備中', '已送件', '補件中', '已給付', '婉拒', '撤件'];
  const INSURERS = ['台灣人壽', '南山人壽', '國泰人壽', '富邦人壽', '新光人壽', '三商美邦人壽', '中國人壽', '遠雄人壽', '宏泰人壽', '保德信國際', '友邦人壽', '安聯人壽', '元大人壽', '第一金人壽', '台新人壽', '凱基人壽', '全球人壽', '合庫人壽', '法商巴黎人壽'];
  const PC_COS = ['國泰產險', '富邦產險', '新安東京海上', '明台產險', '和泰產險', '三井住友海上', '泰安產險', '南山產險', '華南產險', '兆豐產險', '台灣產險', '旺旺友聯', '安達產險', '第一產險', '現代財產保險'], PC_KINDS = ['車險', '強制險', '住宅火險', '企業財產險', '旅平險', '其他'];
  const RE_BRANDS = ['中信房屋', '信義房屋', '永慶房屋', '有巨集', '住商不動產', '台灣房屋', '21 世紀不動產', '東森房屋', '太平洋房屋', '群義房屋', '大家房屋'];
  /* 座標：p.geo = { lat, lng, li（里）, match（比對到的地址）, src（manual／TGOS）, at }；台灣含離島的合理範圍才收 */
  const geoValid = g => !!g && Number.isFinite(g.lat) && Number.isFinite(g.lng) && g.lat > 21 && g.lat < 27 && g.lng > 117 && g.lng < 123;
  const geoOk = p => geoValid(p.geo);
  /* 地址資料：p.addrInfo[地址] = { own, st, comm, note, geo }。
   * own＝這個地址是誰的房子：自有／家人／朋友／租賃（空＝未填）；comm＝社區名稱；note＝備註（st 為「家人」「離」時同時放誰還住這／搬去哪）。
   * st（現況）：'' 不確定（預設）／'住' 現居／'離' 已搬離／'家人' 本人已搬離・家人仍住（搬家流程用）。
   * 排序：自有在最前，其餘新增的在上面；最上面那筆＝主要地址（p.addrs[0]，地圖與「住家地址」指標用）。
   * 座標：主要地址（addrs[0]）＝p.geo；其他地址＝addrInfo[地址].geo；公司＝jobs[i].geo。tgt：''＝主要、'a:地址'＝其他地址、'j數字'＝第幾筆任職的公司地址 */
  const ADDR_ST = [['住', '現居'], ['離', '已搬離'], ['家人', '已搬離・家人仍住'], ['', '不確定']];
  const ADDR_OWN = ['自有', '家人', '朋友', '租賃'];
  const infoKeep = x => !!(x.st || x.note || x.geo || x.own || x.comm);
  const addrSort = (list, m) => { const own = a => ((m[a] || {}).own === '自有' ? 0 : 1); return list.map((a, i) => [a, i]).sort((x, y) => own(x[0]) - own(y[0]) || x[1] - y[1]).map(x => x[0]); };   // 自有在最前，其餘維持原順序（新增的放在最上面）
  /* 新增地址要放的位置：自有的後面、其他的最上面 */
  const addrInsertAt = (list, m) => { const i = list.findIndex(a => (m[a] || {}).own !== '自有'); return i < 0 ? list.length : i; };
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
    if (infoKeep(x)) m[k] = x; else delete m[k]; return ['addrInfo', m];
  };
  /* 解析「24.99, 121.30」「24.99 121.30」之類貼上的座標；不合理回 null */
  const parseLL = s => { const m = String(s || '').replace(/[，、]/g, ',').match(/(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/); if (!m) return null; let a = +m[1], b = +m[2]; if (a > 100 && b < 60) [a, b] = [b, a]; return geoValid({ lat: a, lng: b }) ? { lat: +a.toFixed(6), lng: +b.toFixed(6) } : null; };
  /* 地址清單的快照／套用：不論主要地址是誰，座標都跟著地址走 */
  const addrSnap = p => { const m = {}, ai = p.addrInfo || {}; (p.addrs || []).forEach((a, i) => { const x = { ...(ai[a] || {}) }; if (i === 0) { if (p.geo) x.geo = p.geo; else delete x.geo; } m[a] = x; }); return m; };
  const addrPatch = (p, list, m) => {
    const info = {}; list.forEach((a, i) => { const x = { ...(m[a] || {}) }; if (!x.st) delete x.st; if (!x.note) delete x.note; if (!x.own) delete x.own; if (!x.comm) delete x.comm; if (!x.geo) delete x.geo; if (i === 0) delete x.geo; if (infoKeep(x)) info[a] = x; });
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
  const blank = () => ({ v: 1, persons: {}, policies: {}, relations: {}, groups: {}, tasks: {}, places: {}, dismissed: {}, log: [] });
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
      if (!p.addrInfo || typeof p.addrInfo !== 'object') p.addrInfo = {}; if (!Array.isArray(p.addrHist)) p.addrHist = []; if (!Array.isArray(p.visits)) p.visits = [];
      if (!Array.isArray(p.diseases)) p.diseases = []; if (!Array.isArray(p.claims)) p.claims = []; { const s = p.svc && typeof p.svc === 'object' ? p.svc : {}; p.svc = { ins: Array.isArray(s.ins) ? s.ins : [], pc: Array.isArray(s.pc) ? s.pc : [], re: Array.isArray(s.re) ? s.re : [], buy: Array.isArray(s.buy) ? s.buy : [], need: Array.isArray(s.need) ? s.need : [], ref: Array.isArray(s.ref) ? s.ref : [] }; }
      if (p.gender && normGender(p.gender)) p.gender = normGender(p.gender);
      if (p.birthMask) p.birthMask = maskNorm(p.birthMask);   // 舊檔的 81/04/** → 1992-04-**
    }
    return { ...blank(), ...o, persons, policies: o.policies || {}, relations: asMap(o.relations, 'R'), groups: asMap(o.groups, 'G'), tasks: asMap(o.tasks, 'K'), places: asMap(o.places, 'L'), dismissed: o.dismissed || {}, log: o.log || [] };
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

  /* ---- 拜訪記錄 ---- */
  const VISIT_TYPES = ['電話', '面談', 'LINE／訊息', '簡訊', 'Email', '視訊', '送件／服務', '活動', '其他'];   // 預設的方式；使用者可輸入任何新方式，會自動出現在選單
  const VISIT_BANDS = [['一個月以上', 1], ['三個月以上', 3], ['半年以上', 6], ['一年以上', 12], ['二年以上', 24]];   // 累計：二年沒聯絡也算「一年以上」
  const pad2 = n => String(n).padStart(2, '0');
  const visitsOf = p => (p.visits || []).filter(v => v && v.ts).slice().sort((a, b) => b.ts.localeCompare(a.ts) || String(b.id).localeCompare(String(a.id), 'en', { numeric: true }));
  /* 各種寫法的時間 → 'YYYY-MM-DD HH:MM:SS'（沒有秒補 :00）；看不懂回 '' */
  const visitTs = s => { const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(s || '').trim()); return m && validDate(m[1] + '-' + m[2] + '-' + m[3]) && +m[4] < 24 && +m[5] < 60 && +(m[6] || 0) < 60 ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6] || '00'}` : ''; };
  const dateAddMonths = (iso, n) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); if (!m) return ''; const mo = +m[2] - 1 + n, last = new Date(+m[1], mo + 1, 0).getDate(), d = new Date(+m[1], mo, Math.min(+m[3], last)); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
  const daysBetween = (a, b) => { const x = /^(\d{4})-(\d{2})-(\d{2})/.exec(a || ''), y = /^(\d{4})-(\d{2})-(\d{2})/.exec(b || ''); return x && y ? Math.round((Date.UTC(+y[1], +y[2] - 1, +y[3]) - Date.UTC(+x[1], +x[2] - 1, +x[3])) / 86400000) : null; };
    const NOREACH = '沒連絡到', VISIT_RESULTS = ['已連絡', NOREACH];   // 結果：沒連絡到的記錄不算「拜訪」，不會刷新上次拜訪
  const isReached = v => !!v && v.result !== NOREACH;
  /* 上次拜訪：{date, src:'記錄'|'推估'|'', ts?, type?, base?（推估用的保單號碼）, start?, days（距今天數，可為負＝推估日期還沒到）, miss?（比上次拜訪更新的「沒連絡到」記錄 {ts, type}）}
   * 有記錄＝最新一筆「有連絡到」的；沒有＝要保人名下「最近一張」保單的生效日＋1 年；沒有要保人保單才改用被保險人的；都沒有就推估不出來。 */
  const lastVisit = (p, D, roles, today) => {
    const all = visitsOf(p), v = all.find(isReached), m = all.find(x => !isReached(x) && (!v || x.ts > v.ts)), extra = m ? { miss: { ts: m.ts, type: m.type || '' } } : {};
    if (v) { const date = v.ts.slice(0, 10); return { date, ts: v.ts, src: '記錄', type: v.type || '', days: daysBetween(date, today), ...extra }; }
    const r = (roles && roles[p.id]) || { holder: [], insured: [] };
    for (const k of ['holder', 'insured']) {
      let best = null;
      for (const no of r[k] || []) { const q = D.policies[no], s = q && q.start && validDate(q.start) ? q.start : ''; if (s && (!best || s > best.start)) best = { start: s, no }; }
      if (best) { const date = dateAddMonths(best.start, 12); return { date, src: '推估', base: best.no, start: best.start, role: k, days: daysBetween(date, today), ...extra }; }
    }
    return { date: '', src: '', days: null, ...extra };
  };
  /* 篩選用的標籤（可複選）：未滿一個月 或 一個月以上／三個月以上／半年以上／一年以上／二年以上（累計）；沒有日期＝無法推估 */
  const visitBands = (date, today) => { if (!date) return ['無法推估']; const out = VISIT_BANDS.filter(([, n]) => date <= dateAddMonths(today, -n)).map(x => x[0]); return out.length ? out : ['未滿一個月']; };

  return { VISIT_TYPES, VISIT_BANDS, VISIT_RESULTS, NOREACH, isReached, visitsOf, visitTs, dateAddMonths, daysBetween, lastVisit, visitBands, PKEYS, maskNorm, sysMask, maskFits, maskScan, maskBirth, birthFromMask, idCheck, validDate, idState, birthState, geoOk, geoValid, ADDR_ST, ADDR_OWN, addrSort, addrInsertAt, DISEASE_GROUPS, CLAIM_TYPES, CLAIM_ST, CLAIM_CLOSED, INSURERS, PC_COS, PC_KINDS, RE_BRANDS, ADDR_WHY, addrStOf, addrStName, placeAddr, placeGeo, placeGeoPatch, parseLL, addrSnap, addrPatch, jobsOf, jobText, newPerson, normGender, idGender, genderOf, phoneKind, phonesSplit, blank, upgrade, completeness, index, nextTemp, nextId, isTemp, age, FIELDS, INVERSE };
})();
