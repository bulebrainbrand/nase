import { describe, expect, it } from "vite-plus/test";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { hc } from "hono/client";
import { defineHonoMachine } from "../src/index";

function createApp() {
  const articles = new Map([
    ["1", { id: "1", title: "hello nase" }],
    ["2", { id: "2", title: "hono adapter" }],
  ]);
  return new Hono()
    .get("/", (c) => c.json({ root: true }, 200))
    .get("/health", (c) => c.text("ok"))
    .get(
      "/articles",
      validator("query", (value) => value as { q?: string }),
      (c) => {
        const q = c.req.valid("query").q ?? "";
        const list = [...articles.values()].filter((article) => article.title.includes(q));
        return c.json({ articles: list }, 200);
      },
    )
    .get("/articles/:id", (c) => {
      const article = articles.get(c.req.param("id"));
      if (!article) {
        return c.json({ error: "not found" }, 404);
      }
      return c.json(article, 200);
    })
    .post(
      "/articles",
      validator("json", (value) => value as { title: string }),
      (c) => {
        const { title } = c.req.valid("json");
        const article = { id: String(articles.size + 1), title };
        articles.set(article.id, article);
        return c.json(article, 201);
      },
    )
    .delete("/articles/:id", (c) => {
      if (!articles.delete(c.req.param("id"))) {
        return c.json({ error: "not found" }, 404);
      }
      return c.body(null, 204);
    });
}

type App = ReturnType<typeof createApp>;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function settled(machine: { getSnapshot(): { state: string } }) {
  for (let i = 0; i < 200 && machine.getSnapshot().state === "pending"; i++) {
    await sleep(5);
  }
  return machine.getSnapshot() as any;
}

function apiWith(fetchFn: (input: any, init?: RequestInit) => Promise<Response>) {
  return defineHonoMachine(hc<App>("http://localhost", { fetch: fetchFn as typeof fetch }));
}

function appApi() {
  const app = createApp();
  return apiWith(async (input, init) => app.request(String(input), init));
}

