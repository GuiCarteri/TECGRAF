import { api } from "./api";
import type { DraftDocument, Revision } from "./draft-document";
let opening: Promise<IDBDatabase> | undefined;
async function db() {
  if (!opening)
    opening = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("strata-workspace-v1", 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore("entries");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch((e) => {
      opening = undefined;
      throw e;
    });
  return opening;
}
export async function getLocal<T>(key: string): Promise<T | undefined> {
  const database = await db();
  return new Promise((resolve, reject) => {
    const req = database.transaction("entries").objectStore("entries").get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export async function putLocal(key: string, value: unknown) {
  const database = await db();
  return new Promise<void>((resolve, reject) => {
    const tx = database.transaction("entries", "readwrite");
    tx.objectStore("entries").put(value, key);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}
interface LocalRevision extends Revision {
  pending?: boolean;
}
export interface DraftEntry {
  id: string;
  versions: LocalRevision[];
}
async function listLocal(owner: string): Promise<DraftEntry[]> {
  const database = await db(),
    prefix = "draft/" + owner + "/";
  return new Promise((resolve, reject) => {
    const req = database
      .transaction("entries")
      .objectStore("entries")
      .getAll(IDBKeyRange.bound(prefix, prefix + "\uffff"));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function locked<T>(owner: string, action: () => Promise<T>) {
  return navigator.locks.request("strata-drafts/" + owner, action);
}
const key = (owner: string, id: string) => "draft/" + owner + "/" + id;
export async function saveLocal(
  owner: string,
  id: string,
  document: DraftDocument,
  published: boolean,
  expected?: string,
) {
  return locked(owner, async () => {
    let entry = (await getLocal<DraftEntry>(key(owner, id))) ?? {
      id,
      versions: [],
    };
    const previous = entry.versions.at(-1);
    if (previous && expected !== previous.mutation)
      throw Error("DRAFT_CONFLICT");
    const revision: LocalRevision = {
      id,
      revision: (previous?.revision ?? 0) + 1,
      mutation: crypto.randomUUID(),
      document,
      published,
      savedAt: new Date().toISOString(),
      pending: true,
    };
    entry = { id, versions: [...entry.versions, revision] };
    await putLocal(key(owner, id), entry);
    return revision;
  });
}
export const localDrafts = listLocal;
export async function syncDrafts(owner: string) {
  return locked(owner, async () => {
    const remote = await api<{ drafts: Revision[] }>("drafts", {
      signal: AbortSignal.timeout(12000),
    });
    for (const entry of await listLocal(owner)) {
      const pending = entry.versions.filter((v) => v.pending);
      const serverHead = remote.drafts.find((row) => row.id === entry.id);
      if (
        serverHead &&
        pending.length &&
        serverHead.revision >= pending[0].revision
      ) {
        const server = await api<{ versions: Revision[] }>(
          "drafts/" + entry.id,
        );
        const unsent = pending.filter(
          (v) => !server.versions.some((r) => r.mutation === v.mutation),
        );
        if (unsent.length && serverHead.revision >= unsent[0].revision) {
          const id = crypto.randomUUID();
          const versions = unsent.map((v, i) => ({
            ...v,
            id,
            revision: i + 1,
            published: false,
            pending: true,
          }));
          await putLocal(key(owner, id), { id, versions });
          await putLocal(key(owner, entry.id), {
            id: entry.id,
            versions: server.versions.reverse(),
          });
          entry.id = id;
          entry.versions = versions;
        }
      }
      for (const v of entry.versions.filter((v) => v.pending)) {
        await api("drafts/" + v.id, {
          method: "PUT",
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            owner,
            base: v.revision - 1,
            mutation: v.mutation,
            document: v.document,
            published: v.published,
          }),
        });
        v.pending = false;
        await putLocal(key(owner, v.id), entry);
      }
    }
    for (const row of remote.drafts) {
      const cached = await getLocal<DraftEntry>(key(owner, row.id));
      if (!cached || row.revision > (cached.versions.at(-1)?.revision ?? 0)) {
        const result = await api<{ versions: Revision[] }>("drafts/" + row.id);
        await putLocal(key(owner, row.id), {
          id: row.id,
          versions: result.versions.reverse(),
        });
      }
    }
  });
}
