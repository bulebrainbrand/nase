# Machine-Driven UI Framework 設計仕様書

## 1. コンセプトと設計原則

Reactの `useState` / `useEffect` / `useContext` がもたらす複雑さ（レンダリング関数への状態・副作用・ライフサイクルの混在、依存配列、クロージャの古い参照）を排除し、**「小さなドメイン層（Machine）」**と**「アダプター層（User）」**の2層に完全分離する軽量UIフレームワーク。

### 核心ルール
1. **UIコンポーネントは状態を持たない**: レンダリング関数は `props`（`state`, `value`）を受け取ってJSXを返すだけ。
2. **純粋性を強制しない**: `User` はJSX描画（`userForRender`）、非同期通信（`userForFetch`）、生DOM操作（`userForDom`）など何でも対等に扱える。
3. **遷移ルールはMachineに閉じる**: `User` に生の `setState` を渡さず、Machineが定義した `actions`（遷移関数）のみを公開する。Machineの定義だけ読めば状態遷移の全体像が把握できる。
4. **ライフサイクルは `AbortSignal` とクロージャで表現する**: `useRef` や `useEffect` の代わりに、初期化クロージャ内のローカル変数と `AbortSignal` を使う。

---

## 2. コアアーキテクチャ

### 2.1 型定義（TypeScript）

```ts
export type Snapshot<S extends string, V> = {
  readonly state: S;
  readonly value: V;
};

// Transition関数は現在のスナップショットと任意の引数を受け取り、次のスナップショットを返す純粋関数
export type TransitionFn<S extends string, V, Args extends any[] = any[]> = (
  curr: Snapshot<S, V>,
  ...args: Args
) => Snapshot<S, V>;

export type TransitionsMap<S extends string, V> = Record<
  string,
  TransitionFn<S, V, any[]>
>;

// MachineがUserに公開するアクション群の型（currを除いた引数で呼べる）
export type ActionsFrom<T extends TransitionsMap<any, any>> = {
  [K in keyof T]: T[K] extends (curr: any, ...args: infer A) => any
    ? (...args: A) => void
    : never;
};

// User: Setupフェーズで初期化を行い、Updateフェーズのコールバックを返す
export type User<S extends string, V, A> = (
  initialState: S,
  initialValue: V,
  actions: A,
  signal: AbortSignal
) => (state: S, value: V) => void;

export interface Machine<S extends string, V, A> {
  readonly actions: A;
  getSnapshot(): Snapshot<S, V>;
  attach(user: User<S, V, A>, signal?: AbortSignal): () => void;
}
```

### 2.2 Machineの仕様（`defineMachine` / `createMachine`）

`defineMachine` で設計図（ファクトリ）を定義し、`.spawn()` で実体を生成できるようにする（グローバルなシングルトンにも、動的な複数インスタンスにも対応するため）。

```ts
export interface MachineDefinition<
  S extends string,
  V,
  T extends TransitionsMap<S, V>
> {
  initial: Snapshot<S, V>;
  transitions: T;
}
```

#### 動作仕様
1. **初期化**: `spawn()` 呼び出し時、内部に `current = definition.initial` と `listeners = new Set()` を保持する。
2. **`attach(user, externalSignal?)`**:
   - 内部用の `AbortController` を作成する。`externalSignal` が渡された場合は連動してabortするようにする（既にabort済みなら即座にno-opの解除関数を返す）。
   - `user(current.state, current.value, actions, controller.signal)` を1回だけ呼び出し、`onUpdate` コールバックを受け取る。
   - **初回自動呼び出し**: 受け取った `onUpdate` を現在の `(current.state, current.value)` で即座に1回実行する。
   - `listeners` に `onUpdate` を登録する。
   - `controller.signal` の `abort` イベント、または返却された解除関数 `detach()` が呼ばれたら `listeners` から削除し、`controller.abort()` を実行する。
