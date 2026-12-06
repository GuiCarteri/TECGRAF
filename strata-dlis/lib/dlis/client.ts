import DlisWorker from "../../workers/dlis.worker.ts?worker";
import type { DecodedFrame, DlisMetadata, InspectedDlis } from "./types";

type WorkerReply = DlisMetadata | DecodedFrame;

const START_TIMEOUT_MS = 15_000;
const START_ERROR =
  "Não foi possível iniciar o leitor de DLIS neste navegador. Recarregue a página ou tente outro navegador.";
const TIMEOUT_ERROR =
  "A leitura demorou demais e foi interrompida. Tente novamente ou use um arquivo menor.";
/** Tempo máximo sem nenhum sinal do worker (progresso conta como sinal): proporcional ao arquivo. */
const idleLimit = (size = 0) => Math.max(60_000, (size / 10_000_000) * 4_000 + 30_000);

export class DlisClient {
  private worker: Worker;
  private seq = 0;
  private stoppedReason = "";
  private ready: Promise<void>;
  private readyResolve: () => void = () => {};
  private timers = new Map<number, ReturnType<typeof setTimeout>>();
  private idle = new Map<number, number>();
  private pending = new Map<
    number,
    { resolve: (value: WorkerReply) => void; reject: (error: Error) => void }
  >();

  constructor(onProgress?: (phase: string, percent?: number) => void) {
    let readyReject: (error: Error) => void = () => {};
    this.ready = new Promise<void>((resolve, reject) => {
      this.readyResolve = resolve;
      readyReject = reject;
    });
    // Se o worker nunca avisar que iniciou, falha de forma visível (nunca fica esperando em silêncio).
    const startTimer = setTimeout(() => {
      this.stop(START_ERROR);
      readyReject(new Error(START_ERROR));
    }, START_TIMEOUT_MS);
    this.ready.then(
      () => clearTimeout(startTimer),
      () => clearTimeout(startTimer),
    );
    this.ready.catch(() => {});
    try {
      this.worker = new DlisWorker();
    } catch (error) {
      console.error("[STRATA] falha ao criar o worker DLIS", error);
      this.worker = { terminate() {}, postMessage() {} } as unknown as Worker;
      this.stop(START_ERROR);
      return;
    }
    this.worker.onmessage = ({ data }) => {
      if (data.ready) {
        this.readyResolve();
        return;
      }
      if (data.progress) {
        this.arm(data.id);
        onProgress?.(data.progress, data.percent);
        return;
      }
      const request = this.pending.get(data.id);
      if (!request) return;
      clearTimeout(this.timers.get(data.id));
      this.timers.delete(data.id);
      this.pending.delete(data.id);
      if (data.error) request.reject(new Error(data.error));
      else request.resolve(data.result);
    };
    this.worker.onerror = (event) => {
      console.error("[STRATA] erro no worker DLIS", {
        message: event.message,
        filename: event.filename,
        lineno: event.lineno,
      });
      this.stop(
        this.pending.size
          ? "A leitura foi interrompida. Tente um arquivo menor ou outro navegador."
          : START_ERROR,
      );
    };
    this.worker.onmessageerror = () =>
      this.stop(
        "A leitura foi interrompida. Tente um arquivo menor ou outro navegador.",
      );
  }

  /** (Re)inicia o limite de inatividade da requisição. */
  private arm(id: number) {
    const limit = this.idle.get(id);
    if (limit === undefined) return;
    clearTimeout(this.timers.get(id));
    this.timers.set(
      id,
      setTimeout(() => this.stop(TIMEOUT_ERROR), limit),
    );
  }

  private stop(message: string) {
    if (this.stoppedReason) return;
    this.stoppedReason = message;
    this.worker.terminate();
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.idle.clear();
    for (const request of this.pending.values())
      request.reject(new Error(message));
    this.pending.clear();
  }

  private request(
    type: "inspect",
    data: { file: File },
  ): Promise<InspectedDlis>;
  private request(type: "parse", data: { file: File }): Promise<DlisMetadata>;
  private request(
    type: "decode",
    data: { logicalFileIndex: number; frameKey: string; channels?: string[] },
  ): Promise<DecodedFrame>;
  private request(type: string, data: object): Promise<WorkerReply> {
    if (this.stoppedReason)
      return Promise.reject(new Error(this.stoppedReason));
    return this.ready.then(
      () =>
        new Promise<WorkerReply>((resolve, reject) => {
          if (this.stoppedReason) return reject(new Error(this.stoppedReason));
          const id = ++this.seq;
          this.pending.set(id, { resolve, reject });
          const file = (data as { file?: File }).file;
          this.idle.set(id, idleLimit(file?.size));
          this.arm(id);
          try {
            this.worker.postMessage({ id, type, ...data });
          } catch (error) {
            clearTimeout(this.timers.get(id));
            this.pending.delete(id);
            reject(error);
          }
        }),
      () => Promise.reject(new Error(this.stoppedReason || START_ERROR)),
    );
  }

  inspect(file: File) {
    return this.request("inspect", { file });
  }

  parse(file: File) {
    return this.request("parse", { file });
  }

  decode(logicalFileIndex: number, frameKey: string, channels?: string[]) {
    return this.request("decode", { logicalFileIndex, frameKey, channels });
  }

  destroy() {
    this.stop("Arquivo fechado.");
  }
}
