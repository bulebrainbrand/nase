import { compareRanks } from "../packages/router/src/match";

export function reflexivity(a: number[]): boolean {
  //@ verify
  //@ ensures \result === true
  const result = compareRanks(a, a);
  //@ assert result === 0
  return result === 0;
}

export function antisymmetry(a: number[], b: number[]): boolean {
  //@ verify
  //@ ensures \result === true
  const ab = compareRanks(a, b);
  const ba = compareRanks(b, a);
  //@ assert (ab < 0) === (ba > 0)
  //@ assert (ab === 0) === (ba === 0)
  //@ assert (ab > 0) === (ba < 0)
  return ab < 0 === ba > 0 && (ab === 0) === (ba === 0) && ab > 0 === ba < 0;
}

export function transitivity(a: number[], b: number[], c: number[]): boolean {
  //@ verify
  //@ ensures \result === true
  const ab = compareRanks(a, b);
  const bc = compareRanks(b, c);
  const ac = compareRanks(a, c);
  //@ assert ab <= 0 && bc <= 0 ==> ac <= 0
  return ab > 0 || bc > 0 || ac <= 0;
}

export function totality(a: number[], b: number[]): boolean {
  //@ verify
  //@ ensures \result === true
  const ab = compareRanks(a, b);
  const ba = compareRanks(b, a);
  //@ assert ab <= 0 || ba <= 0
  return ab <= 0 || ba <= 0;
}

export function pairwiseRankWinnerDoesNotDependOnArgumentOrder(a: number[], b: number[]): boolean {
  //@ verify
  //@ ensures \result === true
  const ab = compareRanks(a, b);
  const ba = compareRanks(b, a);
  const aWins = ab <= 0;
  const bWins = ba <= 0;
  //@ assert ab !== 0 ==> aWins === !bWins
  return ab === 0 || aWins === !bWins;
}

export function pairwiseRankTieLeavesWinnerToArgumentOrder(a: number[], b: number[]): boolean {
  //@ verify
  //@ ensures \result === true
  const ab = compareRanks(a, b);
  const ba = compareRanks(b, a);
  const aWins = ab <= 0;
  const bWins = ba <= 0;
  //@ assert ab === 0 ==> aWins && bWins
  return ab !== 0 || (aWins && bWins);
}
