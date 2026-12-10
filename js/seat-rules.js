// =============================================================
// seat-rules.js  ―  席替えの「条件」を調べる関数
// -------------------------------------------------------------
// ここには「この座席表は条件を守っているか？」を調べる関数と、
// 「そもそもこの条件で席を決められるか？」を前もって調べる関数を
// まとめています。
//
// ・席を決める仕組み（seat-solver.js）
// ・座席表の画面（入れ替えたときの警告）
// ・条件の登録画面（constraints.js）
// のどれからも使います。ほかのファイルからは seat-solver.js 経由で
// import してください（seat-solver.js がここの関数を再公開しています）。
//
// 用語の意味（隣・近く・端・前）は seat-geometry.js で決めています。
// 位置 { row, col } は1から数えます（row=教卓側から、col=廊下側から）。
// =============================================================

import { isAdjacent, isNear, isFrontRow, isBackRow, isEdgeColumn, sideNeighbors, seatLabel } from './seat-geometry.js';
import { FRONT_ROW_LIMIT, BACK_ROW_LIMIT, NEAR_DISTANCE, DEFAULT_ROWS, DEFAULT_COLS, GENDER_MODES, GENDER_MIX_COUNT, genderModeOf } from './storage.js';

// ---------- 1. 小さな道具 ----------

// 生徒を人が読める言葉にします（例：「生徒03（3番）」）
export function studentLabel(student) {
  if (!student) return '（名簿にいない生徒）';
  const name = student.name && student.name.trim() !== '' ? student.name : '名前なし';
  return `${name}（${student.number}番）`;
}

// 一番後ろの席の言い方。rowCount=1 →「いちばん後ろの列（前から6番目）」
//                      rowCount=2 →「後ろから2列目以内（前から5・6番目）」
export function backRowText(rowCount, rows = DEFAULT_ROWS) {
  if (rowCount <= 1) return `いちばん後ろの列（前から${rows}番目）`;
  const first = rows - rowCount + 1; // 前から何番目から
  const range = rowCount === 2 ? `${first}・${rows}` : `${first}〜${rows}`; // 2列なら「5・6」、3列以上なら「4〜6」
  return `後ろから${rowCount}列目以内（前から${range}番目）`;
}

// 端の列の言い方
export const SIDE_LABEL = { window: '窓側の端', hallway: '廊下側の端', either: '窓側か廊下側の端' };

// 席の番号（0〜35）と位置 { row, col } の変換。
// 番号 = (row-1) × 横の数 + (col-1)。例：前から1番目・廊下側から1列目 → 0
export function indexToPos(i, cols) {
  return { row: Math.floor(i / cols) + 1, col: (i % cols) + 1 };
}
export function posToIndex(p, cols) {
  return (p.row - 1) * cols + (p.col - 1);
}

// 「名簿・条件・設定」を、調べやすい形にまとめます（ctx ＝ context ＝ 状況）。
// ・席替えに入る生徒（active が false でない生徒）だけを使います
// ・名簿にいない生徒／席替えに入らない生徒の条件は、ここで外します
export function buildContext(roster, constraints, settings) {
  if (!roster || !Array.isArray(roster.students)) {
    throw new Error('[seat-rules.js buildContext] 名簿（roster.students）が渡されていません');
  }
  if (!constraints) {
    throw new Error('[seat-rules.js buildContext] 条件（constraints）が渡されていません');
  }
  const rows = (settings && settings.rows) || DEFAULT_ROWS;
  const cols = (settings && settings.cols) || DEFAULT_COLS;
  const students = roster.students.filter((s) => s.active !== false);
  const byId = new Map(students.map((s) => [s.id, s]));
  const has = (id) => byId.has(id);

  const c = {
    fixedSeats: (constraints.fixedSeats || []).filter((x) => has(x.studentId)),
    frontRows: (constraints.frontRows || []).filter((x) => has(x.studentId)),
    backRows: (constraints.backRows || []).filter((x) => has(x.studentId)),
    edgeColumns: (constraints.edgeColumns || []).filter((x) => has(x.studentId)),
    apart: (constraints.apart || []).filter((x) => has(x.a) && has(x.b)),
    near: (constraints.near || []).filter((x) => has(x.a) && has(x.b)),
    genderBalance: constraints.genderBalance || { enabled: true },
    // 男女の配置のモード（'checker' / 'columns' / 'columnsMixed' / 'none'）
    genderMode: genderModeOf(constraints.genderBalance),
  };
  // 名簿の全員（active でない生徒も）の名前引き。古い条件の説明に使います
  const allById = new Map(roster.students.map((s) => [s.id, s]));
  return { rows, cols, seatCount: rows * cols, students, byId, allById, c };
}

