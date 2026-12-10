// =============================================================
// constraints.js  ―  条件の登録画面（constraints.html）の動き
// -------------------------------------------------------------
// 流れ：
//   1. 名簿と条件を読み込む（loadRoster / loadConstraints）
//   2. 生徒の選択肢・一覧・席の図を作って表示する（renderAll）
//   3. 「＋追加」「削除」のたびに条件を保存し、表示を作り直す（commit）
//   4. 「この条件で席を決められるか試す」で、実際に席を決めてみる（solveSeats）
// =============================================================

import { loadRoster, loadConstraints, saveConstraints, loadSettings, GENDER, FRONT_ROW_LIMIT, BACK_ROW_LIMIT, NEAR_DISTANCE, GENDER_MODES, GENDER_MIX_COUNT, genderModeOf } from './storage.js';
import { seatLabel } from './seat-geometry.js';
import { solveSeats, buildContext, findImpossibleReasons, describeConstraint, studentLabel, backRowText } from './seat-solver.js';

// ---------- 画面の部品を取ってくる ----------
const $ = (id) => {
  const el = document.getElementById(id);
  // 部品が見つからないときは、どの id かを表示して止める
  if (!el) throw new Error(`[constraints.js] 画面に id="${id}" の部品がありません`);
  return el;
};

// ---------- データ ----------
const settings = loadSettings();
const roster = loadRoster();
// 席替えに入る生徒だけ（出席番号の順）
const students = roster.students.filter((s) => s.active !== false);
const byId = new Map(roster.students.map((s) => [s.id, s]));
let constraints = loadConstraints();

// 指定席の図で選んだ席（まだ選んでいなければ null）
let pickedSeat = null;

// ---------- 保存して、表示を作り直す ----------
function commit() {
  try {
    saveConstraints(constraints);
  } catch (e) {
    window.showError(e.message, '場所：constraints.js の commit');
    return;
  }
  $('try-result').innerHTML = ''; // 前に試した結果は古くなるので消す
  renderAll();
}

// ---------- 表示 ----------
function renderAll() {
  $('no-roster').hidden = students.length > 0;
  fillStudentSelects();
  renderPicker();
  renderList('fixed-list', 'fixedSeats');
  renderList('front-list', 'frontRows');
  renderList('back-list', 'backRows');
  renderList('edge-list', 'edgeColumns');
  renderList('apart-list', 'apart');
  renderList('near-list', 'near');
  renderGenderModes();
  renderSummary();
}

// 生徒を選ぶ欄（select）に、名簿の生徒を入れる
function fillStudentSelects() {
  const ids = ['fixed-student', 'front-student', 'back-student', 'edge-student', 'apart-a', 'apart-b', 'near-a', 'near-b'];
  for (const id of ids) {
    const sel = $(id);
    const before = sel.value; // 選んでいた生徒は、作り直しても選んだままにする
    sel.innerHTML = '';
    const first = document.createElement('option');
    first.value = '';
    first.textContent = '生徒を選ぶ';
    sel.appendChild(first);
    for (const s of students) {
      const o = document.createElement('option');
      o.value = s.id;
      o.textContent = `${s.number}番 ${s.name}${GENDER[s.gender] ? `（${GENDER[s.gender]}）` : ''}`;
      sel.appendChild(o);
    }
    sel.value = byId.has(before) ? before : '';
  }
}

// 登録した条件の一覧（1件ごとに「削除」ボタンつき）
function renderList(listId, kind) {
  const ul = $(listId);
  ul.innerHTML = '';
  const ctx = buildContext(roster, constraints, settings);
  constraints[kind].forEach((item, index) => {
    const li = document.createElement('li');
    const text = document.createElement('span');
    text.textContent = describeConstraint(kind, item, ctx).replace(/^[^：]+：/, ''); // 見出し「指定席：」は省く
    if (item.reason) {
      const small = document.createElement('small');
      small.textContent = `　メモ：${item.reason}`;
      text.appendChild(small);
    }
    const del = document.createElement('button');
    del.className = 'danger';
    del.textContent = '削除';
    del.onclick = () => {
      constraints[kind].splice(index, 1);
      commit();
    };
    li.append(text, del);
    ul.appendChild(li);
  });
  if (constraints[kind].length === 0) {
    const li = document.createElement('li');
    li.textContent = 'まだありません';
    li.style.color = '#888';
    ul.appendChild(li);
  }
}

