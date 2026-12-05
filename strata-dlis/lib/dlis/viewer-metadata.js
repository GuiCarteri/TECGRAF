import { declaredTimeAxes } from "./declared-axis.js";
import { duplicateNames } from "../vendor/dlis-parser/parser.js";
import { extractMetadata, validity } from "./core.js";

// One pass through each numeric frame. The observer retains aggregates only,
// so measuring a waveform does not allocate a second copy of its samples.
/** @param {import("../vendor/dlis-parser/index.js").DLISFile} parsed @param {((done:number,total:number)=>void)} [progress] */
export function viewerMetadata(parsed, progress) {
  const metadata = extractMetadata(parsed);
  metadata.storageLabel = parsed.sul;
  const total = metadata.logicalFiles.reduce(
    (sum, lf) => sum + lf.frames.length,
    0,
  );
  let done = 0;
  for (const lf of metadata.logicalFiles) {
    const source = parsed.logicalFiles[lf.index];
    lf.objectSets = source.objectSets;
    const axes = declaredTimeAxes(source.objectSets);
    lf.channelCount = source.channels.size;
    for (const frame of lf.frames) {
      const duplicates = duplicateNames(frame.channels);
      for (const channel of frame.channels) {
        if (axes.has(channel.key))
          channel.timeCoordinatesUs = axes.get(channel.key);
        if (duplicates.has(channel.name)) {
          channel.mnemonic = channel.name;
          channel.name = channel.key;
        }
      }
      const byKey = new Map(
        frame.channels.map((channel) => [
          channel.key,
          {
            count: 0,
            missing: 0,
            min: null,
            max: null,
            sentinels: new Set(),
          },
        ]),
      );
      try {
        const decoded = source.frames.get(frame.key).decode({
          qualify: true,
          observe(key, value) {
            const s = byKey.get(key);
            s.count++;
            if (typeof value !== "number") {
              if (value == null) s.missing++;
              return;
            }
            if (validity(value) !== "Válido") {
              s.missing++;
              if (Number.isFinite(value)) s.sentinels.add(value);
            } else {
              if (s.min === null || value < s.min) s.min = value;
              if (s.max === null || value > s.max) s.max = value;
            }
          },
        });
        frame.sampleCount = decoded?.frameCount ?? 0;
        for (const channel of frame.channels) {
          const s = byKey.get(channel.key);
          channel.statistics = { ...s, sentinels: [...s.sentinels] };
        }
      } catch (error) {
        frame.readError = error.message;
      }
      done++;
      progress?.(done, total);
    }
  }
  return metadata;
}
