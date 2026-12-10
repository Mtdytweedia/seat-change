// =============================================================
// storage.js  ―  データの保存と読み出しをまとめたファイル
// -------------------------------------------------------------
// ・名簿／条件／座席表の履歴／設定 を、タブレットのブラウザの
//   保存領域（localStorage）にだけ保存します。ネットには送りません。
// ・データの形の説明は docs/data-format.md にあります。
// ・どの画面（ページ）も、データを読み書きするときは
//   必ずこのファイルの関数を使います（直接 localStorage を触らない）。
// =============================================================

// ---------- 1. 定数（全体で共通の決まりごと） ----------

// 保存するときの「名前（キー）」。最後の v1 はデータの形の版です。
// 形を変えるときは v2 にして、古いデータを変換する処理を足します。
export const KEYS = {
  roster: 'seatChange.v1.roster', // 名簿
  constraints: 'seatChange.v1.constraints', // 席替えの条件
  charts: 'seatChange.v1.charts', // 決めた座席表の履歴
  settings: 'seatChange.v1.settings', // 教室の広さなどの設定
};

export const DATA_VERSION = 1;

// 教室の広さ（縦6 × 横6 = 36席）
export const DEFAULT_ROWS = 6; // 縦の数（前から1番目〜6番目）
export const DEFAULT_COLS = 6; // 横の数（廊下側の1列目〜窓側の6列目）

// 性別の書き方。画面に出す文字もここで決めます。
export const GENDER = { M: '男', F: '女' };

// 「前の席」は前から何番目まで？（決定事項：2番目まで）
export const FRONT_ROW_LIMIT = 2;

// 「後ろの席」を追加するときに、画面で何も選ばれていなかった場合に使う値（1＝いちばん後ろの6番目だけ）
// 実際には条件の画面で「いちばん後ろ」(1) か「後ろから2列目以内」(2) を選び、条件ごとに rowCount として保存します。
export const BACK_ROW_LIMIT = 1;

// 男女の配置のモード（えらべる4つ）。キー（左）が保存される値、右が画面に出す名前です。
//   checker      ：男女交互（市松模様）。前後左右に同じ性別がなるべく来ないようにする
//   columns      ：男子列・女子列。縦の列（教卓から後ろへのびる列）を男・女・男・女…と交互にする
//   columnsMixed ：男子列・女子列をもとに、少し（GENDER_MIX_COUNT 人ほど）反対の列に入れて、
//                  男子どうし・女子どうしの隣をちりばめる
//   none         ：男女は考えない
export const GENDER_MODES = {
  checker: '男女交互（市松模様）',
  columns: '男子列・女子列',
  columnsMixed: '男子列・女子列（少しばらつかせる）',
  none: '考慮しない',
};
// はじめに選ばれているモード（これまでの「男女のバランスを整える」と同じ動き）
export const DEFAULT_GENDER_MODE = 'checker';
// 「少しばらつかせる」で、反対の列に入る人数のめやす（決定事項：6人ほど＝全体の約2割）
export const GENDER_MIX_COUNT = 6;

// 「近く」は何席以内？（決定事項：縦横斜めで2席以内）
export const NEAR_DISTANCE = 2;

// ---------- 2. 共通の小さな道具 ----------

// エラーを分かりやすくするための専用のエラー。
// where（どこで）と message（何が起きたか）を持ちます。
export class StorageError extends Error {
  constructor(where, message, cause) {
    super(`[${where}] ${message}`);
    this.name = 'StorageError';
    this.where = where;
    this.cause = cause;
  }
}

// 重ならない ID を作ります（例: "st_lq3k9a_x7f2"）。
// 生徒・座席表を区別するために使います。
export function makeId(prefix) {
  const time = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 6);
  return `${prefix}_${time}_${rand}`;
}

// localStorage から JSON を読みます。なければ defaultValue を返します。
function readJson(key, defaultValue) {
  let text;
  try {
    text = localStorage.getItem(key);
  } catch (e) {
    throw new StorageError('readJson', `ブラウザの保存領域を読めませんでした（${key}）。シークレットモードでは使えません。`, e);
  }
  if (text === null) return defaultValue; // まだ一度も保存していない
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new StorageError('readJson', `保存データ（${key}）が壊れています。バックアップから読み込み直してください。`, e);
  }
}

