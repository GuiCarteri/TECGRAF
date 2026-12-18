import { drafts } from "./drafts";
import type { PublicationFile, UserProfile } from "../api-types";
import { z } from "zod";
import { readWellAssessment } from "../model/well-assessment";
import { modelHandler } from "./model-handlers";
import { validateRegions } from "../dlis/regions";
import { hasRefresh } from "./provider";
import { publicCatalog } from "./public-catalog";
import { authHandler } from "./auth-handlers";
import { query, bucket, database } from "./db";
import { HttpError, currentUser, requireUser, sameOrigin } from "./auth";
import { audit } from "./security";
import {
  mayRead,
  companyMatches,
  validateHeader,
  catalogTypes,
  catalogDepthLabel,
} from "../dlis/core.js";
const now = () => new Date().toISOString(),
  uuid = () => crypto.randomUUID();
const str = (x: unknown, max = 400) =>
  typeof x === "string" ? x.trim().slice(0, max) : "";
const hashOk = (h: unknown) =>
  typeof h === "string" && /^[a-f0-9]{64}$/.test(h);
function fileVisibility(value: unknown) {
  if (value === "public" || value === "unlisted" || value === "private")
    return value;
  throw new HttpError("Dados inválidos.");
}
const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
type FileJsonColumns = { types: string; metadata?: string };
type StoredFile = FileJsonColumns & {
  hash: string;
  status: string;
  object_key: string;
  original_name: string;
  owner_id: string;
  visibility: string;
};
type StoredUpload = {
  cancelled: number;
  object_key: string;
  upload_id: string;
  size: number;
  hash: string;
  name: string;
};

// A publicação aceita metadados de versões anteriores e preserva os campos técnicos da fonte.
const uploadMetadata = z.looseObject({
  version: z.literal("V1.00"),
  hash: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  warnings: z.array(z.string()).optional(),
  thumbnail: z
    .object({
      frame: z.string().max(512),
      lf: z.number().int().nonnegative(),
      channel: z.string().max(255),
      unit: z.string().max(255),
      points: z.array(z.tuple([z.number(), z.number()]).nullable()).max(132),
    })
    .nullish(),
  validation: z
    .array(
      z.looseObject({
        lf: z.number().int().nonnegative(),
        frame: z.string(),
        ok: z.boolean(),
        samples: z.number().int().nonnegative().optional(),
        depthRangeMeters: z
          .tuple([z.number(), z.number()])
          .refine(([lo, hi]) => lo <= hi)
          .nullish(),
      }),
    )
    .optional(),
  logicalFiles: z.array(
    z.looseObject({
      origin: z.looseObject({ company: z.string().nullish() }).nullish(),
      frames: z.array(
        z.looseObject({
          channels: z.array(z.looseObject({ kind: z.string().optional() })),
        }),
      ),
    }),
  ),
});

