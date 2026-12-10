# データの形（すべての作業で共通）

席替えアプリが保存するデータの形をまとめた文書です。
席を決める仕組み・座席表の画面・動作確認は、すべてこの形に合わせます。

- 保存場所：タブレットのブラウザの **localStorage**（ネットには送りません）
- 読み書きは必ず `js/storage.js` の関数を使います（直接 `localStorage` を触らない）
- 「隣」「近く」「端」「前の席」の判定は必ず `js/seat-geometry.js` の関数を使います
- どのデータにも `version: 1` がつきます。形を変えるときは版を上げ、変換処理を足します

## 1. 座席の位置の表し方

位置は `{ row, col }`（どちらも **1から** 数える）で表します。

| 項目 | 意味 | 範囲 |
|---|---|---|
| `row` | 教卓に近い方から何番目か（1＝いちばん前） | 1〜6 |
| `col` | 廊下側から何列目か（1＝廊下側の端、6＝窓側の端） | 1〜6 |

画面の向き（決定事項）

- **教師用表示**（`view: "teacher"`）：教卓が手前（画面の下）、窓側が右、廊下側が左
  → `row = 1` が画面のいちばん下、`col = 1` が左
- **生徒用表示**（`view: "student"`）：教師用を180度回した向き。教卓が奥（画面の上）、窓側が左、廊下側が右
  → `row = 1` が画面のいちばん上、`col = 1` が右

データの中の `row` / `col` は表示の向きに関係なく同じです。向きは画面を描くときだけ変えます。

## 2. 用語の決まり（`js/seat-geometry.js`）

| 用語 | 意味 | 関数 |
|---|---|---|
| 席の距離 | 縦の差と横の差の大きい方（チェビシェフ距離） | `seatDistance(p, q)` |
| 隣（離したい2人） | 前後左右・斜めの8方向の隣（距離＝1） | `isAdjacent(p, q)` |
| 近く（近くにしたい2人） | 縦横斜めで2席以内（距離≦2） | `isNear(p, q, 2)` |
| 前の席 | 前から2番目まで（`row ≦ 2`） | `isFrontRow(p, 2)` |
| 後ろの席 | `rowCount`＝1：いちばん後ろ（6番目）。`rowCount`＝2：後ろから2列目以内（5・6番目）。`row > 6 - rowCount` | `isBackRow(p, rowCount, 6)` |
| 男子列・女子列の「列」 | 縦の列（`col`、教卓から後ろへのびる列）。男・女・男・女…と交互。廊下側の1列目が男子か女子かは毎回決める | `columnGender(col, parity)`（seat-rules.js） |
| 端の列 | 廊下側＝`col = 1`、窓側＝`col = 6` | `isEdgeColumn(p, side, cols)` |
| 男女バランス用の隣 | 前後左右の4方向 | `sideNeighbors(p, rows, cols)` |

## 3. 保存するデータ（localStorage のキー）

### 3-1. 設定 `seatChange.v1.settings`

```json
{
  "version": 1,
  "className": "1年4組",
  "rows": 6,
  "cols": 6,
  "view": "teacher"
}
```

- `view`：座席表をどちら向きで表示するか。`"teacher"`（教師用）か `"student"`（生徒用）

### 3-2. 名簿 `seatChange.v1.roster`

```json
{
  "version": 1,
  "students": [
    { "id": "st_lq3k9a_x7f2", "number": 1, "name": "生徒01", "gender": "M", "active": true },
    { "id": "st_lq3k9a_b81c", "number": 20, "name": "生徒20", "gender": "F", "active": true }
  ]
}
```

| 項目 | 意味 |
|---|---|
| `id` | 生徒を区別する文字（自動でつく、変わらない）。条件や座席表はこの `id` で生徒を指す |
| `number` | 出席番号（1〜99、重複不可） |
| `name` | 名前 |
| `gender` | `"M"`＝男子、`"F"`＝女子、`""`＝未入力 |
| `active` | 席替えに入れるか（転出・長期欠席などで外すときは `false`）。ふだんは `true` |

- 出席番号を変えても `id` は変わらないので、条件は残ります
- 名簿を保存すると、名簿にいない生徒が入っている条件は自動で消えます（`pruneConstraints`）

### 3-3. 条件 `seatChange.v1.constraints`

```json
{
  "version": 1,
  "fixedSeats":  [ { "studentId": "st_…", "row": 1, "col": 3, "reason": "視力" } ],
  "frontRows":   [ { "studentId": "st_…", "maxRow": 2, "reason": "視力" } ],
  "backRows":    [ { "studentId": "st_…", "rowCount": 1, "reason": "" } ],
  "edgeColumns": [ { "studentId": "st_…", "side": "window", "reason": "" } ],
  "apart":       [ { "a": "st_…", "b": "st_…", "reason": "" } ],
  "near":        [ { "a": "st_…", "b": "st_…", "maxDistance": 2, "reason": "" } ],
  "genderBalance": { "enabled": true, "mode": "checker" }
}
```

