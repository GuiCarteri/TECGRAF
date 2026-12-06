import { query } from "./db";
import { HttpError } from "./errors";
/** Limite de tentativas por janela fixa, em D1. Falha aberta apenas se a tabela não existir. */
export async function rateLimit(
  key: string,
  max: number,
  windowSec: number,
  message = "Muitas tentativas. Aguarde um momento e tente novamente.",
) {
  const now = Math.floor(Date.now() / 1000);
  const floor = now - windowSec;
  try {
    await query(
      "INSERT INTO rate_limits (key,window_start,count) VALUES (?,?,1) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN rate_limits.window_start<? THEN 1 ELSE rate_limits.count+1 END, window_start=CASE WHEN rate_limits.window_start<? THEN ? ELSE rate_limits.window_start END",
      key,
      now,
      floor,
      floor,
      now,
    ).run();
    const row = await query(
      "SELECT count, window_start FROM rate_limits WHERE key=?",
      key,
    ).first<any>();
    if (row && row.count > max)
      throw new HttpError(message, 429);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    console.error("[STRATA] rate limit indisponível");
  }
}
export function clientIp(request: Request) {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    "local"
  );
}
export async function audit(
  actorId: string,
  action: string,
  target: string | null,
  detail: unknown,
  requestId: string,
) {
  try {
    await query(
      "INSERT INTO audit_log (id,actor_id,action,target,detail,request_id,created_at) VALUES (?,?,?,?,?,?,?)",
      crypto.randomUUID(),
      actorId,
      action,
      target,
      detail ? JSON.stringify(detail).slice(0, 1000) : null,
      requestId,
      new Date().toISOString(),
    ).run();
  } catch {
    console.error("[STRATA] auditoria indisponível");
  }
}
