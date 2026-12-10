// =============================================================
// roster.js  ―  名簿の登録画面（roster.html）の動き
// -------------------------------------------------------------
// 流れ：
//   1. 保存されている名簿を読み込む（loadRoster）
//   2. 表を作って画面に出す（render）
//   3. 入力が変わるたびに保存する（trySave）
// =============================================================

import {
  loadRoster, saveRoster, checkRoster, newStudent, makeSampleRoster,
  loadSettings, exportAll, importAll, GENDER,
} from './storage.js';

// ---------- 画面の部品を取ってくる ----------
const $ = (id) => {
  const el = document.getElementById(id);
  // 部品が見つからないときは、どの id かを表示して止める
  if (!el) throw new Error(`[roster.js] 画面に id="${id}" の部品がありません`);
  return el;
};
const tbody = $('roster-body');
const summaryEl = $('summary');
const statusEl = $('save-status');
const problemsEl = $('problems');

// ---------- いま画面で編集している名簿 ----------
// students は配列。1人分は { id, number, name, gender, active }
let students = loadRoster().students;
const settings = loadSettings();

// ---------- 保存 ----------
// 問題（番号の重複など）があるときは保存せず、理由を表示します。
function trySave() {
  const problems = checkRoster({ students }, settings);
  showProblems(problemsEl, problems);
  updateSummary();
  if (problems.some((p) => p.level === 'error')) {
    statusEl.style.color = 'var(--danger)';
    statusEl.textContent = '⚠ 赤い問題を直すまで保存されません';
    return false;
  }
  try {
    const removed = saveRoster({ students });
    const time = new Date().toLocaleTimeString('ja-JP');
    statusEl.style.color = '';
    statusEl.textContent = `✔ 保存しました（${time}）` + (removed > 0 ? `　※名簿にいない生徒の条件を${removed}件消しました` : '');
    return true;
  } catch (e) {
    statusEl.style.color = 'var(--danger)';
    statusEl.textContent = '⚠ 保存できませんでした';
    window.showError(e.message, '場所：roster.js の trySave');
    return false;
  }
}

// ---------- 表示 ----------
function updateSummary() {
  const male = students.filter((s) => s.gender === 'M').length;
  const female = students.filter((s) => s.gender === 'F').length;
  const seats = settings.rows * settings.cols;
  summaryEl.textContent = `${settings.className}：${students.length}人（男子${male}人・女子${female}人）／ 席は${seats}席`;
}

function showProblems(listEl, problems) {
  listEl.innerHTML = '';
  for (const p of problems) {
    const li = document.createElement('li');
    li.className = p.level; // 'error' は赤、'warning' はオレンジ
    li.textContent = p.message;
    listEl.appendChild(li);
  }
}

// 表を作り直します（出席番号の順に並べ替えてから）
function render() {
  students.sort((a, b) => a.number - b.number);
  tbody.innerHTML = '';
  for (const s of students) {
    tbody.appendChild(makeRow(s));
  }
  trySave();
}

// 1人分の行を作ります
function makeRow(s) {
  const tr = document.createElement('tr');
  tr.className = s.gender === 'M' ? 'male' : s.gender === 'F' ? 'female' : '';

  // 出席番号
  const numInput = document.createElement('input');
  numInput.type = 'number';
  numInput.className = 'num';
  numInput.min = 1;
  numInput.max = 99;
  numInput.value = s.number;
  numInput.addEventListener('change', () => {
    s.number = parseInt(numInput.value, 10);
    render(); // 番号が変わったら並べ替え
  });

  // 名前
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.className = 'name';
  nameInput.value = s.name;
  nameInput.placeholder = '名前';
  nameInput.addEventListener('change', () => {
    s.name = nameInput.value.trim();
    trySave();
  });

  // 性別（男・女のボタン）
  const genderBox = document.createElement('div');
  genderBox.className = 'gender-toggle row-buttons';
  genderBox.style.marginTop = '0';
  for (const g of ['M', 'F']) {
    const b = document.createElement('button');
    b.textContent = GENDER[g];
    if (s.gender === g) b.classList.add('selected');
    b.addEventListener('click', () => {
      s.gender = g;
      render();
    });
    genderBox.appendChild(b);
  }

  // 削除
  const del = document.createElement('button');
  del.textContent = '削除';
  del.className = 'danger';
  del.addEventListener('click', () => {
    if (!confirm(`出席番号${s.number}「${s.name}」を名簿から消しますか？\n（この生徒の条件も消えます）`)) return;
    students = students.filter((x) => x.id !== s.id);
    render();
  });

  for (const el of [numInput, nameInput, genderBox, del]) {
    const td = document.createElement('td');
    td.appendChild(el);
    tr.appendChild(td);
  }
  return tr;
}

