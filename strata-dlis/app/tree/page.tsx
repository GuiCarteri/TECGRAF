import { Shell } from "@/components/strata/shell";
import { TreePage } from "@/components/strata/tree-page";
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const p = await searchParams;
  return (
    <Shell active="tree">
      <TreePage focus={p.focus} />
    </Shell>
  );
}
