import { defineMachine } from "nase";
import type { Machine, Snapshot, SnapshotWithActions, User } from "nase";
import type { ClientResponse } from "hono/client";

export type SuccessStatus = 200 | 201 | 202 | 203 | 204 | 205 | 206 | 207 | 208 | 226;

type EndpointFn = (...args: any[]) => Promise<ClientResponse<any, any, any>>;

export type InputOf<F> = F extends (args: infer A, ...rest: any[]) => any ? NonNullable<A> : never;

type ResponseOf<F> = F extends (...args: any[]) => Promise<infer R> ? R : never;

type SuccessValue<R> =
  R extends ClientResponse<infer O, infer S, any>
    ? Extract<S, SuccessStatus> extends never
      ? never
      : {
          readonly status: Extract<S, SuccessStatus>;
          readonly data: S extends 204 | 205 ? undefined : O;
        }
    : never;

type HttpErrorValue<R> =
  R extends ClientResponse<infer O, infer S, any>
    ? Exclude<S, SuccessStatus> extends never
      ? never
      : { readonly kind: "http"; readonly status: Exclude<S, SuccessStatus>; readonly data: O }
    : never;

type Flatten<T> = { [K in keyof T]: T[K] };

export type EndpointValues<F> = {
  pending: { readonly input: InputOf<F>; readonly attempt: number };
  success: Flatten<
    { readonly input: InputOf<F>; readonly attempt: number } & SuccessValue<ResponseOf<F>>
  >;
  error: Flatten<
    { readonly input: InputOf<F>; readonly attempt: number } & (
      | HttpErrorValue<ResponseOf<F>>
      | { readonly kind: "network"; readonly cause: unknown }
    )
  >;
  cancelled: { readonly input: InputOf<F>; readonly attempt: number };
};

export type EndpointSnapshot<F> = Snapshot<EndpointValues<F>>;

export type EndpointActions = {
  pending: { cancel(this: void): void };
  success: { retry(this: void): void };
  error: { retry(this: void): void };
  cancelled: { retry(this: void): void };
};

export type EndpointMachine<F> = Machine<EndpointSnapshot<F>, EndpointActions>;

type HasRequiredKeys<T> = {
  [K in keyof T]-?: {} extends Pick<T, K> ? never : K;
}[keyof T] extends never
  ? false
  : true;

export type SpawnArgs<F> = InputOf<F> & { readonly signal?: AbortSignal };

export type SpawnFn<F> =
  HasRequiredKeys<InputOf<F>> extends true
    ? (args: SpawnArgs<F>) => EndpointMachine<F>
    : (args?: SpawnArgs<F>) => EndpointMachine<F>;

export type MachineClient<C> = {
  [K in keyof C as K extends "$url" | "$path" | "$ws" ? never : K]: K extends `$${string}`
    ? C[K] extends EndpointFn
      ? { readonly spawn: SpawnFn<C[K]> }
      : never
    : MachineClient<C[K]>;
};

type AnyInput = Record<string, unknown>;
type AnyValue = { input: AnyInput; attempt: number } & Record<string, unknown>;
type InternalValues = {
  pending: AnyValue;
  success: AnyValue;
  error: AnyValue;
  cancelled: AnyValue;
};

type AnyEndpointFn = (
  args: AnyInput,
  options: { init: { signal: AbortSignal } },
) => Promise<Response>;

const endpointDefinition = defineMachine<InternalValues>()({
  initial: { state: "pending", value: { input: {}, attempt: 0 } },
  states: {
    pending: {
      transitions: {
        cancel: (curr) => ({
          state: "cancelled",
          value: { input: curr.value.input, attempt: curr.value.attempt },
        }),
        resolve: (_curr, value: AnyValue) => ({ state: "success", value }),
        reject: (_curr, value: AnyValue) => ({ state: "error", value }),
      },
    },
    success: {
      transitions: {
        retry: (curr) => ({
          state: "pending",
          value: { input: curr.value.input, attempt: curr.value.attempt + 1 },
        }),
      },
    },
    error: {
      transitions: {
        retry: (curr) => ({
          state: "pending",
          value: { input: curr.value.input, attempt: curr.value.attempt + 1 },
        }),
      },
    },
    cancelled: {
      transitions: {
        retry: (curr) => ({
          state: "pending",
          value: { input: curr.value.input, attempt: curr.value.attempt + 1 },
        }),
      },
    },
  },
});

async function parseBody(res: Response): Promise<unknown> {
  if (res.status === 204 || res.status === 205) {
    return undefined;
  }
  const contentType = res.headers.get("content-type") ?? "";
  const text = await res.text();
  if (!contentType.includes("json")) {
    return text === "" ? undefined : text;
  }
  try {
    return JSON.parse(text);
  } catch (cause) {
    if (res.ok) {
      throw cause;
    }
    return text === "" ? undefined : text;
  }
}

