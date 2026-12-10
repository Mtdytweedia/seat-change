// =============================================================
// stress-test.mjs ― 席を決める仕組みを「何百回も」試す動作確認
// -------------------------------------------------------------
// 使い方：リポジトリのフォルダで   node tests/stress-test.mjs
//   （回数を減らして速く試すとき：  node tests/stress-test.mjs quick ）
//
// 仮の名前（生徒01〜36、男子19・女子17）だけを使います。本物の名前は使いません。
//
// このテストでは、アプリの checkChart（条件チェック）とは別に、
// ここで新しく書いた「もう1つの条件チェック」(independentCheck) を使います。
// 同じ関数どうしで確かめると、両方に同じ誤りがあったとき気づけないためです。
//
// 確かめること
//   A. 「必ず決められる条件」をランダムに何百通りも作り、毎回きちんと決まるか
//      （先にランダムな正解の座席表を作り、それが守っている条件だけを登録する
//        ＝ 答えが必ずある問題になる）
//   B. 「どうやっても無理な条件」で、ok:false と日本語の原因が出るか
//   C. 公平さ：条件のない生徒が、どの席にもまんべんなく来るか
//   D. 時間：タブレットで待たされない速さか
//   E. 欠席（active:false）や 36人より少ないときも正しく動くか
// =============================================================

globalThis.localStorage = { getItem: () => null, setItem: () => {} };

const { makeSampleRoster, emptyConstraints } = await import('../js/storage.js');
const { solveSeats, checkChart } = await import('../js/seat-solver.js');

const QUICK = process.argv.includes('quick');
const ROWS = 6;
const COLS = 6;
const settings = { rows: ROWS, cols: COLS };

// ---------- 結果の表示 ----------
let failed = 0;
const check = (ok, label, detail) => {
  console.log(`${ok ? '✔' : '✘'} ${label}`);
  if (!ok) {
    failed++;
    if (detail !== undefined) console.log('   くわしく：', typeof detail === 'string' ? detail : JSON.stringify(detail, null, 1).slice(0, 1500));
  }
};

