import { DLISFile } from "../lib/vendor/dlis-parser/index.js";
import { validateHeader, sha256 } from "../lib/dlis/core.js";
import { viewerMetadata } from "../lib/dlis/viewer-metadata.js";
import { inspectFrames } from "../lib/dlis/inspect.js";
import { sha256 as streamingHash } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { DecodedFrame } from "../lib/dlis/types";
let dlis: DLISFile | null = null;
self.onmessage = async ({ data }) => {
  const { id, type, logicalFileIndex, frameKey, channels } = data;
  try {
    if (type === "inspect") {
      const file: File = data.file;
      if (file.size > 512 * 1024 * 1024)
        throw Error("O limite de envio é 512 MB por arquivo.");
      validateHeader(await file.slice(0, 84).arrayBuffer());
      const bytes = new Uint8Array(file.size);
      const hash = streamingHash.create();
      const block = 4 * 1024 * 1024;
      for (let offset = 0; offset < file.size; offset += block) {
        const chunk = new Uint8Array(
          await file.slice(offset, offset + block).arrayBuffer(),
        );
        bytes.set(chunk, offset);
        hash.update(chunk);
        self.postMessage({
          id,
          progress: "Verificando integridade do arquivo…",
          percent: Math.round((40 * (offset + chunk.length)) / file.size),
        });
      }
      self.postMessage({
        id,
        progress: "Lendo estrutura e metadados do DLIS…",
        percent: 41,
      });
      const parsed = DLISFile.fromBuffer(bytes.buffer);
      const metadata = inspectFrames(parsed, (n: number, total: number) =>
        self.postMessage({
          id,
          progress: "Lendo metadados e validando os frames…",
          percent: 45 + Math.round((55 * n) / total),
        }),
      );
      self.postMessage({
        id,
        result: { ...metadata, hash: bytesToHex(hash.digest()) },
      });
    } else if (type === "parse") {
      dlis = null;
      self.postMessage({
        id,
        progress: "Verificando integridade do arquivo…",
      });
      const file: File = data.file;
      validateHeader(await file.slice(0, 84).arrayBuffer());
      const buffer = await file.arrayBuffer();
      validateHeader(buffer);
      const hash = await sha256(buffer);
      self.postMessage({
        id,
        progress: "Lendo estrutura e metadados do DLIS…",
      });
      dlis = DLISFile.fromBuffer(buffer, { inspectObjects: true });
      if (!dlis.logicalFiles.some((lf: { objectSets: {objects: unknown[]}[] }) => lf.objectSets.some(set => set.objects.length)))
        throw new Error("Nenhum objeto DLIS reconhecido.");
      const metadata = viewerMetadata(dlis, (n: number, total: number) =>
        self.postMessage({ id, progress: "Lendo estrutura e metadados do DLIS…", percent: 40 + Math.round(58 * n / total) }),
      );
      self.postMessage({ id, result: { ...metadata, hash } });
    } else if (type === "decode") {
      const lf = dlis?.logicalFiles[logicalFileIndex],
        frame = lf?.frames.get(frameKey);
      if (!frame) throw new Error("Frame não encontrado.");
      if (frame.channels.length !== frame.channelNames.length)
        throw new Error(
          "Frame contém canais sem metadados completos. Decodificação bloqueada.",
        );
      self.postMessage({
        id,
        progress: "Decodificando canais selecionados…",
      });
      const result: DecodedFrame | null = frame.decode({ channels, qualify: true });
      if (!result?.frameCount)
        throw new Error(
          "Frame não pôde ser decodificado ou não contém amostras.",
        );
      for (const c of result.channels) {
        const stride = result.strides[c.name];
        if (
          !stride ||
          result.data[c.name].length !== result.frameCount * stride
        )
          throw new Error("Channel possui dimensão incompatível.");
      }

      self.postMessage(
        { id, result },
        {
          transfer: [
            ...Object.values(result.data).map((array) => array.buffer),
            result.frameNumbers.buffer,
          ],
        },
      );
    }
  } catch (e) {
    self.postMessage({
      id,
      error: e instanceof Error ? e.message : "Falha na leitura do DLIS.",
    });
  }
};
