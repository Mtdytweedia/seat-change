// =============================================================
// ui-test.mjs ― 画面の動作確認（本物のブラウザ Chromium を自動で動かす）
// -------------------------------------------------------------
// 使い方（パソコンで。Node.js と Playwright が必要）：
//   1. リポジトリの「1つ上」のフォルダで、簡単なサーバーを起動する
//        python3 -m http.server 8123
//      （GitHub Pages と同じく http://localhost:8123/seat-change/ で開けるようにするため）
//   2. 別の画面で、リポジトリのフォルダから
//        node tests/ui-test.mjs
//      （サーバーの場所を変えるとき： BASE=http://localhost:8000/seat-change/ node tests/ui-test.mjs ）
//
// 仮の名前（生徒01〜36）だけを使います。本物の名前は使いません。
// 確かめること：名簿 → 条件 → 自動で席を決める → 向きの切り替え → タップ/ドラッグの入れ替えと警告
//               → 保存と履歴 → 無理な条件の原因表示 → オフライン → エラーが出ていないか
// =============================================================

// Playwright は require で読み込む（パソコンに入っている Playwright を、どのフォルダからでも見つけられるように）
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const BASE = process.env.BASE || 'http://localhost:8123/seat-change/';
let failed = 0;
const check = (ok, label, detail) => {
  console.log(`${ok ? '✔' : '✘'} ${label}`);
  if (!ok) {
    failed++;
    if (detail !== undefined) console.log('   くわしく：', detail);
  }
};

const browser = await chromium.launch();
// Android タブレットに近い画面（Galaxy Tab S4 の横向き）
const context = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'] });
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push(e.message));
page.on('dialog', (d) => d.accept()); // 「よろしいですか？」は「OK」を押す

// 座席表の画面の中で、生徒の名前 → { row, col } を調べる
async function seatMap() {
  return page.$$eval('#chart-area .seat', (cells) => cells.map((c) => ({
    row: Number(c.dataset.row), col: Number(c.dataset.col), name: c.querySelector('.seat-name')?.textContent || '',
  })));
}
const cellOf = (row, col) => page.locator(`#chart-area .seat[data-row="${row}"][data-col="${col}"]`);
// 画面に赤いエラーの帯が出ていないか
const redBar = async () => (await page.locator('#error-box').allTextContents()).join(' ').trim();

