// =============================================================
// solver-test.mjs ― 席を決める仕組みのテスト（パソコンで動かす）
// 使い方：リポジトリのフォルダで  node tests/solver-test.mjs
// 仮の名前（生徒01〜36、男子19・女子17）で何百回も席を決め、
// 条件がすべて守られているかを確かめます。本物の名前は使いません。
// =============================================================

// ブラウザの保存領域（localStorage）の代わり（テストでは何も保存しない）
globalThis.localStorage = { getItem: () => null, setItem: () => {} };

const { makeSampleRoster, emptyConstraints } = await import('../js/storage.js');
const { solveSeats, checkChart } = await import('../js/seat-solver.js');

const settings = { rows: 6, cols: 6 };
const roster = makeSampleRoster(19, 17);
const ids = roster.students.map((s) => s.id);
let failed = 0;
const check = (ok, label) => {
  console.log(`${ok ? '✔' : '✘'} ${label}`);
  if (!ok) failed++;
};

// --- 1. ふつうの条件で500回 ---
const c = emptyConstraints();
c.fixedSeats.push({ studentId: ids[0], row: 1, col: 3, reason: '' });
c.frontRows.push({ studentId: ids[1], maxRow: 2 }, { studentId: ids[2], maxRow: 2 });
c.edgeColumns.push({ studentId: ids[3], side: 'window' }, { studentId: ids[4], side: 'hallway' }, { studentId: ids[20], side: 'either' });
c.apart.push({ a: ids[5], b: ids[6] }, { a: ids[1], b: ids[2] }, { a: ids[0], b: ids[1] });
c.near.push({ a: ids[7], b: ids[8], maxDistance: 2 }, { a: ids[3], b: ids[25], maxDistance: 2 });
let allOk = true;
let worstGender = 0;
const firstSeats = new Set();
for (let k = 0; k < 500; k++) {
  const r = solveSeats(roster, c, settings);
  if (!r.ok) { allOk = false; console.log(r.reasons); break; }
  const errors = checkChart(r.seats, roster, c, settings).filter((p) => p.level === 'error');
  if (errors.length > 0) { allOk = false; console.log(errors); break; }
  worstGender = Math.max(worstGender, r.stats.sameGenderPairs);
  firstSeats.add(r.seats[5][0]);
}
check(allOk, '500回とも、すべての条件を守って決められた');
check(worstGender <= 5, `同じ性別どうしの隣は、いちばん多いときでも${worstGender}か所`);
check(firstSeats.size > 10, `毎回ちがう並びになる（後ろの廊下側の角に来た生徒：${firstSeats.size}種類）`);

// --- 2. 決められない条件では、日本語の理由が出る ---
const c2 = emptyConstraints();
for (let i = 0; i < 13; i++) c2.frontRows.push({ studentId: ids[i], maxRow: 2 });
let r = solveSeats(roster, c2, settings);
check(!r.ok && r.reasons[0].includes('12席しかありません'), '前の席が13人 → 「12席しかありません」');

const c3 = emptyConstraints();
c3.fixedSeats.push({ studentId: ids[0], row: 5, col: 3 });
c3.frontRows.push({ studentId: ids[0], maxRow: 2 });
r = solveSeats(roster, c3, settings);
check(!r.ok && r.reasons[0].includes('ぶつかって'), '指定席(5番目)と前の席 → 「条件どうしがぶつかって」');

const c4 = emptyConstraints();
c4.fixedSeats.push({ studentId: ids[0], row: 1, col: 1 }, { studentId: ids[1], row: 1, col: 2 });
c4.apart.push({ a: ids[0], b: ids[1] });
r = solveSeats(roster, c4, settings);
check(!r.ok && r.reasons[0].includes('どうしても隣'), '隣の指定席どうしを離したい → 「どうしても隣」');

const c5 = emptyConstraints();
c5.edgeColumns.push({ studentId: ids[0], side: 'window' });
c5.fixedSeats.push({ studentId: ids[1], row: 6, col: 1 });
c5.near.push({ a: ids[0], b: ids[1], maxDistance: 2 });
r = solveSeats(roster, c5, settings);
check(!r.ok && r.reasons[0].includes('2席以内に置けません'), '窓側の生徒と廊下側の指定席を近くに → 「2席以内に置けません」');

// --- 2-2. 一番後ろの席（backRows） ---
const cb = emptyConstraints();
cb.backRows.push({ studentId: ids[9], rowCount: 1 }, { studentId: ids[30], rowCount: 1 });
cb.frontRows.push({ studentId: ids[1], maxRow: 2 });
let backOk = true;
for (let k = 0; k < 200; k++) {
  const rb = solveSeats(roster, cb, settings);
  if (!rb.ok) { backOk = false; console.log(rb.reasons); break; }
  const rowOf = (id) => rb.seats.findIndex((line) => line.includes(id)) + 1;
  if (rowOf(ids[9]) !== 6 || rowOf(ids[30]) !== 6) { backOk = false; break; }
}
check(backOk, '一番後ろの席の2人は、200回とも前から6番目に決まった');

const cb2 = emptyConstraints();
for (let i = 0; i < 7; i++) cb2.backRows.push({ studentId: ids[i], rowCount: 1 });
r = solveSeats(roster, cb2, settings);
check(!r.ok && r.reasons[0].includes('6席しかありません'), '一番後ろが7人 → 「6席しかありません」');

const cb3 = emptyConstraints();
cb3.frontRows.push({ studentId: ids[0], maxRow: 2 });
cb3.backRows.push({ studentId: ids[0], rowCount: 1 });
r = solveSeats(roster, cb3, settings);
check(!r.ok && r.reasons.length === 1 && r.reasons[0].includes('「前の席」と「一番後ろの席」の両方'), '同じ生徒に前の席と一番後ろ → 「両方が登録されています」');

const cb4 = emptyConstraints();
cb4.backRows.push({ studentId: ids[0], rowCount: 2 });
let two = true;
for (let k = 0; k < 100; k++) {
  const rb = solveSeats(roster, cb4, settings);
  const row = rb.seats.findIndex((line) => line.includes(ids[0])) + 1;
  if (!rb.ok || row < 5) { two = false; break; }
}
check(two, 'rowCount を2にすると、後ろから2番目まで（5〜6番目）に決まる');

// --- 3. 手で入れ替えたときの警告（checkChart） ---
const ok = solveSeats(roster, emptyConstraints(), settings);
const seats = ok.seats.map((line) => line.slice());
const c6 = emptyConstraints();
c6.apart.push({ a: seats[0][0], b: seats[0][1] });
const warn = checkChart(seats, roster, c6, settings).filter((p) => p.type === 'apart');
check(warn.length === 1 && warn[0].message.includes('隣'), '離したい2人が隣 → checkChart が警告を返す');
const c7 = emptyConstraints();
c7.backRows.push({ studentId: seats[0][0], rowCount: 1 }); // 前から1番目にいる生徒を「一番後ろ」に
const warnBack = checkChart(seats, roster, c7, settings).filter((p) => p.type === 'backRows');
check(warnBack.length === 1 && warnBack[0].message.includes('前から1番目にいます'), '一番後ろの生徒が前にいる → checkChart が警告を返す');

console.log(failed === 0 ? '\nすべてのテストに合格しました' : `\n${failed}件のテストが不合格です`);
process.exit(failed === 0 ? 0 : 1);
