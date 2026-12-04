import { z } from "zod";
import type { LogicalFile } from "./file-model";

const label = z.string().max(4096).nullable();
const channel = z.object({ name: label, unit: label });
const frame = z.object({ name: label, curves: z.array(channel) });
const logical = z.object({ name: label, well: label, frames: z.array(frame) });
const file = z.object({
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  name: z.string().max(4096),
  logicalFiles: z.array(logical).min(1),
});
export const treeBundle = z.object({
  format: z.literal("strata-well-tree/1"),
  files: z.array(file).min(1),
});
export type TreeFile = z.infer<typeof file>;
export type Branch = {
  hash: string;
  name: string;
  index: number;
  well: string | null;
  wellId?: string | null;
  fileId?: string;
};
export type TreeIndex = {
  branches: Branch[];
  interpretations: { hash: string; name: string; updated_at: string }[];
  reports: { source_hash: string; title: string; created_at: string }[];
};
export const wellKey = (b: Pick<Branch, "well" | "wellId">) =>
  JSON.stringify([b.wellId ?? null, b.well]);
export function compactTree(
  hash: string,
  name: string,
  files: LogicalFile[],
): TreeFile {
  return {
    hash,
    name,
    logicalFiles: files.map((lf) => {
      const origin = lf.origin as { wellName?: unknown } | null;
      return {
        name: lf.name?.trimEnd() ?? null,
        well:
          typeof origin?.wellName === "string"
            ? origin.wellName.trim() || null
            : null,
        frames: lf.frames.map((f) => ({
          name: f.name,
          curves: f.curves.map((c) => ({ name: c.name, unit: c.units })),
        })),
      };
    }),
  };
}