try {
  // ---------- 1. 名簿 ----------
  await page.goto(BASE + 'roster.html');
  await page.click('#sample-button');
  await page.waitForTimeout(300);
  const n = await page.evaluate(() => JSON.parse(localStorage.getItem('seatChange.v1.roster')).students.length);
  check(n === 36, `名簿：お試し用の仮名簿を入れると36人が保存される（${n}人）`);
  await page.reload();
  check((await page.locator('#roster-body tr').count()) === 36, '名簿：ページを開き直しても36人が残っている');

  // ---------- 2. 条件の画面から条件を入れる ----------
  await page.goto(BASE + 'constraints.html');
  // 離したい：生徒05 と 生徒06
  await page.selectOption('#apart-a', { label: '5番 生徒05（男）' });
  await page.selectOption('#apart-b', { label: '6番 生徒06（男）' });
  await page.click('#apart-add');
  // 前の席：生徒01
  await page.selectOption('#front-student', { label: '1番 生徒01（男）' });
  await page.click('#front-add');
  // 一番後ろの席：生徒02
  await page.selectOption('#back-student', { label: '2番 生徒02（男）' });
  await page.click('#back-add');
  // 後ろから2列目以内：生徒03（「後ろの席」の選択を 2 にして追加）
  await page.selectOption('#back-student', { label: '3番 生徒03（男）' });
  await page.selectOption('#back-range', '2');
  await page.click('#back-add');
  check((await page.locator('#back-list').textContent()).includes('後ろから2列目以内（前から5・6番目）'),
    '条件の画面：「後ろから2列目以内」を選んで追加でき、一覧にそう出る');
  await page.selectOption('#back-range', '1');
  // 前の席の生徒01 を一番後ろにも → 矛盾なので登録されず、赤字で説明が出る
  await page.selectOption('#back-student', { label: '1番 生徒01（男）' });
  await page.click('#back-add');
  check((await page.locator('#back-error').textContent()).includes('前と後ろの両方にはできません'),
    '条件の画面：前の席の生徒を一番後ろにしようとすると、両方はできないと出る');
  // 窓側の端：生徒20
  await page.selectOption('#edge-student', { label: '20番 生徒20（女）' });
  await page.selectOption('#edge-side', 'window');
  await page.click('#edge-add');
  // 近くにしたい：生徒10 と 生徒30
  await page.selectOption('#near-a', { label: '10番 生徒10（男）' });
  await page.selectOption('#near-b', { label: '30番 生徒30（女）' });
  await page.click('#near-add');
  const c = await page.evaluate(() => JSON.parse(localStorage.getItem('seatChange.v1.constraints')));
  check(c.apart.length === 1 && c.frontRows.length === 1 && c.backRows.length === 2 && c.edgeColumns.length === 1 && c.near.length === 1,
    '条件の画面：離したい・前の席・後ろの席(2人)・端の列・近くにしたい を登録できた', c);
  check(c.backRows.find((x) => x.rowCount === 2) && c.backRows.find((x) => x.rowCount === 1), '  後ろの席は rowCount 1 と 2 で保存された', c.backRows);
  // 男女の配置：はじめは「男女交互（市松模様）」が選ばれている → 「男子列・女子列」に変える
  check(await page.isChecked('#gender-mode-checker'), '条件の画面：男女の配置は、はじめ「男女交互（市松模様）」');
  await page.check('#gender-mode-columns');
  const cg = await page.evaluate(() => JSON.parse(localStorage.getItem('seatChange.v1.constraints')).genderBalance);
  check(cg.mode === 'columns' && cg.enabled === true, '条件の画面：「男子列・女子列」を選ぶと保存される', cg);
  await page.click('#try-button');
  check((await page.locator('#try-result').textContent()).length > 0, '条件の画面：「席を決められるか試す」で結果が出る');

  // ---------- 3. 自動で席を決める ----------
  await page.goto(BASE + 'seating.html');
  await page.click('#solve-button');
  await page.waitForSelector('#chart-area .seat');
  const seats = await seatMap();
  check(seats.length === 36 && new Set(seats.map((s) => s.name)).size === 36, '席替え：36人が36席に1人ずつ入った');
  check((await page.locator('#check-summary').textContent()).includes('すべて守られています'), '席替え：「必ず守る条件は、すべて守られています」と出る');
  check((await page.locator('#checker-name').textContent()).includes('本番'), '席替え：条件チェックは本番の版を使っている');
  const at = (name) => seats.find((s) => s.name === name);
  const d = (p, q) => Math.max(Math.abs(p.row - q.row), Math.abs(p.col - q.col));
  check(at('生徒01').row <= 2, `  生徒01 は前2列（前から${at('生徒01').row}番目）`);
  check(at('生徒02').row === 6, `  生徒02 はいちばん後ろ（前から${at('生徒02').row}番目）`);
  check(at('生徒03').row >= 5, `  生徒03 は後ろから2列目以内（前から${at('生徒03').row}番目）`);
  // 男子列・女子列：生徒01〜19が男子。縦の列が男・女交互になっているか（反対の列の人を数える）
  const misplaced = Math.min(...[0, 1].map((parity) => seats.filter((st) => {
    const isMale = Number(st.name.slice(2)) <= 19;
    const maleCol = (st.col + parity) % 2 === 1;
    return isMale !== maleCol;
  }).length));
  check(misplaced <= 3, `  男子列・女子列：反対の列にいる人は${misplaced}人（男子19人なので1人以上は出る）`);
  check(at('生徒20').col === 6, `  生徒20 は窓側の端（廊下側から${at('生徒20').col}列目）`);
  check(d(at('生徒05'), at('生徒06')) >= 2, '  生徒05 と 生徒06 は隣でない');
  check(d(at('生徒10'), at('生徒30')) <= 2, '  生徒10 と 生徒30 は2席以内');

  // 何回押しても毎回ちゃんと決まる（画面から20回）
  let allGood = true;
  for (let k = 0; k < 20; k++) {
    await page.click('#solve-button');
    await page.waitForTimeout(150);
    if (!(await page.locator('#check-summary').textContent()).includes('すべて守られています')) allGood = false;
  }
  check(allGood, '席替え：画面から20回続けて決め直しても、毎回すべての条件が守られる');

  // ---------- 4. 向き（教師用・生徒用） ----------
  const layout = async () => page.evaluate(() => {
    const area = document.getElementById('chart-area');
    const kids = [...area.children].map((e) => e.className);
    const first = area.querySelector('.seat');
    const labels = area.querySelector('.side-labels').textContent;
    return { deskFirst: kids[0] === 'desk', firstRow: Number(first.dataset.row), firstCol: Number(first.dataset.col), labels };
  });
  let L = await layout();
  if (L.deskFirst) { await page.click('#view-button'); L = await layout(); } // 生徒用なら教師用にしておく
  check(!L.deskFirst && L.firstRow === 6 && L.firstCol === 1 && L.labels.startsWith('← 廊下側'),
    '向き（教師用）：教卓が下、左上は「いちばん後ろ・廊下側」、左が廊下側・右が窓側', L);
  await page.screenshot({ path: '/tmp/ui-teacher.png' });
  await page.click('#view-button');
  L = await layout();
  check(L.deskFirst && L.firstRow === 1 && L.firstCol === 6 && L.labels.startsWith('← 窓側'),
    '向き（生徒用）：教卓が上、左上は「いちばん前・窓側」、左が窓側・右が廊下側（180度反対）', L);
  await page.screenshot({ path: '/tmp/ui-student.png' });
  await page.reload();
  L = await layout();
  check(L.deskFirst, '向き：開き直しても、最後に選んだ向き（生徒用）のまま');
  await page.click('#view-button'); // 教師用に戻す

  // ---------- 5. タップで入れ替え（条件に反する → 警告） ----------
  let m = await seatMap();
  const s20 = m.find((s) => s.name === '生徒20'); // 窓側の端の生徒
  // 条件のある生徒（01・02・03・05・06・10・30）以外で、3列目にいる生徒
  const withRule = ['生徒01', '生徒02', '生徒03', '生徒05', '生徒06', '生徒10', '生徒20', '生徒30'];
  const notEdge = m.find((s) => s.col === 3 && !withRule.includes(s.name));
  await cellOf(s20.row, s20.col).click();
  check(await cellOf(s20.row, s20.col).evaluate((e) => e.classList.contains('selected')), '入れ替え：1人目をタップすると選んだ印がつく');
  await cellOf(notEdge.row, notEdge.col).click();
  m = await seatMap();
  check(m.find((s) => s.name === '生徒20').col === 3, '入れ替え：2人目をタップすると2人の席が入れ替わる');
  check(await page.locator('#swap-warning').isVisible(), '入れ替え：窓側の端の生徒を内側に動かすと、警告が出る');
  const warnText = await page.locator('#swap-warning-list').textContent();
  check(warnText.includes('生徒20') && warnText.includes('窓側'), `  警告の文：「${warnText.trim()}」`);
  check(await cellOf(m.find((s) => s.name === '生徒20').row, 3).evaluate((e) => e.classList.contains('bad')), '  条件に反した生徒の席が赤い枠になる');
  await page.click('#swap-undo');
  m = await seatMap();
  check(m.find((s) => s.name === '生徒20').col === 6 && !(await page.locator('#swap-warning').isVisible()), '入れ替え：「入れ替えを取り消す」で元に戻り、警告が消える');

  // 「このままにする」→ 警告は消えるが、条件のチェックには赤字で残る
  await cellOf(s20.row, s20.col).click();
  await cellOf(notEdge.row, notEdge.col).click();
  await page.click('#swap-keep');
  check(!(await page.locator('#swap-warning').isVisible()) && (await page.locator('#check-summary').textContent()).includes('1 件'),
    '入れ替え：「このままにする」を押すと、警告は閉じて「守られていない条件が1件」と表示される');
  await page.click('#undo-button');
  check((await page.locator('#check-summary').textContent()).includes('すべて守られています'), '入れ替え：「1つ前に戻す」ボタンでも元に戻せる');

  // ---------- 6. ドラッグで入れ替え（条件に関係ない2人） ----------
  m = await seatMap();
  const free = m.filter((s) => !withRule.includes(s.name));
  const A = free[0];
  const B = free[free.length - 1];
  const boxA = await cellOf(A.row, A.col).boundingBox();
  const boxB = await cellOf(B.row, B.col).boundingBox();
  await page.mouse.move(boxA.x + boxA.width / 2, boxA.y + boxA.height / 2);
  await page.mouse.down();
  await page.mouse.move(boxA.x + boxA.width / 2 + 30, boxA.y + boxA.height / 2 + 30, { steps: 5 });
  await page.mouse.move(boxB.x + boxB.width / 2, boxB.y + boxB.height / 2, { steps: 10 });
  await page.mouse.up();
  m = await seatMap();
  const nA = m.find((s) => s.name === A.name);
  check(nA.row === B.row && nA.col === B.col && !(await page.locator('#swap-warning').isVisible()),
    `入れ替え：ドラッグで ${A.name} と ${B.name} を入れ替えられた（条件に関係ない2人なので警告なし）`);

  // ---------- 7. 保存と履歴 ----------
  await page.fill('#title-input', '動作確認テスト');
  await page.click('#save-button');
  await page.waitForTimeout(200);
  check((await page.locator('#save-status').textContent()).includes('保存'), '保存：「保存する」で保存できた');
  const saved = await seatMap();
  await page.goto(BASE + 'history.html');
  const items = await page.locator('#chart-list li').count();
  check(items >= 1 && (await page.locator('#chart-list').textContent()).includes('動作確認テスト'), `履歴：一覧に「動作確認テスト」が出る（${items}件）`);
  await page.locator('#chart-list button').first().click();
  await page.waitForSelector('#detail-chart .seat');
  const hist = await page.$$eval('#detail-chart .seat', (cells) => cells.map((c) => `${c.dataset.row}-${c.dataset.col}-${c.querySelector('.seat-name')?.textContent}`));
  const same = saved.every((s) => hist.includes(`${s.row}-${s.col}-${s.name}`));
  check(same, '履歴：保存した座席表が、そのままの並びで見返せる');
  await page.click('#view-button');
  const histFirst = await page.$eval('#detail-chart', (a) => a.children[0].className);
  check(histFirst === 'desk', '履歴：見返すときも生徒用の向きに切り替えられる');
  await page.click('#view-button');
  await page.click('#edit-button');
  await page.waitForURL(/seating\.html/);
  await page.waitForSelector('#chart-area .seat');
  const back = await seatMap();
  check(saved.every((s) => back.some((b) => b.row === s.row && b.col === s.col && b.name === s.name)), '履歴：「この座席表をもとに入れ替える」で席替え画面に同じ並びが出る');

  // ---------- 8. 決められない条件 → 原因が日本語で出る ----------
  await page.evaluate(() => {
    const r = JSON.parse(localStorage.getItem('seatChange.v1.roster'));
    const c2 = JSON.parse(localStorage.getItem('seatChange.v1.constraints'));
    c2.frontRows = r.students.slice(0, 13).map((s) => ({ studentId: s.id, maxRow: 2, reason: '' }));
    c2.backRows = []; // 一番後ろの生徒02が前の席13人に入るので外す（「両方」の知らせではなく席不足を確かめたい）
    localStorage.setItem('seatChange.v1.constraints', JSON.stringify(c2));
  });
  await page.reload();
  await page.click('#solve-button');
  await page.waitForTimeout(500);
  const probs = await page.locator('#solve-problems').textContent();
  check(probs.includes('12席しかありません') && probs.includes('生徒01'), '決められないとき：「…12席しかありません」と原因（生徒の名前つき）が出る');
  check(!(await page.locator('#solve-button').isDisabled()), '決められないとき：「自動で席を決める」ボタンは押せるまま');
  await page.screenshot({ path: '/tmp/ui-impossible.png', fullPage: true });
  // 条件の画面でも、前もって知らせてくれる
  await page.goto(BASE + 'constraints.html');
  check((await page.locator('#precheck').textContent()).includes('12席しかありません'), '条件の画面：登録した時点で「12席しかありません」と知らせる');
  // 元の条件に戻す
  await page.evaluate(() => {
    const c2 = JSON.parse(localStorage.getItem('seatChange.v1.constraints'));
    c2.frontRows = c2.frontRows.slice(0, 1);
    localStorage.setItem('seatChange.v1.constraints', JSON.stringify(c2));
  });

  // ---------- 9. オフライン ----------
  // サービスワーカーが準備できるまで待つ
  await page.goto(BASE + 'index.html');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1000);
  await context.setOffline(true);
  const pages = ['index.html', 'roster.html', 'constraints.html', 'seating.html', 'history.html'];
  for (const p of pages) {
    let ok = true;
    try {
      await page.goto(BASE + p);
      await page.waitForLoadState('load');
    } catch (e) {
      ok = false;
    }
    const title = ok ? await page.title() : '';
    check(ok && title.includes('席替え'), `オフライン：ネットを切っても ${p} が開ける（${title}）`);
  }
  await page.goto(BASE + 'seating.html');
  await page.click('#solve-button');
  await page.waitForTimeout(500);
  check((await page.locator('#check-summary').textContent()).includes('すべて守られています'), 'オフライン：ネットを切ったまま、席を決められる');
  await context.setOffline(false);

  // ---------- 10. エラー ----------
  check(consoleErrors.length === 0, `エラー：画面の裏でエラーが出ていない（${consoleErrors.length}件）`, consoleErrors.slice(0, 5));
  const bar = await redBar();
  check(bar === '', 'エラー：赤いエラーの帯が出ていない', bar);
} catch (e) {
  check(false, `テストが途中で止まりました：${e.message}`);
  await page.screenshot({ path: '/tmp/ui-error.png', fullPage: true }).catch(() => {});
}

await browser.close();
console.log(failed === 0 ? '\n画面の動作確認：すべて合格しました' : `\n画面の動作確認：${failed}件が不合格です`);
process.exit(failed === 0 ? 0 : 1);
