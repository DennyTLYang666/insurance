/* 記憶體中的資料與所有「寫入」的唯一入口：每次修改都記一筆欄位層級的改動記錄（誰、何時、物件、欄位、舊值、新值、來源）。
 * 回復＝把欄位寫回舊值，並再追加一筆記錄（不改寫歷史）。目前只有管理者一種身分。
 * 注意：記錄跟著加密檔存放，不是防竄改的正式稽核；保存年限與稽核要求待法遵確認。 */
const Store = {
  data: null, idx: null, who: '管理者', subs: [], pw: '',
  /* 「有未匯出的修改」：比對目前內容與上次載入／匯出時的內容（不含改動記錄）。改了又改回來＝沒有修改，不提示。 */
  sig() { const D = this.data; return D ? JSON.stringify([D.persons, D.policies, D.relations, Object.values(D.groups || {}).filter(g => !g.auto), D.tasks, D.places, D.dismissed]) : ''; },
  get dirty() { if (!this._touched || !this.data) return false; const k = this.data.log.length + '|' + this._tv; if (this._ck !== k) { this._ck = k; this._cv = this.sig() !== this._base; } return this._cv; },
  set dirty(v) { this._ck = null; this._tv = (this._tv || 0) + 1; if (v) this._touched = true; else { this._touched = false; this._base = this.sig(); } },
  on(f) { this.subs.push(f); },
  emit(k) { this.subs.forEach(f => f(k)); },
  unsaved() { return this.data && this.dirty ? Math.max(1, this.data.log.length - (this.log0 || 0)) : 0; },
  reindex() { this.idx = Model.index(this.data); },
  load(obj) { this.data = Model.upgrade(obj); this.reindex(); this.dirty = false; this.log0 = this.data.log.length; this.file = ''; this.lastExport = ''; this.emit('load'); },
  same(a, b) { return JSON.stringify(a == null ? '' : a) === JSON.stringify(b == null ? '' : b); },
  now() { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 19).replace('T', ' '); },
  _log(obj, field, o, n, source) {
    const L = this.data.log;
    L.push({ id: L.length + 1, ts: this.now(), who: this.who, obj, field, old: o == null ? '' : o, new: n == null ? '' : n, source });
  },
  set(kind, id, field, val, source = '手動') {
    const o = this.data[kind] && this.data[kind][id];
    if (!o || this.same(o[field], val)) return false;
    const old = o[field];
    o[field] = val;
    this._log(kind + '/' + id, field, old, val, source);
    this.dirty = true;
    if (this._mute) { this._mute++; return true; }   // 批次中：最後一次重建索引、通知一次
    if (kind === 'relations' || ['name', 'birth', 'holder', 'insured', 'beneficiaries'].includes(field)) this.reindex();
    this.emit('edit');
    return true;
  },
  /* 批次修改：中間不重建索引、不通知畫面，結束後各做一次（大量回填時快很多） */
  batch(fn) {
    if (this._mute) return fn();
    this._mute = 1;
    try { fn(); } finally { const n = this._mute - 1; this._mute = 0; if (n) { this.reindex(); this.emit('load'); } }
  },
  setMany(kind, ids, field, val, source = '批次') {
    let n = 0;
    for (const id of ids) {
      const o = this.data[kind] && this.data[kind][id];
      if (!o || this.same(o[field], val)) continue;
      const old = o[field]; o[field] = val; this._log(kind + '/' + id, field, old, val, source); n++;
    }
    if (n) { if (kind === 'relations') this.reindex(); this.dirty = true; this.emit('edit'); }
    return n;
  },
  addPerson(name) {
    const id = Model.nextTemp(this.data);
    this.data.persons[id] = Model.newPerson(id, name);
    this._log('persons/' + id, '(新增)', '', name, '手動');
    this.reindex(); this.dirty = true; this.emit('load');
    return id;
  },
  /* 關係：b 是 a 的 {type}；同一對人可以有多種關係，重複（含反方向同義）不重建 */
  addRelation(a, type, b, start = '', note = '') {
    const D = this.data, inv = Model.INVERSE[type];
    if (!inv) return { ok: false, msg: '不認得的關係種類' };
    if (a === b) return { ok: false, msg: '不能跟自己建立關係' };
    const dup = Object.values(D.relations).some(r => r.start === start && ((r.a === a && r.b === b && r.type === type) || (r.a === b && r.b === a && r.type === inv)));
    if (dup) return { ok: false, msg: '這個關係已經存在' };
    const id = Model.nextId(D.relations, 'R');
    D.relations[id] = { id, a, type, b, start, end: '', note };
    this._log('relations/' + id, '(新增)', '', D.relations[id], '手動');
    this.reindex(); this.dirty = true; this.emit('load');
    return { ok: true, id };
  },
  /* 批次新增關係（匯入用）：list 每筆 {a, type, b, start, note}；a、b 為 id，或 {name} 表示建立為「尚未建檔」的人。只重建一次索引、只通知一次。 */
  addRelations(list) {
    const D = this.data; let added = 0, dup = 0, made = 0;
    const idOf = x => { if (typeof x === 'string') return x; const id = Model.nextTemp(D); D.persons[id] = Model.newPerson(id, x.name); this._log('persons/' + id, '(新增)', '', x.name, '匯入'); made++; return id; };
    const seen = new Set(Object.values(D.relations).map(r => [r.a, r.type, r.b, r.start].join('|')));
    for (const r of list) {
      const inv = Model.INVERSE[r.type]; if (!inv) continue;
      const a = idOf(r.a), b = idOf(r.b), st = r.start || '';
      if (a === b) continue;
      const k1 = [a, r.type, b, st].join('|'), k2 = [b, inv, a, st].join('|');
      if (seen.has(k1) || seen.has(k2)) { dup++; continue; }
      seen.add(k1);
      const id = Model.nextId(D.relations, 'R');
      D.relations[id] = { id, a, type: r.type, b, start: st, end: '', note: r.note || '' };
      this._log('relations/' + id, '(新增)', '', D.relations[id], '匯入'); added++;
    }
    if (added || made) { this.reindex(); this.dirty = true; this.emit('load'); }
    return { added, dup, made };
  },
  removeRelation(id) {
    const r = this.data.relations[id]; if (!r) return false;
    this._log('relations/' + id, '(刪除)', r, '', '手動');
    delete this.data.relations[id];
    this.reindex(); this.dirty = true; this.emit('load');
    return true;
  },
  /* 排程：掛在人或保單上；on = {type:'person'|'policy', id} */
  addTask(t) {
    const D = this.data, id = Model.nextId(D.tasks, 'K');
    D.tasks[id] = { id, kind: '自訂', title: '', on: null, due: '', status: '待辦', note: '', owner: '', ...t };
    this._log('tasks/' + id, '(新增)', '', D.tasks[id], '手動');
    this.dirty = true; this.emit('load');
    return id;
  },
  removeTask(id) {
    const t = this.data.tasks[id]; if (!t) return false;
    this._log('tasks/' + id, '(刪除)', t, '', '手動');
    delete this.data.tasks[id]; this.dirty = true; this.emit('load');
    return true;
  },
  /* 跟 set 一樣（有改動記錄），但只更新狀態列、不重畫頁面：在表單裡順手補資料時用，免得填到一半的內容被洗掉 */
  setQuiet(kind, id, field, val, source = '手動') {
    this._mute = 1; let r; try { r = this.set(kind, id, field, val, source); } finally { this._mute = 0; }
    if (r) this.emit('quiet'); return r;
  },
  /* 地點簿（常用地點，別名＋地址／Google 地圖連結）：全客戶共用，見 placebook.js */
  addPlace(o) {
    const D = this.data; if (!D.places) D.places = {};
    const id = Model.nextId(D.places, 'L'); D.places[id] = { id, name: '', addr: '', url: '', note: '', ...o };
    this._log('places/' + id, '(新增)', '', D.places[id], '手動'); this.dirty = true; this.emit('quiet'); return id;   // quiet：只更新狀態列，不重畫頁面（使用者可能正填著表單）
  },
  removePlace(id) {
    const x = this.data.places && this.data.places[id]; if (!x) return false;
    this._log('places/' + id, '(刪除)', x, '', '手動'); delete this.data.places[id]; this.dirty = true; this.emit('quiet'); return true;
  },
  /* 群組：kind＝'家庭'（預設）或 '群組'（裡面有一群一群的家庭，家庭用 parent 指向它）；單人也可以是一個家庭 */
  addGroup(name, leader, kind = '家庭', parent = '', members = null) {
    const D = this.data, id = Model.nextId(D.groups, 'G');
    D.groups[id] = { id, name, kind, parent: kind === '群組' ? '' : parent, members: members || (leader ? [{ id: leader, role: '戶長' }] : []) };
    this._log('groups/' + id, '(新增)', '', D.groups[id], '手動');
    this.dirty = true; this.emit('load');
    return id;
  },
  /* 批次建立（例如為每位客戶各建一個單人家庭）：只通知一次 */
  addGroups(list, quiet) {   // quiet：不寫改動記錄（自動建立的單人家庭，數量多、也不需要回復）
    const D = this.data;
    let base = +Model.nextId(D.groups, 'G').slice(1);
    list.forEach(x => { const id = 'G' + base++; D.groups[id] = { id, name: x.name, kind: x.kind || '家庭', parent: '', members: x.members, ...(x.auto ? { auto: true } : {}) }; if (!quiet) this._log('groups/' + id, '(新增)', '', D.groups[id], x.source || '批次'); });
    if (list.length) { if (!quiet) this.dirty = true; this.emit('load'); }   // 自動單人家庭每次載入都會重新推得，不算「未匯出的修改」
    return list.length;
  },
  removeGroup(id) {
    const g = this.data.groups[id]; if (!g) return false;
    this._log('groups/' + id, '(刪除)', g, '', '手動');
    delete this.data.groups[id];
    Object.values(this.data.groups).forEach(x => { if (x.parent === id) this.set('groups', x.id, 'parent', ''); });
    this.dirty = true; this.emit('load');
    return true;
  },
  /* 「不是同一家」：記下這幾對人，之後不再主動提示（可在改動記錄回復） */
  dismissPairs(keys) {
    const D = this.data; let n = 0;
    keys.forEach(k => { if (D.dismissed[k]) return; D.dismissed[k] = { id: k, at: this.now() }; this._log('dismissed/' + k, '(新增)', '', D.dismissed[k], '手動'); n++; });
    if (n) { this.dirty = true; this.emit('load'); }
    return n;
  },
  revert(ids) {
    let n = 0;
    const L = this.data.log;
    [...ids].sort((a, b) => b - a).forEach(i => {
      const e = L.find(x => x.id === i);
      if (!e) return;
      const [kind, id] = e.obj.split('/');
      if (e.field === '(新增)' || e.field === '(刪除)') {      // 關係／群組的新增與刪除可回復；人的新增不可
        if (!['relations', 'groups', 'tasks', 'places', 'dismissed'].includes(kind)) return;
        if (e.field === '(新增)' && this.data[kind][id]) { delete this.data[kind][id]; this._log(e.obj, '(刪除)', e.new, '', '回復 #' + e.id); n++; }
        else if (e.field === '(刪除)' && !this.data[kind][id]) { this.data[kind][id] = e.old; this._log(e.obj, '(新增)', '', e.old, '回復 #' + e.id); n++; }
        this.reindex(); this.dirty = true;
        return;
      }
      if (this.set(kind, id, e.field, e.old, '回復 #' + e.id)) n++;
    });
    this.emit('load');
    return n;
  },
  async exportFile(pw) { return Vault.seal(this.data, pw); },
  async importFile(buf, pw, name) { this.load(await Vault.open(buf, pw)); this.pw = pw; this.file = name || ''; this.openedAt = this.now(); },
};