// localStorage に JSON で書きます。
function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    throw new StorageError('writeJson', `保存できませんでした（${key}）。保存領域がいっぱいの可能性があります。古い座席表を消してみてください。`, e);
  }
}

// ---------- 3. 設定 ----------

export function emptySettings() {
  return {
    version: DATA_VERSION,
    className: '1年4組',
    rows: DEFAULT_ROWS,
    cols: DEFAULT_COLS,
    view: 'teacher', // 'teacher'＝教卓が手前(下) / 'student'＝教卓が奥(上)
  };
}

export function loadSettings() {
  // 足りない項目があっても動くように、初期値と合体させます
  return { ...emptySettings(), ...readJson(KEYS.settings, {}) };
}

export function saveSettings(settings) {
  writeJson(KEYS.settings, { ...settings, version: DATA_VERSION });
}

// ---------- 4. 名簿 ----------

export function emptyRoster() {
  return { version: DATA_VERSION, students: [] };
}

// 名簿を読みます。出席番号の順に並べて返します。
export function loadRoster() {
  const roster = readJson(KEYS.roster, emptyRoster());
  if (!Array.isArray(roster.students)) {
    throw new StorageError('loadRoster', '名簿データの形が正しくありません（students がありません）。');
  }
  roster.students.sort((a, b) => a.number - b.number);
  return roster;
}

export function saveRoster(roster) {
  const problems = checkRoster(roster);
  // 番号の重複など「保存してはいけない」問題があれば止めます
  const fatal = problems.filter((p) => p.level === 'error');
  if (fatal.length > 0) {
    throw new StorageError('saveRoster', fatal.map((p) => p.message).join(' / '));
  }
  writeJson(KEYS.roster, { version: DATA_VERSION, students: roster.students });
  // 名簿から消えた生徒の条件を片づけます。消した数を返します。
  return pruneConstraints(new Set(roster.students.map((s) => s.id)));
}

// 名簿に問題がないか調べます。
// 戻り値：[{ level: 'error' か 'warning', message: '日本語の説明' }, ...]
export function checkRoster(roster, settings = loadSettings()) {
  const problems = [];
  const seen = new Map(); // 出席番号 → 名前
  for (const s of roster.students) {
    const label = `出席番号${s.number}`;
    if (!Number.isInteger(s.number) || s.number < 1 || s.number > 99) {
      problems.push({ level: 'error', message: `出席番号「${s.number}」は1〜99の整数にしてください。` });
    }
    if (seen.has(s.number)) {
      problems.push({ level: 'error', message: `${label}が2回出てきます（${seen.get(s.number)}、${s.name}）。` });
    }
    seen.set(s.number, s.name);
    if (!s.name || s.name.trim() === '') {
      problems.push({ level: 'warning', message: `${label}の名前が空です。` });
    }
    if (s.gender !== 'M' && s.gender !== 'F') {
      problems.push({ level: 'warning', message: `${label}（${s.name}）の性別が選ばれていません。` });
    }
  }
  const seatCount = settings.rows * settings.cols;
  const active = roster.students.filter((s) => s.active !== false).length;
  if (active > seatCount) {
    problems.push({ level: 'warning', message: `席は${seatCount}席ですが、生徒が${active}人います。` });
  }
  return problems;
}

// 新しい生徒のデータを作ります（まだ保存はしません）
export function newStudent(number, name = '', gender = '') {
  return { id: makeId('st'), number, name, gender, active: true };
}

// 生徒を名簿から消します。
// （その生徒が入っている条件は、saveRoster の中で自動的に消えます）
export function removeStudent(studentId) {
  const roster = loadRoster();
  roster.students = roster.students.filter((s) => s.id !== studentId);
  saveRoster(roster);
}

