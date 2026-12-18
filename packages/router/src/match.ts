export type RouterRoutes = Record<string, string>;

type ParamName<Path extends string> = Path extends `${string}/:${infer Name}/${infer Rest}`
  ? Name | ParamName<`/${Rest}`>
  : Path extends `${string}/:${infer Name}`
    ? Name
    : never;

type RequiredParamName<Path extends string> = Exclude<ParamName<Path>, `${string}?`>;

type OptionalParamName<Path extends string> =
  ParamName<Path> extends infer Name ? (Name extends `${infer Base}?` ? Base : never) : never;

export type RouteParams<Path extends string> = {
  readonly [K in RequiredParamName<Path>]: string;
} & {
  readonly [K in OptionalParamName<Path>]?: string;
};

export type RouteValue<Path extends string> = {
  readonly url: string;
  readonly path: string;
  readonly params: RouteParams<Path>;
  readonly query: URLSearchParams;
  readonly hash: string;
  readonly replace: boolean;
};

export type NotFoundValue = {
  readonly url: string;
  readonly path: string;
  readonly params: Record<never, never>;
  readonly query: URLSearchParams;
  readonly hash: string;
  readonly replace: boolean;
};

export type RouterValues<R extends RouterRoutes> = {
  [K in keyof R & string]: RouteValue<R[K]>;
} & { notFound: NotFoundValue };

export type RouteValueFor<
  R extends RouterRoutes,
  K extends (keyof R & string) | "notFound",
> = RouterValues<R>[K];

export type RouterSnapshot<R extends RouterRoutes> =
  | {
      [K in keyof R & string]: {
        readonly state: K;
        readonly value: RouteValue<R[K]>;
      };
    }[keyof R & string]
  | {
      readonly state: "notFound";
      readonly value: NotFoundValue;
    };

type RouteSegment =
  | { readonly kind: "static"; readonly value: string }
  | { readonly kind: "param"; readonly name: string; readonly optional: boolean };

export type CompiledRoute = {
  readonly name: string;
  readonly segments: readonly RouteSegment[];
  readonly staticCount: number;
  readonly optionalCount: number;
};

type ParsedUrl = {
  readonly path: string;
  readonly search: string;
  readonly hash: string;
  readonly query: URLSearchParams;
};

export type ResolvedRoute = {
  readonly state: string;
  readonly value: {
    readonly url: string;
    readonly path: string;
    readonly params: Record<string, string>;
    readonly query: URLSearchParams;
    readonly hash: string;
    readonly replace: boolean;
  };
};

function pathSegments(path: string): string[] {
  return path.split("/").filter((segment) => segment.length > 0);
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function canonicalPath(path: string): string {
  const canonical = new URL("http://nase.invalid/");
  canonical.pathname = path === "" ? "/" : path;
  return canonical.pathname;
}

function parseUrl(input: string): ParsedUrl {
  const hashIndex = input.indexOf("#");
  const hash = hashIndex === -1 ? "" : input.slice(hashIndex);
  const withoutHash = hashIndex === -1 ? input : input.slice(0, hashIndex);
  const queryIndex = withoutHash.indexOf("?");
  const search = queryIndex === -1 ? "" : withoutHash.slice(queryIndex);
  const rawPath = queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex);
  const canonical = new URL("http://nase.invalid/");
  canonical.search = search;
  canonical.hash = hash;
  return {
    path: canonicalPath(rawPath),
    search: canonical.search,
    hash: canonical.hash,
    query: new URLSearchParams(canonical.search),
  };
}

const OPTIONAL_MARKER = "%EE%80%80";

function compileRoute(name: string, pattern: string): CompiledRoute {
  const marked = pattern.replace(/:([^/?]+)\?(?=\/|$)/g, ":$1\uE000");
  const segments = pathSegments(canonicalPath(marked)).map<RouteSegment>((segment) => {
    if (!segment.startsWith(":")) {
      return { kind: "static", value: decodeSegment(segment) };
    }
    const optional = segment.endsWith(OPTIONAL_MARKER);
    return {
      kind: "param",
      name: segment.slice(1, optional ? -OPTIONAL_MARKER.length : undefined),
      optional,
    };
  });
  let seenOptional = false;
  for (const segment of segments) {
    if (segment.kind === "param" && segment.optional) {
      seenOptional = true;
    } else if (seenOptional) {
      throw new Error(
        `Optional parameters must be trailing segments in route "${name}": ${pattern}`,
      );
    }
  }
  return {
    name,
    segments,
    staticCount: segments.filter((segment) => segment.kind === "static").length,
    optionalCount: segments.filter((segment) => segment.kind === "param" && segment.optional)
      .length,
  };
}

export function compileRoutes<R extends RouterRoutes>(routes: R): CompiledRoute[] {
  return Object.keys(routes)
    .map((name) => compileRoute(name, routes[name]))
    .sort(
      (left, right) =>
        right.staticCount - left.staticCount || left.optionalCount - right.optionalCount,
    );
}

function matchSegments(
  route: CompiledRoute,
  segments: readonly string[],
): Record<string, string> | null {
  if (
    segments.length > route.segments.length ||
    segments.length < route.segments.length - route.optionalCount
  ) {
    return null;
  }
  const params = Object.create(null) as Record<string, string>;
  for (let index = 0; index < segments.length; index += 1) {
    const pattern = route.segments[index];
    const segment = segments[index];
    if (pattern.kind === "static") {
      if (pattern.value !== segment) {
        return null;
      }
    } else {
      params[pattern.name] = segment;
    }
  }
  return params;
}

export function resolveRoute(
  compiled: readonly CompiledRoute[],
  url: string,
  replace: boolean,
): ResolvedRoute {
  const parsed = parseUrl(url);
  const normalizedUrl = `${parsed.path}${parsed.search}${parsed.hash}`;
  const segments = pathSegments(parsed.path).map(decodeSegment);
  for (const route of compiled) {
    const params = matchSegments(route, segments);
    if (params) {
      return {
        state: route.name,
        value: {
          url: normalizedUrl,
          path: parsed.path,
          params,
          query: parsed.query,
          hash: parsed.hash,
          replace,
        },
      };
    }
  }
  return {
    state: "notFound",
    value: {
      url: normalizedUrl,
      path: parsed.path,
      params: {},
      query: parsed.query,
      hash: parsed.hash,
      replace,
    },
  };
}

export function matchRoute<R extends RouterRoutes>(routes: R, url: string): RouterSnapshot<R> {
  return resolveRoute(compileRoutes(routes), url, false) as RouterSnapshot<R>;
}
