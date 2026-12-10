// =============================================================
// seat-view.js  ―  座席表（6×6のマス目）を画面に描く部品
// -------------------------------------------------------------
// 席替えの画面（seating.html）と履歴の画面（history.html）の両方で使います。
//
// 向き（決定事項）
//   教師用 'teacher'：教卓が手前（下）。左＝廊下側、右＝窓側
//     → 画面の上から row 6,5,…,1 の順、左から col 1,2,…,6 の順に並べる
//   生徒用 'student'：教師用を180度回した向き。教卓が奥（上）。左＝窓側、右＝廊下側
//     → 画面の上から row 1,2,…,6 の順、左から col 6,5,…,1 の順に並べる
// データの row / col は向きに関係なく同じで、並べる順番だけを変えます。
// =============================================================

import { GENDER } from './storage.js';

// 画面の上から何行目に、どの row を置くか（向きによって逆順にする）
function order(n, reverse) {
  const list = Array.from({ length: n }, (_, i) => i + 1); // [1, 2, …, n]
  return reverse ? list.reverse() : list;
}

// 座席表を描きます。
//   container : 描く場所（div 要素）
//   options = {
//     seats       : seats[row-1][col-1] = 生徒id か null
//     studentsById: Map（生徒id → { number, name, gender }）
//     view        : 'teacher' か 'student'
//     selected    : 選んでいる席 { row, col }（なければ null）
//     badIds      : 条件に反している生徒の id の Set（赤い枠になる）
//     fixedIds    : 固定席の生徒の id の Set（「固定」の印がつく）
//   }
export function renderSeatChart(container, options) {
  const { seats, studentsById, view = 'teacher', selected = null, badIds = new Set(), fixedIds = new Set() } = options;
  if (!container) throw new Error('[renderSeatChart] 描く場所（container）が見つかりません。');
  if (!Array.isArray(seats) || seats.length === 0) throw new Error('[renderSeatChart] 座席表のデータ（seats）がありません。');

  const rows = seats.length;
  const cols = seats[0].length;
  const isTeacher = view !== 'student';

  container.innerHTML = '';
  container.className = 'seat-chart ' + (isTeacher ? 'view-teacher' : 'view-student');

  // 「教卓」の帯を作る
  const desk = document.createElement('div');
  desk.className = 'desk';
  desk.textContent = '教 卓';

  // 左右の「廊下側」「窓側」の見出し
  const sides = document.createElement('div');
  sides.className = 'side-labels';
  const left = document.createElement('span');
  const right = document.createElement('span');
  left.textContent = isTeacher ? '← 廊下側' : '← 窓側';
  right.textContent = isTeacher ? '窓側 →' : '廊下側 →';
  sides.append(left, right);

  // マス目
  const grid = document.createElement('div');
  grid.className = 'seat-grid';
  grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;

  // 教師用：上が後ろ（row が大きい方）なので row を逆順に。生徒用：col を逆順に。
  for (const row of order(rows, isTeacher)) {
    for (const col of order(cols, !isTeacher)) {
      const id = seats[row - 1][col - 1];
      const cell = document.createElement('div');
      cell.className = 'seat';
      cell.dataset.row = row; // どの席かを覚えておく（タップしたときに使う）
      cell.dataset.col = col;
      if (id) {
        const s = studentsById.get(id);
        if (s) {
          cell.classList.add(s.gender === 'M' ? 'male' : s.gender === 'F' ? 'female' : 'nogender');
          cell.innerHTML = '<span class="seat-num"></span><span class="seat-name"></span>';
          // 名前は textContent で入れる（記号が入っていても安全）
          cell.querySelector('.seat-num').textContent = `${s.number}${GENDER[s.gender] ? ' ' + GENDER[s.gender] : ''}`;
          cell.querySelector('.seat-name').textContent = s.name;
        } else {
          cell.classList.add('unknown');
          cell.textContent = '（名簿にいない）';
        }
        if (badIds.has(id)) cell.classList.add('bad');
        if (fixedIds.has(id)) {
          const tag = document.createElement('span');
          tag.className = 'seat-tag';
          tag.textContent = '固定';
          cell.appendChild(tag);
        }
      } else {
        cell.classList.add('empty');
        cell.textContent = '空席';
      }
      if (selected && selected.row === row && selected.col === col) cell.classList.add('selected');
      grid.appendChild(cell);
    }
  }

  // 教師用は教卓が下（手前）、生徒用は教卓が上（奥）
  if (isTeacher) container.append(sides, grid, desk);
  else container.append(desk, sides, grid);
}

// 生徒の一覧（配列）から「id → 生徒」の Map を作ります
export function mapById(students) {
  return new Map(students.map((s) => [s.id, s]));
}
