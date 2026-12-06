type Pending = {
  resolve: (d: any) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};
const START_TIMEOUT_MS = 15_000;
const START_ERROR =
  "Não foi possível iniciar o leitor de DLIS neste navegador. Recarregue a página ou tente outro navegador.";
const TIMEOUT_ERROR =
  "A leitura demorou demais e foi interrompida. Tente novamente ou use um arquivo menor.";
/**
 * Cliente do Web Worker de leitura DLIS.
 * Garante que nenhuma falha seja silenciosa: se o worker não iniciar, morrer ou
 * demorar demais, toda requisição pendente (e futura) é rejeitada com mensagem clara.
 */
export class DlisClient {
  worker: Worker | null = null;
  seq = 0;
  pending = new Map<number, Pending>();
  dead: Error | null = null;
  ready: Promise<void>;
  constructor(private onProgress?: (phase: string) => void) {
    let readyResolve: () => void = () => {};
    let readyReject: (e: Error) => void = () => {};
    this.ready = new Promise<void>((res, rej) => {
      readyResolve = res;
      readyReject = rej;
    });
    // Evita aviso de rejeição não tratada quando ninguém aguardou `ready`.
    this.ready.catch(() => {});
    const startTimer = setTimeout(
      () => this.fail(new Error(START_ERROR), readyReject),
      START_TIMEOUT_MS,
    );
    try {
      this.worker = new Worker(
        new URL("../../workers/dlis.worker.ts", import.meta.url),
        { type: "module" },
      );
    } catch (e) {
      clearTimeout(startTimer);
      console.error("[STRATA] falha ao criar o worker DLIS", e);
      this.fail(new Error(START_ERROR), readyReject);
      return;
    }
    this.worker.onmessage = ({ data }) => {
      if (data?.ready) {
        clearTimeout(startTimer);
        readyResolve();
        return;
      }
      if (data?.progress) {
        this.onProgress?.(data.progress);
        return;
      }
      const p = this.pending.get(data?.id);
      if (!p) return;
      clearTimeout(p.timer);
      this.pending.delete(data.id);
      data.error ? p.reject(new Error(data.error)) : p.resolve(data.result);
    };
    const onFailure = (ev: any) => {
      clearTimeout(startTimer);
      console.error("[STRATA] erro no worker DLIS", {
        message: ev?.message,
        filename: ev?.filename,
        lineno: ev?.lineno,
      });
      this.fail(new Error(START_ERROR), readyReject);
    };
    this.worker.onerror = onFailure;
    this.worker.onmessageerror = onFailure;
  }
  private fail(error: Error, readyReject?: (e: Error) => void) {
    if (this.dead) return;
    this.dead = error;
    readyReject?.(error);
    this.worker?.terminate();
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(error);
    }
    this.pending.clear();
  }
  async request(
    type: string,
    data: any = {},
    transfer: Transferable[] = [],
    timeoutMs = 120_000,
  ) {
    if (this.dead) throw this.dead;
    await this.ready;
    if (this.dead || !this.worker) throw this.dead || new Error(START_ERROR);
    return new Promise<any>((resolve, reject) => {
      const id = ++this.seq;
      const timer = setTimeout(
        () => this.fail(new Error(TIMEOUT_ERROR)),
        timeoutMs,
      );
      this.pending.set(id, { resolve, reject, timer });
      this.worker!.postMessage({ id, type, ...data }, transfer);
    });
  }
  async parse(file: File) {
    const buffer = await file.arrayBuffer();
    // ~2 s por 10 MB, mínimo 60 s
    const timeout = Math.max(60_000, (file.size / 10_000_000) * 4_000 + 30_000);
    return this.request("parse", { buffer }, [buffer], timeout);
  }
  decode(logicalFileIndex: number, frameKey: string, channels?: string[]) {
    return this.request("decode", { logicalFileIndex, frameKey, channels });
  }
  destroy() {
    const closed = new Error("Arquivo fechado.");
    this.dead = this.dead || closed;
    this.worker?.terminate();
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(closed);
    }
    this.pending.clear();
  }
}
