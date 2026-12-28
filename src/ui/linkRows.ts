// つなぎの所の音を、コードの行のどこに入れるか。

interface Plan {
  /** コードの行の、いつもの高さ（MIDI）。上の行から順。 */
  usual: readonly (number | undefined)[];
  /** つなぎで鳴る高さ。低い順。 */
  used: readonly number[];
}
export interface Layout {
  /** コードの行の下に足す行の数。 */
  extra: number;
  /** つなぎごとの、行の高さ。上の行から順。 */
  zones: (number | undefined)[][];
}

/** 低い順の pitches を、下から順の行へ、上下を入れ替えずに入れる。コードと同じ音は、同じ行に入れたい。 */
function fit(pitches: readonly number[], rows: readonly (number | undefined)[]): (number | undefined)[] {
  const cost = (midi: number, row: number) => {
    if (rows[row] === midi) return 0;
    const wrong = rows.filter((usual, i) => usual !== undefined && (i < row ? usual > midi : i > row && usual < midi)).length;
    return (rows.includes(midi) ? 10 : 1) + wrong;
  };
  const memo = new Map<string, { sum: number; row: number }>();
  const best = (i: number, from: number): { sum: number; row: number } => {
    if (i === pitches.length) return { sum: 0, row: -1 };
    const key = `${i}:${from}`;
    let found = memo.get(key);
    if (!found) {
      found = { sum: Infinity, row: from };
      for (let row = from; row <= rows.length - (pitches.length - i); row++) {
        const sum = cost(pitches[i]!, row) + best(i + 1, row + 1).sum;
        if (sum < found.sum) found = { sum, row };
      }
      memo.set(key, found);
    }
    return found;
  };
  const placed: (number | undefined)[] = rows.map(() => undefined);
  let row = 0;
  pitches.forEach((midi, i) => {
    row = best(i, row).row;
    placed[row++] = midi;
  });
  // 空いた行には、間に入る高さを割り当てる
  const first = placed.findIndex((midi) => midi !== undefined);
  for (let i = first - 1; i >= 0; i--) placed[i] = rows[i] !== undefined && rows[i]! < placed[i + 1]! ? rows[i] : placed[i + 1]! - 1;
  let last = placed[first]!;
  for (let i = first + 1; i < placed.length; i++) {
    if (placed[i] === undefined) {
      const above = placed.slice(i).find((midi) => midi !== undefined) ?? Infinity;
      const usual = rows[i];
      const midi = usual !== undefined && last < usual && usual < above ? usual : last + 1;
      if (midi < above) placed[i] = midi;
    }
    last = placed[i] ?? last;
  }
  return placed;
}

/** margin が0でなければ、鳴る音の上下にそれだけ足して、間の音も全部出す。 */
export function layLinks(plans: readonly Plan[], count: number, margin: number): Layout {
  const wanted = plans.map(({ used }) => {
    if (margin === 0) return used;
    const from = used[0]! - margin;
    return Array.from({ length: used.at(-1)! + margin - from + 1 }, (_, i) => from + i);
  });
  const extra = Math.max(
    0,
    ...wanted.flatMap((pitches, i) => {
      const up = [...plans[i]!.usual].reverse();
      return [pitches.length - count, ...pitches.map((midi, below) => (up.includes(midi) ? below - up.indexOf(midi) : 0))];
    }),
  );
  return {
    extra,
    zones: wanted.map((pitches, i) => fit(pitches, [...Array<undefined>(extra).fill(undefined), ...[...plans[i]!.usual].reverse()]).reverse()),
  };
}