3. **`actions` の実行とバッチ通知（Glitch防止）**:
   - `actions.foo(...args)` が呼ばれると、`const next = transitions.foo(current, ...args)` を同期実行し、`current` を更新する。
   - `Object.is(prev.state, next.state) && Object.is(prev.value, next.value)` の場合は通知をスキップする（ガードで弾かれた場合など）。
   - リスナーへの通知は `queueMicrotask` でマイクロタスク単位にバッチ化し、1回の同期的な連続更新（複数Machineの連鎖など）でリスナーが中途半端な状態で複数回発火するのを防ぐ。

---

## 3. 複数Machine間の協調パターン

### 3.1 ブリッジUser（イベント連携）
Machine Aの遷移に応じてMachine Bを動かしたい場合は、Machine Aに繋ぐ `User` のクロージャ内でMachine Bの `actions` を呼ぶ。コア機能への追加実装は不要。

### 3.2 `combine`（状態の合流）
複数のMachineの `(state, value)` を1つのUIやロジックで同時に受け取りたい場合に使用する読み取り専用の合成Machine。

```ts
function combine<
  M1 extends Machine<any, any, any>,
  M2 extends Machine<any, any, any>
>(m1: M1, m2: M2): Machine<
  readonly [StateOf<M1>, StateOf<M2>],
  readonly [ValueOf<M1>, ValueOf<M2>],
  Record<string, never> // 読み取り専用のためactionsは空
>
```
- 内部で `m1` と `m2` に軽量な `User` を `attach` し、いずれかが更新されたら自身の `listeners` に `[s1, s2]`, `[v1, v2]` を通知する。
- 親の `combine` に誰も `attach` されていない間はソースMachineへの購読を持たない（または `signal` で確実に解放する）こと。

### 3.3 `<Mount>`（UIツリー内への別Machineの埋め込み）
ページ全体を描画する `articleMachine` と直交するグローバル状態（例：`langMachine` の `'js' | 'ts'` 切替）を、バケツリレーなしでJSX内の任意の位置に差し込む仕組み。

- Machineコアの拡張は不要。
- JSXレンダラーがDOMノードのマウント／アンマウント時に `AbortController` を管理し、対象Machineへ `user` を `attach` / `abort` するだけ。

---

## 4. 自作JSX / VDOM レンダラー仕様（`packages/jsx`・opt-in）

JSX/VDOM はコアの `packages/nase` には含めず、opt-in の `packages/jsx`（`nase-jsx`）として分離する。`nase` は `nase-jsx` に依存しない。

UIコンポーネントは状態（Hooks）を持たないため、Fiberのような複雑なスケジューラは不要。シンプルな同期VDOM差分更新で実装する。

### 4.1 JSXランタイム
- `h(type, props, ...children)` および `Fragment` を提供する（`tsconfig.json` の `jsx: "react-jsx"` または `jsxFactory: "h"` に対応）。
- コンポーネント関数は `(props) => VNode` の純粋関数。

### 4.2 VNodeとDOMライフサイクルフック
利用者によって`<Mount>` やサードパーティのCanvas/DOMライブラリ連携をコアに組み込めるようにするため、任意の要素（または専用プレースホルダー）がマウント／アンマウントフックを持てるようにする。

```ts
export interface LifecycleProps {
  onMount?: (el: HTMLElement, signal: AbortSignal) => void;
}
```
- `mount(vnode, container)`: 実DOMを生成し、`onMount` があれば `AbortController` を生成して `onMount(el, ac.signal)` を呼ぶ。`ac` はDOMノードまたはVNodeに紐づけて保持する。
- `patch(prevVNode, nextVNode, parentEl)`:
  - タグ・コンポーネント種別が同じなら属性・イベント・テキスト・子要素を差分更新する（`key` 属性によるリスト差分対応を含む）。
  - 種別が変わった場合は旧ノードを `unmount` し、新ノードを `mount` する。
- `unmount(vnode)`: 紐づく `AbortController.abort()` を呼び出し、DOMから要素を削除する。

