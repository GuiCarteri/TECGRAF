import { validity } from "./core.js";
import type { Track } from "./plotting";

// Coordinates must be strictly monotonic, measured, and shared by the whole
// row. An invalid row stays blank on a configured physical time axis.
export function timeCoordinates(track: Track, row: number) {
  if (track.kind !== "VDL") return null;
  if (!track.timeName) return track.declaredTime ?? null;
  const values = track.result.data[track.timeName],
    n = track.stride;
  if (!values || track.result.strides[track.timeName] !== n || n < 2)
    return null;
  const start = row * n,
    rising = values[start + 1] > values[start];
  for (let i = 0; i < n; i++) {
    const v = values[start + i];
    if (
      validity(v) !== "Válido" ||
      (i && !(rising ? v > values[start + i - 1] : v < values[start + i - 1]))
    )
      return null;
  }
  return values.subarray(start, start + n);
}
const extents = new WeakMap<Float64Array, number[] | null>();
export function timeLimits(track: Track) {
  const values = track.timeName
    ? track.result.data[track.timeName]
    : track.declaredTime;
  if (track.kind !== "VDL" || !values) return null;
  if (!extents.has(values)) {
    let lo = Infinity,
      hi = -Infinity;
    for (const v of values)
      if (validity(v) === "Válido") {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    extents.set(values, hi > lo ? [lo, hi] : null);
  }
  return extents.get(values) ?? null;
}
export function closestTime(values: Float64Array, target: number) {
  const end = values.length - 1,
    rising = values[0] < values[end];
  if (
    target < Math.min(values[0], values[end]) ||
    target > Math.max(values[0], values[end])
  )
    return null;
  let a = 0,
    b = end;
  while (a < b) {
    const mid = (a + b) >>> 1;
    if (rising ? values[mid] < target : values[mid] > target) a = mid + 1;
    else b = mid;
  }
  return a && Math.abs(values[a - 1] - target) < Math.abs(values[a] - target)
    ? a - 1
    : a;
}
