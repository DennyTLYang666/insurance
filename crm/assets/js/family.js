/* 「家庭與關係」視角（概念圖 B、I）：家庭圈矩陣＋人與人的關係（可新增／修改／刪除）＋群組。
 * 關係只存一次（b 是 a 的 {type}），從任一邊看都會顯示對應的稱呼；祖孫、兄弟姊妹等只「推算提示」，不另外存。 */
Object.assign(App, {
  famMsg: '',
  REL_OPTS: ['配偶', '伴侶', '子女', '父母', '兄弟姊妹', '朋友', '同事', '轉介人', '被我轉介的人'],

  /* 家庭圈＝同一張保單上的人 ∪ 直接有關係的人 ∪ 同群組的人 */
  family(id) {
    const D = Store.data, inv = this.involved(id), m = {};
    const get = pid => m[pid] || (m[pid] = { id: pid, holder: 0, insured: 0, bene: 0 });
    get(id);
    inv.all.forEach(no => {
      const p = D.policies[no];
      if (p.holder) get(p.holder).holder++;
      if (p.insured) get(p.insured).insured++;
      (p.beneficiaries || []).forEach(b => get(b).bene++);
    });
    (Store.idx.rel[id] || []).filter(e => this.relOn.family.has(RGROUP[e.label])).forEach(e => get(e.other));
    Object.values(D.groups).filter(g => (g.kind || '家庭') === '家庭' && g.members.some(x => x.id === id)).forEach(g => g.members.forEach(x => get(x.id)));
    const tot = x => x.holder + x.insured + x.bene;
    return Object.values(m).sort((a, b) => (b.id === id) - (a.id === id) || tot(b) - tot(a));
  },

  /* 推算的稱謂（只作提示）：孫輩、祖輩、同一位父母的子女 */
  derived(id) {
    const rel = Store.idx.rel, by = (x, l) => (rel[x] || []).filter(e => e.label === l).map(e => e.other);
    const direct = new Set((rel[id] || []).map(e => e.other)), out = {};
    const put = (o, t) => { if (o !== id && !direct.has(o) && !out[o]) out[o] = t; };
    by(id, '子女').forEach(c => by(c, '子女').forEach(g => put(g, '孫輩（推算）')));
    by(id, '父母').forEach(p => { by(p, '父母').forEach(g => put(g, '祖輩（推算）')); by(p, '子女').forEach(s => put(s, '兄弟姊妹（推算）')); });
    return out;
  },

  /* 依「姓名（ID）」或姓名或身分證找人；回傳 {id} | {none:true} | {many:n} */
  findPerson(text) {
    const D = Store.data, t = text.trim();
    if (!t) return { none: true };
    const m = /[（(]([^（）()]+)[）)]\s*$/.exec(t);
    if (m && D.persons[m[1]]) return { id: m[1] };
    if (D.persons[t.toUpperCase()]) return { id: t.toUpperCase() };
    const hit = Object.values(D.persons).filter(p => p.name === t);
    return hit.length === 1 ? { id: hit[0].id } : hit.length ? { many: hit.length } : { none: true };
  },
  optLabel(id) { const p = Store.data.persons[id]; return `${p.name || '(未填姓名)'}（${id}）`; },

  pFamily(body, p) {
    const D = Store.data, mem = this.family(p.id), dv = this.derived(p.id), rels = Store.idx.rel[p.id] || [], n = v => v || '—';
    const relOf = id => rels.filter(e => e.other === id).map(e => e.label).join('、') || dv[id] || '';
    const groups = Object.values(D.groups).filter(g => g.members.some(x => x.id === p.id));
    const dl = mem.filter(x => x.id !== p.id).map(x => `<option value="${E(this.optLabel(x.id))}">`).join('');
    body.innerHTML = `<div class="sectitle">${E(p.name)} 的家庭圈 · ${mem.length} 位</div>${this.chips('family')}
      <div class="tablewrap"><table><thead><tr><th>成員</th><th>是${E(p.name)}的…</th><th>年齡</th><th>要保人</th><th>被保險人</th><th>受益人</th></tr></thead><tbody>${
        mem.map(m => { const x = D.persons[m.id] || {}, a = Model.age(x.birth), r = relOf(m.id);
          return `<tr${m.id === p.id ? ' class="flag"' : ''}><td><a href="#" data-p="${E(m.id)}"><b>${E(this.nm(m.id))}</b></a> ${Model.isTemp(m.id) && !x.birth ? '<span class="chip gray">尚未建檔</span>' : ''}${a != null && a < 18 ? ' <span class="chip warn">未成年</span>' : ''}</td>
            <td>${m.id === p.id ? '本人' : r ? (/推算/.test(r) ? `<span class="muted">${E(r)}</span>` : E(r)) : '<span class="muted">未設定</span>'}</td>
            <td>${a != null ? a : '—'}</td><td>${n(m.holder)}</td><td>${n(m.insured)}</td><td>${n(m.bene)}</td></tr>`; }).join('')}</tbody></table></div>
      <p class="muted small">數字＝該成員在這位客戶相關保單裡擔任各角色的次數；「（推算）」只是提示，不會存起來。</p>

      <div class="sectitle" style="margin-top:16px">關係（只存一次，兩邊都看得到）</div>
      <div class="tablewrap"><table><thead><tr><th>對象</th><th>關係</th><th>起始</th><th>結束</th><th>備註（口述／文件）</th><th></th></tr></thead><tbody>${
        rels.map(e => `<tr data-rid="${E(e.id)}"><td><a href="#" data-p="${E(e.other)}"><b>${E(this.nm(e.other))}</b></a></td><td><span class="chip${this.relActive(e) ? '' : ' gray'}">${E(this.nm(e.other))} 是 ${E(p.name)} 的${E(e.label)}</span></td>
          <td><input data-rf="start" value="${E(e.start)}" placeholder="如 1992 或 2026-09" size="10"></td><td><input data-rf="end" value="${E(e.end || '')}" placeholder="已結束才填" size="10"></td><td><input data-rf="note" class="wide" value="${E(e.note)}"></td>
          <td><button class="ghost" data-del="${E(e.id)}">刪除</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">還沒有設定關係</td></tr>'}</tbody></table></div>
      <div class="bar" style="margin-top:8px"><span class="muted small">新增：對象</span><input id="rtarget" list="rdl" placeholder="姓名或身分證"><datalist id="rdl">${dl}</datalist>
        <span class="muted small">是${E(p.name)}的</span><select id="rtype">${this.REL_OPTS.map(t => `<option>${t}</option>`).join('')}</select>
        <input id="rstart" placeholder="起始（選填）" size="10"><input id="rnote" placeholder="備註（選填）"><button id="radd">加入</button></div>
      <div id="rmsg" class="small warnc">${E(this.famMsg)}</div>

      <div class="sectitle" style="margin-top:16px">所屬家庭／群組（到「家庭」頁管理）</div>
      <div class="bar small">${groups.map(g => `<a href="#" class="chip" data-hg="${E(g.id)}">${E(g.name)}<span class="muted">（${E(g.kind || '家庭')}・${g.members.length} 位）</span></a>`).join('') || '<span class="muted">還沒有家庭</span>'}
        <button id="gone" class="ghost sm">${groups.some(g => (g.kind || '家庭') === '家庭') ? '另外建立單人家庭' : '建立單人家庭'}</button></div>
      <p class="muted small">家庭可以只有一個人；「家庭」不等於戶籍。群組裡可以放一群一群的家庭。群組與關係是分開的資料。</p>`;
    this.pLinks(body);
    this.bindChips(body, () => this.pBody());
    const say = t => { this.famMsg = t; $('#rmsg').textContent = t; };
    body.querySelectorAll('[data-rf]').forEach(i => i.onchange = () => Store.set('relations', i.closest('tr').dataset.rid, i.dataset.rf, i.value.trim()));
    body.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { this.famMsg = ''; Store.removeRelation(b.dataset.del); });
    const addRel = (target) => {
      const type = $('#rtype').value, start = $('#rstart').value.trim(), note = $('#rnote').value.trim();
      const [a, t, b] = type === '被我轉介的人' ? [target, '轉介人', p.id] : [p.id, type, target];
      const r = Store.addRelation(a, t, b, start, note);
      if (!r.ok) say(r.msg); else this.famMsg = '';
    };
    $('#radd').onclick = () => {
      const txt = $('#rtarget').value, f = this.findPerson(txt);
      if (f.id) return addRel(f.id);
      if (f.many) return say(`有 ${f.many} 位同名的「${txt.trim()}」，請從下拉清單選（含身分證／暫時 ID）`);
      if (!txt.trim()) return say('請輸入對象');
      this.famMsg = `找不到「${txt.trim()}」。`;
      $('#rmsg').innerHTML = `${E(this.famMsg)} <button id="rcreate" class="ghost">建立為新的人（尚未建檔）並加入</button>`;
      $('#rcreate').onclick = () => { const id = Store.addPerson(txt.trim()); this.famMsg = ''; addRel(id); };
    };
    body.querySelectorAll('[data-hg]').forEach(x => x.onclick = e => { e.preventDefault(); this.hm.sel = x.dataset.hg; this.hm.view = 'group'; this.show('family'); });
    $('#gone').onclick = () => { const id = Store.addGroup(p.name + '家', p.id, '家庭', '', [{ id: p.id, role: '戶長' }]); this.hm.sel = id; this.hm.view = 'group'; };
  },
});
