import { query } from "./db";
import type { Branch, TreeIndex } from "../model/well-tree";
export async function wellTreeIndex(owner: string): Promise<TreeIndex> {
  const [branches, interpretations, reports] = await Promise.all([
    query(
      `SELECT f.id AS fileId,f.original_name AS name,f.hash,CAST(l.key AS INTEGER) AS "index",
      w.id AS wellId, coalesce(w.name,nullif(trim(json_extract(l.value,'$.origin.wellName')),''),nullif(trim(f.well),'')) AS well
      FROM files f LEFT JOIN file_wells link ON link.file_id=f.id
      LEFT JOIN wells w ON w.id=link.well_id AND w.owner_id=? AND w.origin='manual',
      json_each(CASE WHEN json_valid(f.metadata) THEN f.metadata ELSE '{}' END,'$.logicalFiles') l
      WHERE f.status!='deleting' AND (f.owner_id=? OR (f.status='validated' AND f.visibility='public'))
      ORDER BY well,f.original_name,f.id,CAST(l.key AS INTEGER)`,
      owner,
      owner,
    ).all<Branch>(),
    query(
      "SELECT name,hash,updated_at FROM analyses WHERE owner_id=? ORDER BY updated_at DESC",
      owner,
    ).all<{ name: string; hash: string; updated_at: string }>(),
    query(
      "SELECT title,source_hash,created_at FROM reports WHERE owner_id=? ORDER BY created_at DESC",
      owner,
    ).all<{ title: string; source_hash: string; created_at: string }>(),
  ]);
  return {
    branches: branches.results,
    interpretations: interpretations.results,
    reports: reports.results,
  };
}
