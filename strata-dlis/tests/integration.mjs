import { testDataModel } from "./model-integration.mjs";
// All identities and provider responses in this file are isolated test fixtures.
// The application always validates sessions against the configured provider.
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import assert from "node:assert/strict";
const require = createRequire(import.meta.resolve("wrangler"));
const { Miniflare } = require("miniflare");
const users = new Map(
  ["reader", "other", "admin"].map((name) => [
    name + "@example.test",
    {
      id: name,
      email: name + "@example.test",
      email_confirmed_at: "2026-01-01",
      user_metadata: { name },
    },
  ]),
);
const tokens = new Map(),
  refreshTokens = new Map();
let providerCalls = 0;
function session(user) {
  const access_token = randomUUID(),
    refresh_token = randomUUID();
  tokens.set(access_token, user);
  refreshTokens.set(refresh_token, user);
  return { access_token, refresh_token, expires_in: 3600, user };
}
async function provider(request) {
  providerCalls++;
  const url = new URL(request.url);
  assert.equal(url.origin, "https://provider.test");
  const body = await request.json().catch(() => ({}));
  const action = url.pathname.replace("/auth/v1/", "");
  const token = request.headers.get("authorization")?.replace("Bearer ", "");
  if (action === "user") {
    const user = tokens.get(token);
    if (!user) return Response.json({ code: "bad_jwt" }, { status: 401 });
    if (request.method === "PUT" && body.password === "weak-password")
      return Response.json({ code: "weak_password" }, { status: 422 });
    if (request.method === "PUT")
      assert.equal(body.password, "new-password-123");
    return Response.json(user);
  }
  if (action === "logout") {
    tokens.delete(token);
    return Response.json({});
  }
  if (action === "token") {
    if (body.email === "redirect@example.test")
      return Response.redirect("https://provider.test/unexpected", 307);
    if (url.searchParams.get("grant_type") === "refresh_token") {
      const user = refreshTokens.get(body.refresh_token);
      if (!user)
        return Response.json(
          { code: "refresh_token_not_found" },
          { status: 401 },
        );
      refreshTokens.delete(body.refresh_token);
      return Response.json(session(user));
    }
    const user = users.get(body.email);
    if (!user || !["test-password-123", "short1"].includes(body.password))
      return Response.json({ code: "invalid_credentials" }, { status: 400 });
    return Response.json(session(user));
  }
  if (action === "signup") {
    assert.deepEqual(Object.keys(body.data), ["name"]);
    assert.equal(body.role, undefined);
    users.set(body.email, {
      id: randomUUID(),
      email: body.email,
      user_metadata: { name: body.data.name },
    });
    return Response.json({});
  }
  if (["recover", "resend"].includes(action)) return Response.json({});
  if (action === "verify") {
    const user = users.get(body.email);
    if (!user || body.token !== "123456")
      return Response.json({ code: "otp_expired" }, { status: 403 });
    user.email_confirmed_at = "2026-01-01";
    return Response.json(session(user));
  }
  throw new Error("Unexpected provider action " + action);
}
function options(configured = true) {
  return {
    modules: [
      { type: "ESModule", path: resolve("dist/server/index.js") },
      ...readdirSync("dist/server", { recursive: true })
        .filter((x) => String(x).endsWith(".js") && x !== "index.js")
        .map((x) => ({ type: "ESModule", path: resolve("dist/server", x) })),
    ],
    modulesRoot: resolve("dist/server"),
    compatibilityDate: "2026-05-15",
    compatibilityFlags: ["nodejs_compat"],
    d1Databases: ["DB"],
    r2Buckets: ["BUCKET"],
    cf: false,
    bindings: configured
      ? {
          SUPABASE_URL: "https://provider.test",
          SUPABASE_ANON_KEY: "test-only-key",
          ADMIN_USER_IDS: "admin",
        }
      : {},
    outboundService: provider,
  };
}
const mf = new Miniflare(options());
const jars = new Map();
async function call(
  path,
  method = "GET",
  body,
  actor = "anonymous",
  headers = {},
) {
  const jar = jars.get(actor) || new Map();
  jars.set(actor, jar);
  const response = await mf.dispatchFetch("https://strata.test/api/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: "https://strata.test",
      Cookie: [...jar].map(([k, v]) => k + "=" + v).join("; "),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  for (const c of response.headers.getSetCookie()) {
    const [pair] = c.split(";");
    const i = pair.indexOf("=");
    if (pair.slice(i + 1)) jar.set(pair.slice(0, i), pair.slice(i + 1));
    else jar.delete(pair.slice(0, i));
  }
  return { status: response.status, data: await response.json().catch(() => null), response };
}
try {
  const db = await mf.getD1Database("DB");
  for (const f of readdirSync("drizzle")
    .filter((f) => f.endsWith(".sql"))
    .sort())
    for (const sql of readFileSync("drizzle/" + f, "utf8").split(
      "--> statement-breakpoint",
    ))
      if (sql.trim()) await db.prepare(sql).run();
  assert.equal((await call("files")).status, 200);
  assert.deepEqual((await call("auth/config")).data, { configured: true, provider: "supabase" });
  for (const url of ["https://strata.test/login", "https://strata.test/api/files"]) {
    const r = await mf.dispatchFetch(url);
    assert.equal(r.headers.get("x-frame-options"), "DENY", url);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff", url);
    assert.equal(r.headers.get("referrer-policy"), "strict-origin-when-cross-origin", url);
    await r.arrayBuffer();
  }
  assert.equal((await call("analyses")).status, 401);
  const beforeRedirect = providerCalls;
  const redirect = await call("auth/login", "POST", { email: "redirect@example.test", password: "test-password-123" });
  assert.equal(redirect.status, 503);
  assert.equal(providerCalls, beforeRedirect + 1);
  for (const path of ["admin/users", "admin/files"])
    assert.equal((await call(path)).status, 401);
  assert.equal(
    (
      await call("analyses", "GET", undefined, "anonymous", {
        "oai-authenticated-user-id": "admin",
        "oai-authenticated-user-email": "admin@example.test",
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await call("auth/login", "POST", {
        email: "reader@example.test",
        password: "wrong-password",
      })
    ).data.error,
    "AUTH_INVALID_CREDENTIALS",
  );
  for (const name of ["reader", "other", "admin"]) {
    const result = await call(
      "auth/login",
      "POST",
      { email: name + "@example.test", password: "test-password-123" },
      name,
    );
    assert.equal(result.status, 200);
    assert.match(result.response.headers.getSetCookie().join(";"), /HttpOnly/i);
    assert.match(result.response.headers.getSetCookie().join(";"), /Secure/i);
  }
  assert.equal(
    (await call("me", "GET", undefined, "reader")).data.user.role,
    "user",
  );
  assert.equal(
    (await call("admin/files", "GET", undefined, "reader")).status,
    403,
  );
  assert.equal(
    (
      await call(
        "uploads",
        "POST",
        { name: "x.dlis", size: 84, hash: "a".repeat(64) },
        "reader",
      )
    ).status,
    403,
  );
  const hash = "a".repeat(64),
    point = {
      fileHash: hash,
      sampleIndex: 0,
      componentIndex: 0,
      channel: "VDL",
      rawValue: 3.5,
    };
  const region = {id:'r',fileHash:hash,track:'[0,"frame","channel"]',depthName:'DEPTH',stride:8,from:100,to:110,first:0,last:7,label:'Revisar',note:'manual'};
  const saved = await call(
    "analyses",
    "POST",
    { hash, name: "Test", fileName: "local.dlis", points: [point], settings:{regions:[region]} },
    "reader",
  );
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.deepEqual((await call('analyses?hash='+hash,'GET',undefined,'reader')).data.analyses[0].settings.regions,[region]);
  assert.equal((await call('analyses','POST',{hash,name:'Invalid',points:[],settings:{regions:[{...region,fileHash:'wrong'}]}},'reader')).status,400);
  assert.equal(
    (await call("analyses?hash=" + hash, "GET", undefined, "reader")).data
      .analyses[0].points[0].rawValue,
    3.5,
  );
  assert.equal(
    (await call("analyses", "GET", undefined, "other")).data.analyses.length,
    0,
  );
  assert.equal(
    (
      await call(
        "analyses",
        "POST",
        { id: saved.data.id, hash, name: "stolen", points: [] },
        "other",
      )
    ).status,
    403,
  );
  await call("analyses/" + saved.data.id, "DELETE", undefined, "other");
  assert.equal(
    (await call("analyses", "GET", undefined, "reader")).data.analyses.length,
    1,
  );
  assert.equal(
    (
      await call(
        "analyses",
        "POST",
        {
          id: saved.data.id,
          hash: "b".repeat(64),
          name: "changed",
          points: [],
        },
        "reader",
      )
    ).status,
    403,
  );
  assert.equal(
    (await call("me", "GET", undefined, "admin")).data.user.role,
    "admin",
  );
  assert.equal(
    (
      await call(
        "admin/users",
        "POST",
        { id: "supabase:reader", role: "publisher" },
        "admin",
      )
    ).status,
    200,
  );
  assert.equal(
    (await call("me", "GET", undefined, "reader")).data.user.role,
    "publisher",
  );
  assert.equal(
    (
      await call(
        "admin/users",
        "POST",
        { id: "supabase:admin", role: "user" },
        "admin",
      )
    ).status,
    400,
  );
  assert.equal(
    (await call("history", "POST", { hash, fileName: "x.dlis" }, "reader"))
      .status,
    200,
  );
  assert.equal(
    (await call("history", "GET", undefined, "other")).data.history.length,
    0,
  );
  assert.equal(
    (
      await call(
        "exports",
        "POST",
        { hash, format: "json", count: 1 },
        "reader",
      )
    ).status,
    200,
  );
  assert.equal(
    (await call("exports", "GET", undefined, "other")).data.exports.length,
    0,
  );
  const upload = await call(
    "uploads",
    "POST",
    { name: "x.dlis", hash: "b".repeat(64), size: 84 },
    "reader",
  );
  assert.equal(upload.status, 200);
  for (const count of [-1, 1.5, "1"]) {
    assert.equal((await call("exports", "POST", { hash, format: "csv", count }, "reader")).status, 400);
  }
  assert.equal((await call("exports", "POST", {
    hash, format: "csv", count: 1, analysisId: saved.data.id,
  }, "other")).status, 404);
  const invalidHeader = await mf.dispatchFetch("https://strata.test/api/uploads/" + upload.data.id + "/part?n=1", {
    method: "PUT", headers: { Origin: "https://strata.test", Cookie: [...jars.get("reader")].map(([k,v]) => k + "=" + v).join("; ") }, body: new Uint8Array(84),
  });
  assert.equal(invalidHeader.status, 400);
  for (const metadata of [{ version: "V1.00", logicalFiles: [null] }, { version: "V1.00", logicalFiles: [{ frames: [null] }] }]) {
    const invalid = await call("uploads/" + upload.data.id + "/complete", "POST", { authorized: true, confirmed: true, collection: "Test", company: "Test", metadata }, "reader");
    assert.equal(invalid.status, 400);
    assert.equal(invalid.data.error, "Confirme os metadados, a empresa e a autorização.");
  }

  assert.equal(
    (await call("uploads/" + upload.data.id, "DELETE", undefined, "other"))
      .status,
    403,
  );
  assert.equal(
    (await call("uploads/" + upload.data.id, "DELETE", undefined, "reader"))
      .status,
    200,
  );
  assert.equal(
    (
      await call(
        "analyses",
        "POST",
        { hash, name: "CSRF", points: [] },
        "reader",
        { Origin: "https://evil.test" },
      )
    ).status,
    403,
  );
  // --- rascunhos de publicação, origem confiável, requestId e último administrador ---
  {
    const bytes = new Uint8Array(84);
    bytes.set(new TextEncoder().encode("   1V1.00RECORD 8192Default Storage Set".padEnd(80, " ")));
    const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("");
    const up = await call("uploads", "POST", { name: "rascunho.dlis", hash: digest, size: 84 }, "reader");
    assert.equal(up.status, 200);
    const cookie = [...jars.get("reader")].map(([k, v]) => k + "=" + v).join("; ");
    const part = await (
      await mf.dispatchFetch("https://strata.test/api/uploads/" + up.data.id + "/part?n=1", {
        method: "PUT",
        headers: { Origin: "https://strata.test", Cookie: cookie },
        body: bytes,
      })
    ).json();
    const draft = await call(
      "uploads/" + up.data.id + "/complete",
      "POST",
      {
        metadata: { version: "V1.00", logicalFiles: [{ frames: [{ channels: [{ name: "GR", kind: "GR" }] }] }] },
        parts: [part],
        draft: true,
        well: "W-1",
      },
      "reader",
    );
    assert.equal(draft.status, 200, JSON.stringify(draft.data));
    assert.equal(draft.data.status, "draft");
    const id = up.data.id;
    const draftPath = "files/" + id;
    for (const actor of ["other", "admin"]) {
      for (const suffix of ["", "/model", "/content"])
        assert.equal((await call(draftPath + suffix, "GET", undefined, actor)).status, 404);
      assert.equal((await call(draftPath, "DELETE", undefined, actor)).status, 404);
      assert.equal((await call("history", "POST", { hash: digest, fileId: id }, actor)).status, 404);
    }
    const reindex = await call(draftPath + "/reindex", "POST", {
      metadata: { version: "V1.00", hash: digest, logicalFiles: [], validation: [{ lf: 0, frame: "F", ok: true }] },
    }, "admin");
    assert.equal(reindex.status, 409);
    const local = await call("analyses", "POST", { hash: digest, name: "Local", points: [] }, "admin");
    const localView = (await call("interpretations/" + local.data.id, "GET", undefined, "admin")).data.interpretations[0];
    assert.equal(localView.file_id, null);
    assert.equal(localView.well_id, null);
    await call("analyses/" + local.data.id, "DELETE", undefined, "admin");
    const bytesRead = await call(draftPath + "/content", "GET", undefined, "reader");
    assert.equal(bytesRead.status, 200);
    assert.equal((await call(draftPath, "PATCH", { visibility: "invalid" }, "reader")).status, 400);
    assert.equal((await call(draftPath, "GET", undefined, "reader")).data.file.visibility, "private");
    assert.equal((await call("files/" + id, "GET", undefined, "other")).status, 404);
    assert.equal((await call("admin/files", "GET", undefined, "admin")).data.files.some((f) => f.id === id), false);
    assert.equal((await call("files", "GET", undefined, "anonymous")).data.files.some((f) => f.id === id), false);
    assert.equal((await call("files/" + id, "PATCH", { well: "W-2", company: "ACME" }, "other")).status, 403);
    assert.equal((await call("files/" + id, "PATCH", { well: "W-2", company: "ACME" }, "reader")).status, 200);
    assert.equal((await call("files/" + id, "GET", undefined, "reader")).data.file.well, "W-2");
    assert.equal(
      (await call("admin/files", "POST", { id, status: "validated", reviewed: true, note: "ok" }, "admin")).status,
      404,
    );
    assert.equal(await db.prepare("SELECT id FROM audit_log WHERE action='file.review' AND target=?").bind(id).first(), null);
    assert.equal((await call("files/" + id, "GET", undefined, "reader")).data.file.status, "draft", "admin não aprova rascunho");
    assert.equal((await call("files/" + id + "/submit", "POST", {}, "reader")).status, 400);
    assert.equal(
      (await call("files/" + id + "/submit", "POST", { authorized: true, confirmed: true, collection: "TESTE" }, "reader")).data
        .status,
      "review",
    );
    assert.equal((await call("files/" + id, "PATCH", { well: "X" }, "reader")).status, 404);
    const approval = { id, status: "validated", reviewed: true, note: "Revisado" };
    assert.equal((await call("admin/files", "POST", { ...approval, reviewed: "false" }, "admin")).status, 400);
    assert.equal((await call("admin/files", "POST", approval, "reader")).status, 403);
    assert.equal((await call("admin/files", "POST", approval, "admin")).status, 200);
    assert.equal((await call(draftPath + "/content", "GET", undefined, "other")).status, 404);
    assert.ok(await db.prepare("SELECT id FROM audit_log WHERE action='file.review' AND target=?").bind(id).first());
    console.log("PASS: author-only draft, private publication, review and audit.");
    // origem: lista confiável, "null" e host encaminhado não confiável
    const evil = await call("history", "POST", { hash }, "reader", { Origin: "https://evil.test" });
    assert.equal(evil.status, 403);
    assert.match(String(evil.data.requestId), /^[a-f0-9-]{8}$/);
    assert.equal((await call("history", "POST", { hash }, "reader", { Origin: "null" })).status, 403);
    assert.equal(
      (await call("history", "POST", { hash }, "reader", { Origin: "https://evil.test", "X-Forwarded-Host": "evil.test" })).status,
      403,
    );
    // último administrador não pode ser rebaixado
    assert.equal(
      (await call("admin/users", "POST", { id: "supabase:reader", role: "admin" }, "admin")).status,
      200,
    );
    assert.equal(
      (await call("admin/users", "POST", { id: "supabase:reader", role: "publisher" }, "admin")).status,
      200,
    );
    assert.ok(await db.prepare("SELECT id FROM audit_log WHERE action='user.role'").first(), "auditoria registrada");
  }
  // Deletion uses synthetic data only; owners and admins can delete, others cannot.
  const storage = await mf.getR2Bucket("BUCKET");
  async function seedPublication(id, status = "validated") {
    await storage.put("dlis/" + id, "synthetic bytes");
    await db.prepare("INSERT INTO files (id,hash,owner_id,publisher,original_name,size,object_key,collection,metadata,status,visibility,authorization,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(id, id.padEnd(64, "0"), "supabase:reader", "reader", "fixture.dlis", 15, "dlis/" + id, "Tests", "{}", status, "public", 1, "2026-01-01").run();
  }
  await seedPublication("delete-owner");
  await db.prepare("UPDATE files SET hash=? WHERE id='delete-owner'").bind(hash).run();
  assert.equal((await call("history", "POST", { hash: "b".repeat(64), fileId: "delete-owner" }, "reader")).status, 400);
  assert.equal((await call("history", "POST", { hash, fileName: "fixture.dlis", fileId: "delete-owner" }, "reader")).status, 200);
  assert.equal((await call("history", "GET", undefined, "reader")).data.history[0].file_id, "delete-owner");
  assert.equal((await call("files/delete-owner", "DELETE")).status, 401);
  assert.equal((await call("files/delete-owner", "DELETE", undefined, "other")).status, 404);
  assert.equal((await call("files/delete-owner", "DELETE", undefined, "reader", { Origin: "https://evil.test" })).status, 403);
  assert.ok(await storage.head("dlis/delete-owner"));
  assert.ok(await db.prepare("SELECT id FROM files WHERE id='delete-owner'").first());
  assert.equal((await call("files/delete-owner", "DELETE", undefined, "reader")).status, 200);
  assert.equal(await storage.head("dlis/delete-owner"), null);
  assert.equal(await db.prepare("SELECT id FROM files WHERE id='delete-owner'").first(), null);
  assert.equal((await call("history", "GET", undefined, "reader")).data.history[0].file_id, null);
  assert.equal((await call("analyses", "GET", undefined, "reader")).data.analyses.length, 1);
  assert.equal((await call("exports", "GET", undefined, "reader")).data.exports.length, 1);
  assert.equal((await call("files/delete-owner", "GET", undefined, "reader")).status, 404);
  assert.equal((await call("files/delete-owner/content", "GET", undefined, "admin")).status, 404);
  assert.equal((await call("files/delete-owner", "DELETE", undefined, "reader")).status, 404);
  for (const status of ["pending", "review", "archived", "validated"]) {
    const id = "delete-admin-" + status;
    await seedPublication(id, status);
    assert.equal((await call("files/" + id, "DELETE", undefined, "admin")).status, 200);
    assert.equal(await storage.head("dlis/" + id), null);
  }
  // A second completion must never remove bytes registered by the first.
  const duplicateBytes = new Uint8Array(84);
  const duplicateHash = createHash("sha256").update(duplicateBytes).digest("hex");
  const duplicate = await call("uploads", "POST", { name: "race.dlis", size: 84, hash: duplicateHash }, "reader");
  const duplicateId = duplicate.data.id;
  assert.equal(duplicate.status, 200);
  await seedPublication(duplicateId, "pending");
  await storage.put("dlis/" + duplicateId, duplicateBytes);
  const completed = await call("uploads/" + duplicateId + "/complete", "POST", {
    authorized: true, confirmed: true, collection: "Test", company: "Test",
    metadata: { version: "V1.00", logicalFiles: [{frames:[{channels:[{name:"GR",kind:"GR"}]}]}] }, parts: [{ partNumber: 1, etag: "fixture" }],
  }, "reader");
  assert.equal(completed.status, 409);
  assert.ok(await storage.head("dlis/" + duplicateId));
  assert.ok(await db.prepare("SELECT id FROM files WHERE id=?").bind(duplicateId).first());
  // Simulate interruption between hiding the publication and storage cleanup.
  await seedPublication("delete-retry", "deleting");
  assert.ok(!(await call("files")).data.files.some(f => f.id === "delete-retry"));
  assert.equal((await call("files/delete-retry/content", "GET", undefined, "admin")).status, 404);
  await call("admin/files", "POST", { id: "delete-retry", status: "validated", reviewed: true, note: "review" }, "admin");
  assert.equal((await db.prepare("SELECT status FROM files WHERE id='delete-retry'").first()).status, "deleting");
  await storage.delete("dlis/delete-retry");
  assert.equal((await call("files/delete-retry", "DELETE", undefined, "reader")).status, 200);
  for (const invalid of [null, [], "text", 123])
    assert.equal((await call("analyses", "POST", invalid, "reader")).status, 400);
  console.log("PASS: publication deletion permissions, CSRF, R2 cleanup, history, preservation and retry; invalid JSON bodies");
  const native = await mf.dispatchFetch("https://strata.test/api/auth/login", {
    redirect: "manual",
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "https://strata.test" },
    body: new URLSearchParams({ email: "reader@example.test", password: "short1", next: "/account?tab=files" }).toString(),
  });
  assert.equal(native.status,303);
  assert.equal(native.headers.get("location"),"/account?tab=files");
  const nativeCookies=native.headers.getSetCookie();
  assert.ok(nativeCookies.some(c=>c.startsWith("strata_access=")&&c.includes("HttpOnly")&&c.includes("Secure")));
  const nativeMe=await mf.dispatchFetch("https://strata.test/api/me",{headers:{Cookie:nativeCookies.map(c=>c.split(";")[0]).join("; ")}});
  assert.equal((await nativeMe.json()).user.id,"supabase:reader");
  const invalidNative=await mf.dispatchFetch("https://strata.test/api/auth/login",{
    redirect: "manual",
    method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded",Origin:"https://strata.test"},
    body:new URLSearchParams({email:"reader@example.test",password:"wrong",next:"//evil.test"}).toString(),
  });
  assert.equal(invalidNative.status,303);
  assert.equal(invalidNative.headers.get("location"),"/login?error=AUTH_INVALID_CREDENTIALS&next=%2Faccount");
  assert.equal(invalidNative.headers.getSetCookie().length,0);
  const crossOrigin=await mf.dispatchFetch("https://strata.test/api/auth/login",{
    method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded",Origin:"https://evil.test"},body:"email=reader%40example.test&password=short1",
  });
  assert.equal(crossOrigin.status,403);
  console.log("PASS: native login without JS, existing short password, session cookies, safe redirects and CSRF");
  assert.equal((await call("preferences","POST",{theme:"dark"})).status,401);
  assert.equal((await call("preferences","POST",{locale:"invalid"},"reader")).status,400);
  assert.equal((await call("preferences","POST",{theme:"light"},"reader",{Origin:"https://external.test"})).status,403);
  assert.equal((await call("preferences","POST",{theme:"dark", locale:"es"},"reader")).status,204);
  assert.equal((await call("preferences","POST",{locale:"en"},"reader")).status,204);
  assert.equal((await call("preferences","POST",{theme:"light", locale:"pt-BR"},"other")).status,204);
  for (const [actor,locale,theme] of [["reader","en","dark"],["other","pt-BR","light"]]) {
    const cookie = [...jars.get(actor)].map(([k,v]) => k+"="+v).join("; ");
    const html = await (await mf.dispatchFetch("https://strata.test/help",{headers:{Cookie:cookie+"; strata_locale=zh-CN; strata_theme=system"}})).text();
    assert.match(html,new RegExp('<html[^>]*lang="'+locale+'"'));
    assert.match(html,new RegExp('<html[^>]*data-theme="'+theme+'"'));
  }
  console.log("PASS Preferências por conta no SSR, atualização parcial e isolamento entre duas identidades.");
  const draftId=randomUUID(), draftRoute="drafts/"+draftId, owner="supabase:reader";
  const document={format:1,fileName:"synthetic.dlis",hash:"a".repeat(64),title:"Test",notes:"",choices:{},depths:{},extra:[],zoom:null,agc:false,profile:false,points:[],regions:[],calibration:{source:"",reference:"",goodMax:"",badMin:""},display:{accessible:false,cross:true,scales:{},zoom:null,marks:[]}};
  const draftBody={owner,base:0,mutation:randomUUID(),published:false,document};
  const share="shared-drafts/"+draftId+"?author="+encodeURIComponent(owner);
  assert.equal((await call(draftRoute,"PUT",draftBody,"reader")).status,200);
  assert.equal((await call(draftRoute,"PUT",draftBody,"reader")).status,200);
  assert.equal((await call(draftRoute,"GET",undefined,"other")).status,404);
  assert.equal((await call(draftRoute,"PUT",draftBody,"other")).status,403);
  assert.equal((await call(draftRoute,"GET")).status,401);
  assert.equal((await call(share)).status,404);
  assert.equal((await call(draftRoute,"PUT",{...draftBody,mutation:randomUUID()},"reader")).status,409);
  assert.equal((await call(draftRoute,"PUT",{...draftBody,base:1,published:true,mutation:randomUUID()},"reader")).status,200);
  assert.equal((await call(share)).status,200);
  assert.equal((await call(draftRoute,"PUT",{...draftBody,base:2,mutation:randomUUID()},"reader")).status,200);
  assert.equal((await call(share)).status,404);
  assert.equal((await call(draftRoute,"GET",undefined,"reader")).data.versions.length,3);
  console.log("Draft owner isolation, idempotency, history, publishing and revocation passed.");
  await testDataModel({ call, db, storage });
  const oldAccess = jars.get("reader").get("strata_access");
  tokens.delete(oldAccess);
  assert.equal(
    (await call("analyses", "GET", undefined, "reader")).status,
    401,
  );
  assert.equal(
    (await call("auth/refresh", "POST", undefined, "reader")).status,
    200,
  );
  assert.notEqual(jars.get("reader").get("strata_access"), oldAccess);
  assert.equal(
    (await call("analyses", "GET", undefined, "reader")).status,
    200,
  );
  jars.get("reader").set("strata_refresh", "expired");
  assert.equal(
    (await call("auth/refresh", "POST", undefined, "reader")).status,
    401,
  );
  assert.equal(jars.get("reader").size, 0);
  assert.equal(
    (
      await call(
        "auth/register",
        "POST",
        {
          email: "new@example.test",
          password: "test-password-123",
          name: "<em>New</em>",
          role: "admin",
          data: { role: "admin" },
        },
        "new",
      )
    ).data.verify,
    true,
  );
  assert.equal(
    (await call("auth/resend", "POST", { email: "new@example.test" }, "new"))
      .status,
    200,
  );
  assert.equal(
    (
      await call(
        "auth/verify",
        "POST",
        { email: "new@example.test", token: "000000", type: "signup" },
        "new",
      )
    ).data.error,
    "AUTH_INVALID_CODE",
  );
  assert.equal(
    (
      await call(
        "auth/verify",
        "POST",
        { email: "new@example.test", token: "123456", type: "signup" },
        "new",
      )
    ).status,
    200,
  );
  assert.equal((await call("me", "GET", undefined, "new")).data.user.role, "user");
  const profile = await mf.dispatchFetch("https://strata.test/account", {
    headers: { Cookie: [...jars.get("new")].map(([k,v]) => k+"="+v).join("; ") },
  });
  const profileHtml = await profile.text();
  assert.equal(profile.status, 200);
  assert.ok(profileHtml.includes("&lt;em&gt;New&lt;/em&gt;"));
  assert.ok(!profileHtml.includes("<em>New</em>"));
  for (const value of ["test-only-key", ...jars.get("new").values()])
    assert.ok(!profileHtml.includes(value), "SSR must not contain credentials");
  const reset = { email: "new@example.test", password: "new-password-123" };
  assert.equal((await call("auth/change-password", "POST", reset, "new")).status, 403);
  assert.equal(
    (await call("auth/recover", "POST", { email: "new@example.test" }, "new"))
      .status,
    200,
  );
  assert.equal(
    (
      await call(
        "auth/verify",
        "POST",
        { email: "new@example.test", token: "123456", type: "recovery" },
        "new",
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await call(
        "auth/change-password",
        "POST",
        { email: "other@example.test", password: "new-password-123" },
        "new",
      )
    ).status,
    403,
  );
  assert.equal((await call("auth/change-password", "POST", { ...reset, password: "weak-password" }, "new")).status, 422);
  assert.equal((await call("auth/change-password", "POST", reset, "new")).status, 200);
  assert.equal((await call("auth/change-password", "POST", reset, "new")).status, 403);
  const verifyRecovery = { email: reset.email, type: "recovery", token: "123456" };
  assert.equal((await call("auth/verify", "POST", verifyRecovery, "new")).status, 200);
  await db.prepare("UPDATE auth_attempts SET expires_at=0").run();
  assert.equal((await call("auth/change-password", "POST", reset, "new")).status, 403);
  console.log("PASS: role assigned by server, recovery proof required, one use and expiry.");
  assert.equal(
    (await call("auth/logout", "POST", undefined, "new")).status,
    200,
  );
  assert.equal((await call("analyses", "GET", undefined, "new")).status, 401);
  // Seed the limiter at capacity in the isolated D1, without sending a series of codes.
  const limited = "limited@example.test";
  const limiterKey = createHash("sha256").update("verify|email:" + limited).digest("hex");
  await db.prepare("INSERT INTO auth_attempts(key,count,expires_at) VALUES(?,8,?)")
    .bind(limiterKey, Math.floor(Date.now() / 1000) + 600).run();
  const callsBeforeLimit = providerCalls;
  const limitedResponse = await call("auth/verify", "POST", { ...verifyRecovery, email: limited });
  assert.equal(limitedResponse.status, 429);
  assert.ok(Number(limitedResponse.response.headers.get("Retry-After")) > 0);
  assert.equal(providerCalls, callsBeforeLimit);
  console.log(
    "PASS: login, confirmation, resend, recovery, reset, refresh, expiry, logout, cookie flags, header spoofing rejection, CSRF, roles, D1 account isolation, R2 upload boundaries. Provider mocked only in test runner (" +
      providerCalls +
      " requests).",
  );
  const missing = new Miniflare(options(false));
  try {
    const res = await missing.dispatchFetch(
      "https://strata.test/api/auth/login",
      { method: "POST", body: "{}" },
    );
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error, "AUTH_NOT_CONFIGURED");
  } finally {
    await missing.dispose();
  }
  console.log("PASS: missing configuration fails closed.");
} finally {
  await mf.dispose();
}
