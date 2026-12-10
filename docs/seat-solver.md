# 席を決める仕組み（js/seat-solver.js・js/seat-rules.js）

ほかの画面からは、どの関数も **`js/seat-solver.js`** から import します。

```js
import { solveSeats, checkChart, genderStats } from './seat-solver.js';
```

## solveSeats(roster, constraints, settings, options?)

条件（`docs/data-format.md` の 3-3）をすべて守って、ランダムに席を決めます。同期関数です（ふつう0.1秒以内）。

- 決められたとき：`{ ok: true, seats, stats }`
  - `seats[row-1][col-1]` ＝ 生徒の `id`（空席は `null`）
  - `stats` ＝ `{ sameGenderPairs, maleMalePairs, femaleFemalePairs, mixedPairs, tries, ms }`
- 決められないとき：`{ ok: false, reasons: ['日本語の理由', ...] }`

決め方：
1. 前もって調べる（人数＞席数、指定席の重なり、1人の条件どうしのぶつかり、席の取り合い、2人の条件と席の条件の両立）
2. 条件のある生徒から順に席を決める（行きづまったら戻る）。条件のない生徒は残りの席にランダム
3. 男女のバランス：条件をやぶらない入れ替えで、前後左右の同性どうしの隣を減らす（焼きなまし法を3回して、いちばん良いものを使う）
4. それでも見つからないときは、条件を1つずつ外して試し「この条件のどれかを外すと決められます」と表示

`active: false` の生徒は席に入れず、その生徒の条件は無視します。

## checkChart(seats, roster, constraints, settings)

座席表が条件を守っているかを調べます（手で入れ替えたときの警告に使う）。

戻り値：`[{ level, type, studentIds, message }]`（問題がなければ `[]`）

| level | type | 意味 |
|---|---|---|
| error | fixedSeats / frontRows / edgeColumns / apart / near | 必ず守る条件をやぶっている |
| error | missing / duplicate / unknown | 席のない生徒・2つの席にいる生徒・名簿にいない生徒 |
| warning | gender | 男女バランスのお知らせ（同性どうしの隣の数）。守れなくてもよい |

## genderStats(seats, roster, settings)

前後左右で隣り合う組のうち、男子どうし・女子どうし・男女の組の数を返します。

## テスト

```
node tests/solver-test.mjs
```

仮の名前36人（男子19・女子17）で500回席を決め、条件が守られるか、決められないときに正しい理由が出るかを確かめます。
