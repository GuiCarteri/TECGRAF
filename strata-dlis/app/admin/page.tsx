import { listAdminFiles, listAdminUsers } from "@/lib/server/handlers";
import { adminFileSummary } from "@/lib/admin-file";
import { profileForIdentity } from "@/lib/server/auth";
import { redirect } from "next/navigation";
import { Shell } from "@/components/strata/shell";
import { Admin } from "@/components/strata/admin";
import { requireIdentity } from "@/lib/server/session";
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const p = await searchParams;
  const next = "/admin" + (p.file ? "?file=" + encodeURIComponent(p.file) : "");
  const user = await profileForIdentity(await requireIdentity(next));
  if (user.role !== "admin") redirect("/account");
  const [files, users] = await Promise.allSettled([
    listAdminFiles().then((rows) => rows.map(adminFileSummary)),
    listAdminUsers(),
  ]);
  return (
    <Shell active="admin" initialUser={user}>
      <Admin
        initialFiles={files.status === "fulfilled" ? files.value : null}
        initialUsers={
          users.status === "fulfilled"
            ? users.value.map(({ id, name, email, role }) => ({
                id,
                name,
                email,
                role,
              }))
            : null
        }
      />
    </Shell>
  );
}
