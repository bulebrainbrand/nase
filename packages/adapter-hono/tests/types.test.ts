import { describe, expect, expectTypeOf, it } from "vite-plus/test";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { hc } from "hono/client";
import { defineHonoMachine } from "../src/index";
import type { EndpointSnapshot } from "../src/index";

const app = new Hono()
  .get("/health", (c) => c.text("ok"))
  .get("/articles/:id", (c) => {
    if (c.req.param("id") === "missing") {
      return c.json({ error: "not found" }, 404);
    }
    return c.json({ id: "1", title: "hello nase" }, 200);
  })
  .post(
    "/articles",
    validator("json", (value) => value as { title: string }),
    (c) => c.json({ id: "3", title: c.req.valid("json").title }, 201),
  );

type App = typeof app;
type Client = ReturnType<typeof hc<App>>;
type GetArticle = Client["articles"][":id"]["$get"];

describe("endpoint types", () => {
  it("derives input, status and data from the endpoint", () => {
    type Snapshot = EndpointSnapshot<GetArticle>;
    type Success = Extract<Snapshot, { state: "success" }>;
    type Failure = Extract<Snapshot, { state: "error" }>;
    expectTypeOf<Success["value"]["input"]>().toEqualTypeOf<{ param: { id: string } }>();
    expectTypeOf<Success["value"]["status"]>().toEqualTypeOf<200>();
    expectTypeOf<Success["value"]["data"]>().toEqualTypeOf<{ id: string; title: string }>();
    expectTypeOf<Extract<Failure["value"], { kind: "http" }>["status"]>().toEqualTypeOf<404>();
    expectTypeOf<Extract<Failure["value"], { kind: "http" }>["data"]>().toEqualTypeOf<{
      error: string;
    }>();
    expectTypeOf<
      Extract<Failure["value"], { kind: "network" }>["cause"]
    >().toEqualTypeOf<unknown>();
  });

  it("rejects wrong input and internal transitions at the type level", () => {
    const api = defineHonoMachine(
      hc<App>("http://localhost", {
        fetch: (async (input: any, init?: RequestInit) =>
          app.request(String(input), init)) as typeof fetch,
      }),
    );
    const machine = api.articles[":id"].$get.spawn({ param: { id: "1" } });
    expect(machine.getSnapshot().state).toBe("pending");
    expectTypeOf(machine.actions.pending).toEqualTypeOf<{ cancel(): void }>();
    expectTypeOf(machine.actions.success).toEqualTypeOf<{ retry(): void }>();
    const invalid = () => {
      // @ts-expect-error param id must be a string
      api.articles[":id"].$get.spawn({ param: { id: 1 } });
      // @ts-expect-error param is required
      api.articles[":id"].$get.spawn({});
      // @ts-expect-error json title is required
      api.articles.$post.spawn({ json: {} });
    };
    expect(invalid).toBeTypeOf("function");
    // @ts-expect-error $url is not a machine endpoint
    expect(api.articles[":id"].$url).toBeUndefined();
    // @ts-expect-error internal resolve transition is not exposed
    expect(machine.actions.pending.resolve).toBeUndefined();
    api.health.$get.spawn();
    api.health.$get.spawn({ signal: new AbortController().signal });
  });
});
