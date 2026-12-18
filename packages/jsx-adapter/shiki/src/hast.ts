import { Fragment, h, type VNode, type VNodeChild } from "@nase/jsx";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function attributeName(name: string): string {
  if (name === "className") {
    return "class";
  }
  if (/^(data|aria)[A-Z]/.test(name)) {
    return name.replace(/[A-Z]/g, (character) => `-${character.toLowerCase()}`);
  }
  return name;
}

function propertyValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(String).join(" ");
  }
  return value;
}

function convertProperties(properties: unknown): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (!isRecord(properties)) {
    return result;
  }
  for (const [name, value] of Object.entries(properties)) {
    if (value === null || value === undefined) {
      continue;
    }
    result[attributeName(name)] = propertyValue(value);
  }
  return result;
}

function convertChild(node: unknown): VNodeChild {
  if (!isRecord(node)) {
    return null;
  }
  if (node.type === "text") {
    return typeof node.value === "string" ? node.value : null;
  }
  if (node.type === "element") {
    const children = Array.isArray(node.children) ? node.children.map(convertChild) : [];
    return h(node.tagName as string, convertProperties(node.properties), ...children);
  }
  if (node.type === "root") {
    const children = Array.isArray(node.children) ? node.children.map(convertChild) : [];
    return h(Fragment, null, ...children);
  }
  return null;
}

export function hastToVNode(root: unknown): VNode {
  if (!isRecord(root)) {
    return h(Fragment, null);
  }
  const children = Array.isArray(root.children) ? root.children.map(convertChild) : [];
  if (children.length === 1 && isRecord(children[0])) {
    return children[0] as unknown as VNode;
  }
  return h(Fragment, null, ...children);
}