// ---------- 再現できる乱数（失敗したとき同じ問題をもう一度作れる） ----------
function makeRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length)];
function shuffle(rnd, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ---------- もう1つの条件チェック（アプリのコードを使わずに書いたもの） ----------
// 戻り値：やぶっている条件の説明の配列（守れていれば []）
function independentCheck(seats, roster, c) {
  const out = [];
  const active = roster.students.filter((s) => s.active !== false);
  const activeIds = new Set(active.map((s) => s.id));
  const pos = new Map();
  if (seats.length !== ROWS) out.push(`行の数が${seats.length}`);
  for (let r = 0; r < seats.length; r++) {
    if (seats[r].length !== COLS) out.push(`${r + 1}行目の列の数が${seats[r].length}`);
    for (let k = 0; k < seats[r].length; k++) {
      const id = seats[r][k];
      if (id == null) continue;
      if (pos.has(id)) out.push(`${id} が2回`);
      if (!activeIds.has(id)) out.push(`${id} は席替えに入らない生徒なのに席がある`);
      pos.set(id, [r + 1, k + 1]);
    }
  }
  for (const id of activeIds) if (!pos.has(id)) out.push(`${id} の席がない`);
  const dist = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
  for (const x of c.fixedSeats) {
    const p = pos.get(x.studentId);
    if (p && (p[0] !== x.row || p[1] !== x.col)) out.push(`指定席やぶり ${x.studentId}`);
  }
  for (const x of c.frontRows) {
    const p = pos.get(x.studentId);
    if (p && p[0] > (x.maxRow || 2)) out.push(`前の席やぶり ${x.studentId} 行${p[0]}`);
  }
  for (const x of c.backRows || []) {
    const p = pos.get(x.studentId);
    if (p && p[0] <= ROWS - (x.rowCount || 1)) out.push(`後ろの席やぶり ${x.studentId} 行${p[0]}`);
  }
  for (const x of c.edgeColumns) {
    const p = pos.get(x.studentId);
    if (!p) continue;
    const ok = x.side === 'hallway' ? p[1] === 1 : x.side === 'window' ? p[1] === COLS : p[1] === 1 || p[1] === COLS;
    if (!ok) out.push(`端の列やぶり ${x.studentId} ${x.side} 列${p[1]}`);
  }
  for (const x of c.apart) {
    const p = pos.get(x.a);
    const q = pos.get(x.b);
    if (p && q && dist(p, q) <= 1) out.push(`離したいのに隣 ${x.a} ${x.b}`);
  }
  for (const x of c.near) {
    const p = pos.get(x.a);
    const q = pos.get(x.b);
    if (p && q && dist(p, q) > (x.maxDistance || 2)) out.push(`近くのはずが離れている ${x.a} ${x.b}`);
  }
  return out;
}

// ---------- 「答えが必ずある」条件をランダムに作る ----------
// level：条件の多さ（'light' 少し / 'medium' ふつう / 'heavy' かなり多い）
function plantedProblem(rnd, roster, level) {
  const ids = roster.students.filter((s) => s.active !== false).map((s) => s.id);
  // 正解の座席表（ランダム）
  const seatsList = [];
  for (let r = 1; r <= ROWS; r++) for (let k = 1; k <= COLS; k++) seatsList.push([r, k]);
  shuffle(rnd, seatsList);
  const at = new Map(ids.map((id, i) => [id, seatsList[i]]));
  const dist = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

  const n = { light: [1, 2, 1, 2, 1], medium: [2, 4, 3, 5, 3], heavy: [4, 8, 6, 15, 8] }[level];
  // [指定席, 前の席, 端の列, 離したい, 近く] の数のめやす
  const c = emptyConstraints();
  const people = shuffle(rnd, ids.slice());
  for (let i = 0; i < n[0]; i++) {
    const id = people[i];
    c.fixedSeats.push({ studentId: id, row: at.get(id)[0], col: at.get(id)[1], reason: '' });
  }
  const frontCand = shuffle(rnd, ids.filter((id) => at.get(id)[0] <= 2));
  frontCand.slice(0, n[1]).forEach((id) => c.frontRows.push({ studentId: id, maxRow: 2, reason: '' }));
  // 後ろの席（前の席の半分くらいの人数）。
  // 答えの席が6番目なら「いちばん後ろ」か「後ろから2列目以内」、5番目なら「後ろから2列目以内」
  const backCand = shuffle(rnd, ids.filter((id) => at.get(id)[0] >= ROWS - 1));
  backCand.slice(0, Math.floor(n[1] / 2)).forEach((id) => {
    const rowCount = at.get(id)[0] === ROWS && rnd() < 0.5 ? 1 : 2;
    c.backRows.push({ studentId: id, rowCount, reason: '' });
  });
  const edgeCand = shuffle(rnd, ids.filter((id) => at.get(id)[1] === 1 || at.get(id)[1] === COLS));
  edgeCand.slice(0, n[2]).forEach((id) => {
    const col = at.get(id)[1];
    const side = rnd() < 0.3 ? 'either' : col === 1 ? 'hallway' : 'window';
    c.edgeColumns.push({ studentId: id, side, reason: '' });
  });
  // 組み合わせは、同じ生徒に何本も集まることもある（現実でもよくある）
  let guard = 0;
  while (c.apart.length < n[3] && guard++ < 1000) {
    const a = pick(rnd, ids);
    const b = pick(rnd, ids);
    if (a !== b && dist(at.get(a), at.get(b)) >= 2) c.apart.push({ a, b, reason: '' });
  }
  guard = 0;
  while (c.near.length < n[4] && guard++ < 1000) {
    const a = pick(rnd, ids);
    const b = pick(rnd, ids);
    if (a !== b && dist(at.get(a), at.get(b)) <= 2) c.near.push({ a, b, maxDistance: 2, reason: '' });
  }
  return c;
}

const roster = makeSampleRoster(19, 17);
const ids = roster.students.map((s) => s.id);
const name = (i) => `生徒${String(i + 1).padStart(2, '0')}`; // ids[i] の名前

// =============================================================
console.log('\n--- A. 答えが必ずある条件で、何百回も決める ---');
{
  const plan = QUICK
    ? [['light', 50], ['medium', 50], ['heavy', 30]]
    : [['light', 300], ['medium', 300], ['heavy', 200]];
  for (const [level, count] of plan) {
    let ok = 0;
    let firstFail = null;
    let worstMs = 0;
    let worstGender = 0;
    const t0 = Date.now();
    for (let k = 0; k < count; k++) {
      const seed = 1000 * level.length + k;
      const c = plantedProblem(makeRandom(seed), roster, level);
      const t = Date.now();
      const r = solveSeats(roster, c, settings);
      worstMs = Math.max(worstMs, Date.now() - t);
      if (!r.ok) {
        firstFail = firstFail || { seed, reasons: r.reasons };
        continue;
      }
      const bad = independentCheck(r.seats, roster, c);
      const bad2 = checkChart(r.seats, roster, c, settings).filter((p) => p.level === 'error');
      if (bad.length || bad2.length) {
        firstFail = firstFail || { seed, bad, bad2 };
        continue;
      }
      worstGender = Math.max(worstGender, r.stats.sameGenderPairs);
      ok++;
    }
    check(ok === count, `条件「${level}」${count}通り：${ok}通りで、すべての条件を守って決まった（いちばん遅いとき${worstMs}ミリ秒、合計${Date.now() - t0}ミリ秒）`, firstFail);
    // light の上限は 5（一番後ろの席の条件を足したあと、600回に1回ほど5か所になることがあったため。
    // ふだんは2か所。男女のバランスは「できれば」の条件なので、まれに少し多くなってもよい）
    if (level !== 'heavy') check(worstGender <= (level === 'light' ? 5 : 8), `  条件「${level}」男女：同性どうしの隣（前後左右）はいちばん多いときでも${worstGender}か所`);
    else console.log(`  （条件「heavy」男女：同性どうしの隣はいちばん多いときで${worstGender}か所。条件が多いと整えにくいのは正常）`);
  }
}

// =============================================================
console.log('\n--- A2. よくある組み合わせを同じ条件で500回 ---');
{
  // 視力で前2人、指定席1人、窓側・廊下側、離したい3組、近く2組、しかも同じ生徒に条件が重なる
  const c = emptyConstraints();
  c.fixedSeats.push({ studentId: ids[0], row: 1, col: 1 });
  c.frontRows.push({ studentId: ids[1], maxRow: 2 }, { studentId: ids[20], maxRow: 2 }, { studentId: ids[21], maxRow: 2 });
  c.edgeColumns.push({ studentId: ids[2], side: 'window' }, { studentId: ids[3], side: 'hallway' }, { studentId: ids[22], side: 'either' });
  c.apart.push({ a: ids[4], b: ids[5] }, { a: ids[4], b: ids[6] }, { a: ids[4], b: ids[7] }, { a: ids[1], b: ids[20] });
  c.near.push({ a: ids[0], b: ids[8] }, { a: ids[2], b: ids[23] }, { a: ids[1], b: ids[21] });
  const N = QUICK ? 100 : 500;
  let ok = 0;
  let fail = null;
  for (let k = 0; k < N; k++) {
    const r = solveSeats(roster, c, settings);
    const bad = r.ok ? independentCheck(r.seats, roster, c) : r.reasons;
    if (r.ok && bad.length === 0) ok++;
    else fail = fail || bad;
  }
  check(ok === N, `${N}回中${ok}回、すべての条件を守った`, fail);
}

// =============================================================
console.log('\n--- A3. 男女の配置の4つのモードでも、必ず守る条件はやぶらない ---');
{
  for (const mode of ['checker', 'columns', 'columnsMixed', 'none']) {
    const count = QUICK ? 30 : 150;
    let ok = 0;
    let firstFail = null;
    let worstMisplaced = 0;
    for (let k = 0; k < count; k++) {
      const seed = 7000 + k;
      const c = plantedProblem(makeRandom(seed), roster, 'medium');
      c.genderBalance = { enabled: mode !== 'none', mode };
      const r = solveSeats(roster, c, settings);
      if (!r.ok) { firstFail = firstFail || { seed, reasons: r.reasons }; continue; }
      const bad = independentCheck(r.seats, roster, c);
      if (bad.length) { firstFail = firstFail || { seed, bad }; continue; }
      worstMisplaced = Math.max(worstMisplaced, r.stats.misplaced);
      ok++;
    }
    check(ok === count, `モード「${mode}」${count}通り：${ok}通りで、すべての条件を守って決まった`, firstFail);
    if (mode === 'columns') console.log(`  （参考）男子列・女子列で、反対の列にいる人はいちばん多いときで${worstMisplaced}人（条件が多いと増える）`);
  }
}

console.log('\n--- B. どうやっても無理な条件では、決めずに日本語で原因を出す ---');
{
  // 原因の文に、関係する生徒の名前と、期待する言葉が入っているかを確かめる
  const cases = [];
  const add = (label, build, mustInclude) => cases.push({ label, build, mustInclude });

  add('前の席に13人（前2列は12席）', (c) => { for (let i = 0; i < 13; i++) c.frontRows.push({ studentId: ids[i], maxRow: 2 }); },
    ['12席しかありません']);
  add('窓側の端に7人（6席）', (c) => { for (let i = 0; i < 7; i++) c.edgeColumns.push({ studentId: ids[i], side: 'window' }); },
    ['6席しかありません', name(0)]);
  add('前の席＋窓側の端に3人（2席）', (c) => {
    for (let i = 0; i < 3; i++) { c.frontRows.push({ studentId: ids[i], maxRow: 2 }); c.edgeColumns.push({ studentId: ids[i], side: 'window' }); }
  }, ['2席しかありません']);
  add('同じ席に2人を指定', (c) => { c.fixedSeats.push({ studentId: ids[0], row: 2, col: 2 }, { studentId: ids[1], row: 2, col: 2 }); },
    ['同じ席', name(0), name(1)]);
  add('1人に指定席が2つ', (c) => { c.fixedSeats.push({ studentId: ids[0], row: 1, col: 1 }, { studentId: ids[0], row: 3, col: 3 }); },
    ['指定席が2つ以上', name(0)]);
  add('指定席が後ろなのに前の席', (c) => { c.fixedSeats.push({ studentId: ids[0], row: 6, col: 3 }); c.frontRows.push({ studentId: ids[0], maxRow: 2 }); },
    ['ぶつかって', name(0)]);
  add('前の席と一番後ろの両方', (c) => { c.frontRows.push({ studentId: ids[0], maxRow: 2 }); c.backRows.push({ studentId: ids[0], rowCount: 1 }); },
    ['両方が登録されています', name(0)]);
  add('指定席が前なのに一番後ろ', (c) => { c.fixedSeats.push({ studentId: ids[0], row: 1, col: 3 }); c.backRows.push({ studentId: ids[0], rowCount: 1 }); },
    ['ぶつかって', name(0)]);
  add('一番後ろ＋廊下側の端に2人（1席）', (c) => {
    for (let i = 0; i < 2; i++) { c.backRows.push({ studentId: ids[i], rowCount: 1 }); c.edgeColumns.push({ studentId: ids[i], side: 'hallway' }); }
  }, ['1席しかありません']);
  add('窓側と廊下側の両方の端', (c) => { c.edgeColumns.push({ studentId: ids[0], side: 'window' }, { studentId: ids[0], side: 'hallway' }); },
    ['ぶつかって', name(0)]);
  add('指定席が教室の外（7番目）', (c) => { c.fixedSeats.push({ studentId: ids[0], row: 7, col: 1 }); },
    ['教室の中にありません', name(0)]);
  add('隣り合う指定席の2人を離したい', (c) => {
    c.fixedSeats.push({ studentId: ids[0], row: 3, col: 3 }, { studentId: ids[1], row: 4, col: 4 });
    c.apart.push({ a: ids[0], b: ids[1] });
  }, ['どうしても隣', name(0), name(1)]);
  add('廊下側の端と窓側の端の2人を近くに', (c) => {
    c.edgeColumns.push({ studentId: ids[0], side: 'hallway' }, { studentId: ids[1], side: 'window' });
    c.near.push({ a: ids[0], b: ids[1] });
  }, ['2席以内に置けません', name(0), name(1)]);
  // ここから下は「2人ずつ見ると大丈夫だが、まとめると無理」な問題（実際に並べてみて初めてわかる）
  add('1人を、左右の角の指定席の2人の両方の近くに', (c) => {
    c.fixedSeats.push({ studentId: ids[1], row: 1, col: 1 }, { studentId: ids[2], row: 1, col: 6 });
    c.near.push({ a: ids[0], b: ids[1] }, { a: ids[0], b: ids[2] });
  }, ['外すと', name(0)]);
  add('角の指定席の生徒を、まわりに来うる全員と離したい（36人満席）', (c) => {
    c.fixedSeats.push({ studentId: ids[0], row: 1, col: 1 });
    for (let i = 1; i < 36; i++) c.apart.push({ a: ids[0], b: ids[i] });
  }, ['離したい」相手が35人', name(0)]);
  add('前の席の3人が、みな同じ1人の近く＆その1人は後ろの指定席', (c) => {
    c.fixedSeats.push({ studentId: ids[0], row: 6, col: 3 });
    for (let i = 1; i <= 3; i++) { c.frontRows.push({ studentId: ids[i], maxRow: 2 }); c.near.push({ a: ids[0], b: ids[i] }); }
  }, ['2席以内に置けません', name(0)]);
  add('角の指定席の生徒に「近くにしたい」相手が9人（角から2席以内は8席）', (c) => {
    // 生徒01を角(1,1)に固定。近くにできる席は 2席以内 = 8席。そこへ9人を「近く」にする
    c.fixedSeats.push({ studentId: ids[0], row: 1, col: 1 });
    for (let i = 1; i <= 9; i++) c.near.push({ a: ids[0], b: ids[i] });
  }, ['近くにしたい」相手が9人', '8席', name(0)]);

  for (const t of cases) {
    const c = emptyConstraints();
    t.build(c);
    const t0 = Date.now();
    let r;
    try {
      r = solveSeats(roster, c, settings);
    } catch (e) {
      check(false, `${t.label}：エラーで止まった`, e.message);
      continue;
    }
    const ms = Date.now() - t0;
    const text = r.ok ? '' : r.reasons.join('\n');
    const japanese = /[ぁ-んァ-ン一-龥]/.test(text);
    const missing = t.mustInclude.filter((w) => !text.includes(w));
    check(!r.ok && japanese && missing.length === 0 && ms < 1500,
      `${t.label} → 決めずに原因を表示（${ms}ミリ秒）`,
      r.ok ? '決まってしまった（本当は無理なはず）' : `足りない言葉：${missing.join('、')}\n${text}\n${ms}ms`);
    if (!r.ok && !QUICK) console.log('     表示：' + r.reasons.join(' / ').slice(0, 160));
  }
}

// =============================================================
console.log('\n--- B2. 条件をでたらめに大量に入れても、止まらず・まちがえず・待たせない ---');
{
  // 答えがあるかどうか分からない、条件だらけの問題をランダムに作る。
  // 決まったときは本当に条件を守っているか、決まらないときは日本語の理由が出るか、時間は数秒以内か。
  const rnd = makeRandom(7);
  const N = QUICK ? 60 : 300;
  let solved = 0;
  let refused = 0;
  let worstMs = 0;
  let bad = null;
  for (let k = 0; k < N; k++) {
    const p = () => pick(rnd, ids);
    const c = emptyConstraints();
    for (let i = 0; i < 3; i++) c.fixedSeats.push({ studentId: p(), row: 1 + Math.floor(rnd() * 6), col: 1 + Math.floor(rnd() * 6) });
    for (let i = 0; i < 6; i++) c.frontRows.push({ studentId: p(), maxRow: 2 });
    for (let i = 0; i < 6; i++) c.edgeColumns.push({ studentId: p(), side: pick(rnd, ['window', 'hallway', 'either']) });
    for (let i = 0; i < 20; i++) { const a = p(); const b = p(); if (a !== b) c.apart.push({ a, b }); }
    for (let i = 0; i < 12; i++) { const a = p(); const b = p(); if (a !== b) c.near.push({ a, b, maxDistance: 2 }); }
    const t = Date.now();
    const r = solveSeats(roster, c, settings);
    worstMs = Math.max(worstMs, Date.now() - t);
    if (r.ok) {
      solved++;
      const e = independentCheck(r.seats, roster, c);
      if (e.length) bad = bad || e;
    } else {
      refused++;
      if (!r.reasons.length || !/[ぁ-ん]/.test(r.reasons.join(''))) bad = bad || r.reasons;
    }
  }
  check(bad === null, `${N}通り：決まった${solved}通りはすべて条件を守り、決まらない${refused}通りはすべて日本語の理由つき`, bad);
  check(worstMs < 4500, `いちばん時間がかかったときでも${(worstMs / 1000).toFixed(1)}秒（上限は約3秒＋α）`);
}

// =============================================================
console.log('\n--- C. 公平さ：条件のない生徒が、まんべんなくいろいろな席に来るか ---');
{
  // 条件なしで多数回決め、生徒ごとに「前2列に来た回数」を数える。
  // 36席中12席が前2列なので、平均は 1/3。男女の調整があっても大きくかたよらないことを確かめる。
  const N = QUICK ? 600 : 3000;
  const front = new Map(ids.map((id) => [id, 0]));
  const seatSeen = new Map(ids.map((id) => [id, new Set()]));
  for (let k = 0; k < N; k++) {
    const r = solveSeats(roster, emptyConstraints(), settings);
    r.seats.forEach((line, ri) => line.forEach((id, ci) => {
      if (ri < 2) front.set(id, front.get(id) + 1);
      seatSeen.get(id).add(ri * 6 + ci);
    }));
  }
  const rates = [...front.values()].map((v) => v / N);
  const min = Math.min(...rates);
  const max = Math.max(...rates);
  check(min > 0.25 && max < 0.42, `前2列に来る割合：いちばん少ない生徒 ${(min * 100).toFixed(1)}%、多い生徒 ${(max * 100).toFixed(1)}%（理想は33.3%）`);
  const minSeats = Math.min(...[...seatSeen.values()].map((s) => s.size));
  check(minSeats >= (QUICK ? 33 : 36), `どの生徒も36席すべてに1回以上座った（いちばん少ない生徒で${minSeats}種類）`);

  // 前の席の条件がある生徒がいても、条件のない生徒が前に来られるか
  const c = emptyConstraints();
  for (let i = 0; i < 6; i++) c.frontRows.push({ studentId: ids[i], maxRow: 2 });
  const front2 = new Map(ids.map((id) => [id, 0]));
  const N2 = QUICK ? 300 : 1500;
  for (let k = 0; k < N2; k++) {
    const r = solveSeats(roster, c, settings);
    r.seats.slice(0, 2).flat().forEach((id) => front2.set(id, front2.get(id) + 1));
  }
  // 前の席の6人（生徒01〜06）はみな男子。男女のバランスを整えるため、前2列の残り6席には
  // 女子が入りやすくなる（男子が前に来にくくなる）。これは「男女のバランス」を入れた結果で、
  // 不具合ではない。ここでは「同じ性別の中では公平か」を確かめる。
  const rate = (list) => list.map((id) => front2.get(id) / N2);
  const boys = rate(ids.slice(6, 19));
  const girls = rate(ids.slice(19));
  const pct = (v) => (v * 100).toFixed(1) + '%';
  console.log(`  （参考）前の席の条件が男子6人のとき、ほかの男子が前2列に来る割合 ${pct(Math.min(...boys))}〜${pct(Math.max(...boys))}、女子 ${pct(Math.min(...girls))}〜${pct(Math.max(...girls))}`);
  check(Math.max(...boys) - Math.min(...boys) < 0.08 && Math.max(...girls) - Math.min(...girls) < 0.1,
    '  同じ性別の中では、前2列に来る割合がほぼ同じ（特定の生徒にかたよらない）');
}

// =============================================================
console.log('\n--- E. 欠席・人数が少ないとき ---');
{
  const r2 = makeSampleRoster(19, 17);
  r2.students[0].active = false; // 生徒01 は席替えに入れない
  r2.students[30].active = false;
  const c = emptyConstraints();
  c.fixedSeats.push({ studentId: r2.students[0].id, row: 1, col: 1 }); // 入れない生徒の条件は無視されるはず
  c.apart.push({ a: r2.students[0].id, b: r2.students[1].id });
  c.frontRows.push({ studentId: r2.students[2].id, maxRow: 2 });
  let ok = true;
  let empties = 0;
  let detail;
  for (let k = 0; k < 200; k++) {
    const r = solveSeats(r2, c, settings);
    const bad = r.ok ? independentCheck(r.seats, r2, c) : r.reasons;
    if (!r.ok || bad.length) { ok = false; detail = bad; break; }
    empties = r.seats.flat().filter((x) => x == null).length;
  }
  check(ok && empties === 2, `34人（2人を席替えから外す）で200回：外した生徒は席に入らず、空席は${empties}席`, detail);

  const small = makeSampleRoster(10, 10);
  const r = solveSeats(small, emptyConstraints(), settings);
  check(r.ok && independentCheck(r.seats, small, emptyConstraints()).length === 0, '20人だけでも決められる');

  const big = makeSampleRoster(20, 17);
  const rb = solveSeats(big, emptyConstraints(), settings);
  check(!rb.ok && rb.reasons[0].includes('37人'), '37人では「37人いますが、席は36席」と出る');
}

// =============================================================
console.log('\n--- F. 手で入れ替えたときの警告（checkChart）が、もう1つのチェックと一致するか ---');
{
  // ランダムな座席表とランダムな条件を作り、「やぶっている必須条件があるか」が2つのチェックで一致するか
  const rnd = makeRandom(42);
  let agree = 0;
  let detail;
  const N = QUICK ? 300 : 2000;
  for (let k = 0; k < N; k++) {
    const order = shuffle(rnd, ids.slice());
    const seats = [];
    for (let r = 0; r < 6; r++) seats.push(order.slice(r * 6, r * 6 + 6));
    const c = emptyConstraints();
    const p = () => pick(rnd, ids);
    for (let i = 0; i < 2; i++) c.fixedSeats.push({ studentId: p(), row: 1 + Math.floor(rnd() * 6), col: 1 + Math.floor(rnd() * 6) });
    for (let i = 0; i < 2; i++) c.frontRows.push({ studentId: p(), maxRow: 2 });
    for (let i = 0; i < 2; i++) c.edgeColumns.push({ studentId: p(), side: pick(rnd, ['window', 'hallway', 'either']) });
    // 同じ生徒どうしの組（a と b が同じ）は条件の画面で登録できないので作らない
    const two = () => { const a = p(); let b = p(); while (b === a) b = p(); return [a, b]; };
    for (let i = 0; i < 2; i++) { const [a, b] = two(); c.apart.push({ a, b }); }
    for (let i = 0; i < 2; i++) { const [a, b] = two(); c.near.push({ a, b, maxDistance: 2 }); }
    const mine = independentCheck(seats, roster, c).length;
    const app = checkChart(seats, roster, c, settings).filter((x) => x.level === 'error').length;
    if (mine === app) agree++;
    else detail = detail || { mine: independentCheck(seats, roster, c), app: checkChart(seats, roster, c, settings) };
  }
  check(agree === N, `${N}通りの座席表で、やぶった条件の数が一致：${agree}通り`, detail);
}

console.log(failed === 0 ? '\nすべての動作確認に合格しました' : `\n${failed}件が不合格です`);
process.exit(failed === 0 ? 0 : 1);
