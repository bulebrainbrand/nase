# LemmaScript

[LemmaScript](https://docs.lemmascript.org/) で核関数の不変条件を証明するためのディレクトリ。LemmaScript は Tech Preview のため、LemmaScript 0.6.25 と Dafny 4.11.0 にバージョンを固定し、GitHub Actions（`.github/workflows/lemmascript.yaml`）で証明と生成物の鮮度を検証する。

## 構成

- `LemmaScript-files.txt`（リポジトリ直下）: 検証対象の TypeScript ファイル一覧。1 行に 1 ファイル
- `lemmascript.json`（リポジトリ直下）: 設定。生成される Dafny 証明は `.lemmascript/proofs/` 配下に置く
- `.lemmascript/proofs/`: 生成された `.dfy.gen` と、証明追加を書く `.dfy`。どちらもコミットする

注釈は `//@` で始まるコメントとして検証対象の TypeScript に書く。`AGENT.md` のコメント禁止の例外はこの注釈だけ。

## 実行

前提: Node.js 22 以上と [Dafny](https://github.com/dafny-lang/dafny) 4.11.0 が `PATH` にあること。

```sh
vp run verify:lemmascript
```

`lemmascript` 本体は devDependency に入れず、バージョンを固定して `npx` で実行する。注釈を変えた後は生成物を更新する。

```sh
npx --yes --package=lemmascript@0.6.25 lsc regen --backend=dafny <file.ts>
```

## 注意

証明は理想化された整数モデルに対するもので、JavaScript の浮動小数点（丸め、`NaN`、`Infinity`）はモデルに入っていない。検証できる TypeScript 構文にもサブセット制約がある。

## router 証明の範囲

`packages/router/src/match.ts` の証明は、pattern segment 列の optional 末尾検査と、canonical 化済み segment 列から先を対象にする。実行時はループと `Array.sort` のままにし、証明のために再帰化・全走査・自前 sort へは寄せない。`compareRanks` のようなループ関数は LemmaScript では method になるため、性質は述語を展開した形で契約に書き、`match.dfy` 側の手書き補題では展開述語（`RankLt` / `RankEq` / `RankLeq` / `Matches` / `IndexedLeq`）として名前を付け直して合成する。

証明内:

- optional 末尾検査（`optionalCountIfTrailing`）。戻り値が 0 以上なら末尾その個数だけが optional で、それより前は非 optional。負なら optional の後に非 optional が現れる違反が存在する。throw への変換は未検証ラッパーが担う
- optional marker の除去（optional が末尾に並ぶという前提の下。その前提は上記の検査結果から得られる）
- canonical segment から `RouteSegment` への変換。static segment の値と param 名は `decodeSegment(...)` と等しいことまでで、`decodeSegment` 本体は `//@ extern` として決定的な外部関数に置く
- segment rank（static=2、必須param=1、optional param=0）と、空 segment 列に対する root rank `[2]`
- rank 列比較の特徴付けと全順序性
- `matchesSegments` の健全性・完全性（長さ範囲と static segment 全一致と同値）
- `paramEntries` が param segment を位置の昇順にちょうど列挙すること（各 entry の `position` が対応する segment を指し、param segment はすべて現れる）
- `firstMatchIndex` が先頭から走査して最初にマッチする route の index を返し、マッチがなければ `-1` を返すこと。compiled route 列が pairwise に rank 昇順であるという前提の下では、その勝者はマッチする route の中で最小 rank であり、完全同点では列の中で最も早いものになる
- `compareIndexedRoutes` が rank で比較し、完全同点でのみ登録 index の差で比較すること
- `indexRoutes` / `unindexRoutes` が登録 index の付与・除去をちょうど行うこと
- compile 後の route 集合が登録列の route 集合と一致し、compile 後の列が pairwise に rank 昇順であること（`match.dfy` の `CompileOrder`）。隣接順序から pairwise への拡張は推移性補題による
- 登録順の異なる2つの route 列（route の集合が同じ）について、compile 後の勝者の rank と「マッチなし」は変わらず、最小 rank のマッチが一意なら勝者そのものも変わらないこと（`WinnerIndependentOfRegistrationOrder` / `UniqueWinnerIndependentOfRegistrationOrder`）
- 完全同点では、勝者の登録 index が、同点でマッチする他の route の登録 index 以下であり、route が異なれば真に小さいこと（`CompleteTieWinnerEarliestRegistration`）

`Array.sort` への前提は `sortIndexedRoutes` の `//@ extern` 契約に置く。長さ保存、membership 両方向（入力の各要素が出力に現れ、出力の各要素が入力に現れる）、隣接ソート済みを書く。隣接ソート済みは「出力で隣り合う任意の2要素 x, y について x が y 以下」という形で書く。index k と k+1 を使った展開形を axiom 関数の `ensures` に書くと Dafny 4.11.0 が内部エラーで落ちるためである。`match.dfy` の `SortIndexedRoutesAdjacentSorted` 補題がこの前提を index 形に直す。これは前提であり、結論（勝者の性質）は前提に含めていない。前提の正当化は ECMAScript 仕様の `Array.prototype.sort` の保証範囲である。すなわち、比較関数が一貫した全順序を与える場合に、出力は入力の置換であり、比較関数に関してソート済みになる。比較関数 `compareIndexedRoutes` が全順序であることは、rank 比較の全順序性と完全同点時の登録 index 比較から従う。membership 両方向は置換より弱い前提であり、証明はその弱い前提から結論を出している。`Array.sort` の安定性自体は仮定しない。完全同点の順序は登録 index を比較関数に入れることで決める。

証明外:

- WHATWG URL による canonical 化、percent decode 本体、query / hash の解釈
- pattern 文字列から canonical segment 列までの変換そのもの。canonical 化で segment 数と順序が保たれることも含むため、pattern 側で数えた optional 数が canonical 側にもそのまま当てはまることは前提として残る
- `Object.keys(routes)` の順序。登録順はこの順序として定義し、整数風 route 名では定義順とずれる（`design.md` 4.6 節）
- params オブジェクトの構築。param entries から null-prototype オブジェクトへの代入はテストで固定する
- Vue Router との等価性。rank の意図そのものは証明の前提であり、証明は意図への適合を示す
- LemmaScript の整数モデルと翻訳系への信頼。rank は 0..2 と長さ差だけなので浮動小数点誤差は現実的でないが、証明は整数モデルに対するもの

`.lemmascript/router-ranking.ts` は rank 列のペアに対する性質だけを述べる。router 全体の勝者に関する主張は `match.ts` の契約と `match.dfy` の補題が担う。

## attach 証明の範囲

`packages/nase/src/attach-decision.ts` の `decideAttach`（attach ライフサイクルの状態遷移表）を対象にする。殻である `attachSession`（`packages/nase/src/attach.ts`）は `AbortController`・クロージャ・例外・ユーザーコールバックを含むため LemmaScript のサブセットに入らず、判断の核だけを別ファイルに切り出してある。実行時の形は変えていない（`decision` ヘルパーの spread を明示フィールドへ書き換えただけで、意味論は同じ）。

証明内:

- 効果フラグの完全な特徴付け。`callUser` は `idle`＋`start` のときだけ、`registerListener` と `prepare` は `callingUser`＋`userReturned` のときだけ、`callFirstUpdate` は `preparing`＋`prepared` のときだけ、`deliver` は `attached`＋`flushTurn` のときだけ立つ
- `propagate` は `userThrew` / `prepareThrew` / `firstUpdateThrew` を対応する phase で受けたときだけ立ち、`release` は `propagate` のときか、`callingUser` / `preparing` / `callingFirstUpdate` / `attached` で `closeRequested` を受けたときだけ立つ
- phase 遷移の特徴付け。遷移表にない (phase, event) の組では phase は変わらず、遷移する組では遷移先が表通りになる。`release` が立つ遷移先は必ず `releasing` である
- phase の順序（`idle` < `callingUser` < `preparing` < `callingFirstUpdate` < `attached` < `releasing` < `closed`）に対して遷移は単調で、phase が変わる遷移では真に進む。したがって phase は後戻りしない
- `closed` は吸収状態で、どの event でも `closed` のまま全効果フラグが立たない
- event 列に対する性質（`attach-decision.dfy` の補題）。任意の event 列を畳んでも phase の順序は単調で、`closed` からは出ず、`callUser` / `registerListener` / `prepare` / `callFirstUpdate` / `release` / `propagate` はそれぞれ高々1回しか立たず、`propagate` の回数は `release` の回数以下である

証明外:

- 殻 `attachSession` の副作用そのもの。`AbortController` の abort 配送順序、cleanup の実行順序（core release 先行）、throw の伝播、detach ハンドルの参照保持、combine の sources 世代管理はテストで固定する
- 殻が `decideAttach` の判断通りに動くこと。判断と実行の対応はコードレビューとテストの範囲であり、証明は判断表そのものの性質だけを示す
- LemmaScript の翻訳系への信頼。`decideAttach` は文字列 union と boolean だけを扱うので整数モデルとのずれは現実的でないが、証明は翻訳後の Dafny モデルに対するもの
