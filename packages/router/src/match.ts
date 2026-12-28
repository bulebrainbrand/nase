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

//@ extern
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

export function isOptionalSegment(segment: string): boolean {
  //@ verify
  //@ ensures \result === (segment.startsWith(":") && segment.endsWith("?") && segment.length > 2)
  return segment.startsWith(":") && segment.endsWith("?") && segment.length > 2;
}

function optionalCountForPatternSegments(
  name: string,
  pattern: string,
  segments: readonly string[],
): number {
  let optionalCount = 0;
  for (const segment of segments) {
    if (isOptionalSegment(segment)) {
      optionalCount += 1;
    } else if (optionalCount > 0) {
      throw new Error(
        `Optional parameters must be trailing segments in route "${name}": ${pattern}`,
      );
    }
  }
  return optionalCount;
}

export function stripOptionalMarkers(segments: readonly string[], optionalCount: number): string[] {
  //@ verify
  //@ requires 0 <= optionalCount && optionalCount <= segments.length
  //@ requires forall(k: nat, k < segments.length - optionalCount ==> isOptionalSegment(segments[k]) === false)
  //@ requires forall(k: nat, segments.length - optionalCount <= k && k < segments.length ==> isOptionalSegment(segments[k]) === true && segments[k].length > 2)
  //@ ensures \result.length === segments.length
  //@ ensures forall(k: nat, k < segments.length - optionalCount ==> \result[k] === segments[k])
  //@ ensures forall(k: nat, segments.length - optionalCount <= k && k < segments.length ==> \result[k] === segments[k].slice(0, segments[k].length - 1))
  const stripped: string[] = [];
  let index = 0;
  while (index < segments.length) {
    //@ invariant 0 <= index && index <= segments.length
    //@ invariant stripped.length === index
    //@ invariant forall(k: nat, k < index && k < segments.length - optionalCount ==> stripped[k] === segments[k])
    //@ invariant forall(k: nat, segments.length - optionalCount <= k && k < index ==> stripped[k] === segments[k].slice(0, segments[k].length - 1))
    //@ decreases segments.length - index
    const segment = segments[index];
    stripped.push(index >= segments.length - optionalCount ? segment.slice(0, -1) : segment);
    index += 1;
  }
  return stripped;
}

export function segmentsForCanonical(
  canonical: readonly string[],
  optionalCount: number,
): RouteSegment[] {
  //@ verify
  //@ requires 0 <= optionalCount && optionalCount <= canonical.length
  //@ ensures \result.length === canonical.length
  //@ ensures forall(k: nat, k < canonical.length && canonical[k].startsWith(":") ==> \result[k].kind === "param" && \result[k].name === decodeSegment(canonical[k].slice(1)) && \result[k].optional === (k >= canonical.length - optionalCount))
  //@ ensures forall(k: nat, k < canonical.length && !canonical[k].startsWith(":") ==> \result[k].kind === "static" && \result[k].value === decodeSegment(canonical[k]))
  const segments: RouteSegment[] = [];
  let index = 0;
  while (index < canonical.length) {
    //@ invariant 0 <= index && index <= canonical.length
    //@ invariant segments.length === index
    //@ invariant forall(k: nat, k < index && canonical[k].startsWith(":") ==> segments[k].kind === "param" && segments[k].name === decodeSegment(canonical[k].slice(1)) && segments[k].optional === (k >= canonical.length - optionalCount))
    //@ invariant forall(k: nat, k < index && !canonical[k].startsWith(":") ==> segments[k].kind === "static" && segments[k].value === decodeSegment(canonical[k]))
    //@ decreases canonical.length - index
    const segment = canonical[index];
    segments.push(
      segment.startsWith(":")
        ? {
            kind: "param",
            name: decodeSegment(segment.slice(1)),
            optional: index >= canonical.length - optionalCount,
          }
        : { kind: "static", value: decodeSegment(segment) },
    );
    index += 1;
  }
  return segments;
}

export function rankSegment(segment: RouteSegment): number {
  //@ verify
  //@ ensures segment.kind === "static" ==> \result === 2
  //@ ensures segment.kind === "param" && segment.optional === true ==> \result === 0
  //@ ensures segment.kind === "param" && segment.optional === false ==> \result === 1
  if (segment.kind === "static") return 2;
  return segment.optional ? 0 : 1;
}

