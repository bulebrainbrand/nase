import { describe, expect, it, vi } from "vite-plus/test";
import { defineMachine, type Snapshot, type SnapshotWithActions } from "../src/index";
import { when, whenAny } from "../src/when";

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

type Data = { title: string };
type Values = {
  idle: null;
  pending: { url: string };
  success: Data;
  failed: Error;
};

const fetchDefinition = defineMachine<Values>()({
  initial: { state: "idle", value: null },
  states: {
    idle: {
      transitions: {
        fetch: (_curr, url: string): Snapshot<Values> => ({
          state: "pending",
          value: { url },
        }),
      },
    },
    pending: {
      transitions: {
        succeed: (_curr, data: Data): Snapshot<Values> => ({ state: "success", value: data }),
        fail: (_curr, error: Error): Snapshot<Values> => ({ state: "failed", value: error }),
        reload: (_curr, url: string): Snapshot<Values> => ({
          state: "pending",
          value: { url },
        }),
      },
    },
    success: {
      transitions: {
        reset: (): Snapshot<Values> => ({ state: "idle", value: null }),
      },
    },
    failed: {
      transitions: {
        reset: (): Snapshot<Values> => ({ state: "idle", value: null }),
      },
    },
  },
});

describe("when", () => {
  it("runs the handler immediately when attached in the target state", () => {
    const machine = fetchDefinition.spawn();
    machine.actions.idle.fetch("/a");
    const seen: Array<{
      value: { url: string };
      actions: {
        succeed: (data: Data) => void;
        fail: (error: Error) => void;
        reload: (url: string) => void;
      };
      signal: AbortSignal;
    }> = [];

    const detach = machine.attach(
      when("pending", (value, actions, signal) => {
        seen.push({ value, actions, signal });
      }),
    );

    expect(seen).toHaveLength(1);
    expect(seen[0].value).toEqual({ url: "/a" });
    expect(Object.keys(seen[0].actions).sort()).toEqual(["fail", "reload", "succeed"]);
    expect(seen[0].actions).not.toBe(machine.actions.pending);
    expect(seen[0].signal.aborted).toBe(false);

    seen[0].actions.succeed({ title: "a" });
    expect(machine.getSnapshot()).toEqual({ state: "success", value: { title: "a" } });
    detach();
  });

  it("waits for the target state, then runs on entry", async () => {
    const machine = fetchDefinition.spawn();
    const handler = vi.fn();
    const detach = machine.attach(when("pending", handler));

    expect(handler).not.toHaveBeenCalled();

    machine.actions.idle.fetch("/a");
    expect(handler).not.toHaveBeenCalled();

    await flush();

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0]).toEqual({ url: "/a" });
    expect(Object.keys(handler.mock.calls[0][1]).sort()).toEqual(["fail", "reload", "succeed"]);
    expect(handler.mock.calls[0][2].aborted).toBe(false);
    detach();
  });

  it("aborts the run on leaving the state and blocks its stale actions afterwards", async () => {
    const machine = fetchDefinition.spawn();
    const runs: Array<{
      value: { url: string };
      actions: { succeed: (data: Data) => void; fail: (error: Error) => void };
      signal: AbortSignal;
    }> = [];

    machine.attach(
      when("pending", (value, actions, signal) => {
        runs.push({ value, actions, signal });
      }),
    );

    machine.actions.idle.fetch("/a");
    await flush();
    machine.actions.pending.succeed({ title: "a" });
    await flush();

    expect(runs[0].signal.aborted).toBe(true);

    machine.actions.success.reset();
    machine.actions.idle.fetch("/b");
    await flush();

    expect(runs).toHaveLength(2);
    expect(runs[1].value).toEqual({ url: "/b" });
    expect(runs[1].signal.aborted).toBe(false);

    runs[0].actions.fail(new Error("stale"));
    expect(machine.getSnapshot()).toEqual({ state: "pending", value: { url: "/b" } });

    runs[1].actions.succeed({ title: "b" });
    expect(machine.getSnapshot()).toEqual({ state: "success", value: { title: "b" } });
  });

  it("restarts when only the value changes in the same state", async () => {
    const machine = fetchDefinition.spawn();
    const values: string[] = [];
    const signals: AbortSignal[] = [];
    const actionsList: Array<{ succeed: (data: Data) => void; fail: (error: Error) => void }> = [];

    machine.attach(
      when("pending", (value, actions, signal) => {
        values.push(value.url);
        signals.push(signal);
        actionsList.push(actions);
      }),
    );

    machine.actions.idle.fetch("/a");
    await flush();
    machine.actions.pending.reload("/b");
    await flush();

    expect(values).toEqual(["/a", "/b"]);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    actionsList[0].fail(new Error("stale"));
    expect(machine.getSnapshot()).toEqual({ state: "pending", value: { url: "/b" } });

    actionsList[1].succeed({ title: "b" });
    expect(machine.getSnapshot()).toEqual({ state: "success", value: { title: "b" } });
  });

  it("keeps the active run when the same value is delivered again", () => {
    const machine = fetchDefinition.spawn();
    type Presented = SnapshotWithActions<Snapshot<Values>, typeof machine.actions>;
    const handler = vi.fn();
    const user = when<Snapshot<Values>, typeof machine.actions, "pending">("pending", handler);
    const base = new AbortController();
    const actions = { succeed: vi.fn(), fail: vi.fn(), reload: vi.fn() };
    const pending = { state: "pending", value: { url: "/a" }, actions } as Presented;
    const idle = { state: "idle", value: null } as Presented;
    const addAbortListener = vi.spyOn(base.signal, "addEventListener");
    const update = user(pending, base.signal);

    expect(addAbortListener).toHaveBeenCalledWith("abort", expect.any(Function), { once: true });

    update(pending);
    update(pending);
    expect(handler).toHaveBeenCalledTimes(1);
    const firstSignal = handler.mock.calls[0][2] as AbortSignal;
    expect(firstSignal.aborted).toBe(false);

    update(idle);
    expect(firstSignal.aborted).toBe(true);
    update(idle);
    update(pending);
    expect(handler).toHaveBeenCalledTimes(2);
    const secondSignal = handler.mock.calls[1][2] as AbortSignal;
    expect(secondSignal.aborted).toBe(false);

    base.abort();
    expect(secondSignal.aborted).toBe(true);
  });

  it("aborts the active run on detach and on external abort", async () => {
    const machine = fetchDefinition.spawn();
    const signals: AbortSignal[] = [];
    const detach = machine.attach(
      when("pending", (_value, _actions, signal) => {
        signals.push(signal);
      }),
    );

    machine.actions.idle.fetch("/a");
    await flush();
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    detach();
    expect(signals[0].aborted).toBe(true);

    const external = new AbortController();
    const externalSignals: AbortSignal[] = [];
    machine.attach(
      when("pending", (_value, _actions, signal) => {
        externalSignals.push(signal);
      }),
      external.signal,
    );

    expect(externalSignals).toHaveLength(1);
    expect(externalSignals[0].aborted).toBe(false);

    external.abort();
    expect(externalSignals[0].aborted).toBe(true);
  });

  it("keeps multiple state subscriptions independent", async () => {
    const machine = fetchDefinition.spawn();
    const firstSignals: AbortSignal[] = [];
    const secondSignals: AbortSignal[] = [];
    const detachFirst = machine.attach(
      when("pending", (_value, _actions, signal) => {
        firstSignals.push(signal);
      }),
    );
    const detachSecond = machine.attach(
      when("pending", (_value, _actions, signal) => {
        secondSignals.push(signal);
      }),
    );

    machine.actions.idle.fetch("/a");
    await flush();

    expect(firstSignals).toHaveLength(1);
    expect(secondSignals).toHaveLength(1);
    expect(firstSignals[0]).not.toBe(secondSignals[0]);
    expect(firstSignals[0].aborted).toBe(false);
    expect(secondSignals[0].aborted).toBe(false);

    detachFirst();
    expect(firstSignals[0].aborted).toBe(true);
    expect(secondSignals[0].aborted).toBe(false);

    detachSecond();
    expect(secondSignals[0].aborted).toBe(true);
  });

  it("prevents stale async results from acting on a newer run", async () => {
    const machine = fetchDefinition.spawn();
    const requests: Array<{
      url: string;
      resolve: (data: Data) => void;
      reject: (error: Error) => void;
      signal: AbortSignal;
    }> = [];

    machine.attach(
      when("pending", async (value, actions, signal) => {
        try {
          const data = await new Promise<Data>((resolve, reject) => {
            requests.push({ url: value.url, resolve, reject, signal });
          });
          actions.succeed(data);
        } catch (error) {
          actions.fail(error as Error);
        }
      }),
    );

    machine.actions.idle.fetch("/a");
    await flush();
    expect(requests.map((request) => request.url)).toEqual(["/a"]);

    machine.actions.pending.reload("/b");
    await flush();
    expect(requests.map((request) => request.url)).toEqual(["/a", "/b"]);
    expect(requests[0].signal.aborted).toBe(true);

    requests[0].resolve({ title: "a" });
    await flush();
    await flush();
    expect(machine.getSnapshot()).toEqual({ state: "pending", value: { url: "/b" } });

    requests[1].reject(new Error("b failed"));
    await flush();
    await flush();
    expect(machine.getSnapshot().state).toBe("failed");
  });
});