// 条件1つ分を日本語で説明します（エラーや「この条件を外すと決められます」に使う）
export function describeConstraint(kind, item, ctx) {
  const L = (id) => studentLabel(ctx.allById.get(id));
  switch (kind) {
    case 'fixedSeats':
      return `指定席：${L(item.studentId)} を「${seatLabel(item)}」に固定`;
    case 'frontRows':
      return `前の席：${L(item.studentId)} を前から${item.maxRow || FRONT_ROW_LIMIT}番目までに`;
    case 'backRows':
      return `後ろの席：${L(item.studentId)} を${backRowText(item.rowCount || BACK_ROW_LIMIT, ctx.rows)}に`;
    case 'edgeColumns':
      return `端の列：${L(item.studentId)} を${SIDE_LABEL[item.side] || item.side}に`;
    case 'apart':
      return `離したい：${L(item.a)} と ${L(item.b)}`;
    case 'near':
      return `近くにしたい：${L(item.a)} と ${L(item.b)}（${item.maxDistance || NEAR_DISTANCE}席以内）`;
    default:
      return `（不明な条件：${kind}）`;
  }
}

// ---------- 2. 生徒ごとの「座ってよい席」 ----------
// 指定席・前の席・後ろの席・端の列の条件から、その生徒が座ってよい席の番号の一覧を作ります。
// 戻り値：Map（生徒ID → { seats: [席番号...], reasons: ['指定席…', ...] }）
// 条件のない生徒は Map に入りません（どこでもよい）。
export function buildDomains(ctx) {
  const { rows, cols, seatCount, c } = ctx;
  const domains = new Map();
  const get = (id) => {
    if (!domains.has(id)) {
      const all = [];
      for (let i = 0; i < seatCount; i++) all.push(i);
      domains.set(id, { seats: all, reasons: [] });
    }
    return domains.get(id);
  };
  // ok(p) が true の席だけを残します
  const narrow = (id, ok, reason) => {
    const d = get(id);
    d.seats = d.seats.filter((i) => ok(indexToPos(i, cols)));
    d.reasons.push(reason);
  };
  for (const x of c.fixedSeats) {
    narrow(x.studentId, (p) => p.row === x.row && p.col === x.col, describeConstraint('fixedSeats', x, ctx));
  }
  for (const x of c.frontRows) {
    narrow(x.studentId, (p) => isFrontRow(p, x.maxRow || FRONT_ROW_LIMIT), describeConstraint('frontRows', x, ctx));
  }
  for (const x of c.backRows) {
    narrow(x.studentId, (p) => isBackRow(p, x.rowCount || BACK_ROW_LIMIT, rows), describeConstraint('backRows', x, ctx));
  }
  for (const x of c.edgeColumns) {
    narrow(x.studentId, (p) => isEdgeColumn(p, x.side, cols), describeConstraint('edgeColumns', x, ctx));
  }
  return domains;
}

