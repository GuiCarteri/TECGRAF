import { Shell } from "@/components/strata/shell";
import { Viewer } from "@/components/strata/viewer";
import { requireIdentity } from "@/lib/server/session";
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const p = await searchParams;
  return (
    <Shell active="viewer">
      <Protected params={p} />
    </Shell>
  );
}
async function Protected({ params }: { params: Record<string, string> }) {
  const next =
    "/viewer" + (params.file ? "?file=" + encodeURIComponent(params.file) : "");
  // Arquivos locais são processados só no navegador: não exigem login.
  // Login só é exigido para abrir um arquivo da biblioteca (?file=...).
  if (params.file) await requireIdentity(next);
  return <Viewer {...params} />;
}
