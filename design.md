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
type BaseSnapshot<ValueByState extends Record<string, unknown>> = {
  [S in keyof ValueByState & string]: ValueByState[S] extends void
    ? { readonly state: S; readonly value?: ValueByState[S] }
    : { readonly state: S; readonly value: ValueByState[S] };
}[keyof ValueByState & string];

// Extra は state に直交する machine 全体のメタデータ（全stateで同じ型）
export type Snapshot<
  ValueByState extends Record<string, unknown>,
  Extra extends object = {}
> = keyof Extra extends never
  ? BaseSnapshot<ValueByState>
  : BaseSnapshot<ValueByState> & Extra;

export type SnapshotFor<
  ValueByState extends Record<string, unknown>,
  S extends keyof ValueByState & string,
  Extra extends object = {}
> = Extract<Snapshot<ValueByState, Extra>, { state: S }>;

// state S のときだけ呼べるtransition。curr はそのstateのsnapshotに絞られる
export type StateTransitions<
  ValueByState extends Record<string, unknown>,
  S extends keyof ValueByState & string,
  Extra extends object = {}
> = Record<
  string,
  (
    curr: SnapshotFor<ValueByState, S, Extra>,
    ...args: any[]
  ) => Snapshot<ValueByState, Extra>
>;

// state S の不変条件assert。型では表現できない制約を書き、違反したらthrowする
export type AssertFn<
  ValueByState extends Record<string, unknown>,
  S extends keyof ValueByState & string,
  Extra extends object = {}
> = (snapshot: SnapshotFor<ValueByState, S, Extra>) => void;

export interface StateDefinition<
  ValueByState extends Record<string, unknown>,
  S extends keyof ValueByState & string,
  Extra extends object = {},
  T extends StateTransitions<ValueByState, S, Extra> = StateTransitions<
    ValueByState,
    S,
    Extra
  >
> {
  assert?: AssertFn<ValueByState, S, Extra>;
  transitions: T;
}

// 全state必須。statesのキーがstate台帳になり、definitionから全stateを列挙できる
export type StatesByState<
  ValueByState extends Record<string, unknown>,
  Extra extends object = {}
> = {
  [S in keyof ValueByState & string]: {
    assert?: AssertFn<ValueByState, S, Extra>;
    transitions: StateTransitions<ValueByState, S, Extra>;
  };
};

export type ActionsFrom<T extends Record<string, (...args: any[]) => any>> = {
  [K in keyof T]: T[K] extends (curr: any, ...args: infer A) => any
    ? (...args: A) => void
    : never;
};

export type NoActions = Record<never, never>;

export type ActionsByState<
  ValueByState extends Record<string, unknown>,
  T extends StatesByState<ValueByState, Extra>,
  Extra extends object = {}
> = {
  [S in keyof ValueByState & string]: keyof T[S]["transitions"] extends never
    ? NoActions
    : ActionsFrom<T[S]["transitions"]>;
};

export type ActionsFor<S extends SnapshotLike, A> =
  S["state"] extends keyof A ? A[S["state"]] : A;

// Mount/User が受け取る snapshot + actions の判別union。
// snapshot の追加フィールド（Extra）は落とさない
export type SnapshotWithActions<S extends SnapshotLike, A> = S extends SnapshotLike
  ? S & { readonly actions: ActionsFor<S, A> }
  : never;

// User: Setupフェーズで初期化を行い、Updateフェーズのコールバックを返す
export type User<SnapshotType extends SnapshotLike, A> = (
  initial: SnapshotWithActions<SnapshotType, A>,
  signal: AbortSignal
) => (snapshot: SnapshotWithActions<SnapshotType, A>) => void;

