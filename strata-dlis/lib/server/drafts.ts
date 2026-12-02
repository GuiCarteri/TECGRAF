import { z } from "zod";
import { draftSchema } from "../draft-document";
import { query } from "./db";
import { requireUser, HttpError } from "./auth";
const input = z.object({
  owner: z.string(),
  base: z.number().int().nonnegative(),
  mutation: z.uuid(),
  published: z.boolean(),
  document: draftSchema,
});
type Row = {
  draft_id: string;
  revision: number;
  mutation_id: string;
  document: string;
  published: number;
  saved_at: string;
};
function unpack(r: Row) {
  return {
    id: r.draft_id,
    revision: r.revision,
    mutation: r.mutation_id,
    document: JSON.parse(r.document),
    published: !!r.published,
    savedAt: r.saved_at,
  };
}
export async function drafts(
  request: Request,
  path: string[],
  readBody: (r: Request, n: number) => Promise<unknown>,
) {
  const [route, id, action] = path;
  if (path.length > 2) throw new HttpError("Dados inválidos.", 400);
  if (route === "shared-drafts") {
    if (request.method !== "GET" || !id)
      throw new HttpError("Registro indisponível.", 404);
    const owner = new URL(request.url).searchParams.get("author");
    const row = await query(
      "SELECT * FROM draft_versions WHERE owner_id=? AND draft_id=? ORDER BY revision DESC LIMIT 1",
      owner,
      id,
    ).first<Row>();
    if (!row?.published) throw new HttpError("Registro indisponível.", 404);
    return unpack(row);
  }
  const user = await requireUser();
  if (request.method === "GET") {
    if (!id) {
      const rows = await query(
        "SELECT v.* FROM draft_versions v WHERE v.owner_id=? AND v.revision=(SELECT MAX(revision) FROM draft_versions WHERE owner_id=v.owner_id AND draft_id=v.draft_id) ORDER BY saved_at DESC",
        user.id,
      ).all<Row>();
      return { drafts: rows.results.map(unpack) };
    }
    const rows = await query(
      "SELECT * FROM draft_versions WHERE owner_id=? AND draft_id=? ORDER BY revision DESC",
      user.id,
      id,
    ).all<Row>();
    if (!rows.results.length)
      throw new HttpError("Registro indisponível.", 404);
    return { versions: rows.results.map(unpack) };
  }
  if (request.method !== "PUT" || !z.uuid().safeParse(id).success || action)
    throw new HttpError("Dados inválidos.", 400);
  const result = input.safeParse(await readBody(request, 4_000_000));
  if (!result.success) throw new HttpError("Dados inválidos.", 400);
  const v = result.data;
  if (v.owner !== user.id) throw new HttpError("AUTH_EXPIRED", 403);
  await query(
    "INSERT OR IGNORE INTO draft_versions(owner_id,draft_id,revision,mutation_id,document,published,saved_at) SELECT ?,?,?,?,?,?,? WHERE COALESCE((SELECT MAX(revision) FROM draft_versions WHERE owner_id=? AND draft_id=?),0)=?",
    user.id,
    id,
    v.base + 1,
    v.mutation,
    JSON.stringify(v.document),
    Number(v.published),
    new Date().toISOString(),
    user.id,
    id,
    v.base,
  ).run();
  const row = await query(
    "SELECT revision FROM draft_versions WHERE owner_id=? AND draft_id=? AND mutation_id=?",
    user.id,
    id,
    v.mutation,
  ).first<{ revision: number }>();
  if (!row) throw new HttpError("DRAFT_CONFLICT", 409);
  return row;
}