describe("whenAny", () => {
  it("runs when entering any matching state and restarts on state or value change", async () => {
    const machine = fetchDefinition.spawn();
    const seen: Array<{ state: string; value: unknown; signal: AbortSignal }> = [];

    machine.attach(
      whenAny(["pending", "failed"], (snapshot, signal) => {
        seen.push({ state: snapshot.state, value: snapshot.value, signal });
        if (snapshot.state === "pending") {
          snapshot.actions.fail(new Error("boom"));
        }
      }),
    );

    machine.actions.idle.fetch("/a");
    await flush();
    await flush();

    expect(seen).toHaveLength(2);
    expect(seen[0].state).toBe("pending");
    expect(seen[0].signal.aborted).toBe(true);
    expect(seen[1].state).toBe("failed");
    expect(seen[1].signal.aborted).toBe(false);
  });

  it("stops when leaving matching states and guards stale actions", async () => {
    const machine = fetchDefinition.spawn();
    const captured: { reset?: () => void } = {};
    const signals: AbortSignal[] = [];

    machine.attach(
      whenAny(["pending", "failed"], (snapshot, signal) => {
        signals.push(signal);
        if (snapshot.state === "pending") {
          snapshot.actions.fail(new Error("boom"));
        } else if (snapshot.state === "failed") {
          captured.reset = snapshot.actions.reset;
        }
      }),
    );

    machine.actions.idle.fetch("/a");
    await flush();
    await flush();
    expect(machine.getSnapshot().state).toBe("failed");
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    machine.actions.failed.reset();
    await flush();
    expect(machine.getSnapshot().state).toBe("idle");
    expect(signals[1].aborted).toBe(true);

    captured.reset?.();
    expect(machine.getSnapshot().state).toBe("idle");
  });

  it("keeps the active run when the same state and value are delivered again", () => {
    const machine = fetchDefinition.spawn();
    type Presented = SnapshotWithActions<Snapshot<Values>, typeof machine.actions>;
    const handler = vi.fn();
    const user = whenAny<Snapshot<Values>, typeof machine.actions, "pending" | "failed">(
      ["pending", "failed"],
      handler,
    );
    const base = new AbortController();
    const actions = { succeed: vi.fn(), fail: vi.fn(), reload: vi.fn(), reset: vi.fn() };
    const pending = { state: "pending", value: { url: "/a" }, actions } as Presented;
    const addAbortListener = vi.spyOn(base.signal, "addEventListener");
    const update = user(pending, base.signal);

    expect(addAbortListener).toHaveBeenCalledWith("abort", expect.any(Function), { once: true });

    update(pending);
    update(pending);
    expect(handler).toHaveBeenCalledTimes(1);
    const firstSignal = handler.mock.calls[0][1] as AbortSignal;
    expect(firstSignal.aborted).toBe(false);

    base.abort();
    expect(firstSignal.aborted).toBe(true);
  });

  it("restarts on state change between matching states even when the value is identical", async () => {
    type ToggleValues = { idle: null; a: null; b: null };
    const toggle = defineMachine<ToggleValues>()({
      initial: { state: "idle", value: null },
      states: {
        idle: {
          transitions: {
            start: (): Snapshot<ToggleValues> => ({ state: "a", value: null }),
          },
        },
        a: {
          transitions: {
            next: (): Snapshot<ToggleValues> => ({ state: "b", value: null }),
          },
        },
        b: {
          transitions: {
            stop: (): Snapshot<ToggleValues> => ({ state: "idle", value: null }),
          },
        },
      },
    }).spawn();
    const seen: Array<{ state: string; signal: AbortSignal }> = [];

    toggle.attach(
      whenAny(["a", "b"], (snapshot, signal) => {
        seen.push({ state: snapshot.state, signal });
      }),
    );

    toggle.actions.idle.start();
    await flush();
    expect(seen.map((run) => run.state)).toEqual(["a"]);

    toggle.actions.a.next();
    await flush();
    expect(seen.map((run) => run.state)).toEqual(["a", "b"]);
    expect(seen[0].signal.aborted).toBe(true);
    expect(seen[1].signal.aborted).toBe(false);

    toggle.actions.b.stop();
    await flush();
    expect(seen[1].signal.aborted).toBe(true);
  });

  it("restarts on re-entry when the same state and value repeat a previous run", async () => {
    const machine = fetchDefinition.spawn();
    const handler = vi.fn();
    machine.attach(whenAny(["pending", "failed"], handler));

    machine.actions.idle.fetch("/a");
    await flush();
    expect(handler).toHaveBeenCalledTimes(1);

    machine.actions.pending.succeed({ title: "a" });
    await flush();
    machine.actions.success.reset();
    await flush();

    machine.actions.idle.fetch("/a");
    await flush();
    expect(handler).toHaveBeenCalledTimes(2);
  });
});