const parseFile = <T extends FileJsonColumns>(f: T) => ({
  ...f,
  types: JSON.parse(f.types || "[]"),
  metadata: f.metadata ? JSON.parse(f.metadata) : undefined,
});
export async function listAdminFiles() {
  type Row = Omit<PublicationFile, "types" | "metadata"> & FileJsonColumns;
  const { results } = await query("SELECT * FROM files WHERE status NOT IN ('draft','deleting') ORDER BY created_at DESC LIMIT 500").all<Row>();
  return results.map(parseFile);
}
export async function listAdminUsers() {
  return (await query("SELECT * FROM users ORDER BY created_at DESC LIMIT 500").all<UserProfile>()).results;
}
async function body(req: Request, limit = 5_000_000) {
  const text = await req.text();
  if (text.length > limit)
    throw new HttpError("Conteúdo excede o limite permitido.", 413);
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw new Error("Invalid body");
    return parsed;
  } catch {
    throw new HttpError("Dados inválidos.");
  }
}
async function fileById(id: string, user: UserProfile) {
  const f = await query(
    "SELECT * FROM files WHERE id=?",
    id,
  ).first<StoredFile>();
  if (!f || !mayRead(f, user))
    throw new HttpError("Arquivo não encontrado ou sem permissão.", 404);
  return f;
}
async function draftOf(id: string, ownerId: string) {
  const f = await query(
    "SELECT * FROM files WHERE id=? AND owner_id=? AND status='draft'",
    id,
    ownerId,
  ).first<StoredFile & { metadata: string; company?: string; collection?: string }>();
  if (!f) throw new HttpError("Rascunho não encontrado.", 404);
  return f;
}
export async function handle(request: Request, path: string[]) {
  const requestId = crypto.randomUUID().slice(0, 8);
  try {
    if (request.method !== "GET") sameOrigin(request);
    const [route, id, action] = path,
      url = new URL(request.url);
    if (route === "auth") return authHandler(request, id);
    if (route === "drafts" || route === "shared-drafts") return json(await drafts(request,path,body));
    const model = await modelHandler(request, path);
    if (model !== undefined) return json(model);
    if (route === "me" && request.method === "GET") {
      const user = await currentUser();
      if (!user && (await hasRefresh()))
        throw new HttpError("AUTH_EXPIRED", 401);
      return json({ user });
    }
    if (route === "files" && request.method === "GET" && !id) {
      return json(await publicCatalog(url.searchParams));
    }
    if (route === "files" && id && request.method === "GET") {
      const user = await requireUser();
      const f = await fileById(id, user);
      if (action === "content") {
        const o = await bucket().get(f.object_key);
        if (!o) throw new HttpError("Arquivo indisponível.", 404);
        return new Response(o.body, {
          headers: {
            "Content-Type": "application/octet-stream",
            "Content-Length": String(o.size),
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition":
              "attachment; filename*=UTF-8''" +
              encodeURIComponent(f.original_name),
          },
        });
      }
      return json({ file: parseFile(f) });
    }
    if (
      route === "files" &&
      id &&
      action === "reindex" &&
      request.method === "POST"
    ) {
      await requireUser(["admin"]);
      const { metadata } = await body(request);
      const parsed = uploadMetadata.safeParse(metadata);
      if (
        !parsed.success ||
        !parsed.data.hash ||
        !parsed.data.validation?.some((v) => v.ok)
      )
        throw new HttpError("Metadados de reindexação inválidos.");
      const m = parsed.data;
      const saved = await query(
        "UPDATE files SET metadata=?,types=?,depth_label=? WHERE id=? AND hash=? AND status NOT IN ('draft','deleting')",
        JSON.stringify(m),
        JSON.stringify(catalogTypes(m.logicalFiles)),
        catalogDepthLabel(m.validation),
        id,
        m.hash,
      ).run();
      if (!saved.meta.changes)
        throw new HttpError(
          "Arquivo não encontrado ou SHA-256 divergente.",
          409,
        );
      return json({ ok: true });
    }
    if (route === "files" && id && !action && request.method === "PATCH") {
      const user = await requireUser(["publisher", "admin"]);
      await draftOf(id, user.id);
      const b = await body(request);
      const sets: string[] = [],
        vals: string[] = [];
      for (const k of ["well", "field", "company", "collection", "run"])
        if (b[k] !== undefined) {
          sets.push(k + "=?");
          vals.push(str(b[k]));
        }
      if (b.location !== undefined) {
        sets.push("location=?");
        vals.push(
          ["onshore", "offshore"].includes(b.location) ? b.location : "unknown",
        );
      }
      if (b.visibility !== undefined) {
        sets.push("visibility=?");
        vals.push(fileVisibility(b.visibility));
      }
      if (sets.length) {
        const updated = await query(
          "UPDATE files SET " + sets.join(",") + " WHERE id=? AND owner_id=? AND status='draft'",
          ...vals,
          id,
          user.id,
        ).run();
        if (!updated.meta.changes) throw new HttpError("Rascunho não encontrado.", 404);
      }
      return json({ ok: true });
    }
    if (
      route === "files" &&
      id &&
      action === "submit" &&
      request.method === "POST"
    ) {
      const user = await requireUser(["publisher", "admin"]);
      const f = await draftOf(id, user.id);
      const b = await body(request);
      if (b.authorized !== true || b.confirmed !== true)
        throw new HttpError(
          "Confirme os metadados, a empresa e a autorização.",
        );
      const company = str(b.company) || f.company || "";
      const collection = str(b.collection) || f.collection || "";
      if (!company || !collection)
        throw new HttpError("Informe a empresa e a coleção para enviar.");
      const m = JSON.parse(f.metadata || "{}");
      const origins = (m.logicalFiles || [])
        .map((lf: { origin?: { company?: string } }) => lf.origin?.company)
        .filter(Boolean) as string[];
      const status =
        origins.length > 0 &&
        origins.every((c) => companyMatches(c, company)) &&
        !m.warnings?.length
          ? "pending"
          : "review";
      const submitted = await query(
        "UPDATE files SET status=?,company=?,collection=?,authorization=1 WHERE id=? AND owner_id=? AND status='draft'",
        status,
        company,
        collection,
        id,
        user.id,
      ).run();
      if (!submitted.meta.changes) throw new HttpError("Rascunho não encontrado.", 404);
      return json({ id, status });
    }
    if (route === "files" && id && !action && request.method === "DELETE") {
      const user = await requireUser();
      // D1 and R2 cannot share a transaction. Hide first and retain the key
      // until removal succeeds, so a failed request can safely be retried.
      const file = await query(
        "UPDATE files SET status='deleting' WHERE id=? AND (owner_id=? OR (?='admin' AND status!='draft' AND authorization=1)) RETURNING object_key",
        id,
        user.id,
        user.role,
      ).first<{ object_key: string }>();
      if (!file)
        throw new HttpError("Arquivo não encontrado ou sem permissão.", 404);
      await bucket().delete(file.object_key);
      await database().batch([
        query("UPDATE history SET file_id=NULL WHERE file_id=?", id),
        query("DELETE FROM files WHERE id=?", id),
      ]);
      return json({ ok: true });
    }
    if (route === "uploads" && request.method === "POST" && !id) {
      const user = await requireUser(["publisher", "admin"]),
        b = await body(request);
      if (
        typeof b.name !== "string" ||
        b.name.length > 400 ||
        !/\.dlis$/i.test(b.name) ||
        !hashOk(b.hash) ||
        !Number.isInteger(b.size) ||
        b.size < 84 ||
        b.size > 512 * 1024 * 1024
      )
        throw new HttpError("Envie um DLIS de até 512 MB.");
      if (await query("SELECT id FROM files WHERE hash=?", b.hash).first())
        throw new HttpError(
          "Este arquivo já foi enviado (SHA-256 idêntico).",
          409,
        );
      const uid = uuid(),
        key = "dlis/" + uid;
      const upload = await bucket().createMultipartUpload(key, {
        httpMetadata: { contentType: "application/octet-stream" },
      });
      try {
        await query(
          "INSERT INTO uploads (id,owner_id,object_key,upload_id,name,size,hash,created_at) VALUES (?,?,?,?,?,?,?,?)",
          uid,
          user.id,
          key,
          upload.uploadId,
          str(b.name),
          b.size,
          b.hash,
          now(),
        ).run();
      } catch (error) {
        await upload.abort().catch(() => {});
        throw error;
      }
      return json({ id: uid });
    }
    if (route === "uploads" && id) {
      const user = await requireUser(["publisher", "admin"]);
      const row = await query(
        "SELECT * FROM uploads WHERE id=? AND owner_id=?",
        id,
        user.id,
      ).first<StoredUpload>();
      if (!row) {
        if (request.method === "POST" && action === "complete") {
          const saved = await query(
            "SELECT id,status FROM files WHERE id=? AND owner_id=?",
            id,
            user.id,
          ).first();
          if (saved) return json(saved);
        }
        throw new HttpError("Envio não encontrado.", 404);
      }
      const upload = bucket().resumeMultipartUpload(
        row.object_key,
        row.upload_id,
      );
      if (request.method === "DELETE") {
        const claim = await query(
          "UPDATE uploads SET cancelled=1 WHERE id=? AND NOT EXISTS(SELECT 1 FROM files WHERE object_key=?)",
          id,
          row.object_key,
        ).run();
        if (claim.meta.changes) {
          await upload.abort().catch(() => {});
          await bucket().delete(row.object_key);
          await query(
            "DELETE FROM uploads WHERE id=? AND cancelled=1",
            id,
          ).run();
        }
        return json({ ok: true });
      }
      if (row.cancelled) throw new HttpError("Envio interrompido.", 410);
      if (request.method === "PUT" && action === "part") {
        const n = Number(url.searchParams.get("n"));
        if (!Number.isInteger(n) || n < 1 || n > 64)
          throw new HttpError("Parte inválida.");
        const bytes = await request.arrayBuffer();
        const expected = Math.min(
          8 * 1024 * 1024,
          row.size - (n - 1) * 8 * 1024 * 1024,
        );
        if (bytes.byteLength !== expected || expected <= 0)
          throw new HttpError("Tamanho da parte inválido.");
        if (n === 1) {
          try {
            validateHeader(bytes);
          } catch {
            throw new HttpError("Arquivo não parece ser DLIS RP66 V1.");
          }
        }
        return json(await upload.uploadPart(n, bytes));
      }
      if (request.method === "POST" && action === "complete") {
        const b = await body(request);
        const parsed = uploadMetadata.safeParse(b.metadata);
        const draft = b.draft === true;
        const visibility = fileVisibility(b.visibility === undefined ? "private" : b.visibility);
        if (JSON.stringify(b.metadata ?? null).length > 1_500_000)
          throw new HttpError(
            "Metadados do arquivo excedem o limite permitido.",
            413,
          );
        if (
          (!draft && (b.authorized !== true || b.confirmed !== true)) ||
          !parsed.success ||
          !parsed.data.logicalFiles.some((lf) =>
            lf.frames.some((f) => f.channels.length > 0),
          ) ||
          (parsed.data.validation &&
            !parsed.data.validation.some(
              (v) => v.ok && (v.samples ?? 0) > 0,
            )) ||
          (!draft && (!str(b.collection) || !str(b.company)))
        )
          throw new HttpError(
            "Confirme os metadados, a empresa e a autorização.",
          );
        if (
          !Array.isArray(b.parts) ||
          b.parts.length !== Math.ceil(row.size / (8 * 1024 * 1024))
        )
          throw new HttpError("Envio incompleto.");
        const m = parsed.data;
        if (m.hash && m.hash !== row.hash)
          throw new HttpError("SHA-256 divergente: o arquivo não foi aceito.");
        const alreadyStored = await bucket().head(row.object_key);
        const object =
          alreadyStored ||
          (await upload.complete(b.parts).catch(async (error) => {
            const completed = await bucket().head(row.object_key);
            if (!completed) throw error;
            return completed;
          }));
        const downloaded = await bucket().get(row.object_key);
        if (!downloaded || object.size !== row.size)
          throw new HttpError("Arquivo incompleto.");
        // SHA-256 nativo (DigestStream): não consome CPU de JavaScript do Worker.
        const digestStream = new (
          crypto as unknown as {
            DigestStream: new (algorithm: string) => WritableStream<Uint8Array> & {
              digest: Promise<ArrayBuffer>;
            };
          }
        ).DigestStream("SHA-256");
        await downloaded.body.pipeTo(digestStream);
        const actual = Array.from(new Uint8Array(await digestStream.digest))
          .map((v) => v.toString(16).padStart(2, "0"))
          .join("");
        if (actual !== row.hash) {
          await bucket().delete(row.object_key);
          await query("DELETE FROM uploads WHERE id=?", id).run();
          throw new HttpError("SHA-256 divergente: o arquivo não foi aceito.");
        }
        const origins = m.logicalFiles
          .map((lf) => lf.origin?.company)
          .filter(Boolean);
        const match =
          origins.length > 0 &&
          origins.every((c) => companyMatches(c, b.company));
        const status = draft
          ? "draft"
          : match && !m.warnings?.length
            ? "pending"
            : "review";
        const types = catalogTypes(m.logicalFiles);
        try {
          const [inserted] = await database().batch([
            query(
              "INSERT INTO files (id,hash,owner_id,publisher,original_name,size,object_key,well,field,company,collection,run,location,types,depth_label,metadata,status,visibility,authorization,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM uploads WHERE id=? AND cancelled=0)",
              id,
              actual,
              user.id,
              user.name,
              row.name,
              row.size,
              row.object_key,
              str(b.well),
              str(b.field),
              str(b.company),
              str(b.collection),
              str(b.run),
              ["onshore", "offshore"].includes(b.location)
                ? b.location
                : "unknown",
              JSON.stringify(types),
              m.validation
                ? catalogDepthLabel(m.validation)
                : str(b.depthLabel),
              JSON.stringify(m),
              status,
              visibility,
              draft ? 0 : 1,
              now(),
              id,
            ),
            query("DELETE FROM uploads WHERE id=? AND cancelled=0", id),
          ]);
          if (!inserted.meta.changes) {
            const saved = await query(
              "SELECT id,status FROM files WHERE id=? AND hash=?",
              id,
              actual,
            ).first();
            if (saved) return json(saved);
            await bucket().delete(row.object_key);
            throw new HttpError("Envio interrompido.", 410);
          }
        } catch (error) {
          const existing = await query(
            "SELECT id,hash,status,object_key FROM files WHERE hash=? OR id=? ORDER BY id=? DESC LIMIT 1",
            actual,
            id,
            id,
          ).first<{
            id: string;
            hash: string;
            status: string;
            object_key: string;
          }>();
          if (!existing) throw error;
          if (existing.id === id && existing.hash === actual)
            return json({ id, status: existing.status });
          if (existing.object_key !== row.object_key) {
            await bucket().delete(row.object_key);
            await query("DELETE FROM uploads WHERE id=?", id).run();
          }
          throw new HttpError(
            "Este arquivo já foi enviado (SHA-256 idêntico).",
            409,
          );
        }
        return json({ id, status });
      }
    }
    if (route === "analyses") {
      const user = await requireUser();
      if (request.method === "GET") {
        const hash = url.searchParams.get("hash");
        const r = hash
          ? await query(
              "SELECT * FROM analyses WHERE owner_id=? AND hash=? ORDER BY updated_at DESC",
              user.id,
              hash,
            ).all<{ points?: string; settings?: string }>()
          : await query(
              "SELECT id,hash,file_name,name,updated_at FROM analyses WHERE owner_id=? ORDER BY updated_at DESC LIMIT 200",
              user.id,
            ).all<{ points?: string; settings?: string }>();
        return json({
          analyses: r.results.map((a) => ({
            ...a,
            points: a.points ? JSON.parse(a.points) : undefined,
            settings: a.settings ? JSON.parse(a.settings) : undefined,
          })),
        });
      }
      if (request.method === "POST") {
        const b = await body(request);
        if (
          !hashOk(b.hash) ||
          !Array.isArray(b.points) ||
          b.points.length > 5000 ||
          !str(b.name)
        )
          throw new HttpError("Análise inválida ou mais de 5.000 pontos.");
        for (const p of b.points) {
          if (
            p.fileHash !== b.hash ||
            !Number.isInteger(p.sampleIndex) ||
            p.sampleIndex < 0 ||
            !Number.isInteger(p.componentIndex) ||
            p.componentIndex < 0 ||
            typeof p.channel !== "string" ||
            !(typeof p.rawValue === "number" || p.rawValue === null)
          )
            throw new HttpError("Ponto sem referência válida ao array.");
        }
        if (
          b.settings?.wellAssessment !== undefined &&
          !readWellAssessment(b.settings.wellAssessment, b.hash)
        )
          throw new HttpError("Dados inválidos.");
        if (b.settings?.regions !== undefined) {
          try {
            b.settings.regions = validateRegions(b.settings.regions, b.hash);
          } catch {
            throw new HttpError("Marcações inválidas / Invalid annotations");
          }
        }
        const aid = str(b.id) || uuid();
        const existing = await query(
          "SELECT owner_id,hash FROM analyses WHERE id=?",
          aid,
        ).first<{ owner_id: string; hash: string }>();
        if (
          existing &&
          (existing.owner_id !== user.id || existing.hash !== b.hash)
        )
          throw new HttpError("Sem permissão.", 403);
        await query(
          "INSERT INTO analyses (id,owner_id,hash,file_name,name,points,settings,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,points=excluded.points,settings=excluded.settings,updated_at=excluded.updated_at WHERE analyses.owner_id=excluded.owner_id AND analyses.hash=excluded.hash",
          aid,
          user.id,
          b.hash,
          str(b.fileName),
          str(b.name),
          JSON.stringify(b.points),
          JSON.stringify(b.settings || {}),
          now(),
        ).run();
        return json({ id: aid });
      }
      if (request.method === "DELETE" && id) {
        await query(
          "DELETE FROM analyses WHERE id=? AND owner_id=?",
          id,
          user.id,
        ).run();
        return json({ ok: true });
      }
    }
    if (route === "history") {
      const user = await requireUser();
      if (request.method === "GET") {
        const r = await query(
          "SELECT * FROM history WHERE owner_id=? ORDER BY accessed_at DESC LIMIT 100",
          user.id,
        ).all();
        return json({ history: r.results });
      }
      if (request.method === "POST") {
        const b = await body(request);
        if (!hashOk(b.hash)) throw new HttpError("Hash inválido.");
        const fileId = str(b.fileId);
        if (fileId && (await fileById(fileId, user)).hash !== b.hash)
          throw new HttpError("Dados inválidos.");
        await query(
          "INSERT INTO history (id,owner_id,hash,file_id,file_name,accessed_at) VALUES (?,?,?,?,?,?) ON CONFLICT(owner_id,hash) DO UPDATE SET accessed_at=excluded.accessed_at,file_id=excluded.file_id",
          uuid(),
          user.id,
          b.hash,
          fileId || null,
          str(b.fileName),
          now(),
        ).run();
        return json({ ok: true });
      }
    }
    if (route === "exports") {
      const u = await requireUser();
      if (request.method === "POST") {
        const b = await body(request);
        const count = b.count === undefined ? 0 : b.count;
        if (
          !hashOk(b.hash) ||
          !["csv", "xlsx", "json"].includes(b.format) ||
          !Number.isSafeInteger(count) ||
          count < 0
        )
          throw new HttpError("Exportação inválida.");
        const analysisId = str(b.analysisId);
        if (analysisId && !(await query(
          "SELECT id FROM analyses WHERE id=? AND owner_id=? AND hash=?",
          analysisId,
          u.id,
          b.hash,
        ).first()))
          throw new HttpError("Arquivo não encontrado ou sem permissão.", 404);
        await query(
          "INSERT INTO exports_log (id,owner_id,analysis_id,hash,format,count,created_at) VALUES (?,?,?,?,?,?,?)",
          uuid(),
          u.id,
          analysisId || null,
          b.hash,
          b.format,
          count,
          now(),
        ).run();
        return json({ ok: true });
      }
      return json({
        exports: (
          await query(
            "SELECT * FROM exports_log WHERE owner_id=? ORDER BY created_at DESC LIMIT 100",
            u.id,
          ).all()
        ).results,
      });
    }
    if (route === "my-files") {
      const u = await requireUser();
      return json({
        files: (
          await query(
            "SELECT * FROM files WHERE owner_id=? ORDER BY created_at DESC",
            u.id,
          ).all<FileJsonColumns>()
        ).results.map(parseFile),
      });
    }
    if (route === "admin") {
      const u = await requireUser(["admin"]);
      if (id === "users") {
        if (request.method === "GET")
          return json({
            users: await listAdminUsers(),
          });
        if (request.method !== "POST")
          throw new HttpError("Método não permitido.", 405);
        const b = await body(request);
        if (!str(b.id) || !["user", "publisher", "admin"].includes(b.role) || b.id === u.id)
          throw new HttpError("Papel inválido ou alteração da própria conta.");
        const target = await query(
          "SELECT role FROM users WHERE id=?",
          b.id,
        ).first<{ role: string }>();
        if (!target) throw new HttpError("Usuário não encontrado.", 404);
        // Recheck both roles in the write, including simultaneous demotions.
        const updated = await query(
          "UPDATE users SET role=? WHERE id=? AND role=? AND EXISTS (SELECT 1 FROM users WHERE id=? AND role='admin')",
          b.role,
          b.id,
          target.role,
          u.id,
        ).run();
        if (!updated.meta.changes) throw new HttpError("Sem permissão.", 403);
        await audit(u.id, "user.role", b.id, { from: target.role, to: b.role }, requestId);
        return json({ ok: true });
      }
      if (id === "files") {
        if (request.method === "GET")
          return json({
            files: await listAdminFiles(),
          });
        if (request.method !== "POST")
          throw new HttpError("Método não permitido.", 405);
        const b = await body(request);
        if (!str(b.id) || !["validated", "review", "pending", "archived"].includes(b.status))
          throw new HttpError("Status inválido.");
        if (b.status === "validated" && (b.reviewed !== true || !str(b.note)))
          throw new HttpError(
            "Abra o arquivo, revise os dados e registre uma justificativa.",
          );
        const reviewed = await query(
          "UPDATE files SET status=?,collection=COALESCE(?,collection),review_note=?,reviewer_id=?,published_at=? WHERE id=? AND status NOT IN ('deleting','draft') AND authorization=1",
          b.status,
          str(b.collection) || null,
          str(b.note, 2000),
          u.id,
          b.status === "validated" ? now() : null,
          b.id,
        ).run();
        if (!reviewed.meta.changes)
          throw new HttpError("Arquivo não encontrado ou sem permissão.", 404);
        await audit(u.id, "file.review", b.id, { status: b.status }, requestId);
        return json({ ok: true });
      }
    }
    throw new HttpError("Recurso não encontrado.", 404);
  } catch (e) {
    if (!(e instanceof HttpError))
      console.error(
        "[STRATA API] erro inesperado",
        requestId,
        request.method,
        path.slice(0, 2).join("/"),
        e instanceof Error ? e.name : typeof e,
      );
    return json(
      {
        error:
          e instanceof HttpError
            ? e.message
            : "Serviço temporariamente indisponível. Seus dados não foram descartados.",
        requestId,
      },
      e instanceof HttpError ? e.status : 503,
    );
  }
}
