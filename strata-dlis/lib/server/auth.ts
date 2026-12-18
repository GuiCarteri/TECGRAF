import type { UserProfile } from "../api-types";
import { env } from "cloudflare:workers";
import { providerUser, type Identity } from "./provider";
import { HttpError } from "./errors";
export { HttpError } from "./errors";
import { query } from "./db";
export async function currentUser() {
  const identity = await providerUser();
  return identity ? profileForIdentity(identity) : null;
}
export async function profileForIdentity(identity: Identity) {
  const admins = String(env.ADMIN_USER_IDS || "")
    .split(",")
    .map((s) => s.trim());
  const isAdmin =
    identity.userId.startsWith("supabase:") &&
    admins.includes(identity.userId.slice(9));
  await query(
    "INSERT INTO users (id,email,name,role,created_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,name=excluded.name",
    identity.userId,
    identity.email,
    identity.displayName,
    isAdmin ? "admin" : "user",
    new Date().toISOString(),
  ).run();
  const profile = await query(
    "SELECT id, name, email, role FROM users WHERE id=?",
    identity.userId,
  ).first<UserProfile>();
  if (!profile) throw new Error("Perfil indisponível.");
  return profile;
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
  // Atrás de proxy de desenvolvimento (ex.: GitHub Codespaces) o Worker enxerga um host local.
  // Só nesse caso aceitamos o host encaminhado.
  if (LOCAL_HOSTS.has(url.hostname)) {
    const host = request.headers.get("x-forwarded-host")?.split(",")[0].trim();
    const proto =
      request.headers.get("x-forwarded-proto")?.split(",")[0].trim() || "https";
    if (host && /^[a-z0-9.-]+(:\d+)?$/i.test(host) && /^https?$/.test(proto))
      trusted.add(proto + "://" + host);
  }
  return trusted;
}
export function sameOrigin(request: Request) {
  const url = new URL(request.url);
  const trusted = trustedOrigins(request);
  const site = request.headers.get("sec-fetch-site");
  // Em desenvolvimento local o navegador garante "same-origin" pelo Sec-Fetch-Site (não forjável por scripts).
  const localSameOrigin = LOCAL_HOSTS.has(url.hostname) && site === "same-origin";
  const origin = request.headers.get("origin");
  if (origin === "null" || (origin && !trusted.has(origin) && !localSameOrigin))
    throw new HttpError("Origem não autorizada.", 403);
  const referer = request.headers.get("referer");
  if (
    !origin &&
    referer &&
    !trusted.has(URL.parse(referer)?.origin ?? "") &&
    !localSameOrigin
  )
    throw new HttpError("Origem não autorizada.", 403);
  if (site === "cross-site" || (!origin && !referer && site === "same-site"))
    throw new HttpError("Requisição externa não autorizada.", 403);
}