// ---------- 3. 座席表が条件を守っているかを調べる（公開） ----------
// checkChart(seats, roster, constraints, settings)
//   seats：seats[row-1][col-1] ＝ 生徒ID（空席は null）
//   戻り値：問題の一覧。何もなければ空の配列 []
//     [{ level: 'error' か 'warning', type: 条件の種類, studentIds: [...], message: '日本語' }]
//   level 'error'   … 必ず守る条件をやぶっている
//   level 'warning' … 男女のバランスのお知らせ（守れなくてもよい条件）
export function checkChart(seats, roster, constraints, settings) {
  if (!Array.isArray(seats)) {
    throw new Error('[seat-rules.js checkChart] 座席表（seats）が配列ではありません');
  }
  const ctx = buildContext(roster, constraints, settings);
  const { c, byId, allById } = ctx;
  const L = (id) => studentLabel(allById.get(id));
  const problems = [];
  const add = (level, type, studentIds, message) => problems.push({ level, type, studentIds, message });

  // (1) 生徒ID → 位置 の表を作る。2回出てくる生徒・名簿にいない生徒も調べる
  const where = new Map();
  seats.forEach((line, r) => {
    (line || []).forEach((id, cIdx) => {
      if (id === null || id === undefined) return; // 空席
      const p = { row: r + 1, col: cIdx + 1 };
      if (where.has(id)) {
        add('error', 'duplicate', [id], `${L(id)} が2つの席（${seatLabel(where.get(id))} と ${seatLabel(p)}）に入っています。`);
        return;
      }
      where.set(id, p);
      if (!byId.has(id)) {
        add('error', 'unknown', [id], `${seatLabel(p)} に、名簿にいない（または席替えに入らない）生徒がいます。`);
      }
    });
  });
  for (const s of ctx.students) {
    if (!where.has(s.id)) add('error', 'missing', [s.id], `${L(s.id)} の席がありません。`);
  }

  // (2) 1人ずつの条件
  for (const x of c.fixedSeats) {
    const p = where.get(x.studentId);
    if (p && !(p.row === x.row && p.col === x.col)) {
      add('error', 'fixedSeats', [x.studentId], `${L(x.studentId)} は指定席（${seatLabel(x)}）ではなく、${seatLabel(p)} にいます。`);
    }
  }
  for (const x of c.frontRows) {
    const p = where.get(x.studentId);
    const maxRow = x.maxRow || FRONT_ROW_LIMIT;
    if (p && !isFrontRow(p, maxRow)) {
      add('error', 'frontRows', [x.studentId], `${L(x.studentId)} は前から${maxRow}番目までの席のはずが、前から${p.row}番目にいます。`);
    }
  }
  for (const x of c.backRows) {
    const p = where.get(x.studentId);
    const rowCount = x.rowCount || BACK_ROW_LIMIT;
    if (p && !isBackRow(p, rowCount, ctx.rows)) {
      add('error', 'backRows', [x.studentId], `${L(x.studentId)} は${backRowText(rowCount, ctx.rows)}の席のはずが、前から${p.row}番目にいます。`);
    }
  }
  for (const x of c.edgeColumns) {
    const p = where.get(x.studentId);
    if (p && !isEdgeColumn(p, x.side, ctx.cols)) {
      add('error', 'edgeColumns', [x.studentId], `${L(x.studentId)} は${SIDE_LABEL[x.side]}の列のはずが、廊下側から${p.col}列目にいます。`);
    }
  }

  // (3) 2人の組み合わせの条件
  for (const x of c.apart) {
    const p = where.get(x.a);
    const q = where.get(x.b);
    if (p && q && isAdjacent(p, q)) {
      add('error', 'apart', [x.a, x.b], `${L(x.a)} と ${L(x.b)} が隣（前後左右・斜め）になっています（離したい組み合わせ）。`);
    }
  }
  for (const x of c.near) {
    const p = where.get(x.a);
    const q = where.get(x.b);
    const d = x.maxDistance || NEAR_DISTANCE;
    if (p && q && !isNear(p, q, d)) {
      add('error', 'near', [x.a, x.b], `${L(x.a)} と ${L(x.b)} が${d}席より離れています（近くにしたい組み合わせ）。`);
    }
  }

  // (4) 男女の配置（お知らせだけ。モードごとに見るところがちがいます）
  const mode = c.genderMode;
  if (mode === 'checker') {
    const g = genderStats(seats, roster, settings);
    if (g.sameGenderPairs > 0) {
      add('warning', 'gender', [],
        `男女のバランス：前後左右で男子どうしが隣の所が${g.maleMalePairs}か所、女子どうしが隣の所が${g.femaleFemalePairs}か所あります。`);
    }
  } else if (mode === 'columns') {
    const col = columnStats(seats, roster, settings);
    if (col.misplaced > 0) {
      add('warning', 'gender', [],
        `男子列・女子列：女子の列にいる男子が${col.maleInFemale}人、男子の列にいる女子が${col.femaleInMale}人います。`);
    }
  } else if (mode === 'columnsMixed') {
    // めやすの人数から3人以上ずれたときだけ知らせます
    const col = columnStats(seats, roster, settings);
    if (Math.abs(col.misplaced - GENDER_MIX_COUNT) >= 3) {
      add('warning', 'gender', [],
        `男子列・女子列（少しばらつかせる）：反対の列にいる人が${col.misplaced}人です（めやすは${GENDER_MIX_COUNT}人ほど）。`);
    }
  }
  return problems;
}