export function ranksForSegments(segments: readonly RouteSegment[]): number[] {
  //@ verify
  //@ ensures segments.length === 0 ==> \result.length === 1 && \result[0] === 2
  //@ ensures segments.length > 0 ==> \result.length === segments.length
  //@ ensures forall(k: nat, k < segments.length ==> \result[k] === rankSegment(segments[k]))
  if (segments.length === 0) return [2];
  const ranks: number[] = [];
  let index = 0;
  while (index < segments.length) {
    //@ invariant 0 <= index && index <= segments.length
    //@ invariant ranks.length === index
    //@ invariant forall(k: nat, k < index ==> ranks[k] === rankSegment(segments[k]))
    //@ decreases segments.length - index
    ranks.push(rankSegment(segments[index]));
    index += 1;
  }
  return ranks;
}

function compileRoute(name: string, pattern: string): CompiledRoute {
  const patternSegments = pathSegments(pattern);
  const optionalCount = optionalCountForPatternSegments(name, pattern, patternSegments);
  const stripped = stripOptionalMarkers(patternSegments, optionalCount);
  const canonical = pathSegments(canonicalPath(`/${stripped.join("/")}`));
  const segments = segmentsForCanonical(canonical, optionalCount);
  return { name, segments, ranks: ranksForSegments(segments), optionalCount };
}

//@ pure
//@ inline-ensures
export function compareRanksAt(
  left: readonly number[],
  right: readonly number[],
  index: number,
): number {
  //@ verify
  //@ requires 0 <= index && index <= left.length && index <= right.length
  //@ decreases left.length + right.length - index
  //@ ensures \result === 0 <==> (left.length === right.length && forall(k: nat, index <= k && k < left.length ==> left[k] === right[k]))
  //@ ensures \result < 0 <==> (exists(i: nat, index <= i && i < left.length && i < right.length && forall(k: nat, index <= k && k < i ==> left[k] === right[k]) && left[i] > right[i]) || (forall(k: nat, index <= k && k < left.length && k < right.length ==> left[k] === right[k]) && left.length > right.length))
  //@ ensures \result > 0 <==> (exists(i: nat, index <= i && i < left.length && i < right.length && forall(k: nat, index <= k && k < i ==> left[k] === right[k]) && left[i] < right[i]) || (forall(k: nat, index <= k && k < left.length && k < right.length ==> left[k] === right[k]) && left.length < right.length))
  if (index === left.length || index === right.length) return right.length - left.length;
  if (left[index] !== right[index]) return right[index] - left[index];
  return compareRanksAt(left, right, index + 1);
}

//@ pure
//@ inline-ensures
export function compareRanks(left: readonly number[], right: readonly number[]): number {
  //@ verify
  //@ ensures \result === 0 <==> (left.length === right.length && forall(k: nat, k < left.length ==> left[k] === right[k]))
  //@ ensures \result < 0 <==> (exists(i: nat, i < left.length && i < right.length && forall(k: nat, k < i ==> left[k] === right[k]) && left[i] > right[i]) || (forall(k: nat, k < left.length && k < right.length ==> left[k] === right[k]) && left.length > right.length))
  //@ ensures \result > 0 <==> (exists(i: nat, i < left.length && i < right.length && forall(k: nat, k < i ==> left[k] === right[k]) && left[i] < right[i]) || (forall(k: nat, k < left.length && k < right.length ==> left[k] === right[k]) && left.length < right.length))
  return compareRanksAt(left, right, 0);
}

export type IndexedRoute = {
  readonly route: CompiledRoute;
  readonly registrationIndex: number;
};

//@ pure
//@ inline-ensures
export function compareIndexedRoutes(left: IndexedRoute, right: IndexedRoute): number {
  //@ verify
  //@ ensures compareRanks(left.route.ranks, right.route.ranks) !== 0 ==> \result === compareRanks(left.route.ranks, right.route.ranks)
  //@ ensures compareRanks(left.route.ranks, right.route.ranks) === 0 ==> \result === left.registrationIndex - right.registrationIndex
  const byRanks = compareRanks(left.route.ranks, right.route.ranks);
  return byRanks !== 0 ? byRanks : left.registrationIndex - right.registrationIndex;
}

