import DlisWorker from "../../workers/dlis.worker.ts?worker";
import type { DecodedFrame, DlisMetadata, InspectedDlis } from "./types";

type WorkerReply = DlisMetadata | DecodedFrame;

export class DlisClient {
  private worker: Worker;
  private seq = 0;
  private stoppedReason = "";
  private pending = new Map<
    number,
    { resolve: (value: WorkerReply) => void; reject: (error: Error) => void }
  >();

  constructor(onProgress?: (phase: string, percent?: number) => void) {
    this.worker = new DlisWorker();
    this.worker.onmessage = ({ data }) => {
      if (data.progress) {
        onProgress?.(data.progress, data.percent);
        return;
      }
      const request = this.pending.get(data.id);
      if (!request) return;
      this.pending.delete(data.id);
      if (data.error) request.reject(new Error(data.error));
      else request.resolve(data.result);
    };
    this.worker.onerror = this.worker.onmessageerror = () =>
      this.stop(
        "A leitura foi interrompida. Tente um arquivo menor ou outro navegador.",
      );
  }

  private stop(message: string) {
    if (this.stoppedReason) return;
    this.stoppedReason = message;
    this.worker.terminate();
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
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.pending.set(id, { resolve, reject });
      try {
        this.worker.postMessage({ id, type, ...data });
      } catch (error) {
        this.pending.delete(id);
        reject(error);
      }
    });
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
