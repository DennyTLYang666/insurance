/* 「家庭」頁：把「人」與「家庭／群組」分開。
 * - 家庭：一群人（可以只有一個人），不等於戶籍；群組：裡面放一群一群的家庭（例如一個大家族、一個社群）。
 * - 住址相同只是「線索」：系統列出「待確認」，由使用者決定是同一家、加入既有家庭，或「不是同一家」（之後不再提示）。
 *   不會自動建立家庭。住址只做文字比對（全形半形、臺／台、空白、鄰等寫法差異），沒有做地理編碼。 */
Object.assign(App, {
  hm: { view: '', sel: '', q: '', focus: '', msg: '' },
  _hc: null,
  HROLES: ['戶長', '配偶', '子女', '父母', '兄弟姊妹', '成員'],

  /* 住址正規化：只用來比對，不會改動原資料 */
  normAddr(s) {
    let t = String(s || '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    t = t.replace(/臺/g, '台').replace(/[\s　,，、。.．]/g, '').replace(/(?<=[區鎮鄉市])[一-鿿]{1,3}[里村](?![路街道])/, '').replace(/[-－‐‑–—]/g, '之').replace(/^\d{3,6}/, '').replace(/\d+鄰/g, '');
    return /\d/.test(t) && (/號/.test(t) || t.length >= 8) && t.length >= 6 ? t : '';
  },
  pairKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; },
  famsOf(id) { return Object.values(Store.data.groups).filter(g => (g.kind || '家庭') === '家庭' && g.members.some(m => m.id === id)); },

  /* 兩人之間「除了住址以外」已知的連結：同保單、已設定關係 */
  pairLink(a, b, pm) {
    const out = [], A = pm.get(a), B = pm.get(b);
    if (A && B) { const share = [...A].filter(n => B.has(n)); if (share.length) out.push(`同在 ${share.length} 張保單上（${share.slice(0, 3).join('、')}${share.length > 3 ? '…' : ''}）`); }
    (Store.idx.rel[a] || []).filter(e => e.other === b).forEach(e => out.push(`已設定關係：${this.nm(b)} 是 ${this.nm(a)} 的${e.label}`));
    return out;
  },

  /* 待確認清單：同一個（正規化後）住址、有兩人以上，且尚未同家庭、尚未標「不是同一家」 */
  hmCands() {
    if (this._hc && this._hc.D === Store.data) return this._hc.list;
    const D = Store.data, buckets = new Map(), pm = new Map(), put = (id, no) => { if (!id) return; (pm.get(id) || pm.set(id, new Set()).get(id)).add(no); };
    Object.values(D.policies).forEach(p => { put(p.holder, p.no); put(p.insured, p.no); (p.beneficiaries || []).forEach(b => put(b, p.no)); });
    Object.values(D.persons).forEach(p => (p.addrs || []).forEach(a => {
      const k = this.normAddr(a); if (!k) return;
      const e = buckets.get(k) || buckets.set(k, { k, addr: a, ids: new Set() }).get(k); e.ids.add(p.id);
    }));
    const fam = new Map(); Object.values(D.groups).filter(g => (g.kind || '家庭') === '家庭').forEach(g => g.members.forEach(m => (fam.get(m.id) || fam.set(m.id, new Set()).get(m.id)).add(g.id)));
    const sameFam = (a, b) => { const x = fam.get(a), y = fam.get(b); return !!(x && y && [...x].some(g => y.has(g))); };
    const out = [], seen = new Set();
    buckets.forEach(e => {
      if (e.ids.size < 2) return;
      const ids = [...e.ids].sort(), pairs = [];
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i], b = ids[j], key = this.pairKey(a, b);
        if (D.dismissed[key] || sameFam(a, b)) continue;
        pairs.push({ a, b, key, link: this.pairLink(a, b, pm) });
      }
      if (!pairs.length) return;
      const mem = [...new Set(pairs.flatMap(x => [x.a, x.b]))], sig = mem.join('|');
      if (seen.has(sig)) return; seen.add(sig);
      out.push({ k: e.k, addr: e.addr, ids: mem, pairs, strong: pairs.some(x => x.link.length), big: ids.length > 8, pm });
    });
    out.sort((x, y) => (y.strong - x.strong) || (y.ids.length - x.ids.length) || (x.addr < y.addr ? -1 : 1));
    this._hc = { D, list: out };
    return out;
  },
  badgeFam() {
    const b = document.querySelector('#nav [data-tab=family]'); if (!b) return;
    const n = Store.data ? this.hmCands().length : 0;
    b.textContent = '家庭' + (n ? ` (${n})` : '');
  },

  /* 人頁「檢視提示」：這個人有住址相同、尚待確認的人 */
  addrHints(p) {
    if (!Store.data) return [];
    const mine = this.hmCands().filter(c => c.ids.includes(p.id));
    if (!mine.length) return [];
    const names = [...new Set(mine.flatMap(c => c.ids).filter(x => x !== p.id))];
    return [{ title: `住址相同的 ${names.length} 位，可能是同一家（待確認）`, body: names.slice(0, 6).map(x => this.nm(x)).join('、') + (names.length > 6 ? '…' : ''),
      basis: '依據：地址文字相同；不代表一定是家人，須由你確認。', go: true }];
  },

  /* ---------- 頁面 ---------- */
  homePage() {
    if (this.need()) return;
    const H = this.hm, n = this.hmCands().length;
    if (!H.view) H.view = n ? 'review' : 'group';
    $('#main').innerHTML = `<div class="p360 flow${H.det ? ' det' : ''}">
      <aside class="pside"><div class="stack pstool">
        <div class="bar small"><button class="${H.view === 'review' ? '' : 'ghost'} sm" id="hv-r">待確認 (${n})</button><button class="${H.view === 'group' ? '' : 'ghost'} sm" id="hv-g">家庭與群組</button></div>
         ${this.sfChip('family') ? `<div class="small">${this.sfChip('family')}</div>` : ''}<input id="hq" type="search" placeholder="${H.view === 'review' ? '搜尋 住址／人名' : '搜尋 家庭／群組／成員'}" value="${E(H.q)}"></div>
        <div id="hlist" class="list"></div></aside>
      <div class="pright"><div class="mback"><button class="ghost sm" id="hback">← 回清單</button></div><section id="hright"></section></div>
      <button class="fab" id="fab" title="新增家庭或群組">＋</button>
      <div class="fabpanel" id="fabpanel" hidden><b class="small">新增家庭／群組</b><div class="bar"><select id="gkind"><option>家庭</option><option>群組</option></select><input id="gname" class="grow" placeholder="名稱（例如 王家）"><button id="gadd">新增</button></div>
        <p class="muted small">家庭可以只有一個人；群組裡可以放一群一群的家庭。建好後再加入成員。</p></div></div>`;
    $('#hback').onclick = () => { H.det = false; $('.p360').classList.remove('det'); };
    $('#hv-r').onclick = () => { H.view = 'review'; H.sel = ''; H.det = false; this.homePage(); };
    $('#hv-g').onclick = () => { H.view = 'group'; H.sel = ''; this.homePage(); };
    this.sfBind($('#main'), () => this.homePage());
    $('#hq').oninput = e => { H.q = e.target.value; this.hmList(); };
    this.fabWire();
    $('#gadd').onclick = () => {
      const v = $('#gname').value.trim(); if (!v) return;
      H.sel = Store.addGroup(v, '', $('#gkind').value); H.view = 'group';
    };
    if (H.focus) { const c = this.hmCands().find(x => x.ids.includes(H.focus)); if (c) H.sel = c.k; H.focus = ''; }
    this.hmList();
  },
  hmList() {
    if (!$('#hlist')) return;
    const H = this.hm, D = Store.data, q = H.q.trim().toLowerCase(), box = $('#hlist');
    this.badgeFam();
    const nb = $('#hv-r'); if (nb) nb.textContent = `待確認 (${this.hmCands().length})`;
    if (H.view === 'review') {
      const all = this.hmCands(), arr = all.filter(c => !q || (c.addr + c.ids.map(i => this.nm(i)).join('')).toLowerCase().includes(q));
      if (!arr.some(c => c.k === H.sel)) H.sel = (arr[0] || {}).k || '';
      box.innerHTML = arr.slice(0, 200).map(c => `<div class="row${c.k === H.sel ? ' on' : ''}" data-c="${E(c.k)}"><div><b>${E(c.addr)}</b><div class="small muted">${c.ids.slice(0, 4).map(i => E(this.nm(i))).join('、')}${c.ids.length > 4 ? '…' : ''}</div></div>
        <span class="pct${c.strong ? '' : ' low'}">${c.ids.length} 人${c.strong ? ' ★' : ''}</span></div>`).join('') || '<p class="empty small">沒有待確認的住址相同的人</p>';
      box.querySelectorAll('[data-c]').forEach(r => r.onclick = () => { H.sel = r.dataset.c; H.det = true; $('.p360').classList.add('det'); this.hmList(); });
      this.hmReview(arr.find(c => c.k === H.sel));
    } else {
      const gs = Object.values(D.groups), mm = g => g.members.map(m => this.nm(m.id)).join('');
      const sf = this.sfFor('family'), ok = g => (!sf || sf.has(g.id)) && (!q || (g.name + mm(g)).toLowerCase().includes(q));
      const row = (g, ind) => `<div class="row${g.id === H.sel ? ' on' : ''}" data-g="${E(g.id)}" style="padding-left:${12 + ind * 16}px"><span>${(g.kind || '家庭') === '群組' ? '▦' : '⌂'} ${E(g.name)}</span><span class="pct">${g.members.length} 人</span></div>`;
      const top = gs.filter(g => (g.kind || '家庭') === '群組'), kids = id => gs.filter(g => g.parent === id), loose = gs.filter(g => (g.kind || '家庭') === '家庭' && !(g.parent && D.groups[g.parent]));
      let h = '';
      if (sf) h = gs.filter(g => (g.kind || '家庭') === '家庭' && ok(g)).slice(0, 400).map(g => row(g, 0)).join('');   // 統計篩選：只列符合的家庭
      else {
        top.forEach(g => { const ks = kids(g.id).filter(ok); if (ok(g) || ks.length) h += row(g, 0) + kids(g.id).filter(k => ok(g) || ok(k)).map(k => row(k, 1)).join(''); });
        const lo = loose.filter(ok).sort((x, y) => ((y.members.length > 1) - (x.members.length > 1)) || (x.name < y.name ? -1 : 1));   // 多人家庭在前，單人家庭在後
        h += lo.slice(0, 400).map(g => row(g, 0)).join('') + (lo.length > 400 ? `<p class="muted small" style="padding:6px 12px">…另有 ${(lo.length - 400).toLocaleString()} 個，請用上方搜尋縮小範圍</p>` : '');
      }
      box.innerHTML = h || '<p class="empty small">還沒有家庭或群組。到「待確認」確認，或按右下角 ＋ 新增。</p>';
      box.querySelectorAll('[data-g]').forEach(r => r.onclick = () => { H.sel = r.dataset.g; H.det = true; $('.p360').classList.add('det'); this.hmList(); });
      if (!D.groups[H.sel]) H.sel = '';
      this.hmGroup(D.groups[H.sel]);
    }
  },

  /* 待確認：右側詳情 */
  hmReview(c) {
    const box = $('#hright'), H = this.hm, D = Store.data;
    if (!c) { box.innerHTML = `<div class="card"><h2>待確認</h2><p class="muted small">住址相同、但還沒有放在同一個家庭的人會列在這裡。系統只提示，不會自動建立；請你確認後再建立。</p>${this.hmBulk()}</div>`; this.hmBulkBind(); return; }
    const role = id => { let h = 0, i = 0, b = 0; Object.values(D.policies).forEach(p => { if (p.holder === id) h++; if (p.insured === id) i++; if ((p.beneficiaries || []).includes(id)) b++; }); return { h, i, b }; };
    const rs = Object.fromEntries(c.ids.map(i => [i, role(i)]));
    const lead = [...c.ids].sort((a, b) => rs[b].h - rs[a].h)[0];
    const fams = Object.values(D.groups).filter(g => (g.kind || '家庭') === '家庭' && g.members.some(m => c.ids.includes(m.id)));
    box.innerHTML = `<div class="card"><h2>${E(c.addr)} · ${c.ids.length} 人</h2>
      <p class="small ${c.strong ? '' : 'warnc'}">${c.strong ? '★ 住址相同，而且其中有人同在保單上或已設定關係，比較可能是同一家。' : '只有住址相同；這些人在保單上沒有交集、也沒有設定關係。可能是同住、租屋、同棟或不同家庭，請由你判斷。'}${c.big ? ' 人數很多，可能是公司或機構地址，預設不勾選。' : ''}</p>
      <div class="tablewrap"><table><thead><tr><th></th><th>成員</th><th>年齡</th><th>要保人</th><th>被保險人</th><th>受益人</th><th>已屬家庭</th></tr></thead><tbody>${c.ids.map(id => { const x = D.persons[id] || {}, a = Model.age(x.birth), r = rs[id];
        return `<tr><td><input type="checkbox" data-m="${E(id)}"${c.big ? '' : ' checked'}></td><td><a href="#" data-p="${E(id)}"><b>${E(this.nm(id))}</b></a></td><td>${a != null ? a : '—'}</td><td>${r.h || '—'}</td><td>${r.i || '—'}</td><td>${r.b || '—'}</td>
          <td class="small">${this.famsOf(id).map(g => `<span class="chip gray">${E(g.name)}</span>`).join('') || '<span class="muted">—</span>'}</td></tr>`; }).join('')}</tbody></table></div>
      <details class="small" style="margin-top:8px"><summary>成員之間已知的連結（${c.pairs.filter(x => x.link.length).length} 組有、${c.pairs.filter(x => !x.link.length).length} 組沒有）</summary>
        <ul>${c.pairs.slice(0, 20).map(x => `<li>${E(this.nm(x.a))} ↔ ${E(this.nm(x.b))}：${x.link.length ? E(x.link.join('；')) : '<span class="warnc">只有住址相同</span>'}</li>`).join('')}${c.pairs.length > 20 ? '<li class="muted">…</li>' : ''}</ul></details>
      <div class="bar" style="margin-top:10px"><input id="cname" value="${E(this.nm(lead))}家" size="14"><button id="cok">確認為同一家庭（建立新家庭）</button></div>
      ${fams.length ? `<div class="bar"><select id="cjoin">${fams.map(g => `<option value="${E(g.id)}">${E(g.name)}（${g.members.length} 位）</option>`).join('')}</select><button class="ghost" id="cadd">加入這個家庭</button></div>` : ''}
      <div class="bar"><button class="ghost" id="cno">不是同一家（勾選的人，彼此之後不再提示）</button><span id="cmsg" class="small warnc">${E(H.msg)}</span></div>
      <p class="muted small">「不是同一家」只記在彼此之間，可到「資料 › 改動記錄」回復。地址是文字比對，沒有查地圖；同樓層、同棟不同戶不會被視為相同。</p></div>`;
    this.hmLinks(box);
    const picked = () => [...box.querySelectorAll('[data-m]:checked')].map(x => x.dataset.m);
    const need2 = () => { const m = picked(); if (m.length < 2) { H.msg = '請至少勾選 2 位'; $('#cmsg').textContent = H.msg; return null; } H.msg = ''; return m; };
    $('#cok').onclick = () => {
      const m = need2(); if (!m) return;
      const lid = [...m].sort((a, b) => rs[b].h - rs[a].h)[0], id = Store.addGroup($('#cname').value.trim() || '新家庭', '', '家庭', '', m.map(i => ({ id: i, role: i === lid ? '戶長' : '成員' })));
      H.view = 'group'; H.sel = id; this.homePage();
    };
    if ($('#cadd')) $('#cadd').onclick = () => {
      const m = need2(); if (!m) return; const g = D.groups[$('#cjoin').value];
      const add = m.filter(i => !g.members.some(x => x.id === i)).map(i => ({ id: i, role: '成員' }));
      Store.set('groups', g.id, 'members', [...g.members, ...add]); H.view = 'group'; H.sel = g.id; this.homePage();
    };
    $('#cno').onclick = () => {
      const m = need2(); if (!m) return; const keys = [];
      for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) keys.push(this.pairKey(m[i], m[j]));
      H.msg = ''; Store.dismissPairs(keys);
    };
  },

  /* 還沒有任何家庭的客戶（要保人，或完全沒保單的人）→ 各建一個單人家庭 */
  /* 還沒加入任何「家庭」的人（不分要保人、被保險人、受益人、沒有保單的） */
  hmSingles() {
    const D = Store.data, inFam = new Set();
    Object.values(D.groups).filter(g => (g.kind || '家庭') === '家庭').forEach(g => g.members.forEach(m => inFam.add(m.id)));
    return Object.keys(D.persons).filter(id => !inFam.has(id));
  },
  /* 每個人至少屬於一個家庭：沒有家庭的就各自成為一個單人家庭（自動建立，不寫改動記錄；標 auto）。
     之後這個人被加進其他家庭，單人家庭自動移除。回傳新建的數量。 */
  famAuto() {
    if (!Store.data || this._fa) return 0;
    this._fa = 1;
    try {
      const D = Store.data, gs = Object.values(D.groups).filter(g => (g.kind || '家庭') === '家庭');
      let del = 0;
      gs.filter(g => g.auto && g.members.length === 1).forEach(g => {
        const id = g.members[0].id;
        if (!D.persons[id] || gs.some(o => o !== g && o.members.some(m => m.id === id))) { delete D.groups[g.id]; del++; }
      });
      const ids = this.hmSingles();
      if (ids.length) Store.addGroups(ids.map(id => ({ name: this.nm(id) + '家', members: [{ id, role: '戶長' }], source: '單人家庭', auto: true })), true);
      if (del && !ids.length) this._hc = null;
      return ids.length;
    } finally { this._fa = 0; }
  },
  hmBulk() {
    const D = Store.data, gs = Object.values(D.groups).filter(g => (g.kind || '家庭') === '家庭'), solo = gs.filter(g => g.auto && g.members.length === 1).length;
    return `<p class="muted small">每個人（要保人、被保險人、受益人、沒有保單的）至少屬於一個家庭：沒有家庭的，系統自動各建一個單人家庭（目前 ${solo.toLocaleString()} 個，名稱「○○家」）。把人加進其他家庭時，他的單人家庭會自動移除。</p>`;
  },
  hmBulkBind() {},
  hmLinks(root) {
    root.querySelectorAll('[data-p]').forEach(a => a.onclick = e => { e.preventDefault(); this.sel = a.dataset.p; this.lens = 'family'; this.pq.q = ''; this.pq.all = true; this.pdet = true; this.pv = 'person'; this.show('people'); });
    root.querySelectorAll('[data-gg]').forEach(a => a.onclick = e => { e.preventDefault(); this.hm.sel = a.dataset.gg; this.hmList(); });
  },

  /* 家庭／群組：右側詳情 */
  hmGroup(g) {
    const box = $('#hright'), D = Store.data;
    if (!g) { box.innerHTML = `<div class="card"><h2>家庭與群組</h2><p class="muted small">左邊選一個家庭或群組。家庭＝一群人（可以只有一個人）；群組＝一群一群的家庭。</p>${this.hmBulk()}</div>`; this.hmBulkBind(); return; }
    const isG = (g.kind || '家庭') === '群組', all = Object.values(D.groups);
    const nameBox = `<div class="bar"><b>${isG ? '▦ 群組' : '⌂ 家庭'}</b><input data-f="name" value="${E(g.name)}" size="18"><button class="ghost sm" id="gdel">刪除${isG ? '群組（裡面的家庭保留）' : '家庭'}</button></div>`;
    if (isG) {
      const kids = all.filter(x => x.parent === g.id), free = all.filter(x => (x.kind || '家庭') === '家庭' && !x.parent);
      box.innerHTML = `<div class="card">${nameBox}<p class="muted small">這個群組裡有 ${kids.length} 個家庭、共 ${new Set(kids.flatMap(k => k.members.map(m => m.id))).size} 人。</p>
        <div class="cluster">${kids.map(k => `<div class="gcard"><div class="bar small"><a href="#" data-gg="${E(k.id)}"><b>⌂ ${E(k.name)}</b></a><button class="ghost sm" data-out="${E(k.id)}">移出群組</button></div>
          <div class="small">${k.members.map(m => `<a href="#" data-p="${E(m.id)}">${E(this.nm(m.id))}</a>${m.role && m.role !== '成員' ? `<span class="muted">（${E(m.role)}）</span>` : ''}`).join('、') || '<span class="muted">沒有成員</span>'}</div></div>`).join('') || '<p class="muted small">還沒有家庭放進來。</p>'}</div>
        <div class="bar"><select id="gpick"><option value="">放入一個家庭…</option>${free.map(k => `<option value="${E(k.id)}">${E(k.name)}（${k.members.length} 位）</option>`).join('')}</select><button class="ghost" id="gput">放入</button></div></div>`;
    } else {
      const tops = all.filter(x => (x.kind || '家庭') === '群組'), dl = Object.values(D.persons).filter(p => !g.members.some(m => m.id === p.id)).slice(0, 3000).map(p => `<option value="${E(this.optLabel(p.id))}">`).join('');
      const addrs = new Set(g.members.map(m => this.normAddr(((D.persons[m.id] || {}).addrs || [])[0])).filter(Boolean));
      box.innerHTML = `<div class="card">${nameBox}
        <div class="bar small"><span class="muted">所屬群組</span><select id="gpar"><option value="">（不屬於任何群組）</option>${tops.map(t => `<option value="${E(t.id)}"${g.parent === t.id ? ' selected' : ''}>${E(t.name)}</option>`).join('')}</select>
          ${addrs.size > 1 ? '<span class="chip warn">成員的住址不一致</span>' : ''}</div>
        <div class="tablewrap"><table><thead><tr><th>成員</th><th>角色</th><th>年齡</th><th>住址</th><th></th></tr></thead><tbody>${g.members.map((m, i) => { const x = D.persons[m.id] || {}, a = Model.age(x.birth);
          return `<tr><td><a href="#" data-p="${E(m.id)}"><b>${E(this.nm(m.id))}</b></a></td><td><input data-r="${i}" list="hroles" value="${E(m.role || '')}" size="8"></td><td>${a != null ? a : '—'}</td><td class="small">${E((x.addrs || [])[0] || '—')}</td><td><button class="ghost sm" data-rm="${i}">移出</button></td></tr>`; }).join('') || '<tr><td colspan="5" class="muted">沒有成員</td></tr>'}</tbody></table></div>
        <datalist id="hroles">${this.HROLES.map(r => `<option value="${r}">`).join('')}</datalist>
        <div class="bar" style="margin-top:8px"><input id="gm" list="gml" placeholder="加入成員：姓名或身分證"><datalist id="gml">${dl}</datalist><button id="gmadd">加入</button><span id="gmsg" class="small warnc"></span></div>
        <p class="muted small">成員的「關係」（配偶、子女…）請到各人頁的「家庭與關係」設定；這裡的角色只是這個家庭內的稱呼。</p></div>`;
      $('#gpar').onchange = e => Store.set('groups', g.id, 'parent', e.target.value);
      box.querySelectorAll('[data-r]').forEach(i => i.onchange = () => Store.set('groups', g.id, 'members', g.members.map((m, k) => k === +i.dataset.r ? { ...m, role: i.value.trim() } : m)));
      box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => Store.set('groups', g.id, 'members', g.members.filter((m, k) => k !== +b.dataset.rm)));
      $('#gmadd').onclick = () => {
        const r = this.findPerson($('#gm').value), say = t => $('#gmsg').textContent = t;
        if (r.none) return say('找不到這個人'); if (r.many) return say(`有 ${r.many} 位同名，請改用身分證或「姓名（身分證）」`);
        if (g.members.some(m => m.id === r.id)) return say('已在家庭裡');
        Store.set('groups', g.id, 'members', [...g.members, { id: r.id, role: '成員' }]);
      };
    }
    box.querySelector('[data-f=name]').onchange = e => Store.set('groups', g.id, 'name', e.target.value.trim() || g.name);
    $('#gdel').onclick = () => { this.hm.sel = ''; Store.removeGroup(g.id); };
    box.querySelectorAll('[data-out]').forEach(b => b.onclick = () => Store.set('groups', b.dataset.out, 'parent', ''));
    if ($('#gput')) $('#gput').onclick = () => { const v = $('#gpick').value; if (v) Store.set('groups', v, 'parent', g.id); };
    this.hmLinks(box);
  }
});
/* 資料有任何變動就讓「待確認」重算（只在畫面需要時才算） */
Store.on(() => { App._hc = null; });