function spawnEndpoint(
  fn: AnyEndpointFn,
  args: (AnyInput & { signal?: AbortSignal }) | undefined,
): Machine<Snapshot<InternalValues>, EndpointActions> {
  const { signal: externalSignal, ...input } = args ?? {};
  const machine = endpointDefinition.spawn(
    externalSignal?.aborted
      ? { state: "cancelled", value: { input, attempt: 0 } }
      : { state: "pending", value: { input, attempt: 0 } },
  );
  let currentController = new AbortController();

  const run = async (value: AnyValue): Promise<void> => {
    const controller = new AbortController();
    currentController = controller;
    try {
      const res = await fn(value.input, { init: { signal: controller.signal } });
      const data = await parseBody(res);
      if (controller.signal.aborted) {
        return;
      }
      if (res.ok) {
        machine.actions.pending.resolve({
          input: value.input,
          attempt: value.attempt,
          status: res.status,
          data,
        });
      } else {
        machine.actions.pending.reject({
          input: value.input,
          attempt: value.attempt,
          kind: "http",
          status: res.status,
          data,
        });
      }
    } catch (cause) {
      if (controller.signal.aborted) {
        return;
      }
      machine.actions.pending.reject({
        input: value.input,
        attempt: value.attempt,
        kind: "network",
        cause,
      });
    }
  };

  machine.attach(() => (snapshot) => {
    if (snapshot.state === "pending") {
      currentController.abort();
      void run(snapshot.value);
    } else if (snapshot.state === "cancelled") {
      currentController.abort();
    }
  });

  externalSignal?.addEventListener(
    "abort",
    () => {
      currentController.abort();
      if (machine.getSnapshot().state === "pending") {
        machine.actions.pending.cancel();
      }
    },
    { once: true },
  );

  const cancelFor = (attempt: number) => (): void => {
    const snapshot = machine.getSnapshot();
    if (snapshot.state !== "pending" || snapshot.value.attempt !== attempt) {
      return;
    }
    currentController.abort();
    machine.actions.pending.cancel();
  };

  const retryFor = (state: "success" | "error" | "cancelled", attempt: number) => (): void => {
    if (externalSignal?.aborted) {
      return;
    }
    const snapshot = machine.getSnapshot();
    if (snapshot.state !== state || snapshot.value.attempt !== attempt) {
      return;
    }
    machine.actions[snapshot.state].retry();
  };

  const actionsFor = (snapshot: Snapshot<InternalValues>) =>
    snapshot.state === "pending"
      ? { cancel: cancelFor(snapshot.value.attempt) }
      : { retry: retryFor(snapshot.state, snapshot.value.attempt) };

  const actions: EndpointActions = {
    get pending() {
      return { cancel: cancelFor(machine.getSnapshot().value.attempt) };
    },
    get success() {
      return { retry: retryFor("success", machine.getSnapshot().value.attempt) };
    },
    get error() {
      return { retry: retryFor("error", machine.getSnapshot().value.attempt) };
    },
    get cancelled() {
      return { retry: retryFor("cancelled", machine.getSnapshot().value.attempt) };
    },
  };

  const present = (
    snapshot: Snapshot<InternalValues>,
  ): SnapshotWithActions<Snapshot<InternalValues>, EndpointActions> =>
    ({ ...snapshot, actions: actionsFor(snapshot) }) as SnapshotWithActions<
      Snapshot<InternalValues>,
      EndpointActions
    >;

  return {
    actions,
    getSnapshot: () => machine.getSnapshot(),
    attach: (user: User<Snapshot<InternalValues>, EndpointActions>, signal?: AbortSignal) =>
      machine.attach((initial, attachSignal) => {
        const update = user(present(initial), attachSignal);
        return (snapshot) => update(present(snapshot));
      }, signal),
  };
}

function proxyClient(node: any): any {
  return new Proxy(
    {},
    {
      get(_target, key) {
        if (typeof key !== "string" || key === "then") {
          return undefined;
        }
        if (key.startsWith("$")) {
          if (key === "$url" || key === "$path" || key === "$ws") {
            return undefined;
          }
          const fn = node[key] as AnyEndpointFn;
          return { spawn: (args?: AnyInput & { signal?: AbortSignal }) => spawnEndpoint(fn, args) };
        }
        return proxyClient(node[key]);
      },
    },
  );
}

export function defineHonoMachine<C>(client: C): MachineClient<C> {
  return proxyClient(client) as MachineClient<C>;
}
