import type { PublicationFile } from "./api-types";
export function adminFileSummary(file: PublicationFile) {
  const {
    id,
    original_name,
    well,
    company,
    collection,
    status,
    publisher,
    authorization,
    review_note,
    hash,
    visibility,
  } = file;
  return {
    id,
    original_name,
    well,
    company,
    collection,
    status,
    publisher,
    authorization,
    review_note,
    hash,
    visibility,
    companies:
      file.metadata?.logicalFiles?.map((lf) => lf.origin?.company ?? "") ?? [],
  };
}
export type AdminFile = ReturnType<typeof adminFileSummary>;