### 4.3 `createRenderUser` と `<Mount>` コンポーネント
レンダラーを `User` 規格に適合させるヘルパーを提供する。

```ts
// ルートマウント用ヘルパー
export function createRenderUser<S extends string, V, A>(
  container: HTMLElement,
  Component: (props: { state: S; value: V; actions: A }) => VNode
): User<S, V, A> {
  return (_initState, _initValue, actions, signal) => {
    let prevVNode: VNode | null = null;

    signal.addEventListener('abort', () => {
      if (prevVNode) {
        unmount(prevVNode);
        prevVNode = null;
      }
    });

    return (state, value) => {
      const nextVNode = Component({ state, value, actions });
      if (!prevVNode) {
        mount(nextVNode, container);
      } else {
        patch(prevVNode, nextVNode, container);
      }
      prevVNode = nextVNode;
    };
  };
}
```

`<Mount>` コンポーネントは `onMount` を使って実装する：
```tsx
export function Mount<S extends string, V, A>(props: {
  machine: Machine<S, V, A>;
  render: (snapshot: { state: S; value: V; actions: A }) => VNode;
}): VNode {
  return h('div', {
    style: 'display: contents',
    onMount: (el: HTMLElement, signal: AbortSignal) => {
      const user = createRenderUser(el, props.render);
      props.machine.attach(user, signal);
    },
  });
}
```
> **注意**: 親コンポーネントが再描画されても `<Mount>` の型と位置（または `key`）が同じであれば、`patch` 時に `onMount` を再実行せず既存の `User` インスタンスを維持すること。

---

## 5. リファレンス実装例（動作確認用サンプル）

実装AIは以下の3つのMachineが協調するサンプルアプリケーションを構築して動作検証を行うこと。

1. **`fetchMachine`（非同期データ取得）**
   - States: `idle` | `pending` | `success` | `failed`
   - Transitions: `fetch(url)`, `succeed(data)`, `fail(error)`
   - `userForFetch`: `pending` に遷移したタイミングで `fetch()` を実行。前回の通信が進行中であれば `AbortController` でキャンセルし、結果を `actions.succeed` / `actions.fail` に流す。
2. **`themeMachine`（生DOM操作 `userForDom` の例）**
   - States: `light` | `dark`
   - Transitions: `toggle()`
   - `userForDom`: JSXを使わず、`document.documentElement.dataset.theme = state` を直接書き換える。
3. **`langMachine`（JSX内の `<Mount>` の例）**
   - States: `js` | `ts`
   - Transitions: `setLang(lang)`
   - 記事ページを描画する `userForRender` の内部に `<Mount machine={langMachine} ... />` を配置し、親の再描画なしにコードブロックの表示言語が一斉に切り替わることを確認する。

---

## 6. 実装構成案と受け入れ基準

### 推奨ディレクトリ構成
```text
packages/
  nase/
    src/
      index.ts        # Machine コアのみ
      machine.ts      # defineMachine, Machine実装, バッチ通知
      combine.ts      # 複数Machineの合成
    tests/
      machine.test.ts
      combine.test.ts
      types.test.ts
      exports.test.ts # core の公開API境界
  jsx/                # opt-in（JSX/VDOM が必要な場合だけ追加）
    src/
      index.ts        # VDOM と renderUser のみ
      vdom.ts         # h, Fragment, mount, patch, unmount, onMount/AbortSignal管理
      renderUser.ts   # createRenderUser, Mountコンポーネント
    tests/
      vdom.test.ts
      renderUser.test.ts
      exports.test.ts
examples/
  demo.tsx        # fetchMachine + themeMachine + langMachine の統合デモ
```

### 受け入れ基準
- `actions` 呼び出し時の引数型・`state` と `value` の対応関係が完全に型推論されること。
- `AbortSignal` の発火時に `User` の購読解除とDOMのクリーンアップが漏れなく実行されること。
- `packages/nase` は JSX/VDOM に依存せず、`packages/jsx` を追加した場合だけ JSX が有効になること。