// 名簿にいない生徒が入っている条件を消します。
// 名簿を保存するたびに自動で呼ばれるので、条件が「迷子」になりません。
// 戻り値：消した条件の数
export function pruneConstraints(validIds) {
  const c = loadConstraints();
  const ok = (id) => validIds.has(id);
  const before = countConstraints(c);
  c.fixedSeats = c.fixedSeats.filter((x) => ok(x.studentId));
  c.frontRows = c.frontRows.filter((x) => ok(x.studentId));
  c.backRows = c.backRows.filter((x) => ok(x.studentId));
  c.edgeColumns = c.edgeColumns.filter((x) => ok(x.studentId));
  c.apart = c.apart.filter((x) => ok(x.a) && ok(x.b));
  c.near = c.near.filter((x) => ok(x.a) && ok(x.b));
  const removed = before - countConstraints(c);
  if (removed > 0) saveConstraints(c);
  return removed;
}

// 条件が全部でいくつあるか数えます
export function countConstraints(c) {
  return c.fixedSeats.length + c.frontRows.length + (c.backRows || []).length + c.edgeColumns.length + c.apart.length + c.near.length;
}

// お試し用：仮の名前（生徒01〜生徒36、男子19人・女子17人）の名簿を作ります。
// 本物の名前は使いません。
export function makeSampleRoster(maleCount = 19, femaleCount = 17) {
  const students = [];
  const total = maleCount + femaleCount;
  for (let i = 1; i <= total; i++) {
    const name = `生徒${String(i).padStart(2, '0')}`;
    students.push(newStudent(i, name, i <= maleCount ? 'M' : 'F'));
  }
  return { version: DATA_VERSION, students };
}

// ---------- 5. 席替えの条件 ----------
// 座席の位置は { row, col } で表します（どちらも1から数えます）。
//   row（行）：教卓に近い方から 1, 2, …, 6（1＝いちばん前）
//   col（列）：廊下側から 1, 2, …, 6（1＝廊下側の端の列、6＝窓側の端の列）

export function emptyConstraints() {
  return {
    version: DATA_VERSION,
    fixedSeats: [], // 指定した席に固定   { studentId, row, col, reason }
    frontRows: [], // 前の席に固定        { studentId, maxRow: 2, reason }
    backRows: [], // 後ろの席に固定  { studentId, rowCount: 1 か 2, reason }  ※1＝いちばん後ろ、2＝後ろから2列目以内
    edgeColumns: [], // 端の列に固定      { studentId, side: 'window'|'hallway'|'either', reason }
    apart: [], // 離したい2人            { a, b, reason }   ※縦横斜めで隣にしない
    near: [], // 近くにしたい2人         { a, b, maxDistance: 2, reason }
    // 男女の配置（できれば、の条件）。mode は GENDER_MODES のキー。
    // enabled は前の版との互換のため残しています（mode が 'none' のときだけ false）
    genderBalance: { enabled: true, mode: DEFAULT_GENDER_MODE },
  };
}

export function loadConstraints() {
  const saved = readJson(KEYS.constraints, {});
  // 足りない項目を空の配列で補います
  const c = { ...emptyConstraints(), ...saved };
  // 前の版で保存した男女の設定（{ enabled: true/false } だけ）を、新しい形に直します
  const mode = genderModeOf(c.genderBalance);
  c.genderBalance = { enabled: mode !== 'none', mode };
  return c;
}

// 男女の設定から、モードの名前（GENDER_MODES のキー）を取り出します。
// ・mode が正しく入っていればそれを使う
// ・前の版のデータ（mode がない）：enabled が false なら 'none'、それ以外は 'checker'
export function genderModeOf(genderBalance) {
  if (!genderBalance) return DEFAULT_GENDER_MODE;
  if (GENDER_MODES[genderBalance.mode]) return genderBalance.mode;
  if (genderBalance.mode) console.warn(`[storage.js genderModeOf] 男女の配置のモード「${genderBalance.mode}」は知らない値なので、「${GENDER_MODES[DEFAULT_GENDER_MODE]}」として扱います。`);
  return genderBalance.enabled === false ? 'none' : DEFAULT_GENDER_MODE;
}

export function saveConstraints(constraints) {
  writeJson(KEYS.constraints, { ...constraints, version: DATA_VERSION });
}

// ---------- 6. 座席表の履歴 ----------