// ---------- 4. 男女のバランスを数える（公開） ----------
// 前後左右で隣り合う2人のうち、同じ性別どうしの組が何組あるかを数えます。
// 少ないほど男女が交互（市松模様）に近い並びです。
export function genderStats(seats, roster, settings) {
  const rows = (settings && settings.rows) || seats.length;
  const cols = (settings && settings.cols) || (seats[0] ? seats[0].length : 0);
  const gender = new Map(roster.students.map((s) => [s.id, s.gender]));
  let mm = 0;
  let ff = 0;
  let mixed = 0;
  for (let r = 1; r <= rows; r++) {
    for (let col = 1; col <= cols; col++) {
      const g1 = gender.get(seats[r - 1][col - 1]);
      if (!g1) continue; // 空席・性別未入力は数えない
      // 同じ組を2回数えないよう、「後ろ」と「窓側」の隣だけを見る
      for (const q of sideNeighbors({ row: r, col }, rows, cols)) {
        if (q.row < r || (q.row === r && q.col < col)) continue;
        const g2 = gender.get(seats[q.row - 1][q.col - 1]);
        if (!g2) continue;
        if (g1 === 'M' && g2 === 'M') mm++;
        else if (g1 === 'F' && g2 === 'F') ff++;
        else mixed++;
      }
    }
  }
  return { sameGenderPairs: mm + ff, maleMalePairs: mm, femaleFemalePairs: ff, mixedPairs: mixed };
}

// ---------- 4-2. 男子列・女子列を数える（公開） ----------
// 縦の列（教卓から後ろへのびる列）を、男・女・男・女…と交互にしたときに、
// 「反対の列にいる人」が何人いるかを数えます。
// 廊下側の1列目を男子にするか女子にするかは、反対の人が少ないほうを使います。
// 戻り値：{ parity, firstColumn, maleInFemale, femaleInMale, misplaced }
//   parity：0＝廊下側の1列目が男子の列、1＝廊下側の1列目が女子の列
export function columnStats(seats, roster, settings) {
  const rows = (settings && settings.rows) || seats.length;
  const cols = (settings && settings.cols) || (seats[0] ? seats[0].length : 0);
  const gender = new Map(roster.students.map((s) => [s.id, s.gender]));
  let best = null;
  for (const parity of [0, 1]) {
    let maleInFemale = 0;
    let femaleInMale = 0;
    for (let r = 1; r <= rows; r++) {
      for (let col = 1; col <= cols; col++) {
        const g = gender.get(seats[r - 1][col - 1]);
        if (!g) continue; // 空席・性別未入力は数えない
        const want = columnGender(col, parity);
        if (g === 'M' && want === 'F') maleInFemale++;
        if (g === 'F' && want === 'M') femaleInMale++;
      }
    }
    const misplaced = maleInFemale + femaleInMale;
    if (!best || misplaced < best.misplaced) {
      best = { parity, firstColumn: columnGender(1, parity), maleInFemale, femaleInMale, misplaced };
    }
  }
  return best;
}

// 縦の列 col（廊下側から1, 2, …）が男子の列なら 'M'、女子の列なら 'F'
// parity 0：1・3・5列目が男子、parity 1：2・4・6列目が男子
export function columnGender(col, parity) {
  return (col + parity) % 2 === 1 ? 'M' : 'F';
}

// モードの名前を画面用の言葉にします（例：'checker' → '男女交互（市松模様）'）
export function genderModeLabel(mode) {
  return GENDER_MODES[mode] || `（不明なモード：${mode}）`;
}

