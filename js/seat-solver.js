// =============================================================
// seat-solver.js  ―  条件を守って、ランダムに席を決める
// -------------------------------------------------------------
// いちばん大事な関数は solveSeats です。
//
//   solveSeats(roster, constraints, settings)
//     → 決められたとき   { ok: true,  seats, stats }
//     → 決められないとき { ok: false, reasons: ['日本語の理由', ...] }
//
// 決め方（3段階）
//   1. 前もって調べる：どうやっても無理な条件（席の取り合いなど）がないか
//   2. 条件のある生徒から順に、ランダムに席を決める
//      （行きづまったら1人前に戻ってやり直す ＝「バックトラック」）
//      条件のない生徒は、残った席にランダムに入れる
//   3. 男女の配置を整える：条件をやぶらない範囲で2人の席を入れ替え、
//      「点数」（モードごとに決める。小さいほど良い）が下がるなら採用する、をくり返す
//      モード：男女交互（市松）／男子列・女子列／男子列・女子列（少しばらつかせる）／考慮しない
//
// 座席表 seats は seats[row-1][col-1] ＝ 生徒ID（空席は null）です。
// =============================================================

import { isAdjacent, isNear } from './seat-geometry.js';
import { NEAR_DISTANCE, GENDER_MIX_COUNT } from './storage.js';
import {
  buildContext, buildDomains, findImpossibleReasons, describeConstraint,
  indexToPos, checkChart, genderStats, columnStats, columnGender, genderModeLabel, studentLabel, backRowText,
} from './seat-rules.js';

// ほかのファイルは、条件チェックの関数もここから import できます
export { checkChart, genderStats, columnStats, genderModeLabel, studentLabel, describeConstraint, findImpossibleReasons, buildContext, backRowText };

// 調整用の数（ふつうは変えなくてよい）
const DEFAULTS = {
  maxTries: 30, // 2. をやり直す最大の回数
  nodeLimit: 20000, // 1回のやり直しで試す席の数の上限（長く止まらないように）
  genderIterations: 20000, // 3. の入れ替えを1回で試す回数
  genderRounds: 3, // 3. を何回くり返して、いちばん良いものを選ぶか
  diagnose: true, // 決められなかったとき「どの条件が原因か」を探すか
  // 時間の上限（ミリ秒）。動作確認で、無理な条件のときパソコンでも10秒以上かかることが
  // 分かったため追加（タブレットはさらに遅い）。答えのある条件は、ふつう0.05秒以内に決まる。
  timeLimitMs: 1000, // 2. の席探しにかける時間の上限
  diagnoseMs: 2000, // 4. の「原因さがし」にかける時間の上限
};

// ---------- 公開する関数 ----------
// options.random に自分の乱数の関数を渡すと、毎回同じ結果にできます（テスト用）
export function solveSeats(roster, constraints, settings, options = {}) {
  const opt = { ...DEFAULTS, ...options };
  const random = opt.random || Math.random;
  const startTime = Date.now();
  const ctx = buildContext(roster, constraints, settings);

  // ----- 1. 前もって調べる -----
  const domains = buildDomains(ctx);
  const reasons = findImpossibleReasons(ctx, domains);
  if (reasons.length > 0) return { ok: false, reasons };

  // ----- 2. 条件を守って席を決める -----
  const stuck = new Map(); // 生徒ID → 席が見つからず行きづまった回数（原因さがしに使う）
  const result = placeWithConstraints(ctx, domains, random, opt, stuck);
  if (!result) {
    const out = [
      `何度もやり直しましたが、すべての条件を守る席の決め方が見つかりませんでした。条件の組み合わせが厳しすぎる可能性があります。`,
    ];
    if (opt.diagnose) out.push(...diagnose(roster, constraints, settings, ctx, opt, stuck));
    return { ok: false, reasons: out };
  }

  // ----- 3. 男女の配置を整える -----
  let seatOf = result; // 生徒ID → 席番号
  const mode = ctx.c.genderMode; // 'checker' / 'columns' / 'columnsMixed' / 'none'
  if (mode !== 'none') {
    // 運によって仕上がりに差が出るので、何回か整えてみて、いちばん良いものを使う。
    // 列のモードでは、廊下側の1列目を男子にするか女子にするか（parity）も回ごとに変えて試す
    let bestScore = Infinity;
    let best = seatOf;
    const firstParity = random() < 0.5 ? 0 : 1;
    for (let k = 0; k < opt.genderRounds; k++) {
      const copy = new Map(result);
      const parity = (firstParity + k) % 2;
      const score = improveGender(ctx, domains, copy, random, opt.genderIterations, makeGenderScorer(ctx, mode, parity));
      if (score < bestScore) {
        bestScore = score;
        best = copy;
      }
    }
    seatOf = best;
  }

  // 生徒ID → 席番号 の表を、座席表（2次元の配列）にする
  const seats = Array.from({ length: ctx.rows }, () => Array(ctx.cols).fill(null));
  for (const [id, i] of seatOf) {
    const p = indexToPos(i, ctx.cols);
    seats[p.row - 1][p.col - 1] = id;
  }

  // 念のため、最後にもう一度すべての条件を確かめる（プログラムの誤りに気づくため）
  const errors = checkChart(seats, roster, constraints, settings).filter((p) => p.level === 'error');
  if (errors.length > 0) {
    console.error('[seat-solver.js] 決めた座席表が条件をやぶっています', errors);
    throw new Error('[seat-solver.js solveSeats] 決めた座席表が条件をやぶっています（プログラムの誤り）：' + errors[0].message);
  }
  const g = genderStats(seats, roster, settings);
  const col = columnStats(seats, roster, settings); // 男子列・女子列のモードの結果を見るため
  return {
    ok: true,
    seats,
    stats: {
      ...g,
      genderMode: mode,
      misplaced: col.misplaced, // 反対の列にいる人の数（列のモードで使う）
      maleInFemale: col.maleInFemale,
      femaleInMale: col.femaleInMale,
      tries: result.tries,
      ms: Date.now() - startTime,
    },
  };
}

