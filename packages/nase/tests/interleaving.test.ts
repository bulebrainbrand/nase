import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { attachSession, type AttachListener } from "../src/attach";
import { combine } from "../src/combine";
import { defineMachine, type Snapshot } from "../src/index";

const flush = async (): Promise<void> => {
  await new Promise<void>((resolve) => queueMicrotask(resolve));
  await new Promise<void>((resolve) => queueMicrotask(resolve));
};

type SingleValues = { idle: number };

const singleDefinition = defineMachine<SingleValues>()({
  initial: { state: "idle", value: 0 },
  states: {
    idle: {
      transitions: {
        set: (_curr, value: number): Snapshot<SingleValues> => ({
          state: "idle",
          value,
        }),
      },
    },
  },
});

type ShellSnapshot = { value: number };
type ShellPoint = "user" | "prepare" | "firstUpdate";
type ShellAction = "none" | "abort" | "throw" | "abortThenThrow";

describe("attachSession interleaving during attach", () => {
  const points: ShellPoint[] = ["user", "prepare", "firstUpdate"];
  const actions: ShellAction[] = ["none", "abort", "throw", "abortThenThrow"];

  for (const point of points) {
    for (const action of actions) {
      it(`keeps invariants for ${action} at ${point}`, () => {
        const external = new AbortController();
        const failure = new Error(`failure at ${point}`);
        const log: string[] = [];
        const registry = new Set<AttachListener<ShellSnapshot>>();
        let cleanupCount = 0;
        let releaseCount = 0;
        let updateCount = 0;
        const captured: { current: AttachListener<ShellSnapshot> | null } = { current: null };

        const act = (): void => {
          if (action === "abort" || action === "abortThenThrow") {
            external.abort();
          }
          if (action === "throw" || action === "abortThenThrow") {
            throw failure;
          }
        };

        let detach: (() => void) | null = null;
        let thrown: unknown = null;
        try {
          detach = attachSession(
            (_initial, signal) => {
              signal.addEventListener("abort", () => {
                cleanupCount += 1;
                log.push("cleanup");
              });
              if (point === "user") {
                act();
              }
              return () => {
                updateCount += 1;
                log.push("update");
                if (point === "firstUpdate") {
                  act();
                }
              };
            },
            external.signal,
            {
              initial: () => ({ value: 0 }),
              present: (snapshot) => snapshot,
              register: (listener) => {
                captured.current = listener;
                registry.add(listener);
                log.push("register");
              },
              prepare: () => {
                log.push("prepare");
                if (point === "prepare") {
                  act();
                }
                return { value: 1 };
              },
              release: (listener) => {
                releaseCount += 1;
                registry.delete(listener);
                log.push("release");
              },
            },
          );
        } catch (error) {
          thrown = error;
        }

        const closed = action !== "none";
        const registered = !(point === "user" && closed);
        const throws = action === "throw" || action === "abortThenThrow";

        expect(thrown).toBe(throws ? failure : null);
        expect(detach === null).toBe(throws);
        expect(cleanupCount).toBe(closed ? 1 : 0);
        expect(releaseCount).toBe(registered && closed ? 1 : 0);
        expect(registry.size).toBe(closed ? 0 : 1);
        expect(updateCount).toBe(point === "firstUpdate" || !closed ? 1 : 0);
        if (registered && closed) {
          expect(log.indexOf("release")).toBeLessThan(log.indexOf("cleanup"));
        }

        detach?.();
        detach?.();
        external.abort();

        expect(cleanupCount).toBe(1);
        expect(releaseCount).toBe(registered ? 1 : 0);
        expect(registry.size).toBe(0);
        expect(captured.current?.phase ?? "closed").toBe("closed");
      });
    }
  }
});

