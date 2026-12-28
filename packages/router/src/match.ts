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

export function optionalCountIfTrailing(segments: readonly string[]): number {
  //@ verify
  //@ ensures \result === -1 || (0 <= \result && \result <= segments.length)
  //@ ensures 0 <= \result ==> forall(k: nat, k < segments.length - \result ==> isOptionalSegment(segments[k]) === false)
  //@ ensures 0 <= \result ==> forall(k: nat, segments.length - \result <= k && k < segments.length ==> isOptionalSegment(segments[k]) === true && segments[k].length > 2)
  //@ ensures \result < 0 ==> exists(i: nat, exists(j: nat, i < j && j < segments.length && isOptionalSegment(segments[i]) === true && isOptionalSegment(segments[j]) === false))
  let optionalCount = 0;
  let index = 0;
  while (index < segments.length) {
    //@ invariant 0 <= index && index <= segments.length
    //@ invariant 0 <= optionalCount && optionalCount <= index
    //@ invariant forall(k: nat, k < index - optionalCount ==> isOptionalSegment(segments[k]) === false)
    //@ invariant forall(k: nat, index - optionalCount <= k && k < index ==> isOptionalSegment(segments[k]) === true && segments[k].length > 2)
    //@ invariant optionalCount > 0 ==> index > 0 && isOptionalSegment(segments[index - 1]) === true
    //@ decreases segments.length - index
    if (isOptionalSegment(segments[index])) {
      optionalCount += 1;
    } else if (optionalCount > 0) {
      return -1;
    }
    index += 1;
  }
  return optionalCount;
}

