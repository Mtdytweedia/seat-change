// =============================================================
// seating.js  ―  席替えの画面（seating.html）の動き
// -------------------------------------------------------------
// できること
//  1. 「自動で席を決める」で、条件を守った座席表を作る
//  2. 向き（教師用／生徒用）を切り替える
//  3. 2人をタップ、またはドラッグで入れ替える。条件に反したら警告を出す
//  4. 座席表に題名をつけて履歴に保存する
//
// 作業中の座席表は「下書き」として自動で保存されるので、
// ページを閉じても、次に開くと続きから使えます。
// =============================================================

import {
  loadSettings, saveSettings, loadRoster, loadConstraints,
  newChart, saveChart, loadDraft, saveDraft,
} from './storage.js';
import { renderSeatChart, mapById } from './seat-view.js';
import { checkChart, solveSeats, checkerName } from './seat-check.js';

// ---------- 1. 画面の部品を取り出す ----------
const $ = (id) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`[seating.js] id="${id}" の部品が seating.html に見つかりません。`);
  return el;
};
const solveButton = $('solve-button');
const viewButton = $('view-button');
const undoButton = $('undo-button');
const solveProblems = $('solve-problems');
const chartArea = $('chart-area');
const checkSummary = $('check-summary');
const checkList = $('check-list');
const swapWarning = $('swap-warning');
const swapWarningList = $('swap-warning-list');
const titleInput = $('title-input');
const noteInput = $('note-input');
const saveStatus = $('save-status');

// ---------- 2. データを読む ----------
const settings = loadSettings();
const roster = loadRoster();
const constraints = loadConstraints();
let draft = loadDraft(); // 作業中の座席表（なければ null）
let selected = null; // タップで選んでいる席 { row, col }
const history = []; // 「1つ前に戻す」ための、入れ替え前の座席の記録

$('checker-name').textContent = `条件チェック：${checkerName}`;

// 生徒の id → 生徒。名簿にいない生徒は、下書きに残っている名簿の写しから探す
function studentsMap() {
  const map = mapById(draft && draft.studentsSnapshot ? draft.studentsSnapshot : []);
  for (const s of roster.students) map.set(s.id, s); // 今の名簿を優先
  return map;
}

