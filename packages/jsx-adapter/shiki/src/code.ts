import { h, mount, patch, unmount, type VNode } from "@nase/jsx";
import { createHighlighter, type CodeToHastOptions } from "shiki";
import { hastToVNode } from "./hast";

export interface ShikiHighlighter {
  codeToHast(code: string, options: CodeToHastOptions): unknown;
  loadLanguage?(...langs: any[]): Promise<void>;
  loadTheme?(...themes: any[]): Promise<void>;
}

export type CodeProps = {
  readonly code: string;
  readonly highlighter?: ShikiHighlighter;
} & CodeToHastOptions;

export function codeToVNode(
  highlighter: ShikiHighlighter,
  code: string,
  options: CodeToHastOptions,
): VNode {
  return hastToVNode(highlighter.codeToHast(code, options));
}

const SPECIAL_LANGUAGES = new Set(["text", "plaintext", "txt", "plain", "ansi"]);
const SPECIAL_THEMES = new Set(["none"]);

let defaultHighlighter: Promise<ShikiHighlighter> | null = null;

function getDefaultHighlighter(): Promise<ShikiHighlighter> {
  if (!defaultHighlighter) {
    const promise = createHighlighter({ langs: [], themes: [] });
    defaultHighlighter = promise;
    promise.catch(() => {
      defaultHighlighter = null;
    });
  }
  return defaultHighlighter;
}

function collectThemeNames(options: Record<string, unknown>): string[] {
  const names: string[] = [];
  const themes = options.themes;
  if (themes) {
    for (const theme of Object.values(themes as Record<string, unknown>)) {
      if (typeof theme === "string" && !SPECIAL_THEMES.has(theme)) {
        names.push(theme);
      }
    }
    return names;
  }
  const theme = options.theme;
  if (typeof theme === "string" && !SPECIAL_THEMES.has(theme)) {
    names.push(theme);
  }
  return names;
}

async function highlight(
  highlighter: ShikiHighlighter,
  code: string,
  options: CodeToHastOptions,
): Promise<VNode> {
  const themeNames = collectThemeNames(options as unknown as Record<string, unknown>);
  if (themeNames.length > 0 && highlighter.loadTheme) {
    await highlighter.loadTheme(...themeNames);
  }
  const lang = options.lang;
  if (!SPECIAL_LANGUAGES.has(lang) && highlighter.loadLanguage) {
    await highlighter.loadLanguage(lang);
  }
  return codeToVNode(highlighter, code, options);
}

function splitCodeProps(props: CodeProps): {
  code: string;
  highlighter: ShikiHighlighter | undefined;
  options: CodeToHastOptions;
} {
  const { code, highlighter, ...rest } = props;
  return { code, highlighter, options: rest };
}

type CodeRecord = {
  props: CodeProps;
  signal: AbortSignal;
  generation: number;
  code: string;
  rendered: VNode;
};

function rawFallback(code: string): VNode {
  return h("pre", null, h("code", null, code));
}

const records = new WeakMap<HTMLElement, CodeRecord>();

function renderCode(el: HTMLElement, record: CodeRecord): void {
  const generation = ++record.generation;
  const { code, highlighter, options } = splitCodeProps(record.props);
  if (record.code !== code) {
    record.code = code;
    const fallback = rawFallback(code);
    patch(record.rendered, fallback, el);
    record.rendered = fallback;
  }
  const highlighterPromise = highlighter ? Promise.resolve(highlighter) : getDefaultHighlighter();
  highlighterPromise
    .then((resolved) => highlight(resolved, code, options))
    .then(
      (next) => {
        if (record.signal.aborted || record.generation !== generation) {
          return;
        }
        patch(record.rendered, next, el);
        record.rendered = next;
      },
      () => {},
    );
}

export function Code(props: CodeProps): VNode {
  return h("div", {
    style: "display: contents",
    onMount: (el: HTMLElement, signal: AbortSignal) => {
      const record: CodeRecord = {
        props,
        signal,
        generation: 0,
        code: props.code,
        rendered: rawFallback(props.code),
      };
      records.set(el, record);
      mount(record.rendered, el);
      signal.addEventListener(
        "abort",
        () => {
          record.generation += 1;
          unmount(record.rendered);
          records.delete(el);
        },
        { once: true },
      );
      renderCode(el, record);
    },
    onPatch: (el: HTMLElement) => {
      const record = records.get(el)!;
      record.props = props;
      renderCode(el, record);
    },
  });
}
