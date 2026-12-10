// =============================================================
// seat-geometry.js  ―  座席の位置についての共通の計算
// -------------------------------------------------------------
// 「隣」「近く」「端」「前の席」「一番後ろの席」の意味を、ここ1か所で決めます。
// 席を決める仕組み・画面・動作確認のすべてがこの関数を使うので、
// 意味を変えたいときはここだけ直せば全体が変わります。
//
// 座席の位置 { row, col }（どちらも1から数える）
//   row：教卓に近い方から 1〜6（1＝いちばん前）
//   col：廊下側から 1〜6（1＝廊下側の端、6＝窓側の端）
// =============================================================

import { FRONT_ROW_LIMIT, BACK_ROW_LIMIT, NEAR_DISTANCE } from './storage.js';

// 2つの席の「距離」＝縦・横の差の大きい方（チェビシェフ距離）。
// 例：斜め隣は 1、1つ飛ばした斜めは 2。
export function seatDistance(p, q) {
  return Math.max(Math.abs(p.row - q.row), Math.abs(p.col - q.col));
}

// 前後左右・斜めで隣り合っているか（離したい2人のチェックに使う）
export function isAdjacent(p, q) {
  return seatDistance(p, q) === 1;
}

// 「近く」＝縦横斜めで2席以内か（近くにしたい2人のチェックに使う）
export function isNear(p, q, maxDistance = NEAR_DISTANCE) {
  return seatDistance(p, q) <= maxDistance;
}

// 「前の席」＝前から2番目（教卓側から2行）までか
export function isFrontRow(p, maxRow = FRONT_ROW_LIMIT) {
  return p.row <= maxRow;
}

// 「一番後ろの席」＝後ろから rowCount 番目（教卓から遠い方から rowCount 行）までか。
// rows は教室の縦の数（6）。例：rows=6, rowCount=1 → 6番目だけ。rowCount=2 → 5・6番目。
export function isBackRow(p, rowCount = BACK_ROW_LIMIT, rows) {
  if (!rows) throw new Error('[isBackRow] 教室の縦の数（rows）が渡されていません。');
  return p.row > rows - rowCount;
}

// 端の列か。side は 'window'（窓側）/ 'hallway'（廊下側）/ 'either'（どちらでも）
export function isEdgeColumn(p, side, cols) {
  if (side === 'hallway') return p.col === 1;
  if (side === 'window') return p.col === cols;
  if (side === 'either') return p.col === 1 || p.col === cols;
  throw new Error(`[isEdgeColumn] side の値「${side}」が正しくありません。`);
}

// 前後左右の隣（男女バランスの計算に使う）
export function sideNeighbors(p, rows, cols) {
  const list = [
    { row: p.row - 1, col: p.col },
    { row: p.row + 1, col: p.col },
    { row: p.row, col: p.col - 1 },
    { row: p.row, col: p.col + 1 },
  ];
  return list.filter((q) => q.row >= 1 && q.row <= rows && q.col >= 1 && q.col <= cols);
}

// 席を人が読める言葉にします（例：「前から2番目・廊下側から3列目」）
export function seatLabel(p) {
  return `前から${p.row}番目・廊下側から${p.col}列目`;
}
