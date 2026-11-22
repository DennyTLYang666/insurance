/* 語音信箱／等回電（掛在拜訪記錄上）
 * 拜訪結果「沒連絡到」時可勾「已留語音信箱」：記錄 v.vm = true，並在排程建一筆種類「回電」的待辦（待辦帶 vm＝拜訪 id，不帶 vref，避免被當成日曆上的拜訪排程）。
 * 目的：客人回電時，查得到「我剛剛留了誰的語音信箱」、電話是多少，不會接到回電卻對不上人。
 * 結案：按「已回電」、之後新增一筆有連絡到的拜訪（自動把這位客人還沒完成的回電標成完成）、改拜訪取消勾選或刪除拜訪。 */
Object.assign(App, {
  /* 這位客人還沒完成的回電待辦 */
  vmOpen(pid) { return Object.values(Store.data.tasks).filter(t => t.kind === '回電' && t.vm && t.status !== '完成' && this.personOf(t.on) === pid).sort((a, b) => String(a.due).localeCompare(String(b.due)) || String(a.id).localeCompare(String(b.id), 'en', { numeric: true })); },
  vmTask(pid, vid) { return Object.values(Store.data.tasks).find(t => t.kind === '回電' && t.vm === vid && this.personOf(t.on) === pid) || null; },
  vmPhones(p) { const sp = Model.phonesSplit(p); return [...(sp.mobiles || []), ...(sp.homes || []), ...(p.workPhones || [])].filter(Boolean); },
  vmCreate(p, vid, ts) {
    const hm = String(ts || '').slice(11, 16);
    return Store.addTask({ kind: '回電', title: `等回電：${p.name}（已留語音信箱${hm ? ' ' + hm : ''}）`, on: { type: 'person', id: p.id }, due: String(ts || Store.now()).slice(0, 10), note: '', vm: vid });   // 電話不存進待辦，顯示時才讀客戶資料（vmInfo），改了號碼也跟著變
  },
  /* 新增、修改拜訪時同步：想要＝結果是沒連絡到且有勾 */
  vmSync(p, vid, want, ts) {
    const t = this.vmTask(p.id, vid);
    if (want && !t) this.vmCreate(p, vid, ts);
    else if (!want && t && t.status !== '完成') Store.removeTask(t.id);
  },
  /* 有連絡到：這位客人還沒完成的回電一併完成 */
  vmReached(p) { const L = this.vmOpen(p.id); L.forEach(t => Store.set('tasks', t.id, 'status', '完成')); if (L.length) this.toast(`已把 ${L.length} 筆「等回電」標成完成。`); return L.length; },
  vmDone(id) { Store.set('tasks', id, 'status', '完成'); },
  vmBannerHtml(p) {
    const L = this.vmOpen(p.id); if (!L.length) return '';
    const ph = this.vmPhones(p), today = this.today();
    return `<div class="vplans vmbox"><div class="sectitle small">等回電（已留語音信箱）</div>${L.map(t => `<div class="vplan" data-vmrow="${E(t.id)}"><b>${E(t.due)}</b> <span class="small ${t.due < today ? 'warnc' : 'muted'}">${E(this.when(t.due))}</span> <span>${E(t.title)}</span>${ph.slice(0, 3).map(x => `<a class="small" href="${E(this.telHref(x))}" title="撥打">${E(x)}</a>`).join(' ')}<span class="grow"></span>${this.snzHtml(t.id)}<button class="sm" data-vmdone="${E(t.id)}" title="對方已回電或已聯絡上">已回電</button><button class="ghost sm" data-vmdel="${E(t.id)}">不用等了</button></div>`).join('')}</div>`;
  },
  vmChip(p, v) {
    if (!v.vm) return '';
    const t = this.vmTask(p.id, v.id);
    return `<span class="chip warn" title="這次沒連絡到，有留語音信箱">語音信箱</span>${t && t.status !== '完成' ? `<button class="ghost sm" data-vmdone="${E(t.id)}" title="對方已回電或已聯絡上">已回電</button>` : t ? '<span class="chip gray">已回電</span>' : ''}`;
  },
  vmHints(p) {
    const L = this.vmOpen(p.id); if (!L.length) return [];
    return [{ title: `${L.length} 筆等回電（已留語音信箱）`, body: L.map(t => `${t.due} ${(t.title.match(/（(.*)）/) || [, ''])[1]}`).slice(0, 3).join('；') + '。對方回電或聯絡上後，到「拜訪記錄」按「已回電」。', basis: '依據：拜訪記錄的語音信箱' }];
  },
  /* 排程頁快速入口：只看還沒完成的回電（清單） */
  vmCount() { return Object.values(Store.data.tasks).filter(t => t.kind === '回電' && t.status !== '完成').length; },
  vmShowList() { const S = this.sc; S.kinds = new Set(['回電']); S.view = 'list'; S.days = 180; if (S.vf && S.vf.list) S.vf.list.st = new Set(['待辦', '進行中']); this.tab = 'schedule'; this.render(); },
});
