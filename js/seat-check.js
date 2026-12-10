// =============================================================
// seat-check.js  ―  「席を決める関数」「条件チェック関数」の窓口
// -------------------------------------------------------------
// 画面のプログラムは、このファイルの関数だけを使います。
// ・js/seat-solver.js（本番の版）があれば、そちらを使います。
// ・まだなければ js/seat-check-fallback.js（仮の版）を使います。
// どちらを使っているかは checkerName で分かります（画面の下に表示）。
// =============================================================

import * as fallback from './seat-check-fallback.js';

let impl = fallback;
export let checkerName = '仮の版';

try {
  // 本番の版を読み込んでみる（ファイルがなければ catch に進む）
  const real = await import('./seat-solver.js');
  if (typeof real.checkChart === 'function' && typeof real.solveSeats === 'function') {
    impl = real;
    checkerName = '本番の版';
  } else {
    console.warn('[seat-check] seat-solver.js に checkChart / solveSeats が見つからないので仮の版を使います');
  }
} catch (e) {
  console.info('[seat-check] seat-solver.js がまだないので仮の版を使います', e.message);
}

// 条件チェック → [{ level, type, studentIds, message }]
export function checkChart(seats, roster, constraints, settings) {
  return impl.checkChart(seats, roster, constraints, settings);
}

// 自動で席を決める → { ok: true, seats } / { ok: false, reasons: [...] }
export function solveSeats(roster, constraints, settings) {
  return impl.solveSeats(roster, constraints, settings);
}