export function emptyCharts() {
  return { version: DATA_VERSION, charts: [] };
}

// 履歴を読みます（新しいものが先頭）
export function loadCharts() {
  const data = readJson(KEYS.charts, emptyCharts());
  data.charts.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return data;
}

// 新しい座席表の入れ物を作ります。
// seats[row-1][col-1] に生徒ID（空席は null）を入れます。
export function newChart(title, rows = DEFAULT_ROWS, cols = DEFAULT_COLS) {
  return {
    id: makeId('ch'),
    title,
    createdAt: new Date().toISOString(),
    rows,
    cols,
    seats: Array.from({ length: rows }, () => Array(cols).fill(null)),
    studentsSnapshot: [], // 保存した時点の名簿の写し（あとで名簿が変わっても読めるように）
    warnings: [], // 保存した時点で破っていた条件の説明（日本語）
    note: '',
  };
}

// 座席表を履歴に追加（同じ id があれば上書き）します。
export function saveChart(chart) {
  if (!chart.studentsSnapshot || chart.studentsSnapshot.length === 0) {
    // 名簿の写しをつけておきます
    chart.studentsSnapshot = loadRoster().students.map(({ id, number, name, gender }) => ({ id, number, name, gender }));
  }
  const data = loadCharts();
  const i = data.charts.findIndex((c) => c.id === chart.id);
  if (i >= 0) data.charts[i] = chart;
  else data.charts.unshift(chart);
  writeJson(KEYS.charts, { version: DATA_VERSION, charts: data.charts });
}

export function deleteChart(chartId) {
  const data = loadCharts();
  data.charts = data.charts.filter((c) => c.id !== chartId);
  writeJson(KEYS.charts, { version: DATA_VERSION, charts: data.charts });
}

// ---------- 7. バックアップ（ファイルに書き出す・読み込む） ----------
// ブラウザの履歴を消すとデータも消えるので、ときどきファイルに書き出します。

export function exportAll() {
  return {
    app: 'seat-change',
    version: DATA_VERSION,
    exportedAt: new Date().toISOString(),
    settings: loadSettings(),
    roster: loadRoster(),
    constraints: loadConstraints(),
    charts: loadCharts(),
  };
}

export function importAll(data) {
  if (!data || data.app !== 'seat-change') {
    throw new StorageError('importAll', 'このファイルは席替えアプリのバックアップではありません。');
  }
  if (data.version !== DATA_VERSION) {
    throw new StorageError('importAll', `バックアップの版（${data.version}）がこのアプリ（${DATA_VERSION}）と違います。`);
  }
  // 読み込む前に、名簿が正しいか確かめます
  const problems = checkRoster(data.roster, data.settings).filter((p) => p.level === 'error');
  if (problems.length > 0) {
    throw new StorageError('importAll', '名簿に問題があります：' + problems.map((p) => p.message).join(' / '));
  }
  saveSettings(data.settings);
  writeJson(KEYS.roster, data.roster);
  saveConstraints(data.constraints);
  writeJson(KEYS.charts, data.charts);
}

// ブラウザに「このデータを勝手に消さないで」とお願いします（対応していれば）
export async function requestPersistentStorage() {
  if (navigator.storage && navigator.storage.persist) {
    try {
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }
  return false;
}

// ---------- 8. 作業中の座席表（下書き） ----------
// 席替えの画面で、まだ「保存」していない座席表を一時的に置いておく場所です。
// タブレットで別のアプリに切り替えてページが読み直されても、
// 入れ替えの途中の状態が消えないようにします。
// 形は座席表（newChart の形）と同じで、次の項目が増えます。
//   unsaved: true＝保存していない変更がある
//   savedChartId: 最後に保存した履歴の id（同じ下書きをもう一度保存すると上書き）
export const DRAFT_KEY = 'seatChange.v1.draft';

export function loadDraft() {
  return readJson(DRAFT_KEY, null); // 下書きがなければ null
}

export function saveDraft(draft) {
  writeJson(DRAFT_KEY, draft);
}

export function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch (e) {
    throw new StorageError('clearDraft', '下書きを消せませんでした。', e);
  }
}