// 指定席を選ぶ図。教卓が手前（画面の下）、廊下側が左、窓側が右。
// そのため、いちばん上に「前から6番目」、いちばん下に「前から1番目」を並べます。
function renderPicker() {
  const box = $('fixed-picker');
  box.innerHTML = '';
  box.style.gridTemplateColumns = `repeat(${settings.cols}, 1fr)`;
  addLabel(box, '（後ろ）', '');
  // すでに指定席になっている席 → その生徒
  const taken = new Map(constraints.fixedSeats.map((x) => [`${x.row}-${x.col}`, x.studentId]));
  for (let row = settings.rows; row >= 1; row--) {
    for (let col = 1; col <= settings.cols; col++) {
      const b = document.createElement('button');
      const key = `${row}-${col}`;
      if (taken.has(key)) {
        b.className = 'taken';
        b.textContent = byId.get(taken.get(key))?.name || '指定済み';
      } else {
        b.textContent = `${row}-${col}`;
      }
      if (pickedSeat && pickedSeat.row === row && pickedSeat.col === col) b.classList.add('selected');
      b.title = seatLabel({ row, col });
      b.onclick = () => {
        pickedSeat = { row, col };
        $('fixed-picked').textContent = `席：${seatLabel(pickedSeat)}`;
        renderPicker();
      };
      box.appendChild(b);
    }
  }
  addLabel(box, '教卓（前）', 'desk');
  // 図の下に「廊下側・窓側」を出す（1回だけ）
  if (!box.nextElementSibling.classList.contains('side-labels')) {
    const sides = document.createElement('div');
    sides.className = 'side-labels';
    sides.innerHTML = '<span>← 廊下側</span><span>窓側 →</span>';
    box.after(sides);
  }
}

function addLabel(box, text, extraClass) {
  const d = document.createElement('div');
  d.className = `room-label ${extraClass}`;
  d.textContent = text;
  box.appendChild(d);
}

// 上の「条件の確認」欄：件数と、どうやっても無理な条件の警告
function renderSummary() {
  const n = (k) => constraints[k].length;
  $('summary').textContent =
    `生徒${students.length}人／指定席${n('fixedSeats')}・前の席${n('frontRows')}・後ろの席${n('backRows')}・端の列${n('edgeColumns')}・` +
    `離したい${n('apart')}・近くにしたい${n('near')}`;
  const ul = $('precheck');
  ul.innerHTML = '';
  if (students.length === 0) return;
  let reasons = [];
  try {
    reasons = findImpossibleReasons(buildContext(roster, constraints, settings));
  } catch (e) {
    window.showError(e.message, '場所：constraints.js の renderSummary');
  }
  for (const r of reasons) {
    const li = document.createElement('li');
    li.className = 'error';
    li.textContent = r;
    ul.appendChild(li);
  }
}

// ---------- 入力のチェック ----------
// 入力欄の下に、問題の説明（日本語）を赤字で出します。'' を渡すと消えます
function showFormError(id, message) {
  $(id).textContent = message;
  return message === '';
}

function hasStudentRule(kind, studentId) {
  return constraints[kind].some((x) => x.studentId === studentId);
}

function samePair(x, a, b) {
  return (x.a === a && x.b === b) || (x.a === b && x.b === a);
}

// ---------- 「＋追加」ボタン ----------
$('fixed-add').onclick = () => {
  const studentId = $('fixed-student').value;
  if (!studentId) return showFormError('fixed-error', '生徒を選んでください。');
  if (!pickedSeat) return showFormError('fixed-error', '図の中で席をタップしてください。');
  if (hasStudentRule('fixedSeats', studentId)) {
    return showFormError('fixed-error', `${studentLabel(byId.get(studentId))} はもう指定席があります。先に一覧から削除してください。`);
  }
  const other = constraints.fixedSeats.find((x) => x.row === pickedSeat.row && x.col === pickedSeat.col);
  if (other) return showFormError('fixed-error', `その席はもう ${studentLabel(byId.get(other.studentId))} の指定席です。`);
  constraints.fixedSeats.push({ studentId, row: pickedSeat.row, col: pickedSeat.col, reason: $('fixed-reason').value.trim() });
  pickedSeat = null;
  $('fixed-picked').textContent = '席：まだ選んでいません';
  $('fixed-reason').value = '';
  showFormError('fixed-error', '');
  commit();
};

