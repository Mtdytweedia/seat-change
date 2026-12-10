// =============================================================
// seat-check-fallback.js  ―  条件チェックと席決めの「仮の版」
// -------------------------------------------------------------
// 本番の関数は「席を決める仕組み」の作業で js/seat-solver.js に入ります。
// js/seat-check.js が、seat-solver.js があればそちらを、なければ
// このファイルを使います。画面づくりを先に進めるための代わりです。
//
// 形（seat-solver.js と同じ）
//   checkChart(seats, roster, constraints, settings)
//     → [{ level: 'error'|'warning', type, studentIds: [...], message: '日本語' }]
//   solveSeats(roster, constraints, settings)
//     → { ok: true, seats } または { ok: false, reasons: ['日本語', ...] }
// =============================================================

import { isAdjacent, isNear, isFrontRow, isBackRow, isEdgeColumn, sideNeighbors, seatLabel } from './seat-geometry.js';

// 座席表から「生徒id → 位置 {row, col}」の表を作ります
function positionsOf(seats) {
  const pos = new Map();
  seats.forEach((line, r) =>
    line.forEach((id, c) => {
      if (id) pos.set(id, { row: r + 1, col: c + 1 });
    })
  );
  return pos;
}

// 条件が破られていないか調べます
export function checkChart(seats, roster, constraints, settings) {
  const result = [];
  const active = roster.students.filter((s) => s.active !== false);
  const byId = new Map(roster.students.map((s) => [s.id, s]));
  const activeIds = new Set(active.map((s) => s.id));
  const name = (id) => (byId.get(id) ? byId.get(id).name : '（名簿にいない生徒）');
  const pos = positionsOf(seats);
  const add = (type, studentIds, message) => result.push({ level: 'error', type, studentIds, message });

  // 席がない生徒
  for (const s of active) {
    if (!pos.has(s.id)) add('missing', [s.id], `${s.name}の席がありません。`);
  }
  // 固定席
  for (const f of constraints.fixedSeats) {
    if (!activeIds.has(f.studentId)) continue;
    const p = pos.get(f.studentId);
    if (p && (p.row !== f.row || p.col !== f.col)) {
      add('fixedSeats', [f.studentId], `${name(f.studentId)}は「${seatLabel(f)}」に固定ですが、ちがう席です（固定席）。`);
    }
  }
  // 前の席
  for (const f of constraints.frontRows) {
    if (!activeIds.has(f.studentId)) continue;
    const p = pos.get(f.studentId);
    if (p && !isFrontRow(p, f.maxRow)) {
      add('frontRows', [f.studentId], `${name(f.studentId)}は前から${f.maxRow}番目までの席にする条件ですが、${p.row}番目です（前の席）。`);
    }
  }
  // 一番後ろの席
  for (const f of constraints.backRows || []) {
    if (!activeIds.has(f.studentId)) continue;
    const p = pos.get(f.studentId);
    if (p && !isBackRow(p, f.rowCount || 1, settings.rows)) {
      add('backRows', [f.studentId], `${name(f.studentId)}は後ろから${f.rowCount || 1}番目までの席にする条件ですが、前から${p.row}番目です（後ろの席）。`);
    }
  }
  // 端の列
  const sideText = { window: '窓側', hallway: '廊下側', either: '窓側か廊下側' };
  for (const f of constraints.edgeColumns) {
    if (!activeIds.has(f.studentId)) continue;
    const p = pos.get(f.studentId);
    if (p && !isEdgeColumn(p, f.side, settings.cols)) {
      add('edgeColumns', [f.studentId], `${name(f.studentId)}は${sideText[f.side]}の端の列にする条件ですが、ちがう列です（端の席）。`);
    }
  }
  // 離したい2人
  for (const f of constraints.apart) {
    if (!activeIds.has(f.a) || !activeIds.has(f.b)) continue;
    const p = pos.get(f.a);
    const q = pos.get(f.b);
    if (p && q && isAdjacent(p, q)) {
      add('apart', [f.a, f.b], `${name(f.a)}と${name(f.b)}が隣になっています（離したい組み合わせ）。`);
    }
  }
  // 近くにしたい2人
  for (const f of constraints.near) {
    if (!activeIds.has(f.a) || !activeIds.has(f.b)) continue;
    const p = pos.get(f.a);
    const q = pos.get(f.b);
    if (p && q && !isNear(p, q, f.maxDistance)) {
      add('near', [f.a, f.b], `${name(f.a)}と${name(f.b)}が${f.maxDistance}席以内になっていません（近くにしたい組み合わせ）。`);
    }
  }
  // 男女バランス（できれば、の条件なので warning）
  if (constraints.genderBalance && constraints.genderBalance.enabled) {
    let mm = 0;
    let ff = 0;
    for (const [id, p] of pos) {
      const g = byId.get(id) && byId.get(id).gender;
      for (const q of sideNeighbors(p, settings.rows, settings.cols)) {
        if (q.row < p.row || (q.row === p.row && q.col < p.col)) continue; // 同じ組を2回数えない
        const other = seats[q.row - 1][q.col - 1];
        const g2 = other && byId.get(other) && byId.get(other).gender;
        if (g && g === g2) g === 'M' ? mm++ : ff++;
      }
    }
    if (mm + ff > 0) {
      result.push({ level: 'warning', type: 'gender', studentIds: [], message: `前後左右で男子どうしの隣が${mm}か所、女子どうしの隣が${ff}か所あります。` });
    }
  }
  return result;
}

// 仮の席決め：ランダムに並べて、条件を守れるまで何回もやり直すだけ（本番の版はもっと賢い）
export function solveSeats(roster, constraints, settings) {
  const active = roster.students.filter((s) => s.active !== false);
  if (active.length > settings.rows * settings.cols) {
    return { ok: false, reasons: [`席が${settings.rows * settings.cols}席なのに、生徒が${active.length}人います。`] };
  }
  for (let attempt = 0; attempt < 3000; attempt++) {
    const seats = Array.from({ length: settings.rows }, () => Array(settings.cols).fill(null));
    const free = [];
    for (let r = 1; r <= settings.rows; r++) for (let c = 1; c <= settings.cols; c++) free.push({ row: r, col: c });
    // 固定席を先に置く
    const fixedIds = new Set();
    for (const f of constraints.fixedSeats) {
      if (!active.some((s) => s.id === f.studentId)) continue;
      seats[f.row - 1][f.col - 1] = f.studentId;
      fixedIds.add(f.studentId);
      const i = free.findIndex((p) => p.row === f.row && p.col === f.col);
      if (i >= 0) free.splice(i, 1);
    }
    // 残りをシャッフルして置く
    for (let i = free.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [free[i], free[j]] = [free[j], free[i]];
    }
    active.filter((s) => !fixedIds.has(s.id)).forEach((s, i) => {
      seats[free[i].row - 1][free[i].col - 1] = s.id;
    });
    const errors = checkChart(seats, roster, constraints, settings).filter((v) => v.level === 'error');
    if (errors.length === 0) return { ok: true, seats };
  }
  return { ok: false, reasons: ['（仮の版）3000回試しても条件を全部守る並べ方が見つかりませんでした。'] };
}
