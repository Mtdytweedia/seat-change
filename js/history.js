// =============================================================
// history.js  ―  保存した座席表の画面（history.html）の動き
// -------------------------------------------------------------
// ・保存した座席表を新しい順に一覧にします。
// ・選ぶと座席表を表示します（名前は保存した時点の名簿の写しを使う）。
// ・「この座席表をもとに入れ替える」で、席替えの画面に読み込みます。
//   （元の座席表はそのまま残り、保存すると別の座席表として増えます）
// ・いらなくなった座席表は消せます。
// =============================================================

import { loadCharts, deleteChart, loadSettings, saveSettings, loadDraft, saveDraft, makeId } from './storage.js';
import { renderSeatChart, mapById } from './seat-view.js';

const $ = (id) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`[history.js] id="${id}" の部品が history.html に見つかりません。`);
  return el;
};
const listCard = $('list-card');
const list = $('chart-list');
const detailCard = $('detail-card');
const viewButton = $('view-button');

const settings = loadSettings();
let current = null; // いま表示している座席表

// 日時を「2026年12月10日 18:00」の形にする
function formatDate(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '日時不明';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}`;
}

// ---------- 一覧 ----------
function renderList() {
  const charts = loadCharts().charts;
  list.innerHTML = '';
  if (charts.length === 0) {
    list.innerHTML = '<li class="note">保存した座席表はまだありません。「席替え」の画面で保存すると、ここに出てきます。</li>';
    return;
  }
  for (const c of charts) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.className = 'chart-item';
    const title = document.createElement('strong');
    title.textContent = c.title || '（題名なし）';
    const info = document.createElement('small');
    info.textContent = formatDate(c.createdAt) + (c.warnings && c.warnings.length ? `　⚠ 守られていない条件 ${c.warnings.length} 件` : '');
    btn.append(title, info);
    btn.addEventListener('click', () => showDetail(c));
    li.appendChild(btn);
    list.appendChild(li);
  }
}

// ---------- 1つの座席表を表示 ----------
function showDetail(chart) {
  current = chart;
  listCard.hidden = true;
  detailCard.hidden = false;
  $('detail-title').textContent = chart.title || '（題名なし）';
  $('detail-date').textContent = '保存した日時：' + formatDate(chart.createdAt);
  $('detail-note').textContent = chart.note ? 'メモ：' + chart.note : '';
  const warnList = $('detail-warnings');
  warnList.innerHTML = '';
  for (const w of chart.warnings || []) {
    const li = document.createElement('li');
    li.textContent = '保存したときに守られていなかった条件：' + w;
    warnList.appendChild(li);
  }
  renderDetailChart();
  window.scrollTo(0, 0);
}

function renderDetailChart() {
  viewButton.textContent = settings.view === 'student' ? '向き：生徒用（教卓が上）' : '向き：教師用（教卓が下）';
  if (!current) return;
  renderSeatChart($('detail-chart'), {
    seats: current.seats,
    studentsById: mapById(current.studentsSnapshot || []), // 保存した時点の名前で表示
    view: settings.view,
  });
}

viewButton.addEventListener('click', () => {
  settings.view = settings.view === 'student' ? 'teacher' : 'student';
  saveSettings(settings);
  renderDetailChart();
});

$('close-button').addEventListener('click', () => {
  current = null;
  detailCard.hidden = true;
  listCard.hidden = false;
  renderList();
});

$('delete-button').addEventListener('click', () => {
  if (!current) return;
  if (!confirm(`「${current.title}」を消します。元に戻せません。よろしいですか？`)) return;
  deleteChart(current.id);
  $('close-button').click();
});

// 席替えの画面に読み込む（コピーを下書きにする）
$('edit-button').addEventListener('click', () => {
  if (!current) return;
  const draft = loadDraft();
  if (draft && draft.unsaved && !confirm('席替えの画面に、保存していない座席表があります。置きかえてよいですか？')) return;
  saveDraft({
    ...JSON.parse(JSON.stringify(current)), // まるごとコピー
    id: makeId('ch'), // 新しい id（元の座席表は上書きしない）
    title: current.title + '（修正）',
    warnings: [],
    unsaved: true,
    savedChartId: null,
  });
  location.href = 'seating.html';
});

renderList();