$('front-add').onclick = () => {
  const studentId = $('front-student').value;
  if (!studentId) return showFormError('front-error', '生徒を選んでください。');
  if (hasStudentRule('frontRows', studentId)) return showFormError('front-error', 'その生徒はもう登録されています。');
  // 前と後ろは同時に守れないので、両方はつけさせない
  if (hasStudentRule('backRows', studentId)) {
    return showFormError('front-error', `${studentLabel(byId.get(studentId))} はもう「後ろの席」に登録されています。前と後ろの両方にはできません。前にしたいときは、先に「3. 後ろの席」の一覧から削除してください。`);
  }
  constraints.frontRows.push({ studentId, maxRow: FRONT_ROW_LIMIT, reason: $('front-reason').value.trim() });
  $('front-reason').value = '';
  showFormError('front-error', '');
  commit();
};

$('back-add').onclick = () => {
  const studentId = $('back-student').value;
  if (!studentId) return showFormError('back-error', '生徒を選んでください。');
  if (hasStudentRule('backRows', studentId)) return showFormError('back-error', 'その生徒はもう登録されています。');
  // 前と後ろは同時に守れないので、両方はつけさせない
  if (hasStudentRule('frontRows', studentId)) {
    return showFormError('back-error', `${studentLabel(byId.get(studentId))} はもう「前の席」に登録されています。前と後ろの両方にはできません。後ろにしたいときは、先に「2. 前の席」の一覧から削除してください。`);
  }
  // rowCount＝後ろから何列目までか。画面の選択（1＝いちばん後ろだけ、2＝後ろから2列目以内）から読みます
  const rowCount = Number($('back-range').value) || BACK_ROW_LIMIT;
  if (rowCount !== 1 && rowCount !== 2) {
    return showFormError('back-error', `「後ろから何列目まで」の値（${$('back-range').value}）が正しくありません。画面を読み込み直してください。`);
  }
  constraints.backRows.push({ studentId, rowCount, reason: $('back-reason').value.trim() });
  $('back-reason').value = '';
  showFormError('back-error', '');
  commit();
};

$('edge-add').onclick = () => {
  const studentId = $('edge-student').value;
  if (!studentId) return showFormError('edge-error', '生徒を選んでください。');
  if (hasStudentRule('edgeColumns', studentId)) {
    return showFormError('edge-error', 'その生徒はもう登録されています。向きを変えるときは、先に一覧から削除してください。');
  }
  constraints.edgeColumns.push({ studentId, side: $('edge-side').value, reason: $('edge-reason').value.trim() });
  $('edge-reason').value = '';
  showFormError('edge-error', '');
  commit();
};

// 離したい・近くにしたい は同じ形なので、1つの関数で作ります
function setupPair(kind, prefix) {
  $(`${prefix}-add`).onclick = () => {
    const a = $(`${prefix}-a`).value;
    const b = $(`${prefix}-b`).value;
    const err = `${prefix}-error`;
    if (!a || !b) return showFormError(err, '2人とも選んでください。');
    if (a === b) return showFormError(err, '同じ生徒が選ばれています。別の2人を選んでください。');
    if (constraints[kind].some((x) => samePair(x, a, b))) return showFormError(err, 'その2人はもう登録されています。');
    const item = { a, b, reason: $(`${prefix}-reason`).value.trim() };
    if (kind === 'near') item.maxDistance = NEAR_DISTANCE;
    constraints[kind].push(item);
    $(`${prefix}-reason`).value = '';
    showFormError(err, '');
    commit();
  };
}
setupPair('apart', 'apart');
setupPair('near', 'near');

// ---------- 男女の配置（4つから1つ選ぶ） ----------
// それぞれのモードの説明（画面に小さく出す）
const GENDER_MODE_NOTE = {
  checker: '前後左右に同じ性別がなるべく来ないようにします（市松模様）。',
  columns: '縦の列（教卓から後ろへのびる列）を、男・女・男・女…と交互にします。',
  columnsMixed: `男子列・女子列をもとに、${GENDER_MIX_COUNT}人ほどを反対の列に入れて、男子どうし・女子どうしの隣をあちこちに作ります。`,
  none: '男女は考えずに決めます。',
};