export interface Machine<SnapshotType extends SnapshotLike, A> {
  readonly actions: A;
  getSnapshot(): SnapshotType;
  attach(user: User<SnapshotType, A>, signal?: AbortSignal): () => void;
}
```

### 2.2 Machineの仕様（`defineMachine` / `createMachine`）

`defineMachine` で設計図（ファクトリ）を定義し、`.spawn()` で実体を生成できるようにする（グローバルなシングルトンにも、動的な複数インスタンスにも対応するため）。

`.spawn(initial?)` に初期snapshotを渡すと、定義の `initial` を上書きして任意のstate・valueから開始できる（snapshotの復元や、生成直後に特定のstateへinputを注入する用途）。省略時は定義の `initial` から開始する。`createMachine(definition, initial?)` とカリー化形式 `createMachine<V>()(definition, initial?)` も同じく第二引数で初期snapshotを受け取る。

snapshotには `Extra` 型引数で追加フィールドを持たせられる（`defineMachine<V, Extra>()` / `createMachine<V, Extra>()`、省略時は追加なしで従来通り）。使い分けの基準は、**`value` は state に依存するドメイン状態**（stateごとに型が変わり、voidにもなる）、**`Extra` は state に直交する machine 全体のメタデータ**（全stateで同じ型で存在する。例: undo/redo の履歴 `past` / `future`、リビジョン番号）である。特定のstateでのみ意味を持つデータは `value` 側に置く。transition / assert の `curr`・遷移先・`spawn(initial)` はいずれも Extra 込みの snapshot で、Extra を欠いた snapshot は型エラーになる。`attach` で渡る snapshot（actions付き）にも Extra はそのまま残る。

definitionは `{ initial, states }` 形式で、`states` には全stateを必ず書く（終端stateは `transitions: {}` と明示する）。各stateには任意で `assert` を書ける。assertはそのstateの不変条件で、型では表現できない制約（例: `saved` の本文は空でない）を書き、違反したらthrowする。throwは「バグがある」という意味であり、遷移を許可するかどうかを決める条件分岐ではない。検査は開発入口のstrictモードでのみ行い（2.3節参照）、遷移先stateのassertをcommit前に実行する。違反した遷移は成立せず現在のstateが維持され、例外はaction呼び出し側へ伝播する。同state内のvalue変更でも検査する。`spawn()` / `spawn(initial)` の初期snapshotも同様に検査し、違反していればspawn自体がthrowする。

```ts
const doc = defineMachine<DocValues>()({
  initial: { state: "editing", value: { text: "" } },
  states: {
    editing: {
      transitions: {
        save: (curr) => ({ state: "saved", value: curr.value }),
      },
    },
    saved: {
      assert: (snapshot) => {
        if (snapshot.value.text.length === 0) {
          throw new Error("saved text must not be empty");
        }
      },
      transitions: {},
    },
  },
});
```

```ts
export interface MachineDefinition<
  ValueByState extends Record<string, unknown>,
  T extends StatesByState<ValueByState, Extra>,
  Extra extends object = {}
