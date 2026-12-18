import { describe, expect, expectTypeOf, it } from "vite-plus/test";
import { h, mount, type ElementProps } from "../src/vdom";

describe("typed intrinsic elements", () => {
  it("infers event and currentTarget types in JSX", () => {
    const seen: string[] = [];
    const container = document.createElement("div");
    document.body.appendChild(container);
    mount(
      <div class="panel" data-state="ready">
        <button
          type="button"
          onClick={(event) => {
            expectTypeOf(event.currentTarget).toEqualTypeOf<HTMLButtonElement>();
            expectTypeOf(event.clientX).toEqualTypeOf<number>();
            seen.push(event.currentTarget.type);
          }}
        >
          go
        </button>
        <input
          value="ada"
          onInput={(event) => {
            expectTypeOf(event.currentTarget).toEqualTypeOf<HTMLInputElement>();
            expectTypeOf(event.data).toEqualTypeOf<string | null>();
            seen.push(event.currentTarget.value);
          }}
          onKeydown={(event) => {
            expectTypeOf(event.key).toEqualTypeOf<string>();
            seen.push(event.key);
          }}
        />
      </div>,
      container,
    );

    container.querySelector("button")?.click();
    const input = container.querySelector("input");
    input?.dispatchEvent(new Event("input", { bubbles: true }));
    input?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));

    expect(seen).toEqual(["button", "ada", "Enter"]);
    expect(container.querySelector("div")?.dataset.state).toBe("ready");
  });

  it("checks known attribute types and allows unknown attributes", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    mount(
      <div>
        {/* @ts-expect-error value must be a string */}
        <input value={123} />
        {/* @ts-expect-error disabled must be a boolean */}
        <button disabled="yes">off</button>
        <my-widget foo="bar" data-count={3} aria-label="widget" />
      </div>,
      container,
    );

    expect(container.querySelector("my-widget")?.getAttribute("foo")).toBe("bar");
    expect(container.querySelector("my-widget")?.getAttribute("data-count")).toBe("3");
  });

  it("infers props in direct h calls", () => {
    const seen: string[] = [];
    const container = document.createElement("div");
    document.body.appendChild(container);
    mount(
      h("input", {
        value: "grace",
        onInput: (event) => {
          expectTypeOf(event.currentTarget).toEqualTypeOf<HTMLInputElement>();
          seen.push(event.currentTarget.value);
        },
      }),
      container,
    );

    container.querySelector("input")?.dispatchEvent(new Event("input", { bubbles: true }));

    expect(seen).toEqual(["grace"]);
  });

  it("types lifecycle elements and special props", () => {
    const seen: string[] = [];
    const props: ElementProps<HTMLInputElement> = {
      class: "field",
      style: { color: "red", "--accent": 1 },
      dataset: { state: "ready" },
      onMount: (el) => {
        expectTypeOf(el).toEqualTypeOf<HTMLInputElement>();
        seen.push(el.dataset.state ?? "");
      },
      onPatch: (el) => {
        expectTypeOf(el).toEqualTypeOf<HTMLInputElement>();
      },
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    mount(<input {...props} />, container);

    expect(seen).toEqual(["ready"]);
    expect(container.querySelector("input")?.className).toBe("field");
  });
});