// ---------- 2. 条件を守って席を決める（バックトラック） ----------
// 戻り値：Map（生徒ID → 席番号）。見つからなければ null
// stuck には「席が見つからず行きづまった生徒」を数えて入れます
function placeWithConstraints(ctx, domains, random, opt, stuck = new Map()) {
  const { seatCount, students, c } = ctx;
  const allSeats = [];
  for (let i = 0; i < seatCount; i++) allSeats.push(i);

  // 2人の組み合わせの条件を、生徒ごとに引けるようにする
  // partners: 生徒ID → [{ other: 相手のID, ok: (自分の位置, 相手の位置) => 守れているか }]
  const partners = buildPartners(ctx);

  // 条件のある生徒（先に決める）と、ない生徒（あとで空いた席に入れる）
  const constrained = students.filter((s) => domains.has(s.id) || partners.has(s.id)).map((s) => s.id);
  const free = students.filter((s) => !domains.has(s.id) && !partners.has(s.id)).map((s) => s.id);

  const deadline = Date.now() + opt.timeLimitMs; // この時刻を過ぎたらあきらめる
  for (let t = 1; t <= opt.maxTries; t++) {
    if (t > 1 && Date.now() > deadline) break; // 時間切れ
    const seatOf = new Map();
    const used = new Set();
    let nodes = 0;

    // 生徒 id が席 i に座ってよいか（すでに決まった相手との条件も見る）
    const canSit = (id, i) => {
      if (used.has(i)) return false;
      const p = indexToPos(i, ctx.cols);
      for (const pr of partners.get(id) || []) {
        if (!seatOf.has(pr.other)) continue;
        if (!pr.ok(p, indexToPos(seatOf.get(pr.other), ctx.cols))) return false;
      }
      return true;
    };

    // 再帰（自分自身を呼ぶ）で、1人ずつ席を決めていく
    const step = (remaining) => {
      if (remaining.length === 0) return true; // 全員決まった
      if (++nodes > opt.nodeLimit) return false; // 長くかかりすぎたので、このやり直しはあきらめる
      if (nodes % 200 === 0 && Date.now() > deadline) return false; // 時間切れ
      // 座れる席がいちばん少ない生徒から決める（行きづまりを早く見つけるため）
      let best = null;
      let bestSeats = null;
      for (const id of remaining) {
        const options = (domains.has(id) ? domains.get(id).seats : allSeats).filter((i) => canSit(id, i));
        if (options.length === 0) {
          stuck.set(id, (stuck.get(id) || 0) + 1); // 行きづまった生徒を数える
          return false; // この人の席がない → 1つ前に戻る
        }
        if (!best || options.length < bestSeats.length) {
          best = id;
          bestSeats = options;
        }
      }
      shuffle(bestSeats, random);
      const rest = remaining.filter((id) => id !== best);
      for (const i of bestSeats) {
        seatOf.set(best, i);
        used.add(i);
        if (step(rest)) return true;
        seatOf.delete(best); // うまくいかなかったので取り消す
        used.delete(i);
      }
      return false;
    };

    if (step(shuffle([...constrained], random))) {
      // 条件のない生徒を、残った席にランダムに入れる
      const left = shuffle(allSeats.filter((i) => !used.has(i)), random);
      free.forEach((id, k) => seatOf.set(id, left[k]));
      seatOf.tries = t;
      return seatOf;
    }
  }
  return null;
}