describe("attachSession interleaving during cleanup", () => {
  const triggers = ["detach", "abort"] as const;
  const cleanupActions = ["none", "detachAgain", "abortAgain", "reattach"] as const;

  for (const trigger of triggers) {
    for (const cleanupAction of cleanupActions) {
      it(`keeps invariants for ${cleanupAction} in cleanup after ${trigger}`, () => {
        const external = new AbortController();
        const log: string[] = [];
        const registry = new Set<AttachListener<ShellSnapshot>>();
        let cleanupCount = 0;
        let secondCleanupCount = 0;
        let secondUpdateCount = 0;
        let releaseCount = 0;
        const detachSecond: { current: (() => void) | null } = { current: null };

        const hooks = {
          initial: () => ({ value: 0 }),
          present: (snapshot: ShellSnapshot) => snapshot,
          register: (listener: AttachListener<ShellSnapshot>) => {
            registry.add(listener);
          },
          prepare: () => ({ value: 1 }),
          release: (listener: AttachListener<ShellSnapshot>) => {
            releaseCount += 1;
            registry.delete(listener);
            log.push("release");
          },
        };

        const detach = attachSession(
          (_initial, signal) => {
            signal.addEventListener("abort", () => {
              cleanupCount += 1;
              log.push("cleanup");
              if (cleanupAction === "detachAgain") {
                detach();
              }
              if (cleanupAction === "abortAgain") {
                external.abort();
              }
              if (cleanupAction === "reattach") {
                detachSecond.current = attachSession(
                  (_secondInitial, secondSignal) => {
                    secondSignal.addEventListener("abort", () => {
                      secondCleanupCount += 1;
                    });
                    return () => {
                      secondUpdateCount += 1;
                    };
                  },
                  undefined,
                  hooks,
                );
              }
            });
            return () => {};
          },
          external.signal,
          hooks,
        );

        if (trigger === "detach") {
          detach();
        } else {
          external.abort();
        }

        expect(cleanupCount).toBe(1);
        expect(releaseCount).toBe(1);
        expect(log.indexOf("release")).toBeLessThan(log.indexOf("cleanup"));
        expect(registry.size).toBe(cleanupAction === "reattach" ? 1 : 0);
        expect(secondUpdateCount).toBe(cleanupAction === "reattach" ? 1 : 0);
        expect(secondCleanupCount).toBe(0);

        detach();
        external.abort();
        expect(cleanupCount).toBe(1);
        expect(releaseCount).toBe(1);
        expect(registry.size).toBe(cleanupAction === "reattach" ? 1 : 0);

        detachSecond.current?.();
        expect(secondCleanupCount).toBe(cleanupAction === "reattach" ? 1 : 0);
        expect(releaseCount).toBe(cleanupAction === "reattach" ? 2 : 1);
        expect(registry.size).toBe(0);
      });
    }
  }
});

type NotifyAction =
  | "none"
  | "detachSelf"
  | "detachOther"
  | "abortSelf"
  | "dispatch"
  | "attachNew"
  | "throw";

