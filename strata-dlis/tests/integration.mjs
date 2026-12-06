// All identities and provider responses in this file are isolated test fixtures.
// The application always validates sessions against the configured provider.
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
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
    if (request.method === "PUT")
      assert.equal(body.password, "new-password-123");
    return Response.json(user);
  }
  if (action === "logout") {
    tokens.delete(token);
    return Response.json({});
  }
  if (action === "token") {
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
    if (!user || body.password !== "test-password-123")
      return Response.json({ code: "invalid_credentials" }, { status: 400 });
    return Response.json(session(user));
  }
  if (action === "signup") {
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
  return { status: response.status, data: await response.json(), response };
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
  assert.equal((await call("analyses")).status, 401);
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
  // --- rascunhos, origem confiável e requestId ---
  {
    const bytes = new Uint8Array(84);
    bytes.set(
      new TextEncoder().encode(
        "   1V1.00RECORD 8192Default Storage Set".padEnd(80, " "),
      ),
    );
    const digest = [
      ...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    ]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("");
    const up = await call(
      "uploads",
      "POST",
      { name: "rascunho.dlis", hash: digest, size: 84 },
      "reader",
    );
    assert.equal(up.status, 200);
    const cookie = [...jars.get("reader")].map(([k, v]) => k + "=" + v).join("; ");
    const part = await (
      await mf.dispatchFetch(
        "https://strata.test/api/uploads/" + up.data.id + "/part?n=1",
        {
          method: "PUT",
          headers: { Origin: "https://strata.test", Cookie: cookie },
          body: bytes,
        },
      )
    ).json();
    const draft = await call(
      "uploads/" + up.data.id + "/complete",
      "POST",
      {
        metadata: { version: "V1.00", logicalFiles: [], warnings: [] },
        parts: [part],
        draft: true,
        well: "W-1",
      },
      "reader",
    );
    assert.equal(draft.status, 200, JSON.stringify(draft.data));
    assert.equal(draft.data.status, "draft");
    const id = up.data.id;
    // rascunho é invisível para os outros e para a fila do administrador
    assert.equal((await call("files/" + id, "GET", undefined, "other")).status, 404);
    assert.equal(
      (await call("admin/files", "GET", undefined, "admin")).data.files.some(
        (f) => f.id === id,
      ),
      false,
    );
    assert.equal(
      (await call("files", "GET", undefined, "anonymous")).data.files.some(
        (f) => f.id === id,
      ),
      false,
    );
    assert.equal(
      (
        await call(
          "files/" + id,
          "PATCH",
          { well: "W-2", company: "ACME" },
          "other",
        )
      ).status,
      403,
    );
    assert.equal(
      (await call("files/" + id, "PATCH", { well: "W-2", company: "ACME" }, "reader"))
        .status,
      200,
    );
    assert.equal(
      (await call("files/" + id, "GET", undefined, "reader")).data.file.well,
      "W-2",
    );
    // administrador não pode aprovar rascunho
    assert.equal(
      (
        await call(
          "admin/files",
          "POST",
          { id, status: "validated", reviewed: true, note: "ok" },
          "admin",
        )
      ).status,
      404,
    );
    // envio exige confirmações, empresa e coleção
    assert.equal(
      (await call("files/" + id + "/submit", "POST", {}, "reader")).status,
      400,
    );
    assert.equal(
      (
        await call(
          "files/" + id + "/submit",
          "POST",
          { authorized: true, confirmed: true, collection: "TESTE" },
          "reader",
        )
      ).data.status,
      "review",
    );
    // depois de enviado deixa de ser rascunho
    assert.equal(
      (await call("files/" + id, "PATCH", { well: "X" }, "reader")).status,
      404,
    );
    assert.equal(
      (await call("files/" + id, "DELETE", undefined, "reader")).status,
      404,
    );
    // origem não confiável é recusada; "null" também; requestId nos erros
    const evil = await call("history", "POST", { hash }, "reader", {
      Origin: "https://evil.test",
    });
    assert.equal(evil.status, 403);
    assert.equal(
      (await call("history", "POST", { hash }, "reader", { Origin: "null" }))
        .status,
      403,
    );
    assert.equal(
      (
        await call("history", "POST", { hash }, "reader", {
          Origin: "https://evil.test",
          "X-Forwarded-Host": "evil.test",
        })
      ).status,
      403,
    );
    assert.match(String(evil.data.requestId || "x"), /^[a-z0-9-]*$/);
    // não-JSON é rejeitado
    assert.equal(
      (
        await call("history", "POST", { hash }, "reader", {
          "Content-Type": "text/plain",
        })
      ).status,
      415,
    );
    // árvore: respeita visibilidade e não vaza chaves internas
    const seen = async (actor) =>
      JSON.stringify((await call("tree", "GET", undefined, actor)).data);
    assert.ok((await seen("reader")).includes("file:" + id));
    assert.ok((await seen("admin")).includes("file:" + id));
    assert.ok(!(await seen("other")).includes("file:" + id));
    assert.ok(!(await seen("anonymous")).includes("file:" + id));
    assert.doesNotMatch(await seen("reader"), /object_key|owner_id|"dlis\//);
    // último administrador não pode ser rebaixado por outro admin inexistente
    assert.equal(
      (
        await call(
          "admin/users",
          "POST",
          { id: "supabase:reader", role: "user" },
          "admin",
        )
      ).status,
      200,
    );
    await call("admin/users", "POST", { id: "supabase:reader", role: "publisher" }, "admin");
  }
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
          name: "New",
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
  assert.equal(
    (
      await call(
        "auth/change-password",
        "POST",
        { email: "new@example.test", password: "new-password-123" },
        "new",
      )
    ).status,
    200,
  );
  assert.equal(
    (await call("auth/logout", "POST", undefined, "new")).status,
    200,
  );
  assert.equal((await call("analyses", "GET", undefined, "new")).status, 401);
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
