import { Shell } from "@/components/strata/shell";
import { WellTree } from "@/components/strata/well-tree";
import { requireIdentity } from "@/lib/server/session";
import { profileForIdentity } from "@/lib/server/auth";
export const dynamic = "force-dynamic";
export default async function Page() {
  const user = await profileForIdentity(await requireIdentity("/wells"));
  return (
    <Shell active="wells" initialUser={user}>
      <WellTree owner={user.id} />
    </Shell>
  );
}