// 今日の日付から題名の例を作る（例：2026年12月10日の席替え）
function defaultTitle() {
  const d = new Date();
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日の席替え`;
}

// 座席の配列をまるごとコピーする（元に戻すときのため）
const copySeats = (seats) => seats.map((line) => line.slice());

// ---------- 3. 画面を描き直す ----------
function render() {
  viewButton.textContent = settings.view === 'student' ? '向き：生徒用（教卓が上）' : '向き：教師用（教卓が下）';
  undoButton.disabled = history.length === 0;

  if (roster.students.length === 0) {
    chartArea.innerHTML = '<p class="note">名簿が登録されていません。メニューの「名簿」から登録してください。</p>';
    solveButton.disabled = true;
    return;
  }
  if (!draft) {
    chartArea.innerHTML = '<p class="note">まだ座席表がありません。「自動で席を決める」を押してください。</p>';
    checkSummary.textContent = '';
    checkList.innerHTML = '';
    return;
  }

  // 条件のチェック
  const violations = checkChart(draft.seats, roster, constraints, settings);
  const errors = violations.filter((v) => v.level === 'error');
  const badIds = new Set(errors.flatMap((v) => v.studentIds || []));
  const fixedIds = new Set(constraints.fixedSeats.map((f) => f.studentId));

  renderSeatChart(chartArea, {
    seats: draft.seats,
    studentsById: studentsMap(),
    view: settings.view,
    selected,
    badIds,
    fixedIds,
  });

  // チェック結果の一覧
  checkSummary.textContent = errors.length === 0 ? '✔ 必ず守る条件は、すべて守られています。' : `✖ 守られていない条件が ${errors.length} 件あります（赤い枠の生徒）。`;
  checkSummary.style.color = errors.length === 0 ? '' : 'var(--danger)';
  checkList.innerHTML = '';
  for (const v of violations) {
    const li = document.createElement('li');
    li.className = v.level === 'error' ? 'error' : 'warning';
    li.textContent = (v.level === 'error' ? '' : '（参考）') + v.message;
    checkList.appendChild(li);
  }

  if (!titleInput.value) titleInput.value = draft.title || defaultTitle();
  if (!noteInput.value) noteInput.value = draft.note || '';
  saveStatus.textContent = draft.unsaved ? 'まだ保存していない変更があります。' : (draft.savedChartId ? '保存済みです。' : '');
}

// エラー（必ず守る条件）のメッセージだけを集める
function errorMessages(seats) {
  return checkChart(seats, roster, constraints, settings)
    .filter((v) => v.level === 'error')
    .map((v) => v.message);
}

// ---------- 4. 自動で席を決める ----------
solveButton.addEventListener('click', () => {
  if (draft && draft.unsaved && !confirm('保存していない座席表があります。新しく決め直しますか？')) return;
  solveProblems.innerHTML = '';
  hideSwapWarning();

  // 条件が多いと数秒かかることがあるので、「考えています」を先に表示してから計算する
  // （setTimeout で一度画面を描かせてから solveSeats を呼ぶ。二度押し防止にボタンも止める）
  const busy = document.createElement('li');
  busy.textContent = '席を決めています…（条件が多いと数秒かかります）';
  solveProblems.appendChild(busy);
  solveButton.disabled = true;
  setTimeout(() => {
    try {
      runSolve();
    } finally {
      busy.remove();
      solveButton.disabled = false;
    }
  }, 30);
});

// 実際に席を決めて、結果を表示する
function runSolve() {
  const result = solveSeats(roster, constraints, settings);
  if (!result || !result.ok) {
    // 決められなかった：原因を日本語で出す
    const reasons = (result && result.reasons) || ['原因が分かりませんでした。'];
    const head = document.createElement('li');
    head.textContent = '条件を全部守る席の決め方が見つかりませんでした。次の条件を見直してください：';
    solveProblems.appendChild(head);
    for (const r of reasons) {
      const li = document.createElement('li');
      li.textContent = '・' + r;
      solveProblems.appendChild(li);
    }
    return;
  }

  draft = newChart(titleInput.value || defaultTitle(), settings.rows, settings.cols);
  draft.seats = result.seats;
  draft.unsaved = true;
  draft.savedChartId = null;
  history.length = 0;
  selected = null;
  saveDraft(draft);
  render();
}

// ---------- 5. 向きの切り替え ----------
viewButton.addEventListener('click', () => {
  settings.view = settings.view === 'student' ? 'teacher' : 'student';
  saveSettings(settings); // 次に開いたときも同じ向きにする
  render();
});

// ---------- 6. 2つの席を入れ替える ----------
function swapSeats(p, q) {
  if (p.row === q.row && p.col === q.col) return;
  const a = draft.seats[p.row - 1][p.col - 1];
  const b = draft.seats[q.row - 1][q.col - 1];
  if (!a && !b) return; // 空席どうしは何もしない

  const before = errorMessages(draft.seats);
  history.push(copySeats(draft.seats));
  if (history.length > 30) history.shift(); // 記録は30回分まで

  draft.seats[p.row - 1][p.col - 1] = b;
  draft.seats[q.row - 1][q.col - 1] = a;
  draft.unsaved = true;
  saveDraft(draft);

  // 入れ替えで「新しく」破った条件があれば警告を出す
  const after = errorMessages(draft.seats);
  const newOnes = after.filter((m) => !before.includes(m));
  if (newOnes.length > 0) showSwapWarning(newOnes);
  else hideSwapWarning();
  render();
}

function showSwapWarning(messages) {
  swapWarningList.innerHTML = '';
  for (const m of messages) {
    const li = document.createElement('li');
    li.textContent = m;
    swapWarningList.appendChild(li);
  }
  swapWarning.hidden = false;
  swapWarning.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function hideSwapWarning() {
  swapWarning.hidden = true;
}

// 1つ前に戻す
function undo() {
  if (history.length === 0) return;
  draft.seats = history.pop();
  draft.unsaved = true;
  saveDraft(draft);
  selected = null;
  hideSwapWarning();
  render();
}
undoButton.addEventListener('click', undo);
$('swap-undo').addEventListener('click', undo);
$('swap-keep').addEventListener('click', hideSwapWarning);

// ---------- 7. タップとドラッグ ----------
// 指を置いた → 少し動いたら「ドラッグ」、動かさずに離したら「タップ」として扱います。
let press = null; // { row, col, x, y, dragging, ghost }

function seatFromElement(el) {
  const cell = el && el.closest ? el.closest('.seat') : null;
  if (!cell || !chartArea.contains(cell)) return null;
  return { row: Number(cell.dataset.row), col: Number(cell.dataset.col), cell };
}

chartArea.addEventListener('pointerdown', (e) => {
  const seat = seatFromElement(e.target);
  if (!seat || !draft) return;
  press = { row: seat.row, col: seat.col, x: e.clientX, y: e.clientY, dragging: false, ghost: null };
  // 指（マウス）が座席表の外に出ても、離したことが分かるようにする
  chartArea.setPointerCapture(e.pointerId);
});

chartArea.addEventListener('pointermove', (e) => {
  if (!press) return;
  const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y);
  if (!press.dragging && moved > 12) {
    // ドラッグ開始：指についてくる名札を作る
    press.dragging = true;
    const cell = chartArea.querySelector(`.seat[data-row="${press.row}"][data-col="${press.col}"]`);
    press.ghost = cell.cloneNode(true);
    press.ghost.classList.add('drag-ghost');
    press.ghost.style.width = cell.offsetWidth + 'px';
    document.body.appendChild(press.ghost);
    cell.classList.add('drag-source');
  }
  if (press.dragging) {
    e.preventDefault();
    press.ghost.style.left = e.clientX - press.ghost.offsetWidth / 2 + 'px';
    press.ghost.style.top = e.clientY - press.ghost.offsetHeight / 2 + 'px';
    // 指の下の席を目立たせる
    chartArea.querySelectorAll('.seat.drop-target').forEach((c) => c.classList.remove('drop-target'));
    const over = seatFromElement(document.elementFromPoint(e.clientX, e.clientY));
    if (over) over.cell.classList.add('drop-target');
  }
});

function endPress(e, cancelled) {
  if (!press) return;
  const p = press;
  press = null;
  if (p.ghost) p.ghost.remove();
  if (cancelled) return render();

  if (p.dragging) {
    // ドラッグ：離した場所の席と入れ替える
    const target = seatFromElement(document.elementFromPoint(e.clientX, e.clientY));
    selected = null;
    if (target) swapSeats(p, target);
    else render();
    return;
  }
  // タップ
  if (!selected) {
    selected = { row: p.row, col: p.col }; // 1人目を選ぶ
    render();
  } else if (selected.row === p.row && selected.col === p.col) {
    selected = null; // 同じ席をもう一度タップ → 選ぶのをやめる
    render();
  } else {
    const first = selected;
    selected = null;
    swapSeats(first, p); // 2人目をタップ → 入れ替え
  }
}
chartArea.addEventListener('pointerup', (e) => endPress(e, false));
chartArea.addEventListener('pointercancel', (e) => endPress(e, true));

// ---------- 8. 保存 ----------
titleInput.addEventListener('input', () => {
  if (draft) { draft.title = titleInput.value; draft.unsaved = true; saveDraft(draft); }
});
noteInput.addEventListener('input', () => {
  if (draft) { draft.note = noteInput.value; draft.unsaved = true; saveDraft(draft); }
});

$('save-button').addEventListener('click', () => {
  if (!draft) {
    saveStatus.textContent = '保存する座席表がありません。先に「自動で席を決める」を押してください。';
    return;
  }
  const map = studentsMap();
  const seatedIds = draft.seats.flat().filter(Boolean);
  // 名簿の写し：今の名簿＋（名簿から消えたけれど座っている生徒）
  const snapshot = roster.students.map(({ id, number, name, gender }) => ({ id, number, name, gender }));
  for (const id of seatedIds) {
    if (!snapshot.some((s) => s.id === id) && map.has(id)) {
      const { number, name, gender } = map.get(id);
      snapshot.push({ id, number, name, gender });
    }
  }

  const chart = {
    id: draft.savedChartId || draft.id, // 同じ下書きを2回保存したら上書き
    title: titleInput.value.trim() || defaultTitle(),
    createdAt: new Date().toISOString(),
    rows: draft.rows,
    cols: draft.cols,
    seats: copySeats(draft.seats),
    studentsSnapshot: snapshot,
    warnings: errorMessages(draft.seats),
    note: noteInput.value,
  };
  saveChart(chart);
  draft.savedChartId = chart.id;
  draft.title = chart.title;
  draft.unsaved = false;
  saveDraft(draft);
  render();
  saveStatus.textContent = `「${chart.title}」を保存しました。` + (chart.warnings.length ? `（守られていない条件 ${chart.warnings.length} 件も一緒に記録しました）` : '');
});

// ---------- 9. 最初の表示 ----------
render();