// 2人の組み合わせの条件を、生徒ごとの一覧にします
function buildPartners(ctx) {
  const partners = new Map();
  const push = (id, other, ok) => {
    if (!partners.has(id)) partners.set(id, []);
    partners.get(id).push({ other, ok });
  };
  for (const x of ctx.c.apart) {
    const ok = (p, q) => !isAdjacent(p, q);
    push(x.a, x.b, ok);
    push(x.b, x.a, ok);
  }
  for (const x of ctx.c.near) {
    const d = x.maxDistance || NEAR_DISTANCE;
    const ok = (p, q) => isNear(p, q, d);
    push(x.a, x.b, ok);
    push(x.b, x.a, ok);
  }
  return partners;
}

// ---------- 3. 男女の配置を整える ----------
// 「点数」をつける関数を、モードごとに作ります。点数は小さいほど良い並びです。
//   board：席番号（0〜35）→ 生徒ID（空席は null）の配列
//   checker      ：前後左右で同じ性別どうしが隣の組の数
//   columns      ：反対の列にいる人の数
//   columnsMixed ：反対の列にいる人の数と GENDER_MIX_COUNT（6人）との差
//                  ＋ 反対の列にいる人どうしが前後に並んだ組の数 × 0.5（かたまらず、ちりばめるため）
function makeGenderScorer(ctx, mode, parity) {
  const { rows, cols, seatCount } = ctx;
  const genderOf = (id) => (id ? ctx.byId.get(id).gender : '');
  // 何万回も呼ばれるので、席ごとの「前から何番目」「廊下側から何列目」「その列は男子・女子どちらの列か」を先に表にしておく
  const rowOf = [];
  const colOf = [];
  const wantOf = [];
  for (let i = 0; i < seatCount; i++) {
    const p = indexToPos(i, cols);
    rowOf.push(p.row);
    colOf.push(p.col);
    wantOf.push(columnGender(p.col, parity));
  }
  // 席番号 i の生徒が「反対の列」にいるか
  const isMisplaced = (board, i) => {
    const g = genderOf(board[i]);
    if (g !== 'M' && g !== 'F') return false; // 空席・性別未入力は数えない
    return g !== wantOf[i];
  };

  if (mode === 'checker') {
    return (board) => {
      let same = 0;
      for (let i = 0; i < seatCount; i++) {
        const g = genderOf(board[i]);
        if (!g) continue;
        // 同じ組を2回数えないよう、「後ろ」と「窓側」の隣だけを見る
        if (rowOf[i] < rows && genderOf(board[i + cols]) === g) same++;
        if (colOf[i] < cols && genderOf(board[i + 1]) === g) same++;
      }
      return same;
    };
  }
  if (mode === 'columns') {
    return (board) => {
      let n = 0;
      for (let i = 0; i < seatCount; i++) if (isMisplaced(board, i)) n++;
      return n;
    };
  }
  if (mode === 'columnsMixed') {
    return (board) => {
      let n = 0;
      let clumps = 0;
      for (let i = 0; i < seatCount; i++) {
        if (!isMisplaced(board, i)) continue;
        n++;
        if (rowOf[i] < rows && isMisplaced(board, i + cols)) clumps++; // すぐ後ろも反対の列の人
      }
      return Math.abs(n - GENDER_MIX_COUNT) + clumps * 0.5;
    };
  }
  throw new Error(`[seat-solver.js makeGenderScorer] 男女の配置のモード「${mode}」が分かりません。`);
}

