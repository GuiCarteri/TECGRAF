"use client";
import { adminFileSummary, type AdminFile } from "@/lib/admin-file";
import { useHydrated } from "./use-hydrated";
import { useI18n } from "@/lib/i18n/provider";
import { useState } from "react";
import { ShieldCheck, ArrowUpRight } from "lucide-react";
import { toast } from "sonner";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import type { PublicationFile, UserProfile } from "@/lib/api-types";
import { DlisClient } from "@/lib/dlis/client";
import { api, post, authenticatedFetch } from "@/lib/api";
import { Pick } from "./controls";
import { DeletePublication } from "./delete-publication";
export function Admin({
  initialFiles,
  initialUsers,
}: {
  initialFiles: AdminFile[] | null;
  initialUsers: UserProfile[] | null;
}) {
  const hydrated = useHydrated();
  const { translate, message } = useI18n();
  const [files, setFiles] = useState(initialFiles),
    [users, setUsers] = useState(initialUsers),
    [review, setReview] = useState<AdminFile | null>(null),
    [note, setNote] = useState(""),
    [collection, setCollection] = useState(""),
    [checked, setChecked] = useState(false),
    [indexProgress, setIndexProgress] = useState(""),
    [saving, setSaving] = useState(false);
  async function role(id: string, role: string) {
    try {
      await post("admin/users", { id, role });
      const updated = await api<{ users: UserProfile[] }>("admin/users", {
        signal: AbortSignal.timeout(30000),
      });
      setUsers(updated.users);
      toast.success(translate("Permissão atualizada."));
    } catch (error) {
      const reason = error instanceof Error ? error.message : "UNKNOWN_ERROR";
      toast.error(message(reason));
    }
  }
  async function reindex() {
    if (!review || saving) return;
    setSaving(true);
    setIndexProgress(translate("Lendo estrutura e metadados do DLIS…"));
    const worker = new DlisClient((step, percent) =>
      setIndexProgress(
        message(step) + (percent === undefined ? "" : " " + percent + "%"),
      ),
    );
    try {
      const path = "files/" + review.id;
      const response = await authenticatedFetch("/api/" + path + "/content");
      if (!response.ok) throw Error("Arquivo indisponível.");
      const metadata = await worker.inspect(
        new File([await response.blob()], review.original_name),
      );
      await post(path + "/reindex", { metadata });
      const companies = metadata.logicalFiles.map(
        (lf) => lf.origin?.company ?? "",
      );
      setReview((current) =>
        current?.id === review.id ? { ...current, companies } : current,
      );
      setFiles(
        (previous) =>
          previous?.map((file) =>
            file.id === review.id ? { ...file, companies } : file,
          ) ?? null,
      );
      toast.success(translate("Índice atualizado."));
    } catch (error) {
      toast.error(
        message(error instanceof Error ? error.message : "UNKNOWN_ERROR"),
      );
    } finally {
      worker.destroy();
      setIndexProgress("");
      setSaving(false);
    }
  }
  async function decide(status: string) {
    if (!review) return;
    setSaving(true);
    try {
      await post("admin/files", {
        id: review.id,
        status,
        note,
        collection,
        reviewed: checked,
      });
      const updated = await api<{ files: PublicationFile[] }>("admin/files", {
        signal: AbortSignal.timeout(30000),
      });
      setFiles(updated.files.map(adminFileSummary));
      setReview(null);
      toast.success(translate("Revisão registrada."));
    } catch (error) {
      const reason = error instanceof Error ? error.message : "UNKNOWN_ERROR";
      toast.error(message(reason));
    } finally {
      setSaving(false);
    }
  }
  const loadError = (
    <p role="alert">
      {message("UNKNOWN_ERROR")}{" "}
      <a href="/admin">{translate("Tentar novamente")}</a>
    </p>
  );
  return (
    <div className="standard-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">{translate("GOVERNANÇA DOS DADOS")}</div>
          <h1>
            {translate("Administração")}
            <span className="title-period">.</span>
          </h1>
          <p>
            {translate(
              "Revise as publicações e gerencie as permissões da equipe.",
            )}
          </p>
        </div>
        <ShieldCheck size={33} color="#557f8d" />
      </div>
      <fieldset
        disabled={!hydrated}
        aria-label={translate("Administração")}
        className="min-w-0 border-0 p-0 m-0"
      >
        <Tabs defaultValue="files">
          <TabsList>
            <TabsTrigger value="files">
              {translate("Arquivos ·")}
              {files?.length ?? "—"}
            </TabsTrigger>
            <TabsTrigger value="users">
              {translate("Usuários ·")}
              {users?.length ?? "—"}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="files">
            <div className="panel">
              {files === null ? (
                loadError
              ) : !files.length ? (
                <p className="status-label">
                  {translate("Nenhuma publicação aguardando revisão.")}
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      {[
                        translate("Arquivo / Poço"),
                        translate("Coleção"),
                        translate("Empresa confirmada"),
                        translate("Status"),
                        translate("Publicador"),
                        "",
                      ].map((h) => (
                        <TableHead key={h}>{h}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {files.map((f) => (
                      <TableRow key={f.id}>
                        <TableCell>
                          {f.well || translate("Não informado")}
                          <br />
                          <small>{f.original_name}</small>
                        </TableCell>
                        <TableCell>{f.collection}</TableCell>
                        <TableCell>{f.company}</TableCell>
                        <TableCell>
                          <span className="badge">
                            {
                              {
                                draft: translate("Rascunho"),
                              pending: translate("Pendente"),
                                review: translate("Revisão necessária"),
                                validated: translate("Validado"),
                                archived: translate("Arquivado"),
                                deleting: translate("Exclusão pendente"),
                              }[f.status]
                            }
                          </span>
                        </TableCell>
                        <TableCell>{f.publisher}</TableCell>
                        <TableCell>
                          <button
                            className="button compact"
                            disabled={f.status === "deleting"}
                            onClick={() => {
                              setReview(f);
                              setCollection(f.collection);
                              setNote(f.review_note || "");
                              setChecked(false);
                            }}
                          >
                            {translate("Revisar")}
                          </button>
                          <DeletePublication
                            id={f.id}
                            name={f.original_name}
                            onDeleted={(id) =>
                              setFiles(
                                (current) =>
                                  current?.filter((file) => file.id !== id) ??
                                  null,
                              )
                            }
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          </TabsContent>
          <TabsContent value="users">
            <div className="panel">
              {users === null ? (
                loadError
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{translate("Nome")}</TableHead>
                      <TableHead>{translate("E-mail")}</TableHead>
                      <TableHead>{translate("Papel")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {users.map((u) => (
                      <TableRow key={u.id}>
                        <TableCell>{u.name}</TableCell>
                        <TableCell>{u.email}</TableCell>
                        <TableCell>
                          <Pick
                            label={translate("Permissão de ") + u.name}
                            value={u.role}
                            onChange={(v) => role(u.id, v)}
                            options={[
                              { value: "user", label: translate("Usuário") },
                              {
                                value: "publisher",
                                label: translate("Publicador"),
                              },
                              {
                                value: "admin",
                                label: translate("Administrador"),
                              },
                            ]}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </fieldset>
      <Dialog
        open={!!review}
        onOpenChange={(o) => {
          if (!o) setReview(null);
        }}
      >
        <DialogContent className="large-dialog">
          <DialogHeader>
            <DialogTitle>{translate("Revisar publicação")}</DialogTitle>
            <DialogDescription>{review?.original_name}</DialogDescription>
          </DialogHeader>
          {review && (
            <>
              <dl className="meta-grid">
                <div>
                  <dt>{translate("Empresa declarada")}</dt>
                  <dd>{review.company}</dd>
                </div>
                <div>
                  <dt>{translate("Empresas nos metadados")}</dt>
                  <dd>
                    {review.companies
                      .map((company) => company || translate("Não informada"))
                      .join(" / ")}
                  </dd>
                </div>
                <div>
                  <dt>{translate("Autorização do publicador")}</dt>
                  <dd>
                    {review.authorization
                      ? translate("Confirmada")
                      : translate("Não confirmada")}
                  </dd>
                </div>
                <div>
                  <dt>{translate("Visibilidade")}</dt>
                  <dd>
                    {review.visibility
                      ? message(review.visibility)
                      : translate("Não informado")}
                  </dd>
                </div>
                <div>
                  <dt>{translate("SHA-256 verificado no servidor")}</dt>
                  <dd className="hash">{review.hash}</dd>
                </div>
              </dl>
              <a
                className="button"
                target="_blank"
                rel="noopener"
                href={"/viewer?file=" + review.id}
              >
                {translate("Abrir arquivo real no visualizador")}
                <ArrowUpRight size={16} />
              </a>
              <button
                type="button"
                className="button"
                disabled={saving}
                onClick={reindex}
              >
                {translate("Reindexar DLIS")}
              </button>
              {indexProgress && <p role="status">{indexProgress}</p>}
              <label className="form-field">
                {translate("Coleção / fonte")}
                <input
                  value={collection}
                  onChange={(e) => setCollection(e.target.value)}
                />
              </label>
              <label className="form-field">
                {translate("Parecer da revisão *")}
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={translate(
                    "Justifique a organização e a aprovação ou solicite correções.",
                  )}
                />
              </label>
              <label className="check-row">
                <Checkbox
                  checked={checked}
                  onCheckedChange={(v) => setChecked(v === true)}
                />{" "}
                {translate(
                  "Conferi o arquivo real, os metadados, a empresa, a fonte e a autorização de publicação.",
                )}
              </label>
              <div className="row">
                <button
                  disabled={saving || !note.trim()}
                  className="button"
                  onClick={() => decide("review")}
                >
                  {translate("Solicitar revisão")}
                </button>
                <button
                  disabled={saving}
                  className="button danger"
                  onClick={() => decide("archived")}
                >
                  {translate("Arquivar")}
                </button>
                <button
                  disabled={
                    saving || !checked || !note.trim() || !collection.trim()
                  }
                  className="button primary"
                  onClick={() => decide("validated")}
                >
                  {translate("Aprovar publicação")}
                </button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