// ---------- 5. 席を決める前に「無理な条件」がないか調べる ----------
// 戻り値：日本語の理由の一覧（何もなければ空の配列 []）
// ここで見つかる問題は、何回やり直しても席が決まらない種類のものです。
export function findImpossibleReasons(ctx, domains = buildDomains(ctx)) {
  const { rows, cols, seatCount, students, c } = ctx;
  const L = (id) => studentLabel(ctx.allById.get(id));
  const reasons = [];

  // (1) 人数が席より多い
  if (students.length > seatCount) {
    reasons.push(`生徒が${students.length}人いますが、席は${seatCount}席しかありません。名簿の人数か教室の広さを確かめてください。`);
  }

  // (2) 指定席の席が教室の外／同じ席に2人／1人に2つの指定席
  const seatOwner = new Map();
  const studentSeat = new Map();
  for (const x of c.fixedSeats) {
    if (!(x.row >= 1 && x.row <= rows && x.col >= 1 && x.col <= cols)) {
      reasons.push(`${L(x.studentId)} の指定席（${seatLabel(x)}）が教室の中にありません。`);
      continue;
    }
    const key = `${x.row}-${x.col}`;
    if (seatOwner.has(key) && seatOwner.get(key) !== x.studentId) {
      reasons.push(`同じ席（${seatLabel(x)}）に、${L(seatOwner.get(key))} と ${L(x.studentId)} の2人が指定されています。`);
    }
    seatOwner.set(key, x.studentId);
    if (studentSeat.has(x.studentId) && studentSeat.get(x.studentId) !== key) {
      reasons.push(`${L(x.studentId)} に、指定席が2つ以上登録されています。1つにしてください。`);
    }
    studentSeat.set(x.studentId, key);
  }

  // (3) 同じ人どうしの組み合わせ
  for (const kind of ['apart', 'near']) {
    for (const x of c[kind]) {
      if (x.a === x.b) reasons.push(`「${describeConstraint(kind, x, ctx)}」は同じ生徒どうしになっています。`);
    }
  }

  // (3-2) 同じ生徒に「前の席」と「後ろの席」の両方がついている
  //       → 前と後ろは同時に守れないので、分かりやすい言葉で先に知らせます
  const frontIds = new Set(c.frontRows.map((x) => x.studentId));
  const bothIds = new Set();
  for (const x of c.backRows) {
    if (frontIds.has(x.studentId) && !bothIds.has(x.studentId)) {
      bothIds.add(x.studentId);
      reasons.push(`${L(x.studentId)} に「前の席」と「後ろの席」の両方が登録されています。どちらか1つを削除してください。`);
    }
  }

  // (4) 1人の生徒の条件どうしがぶつかっている（座ってよい席が0席）
  for (const [id, d] of domains) {
    if (bothIds.has(id)) continue; // (3-2) で知らせたので、同じことを2回言わない
    if (d.seats.length === 0) {
      reasons.push(`${L(id)} の条件どうしがぶつかって、座れる席がありません。（${d.reasons.join(' ／ ')}）`);
    }
  }

  // (5) 席の取り合い：たとえば「前の席」の生徒が前の席の数より多い
  if (reasons.length === 0) {
    const hall = findSeatShortage(domains);
    if (hall) {
      const names = hall.studentIds.sort((a, b) => ctx.allById.get(a).number - ctx.allById.get(b).number).map((id) => `${L(id)}（${domains.get(id).reasons.map(shortReason).join('・')}）`);
      reasons.push(
        `次の${hall.studentIds.length}人が座れる席は、合わせて${hall.seatCount}席しかありません：${names.join('、')}。` +
        'どれかの条件を外すか、ゆるめてください。'
      );
    }
  }

  // (6) 2人の組み合わせが、それぞれの席の条件と両立しない
  //     例：2人とも指定席で、その2席が隣どうし（離したい）
  if (reasons.length === 0) {
    const all = [];
    for (let i = 0; i < seatCount; i++) all.push(i);
    const seatsOf = (id) => (domains.has(id) ? domains.get(id).seats : all);
    const pairPossible = (x, ok) => {
      for (const i of seatsOf(x.a)) {
        for (const j of seatsOf(x.b)) {
          if (i !== j && ok(indexToPos(i, cols), indexToPos(j, cols))) return true;
        }
      }
      return false;
    };
    for (const x of c.apart) {
      if (x.a !== x.b && !pairPossible(x, (p, q) => !isAdjacent(p, q))) {
        reasons.push(`「${describeConstraint('apart', x, ctx)}」は、2人の席の条件（指定席・前の席・後ろの席・端の列）のせいで、どうしても隣になってしまいます。`);
      }
    }
    for (const x of c.near) {
      const d = x.maxDistance || NEAR_DISTANCE;
      if (x.a !== x.b && !pairPossible(x, (p, q) => isNear(p, q, d))) {
        reasons.push(`「${describeConstraint('near', x, ctx)}」は、2人の席の条件（指定席・前の席・後ろの席・端の列）のせいで、${d}席以内に置けません。`);
      }
    }
  }

  // (7) 1人に組み合わせの条件が集まりすぎている（動作確認で追加）
  //     例：角の指定席の生徒に「近くにしたい」相手が9人 → 角から2席以内は8席しかない
  //     例：36人満席で、1人を35人全員と「離したい」→ まわりの席に座れる人がいない
  //     2人ずつ見ると大丈夫なので (6) では見つからず、席を並べて試すと何秒もかかるため、先に調べます。
  if (reasons.length === 0) {
    const all = [];
    for (let i = 0; i < seatCount; i++) all.push(i);
    const seatsOf = (id) => (domains.has(id) ? domains.get(id).seats : all);
    // 席 i から距離 d 以内の席の数（自分の席は数えない）
    const countWithin = (i, d) => {
      const p = indexToPos(i, cols);
      let n = 0;
      for (let j = 0; j < seatCount; j++) {
        if (j !== i && isNear(p, indexToPos(j, cols), d)) n++;
      }
      return n;
    };
    const emptySeats = seatCount - students.length; // 空席の数（36人なら0）
    for (const s of students) {
      // 「近くにしたい」相手の数（距離ごと）。どの席に座っても近くの席が足りなければ無理
      const nearByDist = new Map();
      for (const x of c.near) {
        if (x.a === x.b || (x.a !== s.id && x.b !== s.id)) continue;
        const d = x.maxDistance || NEAR_DISTANCE;
        nearByDist.set(d, (nearByDist.get(d) || 0) + 1);
      }
      for (const [d, k] of nearByDist) {
        const most = Math.max(...seatsOf(s.id).map((i) => countWithin(i, d)));
        if (k > most) {
          reasons.push(`${L(s.id)} には「近くにしたい」相手が${k}人いますが、${L(s.id)} の席から${d}席以内には多くても${most}席しかありません。近くにしたい相手を減らしてください。`);
        }
      }
      // 「離したい」相手の数。まわり（前後左右・斜め）の席を、離したい相手以外の生徒と空席で埋めきれなければ無理
      const apartCount = c.apart.filter((x) => x.a !== x.b && (x.a === s.id || x.b === s.id)).length;
      if (apartCount > 0) {
        const fillers = students.length - 1 - apartCount + emptySeats; // まわりに来てもよい人＋空席
        const fewest = Math.min(...seatsOf(s.id).map((i) => countWithin(i, 1)));
        if (fillers < fewest) {
          reasons.push(`${L(s.id)} には「離したい」相手が${apartCount}人いて、${L(s.id)} のまわり（前後左右・斜めの${fewest}席）に座れる生徒が足りません。離したい相手を減らしてください。`);
        }
      }
    }
  }
  return reasons;
}