function optionalCountForPatternSegments(
  name: string,
  pattern: string,
  segments: readonly string[],
): number {
  const optionalCount = optionalCountIfTrailing(segments);
  if (optionalCount < 0) {
    throw new Error(`Optional parameters must be trailing segments in route "${name}": ${pattern}`);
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

export type IndexedRoute = {
  readonly route: CompiledRoute;
  readonly registrationIndex: number;
};

export function compareIndexedRoutes(left: IndexedRoute, right: IndexedRoute): number {
  //@ verify
  //@ ensures \result < 0 <==> ((exists(p1: nat, p1 < left.route.ranks.length && p1 < right.route.ranks.length && forall(q2: nat, q2 < p1 ==> left.route.ranks[q2] === right.route.ranks[q2]) && left.route.ranks[p1] > right.route.ranks[p1]) || (forall(q3: nat, q3 < left.route.ranks.length && q3 < right.route.ranks.length ==> left.route.ranks[q3] === right.route.ranks[q3]) && left.route.ranks.length > right.route.ranks.length)) || ((left.route.ranks.length === right.route.ranks.length && forall(q4: nat, q4 < left.route.ranks.length ==> left.route.ranks[q4] === right.route.ranks[q4])) && left.registrationIndex < right.registrationIndex))
  //@ ensures \result === 0 <==> ((left.route.ranks.length === right.route.ranks.length && forall(q5: nat, q5 < left.route.ranks.length ==> left.route.ranks[q5] === right.route.ranks[q5])) && left.registrationIndex === right.registrationIndex)
  //@ ensures \result > 0 <==> ((exists(p6: nat, p6 < right.route.ranks.length && p6 < left.route.ranks.length && forall(q7: nat, q7 < p6 ==> right.route.ranks[q7] === left.route.ranks[q7]) && right.route.ranks[p6] > left.route.ranks[p6]) || (forall(q8: nat, q8 < right.route.ranks.length && q8 < left.route.ranks.length ==> right.route.ranks[q8] === left.route.ranks[q8]) && right.route.ranks.length > left.route.ranks.length)) || ((left.route.ranks.length === right.route.ranks.length && forall(q9: nat, q9 < left.route.ranks.length ==> left.route.ranks[q9] === right.route.ranks[q9])) && left.registrationIndex > right.registrationIndex))
  const byRanks = compareRanks(left.route.ranks, right.route.ranks);
  return byRanks !== 0 ? byRanks : left.registrationIndex - right.registrationIndex;
}

export function indexRoutes(routes: readonly CompiledRoute[]): IndexedRoute[] {
  //@ verify
  //@ ensures \result.length === routes.length
  //@ ensures forall(k: nat, k < routes.length ==> \result[k].route === routes[k] && \result[k].registrationIndex === k)
  const indexed: IndexedRoute[] = [];
  for (let index = 0; index < routes.length; index += 1) {
    //@ invariant 0 <= index && index <= routes.length
    //@ invariant indexed.length === index
    //@ invariant forall(k: nat, k < index ==> indexed[k].route === routes[k] && indexed[k].registrationIndex === k)
    //@ decreases routes.length - index
    indexed.push({ route: routes[index], registrationIndex: index });
  }
  return indexed;
}

//@ extern
export function sortIndexedRoutes(routes: readonly IndexedRoute[]): IndexedRoute[] {
  //@ ensures \result.length === routes.length
  //@ ensures forall(x: IndexedRoute, y: IndexedRoute, (exists(k: nat, k + 1 < \result.length && \result[k] === x && \result[k + 1] === y)) ==> ((exists(p101: nat, p101 < x.route.ranks.length && p101 < y.route.ranks.length && forall(q102: nat, q102 < p101 ==> x.route.ranks[q102] === y.route.ranks[q102]) && x.route.ranks[p101] > y.route.ranks[p101]) || (forall(q103: nat, q103 < x.route.ranks.length && q103 < y.route.ranks.length ==> x.route.ranks[q103] === y.route.ranks[q103]) && x.route.ranks.length > y.route.ranks.length)) || ((x.route.ranks.length === y.route.ranks.length && forall(q104: nat, q104 < x.route.ranks.length ==> x.route.ranks[q104] === y.route.ranks[q104])) && x.registrationIndex <= y.registrationIndex)))
  //@ ensures forall(k: nat, k < routes.length ==> exists(j: nat, j < \result.length && \result[j] === routes[k]))
  //@ ensures forall(k: nat, k < \result.length ==> exists(j: nat, j < routes.length && routes[j] === \result[k]))
  return [...routes].sort(compareIndexedRoutes);
}

export function unindexRoutes(indexed: readonly IndexedRoute[]): CompiledRoute[] {
  //@ verify
  //@ ensures \result.length === indexed.length
  //@ ensures forall(k: nat, k < indexed.length ==> \result[k] === indexed[k].route)
  const routes: CompiledRoute[] = [];
  for (let index = 0; index < indexed.length; index += 1) {
    //@ invariant 0 <= index && index <= indexed.length
    //@ invariant routes.length === index
    //@ invariant forall(k: nat, k < index ==> routes[k] === indexed[k].route)
    //@ decreases indexed.length - index
    routes.push(indexed[index].route);
  }
  return routes;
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
  const compiled = Object.keys(routes).map((name) => {
    assertNoPercentParam(name, routes[name]);
    return compileRoute(name, routes[name]);
  });
  return unindexRoutes(sortIndexedRoutes(indexRoutes(compiled)));
}

export function matchesSegments(route: CompiledRoute, segments: readonly string[]): boolean {
  //@ verify
  //@ ensures \result === true <==> (segments.length <= route.segments.length && segments.length >= route.segments.length - route.optionalCount && forall(k: nat, k < segments.length && route.segments[k].kind === "static" ==> route.segments[k].value === segments[k]))
  if (
    segments.length > route.segments.length ||
    segments.length < route.segments.length - route.optionalCount
  ) {
    return false;
  }
  for (let index = 0; index < segments.length; index += 1) {
    //@ invariant 0 <= index && index <= segments.length
    //@ invariant forall(k: nat, k < index && route.segments[k].kind === "static" ==> route.segments[k].value === segments[k])
    //@ decreases segments.length - index
    const pattern = route.segments[index];
    if (pattern.kind === "static" && pattern.value !== segments[index]) {
      return false;
    }
  }
  return true;
}

export type ParamEntry = {
  readonly name: string;
  readonly value: string;
  readonly position: number;
};

export function paramEntries(route: CompiledRoute, segments: readonly string[]): ParamEntry[] {
  //@ verify
  //@ requires segments.length <= route.segments.length
  //@ ensures \result.length <= segments.length
  //@ ensures forall(i: nat, i < \result.length ==> 0 <= \result[i].position && \result[i].position < segments.length && route.segments[\result[i].position].kind === "param" && \result[i].name === route.segments[\result[i].position].name && \result[i].value === segments[\result[i].position])
  //@ ensures forall(i: nat, 0 < i && i < \result.length ==> \result[i - 1].position < \result[i].position)
  //@ ensures forall(k: nat, k < segments.length && route.segments[k].kind === "param" ==> exists(i: nat, i < \result.length && \result[i].position === k))
  const entries: ParamEntry[] = [];
  const positions: number[] = [];
  for (let index = 0; index < segments.length; index += 1) {
    //@ invariant 0 <= index && index <= segments.length
    //@ invariant entries.length <= index
    //@ invariant positions.length === entries.length
    //@ invariant forall(i: nat, i < entries.length ==> 0 <= positions[i] && positions[i] < index && route.segments[positions[i]].kind === "param" && entries[i].name === route.segments[positions[i]].name && entries[i].value === segments[positions[i]] && entries[i].position === positions[i])
    //@ invariant forall(i: nat, 0 < i && i < positions.length ==> positions[i - 1] < positions[i])
    //@ invariant forall(k: nat, k < index && route.segments[k].kind === "param" ==> positions.includes(k))
    //@ decreases segments.length - index
    const pattern = route.segments[index];
    if (pattern.kind === "param") {
      entries.push({ name: pattern.name, value: segments[index], position: index });
      positions.push(index);
    }
  }
  return entries;
}

function paramsFromEntries(entries: readonly ParamEntry[]): Record<string, string> {
  const params = Object.create(null) as Record<string, string>;
  for (const entry of entries) {
    params[entry.name] = entry.value;
  }
  return params;
}

export function firstMatchIndex(
  compiled: readonly CompiledRoute[],
  segments: readonly string[],
): number {
  //@ verify
  //@ requires forall(i: nat, i < compiled.length ==> forall(j: nat, i < j && j < compiled.length ==> (exists(p: nat, p < compiled[i].ranks.length && p < compiled[j].ranks.length && forall(q: nat, q < p ==> compiled[i].ranks[q] === compiled[j].ranks[q]) && compiled[i].ranks[p] > compiled[j].ranks[p]) || (forall(q: nat, q < compiled[i].ranks.length && q < compiled[j].ranks.length ==> compiled[i].ranks[q] === compiled[j].ranks[q]) && compiled[i].ranks.length >= compiled[j].ranks.length))))
  //@ ensures \result >= -1
  //@ ensures \result === -1 <==> forall(k: nat, k < compiled.length ==> !(segments.length <= compiled[k].segments.length && segments.length >= compiled[k].segments.length - compiled[k].optionalCount && forall(j: nat, j < segments.length && compiled[k].segments[j].kind === "static" ==> compiled[k].segments[j].value === segments[j])))
  //@ ensures \result >= 0 ==> \result < compiled.length && (segments.length <= compiled[\result].segments.length && segments.length >= compiled[\result].segments.length - compiled[\result].optionalCount && forall(j: nat, j < segments.length && compiled[\result].segments[j].kind === "static" ==> compiled[\result].segments[j].value === segments[j])) && forall(k: nat, k < \result ==> !(segments.length <= compiled[k].segments.length && segments.length >= compiled[k].segments.length - compiled[k].optionalCount && forall(j: nat, j < segments.length && compiled[k].segments[j].kind === "static" ==> compiled[k].segments[j].value === segments[j])))
  //@ ensures \result >= 0 ==> forall(k: nat, k < compiled.length && (segments.length <= compiled[k].segments.length && segments.length >= compiled[k].segments.length - compiled[k].optionalCount && forall(j: nat, j < segments.length && compiled[k].segments[j].kind === "static" ==> compiled[k].segments[j].value === segments[j])) ==> (exists(p: nat, p < compiled[\result].ranks.length && p < compiled[k].ranks.length && forall(q: nat, q < p ==> compiled[\result].ranks[q] === compiled[k].ranks[q]) && compiled[\result].ranks[p] > compiled[k].ranks[p]) || (forall(q: nat, q < compiled[\result].ranks.length && q < compiled[k].ranks.length ==> compiled[\result].ranks[q] === compiled[k].ranks[q]) && compiled[\result].ranks.length >= compiled[k].ranks.length)))
  for (let index = 0; index < compiled.length; index += 1) {
    //@ invariant 0 <= index && index <= compiled.length
    //@ invariant forall(k: nat, k < index ==> !(segments.length <= compiled[k].segments.length && segments.length >= compiled[k].segments.length - compiled[k].optionalCount && forall(j: nat, j < segments.length && compiled[k].segments[j].kind === "static" ==> compiled[k].segments[j].value === segments[j])))
    //@ decreases compiled.length - index
    if (matchesSegments(compiled[index], segments)) {
      return index;
    }
  }
  return -1;
}

export function resolveRoute(
  compiled: readonly CompiledRoute[],
  url: string,
  replace: boolean,
): ResolvedRoute {
  const parsed = parseUrl(url);
  const normalizedUrl = `${parsed.path}${parsed.search}${parsed.hash}`;
  const segments = pathSegments(parsed.path).map(decodeSegment);
  const winnerIndex = firstMatchIndex(compiled, segments);
  if (winnerIndex >= 0) {
    const route = compiled[winnerIndex];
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
  routes: R & ValidRoutes<R>,
  url: string,
): RouterSnapshot<R> {
  return resolveRoute(compileRoutes(routes), url, false) as RouterSnapshot<R>;
}
