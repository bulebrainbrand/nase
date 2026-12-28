export type VNodeRenderProp = (...args: any[]) => any;

export type VNodeChild =
  | VNode
  | VNodeRenderProp
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly VNodeChild[];

export type Component = (props: any) => VNode;

export const Fragment = Symbol("Fragment");

const TEXT_TYPE = "#text";

export interface LifecycleProps<El extends HTMLElement = HTMLElement> {
  onMount?: (el: El, signal: AbortSignal) => void;
  onPatch?: (el: El) => void;
}

export type EventHandlers<El extends HTMLElement> = {
  [K in keyof HTMLElementEventMap as `on${Capitalize<K>}`]?: (
    event: Omit<HTMLElementEventMap[K], "currentTarget"> & { currentTarget: El },
  ) => void;
};

type WritableKeys<T> = {
  [K in keyof T]-?: (<G>() => G extends { [P in K]: T[K] } ? 1 : 2) extends <G>() => G extends {
    -readonly [P in K]: T[K];
  }
    ? 1
    : 2
    ? K
    : never;
}[keyof T];

export type AttributeProps<El extends HTMLElement> = {
  [
    K in WritableKeys<El> as El[K] extends string | number | boolean
      ? K extends `on${string}`
        ? never
        : K
      : never
  ]?: El[K] | false | null;
};

export type ElementProps<El extends HTMLElement> = EventHandlers<El> &
  AttributeProps<El> &
  LifecycleProps<El> & {
    class?: string;
    style?: string | (Partial<CSSStyleDeclaration> & Record<`--${string}`, string | number>);
    dataset?: Record<string, string | number | boolean | null | undefined>;
    key?: string | number;
    children?: VNodeChild;
  } & Record<string, unknown>;

export interface VNode {
  readonly type: string | Component | typeof Fragment;
  readonly props: Record<string, unknown>;
  readonly children: readonly VNode[];
  readonly key?: string | number;
  el?: Node;
  nodes?: Node[];
  ac?: AbortController;
  listeners?: Map<string, EventListener>;
  child?: VNode;
}

declare global {
  namespace JSX {
    type Element = VNode;
    interface ElementChildrenAttribute {
      children: unknown;
    }
    type IntrinsicElements = {
      [Tag in keyof HTMLElementTagNameMap]: ElementProps<HTMLElementTagNameMap[Tag]>;
    } & Record<string, Record<string, unknown>>;
  }
}

function createTextVNode(value: string): VNode {
  return {
    type: TEXT_TYPE,
    props: { nodeValue: value },
    children: [],
  };
}

function normalizeChildren(input: VNodeChild | readonly VNodeChild[] | undefined): VNode[] {
  const result: VNode[] = [];
  const visit = (child: VNodeChild) => {
    if (
      child === null ||
      child === undefined ||
      typeof child === "boolean" ||
      typeof child === "function"
    ) {
      return;
    }
    if (Array.isArray(child)) {
      for (const item of child) {
        visit(item);
      }
      return;
    }
    if (typeof child === "string" || typeof child === "number") {
      result.push(createTextVNode(String(child)));
      return;
    }
    result.push(child as VNode);
  };
  if (Array.isArray(input)) {
    for (const item of input) {
      visit(item);
    }
  } else {
    visit(input);
  }
  return result;
}

