/* 人頁的「地址」區：每個地址有現況確認、座標（可連動地圖）、舊地址記錄；公司地址也可連動地圖。
 * 資料：p.addrs[]（第 0 筆＝主要地址，其餘程式沿用）、p.addrInfo{地址:{st,note,geo}}、p.addrHist[]（舊地址記錄，新的在前）、jobs[i].addr／geo。
 * 座標跟著地址走：換主要地址時，p.geo 會換成新主要地址的座標（見 Model.addrSnap／addrPatch）。 */
Object.assign(App, {
  _ach: null,   // 進行中的地址變更 { pid, i, kind: 'edit'|'del', val }

  addrBoxHtml(p) {
    const list = p.addrs || [], ch = this._ach && this._ach.pid === p.id ? this._ach : null, fam = this.famNames(p);
    const rows = list.map((a, i) => this.addrRowHtml(p, a, i, ch && ch.i === i ? ch : null, fam)).join('');
    const blank = this._anew === p.id ? this.addrRowHtml(p, '', list.length, null, fam) : '';
    const H = p.addrHist || [];
    return `${rows || (blank ? '' : '<div class="muted small">尚未填寫地址</div>')}${blank}
      <div class="bar" style="margin:4px 0 0"><button type="button" class="ghost sm" id="aadd">＋ 新增地址</button></div>
      <datalist id="afam">${fam.map(n => `<option value="${E(n)}">`).join('')}</datalist>
      ${H.length ? `<details class="ahist" id="ahist"${this._ahopen ? ' open' : ''}><summary><b>舊地址記錄（${H.length}）</b></summary><div class="tablewrap"><table><thead><tr><th>地址</th><th>變更日期</th><th>原因</th><th>當時現況</th><th>備註</th><th></th></tr></thead><tbody>${H.map((h, i) => `<tr><td>${E(h.a)}${Model.geoValid(h.geo) ? ' <span class="chip gray" title="保留了當時的座標">有座標</span>' : ''}</td><td>${E(h.at || '')}</td><td>${E(h.why || '')}</td><td>${E(Model.addrStName(h.st || ''))}${h.who ? '：' + E(h.who) : ''}</td><td class="small">${E(h.note || '')}</td><td><button type="button" class="ghost sm" data-ahdel="${i}" title="刪除這筆記錄">✕</button></td></tr>`).join('')}</tbody></table></div></details>` : ''}`;
  },
  /* 同家庭成員姓名（填「誰還住這」用） */
  famNames(p) { try { return (this.family(p.id) || []).filter(m => m.id !== p.id).map(m => this.nm(m.id)).filter(Boolean); } catch (e) { return []; } },
  addrGeoNote(p, tgt) {
    const g = Model.placeGeo(p, tgt), a = Model.placeAddr(p, tgt);
    if (Model.geoValid(g)) return `<span class="chip">📍 已有座標</span>`;
    const o = this.geoOf({ addrs: [a], geo: null, circle: '' });
    return o.city ? `<span class="muted small">尚無座標（地圖上以「${E(o.city + o.dist)}」中心表示）</span>` : '<span class="muted small">地址解析不出縣市區，無法定位</span>';
  },
  addrRowHtml(p, a, i, ch, fam) {
    const info = (p.addrInfo || {})[a] || {}, st = info.st || '', tgt = i === 0 ? '' : 'a:' + a, isNew = !a;
    const stc = { '': 'gray', '住': '', '家人': 'warn', '離': 'bad' }[st] || '';
    const sel = `<select data-ast="${i}" title="現況確認：預設未確認">${Model.ADDR_ST.map(([k, n]) => `<option value="${E(k)}"${k === st ? ' selected' : ''}>${E(n)}</option>`).join('')}</select>`;
    const more = st === '家人' ? `<input data-anote="${i}" list="afam" size="18" placeholder="誰還住這（家人姓名）" value="${E(info.note || '')}">`
      : st === '離' ? `<input data-anote="${i}" size="22" placeholder="搬去哪／備註（可空白）" value="${E(info.note || '')}">` : '';
    const panel = ch ? this.addrPanelHtml(p, a, ch) : '';
    return `<div class="arow" data-ar="${i}"><div class="bar" style="margin:0 0 2px">
        ${i === 0 && a ? '<span class="chip">主要</span>' : a ? `<button type="button" class="ghost sm" data-aprim="${i}" title="把這個地址設為主要地址（座標會一起換）">設為主要</button>` : ''}
        <input data-ai="${i}" size="34" placeholder="地址" value="${E(a)}">${a ? sel : ''}${a && st !== '' ? `<span class="chip ${stc}">${E(Model.addrStName(st))}</span>` : ''}${more}
        ${a ? `<button type="button" class="ghost sm" data-amap="${i}" title="地圖移到這個地址">📍 在地圖上看</button><button type="button" class="ghost sm" data-apin="${i}" title="到地圖點一下標出位置">標位置</button><button type="button" class="ghost sm" data-adel="${i}" title="刪除或移到舊地址記錄">✕</button>` : ''}</div>
      ${a ? `<div class="bar small" style="margin:0 0 6px 4px">${this.addrGeoNote(p, tgt)}<input data-agx="${i}" size="22" placeholder="貼上座標 24.99, 121.30" title="可從 Google 地圖複製座標貼上" value="${E((g => Model.geoValid(g) ? g.lat + ', ' + g.lng : '')(Model.placeGeo(p, tgt)))}"></div>` : (isNew ? '<div class="muted small" style="margin-left:4px">輸入後離開欄位即存入</div>' : '')}
      ${panel}</div>`;
  },
  addrPanelHtml(p, a, ch) {
    const today = Store.now().slice(0, 10), del = ch.kind === 'del', nv = ch.val;
    return `<div class="achg card small"><div><b>${del ? '刪除地址' : '地址變更'}</b>：${E(a)}${del ? '' : ' → ' + E(nv)}</div>
      <div class="bar" style="margin:4px 0"><label>原因 <select id="awhy">${(del ? ['搬離', '地址錯誤', '其他'] : Model.ADDR_WHY).map(x => `<option>${x}</option>`).join('')}</select></label><label>日期 <input id="aat" type="date" value="${today}"></label><input id="anote" size="22" placeholder="備註（可空白）"></div>
      <div id="astay" class="bar" style="margin:4px 0"><label>原地址現況 <select id="astsel"><option value="離">全家都搬走（原地址只留在舊地址記錄）</option><option value="家人">本人搬走，家人仍住（原地址保留，標註）</option></select></label><input id="awho" list="afam" size="16" placeholder="誰還住這（家人姓名）"></div>
      <div class="bar" style="margin:4px 0 0"><button type="button" id="aok">${del ? '確定' : '記錄舊地址並變更'}</button>${del ? '<button type="button" class="ghost" id="aplain">直接刪除，不記錄</button>' : '<button type="button" class="ghost" id="aplain">只是補字／改錯字，不記錄</button>'}<button type="button" class="ghost" id="acx">取消</button></div></div>`;
  },
  addrMount(box, p, onGeo) {
    const D = () => Store.data.persons[p.id] || p, pp = () => D();
    const draw = () => { box.innerHTML = this.addrBoxHtml(pp()); bind(); };
    const apply = (list, m, extra) => {   // 一次寫入地址、現況、座標（與舊地址記錄）
      const q = pp(), patch = Model.addrPatch(q, list, m);
      Store.batch(() => {
        Object.entries(patch).forEach(([k, v]) => Store.set('persons', q.id, k, v));
        if (extra) Store.set('persons', q.id, 'addrHist', extra);
      });
      if (onGeo) onGeo();
    };
    const hist = (q, o) => [{ a: o.a, at: o.at, why: o.why, st: o.st || '', who: o.who || '', note: o.note || '', geo: o.geo || null, to: o.to || '' }, ...(q.addrHist || [])];
    const bind = () => {
      const q = pp(), list = q.addrs || [];
      box.querySelectorAll('[data-ai]').forEach(inp => inp.onchange = () => {
        const i = +inp.dataset.ai, v = inp.value.trim().replace(/\s+/g, ''), old = list[i] || '';
        if (v === old) return;
        if (list.some((x, k) => k !== i && x === v)) { this.toast('這個地址已經在清單裡了。'); inp.value = old; return; }
        if (!old) { this._anew = ''; if (!v) { draw(); return; } const m = Model.addrSnap(q); if (!list.length && q.geo) m[v] = { geo: q.geo }; apply([...list, v], m); draw(); return; }
        this._ach = { pid: q.id, i, kind: v ? 'edit' : 'del', val: v }; draw();
      });
      box.querySelectorAll('[data-ast]').forEach(s => s.onchange = () => {
        const i = +s.dataset.ast, a = list[i], m = Model.addrSnap(q); m[a] = { ...(m[a] || {}), st: s.value }; apply(list, m); draw();
      });
      box.querySelectorAll('[data-anote]').forEach(inp => inp.onchange = () => {
        const i = +inp.dataset.anote, a = list[i], m = Model.addrSnap(q); m[a] = { ...(m[a] || {}), note: inp.value.trim() }; apply(list, m);
      });
      box.querySelectorAll('[data-aprim]').forEach(b => b.onclick = () => {
        const i = +b.dataset.aprim, m = Model.addrSnap(q), nl = [list[i], ...list.filter((_, k) => k !== i)]; apply(nl, m); draw();
      });
      box.querySelectorAll('[data-agx]').forEach(inp => inp.onchange = () => {
        const i = +inp.dataset.agx, a = list[i], tgt = i === 0 ? '' : 'a:' + a, v = inp.value.trim();
        if (!v) { const pt = Model.placeGeoPatch(q, tgt, null); if (pt) Store.set('persons', q.id, pt[0], pt[1]); draw(); if (onGeo) onGeo(); return; }
        const ll = Model.parseLL(v); if (!ll) { this.toast('座標格式不對，請貼上像「24.99, 121.30」（緯度, 經度，台灣範圍內）。'); draw(); return; }
        const old = Model.placeGeo(q, tgt) || {}, pt = Model.placeGeoPatch(q, tgt, { ...old, ...ll, src: '手動' }); Store.set('persons', q.id, pt[0], pt[1]); draw(); if (onGeo) onGeo();
      });
      box.querySelectorAll('[data-amap]').forEach(b => b.onclick = () => this.personToMap(q.id, +b.dataset.amap === 0 ? '' : 'a:' + list[+b.dataset.amap]));
      box.querySelectorAll('[data-apin]').forEach(b => b.onclick = () => { const t = +b.dataset.apin === 0 ? '' : 'a:' + list[+b.dataset.apin]; this.personToMap(q.id, t); this.mpPin(q.id, t); });
      box.querySelectorAll('[data-adel]').forEach(b => b.onclick = () => { this._ach = { pid: q.id, i: +b.dataset.adel, kind: 'del', val: '' }; draw(); });
      const add = box.querySelector('#aadd'); if (add) add.onclick = () => { this._anew = q.id; draw(); const n = box.querySelector(`[data-ai="${list.length}"]`); if (n) n.focus(); };
      box.querySelectorAll('[data-ahdel]').forEach(b => b.onclick = () => { const h = (q.addrHist || []).filter((_, k) => k !== +b.dataset.ahdel); Store.set('persons', q.id, 'addrHist', h); this._ahopen = true; draw(); });
      const hd = box.querySelector('#ahist'); if (hd) hd.ontoggle = () => { this._ahopen = hd.open; };
      /* 變更／刪除的確認面板 */
      const ch = this._ach && this._ach.pid === q.id ? this._ach : null;
      if (ch) {
        const why = box.querySelector('#awhy'), stay = box.querySelector('#astay'), sync = () => { stay.style.display = (ch.kind === 'edit' ? why.value === '搬家' : why.value === '搬離') ? '' : 'none'; };
        why.onchange = sync; sync();
        box.querySelector('#acx').onclick = () => { this._ach = null; draw(); };
        box.querySelector('#aplain').onclick = () => {   // 不記錄：改字就沿用原現況與座標；刪除就直接移掉
          const m = Model.addrSnap(q), a = list[ch.i];
          if (ch.kind === 'edit') { m[ch.val] = m[a]; const nl = list.map((x, k) => k === ch.i ? ch.val : x); this._ach = null; apply(nl, m); }
          else { const nl = list.filter((_, k) => k !== ch.i); this._ach = null; apply(nl, m); }
          draw();
        };
        box.querySelector('#aok').onclick = () => {
          const m = Model.addrSnap(q), a = list[ch.i], o = m[a] || {}, W = why.value, at = box.querySelector('#aat').value || Store.now().slice(0, 10), note = box.querySelector('#anote').value.trim();
          const moved = ch.kind === 'edit' ? W === '搬家' : W === '搬離', keep = moved && box.querySelector('#astsel').value === '家人', who = keep ? box.querySelector('#awho').value.trim() : '';
          const st = moved ? (keep ? '家人' : '離') : (o.st || '');
          const h = hist(q, { a, at, why: W, st, who, note, geo: o.geo || null, to: ch.val || '' });
          let nl;
          if (ch.kind === 'edit') {
            if (keep) {   // 本人搬走、家人仍住：原地址留在清單（標註），新地址放第一個
              m[a] = { ...o, st: '家人', note: who }; m[ch.val] = {}; nl = [ch.val, ...list];
            } else {
              nl = list.map((x, k) => k === ch.i ? ch.val : x);
              m[ch.val] = W === '搬家' || W === '其他' ? {} : W === '門牌整編' ? { st: o.st, note: o.note, geo: o.geo } : { st: o.st, note: o.note };
              if (nl.indexOf(a) < 0) delete m[a];
            }
          } else { nl = list.filter((_, k) => k !== ch.i); if (keep) { /* 刪除時選家人仍住：視為保留原地址 */ nl = list.slice(); m[a] = { ...o, st: '家人', note: who }; } else delete m[a]; }
          this._ach = null; this._ahopen = true; apply(nl, m, h); draw();
        };
      }
    };
    draw();
  },

  /* 公司地址：任職資料每一筆的地址／座標；回傳要放進 jobbox 的 html */
  jobAddrHtml(p, j, i) {
    const g = j.geo, ok = Model.geoValid(g), o = this.geoOf({ addrs: [j.addr || ''], geo: null, circle: '' });
    return `<div class="bar small" style="margin:0 0 4px"><input data-jf="addr" value="${E(j.addr || '')}" placeholder="公司地址" size="34">
      ${j.addr ? `<button type="button" class="ghost sm" data-jmap="${i}" title="地圖移到公司">📍 在地圖上看</button><button type="button" class="ghost sm" data-jpin="${i}">標位置</button>
      ${ok ? '<span class="chip">📍 已有座標</span>' : `<span class="muted small">${o.city ? '尚無座標（地圖以「' + E(o.city + o.dist) + '」中心表示）' : '地址解析不出縣市區'}</span>`}
      <input data-jgx="${i}" size="22" placeholder="貼上座標 24.99, 121.30" value="${E(ok ? g.lat + ', ' + g.lng : '')}">` : ''}</div>`;
  },
});
