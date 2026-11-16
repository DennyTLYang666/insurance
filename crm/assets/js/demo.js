/* 示範資料：全部是虛構的人名與號碼，只用來試操作，與任何真實客戶無關。 */
const Demo = {
  make(n = 40) {
    let s = 12345; const rnd = k => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s % k; };
    const sur = ['王', '李', '張', '劉', '陳', '楊', '黃', '趙', '周', '吳'], giv = ['小明', '雅婷', '志豪', '怡君', '家豪', '淑芬', '建宏', '美玲', '俊傑', '宜蓁'];
    const D = Model.blank(), road = ['中正路', '文化路', '復興路', '民權路'];
    const idOf = i => 'A1' + String(10000000 + i * 137).slice(0, 8);
    for (let i = 0; i < n; i++) {
      const id = i % 7 === 0 ? 'T' + (i + 1) : idOf(i);
      const hasTel = i % 5 !== 0, hasAddr = i % 4 !== 0;
      D.persons[id] = Model.newPerson(id, sur[rnd(10)] + giv[rnd(10)], { birth: i % 6 === 0 ? '' : `${1950 + rnd(50)}-0${1 + rnd(9)}-1${rnd(9)}`,
        gender: i % 3 === 0 ? '' : rnd(2) ? '男' : '女', phones: hasTel ? ['09' + String(10000000 + rnd(89999999))].concat(i % 8 === 0 ? ['03-' + String(1000000 + rnd(8999999))] : []) : [],
        addrs: hasAddr ? ['桃園市桃園區' + road[rnd(4)] + (1 + rnd(300)) + '號'] : [], others: i % 9 === 0 ? ['demo@example.com'] : [],
        status: ['潛在', '成交', '已歸檔'][rnd(3)], source: ['自己開發', '轉介', '原業務員離職'][rnd(3)], occGrade: String(1 + rnd(4)), jobs: [{ occupation: ['工程師', '教師', '店員', '會計'][rnd(4)], company: '', title: '', desc: '' }],
        line: i % 4 === 0 ? 'demo_line' + i : '', custNo: 'D' + String(100000 + i),
        note: i % 7 === 0 ? (i % 14 === 0 ? '身分證 A12****789，生日 1980/05/**，電話常不通' : '生日 1975/**/12，偏好晚上聯絡') : i % 5 === 0 ? '轉介自朋友，喜歡 LINE 聯絡' : '' });
    }
    const ids = Object.keys(D.persons);
    for (let i = 0; i < n * 1.5; i++) {
      const no = 'G' + String(900000000 + i * 31).slice(0, 9), h = ids[rnd(ids.length)];
      D.policies[no] = { no, holder: h, insured: rnd(3) ? h : ids[rnd(ids.length)], beneficiaries: [ids[rnd(ids.length)]],
        status: '有效', start: `20${10 + rnd(15)}-0${1 + rnd(9)}-01`, payMode: ['年繳', '月繳'][rnd(2)],
        items: [{ name: '示範終身壽險', amount: (1 + rnd(9)) * 100 + '萬' }], dealer: i % 3 === 0 ? '業務甲' : '', owner: '', extra: {} };
    }
    return D;
  },
};