describe("machine notify interleaving", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const actors = [0, 1] as const;
  const actions: NotifyAction[] = [
    "none",
    "detachSelf",
    "detachOther",
    "abortSelf",
    "dispatch",
    "attachNew",
    "throw",
  ];

  for (const actor of actors) {
    for (const action of actions) {
      if (actor === 1 && action === "none") {
        continue;
      }
      it(`keeps invariants when listener ${actor} does ${action} during notify`, () => {
        const machine = singleDefinition.spawn();
        const failure = new Error("notify failure");
        const violations: string[] = [];
        type Record = { values: number[]; cleanupCount: number };
        const records: Record[] = [
          { values: [], cleanupCount: 0 },
          { values: [], cleanupCount: 0 },
        ];
        const externals = [new AbortController(), new AbortController()];
        const detaches: (() => void)[] = [];
        const third: { current: Record | null } = { current: null };
        const detachThird: { current: (() => void) | null } = { current: null };
        let acted = false;

        const attachRecord = (
          record: Record,
          index: number,
          external: AbortController | undefined,
        ): (() => void) =>
          machine.attach((_initial, signal) => {
            signal.addEventListener("abort", () => {
              record.cleanupCount += 1;
            });
            return (snapshot) => {
              if (record.cleanupCount > 0) {
                violations.push(`listener ${index} updated after cleanup`);
              }
              record.values.push(snapshot.value);
              if (snapshot.value === 1 && index === actor && !acted) {
                acted = true;
                if (action === "detachSelf") {
                  detaches[actor]();
                }
                if (action === "detachOther") {
                  detaches[1 - actor]();
                }
                if (action === "abortSelf") {
                  externals[actor].abort();
                }
                if (action === "dispatch") {
                  machine.actions.idle.set(2);
                }
                if (action === "attachNew") {
                  third.current = { values: [], cleanupCount: 0 };
                  detachThird.current = attachRecord(third.current, 2, undefined);
                }
                if (action === "throw") {
                  throw failure;
                }
              }
            };
          }, external?.signal);

        detaches.push(attachRecord(records[0], 0, externals[0]));
        detaches.push(attachRecord(records[1], 1, externals[1]));
        records[0].values.length = 0;
        records[1].values.length = 0;

        const scheduled: (() => void)[] = [];
        const errors: unknown[] = [];
        vi.stubGlobal("queueMicrotask", (callback: () => void) => {
          scheduled.push(callback);
        });
        const drain = (): void => {
          let guard = 0;
          while (scheduled.length > 0 && guard < 20) {
            guard += 1;
            const callback = scheduled.shift();
            try {
              callback?.();
            } catch (error) {
              errors.push(error);
            }
          }
          expect(scheduled.length).toBe(0);
        };

        try {
          machine.actions.idle.set(1);
          drain();

          expect(errors).toEqual(action === "throw" ? [failure] : []);
          expect(violations).toEqual([]);
          const actorRecord = records[actor];
          const otherRecord = records[1 - actor];
          expect(actorRecord.values).toEqual(action === "dispatch" ? [1, 2] : [1]);
          expect(actorRecord.cleanupCount).toBe(
            action === "detachSelf" || action === "abortSelf" ? 1 : 0,
          );
          expect(otherRecord.cleanupCount).toBe(action === "detachOther" ? 1 : 0);
          const otherMissesTurn = actor === 0 && (action === "detachOther" || action === "throw");
          const expectedOther = otherMissesTurn
            ? []
            : action === "dispatch"
              ? actor === 0
                ? [2]
                : [1, 2]
              : [1];
          expect(otherRecord.values).toEqual(expectedOther);
          if (action === "attachNew") {
            expect(third.current?.values).toEqual([1]);
          }

          const settled = records.map((record) => [...record.values]);
          const settledThird = third.current === null ? null : [...third.current.values];
          machine.actions.idle.set(9);
          drain();

          expect(errors).toEqual(action === "throw" ? [failure] : []);
          expect(violations).toEqual([]);
          records.forEach((record, index) => {
            const cleanedUp =
              index === actor
                ? action === "detachSelf" || action === "abortSelf"
                : action === "detachOther";
            expect(record.cleanupCount).toBe(cleanedUp ? 1 : 0);
            if (cleanedUp) {
              expect(record.values).toEqual(settled[index]);
            } else {
              expect(record.values.at(-1)).toBe(9);
            }
          });
          if (action === "attachNew") {
            expect(third.current?.values).toEqual([...(settledThird ?? []), 9]);
          }

          const finalValues = records.map((record) => [...record.values]);
          const finalThird = third.current === null ? null : [...third.current.values];
          detaches.forEach((detach) => detach());
          detachThird.current?.();
          machine.actions.idle.set(10);
          drain();

          expect(errors).toEqual(action === "throw" ? [failure] : []);
          expect(records.map((record) => record.cleanupCount)).toEqual([1, 1]);
          expect(records.map((record) => record.values)).toEqual(finalValues);
          if (action === "attachNew") {
            expect(third.current?.cleanupCount).toBe(1);
            expect(third.current?.values).toEqual(finalThird);
          }
          expect(violations).toEqual([]);
        } finally {
          vi.unstubAllGlobals();
        }
      });
    }
  }
});