//@ pure
//@ inline-ensures
export function isSortedAdjacent(routes: readonly IndexedRoute[]): boolean {
  //@ verify
  //@ decreases routes.length
  //@ ensures \result === true <==> forall(k: nat, k + 1 < routes.length ==> compareIndexedRoutes(routes[k], routes[k + 1]) <= 0)
  if (routes.length < 2) return true;
  return compareIndexedRoutes(routes[0], routes[1]) <= 0 && isSortedAdjacent(routes.slice(1));
}

//@ pure
//@ inline-ensures
export function insertIndexedRoute(
  route: IndexedRoute,
  sorted: readonly IndexedRoute[],
): IndexedRoute[] {
  //@ verify
  //@ decreases sorted.length
  //@ ensures \result.length === sorted.length + 1
  if (sorted.length === 0) return [route];
  if (compareIndexedRoutes(route, sorted[0]) <= 0) return [route, ...sorted];
  return [sorted[0], ...insertIndexedRoute(route, sorted.slice(1))];
}

//@ pure
//@ inline-ensures
export function sortIndexedRoutes(routes: readonly IndexedRoute[]): IndexedRoute[] {
  //@ verify
  //@ decreases routes.length
  //@ ensures \result.length === routes.length
  if (routes.length === 0) return [];
  return insertIndexedRoute(routes[0], sortIndexedRoutes(routes.slice(1)));
}

//@ pure
//@ inline-ensures
export function indexRoutesFrom(routes: readonly CompiledRoute[], index: number): IndexedRoute[] {
  //@ verify
  //@ requires 0 <= index && index <= routes.length
  //@ decreases routes.length - index
  //@ ensures \result.length === routes.length - index
  //@ ensures forall(k: nat, k < \result.length ==> \result[k].route === routes[index + k] && \result[k].registrationIndex === index + k)
  if (index === routes.length) return [];
  return [
    { route: routes[index], registrationIndex: index },
    ...indexRoutesFrom(routes, index + 1),
  ];
}

//@ pure
//@ inline-ensures
export function indexRoutes(routes: readonly CompiledRoute[]): IndexedRoute[] {
  //@ verify
  //@ ensures \result.length === routes.length
  //@ ensures forall(k: nat, k < routes.length ==> \result[k].route === routes[k] && \result[k].registrationIndex === k)
  return indexRoutesFrom(routes, 0);
}

//@ pure
//@ inline-ensures
export function unindexRoutes(indexed: readonly IndexedRoute[]): CompiledRoute[] {
  //@ verify
  //@ decreases indexed.length
  //@ ensures \result.length === indexed.length
  //@ ensures forall(k: nat, k < indexed.length ==> \result[k] === indexed[k].route)
  if (indexed.length === 0) return [];
  return [indexed[0].route, ...unindexRoutes(indexed.slice(1))];
}

export function compileRoutes<R extends RouterRoutes>(routes: R): CompiledRoute[] {
  if (Object.hasOwn(routes, "notFound")) {
    throw new Error('Route name "notFound" is reserved for the not-found state');
  }
  const compiled = Object.keys(routes).map((name) => compileRoute(name, routes[name]));
  return unindexRoutes(sortIndexedRoutes(indexRoutes(compiled)));
}

//@ pure
//@ inline-ensures
export function matchesSegmentsFrom(
  route: CompiledRoute,
  segments: readonly string[],
  index: number,
): boolean {
  //@ verify
  //@ requires 0 <= index && index <= segments.length
  //@ requires segments.length <= route.segments.length
  //@ decreases segments.length - index
  //@ ensures \result === true <==> forall(k: nat, index <= k && k < segments.length && route.segments[k].kind === "static" ==> route.segments[k].value === segments[k])
  if (index === segments.length) return true;
  const pattern = route.segments[index];
  if (pattern.kind === "static" && pattern.value !== segments[index]) return false;
  return matchesSegmentsFrom(route, segments, index + 1);
}

//@ pure
//@ inline-ensures
export function matchesSegments(route: CompiledRoute, segments: readonly string[]): boolean {
  //@ verify
  //@ ensures \result === true <==> (segments.length <= route.segments.length && segments.length >= route.segments.length - route.optionalCount && forall(k: nat, k < segments.length && route.segments[k].kind === "static" ==> route.segments[k].value === segments[k]))
  if (
    segments.length > route.segments.length ||
    segments.length < route.segments.length - route.optionalCount
  ) {
    return false;
  }
  return matchesSegmentsFrom(route, segments, 0);
}