// ---------- 1人追加 ----------
$('add-button').addEventListener('click', () => {
  const next = students.reduce((max, s) => Math.max(max, s.number || 0), 0) + 1;
  students.push(newStudent(next));
  render();
  // 追加した行の名前欄にすぐ入力できるようにする
  const inputs = tbody.querySelectorAll('input.name');
  inputs[inputs.length - 1]?.focus();
});

// ---------- まとめて貼り付け ----------
// 1行を { number, name, gender } に分けます。うまく読めないときは error を返します。
export function parseLine(line, lineNo) {
  const parts = line.trim().split(/[\t,、\s]+/).filter((x) => x !== '');
  if (parts.length < 2) return { error: `${lineNo}行目「${line}」：番号と名前が読み取れません。` };
  const number = parseInt(parts[0].replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0)), 10);
  if (!Number.isInteger(number)) return { error: `${lineNo}行目「${line}」：最初が番号になっていません。` };
  // 最後が性別なら取り出す。名前の途中のスペース（山田 太郎）はそのまま残す
  const last = parts[parts.length - 1];
  let gender = '';
  let nameParts = parts.slice(1);
  if (/^(男|男子|M|m)$/.test(last)) gender = 'M';
  if (/^(女|女子|F|f)$/.test(last)) gender = 'F';
  if (gender) nameParts = parts.slice(1, -1);
  return { number, name: nameParts.join(' '), gender };
}

function pasteRoster(mode) {
  const lines = $('paste-area').value.split(/\r?\n/).filter((l) => l.trim() !== '');
  const errors = [];
  const rows = [];
  lines.forEach((line, i) => {
    const r = parseLine(line, i + 1);
    if (r.error) errors.push({ level: 'error', message: r.error });
    else rows.push(r);
  });
  showProblems($('paste-problems'), errors);
  if (errors.length > 0 || rows.length === 0) return;

  if (mode === 'replace') {
    if (!confirm(`今の名簿を、貼り付けた${rows.length}人と入れかえます。よろしいですか？\n（同じ番号の生徒の条件は残ります）`)) return;
    // 同じ番号の生徒はIDを引きつぐ（条件が消えないように）
    const byNumber = new Map(students.map((s) => [s.number, s]));
    students = rows.map((r) => {
      const old = byNumber.get(r.number);
      return old ? { ...old, name: r.name, gender: r.gender } : newStudent(r.number, r.name, r.gender);
    });
  } else {
    students = students.concat(rows.map((r) => newStudent(r.number, r.name, r.gender)));
  }
  $('paste-area').value = '';
  render();
}
$('paste-replace').addEventListener('click', () => pasteRoster('replace'));
$('paste-append').addEventListener('click', () => pasteRoster('append'));

// ---------- お試し用の仮名簿 ----------
$('sample-button').addEventListener('click', () => {
  if (students.length > 0 && !confirm('今の名簿を消して、仮の名簿（男子19人・女子17人）を入れます。よろしいですか？')) return;
  students = makeSampleRoster(19, 17).students;
  render();
});

// ---------- 全部消す ----------
$('clear-button').addEventListener('click', () => {
  if (!confirm('名簿を全部消します。条件も消えます。よろしいですか？')) return;
  students = [];
  render();
});

// ---------- バックアップ ----------
$('export-button').addEventListener('click', () => {
  const data = exportAll();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  a.href = URL.createObjectURL(blob);
  a.download = `seat-change-backup-${stamp}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

$('import-file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!confirm('今のデータ（名簿・条件・座席表）を、このファイルの内容で置きかえます。よろしいですか？')) return;
    importAll(data);
    students = loadRoster().students;
    render();
    statusEl.textContent = '✔ バックアップを読み込みました';
  } catch (e) {
    window.showError(e.message, '場所：roster.js のバックアップ読み込み');
  } finally {
    event.target.value = ''; // 同じファイルをもう一度選べるようにする
  }
});

// ---------- 最初の表示 ----------
render();
