// Promove explicitamente uma conta (UUID do Supabase) a administrador/publicador no D1.
// Uso: node scripts/promote-admin.mjs <uuid> [admin|publisher] [--remote]
// Não lê .dev.vars nem qualquer segredo: usa apenas o login do Wrangler.
import { spawnSync } from "node:child_process";
const [uuid, role = "admin", ...flags] = process.argv.slice(2);
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uuid || "") || !["admin", "publisher", "user"].includes(role)) {
  console.error("Uso: node scripts/promote-admin.mjs <uuid> [admin|publisher|user] [--remote]");
  process.exit(1);
}
const target = flags.includes("--remote") ? "--remote" : "--local";
const sql = `UPDATE users SET role='${role}' WHERE id='supabase:${uuid.toLowerCase()}'`;
const r = spawnSync("pnpm", ["exec", "wrangler", "d1", "execute", "DB", target, "--command", sql], { stdio: "inherit" });
process.exit(r.status ?? 1);