type CombinePoint = "outerUser" | "sourceUser" | "sourceFirstUpdate" | "outerFirstUpdate";
type CombineAction = "none" | "abort" | "throw" | "reattach";

function createCombineHarness(
  point: CombinePoint | "outerCleanup" | "sourceCleanup",
  action: CombineAction | "dispatch",
) {
  const failure = new Error(`failure at ${point}`);
  const external = new AbortController();
  const violations: string[] = [];
  let outerCleanupCount = 0;
  let outerUpdateCount = 0;
  let outerLastValue: number | null = null;
  let innerCleanupCount = 0;
  let innerUpdateCount = 0;
  let innerLastValue: number | null = null;
  let detachInner: (() => void) | null = null;
  let reattachError: unknown = null;
  let injected = false;

  const combinedRef: { current: ReturnType<typeof createCombined> | null } = { current: null };

  const attachInner = (): void => {
    const combined = combinedRef.current;
    if (combined === null) {
      throw new Error("combined machine is not ready");
    }
    try {
      detachInner = combined.attach((_initial, signal) => {
        signal.addEventListener("abort", () => {
          innerCleanupCount += 1;
        });
        return (snapshot) => {
          innerUpdateCount += 1;
          innerLastValue = snapshot.value.first;
        };
      });
    } catch (error) {
      reattachError = error;
    }
  };

  const act = (): void => {
    if (injected || action === "none") {
      return;
    }
    injected = true;
    if (action === "abort") {
      external.abort();
    }
    if (action === "throw") {
      throw failure;
    }
    if (action === "reattach") {
      attachInner();
    }
    if (action === "dispatch") {
      sources[0].dispatch(7);
    }
  };

  const createSource = (injectable: boolean) => {
    const real = singleDefinition.spawn();
    let active = 0;
    let attachCalls = 0;
    let cleanupCount = 0;
    const machine: typeof real = {
      actions: real.actions,
      getSnapshot: () => real.getSnapshot(),
      attach: (user, signal) => {
        attachCalls += 1;
        active += 1;
        let decremented = false;
        const decrement = (): void => {
          if (!decremented) {
            decremented = true;
            active -= 1;
          }
        };
        signal?.addEventListener("abort", decrement, { once: true });
        const detach = real.attach((initial, sessionSignal) => {
          sessionSignal.addEventListener("abort", () => {
            cleanupCount += 1;
            if (injectable && point === "sourceCleanup") {
              act();
            }
          });
          if (injectable && point === "sourceUser") {
            act();
          }
          const update = user(initial, sessionSignal);
          let first = true;
          return (snapshot) => {
            if (injectable && point === "sourceFirstUpdate" && first) {
              first = false;
              act();
            }
            update(snapshot);
          };
        }, signal);
        if (signal?.aborted) {
          decrement();
        }
        return detach;
      },
    };
    return {
      machine,
      dispatch: (value: number) => real.actions.idle.set(value),
      active: () => active,
      attachCalls: () => attachCalls,
      cleanupCount: () => cleanupCount,
    };
  };

  const sources = [createSource(true), createSource(false)];

  const createCombined = () => combine({ first: sources[0].machine, second: sources[1].machine });
  const combined = createCombined();
  combinedRef.current = combined;

  const attachOuter = (): (() => void) =>
    combined.attach((_initial, signal) => {
      signal.addEventListener("abort", () => {
        outerCleanupCount += 1;
        if (point === "outerCleanup") {
          act();
        }
      });
      if (point === "outerUser") {
        act();
      }
      let first = true;
      return (snapshot) => {
        if (outerCleanupCount > 0) {
          violations.push("outer updated after cleanup");
        }
        outerUpdateCount += 1;
        outerLastValue = snapshot.value.first;
        if (point === "outerFirstUpdate" && first) {
          first = false;
          act();
        }
      };
    }, external.signal);

  return {
    failure,
    external,
    violations,
    sources,
    combined,
    attachOuter,
    activeTotal: () => sources[0].active() + sources[1].active(),
    outerCleanupCount: () => outerCleanupCount,
    outerUpdateCount: () => outerUpdateCount,
    outerLastValue: () => outerLastValue,
    innerCleanupCount: () => innerCleanupCount,
    innerUpdateCount: () => innerUpdateCount,
    innerLastValue: () => innerLastValue,
    detachInner: () => detachInner?.(),
    hasInner: () => detachInner !== null,
    reattachError: () => reattachError,
  };
}

