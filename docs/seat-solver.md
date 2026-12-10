# 席を決める仕組み（js/seat-solver.js・js/seat-rules.js）

ほかの画面からは、どの関数も **`js/seat-solver.js`** から import します。

```js
import { solveSeats, checkChart, genderStats, columnStats } from './seat-solver.js';
```

## solveSeats(roster, constraints, settings, options?)

条件（`docs/data-format.md` の 3-3）をすべて守って、ランダムに席を決めます。同期関数です（ふつう0.1秒以内）。

- 決められたとき：`{ ok: true, seats, stats }`
  - `seats[row-1][col-1]` ＝ 生徒の `id`（空席は `null`）
  - `stats` ＝ `{ sameGenderPairs, maleMalePairs, femaleFemalePairs, mixedPairs, genderMode, misplaced, maleInFemale, femaleInMale, tries, ms }`
    （`misplaced` など＝男子列・女子列にしたとき反対の列にいる人数。列のモード以外でも数だけは入る）
- 決められないとき：`{ ok: false, reasons: ['日本語の理由', ...] }`

決め方：
1. 前もって調べる（人数＞席数、指定席の重なり、1人の条件どうしのぶつかり、席の取り合い、2人の条件と席の条件の両立、1人に「近くにしたい」「離したい」相手が多すぎないか）
2. 条件のある生徒から順に席を決める（行きづまったら戻る）。条件のない生徒は残りの席にランダム
3. 男女の配置：条件をやぶらない入れ替えで「点数」を下げる（焼きなまし法を3回して、いちばん良いものを使う）。点数はモードで変わる
   - `checker`：前後左右の同性どうしの隣の数
   - `columns`：反対の列にいる人の数（廊下側の1列目を男子にするか女子にするかは回ごとに変えて試す）
   - `columnsMixed`：反対の列にいる人の数と6人（`GENDER_MIX_COUNT`）との差＋反対の列の人どうしが前後に並んだ数×0.5（ちりばめるため）
   - `none`：何もしない
4. それでも見つからないときは、条件を1つずつ外して試し「この条件のどれかを外すと決められます」と表示
   （席探しで行きづまった生徒に関係する条件から順に調べる）

時間の上限：2. は約1秒、4. は約2秒であきらめます（`timeLimitMs` / `diagnoseMs`）。
答えのある条件は、ふつう0.05秒以内に決まります（動作確認で約5,000回試した結果）。

`active: false` の生徒は席に入れず、その生徒の条件は無視します。

## checkChart(seats, roster, constraints, settings)

座席表が条件を守っているかを調べます（手で入れ替えたときの警告に使う）。

戻り値：`[{ level, type, studentIds, message }]`（問題がなければ `[]`）

| level | type | 意味 |
|---|---|---|
| error | fixedSeats / frontRows / backRows / edgeColumns / apart / near | 必ず守る条件をやぶっている |
| error | missing / duplicate / unknown | 席のない生徒・2つの席にいる生徒・名簿にいない生徒 |
| warning | gender | 男女の配置のお知らせ。`checker`＝同性どうしの隣の数、`columns`＝反対の列にいる人数、`columnsMixed`＝めやす6人から3人以上ずれたとき、`none`＝出さない。守れなくてもよい |

## columnStats(seats, roster, settings)

縦の列を男・女交互にしたとき、反対の列にいる人数 `{ parity, firstColumn, maleInFemale, femaleInMale, misplaced }` を返します（廊下側の1列目の男女は、少ないほうに合わせる）。

## genderStats(seats, roster, settings)

前後左右で隣り合う組のうち、男子どうし・女子どうし・男女の組の数を返します。

## テスト

```
node tests/solver-test.mjs
```

仮の名前36人（男子19・女子17）で500回席を決め、条件が守られるか、決められないときに正しい理由が出るかを確かめます。

### もっと多く試す動作確認（スレッド4）

```
node tests/stress-test.mjs          # 全部（2〜3分）
node tests/stress-test.mjs quick    # 回数を減らして速く（30秒ほど）
```

- 答えが必ずある条件を800通り＋同じ条件で500回 → すべての条件を守って決まるか
- 無理な条件14種類 → 決めずに、生徒の名前つきの日本語の理由が出るか（1.5秒以内）
- 条件だらけの問題300通り → 止まらない・まちがえない・待たせない
- 公平さ（どの生徒もいろいろな席に来るか）、欠席の生徒がいるとき、checkChart の正しさ

アプリとは別に書いた「もう1つの条件チェック」で確かめるので、同じ誤りを見落としにくくなっています。

### 画面の動作確認（ブラウザを自動で動かす）

```
# リポジトリの1つ上のフォルダで
python3 -m http.server 8123
# 別の画面で、リポジトリのフォルダから
node tests/ui-test.mjs
```

名簿 → 条件 → 自動で席を決める → 向きの切り替え → タップ/ドラッグの入れ替えと警告 → 保存と履歴 → 無理な条件 → オフライン を、タブレットに近い画面の大きさで確かめます。