> {
  initial: Snapshot<ValueByState, Extra>;
  states: T;
}
```

#### 動作仕様
1. **初期化**: `spawn()` 呼び出し時、内部に `current = definition.initial` と `listeners = new Set()` を保持する。
2. **`attach(user, externalSignal?)`**:
   - 内部用の `AbortController` を作成する。`externalSignal` が渡された場合は連動してabortするようにする（既にabort済みなら即座にno-opの解除関数を返す）。
   - `user({ ...current, actions: actionsByState[current.state] }, controller.signal)` を1回だけ呼び出し、`onUpdate` コールバックを受け取る。`actions` は現在のstateに対応するものだけが渡される。
   - **初回自動呼び出し**: 受け取った `onUpdate` を現在の `{ state, value, actions }` で即座に1回実行する。
   - `listeners` に `onUpdate` を登録する。
   - `controller.signal` の `abort` イベント、または返却された解除関数 `detach()` が呼ばれたら `listeners` から削除し、`controller.abort()` を実行する。
3. **`actions` の実行とバッチ通知（Glitch防止）**:
   - `actions[state].foo(...args)` が呼ばれると、`const next = states[state].transitions.foo(current, ...args)` を同期実行し、strictモードでは遷移先stateのassertを検査してから `current` を更新する。transitionは定義されたstateからのみ実行され、現在のstateが異なる場合はno-opになる（開発入口の strict モードでは throw する。2.3節参照）。
   - snapshot全体（`state` / `value` / Extra の各フィールド）が前回と同一（各フィールドが `Object.is` で一致）な場合は通知をスキップする（ガードで弾かれた場合など）。Extraだけが変わる遷移でも通知する。
   - リスナーへの通知は `queueMicrotask` でマイクロタスク単位にバッチ化し、1回の同期的な連続更新（複数Machineの連鎖など）でリスナーが中途半端な状態で複数回発火するのを防ぐ。

### 2.3 development / production 二入口

core パッケージ `nase` は、通常入口（production）と開発入口（development）の2つの入口を持つ。利用側の import はどちらでも完全に同じで、モジュール解決の段階でどちらが選ばれるかが変わるだけである。

```ts
import { defineMachine } from "nase";
```

- `package.json` の `exports` で、`development` 条件が有効なときは開発入口（`index.dev`）、それ以外は通常入口（`index`）に解決される。Vite は dev サーバーで `development`、build で `production` 条件を有効にするため、利用側の設定なしに切り替わる。Node 単体では `node --conditions=development` で開発入口になる。条件が不明な環境では通常入口に落ちる。
- 型は両入口で共通の宣言を指すため、型の見え方は変わらない。
- 開発入口は strict モードで動く。現在の state と異なる state の action を呼ぶと、action 名・現在の state・期待する state を含むエラーで throw する（例: `action "save" called in state "saved", expected "editing"`）。通常入口（production）では従来通り黙って無視する。wrong-state 呼び出しは競合（連打、非同期完了の遅延など）でも起こり得るため、本番で落とさず開発時にだけバグとして表面化させる。state の不変条件 assert（2.2節参照）の検査もこの strict モードでのみ行い、通常入口では assert を呼ばない。assert違反は遷移を書いた側のバグであり、wrong-state呼び出しと同じく本番で落とさず開発時にだけ表面化させる。
- 本番でも開発入口と同じ厳しさで動かしたい場合は、`nase/dev` と明示的に import する逃げ道を用意する。ただし明示 import が効くのはその import 自体だけで、`@nase/revision` や `@nase/adapter-hono` のように内部で `nase` から machine を作るパッケージには伝播しない。strict かどうかを決めるのは core の `defineMachine` だけであり、`development` 条件は依存グラフ全体に効くため、通常の開発（Vite dev サーバー）では全パッケージが開発入口に解決されて strict になり、本番ビルドでは全パッケージが通常入口になる。このため各パッケージに開発入口を用意する必要はない。
- 条件に依らず全体を strict にしたい場合は、`@nase/vite-plugin/production-strict` を使う。これは `nase` への import を `nase/dev` へ差し替える alias を設定するだけの Vite プラグインで、アプリ側の import と各パッケージ内部の import の両方に効く。dev サーバーの依存 prebundle 内でも alias が効くことを確認済みのため、serve / build の両方で有効にする（通常の開発では `development` 条件で既に strict なので実質 no-op）。SSR ビルドでは依存が external 化されて内部 import が alias を通らないため、プラグインは `ssr.noExternal` で `nase` と `@nase/*` をバンドル対象にもする。Vite 以外では各バンドラの alias 設定で同じ差し替えを行う。プラグイン有効時は alias が `nase` を `nase/dev` に寄せるため、明示 import と併用しても core は1コピーに収まる。2コピーになるのはプラグインなしで `nase` と `nase/dev` の両方を import した場合である。

---

## 3. 複数Machine間の協調パターン

### 3.1 ブリッジUser（イベント連携）
Machine Aの遷移に応じてMachine Bを動かしたい場合は、Machine Aに繋ぐ `User` のクロージャ内でMachine Bの `actions` を呼ぶ。コア機能への追加実装は不要。

### 3.2 `combine`（並行合成）
複数のMachineを直交したまま1つのMachineとして扱う並行合成（parallel composition）。合成Machineのstateは各Machineのstateの直積で、遷移は各Machineが独立に起こす。合成側に遷移規則はない。

```ts
const app = combine({ doc: docMachine, view: viewMachine });
// snapshot.doc は docMachine の snapshot（Extra含む）＋現在のactions
// snapshot.doc.past.length / snapshot.doc.actions.undo のように書ける
// snapshot.state は { doc, view }、snapshot.value も同様のレコード
// app.actions.doc は docMachine の state別actions
```
- キーは任意個数。空の `combine({})` は単位元として動く。`state` / `value` / `actions` は合成snapshotの予約キーで、型で弾く。
- 内部で各ソースに軽量な `User` を `attach` し、いずれかが更新されたらmicrotaskでバッチして自身の `listeners` へ1回だけ通知する。Extraだけの変更でも通知する。
- 誰も `attach` されていない間はソースMachineへの購読を持たず、最後のdetachで解放する。
- 合成Machine同士も合成できる（結合的）。

### 3.3 `<Mount>`（UIツリー内への別Machineの埋め込み）
ページ全体を描画する `articleMachine` と直交するグローバル状態（例：`langMachine` の `'js' | 'ts'` 切替）を、バケツリレーなしでJSX内の任意の位置に差し込む仕組み。

- Machineコアの拡張は不要。
- JSXレンダラーがDOMノードのマウント／アンマウント時に `AbortController` を管理し、対象Machineへ `user` を `attach` / `abort` するだけ。

### 3.4 状態スコープヘルパー `when`
「ある状態にいる間だけ生きる処理」を `attach` の上に宣言するヘルパー。Machineコアの変更は不要。

```ts
const detach = fetchMachine.attach(
  when('pending', async (value, actions, signal) => {
    try {
      const res = await fetch(value.url, { signal });
      actions.succeed(await res.json());
    } catch (err) {
      actions.fail(err as Error);
    }
  }),
  externalSignal? // 省略可
);
```

- `when(state, handler)` は `User` を返すため、既存の `attach(user, signal?)` にそのまま渡せる。
- 対象の `state` に入るとハンドラを実行し、その状態を抜けると実行ごとの `signal` を `abort` する。
- 同じ `state` のまま `value` が変わった場合も、古い `signal` を `abort` して新しい `value` で再実行する（`Object.is` 比較）。
- ハンドラに渡す `actions` はその実行専用のガード付きで、`signal.aborted` のときは no-op になる。これにより、古い実行の結果が再進入後・再実行後の新しい状態に作用するのを防ぐ。
- 通知はマイクロタスク単位でバッチされるため、同一マイクロタスク内の状態往復（例: `pending` → `idle` → 同じvalueの `pending`）は観測されず、再起動しない。
- ハンドラが返す Promise は待たず、エラー処理はハンドラ側の `try/catch` に任せる。
- `const` 型パラメータで `state` をリテラルとして推論し、`attach` の文脈型から machine の snapshot / actions 型を取り込むことで、`value` と `actions` が state に応じて絞り込まれる。

複数ステートのいずれかにいる間だけ動く処理には `whenAny(states, handler)` を使う。

```ts
const detach = fetchMachine.attach(
  whenAny(['pending', 'failed'], (snapshot, signal) => {
    if (snapshot.state === 'pending') {
      snapshot.actions.succeed(/* ... */);
    } else {
      // snapshot.state は 'failed' に絞り込まれる
    }
  }),
);
```

- ハンドラは `(snapshot, signal)` を受け取り、`snapshot.state` の判別で `value` と `actions` が絞り込まれる。
- `states` 内の別の state へ遷移した場合（`value` が同じでも）は前の `signal` を abort して再実行する。同じ state・同じ `value` の再通知では再起動しない。
- 対象外の state へ抜けた場合・detach・外部 signal の abort で実行中の `signal` を abort する。

---

## 4. 自作JSX / VDOM レンダラー仕様（`packages/jsx`・opt-in）

JSX/VDOM はコアの `packages/nase` には含めず、opt-in の `packages/jsx`（`nase-jsx`）として分離する。`nase` は `nase-jsx` に依存しない。

UIコンポーネントは状態（Hooks）を持たないため、Fiberのような複雑なスケジューラは不要。シンプルな同期VDOM差分更新で実装する。

### 4.1 JSXランタイム
- `h(type, props, ...children)` および `Fragment` を提供する（`tsconfig.json` の `jsx: "react-jsx"` または `jsxFactory: "h"` に対応）。
- コンポーネント関数は `(props) => VNode` の純粋関数。
- 既知タグのpropsは要素型から導出して型付けする（対応表は手書きしない）。イベントは `HTMLElementEventMap` から `on${Capitalize<K>}` 形式で生成し（例: `onKeydown`）、引数の `currentTarget` はそのタグの要素型になる。`target` はバブリングで子要素になり得るため型付けしない。属性は要素の書き込み可能で `string | number | boolean` 値のプロパティを導出し、`false` / `null` は属性削除を表す。`class` / `style` / `dataset` / `key` / `children` とlifecycle（`onMount` / `onPatch` の `el` もタグの要素型）だけ手書きで、未知の属性・`data-*`・`aria-*`・カスタム要素は `Record<string, unknown>` フォールバックで通す。`h("input", { onInput })` の直接呼び出しにも同じ型が効く。型は `ElementProps<El>` としてexportし、routerの `LinkProps` もこれを再利用する。

### 4.2 VNodeとDOMライフサイクルフック
利用者によって`<Mount>` やサードパーティのCanvas/DOMライブラリ連携をコアに組み込めるようにするため、任意の要素（または専用プレースホルダー）がマウント／アンマウントフックを持てるようにする。

```ts
export interface LifecycleProps {
  onMount?: (el: HTMLElement, signal: AbortSignal) => void;
  onPatch?: (el: HTMLElement) => void;
}
```
- `mount(vnode, container)`: 実DOMを生成し、`onMount` があれば `AbortController` を生成して `onMount(el, ac.signal)` を呼ぶ。`ac` はDOMノードまたはVNodeに紐づけて保持する。
- `patch(prevVNode, nextVNode, parentEl)`:
  - タグ・コンポーネント種別が同じなら属性・イベント・テキスト・子要素を差分更新する（`key` 属性によるリスト差分対応を含む）。差分更新の後に `onPatch` があれば要素を渡して呼ぶ。`onUpdate` のような通常のDOMイベント名とは衝突させない。
  - 種別が変わった場合は旧ノードを `unmount` し、新ノードを `mount` する。
- `unmount(vnode)`: 紐づく `AbortController.abort()` を呼び出し、DOMから要素を削除する。

### 4.3 `createRenderUser` と `<Mount>` コンポーネント
レンダラーを `User` 規格に適合させるヘルパーを提供する。

```ts
// ルートマウント用ヘルパー
export function createRenderUser<SnapshotType extends SnapshotLike, A>(
  container: HTMLElement,
  Component: (props: SnapshotWithActions<SnapshotType, A>) => VNode
): User<SnapshotType, A> {
  return (_initial, signal) => {
    let prevVNode: VNode | null = null;

    signal.addEventListener('abort', () => {
      if (prevVNode) {
        unmount(prevVNode);
        prevVNode = null;
      }
    });

    return (snapshot) => {
      const nextVNode = Component(snapshot);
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

`<Mount>` / `<When>` / `<WhenAny>` は `onMount` を使って実装する。中身の渡し方は2形式ある：

- `render` prop（一段形式）: snapshotのたびに呼ばれる描画関数。単純な表示用。
- `children`（二段形式）: `User` と同じ `(initial, signal) => render関数` の形。外側関数は寿命の開始時に一度だけ呼ばれ、クロージャでローカルなMachineや購読を保持できる。`signal` は寿命の終了時にabortされる。

```tsx
<Mount machine={langMachine} render={({ state }) => <span>{state}</span>} />

<Mount machine={router}>
  {(initial, signal) => {
    const local = localDefinition.spawn();
    local.attach(localUser, signal);
    return (snapshot) => <View snapshot={snapshot} local={local} />;
  }}
</Mount>

<When machine={router} state="article">
  {(initial, signal) => {
    const site = createSite(signal);
    return (value) => site(value);
  }}
</When>
```

- `Mount` の外側関数はmount時に一度だけ呼ばれ、`signal` はunmount時にabortされる。
- `When` の外側関数は対象stateに入ったときに一度だけ呼ばれ、stateを離れるとabortされる。同じstateのままvalueが変わっても呼び直さない。`initial` は入場時点の `{ state, value, actions }`。
- `WhenAny` の外側関数は対象state集合に入ったときに一度だけ呼ばれ、集合内を移動しても呼び直さず、集合を出るとabortされる。
- router向けには `defineWhenTag(router)` があり、サイトごとの寿命を `When` の二段形式で作れる。

> **注意**: 親コンポーネントが再描画されても `<Mount>` の型と位置（または `key`）が同じであれば、`patch` 時に `onMount` を再実行せず既存の `User` インスタンスを維持すること。`render` は `onPatch` で最新の関数を受け取り、最後のsnapshotで即座に再描画する。`children` の外側関数は寿命が続く間は呼び直さない（作り直したい場合は `key` を変える）。`machine` propが変わった場合は旧signalをabortして旧Machineからdetachし、新しいMachineのinitialで外側関数を呼び直して現在のsnapshotを即座に描画する。

### 4.4 Honoアダプター（`packages/adapter-hono`・opt-in）

`@nase/adapter-hono` は Hono RPC の `hc` クライアントを、エンドポイントごとに spawn できる Machine のツリーへ変換する。利用者は transitions を書かない。

```ts
import { hc } from "hono/client";
import { defineHonoMachine } from "@nase/adapter-hono";

const api = defineHonoMachine(hc<App>("http://localhost", { fetch }));
const article = api.articles[":id"].$get.spawn({ param: { id: "1" }, signal });
api.articles.$post.spawn({ json: { title: "new" } });
api.health.$get.spawn();
```

- 型は `hc` クライアントの型ツリーを再帰変換して導出する。input・status・data はエンドポイント型から決まり、status と data の相関は `ClientResponse` の union を分配することで保たれる。対応表は保守しない。
- snapshot は `pending` / `success` / `error` / `cancelled` の4状態で、全状態が `input` と `attempt` を保持する。`success` は `{ status, data }`、`error` は `{ kind: "http", status, data }` または `{ kind: "network", cause }`。
- spawn した瞬間に fetch が走る（1リクエスト = 1 Machine）。cache / revalidation は持たない。actions は `pending` で `cancel`、それ以外で `retry`。遅延応答は遷移させない。
- `signal` は寿命の意味論で、abort すると `cancelled` へ遷移し、その後の `retry` では復活しない。base URL・fetch・headers は `hc` クライアント側の責務のまま。
- body の parse は content-type 判定で json / text のみ。204 / 205 と空 body は `data: undefined`。blob / formData / stream を返すエンドポイントは対象外。`$url` / `$path` / `$ws` は落とす。

### 4.5 Revision（`packages/revision`・opt-in）

`@nase/revision` は definition（`MachineFactory`）を undo / redo 付き definition へ変換する。戻り値も素の `MachineFactory` で、undo / redo は全 state の actions 内にある。履歴は snapshot の追加フィールド `past` / `future` で、canUndo は `snap.past.length` で読む。

```ts
import { defineRevisionMachineFrom } from "@nase/revision";

const revision = defineRevisionMachineFrom(docDefinition, { limit: 100 });
const machine = revision.spawn();
machine.actions.editing.input("a");
machine.actions.editing.undo();
```

- 線引きは「`value` は時間軸の上、`Extra` は時間軸の外」。履歴エントリは `{ state, value }` のみで、元の `Extra` は合成されるが undo / redo で巻き戻らない。`Extra` のみ変わる遷移は履歴に積まず、`future` も消さない。巻き戻したいもの（選択範囲など）は `value` 側に置く。
- coalesce はしない。履歴の粒度は利用者の遷移設計で決める。no-op（state が同一で value が参照同一（`Object.is`）。同じ内容の新オブジェクトを返す遷移は変化扱いで積まれる）は積まず、新規遷移で `future` を消す。`limit`（既定100、非負整数以外は定義時に throw。0 は履歴を積まない）を超えたら古いものから落とす。空の `past` への undo / 空の `future` への redo は no-op。
- 元の `Extra` に `past` / `future` がある場合（revision の二重適用を含む）は型で弾く。どの state にも `undo` / `redo` という名前の遷移があれば型で弾き、JS 利用・動的定義向けに定義時 throw も残す。spawn は履歴あり snapshot のみ受ける（保存した snapshot の復元は `spawn(saved)`。復元直後は渡された履歴をそのまま保持し、次の遷移 / undo / redo で `limit` に丸まる）。
- assert はそのまま持ち上げる。assert は `value` 側の不変条件を見る前提で、`Extra` と value の組み合わせを検査する assert は、undo で生まれる組み合わせに弾かれることがある。
- 入口は1つだけ。strict かどうかは core の `development` 条件で決まり、通常の開発では内部の `nase` import も開発入口に解決されて core と揃う。条件に依らず全体を strict にしたい場合は `@nase/vite-plugin/production-strict` を使う（2.3節参照）。`nase/dev` と明示的に import するだけでは revision 内部の再構築には伝播しない。
- 遷移の外部副作用は undo されない。undo で state に再入すると、観測された再入では `when` ハンドラは再実行される。ただし同一 microtask 内の往復は通知 batching で潰れ、handler は再起動しない。ドキュメント / editor 系 Machine 向きで、効果駆動の Machine には向かない。

### 4.6 Router（`packages/router`・opt-in）

`navigate` の遷移先は現在URL基準で相対解決する（`#section` / `?tab=2` / `""` / `add` / `../up` はブラウザのURL解決と同じ意味論。`/` 始まりは絶対pathとしてそのまま使う）。`matchRoute` と `sync` は絶対URLの照合・同期で、相対解決はしない。

pattern segment は canonical 化の後に percent decode する。static segment の値だけでなく param 名も decode したものが `params` のキーになる（`/:?` の param 名は `?`、`/:a%20b` の param 名は `a b`、`/:caf%C3%A9` の param 名は `café`）。型側の param 名は pattern 文字列からそのまま取るため、`%XX` を含む param 名では型のキーと実行時のキーがずれる。

route の優先順位は segment rank（static=2、必須param=1、optional param=0）の左からの辞書式比較で決まり、prefix が同点なら長い route が勝つ。root `/` は rank `[2]` として扱う。rank が完全同点の route 同士だけ、登録順が勝敗を決める。ここでいう登録順は `Object.keys(routes)` の順序である。通常の文字列名では定義順と一致するが、`"1"`、`"2"`、`"10"` のような整数風の route 名は JavaScript の own property 順序により数値の昇順で先に並び、オブジェクトリテラルに書いた順序とは一致しない。

---

## 5. リファレンス実装例（動作確認用サンプル）

実装AIは以下の3つのMachineが協調するサンプルアプリケーションを構築して動作検証を行うこと。

1. **`fetchMachine`（非同期データ取得）**
   - States: `idle` | `pending` | `success` | `failed`
   - Transitions: `idle.fetch(url)`, `pending.succeed(data)`, `pending.fail(error)`, `success.reset()`, `failed.reset()`
   - `userForFetch`: `pending` に遷移したタイミングで `fetch()` を実行。前回の通信が進行中であれば `AbortController` でキャンセルし、結果を `actions.succeed` / `actions.fail` に流す。
2. **`themeMachine`（生DOM操作 `userForDom` の例）**
   - States: `light` | `dark`
   - Transitions: `light.toggle()`, `dark.toggle()`
   - `userForDom`: JSXを使わず、`document.documentElement.dataset.theme = state` を直接書き換える。
3. **`langMachine`（JSX内の `<Mount>` の例）**
   - States: `js` | `ts`
   - Transitions: `js.setLang(lang)`, `js.toggle()`, `ts.setLang(lang)`, `ts.toggle()`
   - 記事ページを描画する `userForRender` の内部に `<Mount machine={langMachine} ... />` を配置し、親の再描画なしにコードブロックの表示言語が一斉に切り替わることを確認する。`Mount` の `render` は `{ state, value, actions }` を受け取り、`state` の分岐に応じて `actions` がそのstateのものだけに絞り込まれる。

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
- transitionは定義されたstateからのみ呼び出せ、`Mount` / `User` に渡る `actions` は現在の `state` に応じて型・実行時の両方で制限されること。
- `AbortSignal` の発火時に `User` の購読解除とDOMのクリーンアップが漏れなく実行されること。
- `packages/nase` は JSX/VDOM に依存せず、`packages/jsx` を追加した場合だけ JSX が有効になること。