describe("combine interleaving during attach", () => {
  const points: CombinePoint[] = [
    "outerUser",
    "sourceUser",
    "sourceFirstUpdate",
    "outerFirstUpdate",
  ];
  const actions: CombineAction[] = ["abort", "throw", "reattach"];

  it("keeps invariants with no injected action", async () => {
    const harness = createCombineHarness("outerUser", "none");
    const detach = harness.attachOuter();
    expect(harness.activeTotal()).toBe(2);
    expect(harness.outerUpdateCount()).toBe(1);
    harness.sources[0].dispatch(5);
    await flush();
    expect(harness.outerLastValue()).toBe(5);
    detach();
    expect(harness.activeTotal()).toBe(0);
    expect(harness.outerCleanupCount()).toBe(1);
    expect(harness.sources.map((source) => source.cleanupCount())).toEqual(
      harness.sources.map((source) => source.attachCalls()),
    );
    expect(harness.violations).toEqual([]);
  });

  for (const point of points) {
    for (const action of actions) {
      it(`keeps invariants for ${action} at ${point}`, async () => {
        const harness = createCombineHarness(point, action);
        let detach: (() => void) | null = null;
        let thrown: unknown = null;
        try {
          detach = harness.attachOuter();
        } catch (error) {
          thrown = error;
        }

        const reentrantRejected =
          action === "reattach" && (point === "sourceUser" || point === "sourceFirstUpdate");
        const outerAttached = action === "reattach";
        const innerAttached = action === "reattach" && !reentrantRejected;

        expect(thrown).toBe(action === "throw" ? harness.failure : null);
        expect(detach === null).toBe(action === "throw");
        expect(harness.violations).toEqual([]);
        expect(harness.outerCleanupCount()).toBe(outerAttached ? 0 : 1);
        expect(harness.outerUpdateCount()).toBe(
          outerAttached || point === "outerFirstUpdate" ? 1 : 0,
        );
        expect(harness.activeTotal()).toBe(outerAttached ? 2 : 0);
        expect(harness.hasInner()).toBe(innerAttached);
        expect(harness.innerUpdateCount()).toBe(innerAttached ? 1 : 0);
        if (reentrantRejected) {
          const reattachError = harness.reattachError();
          expect(reattachError).toBeInstanceOf(Error);
          expect(reattachError instanceof Error ? reattachError.message : null).toBe(
            "combine: reentrant attach during source subscription",
          );
        } else {
          expect(harness.reattachError()).toBeNull();
        }

        if (outerAttached && detach !== null) {
          harness.sources[0].dispatch(5);
          await flush();
          expect(harness.outerLastValue()).toBe(5);
          if (innerAttached) {
            expect(harness.innerLastValue()).toBe(5);
          }
          detach();
          harness.detachInner();
          expect(harness.activeTotal()).toBe(0);
          expect(harness.outerCleanupCount()).toBe(1);
          expect(harness.innerCleanupCount()).toBe(innerAttached ? 1 : 0);
        } else {
          detach?.();
          let retryCleanupCount = 0;
          let retryLastValue: number | null = null;
          const retryDetach = harness.combined.attach((_initial, signal) => {
            signal.addEventListener("abort", () => {
              retryCleanupCount += 1;
            });
            return (snapshot) => {
              retryLastValue = snapshot.value.first;
            };
          });
          expect(harness.activeTotal()).toBe(2);
          harness.sources[0].dispatch(6);
          await flush();
          expect(retryLastValue).toBe(6);
          expect(harness.outerUpdateCount()).toBe(point === "outerFirstUpdate" ? 1 : 0);
          retryDetach();
          expect(retryCleanupCount).toBe(1);
          expect(harness.activeTotal()).toBe(0);
        }

        expect(harness.sources.map((source) => source.cleanupCount())).toEqual(
          harness.sources.map((source) => source.attachCalls()),
        );
        expect(harness.violations).toEqual([]);
      });
    }
  }
});

