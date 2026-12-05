import { Shell } from "@/components/strata/shell";
import { Viewer } from "@/components/strata/viewer";
import { requireIdentity } from "@/lib/server/session";
import {profileForIdentity} from "@/lib/server/auth";
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const p = await searchParams;
  const next = "/viewer" + (p.file ? "?file=" + encodeURIComponent(p.file) : "");
  const user=await profileForIdentity(await requireIdentity(next));
  return <Shell active="viewer" initialUser={user}><Viewer publisher={user} owner={user.id} key={p.file||"local"} file={p.file}/></Shell>;
}
