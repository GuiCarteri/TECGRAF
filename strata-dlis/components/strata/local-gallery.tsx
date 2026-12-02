"use client";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/provider";
import { DlisClient } from "@/lib/dlis/client";
import type { CurveThumbnail } from "@/lib/dlis/types";
import { getLocal, putLocal } from "@/lib/local-workspace";
import { useHydrated } from "./use-hydrated";
import { Thumbnail } from "./thumbnail";
interface Folder extends FileSystemDirectoryHandle {
  values(): AsyncIterable<Folder | FileSystemFileHandle>;
  queryPermission(): Promise<PermissionState>;
  requestPermission(): Promise<PermissionState>;
}
type Item = {
  path: string;
  file: File;
  well?: string;
  trace?: CurveThumbnail | null;
  error?: string;
};
async function walk(folder: Folder, prefix = "", items: Item[] = []) {
  for await (const handle of folder.values()) {
    const path = prefix + handle.name;
    if (handle.kind === "directory")
      await walk(handle as Folder, path + "/", items);
    else if (/\.dlis$/i.test(path))
      items.push({
        path,
        file: await (handle as FileSystemFileHandle).getFile(),
      });
  }
  return items;
}
async function dropped(entry: FileSystemEntry, items: Item[]) {
  if (entry.isFile) {
    if (/\.dlis$/i.test(entry.name))
      items.push({
        path: entry.fullPath,
        file: await new Promise<File>((ok, no) =>
          (entry as FileSystemFileEntry).file(ok, no),
        ),
      });
  } else {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, no) =>
        reader.readEntries(ok, no),
      );
      if (!batch.length) break;
      for (const e of batch) await dropped(e, items);
    }
  }
}
export function LocalGallery({
  owner,
  onOpen,
}: {
  owner: string;
  onOpen: (file: File) => void;
}) {
  const { translate: t, message } = useI18n(),
    [items, setItems] = useState<Item[]>([]),
    [folder, setFolder] = useState<Folder>(),
    [status, setStatus] = useState(""),
    [active, setActive] = useState(false);
  const hydrated = useHydrated(),
    [open, setOpen] = useState(false);
  const version = useRef(0),
    cache = useRef(new Map<string, Item>()),
    busy = useRef(false),
    worker = useRef<DlisClient | null>(null);
  const picker = (windowObject: Window) =>
    (windowObject as Window & { showDirectoryPicker?: () => Promise<Folder> })
      .showDirectoryPicker;
  async function inspect(files: Item[], generation: number) {
    const next: Item[] = [];
    for (const item of files.sort((a, b) => a.path.localeCompare(b.path))) {
      if (generation !== version.current) return;
      const known = cache.current.get(item.path);
      if (
        known &&
        known.file.size === item.file.size &&
        known.file.lastModified === item.file.lastModified
      )
        next.push(known);
      else {
        try {
          worker.current = new DlisClient();
          const m = await worker.current.inspect(item.file);
          next.push({
            ...item,
            well: m.logicalFiles[0]?.origin?.wellName,
            trace: m.thumbnail,
          });
        } catch (e) {
          next.push({
            ...item,
            error: e instanceof Error ? e.message : "UNKNOWN_ERROR",
          });
        } finally {
          if (generation === version.current) {
            worker.current?.destroy();
            worker.current = null;
          }
        }
      }
    }
    if (generation === version.current) {
      cache.current = new Map(next.map((i) => [i.path, i]));
      setItems(next);
    }
  }
  async function scan(source: () => Promise<Item[]>, replace = false) {
    if (busy.current && !replace) return;
    const g = ++version.current;
    worker.current?.destroy();
    if (replace) cache.current.clear();
    busy.current = true;
    setActive(true);
    setStatus("");
    try {
      await inspect(await source(), g);
    } catch (e) {
      if (g === version.current)
        setStatus(e instanceof Error ? e.message : "UNKNOWN_ERROR");
    } finally {
      if (g === version.current) {
        busy.current = false;
        setActive(false);
      }
    }
  }
  const refresh = useEffectEvent(async (dir: Folder) => {
    if ((await dir.queryPermission()) === "granted")
      await scan(() => walk(dir));
  });
  useEffect(() => {
    let live = true;
    const generation=version;
    getLocal<Folder>("folder/" + owner)
      .then((v) => {
        if (live) setFolder(v);
      })
      .catch(() => {});
    return () => {
      live = false;
      generation.current++;
      worker.current?.destroy();
    };
  }, [owner]);
  useEffect(() => {
    if (!folder) return;
    const f = () => {
      if (!document.hidden) void refresh(folder).catch(() => {});
    };
    f();
    const timer = setInterval(f, 8000);
    window.addEventListener("focus", f);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", f);
    };
  }, [folder]);
  async function choose(reuse: boolean) {
    try {
      const pick = picker(window);
      if (!pick) return;
      const dir = reuse && folder ? folder : await pick.call(window);
      if ((await dir.requestPermission()) !== "granted") return;
      await putLocal("folder/" + owner, dir);
      setFolder(dir);
      await scan(() => walk(dir), true);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        setStatus(e instanceof Error ? e.message : "UNKNOWN_ERROR");
    }
  }
  if(!hydrated)return <button className="panel" disabled>{t("Galeria da pasta local")}</button>;
  return (
    <details className="panel" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{t("Galeria da pasta local")}</summary>
      {open && (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={async (e) => {
            e.preventDefault();
            const entries = Array.from(e.dataTransfer.items)
              .map((i) => i.webkitGetAsEntry?.())
              .filter((v): v is FileSystemEntry => !!v);
            const files = Array.from(e.dataTransfer.files);
            setFolder(undefined);
            await scan(async () => {
              if (!entries.length)
                return files
                  .filter((f) => /\.dlis$/i.test(f.name))
                  .map((file) => ({ file, path: file.name }));
              const rows: Item[] = [];
              for (const entry of entries) await dropped(entry, rows);
              return rows;
            }, true);
          }}
        >
          <p>
            {t(
              "Arraste uma pasta ou arquivos DLIS. A leitura acontece neste navegador.",
            )}
          </p>
          {hydrated && picker(window) && (
            <button className="button" onClick={() => choose(false)}>
              {t("Escolher pasta")}
            </button>
          )}
          {folder && (
            <button className="button" onClick={() => choose(true)}>
              {t("Atualizar pasta")} · {folder.name}
            </button>
          )}
          <label>
            {t("Selecionar arquivo DLIS")}{" "}
            <input
              type="file"
              multiple
              accept=".dlis"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                setFolder(undefined);
                void scan(
                  async () => files.map((file) => ({ file, path: file.name })),
                  true,
                );
              }}
            />
          </label>
          <p role="status">
            {active
              ? t("Carregando…")
              : status
                ? message(status)
                : items.length + " DLIS"}
          </p>
          <div className="files-grid">
            {items.map((i) => (
              <article className="file-card" key={i.path}>
                {i.trace && <Thumbnail trace={i.trace} />}
                <strong>{i.well || i.file.name}</strong>
                <small>{i.path}</small>
                {i.error ? (
                  <p>{message(i.error)}</p>
                ) : (
                  <button className="button" onClick={() => onOpen(i.file)}>
                    {t("Abrir visualizador")}
                  </button>
                )}
              </article>
            ))}
          </div>
        </div>
      )}
    </details>
  );
}