describe("combine interleaving during cleanup", () => {
  const triggers = ["detach", "abort"] as const;
  const outerCleanupActions = ["none", "reattach", "dispatch"] as const;

  for (const trigger of triggers) {
    for (const cleanupAction of outerCleanupActions) {
      it(`keeps invariants for ${cleanupAction} in outer cleanup after ${trigger}`, async () => {
        const harness = createCombineHarness("outerCleanup", cleanupAction);
        const detach = harness.attachOuter();
        expect(harness.activeTotal()).toBe(2);
        expect(harness.outerUpdateCount()).toBe(1);

        if (trigger === "detach") {
          detach();
        } else {
          harness.external.abort();
        }
        await flush();

        expect(harness.outerCleanupCount()).toBe(1);
        expect(harness.outerUpdateCount()).toBe(1);
        expect(harness.activeTotal()).toBe(cleanupAction === "reattach" ? 2 : 0);
        expect(harness.hasInner()).toBe(cleanupAction === "reattach");
        expect(harness.innerUpdateCount()).toBe(cleanupAction === "reattach" ? 1 : 0);

        harness.sources[0].dispatch(8);
        await flush();
        expect(harness.outerUpdateCount()).toBe(1);
        if (cleanupAction === "reattach") {
          expect(harness.innerLastValue()).toBe(8);
        }

        detach();
        harness.detachInner();
        expect(harness.outerCleanupCount()).toBe(1);
        expect(harness.innerCleanupCount()).toBe(cleanupAction === "reattach" ? 1 : 0);
        expect(harness.activeTotal()).toBe(0);
        expect(harness.sources.map((source) => source.cleanupCount())).toEqual(
          harness.sources.map((source) => source.attachCalls()),
        );
        expect(harness.violations).toEqual([]);
      });
    }

    it(`keeps invariants for reattach in source cleanup after ${trigger}`, async () => {
      const harness = createCombineHarness("sourceCleanup", "reattach");
      const detach = harness.attachOuter();
      expect(harness.activeTotal()).toBe(2);

      if (trigger === "detach") {
        detach();
      } else {
        harness.external.abort();
      }
      await flush();

      expect(harness.outerCleanupCount()).toBe(1);
      expect(harness.hasInner()).toBe(true);
      expect(harness.innerUpdateCount()).toBe(1);
      expect(harness.activeTotal()).toBe(2);

      harness.sources[0].dispatch(9);
      await flush();
      expect(harness.innerLastValue()).toBe(9);
      expect(harness.outerUpdateCount()).toBe(1);

      harness.detachInner();
      expect(harness.innerCleanupCount()).toBe(1);
      expect(harness.activeTotal()).toBe(0);
      expect(harness.sources.map((source) => source.cleanupCount())).toEqual(
        harness.sources.map((source) => source.attachCalls()),
      );
      expect(harness.violations).toEqual([]);
    });
  }
});