describe("defineHonoMachine", () => {
  it("spawns a pending machine that succeeds with input retained", async () => {
    const api = appApi();
    const machine = api.articles[":id"].$get.spawn({ param: { id: "1" } });
    expect(machine.getSnapshot().state).toBe("pending");
    expect(Object.keys(machine.actions.pending)).toEqual(["cancel"]);
    const seen: string[] = [];
    machine.attach(() => (snapshot) => {
      seen.push(snapshot.state);
      expect(Object.keys(snapshot.actions)).toEqual(
        snapshot.state === "pending" ? ["cancel"] : ["retry"],
      );
    });
    const snapshot = await settled(machine);
    await sleep(10);
    expect(snapshot.state).toBe("success");
    expect(snapshot.value.status).toBe(200);
    expect(snapshot.value.data).toEqual({ id: "1", title: "hello nase" });
    expect(snapshot.value.input).toEqual({ param: { id: "1" } });
    expect(snapshot.value.attempt).toBe(0);
    expect(seen).toEqual(["pending", "success"]);
  });

  it("maps non-2xx responses to an http error", async () => {
    const api = appApi();
    const snapshot = await settled(api.articles[":id"].$get.spawn({ param: { id: "missing" } }));
    expect(snapshot.state).toBe("error");
    expect(snapshot.value.kind).toBe("http");
    expect(snapshot.value.status).toBe(404);
    expect(snapshot.value.data).toEqual({ error: "not found" });
    expect(snapshot.value.input).toEqual({ param: { id: "missing" } });
  });

  it("supports json bodies, query, text and the index route", async () => {
    const api = appApi();
    const created = await settled(api.articles.$post.spawn({ json: { title: "from test" } }));
    expect(created.state).toBe("success");
    expect(created.value.status).toBe(201);
    expect(created.value.data.title).toBe("from test");

    const listed = await settled(api.articles.$get.spawn({ query: { q: "hono" } }));
    expect(listed.value.data.articles).toEqual([{ id: "2", title: "hono adapter" }]);

    const health = await settled(api.health.$get.spawn());
    expect([health.state, health.value.status, health.value.data]).toEqual(["success", 200, "ok"]);

    const root = await settled(api.index.$get.spawn());
    expect(root.value.data).toEqual({ root: true });
  });

  it("treats 204 and 205 as success with undefined data", async () => {
    const api = appApi();
    const removed = await settled(api.articles[":id"].$delete.spawn({ param: { id: "2" } }));
    expect([removed.state, removed.value.status, removed.value.data]).toEqual([
      "success",
      204,
      undefined,
    ]);
    const again = await settled(api.articles[":id"].$delete.spawn({ param: { id: "2" } }));
    expect([again.state, again.value.kind, again.value.status]).toEqual(["error", "http", 404]);

    const reset = await settled(
      apiWith(async () => new Response(null, { status: 205 })).health.$get.spawn(),
    );
    expect([reset.state, reset.value.status, reset.value.data]).toEqual([
      "success",
      205,
      undefined,
    ]);
  });

  it("treats an empty body without content-type as undefined data", async () => {
    const snapshot = await settled(
      apiWith(async () => new Response(null, { status: 200 })).health.$get.spawn(),
    );
    expect([snapshot.state, snapshot.value.data]).toEqual(["success", undefined]);
  });

  it("maps network failures and body parse failures to a network error", async () => {
    const boom = new Error("boom");
    const failed = await settled(
      apiWith(async () => {
        throw boom;
      }).health.$get.spawn(),
    );
    expect(failed.state).toBe("error");
    expect(failed.value.kind).toBe("network");
    expect(failed.value.cause).toBe(boom);

    const unparsable = await settled(
      apiWith(
        async () => new Response("not json", { headers: { "content-type": "application/json" } }),
      ).health.$get.spawn(),
    );
    expect(unparsable.state).toBe("error");
    expect(unparsable.value.kind).toBe("network");
    expect(unparsable.value.cause).toBeInstanceOf(Error);
  });

  it("keeps the status when an http error body is not valid json", async () => {
    const invalid = await settled(
      apiWith(
        async () =>
          new Response("not json", {
            status: 404,
            headers: { "content-type": "application/json" },
          }),
      ).health.$get.spawn(),
    );
    expect(invalid.state).toBe("error");
    expect(invalid.value.kind).toBe("http");
    expect(invalid.value.status).toBe(404);
    expect(invalid.value.data).toBe("not json");

    const empty = await settled(
      apiWith(
        async () =>
          new Response(null, { status: 500, headers: { "content-type": "application/json" } }),
      ).health.$get.spawn(),
    );
    expect(empty.state).toBe("error");
    expect(empty.value.kind).toBe("http");
    expect(empty.value.status).toBe(500);
    expect(empty.value.data).toBeUndefined();
  });

  it("cancels on signal abort and ignores the late response", async () => {
    let fetchSignal: AbortSignal | undefined;
    const api = apiWith(async (_input, init) => {
      fetchSignal = init?.signal ?? undefined;
      await sleep(30);
      return Response.json({ id: "1", title: "late" });
    });
    const controller = new AbortController();
    const machine = api.articles[":id"].$get.spawn({
      param: { id: "1" },
      signal: controller.signal,
    });
    controller.abort();
    expect(machine.getSnapshot().state).toBe("cancelled");
    expect(fetchSignal?.aborted).toBe(true);
    await sleep(60);
    expect(machine.getSnapshot().state).toBe("cancelled");
  });

  it("ignores a network failure that arrives after cancel", async () => {
    const api = apiWith(async () => {
      await sleep(20);
      throw new Error("late boom");
    });
    const machine = api.health.$get.spawn();
    machine.actions.pending.cancel();
    await sleep(40);
    expect(machine.getSnapshot().state).toBe("cancelled");
  });

  it("cancel action ignores the late response and retry refetches", async () => {
    let calls = 0;
    const api = apiWith(async () => {
      calls++;
      await sleep(20);
      return Response.json({ id: "1", title: `call ${calls}` });
    });
    const machine = api.articles[":id"].$get.spawn({ param: { id: "1" } });
    machine.actions.success.retry();
    expect(machine.getSnapshot().state).toBe("pending");
    machine.actions.pending.cancel();
    expect(machine.getSnapshot().state).toBe("cancelled");
    await sleep(40);
    expect(machine.getSnapshot().state).toBe("cancelled");

    machine.actions.cancelled.retry();
    const snapshot = await settled(machine);
    expect(snapshot.state).toBe("success");
    expect(snapshot.value.attempt).toBe(1);
    expect(snapshot.value.data.title).toBe("call 2");
  });

  it("ignores a stale cancel reference after retry starts a new attempt", async () => {
    let calls = 0;
    const api = apiWith(async () => {
      calls++;
      await sleep(20);
      return Response.json({ id: "1", title: `call ${calls}` });
    });
    const machine = api.articles[":id"].$get.spawn({ param: { id: "1" } });
    const staleCancel = machine.actions.pending.cancel;
    let snapshotCancel: (() => void) | undefined;
    machine.attach((initial) => {
      if (initial.state === "pending") {
        snapshotCancel = initial.actions.cancel;
      }
      return () => {};
    });

    staleCancel();
    expect(machine.getSnapshot().state).toBe("cancelled");
    await sleep(40);

    machine.actions.cancelled.retry();
    expect(machine.getSnapshot().state).toBe("pending");
    staleCancel();
    snapshotCancel?.();
    expect(machine.getSnapshot().state).toBe("pending");

    const snapshot = await settled(machine);
    expect([snapshot.state, snapshot.value.attempt, snapshot.value.data.title]).toEqual([
      "success",
      1,
      "call 2",
    ]);

    machine.actions.pending.cancel();
    expect(machine.getSnapshot().state).toBe("success");
  });

  it("ignores a stale retry reference after a newer attempt succeeds", async () => {
    let calls = 0;
    const api = apiWith(async () => {
      calls++;
      return Response.json({ id: "1", title: `call ${calls}` });
    });
    const machine = api.articles[":id"].$get.spawn({ param: { id: "1" } });
    expect((await settled(machine)).state).toBe("success");
    const staleRetry = machine.actions.success.retry;

    staleRetry();
    expect((await settled(machine)).value.attempt).toBe(1);
    expect(calls).toBe(2);

    staleRetry();
    await sleep(20);
    expect(machine.getSnapshot().state).toBe("success");
    expect(machine.getSnapshot().value.attempt).toBe(1);
    expect(calls).toBe(2);
  });

  it("retries from error and from success", async () => {
    const app = createApp();
    let calls = 0;
    const api = apiWith(async (input, init) => {
      calls++;
      if (calls === 1) {
        return Response.json({ error: "not found" }, { status: 404 });
      }
      return app.request(String(input), init);
    });
    const machine = api.articles[":id"].$get.spawn({ param: { id: "1" } });
    expect((await settled(machine)).state).toBe("error");
    machine.actions.error.retry();
    const snapshot = await settled(machine);
    expect([snapshot.state, snapshot.value.attempt, calls]).toEqual(["success", 1, 2]);
    machine.actions.success.retry();
    const again = await settled(machine);
    expect([again.state, again.value.attempt, calls]).toEqual(["success", 2, 3]);
  });

  it("starts cancelled with an already-aborted signal and retry stays cancelled", async () => {
    let calls = 0;
    const api = apiWith(async () => {
      calls++;
      return Response.json({ root: true });
    });
    const controller = new AbortController();
    controller.abort();
    const machine = api.index.$get.spawn({ signal: controller.signal });
    expect(machine.getSnapshot().state).toBe("cancelled");
    machine.actions.cancelled.retry();
    await sleep(20);
    expect(machine.getSnapshot().state).toBe("cancelled");
    expect(calls).toBe(0);
  });

  it("does not resurrect after the lifecycle signal aborts past success", async () => {
    const api = appApi();
    const controller = new AbortController();
    const machine = api.health.$get.spawn({ signal: controller.signal });
    expect((await settled(machine)).state).toBe("success");
    controller.abort();
    machine.actions.success.retry();
    await sleep(20);
    expect(machine.getSnapshot().state).toBe("success");
  });

  it("drops $url, $path, $ws, then and symbol access", () => {
    const api = appApi() as any;
    expect(api.articles[":id"].$url).toBeUndefined();
    expect(api.articles[":id"].$path).toBeUndefined();
    expect(api.articles[":id"].$ws).toBeUndefined();
    expect(api.then).toBeUndefined();
    expect(api[Symbol.toPrimitive]).toBeUndefined();
  });
});