// 理由の文から「指定席」「前の席」などの見出しだけを取り出します
function shortReason(text) {
  return text.split('：')[0];
}

// 席の取り合いを調べます（二部マッチング）。
// 条件のある生徒全員に、別々の席を割り当てられるかを確かめ、
// 無理なときは「この人たちに対して席が足りない」というグループを返します。
// 戻り値：null（足りている）または { studentIds: [...], seatCount: 数 }
export function findSeatShortage(domains) {
  const ids = [...domains.keys()];
  const seatToStudent = new Map(); // 席番号 → 生徒ID
  const studentToSeat = new Map(); // 生徒ID → 席番号

  // 生徒 id に席を見つける（ほかの生徒に席をゆずってもらう道も探す）
  function tryAssign(id, visited) {
    for (const s of domains.get(id).seats) {
      if (visited.has(s)) continue;
      visited.add(s);
      const other = seatToStudent.get(s);
      if (other === undefined || tryAssign(other, visited)) {
        seatToStudent.set(s, id);
        studentToSeat.set(id, s);
        return true;
      }
    }
    return false;
  }

  for (const id of ids) {
    if (!tryAssign(id, new Set())) {
      // 席が見つからなかった生徒から、席を取り合っている生徒たちを集める
      const group = new Set([id]);
      const seats = new Set();
      const queue = [id];
      while (queue.length > 0) {
        const cur = queue.shift();
        for (const s of domains.get(cur).seats) {
          if (seats.has(s)) continue;
          seats.add(s);
          const owner = seatToStudent.get(s);
          if (owner !== undefined && !group.has(owner)) {
            group.add(owner);
            queue.push(owner);
          }
        }
      }
      return { studentIds: [...group], seatCount: seats.size };
    }
  }
  return null;
}
