/**
 * Points round the edge of a pill, evenly spaced by distance, for something that
 * travels it at one pace. `at` runs 0 to 1; `x` and `y` are where it is then.
 */
export function pillPath(width: number, height: number, perEnd = 10): { at: number[]; x: number[]; y: number[] } {
  const r = height / 2;
  const flat = Math.max(0, width - height);
  const end = Math.PI * r;
  const round = 2 * (flat + end);
  const points: [number, number, number][] = [[0, r, 0], [flat, r + flat, 0]];
  for (let i = 1; i <= perEnd; i++) {
    const a = (Math.PI * i) / perEnd;
    points.push([flat + (end * i) / perEnd, r + flat + r * Math.sin(a), r - r * Math.cos(a)]);
  }
  points.push([2 * flat + end, r, height]);
  for (let i = 1; i <= perEnd; i++) {
    const a = (Math.PI * i) / perEnd;
    points.push([2 * flat + end + (end * i) / perEnd, r - r * Math.sin(a), r + r * Math.cos(a)]);
  }
  return { at: points.map((p) => p[0] / round), x: points.map((p) => p[1]), y: points.map((p) => p[2]) };
}
