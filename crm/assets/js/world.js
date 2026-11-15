/* 「世界」視角（概念圖 J）：從一個人的角度，看他身邊的人（一層／兩層）、保單上的往來、他在別人保單裡的位置、群組與服務來源。
 * 關係可依「種類」勾選要不要顯示（視角的關係白名單，概念圖 K 的雛形）：同一份資料，不同視角只看該看的關係。
 * 兩層只經由「家人、配偶」（配偶、伴侶、親子、兄弟姊妹）到達，並標明來源路徑；不推算稱謂，避免把不確定的當成事實。 */
const RGROUP = { 配偶: '配偶', 伴侶: '伴侶', 子女: '親子', 父母: '親子', 兄弟姊妹: '兄弟姊妹', 朋友: '朋友', 同事: '同事', 轉介人: '轉介', 被轉介人: '轉介' };
const RGROUPS = ['配偶', '伴侶', '親子', '兄弟姊妹', '朋友', '同事', '轉介'];
const FAMILY_G = new Set(['配偶', '伴侶', '親子', '兄弟姊妹']);

Object.assign(App, {
  relOn: { family: new Set(FAMILY_G), world: new Set(RGROUPS) },
  wd: 1,

  chips(kind) {
    return `<div class="bar small"><span class="muted">${kind === 'family' ? '家庭圈納入的關係：' : '顯示的關係：'}</span>${RGROUPS.map(g =>
      `<label class="chk"><input type="checkbox" data-rg="${kind}:${g}"${this.relOn[kind].has(g) ? ' checked' : ''}>${g}</label>`).join('')}</div>`;
  },
  bindChips(root, redraw) {
    root.querySelectorAll('[data-rg]').forEach(c => c.onchange = () => {
      const [k, g] = c.dataset.rg.split(':');
      if (c.checked) this.relOn[k].add(g); else this.relOn[k].delete(g);
      redraw();
    });
  },
  endKey(s) { const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec((s || '').trim()); return m ? `${m[1]}-${m[2] || '12'}-${m[3] || '31'}` : s; },
  relActive(e) { return !e.end || this.endKey(e.end) >= Store.now().slice(0, 10); },

  /* 世界的每一列：{id, rels:[{t,on}], via, l2, pol} */
  worldRows(id, depth) {
    const ix = Store.idx, on = this.relOn.world, rows = new Map();
    const row = pid => rows.get(pid) || (rows.set(pid, { id: pid, rels: [], via: '', l2: false }), rows.get(pid));
    const span = e => e.start ? `（${e.start}${e.end ? '–' + e.end : ' 起'}）` : (e.end ? `（至 ${e.end}）` : '');
    (ix.rel[id] || []).filter(e => on.has(RGROUP[e.label])).forEach(e => row(e.other).rels.push({ t: e.label + span(e), on: this.relActive(e) }));
    this.family(id).forEach(m => { if (m.id !== id && (m.holder || m.insured || m.bene)) row(m.id); });   // 只有保單往來的人
    if (depth === 2) {
      [...rows.values()].filter(r => (ix.rel[id] || []).some(e => e.other === r.id && FAMILY_G.has(RGROUP[e.label]) && this.relActive(e))).forEach(f => {
        (ix.rel[f.id] || []).filter(e => FAMILY_G.has(RGROUP[e.label]) && e.other !== id && !rows.has(e.other)).forEach(e => {
          const r = row(e.other); r.l2 = true; r.via = this.nm(f.id);
          r.rels.push({ t: `是${this.nm(f.id)}的${e.label}（經由 ${this.nm(f.id)}）`, on: this.relActive(e) });
        });
      });
    }
    return [...rows.values()].sort((a, b) => (a.l2 - b.l2) || (b.rels.length - a.rels.length) || this.nm(a.id).localeCompare(this.nm(b.id), 'zh-Hant'));
  },
  sharedText(me, other) {
    const D = Store.data, a = new Set(this.involved(me).all), nos = this.involved(other).all.filter(n => a.has(n));
    if (!nos.length) return '無';
    const cnt = (id) => { const c = { holder: 0, insured: 0, bene: 0 }; nos.forEach(n => { const p = D.policies[n]; if (p.holder === id) c.holder++; if (p.insured === id) c.insured++; if ((p.beneficiaries || []).includes(id)) c.bene++; }); return c; };
    const f = c => Object.entries(ROLE).filter(([k]) => c[k]).map(([k, v]) => `${v}${c[k]}`).join('、') || '—';
    return `共 ${nos.length} 張（${nos.slice(0, 3).join('、')}${nos.length > 3 ? '…' : ''}）：對方 ${f(cnt(other))}；本人 ${f(cnt(me))}`;
  },

  pWorld(body, p) {
    const D = Store.data, inv = this.involved(p.id), rows = this.worldRows(p.id, this.wd);
    const isCust = id => this.involved(id).holder.length > 0;
    const custTxt = id => { const x = D.persons[id] || {}; return isCust(id) ? '是' : (Model.isTemp(id) && !x.birth ? '否（未建檔）' : '否'); };
    // 誰的世界裡有我：把我列為受益人的要保人
    const whoBene = {};
    inv.bene.forEach(no => { const h = D.policies[no].holder; if (h && h !== p.id) (whoBene[h] || (whoBene[h] = [])).push(no); });
    const groups = Object.values(D.groups).filter(g => g.members.some(x => x.id === p.id));
    const owners = [...new Set(inv.holder.map(no => D.policies[no].owner || '未填（視為管理者）'))], dealers = [...new Set(inv.holder.map(no => D.policies[no].dealer).filter(Boolean))];
    const list = (arr, n = 6) => arr.slice(0, n).join('、') + (arr.length > n ? '…' : '');
    const card = (t, lines) => `<div class="card"><div class="sectitle">${t}</div>${lines.map(l => `<div class="small">${l}</div>`).join('') || '<div class="small muted">無</div>'}</div>`;
    body.innerHTML = `<div class="bar"><div class="sectitle" style="margin:0">${E(p.name)} 的世界</div>
        <span class="grow"></span><button class="${this.wd === 1 ? '' : 'ghost'}" data-wd="1">一層</button><button class="${this.wd === 2 ? '' : 'ghost'}" data-wd="2">兩層（含家人的家人）</button></div>
      ${this.chips('world')}
      <div class="world"><div><div class="tablewrap"><table><thead><tr><th>對象</th><th>關係（可有多種）</th><th>保單上的往來</th><th>客戶？</th></tr></thead><tbody>${
        rows.map(r => `<tr${r.l2 ? ' class="l2"' : ''}><td><a href="#" data-p="${E(r.id)}"><b>${E(this.nm(r.id))}</b></a></td>
          <td>${r.rels.map(x => `<span class="${x.on ? 'tagon' : 'tagoff'}">${E(x.t)}</span>`).join(' ') || '<span class="muted small">只有保單往來</span>'}</td>
          <td class="small wrapc">${E(this.sharedText(p.id, r.id))}</td><td>${custTxt(r.id)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">還沒有關係或保單往來的人</td></tr>'}</tbody></table></div>
        <p class="muted small">深色＝現在仍有效；淺灰＝已結束（關係有填「結束」日期）。兩層只列經由家人、配偶到達的人，並標明路徑。「只有保單往來」＝沒設定關係、但同在一張保單上。</p></div>
      <div>${card('我在保單裡', Object.entries(ROLE).map(([k, v]) => `${v} ${inv[k].length} 張${inv[k].length ? '（' + list(inv[k]) + '）' : ''}`))}
        ${card('誰的世界裡有我', Object.entries(whoBene).map(([h, nos]) => `${E(this.nm(h))}：把我列為 ${E(list(nos, 3))} 的受益人`))}
        ${card('所屬群組', groups.map(g => `${E(g.name)}（${E((g.members.find(x => x.id === p.id) || {}).role || '成員')}）`))}
        ${card('服務與來源', [`負責業務：${E(owners.join('、') || '—')}`, `成交業務：${E(dealers.join('、') || '未填')}`, ...(p.status ? [`客戶狀態：${E(p.status)}`] : []), ...Object.entries(p.extra || {}).map(([k, v]) => `${E(k)}：${E(v)}`)])}</div></div>`;
    this.pLinks(body);
    body.querySelectorAll('[data-wd]').forEach(b => b.onclick = () => { this.wd = +b.dataset.wd; this.pWorld(body, p); });
    this.bindChips(body, () => this.pWorld(body, p));
  },
});
