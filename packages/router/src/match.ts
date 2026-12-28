export type RouterRoutes = Record<string, string>;

type ParamName<Path extends string> = Path extends `${string}/:${infer Name}/${infer Rest}`
  ? Name | ParamName<`/${Rest}`>
  : Path extends `${string}/:${infer Name}`
    ? Name
    : never;

type HasPercentParam<Path extends string> =
  string extends ParamName<Path>
    ? false
    : [Extract<ParamName<Path>, `${string}%${string}`>] extends [never]
      ? false
      : true;

type ValidRoutePattern<Path extends string> =
  HasPercentParam<Path> extends true
    ? Path & { readonly "param names must not contain %": never }
    : Path;

export type ValidRoutes<R extends RouterRoutes> = {
  readonly [K in keyof R]: ValidRoutePattern<R[K]>;
} & { readonly notFound?: never };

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
  readonly ranks: readonly number[];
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

function compileRoute(name: string, pattern: string): CompiledRoute {
  let optionalCount = 0;
  const stripped = pathSegments(pattern).map((segment) => {
    const optional = segment.startsWith(":") && segment.endsWith("?") && segment.length > 2;
    if (optional) {
      optionalCount += 1;
      return segment.slice(0, -1);
    }
    if (optionalCount > 0) {
      throw new Error(
        `Optional parameters must be trailing segments in route "${name}": ${pattern}`,
      );
    }
    return segment;
  });
  const canonical = pathSegments(canonicalPath(`/${stripped.join("/")}`));
  const segments = canonical.map<RouteSegment>((segment, index) =>
    segment.startsWith(":")
      ? {
          kind: "param",
          name: decodeSegment(segment.slice(1)),
          optional: index >= canonical.length - optionalCount,
        }
      : { kind: "static", value: decodeSegment(segment) },
  );
  const ranks =
    segments.length === 0
      ? [2]
      : segments.map((segment) => (segment.kind === "static" ? 2 : segment.optional ? 0 : 1));
  return {
    name,
    segments,
    ranks,
    optionalCount,
  };
}

export function compareRanks(left: readonly number[], right: readonly number[]): number {
  //@ verify
  //@ ensures \result === 0 <==> (left.length === right.length && forall(k: nat, k < left.length ==> left[k] === right[k]))
  //@ ensures \result < 0 <==> (exists(i: nat, i < left.length && i < right.length && forall(k: nat, k < i ==> left[k] === right[k]) && left[i] > right[i]) || (forall(k: nat, k < left.length && k < right.length ==> left[k] === right[k]) && left.length > right.length))
  //@ ensures \result > 0 <==> (exists(i: nat, i < left.length && i < right.length && forall(k: nat, k < i ==> left[k] === right[k]) && left[i] < right[i]) || (forall(k: nat, k < left.length && k < right.length ==> left[k] === right[k]) && left.length < right.length))
  const shared = Math.min(left.length, right.length);
  for (let index = 0; index < shared; index += 1) {
    //@ invariant 0 <= index && index <= shared
    //@ invariant shared <= left.length && shared <= right.length
    //@ invariant shared === left.length || shared === right.length
    //@ invariant forall(k: nat, k < index ==> left[k] === right[k])
    //@ decreases shared - index
    if (left[index] !== right[index]) {
      return right[index] - left[index];
    }
  }
  return right.length - left.length;
}

function compareRoutes(left: CompiledRoute, right: CompiledRoute): number {
  return compareRanks(left.ranks, right.ranks);
}

function assertNoPercentParam(name: string, pattern: string): void {
  for (const segment of pathSegments(pattern)) {
    if (segment.startsWith(":") && segment.includes("%")) {
      throw new Error(`Parameter names must not contain "%" in route "${name}": ${pattern}`);
    }
  }
}

export function compileRoutes<R extends RouterRoutes>(routes: R): CompiledRoute[] {
  if (Object.hasOwn(routes, "notFound")) {
    throw new Error('Route name "notFound" is reserved for the not-found state');
  }
  return Object.keys(routes)
    .map((name) => {
      assertNoPercentParam(name, routes[name]);
      return compileRoute(name, routes[name]);
    })
    .sort(compareRoutes);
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

export function matchRoute<R extends RouterRoutes>(
  routes: R & ValidRoutes<R>,
  url: string,
): RouterSnapshot<R> {
  return resolveRoute(compileRoutes(routes), url, false) as RouterSnapshot<R>;
}
