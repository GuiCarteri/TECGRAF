"use client";
import { useI18n } from "@/lib/i18n/provider";
import { useState, useEffect, useRef } from "react";
import {
  Upload,
  FileCheck2,
  Check,
  ShieldCheck,
  ArrowRight,
  AlertTriangle,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import { api, post, formatBytes, authenticatedFetch } from "@/lib/api";
import { DlisClient } from "@/lib/dlis/client";
import {
  companyMatches,
  isDlisName,
  mayPublish,
  detectChannel,
  metersFactor,
  numericRange,
} from "@/lib/dlis/core.js";
import { Pick } from "./controls";
import { TreeView } from "./tree";
export function Publication({ draft: draftId }: { draft?: string }) {
  const { translate, message, locale } = useI18n();
  const [user, setUser] = useState<any>(null),
    [accountLoaded, setAccountLoaded] = useState(false),
    [file, setFile] = useState<File | null>(null),
    [meta, setMeta] = useState<any>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(""),
    [progress, setProgress] = useState(0),
    [stage, setStage] = useState(1),
    [confirmed, setConfirmed] = useState(false),
    [authorized, setAuthorized] = useState(false),
    [result, setResult] = useState<any>(null),
    [accountError, setAccountError] = useState(""),
    [existingDraft, setExistingDraft] = useState<any>(null),
    [restorable, setRestorable] = useState<any>(null),
    [copied, setCopied] = useState(false),
    [form, setForm] = useState({
      well: "",
      field: "",
      company: "",
      collection: "",
      run: "",
      location: "unknown",
      visibility: "public",
      depthLabel: "",
    });
  const parser = useRef<DlisClient | null>(null),
    input = useRef<HTMLInputElement>(null),
    stop = useRef(false);
  function loadAccount() {
    setAccountError("");
    setAccountLoaded(false);
    api("me", { signal: AbortSignal.timeout(10_000) })
      .then((d) => setUser(d.user))
      .catch((e) =>
        setAccountError(
          e?.name === "TimeoutError" ? "AUTH_UNAVAILABLE" : e.message,
        ),
      )
      .finally(() => setAccountLoaded(true));
  }
  useEffect(() => {
    stop.current = false;
    loadAccount();
    return () => {
      stop.current = true;
      parser.current?.destroy();
    };
  }, []);
  // Continuar um rascunho salvo anteriormente (/publish?draft=<id>).
  useEffect(() => {
    if (!draftId || !user) return;
    api("files/" + encodeURIComponent(draftId))
      .then(({ file: f }) => {
        if (f.status !== "draft" || !f.metadata) {
          setError("Rascunho não encontrado.");
          return;
        }
        setExistingDraft(f);
        setFile(null);
        setMeta({ ...f.metadata, validation: f.metadata.validation || [] });
        setForm({
          well: f.well || "",
          field: f.field || "",
          company: f.company || "",
          collection: f.collection || "",
          run: f.run || "",
          location: f.location || "unknown",
          visibility: f.visibility || "public",
          depthLabel: f.depth_label || "",
        });
        setStage(2);
      })
      .catch((e) => setError(e.message));
  }, [draftId, user]);
  // Autossalvamento local dos campos do formulário (nunca do arquivo).
  const draftKey = meta?.hash ? "strata:publish-draft:" + meta.hash : "";
  useEffect(() => {
    if (!draftKey || result || existingDraft) return;
    try {
      const raw = localStorage.getItem(draftKey);
      if (raw) setRestorable(JSON.parse(raw));
    } catch {
      /* armazenamento indisponível */
    }
  }, [draftKey]);
  useEffect(() => {
    if (!draftKey || result || restorable) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify(form));
    } catch {
      /* armazenamento indisponível */
    }
  }, [form, draftKey, result, restorable]);
  const update = (k: string, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setConfirmed(false);
  };
  async function read(f?: File) {
    if (!f) return;
    setError("");
    setResult(null);
    setStage(1);
    setMeta(null);
    setConfirmed(false);
    setAuthorized(false);
    if (!isDlisName(f.name)) {
      setError("Selecione um arquivo .DLIS.");
      return;
    }
    if (f.size > 512 * 1024 * 1024) {
      setError("O limite de envio é 512 MB por arquivo.");
      return;
    }
    setFile(f);
    setBusy("Lendo metadados e validando os frames…");
    setProgress(0);
    parser.current?.destroy();
    parser.current = new DlisClient();
    try {
      const m = await parser.current.parse(f),
        ranges: number[][] = [];
      m.validation = [];
      const totalFrames =
        m.logicalFiles.reduce((n: number, lf: any) => n + lf.frames.length, 0) ||
        1;
      let doneFrames = 0;
      for (const lf of m.logicalFiles) {
        for (const frame of lf.frames) {
          setProgress(Math.round((doneFrames++ / totalFrames) * 100));
          try {
            // Decodifica somente o canal de profundidade: evita carregar VDL/USIT na validação.
            const depthChannels = frame.channels.filter(
              (c: any) => c.kind === "DEPTH",
            );
            const r = await parser.current.decode(
              lf.index,
              frame.key,
              depthChannels.length === 1 ? [depthChannels[0].name] : undefined,
            );
            const ds = frame.channels.filter(
              (c: any) => detectChannel(c, r.strides[c.name]) === "DEPTH",
            );
            let range = null;
            if (ds.length === 1) {
              const raw = numericRange(r.data[ds[0].name]);
              const factor = metersFactor(ds[0].units);
              if (raw && factor !== null) {
                range = raw.map((v: number) => v * factor);
                ranges.push(range);
              }
            }
            m.validation.push({
              lf: lf.index,
              frame: frame.key,
              samples: r.frameCount,
              depthRangeMeters: range,
              ok: true,
            });
          } catch (e: any) {
            m.validation.push({
              lf: lf.index,
              frame: frame.key,
              ok: false,
              error: e.message,
            });
            m.warnings.push(frame.name + ": " + e.message);
          }
        }
      }
      const origins = m.logicalFiles.map((l: any) => l.origin).filter(Boolean),
        origin = origins[0] || {};
      const unique = (k: string) => {
        const v = [
          ...new Set(
            origins
              .map((o: any) => o[k])
              .filter((v: any) => v !== null && v !== "" && v !== undefined),
          ),
        ];
        return v.length === 1 ? String(v[0]) : "";
      };
      const label = ranges.length
        ? `${Math.min(...ranges.map((r) => r[0])).toFixed(3)}–${Math.max(...ranges.map((r) => r[1])).toFixed(3)} m`
        : "";
      setForm({
        well: unique("wellName"),
        field: unique("fieldName"),
        company: unique("company"),
        collection: "",
        run: unique("runNumber"),
        location: "unknown",
        visibility: "public",
        depthLabel: label,
      });
      setMeta(m);
      setStage(2);
    } catch (e: any) {
      setError(e.message);
    } finally {
      parser.current?.destroy();
      setBusy("");
      setProgress(0);
    }
  }
  function slimMetadata(m: any) {
    // Remove dados volumosos que o servidor não usa (limite de linha do D1 ≈ 2 MB).
    const { validation, ...rest } = m;
    return {
      ...rest,
      logicalFiles: m.logicalFiles.map((lf: any) => ({
        ...lf,
        parameters: (lf.parameters || []).map((p: any) => ({
          ...p,
          values: Array.isArray(p.values) ? p.values.slice(0, 8) : p.values,
        })),
      })),
    };
  }
  async function send(draft: boolean) {
    if (!meta || busy) return;
    if (!draft && (!confirmed || !authorized)) return;
    setError("");
    if (existingDraft) {
      setBusy(draft ? "Salvando rascunho…" : "Enviando para aprovação…");
      try {
        await api("files/" + existingDraft.id, {
          method: "PATCH",
          body: JSON.stringify(form),
        });
        const r = draft
          ? { id: existingDraft.id, status: "draft" }
          : await post("files/" + existingDraft.id + "/submit", {
              company: form.company,
              collection: form.collection,
              authorized,
              confirmed,
            });
        setResult(r);
        setStage(4);
      } catch (e: any) {
        setError(e.message);
      } finally {
        setBusy("");
      }
      return;
    }
    if (!file) return;
    setBusy("Enviando arquivo…");
    setProgress(0);
    let uploadId = "";
    try {
      const d = await post("uploads", {
        name: file.name,
        size: file.size,
        hash: meta.hash,
      });
      uploadId = d.id;
      const parts = [];
      const size = 8 * 1024 * 1024;
      for (let offset = 0, n = 1; offset < file.size; offset += size, n++) {
        if (stop.current) throw new Error(translate("Envio interrompido."));
        const part = await api("uploads/" + uploadId + "/part?n=" + n, {
          method: "PUT",
          body: file.slice(offset, offset + size),
        });
        parts.push(part);
        setProgress(
          Math.round((Math.min(offset + size, file.size) / file.size) * 95),
        );
      }
      setBusy("Conferindo integridade e registrando publicação…");
      const r = await post("uploads/" + uploadId + "/complete", {
        ...form,
        metadata: slimMetadata(meta),
        authorized,
        confirmed,
        parts,
        draft,
      });
      setProgress(100);
      try {
        localStorage.removeItem(draftKey);
      } catch {
        /* ignorado */
      }
      setResult(r);
      setStage(4);
    } catch (e: any) {
      setError(
        e.message + (e.requestId ? " (" + translate("Código do erro:") + " " + e.requestId + ")" : ""),
      );
      if (uploadId)
        api("uploads/" + uploadId, { method: "DELETE" }).catch(() => {});
    } finally {
      setBusy("");
    }
  }
  if (accountLoaded && (accountError || !user))
    return (
      <div className="standard-page">
        <div className="page-heading">
          <div>
            <div className="eyebrow">{translate("CONTRIBUIR COM DADOS")}</div>
            <h1>{translate("Publicar DLIS")}</h1>
          </div>
        </div>
        <div className="panel prose" role="alert">
          <AlertTriangle size={32} />
          <p>{message(accountError || "Entre na sua conta para continuar.")}</p>
          <button
            className="button primary"
            style={{ marginTop: 20 }}
            onClick={loadAccount}
          >
            {translate("Tentar de novo")}
          </button>
        </div>
      </div>
    );
  if (accountLoaded && !mayPublish(user?.role))
    return (
      <div className="standard-page">
        <div className="page-heading">
          <div>
            <div className="eyebrow">{translate("CONTRIBUIR COM DADOS")}</div>
            <h1>{translate("Publicar DLIS")}</h1>
          </div>
        </div>
        <div className="panel prose">
          <ShieldCheck size={32} />
          <h2>{translate("Acesso de publicador necessário")}</h2>
          <p>
            {translate(
              "Sua conta pode visualizar arquivos e salvar análises. Um administrador deve atribuir o papel de publicador para habilitar envios.",
            )}
          </p>
          <p className="status-label">
            {translate("Seu papel atual:")} <b>{user?.role}</b>
          </p>
          <p className="status-label" style={{ overflowWrap: "anywhere" }}>
            {translate("Seu ID:")} <code>{user?.id}</code>
          </p>
          <button
            className="button compact"
            onClick={() => {
              navigator.clipboard
                ?.writeText(String(user?.id || ""))
                .then(() => setCopied(true))
                .catch(() => {});
            }}
          >
            {copied ? translate("Copiado") : translate("Copiar ID")}
          </button>
          <p className="status-label">
            {translate(
              "Envie este ID ao administrador para receber o papel de publicador.",
            )}
          </p>
          <a className="button" href="/account" style={{ marginTop: 20 }}>
            {translate("Ver minha conta")}
          </a>
        </div>
      </div>
    );
  const detected =
      meta?.logicalFiles.map((lf: any) => lf.origin?.company).filter(Boolean) ||
      [],
    matches =
      detected.length > 0 &&
      detected.every((c: string) => companyMatches(c, form.company));
  return (
    <div className="standard-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">{translate("CONTRIBUIR COM DADOS")}</div>
          <h1>
            {translate("Publicar DLIS")}
            <span className="title-period">.</span>
          </h1>
          <p>
            {translate(
              "Confirme a origem. Revise o conteúdo. Compartilhe com autorização.",
            )}
          </p>
        </div>
        <span className="badge">
          <ShieldCheck size={14} />
          {translate("Revisão antes da publicação")}
        </span>
      </div>
      <div className="step-line">
        {[
          translate("Arquivo"),
          translate("Metadados"),
          translate("Revisão"),
          translate("Enviado"),
        ].map((s, i) => (
          <span key={s} className={stage === i + 1 ? "current" : ""}>
            <b>{stage > i + 1 ? <Check size={12} /> : i + 1}</b>
            {s}
          </span>
        ))}
      </div>
      {error && (
        <div className="notice error" role="alert">
          {message(error)}
        </div>
      )}
      {!accountLoaded && (
        <div className="notice" role="status">
          {translate("Verificando sua conta…")}
        </div>
      )}
      {restorable && (
        <div className="notice" role="status">
          {translate("Há campos preenchidos anteriormente para este arquivo.")}{" "}
          <button
            className="button compact"
            onClick={() => {
              setForm((f) => ({ ...f, ...restorable, depthLabel: f.depthLabel }));
              setRestorable(null);
            }}
          >
            {translate("Restaurar o que você estava preenchendo")}
          </button>{" "}
          <button className="button compact" onClick={() => setRestorable(null)}>
            {translate("Descartar")}
          </button>
        </div>
      )}
      {busy && (
        <div className="notice" role="status">
          {message(busy)}
          {progress > 0 && <Progress value={progress} className="mt-3" />}
        </div>
      )}
      {result ? (
        <div className="panel stack">
          <FileCheck2 size={40} color="#237a74" />
          <h2>
            {result.status === "draft"
              ? translate("Rascunho salvo.")
              : translate("Arquivo recebido para revisão.")}
          </h2>
          <p>
            {result.status === "draft"
              ? translate(
                  "O rascunho fica só com você e não entra na fila de revisão. Continue quando quiser.",
                )
              : translate(
                  "Ele ainda não aparece na biblioteca pública. Um administrador conferirá os metadados e a autorização.",
                )}
          </p>
          <div className="row">
            <span className="badge warning">
              {result.status === "draft"
                ? translate("Rascunho")
                : result.status === "review"
                  ? translate("Revisão necessária")
                  : translate("Pendente")}
            </span>
            {result.status === "draft" && (
              <a
                className="button"
                href={"/publish?draft=" + encodeURIComponent(result.id)}
              >
                {translate("Continuar edição")}
              </a>
            )}
            <a className="button primary" href={"/viewer?file=" + result.id}>
              {translate("Abrir arquivo")}
              <ArrowRight size={16} />
            </a>
            <a className="button" href="/account">
              {translate("Acompanhar na minha conta")}
            </a>
            <a className="button" href={"/tree?focus=" + result.id}>
              {translate("Ver na árvore")}
            </a>
          </div>
          <TreeView focus={result.id} compact />
        </div>
      ) : stage === 1 ? (
        <label
          className="upload-zone"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (busy) setError("Aguarde a leitura atual terminar.");
            else read(e.dataTransfer.files[0]);
          }}
        >
          <Upload size={35} />
          <strong>{translate("Selecione seu arquivo DLIS")}</strong>
          <p>
            {translate("RP66 V1 · até 512 MB · nenhuma publicação automática")}
          </p>
          <input
            disabled={!!busy}
            ref={input}
            type="file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              read(f);
            }}
          />
        </label>
      ) : (
        <div className="stack">
          <div className="panel">
            <div className="row spaced">
              <h2>
                {stage === 2
                  ? translate("Confirme os metadados")
                  : translate("Prévia da publicação")}
              </h2>
              <span className="file-kind">
                {(file || existingDraft) &&
                  formatBytes((file?.size ?? existingDraft.size) as number, locale)}
              </span>
              {existingDraft && (
                <span className="badge">{translate("Rascunho")}</span>
              )}
            </div>
            <p className="status-label">
              {file?.name || existingDraft?.original_name}
            </p>
            <div className="notice">
              <b>{translate("Empresa encontrada no arquivo:")}</b>{" "}
              {[...new Set(detected)].join(" / ") || translate("Não informada")}
            </div>
            {!matches && (
              <div className="notice warning">
                <AlertTriangle size={17} />
                {translate(
                  "Os metadados do arquivo não correspondem à empresa selecionada, ou não informam a empresa. A divergência ficará registrada para revisão.",
                )}
              </div>
            )}
            {meta?.warnings.length > 0 && (
              <div className="notice warning">
                {meta.warnings.map((w: string, i: number) => (
                  <p key={i}>{message(w)}</p>
                ))}
              </div>
            )}
            <div className="form-grid">
              {[
                ["well", translate("Nome do poço")],
                ["field", translate("Campo")],
                ["company", translate("Empresa confirmada *")],
                ["collection", translate("Coleção / fonte de dados *")],
                ["run", "Run"],
                ["depthLabel", translate("Profundidade disponível (extraída)")],
              ].map(([k, label]) => (
                <label className="form-field" key={k}>
                  {label}
                  <input
                    disabled={stage === 3 || k === "depthLabel"}
                    value={(form as any)[k]}
                    onChange={(e) => update(k, e.target.value)}
                    placeholder={
                      k === "collection"
                        ? translate("Ex.: VOLVE ou ANP – TERRESTRE")
                        : translate("Não informado")
                    }
                  />
                  {k === "collection" && (
                    <small>
                      {translate(
                        "A fonte é confirmada por você. Empresa, prestador e coleção são campos diferentes.",
                      )}
                    </small>
                  )}
                </label>
              ))}
              <label className="form-field">
                {translate("Ambiente")}
                <Pick
                  label={translate("Ambiente do poço")}
                  value={form.location}
                  onChange={(v) => update("location", v)}
                  options={[
                    { value: "unknown", label: translate("Não informado") },
                    {
                      value: "onshore",
                      label: translate("Terrestre / Onshore"),
                    },
                    {
                      value: "offshore",
                      label: translate("Marítimo / Offshore"),
                    },
                  ]}
                />
              </label>
              <label className="form-field">
                {translate("Visibilidade desejada")}
                <Pick
                  label={translate("Visibilidade do arquivo")}
                  value={form.visibility}
                  onChange={(v) => update("visibility", v)}
                  options={[
                    {
                      value: "public",
                      label: translate("Público após aprovação"),
                    },
                    {
                      value: "unlisted",
                      label: translate("Não listado após aprovação"),
                    },
                    {
                      value: "private",
                      label: translate(
                        "Privado: somente autor e administradores",
                      ),
                    },
                  ]}
                />
              </label>
            </div>
            <div className="section-heading">
              <h3>{translate("Conteúdo do arquivo")}</h3>
              <span className="badge">
                {meta?.logicalFiles.length}
                {translate("Logical file(s)")}
              </span>
            </div>
            <Table className="technical-table">
              <TableHeader>
                <TableRow>
                  {[
                    "LF",
                    translate("Frame"),
                    translate("Canais"),
                    translate("Amostras"),
                    translate("Intervalo (m)"),
                    translate("Leitura"),
                  ].map((x) => (
                    <TableHead key={x}>{x}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {meta?.validation.map((v: any, i: number) => (
                  <TableRow key={i}>
                    <TableCell>{v.lf + 1}</TableCell>
                    <TableCell>{v.frame}</TableCell>
                    <TableCell>
                      {
                        meta.logicalFiles[v.lf].frames.find(
                          (f: any) => f.key === v.frame,
                        )?.channels.length
                      }
                    </TableCell>
                    <TableCell>{v.samples ?? "—"}</TableCell>
                    <TableCell>
                      {v.depthRangeMeters
                        ?.map((n: number) => n.toFixed(3))
                        .join("–") || translate("Não disponível")}
                    </TableCell>
                    <TableCell>
                      {v.ok ? translate("Decodificado") : v.error}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="hash" style={{ marginTop: 20, color: "#78909f" }}>
              SHA-256 · {meta?.hash || existingDraft?.hash}
            </div>
          </div>
          <div className="panel stack">
            <p className="status-label">
              {translate(
                "Para salvar como rascunho, as confirmações e os campos obrigatórios são opcionais.",
              )}
            </p>
            <label className="check-row">
              <Checkbox
                checked={confirmed}
                onCheckedChange={(v) => setConfirmed(v === true)}
              />{" "}
              {translate(
                "Conferi o poço, a empresa e a coleção. Confirmo as informações acima.",
              )}
            </label>
            <label className="check-row">
              <Checkbox
                checked={authorized}
                onCheckedChange={(v) => setAuthorized(v === true)}
              />{" "}
              {translate(
                "Confirmo que possuo autorização para publicar este arquivo com a visibilidade selecionada.",
              )}
            </label>
            <div className="row spaced">
              <button
                className="button"
                disabled={!!busy}
                onClick={() =>
                  stage === 3
                    ? setStage(2)
                    : existingDraft
                      ? window.location.assign("/account")
                      : setStage(1)
                }
              >
                {translate("Voltar")}
              </button>
              <button
                className="button"
                disabled={!!busy || !meta}
                onClick={() => send(true)}
              >
                {translate("Salvar como rascunho")}
              </button>
              {stage === 2 ? (
                <button
                  className="button primary"
                  disabled={
                    !confirmed ||
                    !authorized ||
                    !form.company ||
                    !form.collection ||
                    !!busy
                  }
                  onClick={() => setStage(3)}
                >
                  {translate("Revisar publicação")}
                  <ArrowRight size={16} />
                </button>
              ) : (
                <button
                  className="button primary"
                  disabled={!!busy || !confirmed || !authorized}
                  onClick={() => send(false)}
                >
                  <Upload size={16} />
                  {translate("Enviar para aprovação")}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