// 2つの席の中身を入れ替えてみて、
//  ・条件をやぶらない
//  ・点数が悪くならない（はじめのうちは、少し悪くなっても たまに採用）
// なら採用します。これを何千回もくり返し、いちばん良かった並びを使います。
// （点数が同じ入れ替えも採用するので、毎回ちがう並びになります）
// 戻り値：いちばん良かった並びの点数
function improveGender(ctx, domains, seatOf, random, iterations, scoreOf) {
  const { cols, seatCount } = ctx;
  const partners = buildPartners(ctx);
  // 席番号 → 生徒ID（空席は null）
  const board = Array(seatCount).fill(null);
  for (const [id, i] of seatOf) board[i] = id;
  const genderAt = (i) => (board[i] ? ctx.byId.get(board[i]).gender : '');

  // 生徒 id が席 i にいてよいか（席の条件と、相手との条件）
  const okAt = (id, i) => {
    if (!id) return true; // 空席はどこでもよい
    if (domains.has(id) && !domains.get(id).seats.includes(i)) return false;
    const p = indexToPos(i, cols);
    for (const pr of partners.get(id) || []) {
      if (!pr.ok(p, indexToPos(seatOf.get(pr.other), cols))) return false;
    }
    return true;
  };

  let score = scoreOf(board);
  let bestScore = score;
  let bestBoard = board.slice();

  for (let n = 0; n < iterations; n++) {
    if (bestScore === 0) break; // これ以上は良くならない
    const i = Math.floor(random() * seatCount);
    const j = Math.floor(random() * seatCount);
    if (i === j || genderAt(i) === genderAt(j)) continue; // 同じ性別どうしの入れ替えは意味がない
    const a = board[i];
    const b = board[j];
    // 入れ替えてみる
    board[i] = b;
    board[j] = a;
    if (a) seatOf.set(a, j);
    if (b) seatOf.set(b, i);
    const after = scoreOf(board);
    // 「温度」：はじめは高く、だんだん下げる。温度が高いうちは、
    // 少し悪くなる入れ替えもたまに採用して、行き止まりから抜け出します（焼きなまし法）
    const temperature = 1.5 * (1 - n / iterations) + 0.05;
    const accept = after <= score || random() < Math.exp((score - after) / temperature);
    if (accept && okAt(a, j) && okAt(b, i)) {
      score = after;
      if (score < bestScore) {
        bestScore = score;
        bestBoard = board.slice(); // いちばん良かった並びを覚えておく
      }
      continue; // 採用
    }
    // だめだったので元に戻す
    board[i] = a;
    board[j] = b;
    if (a) seatOf.set(a, i);
    if (b) seatOf.set(b, j);
  }

  // いちばん良かった並びにもどす
  seatOf.clear();
  bestBoard.forEach((id, i) => {
    if (id) seatOf.set(id, i);
  });
  return bestScore;
}

// ---------- 決められなかったとき：原因の条件を探す ----------
// 条件を1つずつ外して試し、「これを外せば決められる」条件を見つけます。
function diagnose(roster, constraints, settings, ctx, opt, stuck) {
  const kinds = ['fixedSeats', 'frontRows', 'backRows', 'edgeColumns', 'apart', 'near'];
  // 席探しで よく行きづまった生徒 に関係する条件から先に調べる（時間内に原因を見つけやすくするため）
  const score = (item) => [item.studentId, item.a, item.b].reduce((sum, id) => sum + ((id && stuck.get(id)) || 0), 0);
  const items = [];
  for (const kind of kinds) for (const item of ctx.c[kind]) items.push({ kind, item, score: score(item) });
  items.sort((x, y) => y.score - x.score);
  const found = [];
  const deadline = Date.now() + opt.diagnoseMs;
  let timedOut = false;
  for (const { kind, item } of items) {
    const left = deadline - Date.now();
    if (left <= 0) {
      timedOut = true;
      break;
    }
    const relaxed = { ...constraints, [kind]: (constraints[kind] || []).filter((x) => x !== item) };
    // 答えのある条件はすぐ決まるので、短い時間だけ試す
    const r = solveSeats(roster, relaxed, settings, {
      maxTries: 3, nodeLimit: 3000, genderRounds: 0, diagnose: false, timeLimitMs: Math.min(left, 300),
    });
    if (r.ok) found.push(describeConstraint(kind, item, ctx));
  }
  const note = timedOut ? '（条件が多いため、途中までしか調べられませんでした）' : '';
  if (found.length === 0) {
    if (timedOut) return ['どの条件が原因か、時間内に見つけられませんでした。同じ生徒に条件がたくさんついていないか、条件を少しずつ外して試してください。'];
    return ['条件を1つ外しただけでは決められませんでした。いくつかの条件をまとめて見直してください（とくに、同じ生徒に条件がたくさんついていないか）。'];
  }
  return [`次の条件のどれか1つを外すと、席を決められます${note}：`, ...found.map((t) => `・${t}`)];
}

// ---------- 小さな道具 ----------
// 配列の順番をランダムに並べかえます（フィッシャー–イェーツのシャッフル）
function shuffle(array, random) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}
