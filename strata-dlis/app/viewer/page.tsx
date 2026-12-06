import { Shell } from "@/components/strata/shell";
import { Viewer } from "@/components/strata/viewer";
import { requireIdentity } from "@/lib/server/session";
import { providerUser } from "@/lib/server/provider";
import { profileForIdentity } from "@/lib/server/auth";
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const p = await searchParams;
  const next =
    "/viewer" + (p.file ? "?file=" + encodeURIComponent(p.file) : "");
  // Arquivos locais são lidos apenas no navegador: abrir o visualizador não exige login.
  // Login é exigido só para abrir um arquivo da biblioteca (?file=...); com sessão válida,
  // o espaço de trabalho (rascunhos, análises) continua disponível.
  let user = null;
  if (p.file) user = await profileForIdentity(await requireIdentity(next));
  else {
    try {
      const identity = await providerUser();
      if (identity) user = await profileForIdentity(identity);
    } catch {
      user = null;
    }
  }
  return (
    <Shell active="viewer" initialUser={user ?? undefined}>
      <Viewer owner={user?.id} key={p.file || "local"} file={p.file} />
    </Shell>
  );
}