// 選ぶボタン（ラジオボタン）を作り、いまのモードに印をつけます
function renderGenderModes() {
  const box = $('gender-modes');
  const current = genderModeOf(constraints.genderBalance);
  box.innerHTML = '';
  for (const [mode, label] of Object.entries(GENDER_MODES)) {
    const line = document.createElement('label');
    line.className = 'check-line mode-line';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'gender-mode';
    radio.value = mode;
    radio.id = `gender-mode-${mode}`;
    radio.checked = mode === current;
    radio.onchange = () => {
      // enabled は前の版との互換のため（'none' のときだけ false）
      constraints.genderBalance = { enabled: mode !== 'none', mode };
      commit();
    };
    const text = document.createElement('span');
    text.innerHTML = '<strong></strong><br><small></small>';
    text.querySelector('strong').textContent = label;
    text.querySelector('small').textContent = GENDER_MODE_NOTE[mode] || '';
    line.append(radio, text);
    box.appendChild(line);
  }
}

// ---------- 「この条件で席を決められるか試す」 ----------
// 実際に席を決めて、結果を小さな図で見せます（確認用。保存はしません）
$('try-button').onclick = () => {
  const out = $('try-result');
  out.innerHTML = '';
  if (students.length === 0) {
    out.textContent = '名簿が空です。';
    return;
  }
  let result;
  try {
    result = solveSeats(roster, constraints, settings);
  } catch (e) {
    window.showError(e.message, '場所：constraints.js の try-button（solveSeats）');
    return;
  }
  if (!result.ok) {
    const p = document.createElement('p');
    p.className = 'form-error';
    p.textContent = '⚠ この条件では席を決められません。理由：';
    const ul = document.createElement('ul');
    ul.className = 'problems';
    for (const r of result.reasons) {
      const li = document.createElement('li');
      li.textContent = r;
      ul.appendChild(li);
    }
    out.append(p, ul);
    return;
  }
  const s = result.stats;
  const p = document.createElement('p');
  p.className = 'ok-text';
  // 男女の結果の言い方は、モードによって変えます
  let genderText = '';
  if (s.genderMode === 'columns' || s.genderMode === 'columnsMixed') {
    genderText = `女子の列にいる男子 ${s.maleInFemale}人・男子の列にいる女子 ${s.femaleInMale}人。`;
  } else if (s.genderMode === 'checker') {
    genderText = `男子どうしの隣 ${s.maleMalePairs}か所・女子どうしの隣 ${s.femaleFemalePairs}か所（前後左右）。`;
  }
  p.textContent = `✔ すべての条件を守って決められました（${s.ms}ミリ秒）。` + genderText;
  const note = document.createElement('p');
  note.className = 'note';
  note.textContent = 'これは確認用の試しです（保存されません）。押すたびにちがう並びになります。本番の席替えは「席替え」の画面で行います。';
  out.append(p, note, makePreview(result.seats));
};

// 確認用の小さな座席表（教卓が手前＝下）
function makePreview(seats) {
  const box = document.createElement('div');
  box.className = 'preview';
  box.style.gridTemplateColumns = `repeat(${settings.cols}, 1fr)`;
  addLabel(box, '（後ろ）　← 廊下側　　　窓側 →', '');
  for (let row = settings.rows; row >= 1; row--) {
    for (let col = 1; col <= settings.cols; col++) {
      const d = document.createElement('div');
      const st = byId.get(seats[row - 1][col - 1]);
      if (st) {
        d.textContent = `${st.number} ${st.name}`;
        d.className = st.gender === 'M' ? 'm' : st.gender === 'F' ? 'f' : '';
      } else {
        d.textContent = '（空席）';
      }
      box.appendChild(d);
    }
  }
  addLabel(box, '教卓（前）', 'desk');
  return box;
}

// ---------- 最初の表示 ----------
// 「後ろの席」の選択肢の文を、教室の縦の数（settings.rows）に合わせて書きかえる
for (const opt of $('back-range').options) {
  opt.textContent = Number(opt.value) === 1 ? `いちばん後ろ（前から${settings.rows}番目）` : backRowText(Number(opt.value), settings.rows);
}
renderAll();