export function h<Tag extends keyof HTMLElementTagNameMap>(
  type: Tag,
  props?: ElementProps<HTMLElementTagNameMap[Tag]> | null,
  ...children: VNodeChild[]
): VNode;
export function h(
  type: string | Component | typeof Fragment,
  props?: Record<string, unknown> | null,
  ...children: VNodeChild[]
): VNode;
export function h(
  type: string | Component | typeof Fragment,
  props?: Record<string, unknown> | null,
  ...children: VNodeChild[]
): VNode {
  const source = props ?? {};
  const rawChildren = children.length > 0 ? children : (source.children as VNodeChild | undefined);
  const key = source.key;
  const normalizedProps: Record<string, unknown> = { ...source };
  delete normalizedProps.children;
  delete normalizedProps.key;
  if (typeof type === "function") {
    normalizedProps.children =
      Array.isArray(rawChildren) && rawChildren.length === 1 ? rawChildren[0] : rawChildren;
    return {
      type,
      props: normalizedProps,
      children: [],
      key: typeof key === "string" || typeof key === "number" ? key : undefined,
    };
  }
  return {
    type,
    props: normalizedProps,
    children: normalizeChildren(rawChildren),
    key: typeof key === "string" || typeof key === "number" ? key : undefined,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toKebab(name: string): string {
  if (name.startsWith("--")) {
    return name;
  }
  return name.replace(/[A-Z]/g, (character) => `-${character.toLowerCase()}`);
}

function applyStyle(el: HTMLElement, prev: unknown, next: unknown): void {
  if (typeof next === "string") {
    el.style.cssText = next;
    return;
  }
  if (next === null || next === undefined) {
    el.style.cssText = "";
    return;
  }
  if (!isRecord(next)) {
    el.style.cssText = "";
    return;
  }
  if (typeof prev === "string") {
    el.style.cssText = "";
  }
  const prevRecord = isRecord(prev) ? prev : {};
  for (const name of Object.keys(prevRecord)) {
    if (!(name in next)) {
      el.style.removeProperty(toKebab(name));
    }
  }
  for (const name of Object.keys(next)) {
    const value = next[name];
    if (value === null || value === undefined) {
      el.style.removeProperty(toKebab(name));
    } else {
      el.style.setProperty(toKebab(name), String(value));
    }
  }
}

function applyDataset(el: HTMLElement, prev: unknown, next: unknown): void {
  const prevRecord = isRecord(prev) ? prev : {};
  const nextRecord = isRecord(next) ? next : {};
  for (const name of Object.keys(prevRecord)) {
    if (!(name in nextRecord)) {
      delete el.dataset[name];
    }
  }
  for (const name of Object.keys(nextRecord)) {
    const value = nextRecord[name];
    if (value === null || value === undefined) {
      delete el.dataset[name];
    } else {
      el.dataset[name] = String(value);
    }
  }
}

const LIFECYCLE_KEYS = new Set(["onMount", "onPatch", "key", "children"]);
const PROPERTY_NAMES = new Set([
  "value",
  "checked",
  "selected",
  "disabled",
  "muted",
  "multiple",
  "readOnly",
  "autofocus",
  "tabIndex",
]);

function isEventProp(name: string): boolean {
  return name.startsWith("on") && name.length > 2;
}

function eventName(name: string): string {
  return name.slice(2).toLowerCase();
}

function attributeName(name: string): string {
  return name.toLowerCase();
}

function removeListener(vnode: VNode, el: HTMLElement, name: string): void {
  const listeners = vnode.listeners;
  if (!listeners) {
    return;
  }
  const type = eventName(name);
  const listener = listeners.get(type);
  if (listener) {
    el.removeEventListener(type, listener);
    listeners.delete(type);
  }
}

function setListener(vnode: VNode, el: HTMLElement, name: string, value: unknown): void {
  const type = eventName(name);
  const listeners = vnode.listeners ?? new Map<string, EventListener>();
  vnode.listeners = listeners;
  const previous = listeners.get(type);
  if (previous) {
    el.removeEventListener(type, previous);
    listeners.delete(type);
  }
  if (typeof value === "function") {
    const listener = value as EventListener;
    el.addEventListener(type, listener);
    listeners.set(type, listener);
  }
}

function removeProperty(el: HTMLElement, name: string, prev: unknown): void {
  if (PROPERTY_NAMES.has(name)) {
    (el as unknown as Record<string, unknown>)[name] = typeof prev === "boolean" ? false : "";
    el.removeAttribute(attributeName(name));
    return;
  }
  el.removeAttribute(attributeName(name));
}

function setProperty(el: HTMLElement, name: string, next: unknown): void {
  const record = el as unknown as Record<string, unknown>;
  const value =
    next === false || next === null || next === undefined
      ? typeof record[name] === "boolean"
        ? false
        : ""
      : next;
  if (!Object.is(record[name], value)) {
    record[name] = value;
  }
  if (next === false || next === null || next === undefined) {
    el.removeAttribute(attributeName(name));
  } else if (next === true) {
    el.setAttribute(attributeName(name), "");
  } else {
    el.setAttribute(attributeName(name), String(next));
  }
}

function setProp(el: HTMLElement, name: string, prev: unknown, next: unknown): void {
  if (name === "style") {
    applyStyle(el, prev, next);
    return;
  }
  if (name === "dataset") {
    applyDataset(el, prev, next);
    return;
  }
  if (name === "className") {
    if (next === null || next === undefined || next === false) {
      el.removeAttribute("class");
    } else {
      el.className = String(next);
    }
    return;
  }
  if (name === "class") {
    if (next === null || next === undefined || next === false) {
      el.removeAttribute("class");
    } else {
      el.setAttribute("class", String(next));
    }
    return;
  }
  if (name === "htmlFor") {
    if (next === null || next === undefined || next === false) {
      el.removeAttribute("for");
    } else {
      el.setAttribute("for", String(next));
    }
    return;
  }
  if (name === "innerHTML") {
    el.innerHTML = next === null || next === undefined ? "" : String(next);
    return;
  }
  if (name === "textContent") {
    el.textContent = next === null || next === undefined ? "" : String(next);
    return;
  }
  if (PROPERTY_NAMES.has(name)) {
    setProperty(el, name, next);
    return;
  }
  if (next === null || next === undefined || next === false) {
    el.removeAttribute(attributeName(name));
  } else if (next === true) {
    el.setAttribute(attributeName(name), "");
  } else {
    el.setAttribute(attributeName(name), String(next));
  }
}

function removeProp(el: HTMLElement, name: string, prev: unknown): void {
  if (name === "style") {
    applyStyle(el, prev, null);
    return;
  }
  if (name === "dataset") {
    applyDataset(el, prev, null);
    return;
  }
  if (name === "className" || name === "class") {
    el.removeAttribute("class");
    return;
  }
  if (name === "htmlFor") {
    el.removeAttribute("for");
    return;
  }
  if (name === "innerHTML" || name === "textContent") {
    el[name] = "";
    return;
  }
  removeProperty(el, name, prev);
}

function applyProps(
  vnode: VNode,
  el: HTMLElement,
  prev: Record<string, unknown>,
  next: Record<string, unknown>,
): void {
  for (const name of Object.keys(prev)) {
    if (LIFECYCLE_KEYS.has(name)) {
      continue;
    }
    if (!(name in next)) {
      if (isEventProp(name)) {
        removeListener(vnode, el, name);
      } else {
        removeProp(el, name, prev[name]);
      }
    }
  }
  for (const name of Object.keys(next)) {
    if (LIFECYCLE_KEYS.has(name)) {
      continue;
    }
    const prevValue = prev[name];
    const nextValue = next[name];
    if (isEventProp(name)) {
      if (prevValue !== nextValue) {
        setListener(vnode, el, name, nextValue);
      }
    } else if (!Object.is(prevValue, nextValue)) {
      setProp(el, name, prevValue, nextValue);
    }
  }
}

function insertNode(parent: Node, node: Node, before: Node | null): void {
  if (before) {
    parent.insertBefore(node, before);
  } else {
    parent.appendChild(node);
  }
}

function collectNodes(children: readonly VNode[]): Node[] {
  const nodes: Node[] = [];
  for (const child of children) {
    nodes.push(...child.nodes!);
  }
  return nodes;
}

function mountInto(vnode: VNode, parent: Node, before: Node | null): void {
  if (vnode.type === TEXT_TYPE) {
    const text = document.createTextNode(String(vnode.props.nodeValue ?? ""));
    vnode.el = text;
    vnode.nodes = [text];
    insertNode(parent, text, before);
    return;
  }
  if (vnode.type === Fragment) {
    for (const child of vnode.children) {
      mountInto(child, parent, before);
    }
    vnode.nodes = collectNodes(vnode.children);
    return;
  }
  if (typeof vnode.type === "function") {
    const child = vnode.type(vnode.props);
    vnode.child = child;
    mountInto(child, parent, before);
    vnode.nodes = child.nodes!;
    return;
  }
  const el = document.createElement(vnode.type);
  vnode.el = el;
  vnode.nodes = [el];
  applyProps(vnode, el, {}, vnode.props);
  for (const child of vnode.children) {
    mountInto(child, el, null);
  }
  insertNode(parent, el, before);
  const onMount = vnode.props.onMount;
  if (typeof onMount === "function") {
    const controller = new AbortController();
    vnode.ac = controller;
    onMount(el, controller.signal);
  }
}

export function mount(vnode: VNode, container: HTMLElement): void {
  mountInto(vnode, container, null);
}

function boundaryAfter(vnode: VNode): Node | null {
  const nodes = vnode.nodes;
  if (!nodes || nodes.length === 0) {
    return null;
  }
  return nodes[nodes.length - 1].nextSibling;
}

function patchChildren(
  parent: Node,
  prevChildren: readonly VNode[],
  nextChildren: readonly VNode[],
  before: Node | null,
): void {
  const prevKeyed = new Map<string | number, VNode>();
  const used = new Set<VNode>();
  for (const child of prevChildren) {
    if (child.key !== undefined) {
      prevKeyed.set(child.key, child);
    }
  }
  for (let index = 0; index < nextChildren.length; index += 1) {
    const nextChild = nextChildren[index];
    let matched: VNode | undefined;
    if (nextChild.key !== undefined) {
      matched = prevKeyed.get(nextChild.key);
    } else {
      const candidate = prevChildren[index];
      if (candidate && candidate.key === undefined && candidate.type === nextChild.type) {
        matched = candidate;
      }
    }
    if (matched && !used.has(matched) && matched.type === nextChild.type) {
      used.add(matched);
      patchNode(matched, nextChild, parent, null);
    } else {
      if (matched && !used.has(matched)) {
        unmount(matched);
      }
      mountInto(nextChild, parent, null);
    }
  }
  for (const child of prevChildren) {
    if (!used.has(child)) {
      unmount(child);
    }
  }
  let cursor = before;
  for (let index = nextChildren.length - 1; index >= 0; index -= 1) {
    const nodes = nextChildren[index].nodes!;
    for (let nodeIndex = nodes.length - 1; nodeIndex >= 0; nodeIndex -= 1) {
      const node = nodes[nodeIndex];
      if (node.parentNode !== parent || node.nextSibling !== cursor) {
        parent.insertBefore(node, cursor);
      }
      cursor = node;
    }
  }
}

function patchNode(prev: VNode, next: VNode, parent: Node, before: Node | null): void {
  if (prev.type !== next.type || prev.key !== next.key) {
    unmount(prev);
    mountInto(next, parent, before);
    return;
  }
  if (next.type === TEXT_TYPE) {
    const text = prev.el as Text;
    text.data = String(next.props.nodeValue ?? "");
    next.el = text;
    next.nodes = [text];
    return;
  }
  if (next.type === Fragment) {
    const boundary = boundaryAfter(prev) ?? before;
    patchChildren(parent, prev.children, next.children, boundary);
    next.nodes = collectNodes(next.children);
    return;
  }
  if (typeof next.type === "function") {
    const boundary = boundaryAfter(prev) ?? before;
    const child = next.type(next.props);
    next.child = child;
    if (prev.child) {
      patchNode(prev.child, child, parent, boundary);
    } else {
      mountInto(child, parent, before);
    }
    next.nodes = child.nodes!;
    return;
  }
  const el = prev.el as HTMLElement;
  next.el = el;
  next.ac = prev.ac;
  next.listeners = prev.listeners;
  applyProps(next, el, prev.props, next.props);
  patchChildren(el, prev.children, next.children, null);
  const onPatch = next.props.onPatch;
  if (typeof onPatch === "function") {
    onPatch(el);
  }
  next.nodes = [el];
}

export function patch(prevVNode: VNode, nextVNode: VNode, parentEl: HTMLElement): void {
  patchNode(prevVNode, nextVNode, parentEl, null);
}

export function unmount(vnode: VNode): void {
  if (vnode.ac) {
    vnode.ac.abort();
    vnode.ac = undefined;
  }
  if (vnode.listeners) {
    const el = vnode.el as HTMLElement | undefined;
    for (const [type, listener] of vnode.listeners) {
      el?.removeEventListener(type, listener);
    }
    vnode.listeners.clear();
  }
  if (vnode.child) {
    unmount(vnode.child);
    vnode.child = undefined;
  }
  for (const child of vnode.children) {
    unmount(child);
  }
  for (const node of vnode.nodes ?? []) {
    node.parentNode?.removeChild(node);
  }
  vnode.nodes = [];
  vnode.el = undefined;
}