| 項目 | 意味 | 守り方 |
|---|---|---|
| `fixedSeats` | 指定した席に固定 | 必ず守る |
| `frontRows` | 前の席（前から `maxRow` 番目まで、ふつうは2）に置く | 必ず守る |
| `backRows` | 後ろの席に置く。`rowCount` は 1（いちばん後ろだけ）か 2（後ろから2列目以内）を画面で選ぶ。同じ生徒に `frontRows` と両方つけると矛盾として知らせる | 必ず守る |
| `edgeColumns` | 端の列に置く。`side` は `"window"`（窓側）/ `"hallway"`（廊下側）/ `"either"`（どちらかの端） | 必ず守る |
| `apart` | 2人を前後左右・斜めで隣にしない | 必ず守る |
| `near` | 2人を縦横斜めで `maxDistance` 席以内（ふつうは2）にする | 必ず守る |
| `genderBalance` | 男女の配置。`mode` は `"checker"`（男女交互・市松。はじめの値）/ `"columns"`（男子列・女子列）/ `"columnsMixed"`（男子列・女子列をもとに6人ほど反対の列に入れる）/ `"none"`（考慮しない）。`enabled` は前の版との互換用で、`mode` が `"none"` のときだけ `false` | **できれば**（守れなくてもエラーにしない） |

- `genderBalance.mode` は後から追加した項目です。前の版の `{ "enabled": true }` は `"checker"`、`{ "enabled": false }` は `"none"` として読み込みます（`loadConstraints` / `genderModeOf`）
- `backRows` は後から追加した項目です。前の版で保存した条件に `backRows` がなくても、読み込むときに空の配列 `[]` で補います（`loadConstraints`）
- `reason` は先生用のメモ（空でもよい）。画面やエラー表示に使えます

### 3-4. 座席表の履歴 `seatChange.v1.charts`

```json
{
  "version": 1,
  "charts": [
    {
      "id": "ch_lq3m2b_9a0d",
      "title": "2学期 12月の席替え",
      "createdAt": "2026-12-10T09:00:00.000Z",
      "rows": 6,
      "cols": 6,
      "seats": [
        ["st_…", "st_…", "st_…", "st_…", "st_…", "st_…"],
        ["…6人分…"],
        ["…"], ["…"], ["…"], ["…"]
      ],
      "studentsSnapshot": [ { "id": "st_…", "number": 1, "name": "生徒01", "gender": "M" } ],
      "warnings": ["生徒03と生徒07が隣になっています（離したい組み合わせ）"],
      "note": ""
    }
  ]
}
```

| 項目 | 意味 |
|---|---|
| `seats[row-1][col-1]` | その席の生徒の `id`。空席は `null`。`seats[0]` がいちばん前の行、`seats[0][0]` が前の廊下側の角 |
| `studentsSnapshot` | 保存した時点の名簿の写し。あとで名簿が変わっても、昔の座席表の名前が読める |
| `warnings` | 保存した時点で破っていた条件の説明（手で入れ替えて条件に反したときなど） |

- 新しい座席表は `newChart(title)` で作り、`saveChart(chart)` で保存します
- 履歴は新しい順に並びます（`loadCharts()`）

### 3-5. 作業中の座席表（下書き） `seatChange.v1.draft`

席替えの画面で、まだ保存していない座席表を置いておく場所です（ページを閉じても続きから使えるように）。
形は 3-4 の座席表1つ分と同じで、次の項目が増えます。

| 項目 | 意味 |
|---|---|
| `unsaved` | `true`＝保存していない変更がある |
| `savedChartId` | 最後に保存した履歴の `id`。同じ下書きをもう一度保存すると、その履歴を上書きする |

- 読み書きは `loadDraft()` / `saveDraft(draft)` / `clearDraft()`（`js/storage.js`）
- 履歴の「この座席表をもとに入れ替える」は、新しい `id` をつけたコピーを下書きにします（元の履歴は変わりません）
- バックアップ（書き出し）には入りません

## 4. バックアップ

名簿画面の「ファイルに書き出す」で、全部のデータを1つの JSON ファイルにします。

```json
{ "app": "seat-change", "version": 1, "exportedAt": "…",
  "settings": {…}, "roster": {…}, "constraints": {…}, "charts": {…} }
```

「ファイルから読み込む」で元に戻せます（今のデータは置きかわります）。
このファイルには生徒の名前が入るので、**リポジトリには絶対に入れない**でください。

## 5. ファイルを足すときの決まり

- 新しい画面（例：`constraints.html`, `seating.html`, `history.html`）を足したら
  1. `index.html` のメニューの `class="disabled"` を外す
  2. `sw.js` の `FILES` に追加し、`CACHE_NAME` の数字を1つ上げる
- どのページにも `js/error-display.js` と `js/app-common.js` を読み込む
