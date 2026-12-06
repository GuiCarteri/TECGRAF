import { query } from "./db";
/** Trilha de auditoria de ações administrativas. Nunca interrompe a requisição. */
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
