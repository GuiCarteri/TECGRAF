import { env } from "cloudflare:workers";
import { providerUser } from "./provider";
import { HttpError } from "./errors";
export { HttpError } from "./errors";
import { query } from "./db";
export async function currentUser() {
  const identity = await providerUser();
  if (!identity) return null;
  const admins = String(env.ADMIN_USER_IDS || "")
    .split(",")
    .map((s) => s.trim());
  const isAdmin = admins.includes(identity.userId.replace(/^supabase:/, ""));
  await query(
    "INSERT INTO users (id,email,name,role,created_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,name=excluded.name",
    identity.userId,
    identity.email,
    identity.displayName,
    isAdmin ? "admin" : "user",
    new Date().toISOString(),
  ).run();
  return await query(
    "SELECT * FROM users WHERE id=?",
    identity.userId,
  ).first<any>();
}
export async function requireUser(roles?: string[]) {
  const user = await currentUser();
  if (!user) throw new HttpError("Entre na sua conta para continuar.", 401);
  if (roles && !roles.includes(user.role))
    throw new HttpError("Sua conta não tem permissão para esta ação.", 403);
  return user;
}
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
function trustedOrigins(request: Request) {
  const url = new URL(request.url);
  const trusted = new Set([url.origin]);
  for (const o of String(env.ALLOWED_ORIGINS || "").split(",")) {
    try {
      if (o.trim()) trusted.add(new URL(o.trim()).origin);
    } catch {
      /* ignora entradas inválidas */
    }
  }
  // Atrás de proxy de desenvolvimento (ex.: GitHub Codespaces) o host visto pelo
  // Worker é local. Só nesse caso aceitamos o host encaminhado.
  if (LOCAL_HOSTS.has(url.hostname)) {
    const host = request.headers.get("x-forwarded-host")?.split(",")[0].trim();
    const proto =
      request.headers.get("x-forwarded-proto")?.split(",")[0].trim() ||
      "https";
    if (host && /^[a-z0-9.-]+(:\d+)?$/i.test(host) && /^https?$/.test(proto))
      trusted.add(proto + "://" + host);
  }
  return trusted;
}
export function sameOrigin(request: Request) {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site")
    throw new HttpError("Requisição externa não autorizada.", 403);
  if (!origin) return;
  if (origin === "null" || !trustedOrigins(request).has(origin)) {
    // Em desenvolvimento local o navegador garante "same-origin" por Sec-Fetch-Site.
    if (LOCAL_HOSTS.has(url.hostname) && site === "same-origin") return;
    throw new HttpError("Origem não autorizada.", 403);
  }
}
