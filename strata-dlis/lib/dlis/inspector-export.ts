import { csvCell } from "./core.js";
import type { DecodedFrame, FrameMetadata } from "./types";

export function downloadLocal(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function channelCSV(result: DecodedFrame, frame: FrameMetadata, name: string, depth: string | null) {
  const stride = result.strides[name];
  const label = (key: string) => {
    const unit = frame.channels.find(c => c.name === key)?.units;
    return unit ? key + " [" + unit + "]" : key;
  };
  const head = ["frame_number", ...(depth ? [label(depth)] : []),
    ...Array.from({ length: stride }, (_, col) => label(name) + (stride > 1 ? "[" + col + "]" : ""))];
  const parts = ["\uFEFF" + head.map(csvCell).join(",") + "\r\n"];
  let rows: string[] = [];
  for (let i = 0; i < result.frameCount; i++) {
    const source = result.data[name].subarray(i * stride, (i + 1) * stride);
    rows.push([result.frameNumbers[i], ...(depth ? [result.data[depth][i]] : []), ...source].join(","));
    if (rows.length === 1024 || i + 1 === result.frameCount) {
      parts.push(rows.join("\r\n") + "\r\n");
      rows = [];
    }
  }
  return new Blob(parts, { type: "text/csv;charset=utf-8" });
}
