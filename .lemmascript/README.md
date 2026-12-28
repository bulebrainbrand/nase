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
