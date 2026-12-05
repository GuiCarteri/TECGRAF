import { validity } from "./core.js";
const refKey = (ref) => ref && [ref.origin, ref.copy, ref.name].join("/");
const micros = (unit) =>
  ({ s: 1e6, ms: 1e3, us: 1, µs: 1, μs: 1 })[unit?.trim().toLowerCase()];

// Resolve the channel's AXIS object reference within its own logical file.
export function declaredTimeAxes(sets) {
  const axes = new Map();
  for (const set of sets)
    if (set.type === "AXIS") {
      for (const obj of set.objects) axes.set(refKey(obj.name), obj);
    }
  const byChannel = new Map();
  for (const set of sets)
    if (set.type === "CHANNEL") {
      for (const obj of set.objects) {
        const refs =
          obj.attributes.find((a) => a.label === "AXIS")?.value ?? [];
        if (refs.length !== 1) continue;
        const axis = axes.get(refKey(refs[0]));
        const coordinates = axis?.attributes.find(
          (a) => a.label === "COORDINATES",
        );
        const factor = micros(coordinates?.units);
        if (!factor || !coordinates.value?.length) continue;
        const values = coordinates.value;
        if (
          !values.every(
            (v) => typeof v === "number" && validity(v) === "Válido",
          )
        )
          continue;
        const n = obj.attributes
          .find((a) => a.label === "DIMENSION")
          ?.value?.reduce((a, b) => a * b, 1);
        const spacing = axis.attributes.find((a) => a.label === "SPACING");
        const step = spacing?.value?.[0],
          stepFactor = micros(spacing?.units);
        let times;
        if (values.length === n) times = values.map((v) => v * factor);
        else if (
          values.length === 1 &&
          n > 1 &&
          n <= 1000000 &&
          stepFactor &&
          typeof step === "number" &&
          step !== 0 &&
          validity(step) === "Válido"
        )
          times = Array.from(
            { length: n },
            (_, i) => values[0] * factor + i * step * stepFactor,
          );
        if (
          times?.length > 1 &&
          times.every(
            (v, i) =>
              i === 0 ||
              (times[1] > times[0] ? v > times[i - 1] : v < times[i - 1]),
          )
        )
          byChannel.set(refKey(obj.name), times);
      }
    }
  return byChannel;
}