export type ParamEntry = {
  readonly name: string;
  readonly value: string;
};

export function paramEntriesFrom(
  route: CompiledRoute,
  segments: readonly string[],
  index: number,
): ParamEntry[] {
  //@ verify
  //@ requires 0 <= index && index <= segments.length
  //@ requires segments.length <= route.segments.length
  //@ decreases segments.length - index
  if (index === segments.length) return [];
  const pattern = route.segments[index];
  const rest = paramEntriesFrom(route, segments, index + 1);
  return pattern.kind === "param"
    ? [{ name: pattern.name, value: segments[index] }, ...rest]
    : rest;
}

export function paramEntries(route: CompiledRoute, segments: readonly string[]): ParamEntry[] {
  //@ verify
  //@ requires segments.length <= route.segments.length
  return paramEntriesFrom(route, segments, 0);
}

function paramsFromEntries(entries: readonly ParamEntry[]): Record<string, string> {
  const params = Object.create(null) as Record<string, string>;
  for (const entry of entries) {
    params[entry.name] = entry.value;
  }
  return params;
}

//@ pure
//@ inline-ensures
export function selectRouteFrom(
  compiled: readonly CompiledRoute[],
  segments: readonly string[],
  index: number,
  best: CompiledRoute | null,
): CompiledRoute | null {
  //@ verify
  //@ requires 0 <= index && index <= compiled.length
  //@ decreases compiled.length - index
  //@ ensures \result === null <==> (best === null && forall(k: nat, index <= k && k < compiled.length ==> matchesSegments(compiled[k], segments) === false))
  //@ ensures \result !== null ==> (\result === best || exists(k: nat, index <= k && k < compiled.length && \result === compiled[k] && matchesSegments(compiled[k], segments) === true))
  //@ ensures \result !== null && best !== null ==> compareRanks(\result.ranks, best.ranks) <= 0
  //@ ensures \result !== null && best !== null && \result !== best ==> compareRanks(\result.ranks, best.ranks) < 0
  //@ ensures \result !== null ==> forall(k: nat, index <= k && k < compiled.length && matchesSegments(compiled[k], segments) === true ==> compareRanks(\result.ranks, compiled[k].ranks) <= 0)
  if (index === compiled.length) return best;
  const candidate = compiled[index];
  const nextBest =
    matchesSegments(candidate, segments) &&
    (best === null || compareRanks(candidate.ranks, best.ranks) < 0)
      ? candidate
      : best;
  return selectRouteFrom(compiled, segments, index + 1, nextBest);
}

//@ pure
//@ inline-ensures
export function selectRoute(
  compiled: readonly CompiledRoute[],
  segments: readonly string[],
): CompiledRoute | null {
  //@ verify
  //@ ensures \result === null <==> forall(k: nat, k < compiled.length ==> matchesSegments(compiled[k], segments) === false)
  //@ ensures \result !== null ==> exists(k: nat, k < compiled.length && \result === compiled[k] && matchesSegments(compiled[k], segments) === true && forall(j: nat, j < compiled.length && matchesSegments(compiled[j], segments) === true ==> compareRanks(\result.ranks, compiled[j].ranks) <= 0))
  return selectRouteFrom(compiled, segments, 0, null);
}

export function resolveRoute(
  compiled: readonly CompiledRoute[],
  url: string,
  replace: boolean,
): ResolvedRoute {
  const parsed = parseUrl(url);
  const normalizedUrl = `${parsed.path}${parsed.search}${parsed.hash}`;
  const segments = pathSegments(parsed.path).map(decodeSegment);
  const route = selectRoute(compiled, segments);
  if (route !== null) {
    return {
      state: route.name,
      value: {
        url: normalizedUrl,
        path: parsed.path,
        params: paramsFromEntries(paramEntries(route, segments)),
        query: parsed.query,
        hash: parsed.hash,
        replace,
      },
    };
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
  routes: R & { readonly notFound?: never },
  url: string,
): RouterSnapshot<R> {
  return resolveRoute(compileRoutes(routes), url, false) as RouterSnapshot<R>;
}
