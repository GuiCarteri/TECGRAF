"use client";
import { WellAnalysis } from "./well-analysis";
import {
  wellAssessment,
  readWellAssessment,
  type WellAssessment,
} from "@/lib/model/well-assessment";
import { QualityAudit } from "./curve-quality";
import { useI18n } from "@/lib/i18n/provider";
import { LibraryLink } from "./shell";
import type {
  DlisMetadata,
  DecodedFrame,
  FrameMetadata,
  CalibrationForm,
} from "@/lib/dlis/types";
import type { LogPoint } from "@/lib/dlis/points";
import type { PublicationFile, SavedAnalysis, UserProfile } from "@/lib/api-types";
import { useState, useRef, useEffect, useEffectEvent, useMemo, useCallback } from "react";
import {
  Upload,
  FileSearch,
  RotateCcw,
  Plus,
  Minus,
  Save,
  Download,
  Pin,
  SlidersHorizontal,
  ArrowLeft,
  X,
  Info,
  ScanLine,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { Switch } from "@/components/ui/switch";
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
  detectChannel,
  isDlisName,
  metersFactor,
  defaultDepthChannel,
  boundedInterval,
} from "@/lib/dlis/core.js";
import { makeTrack, type Track } from "@/lib/dlis/plotting";
import { pointFromTrack } from "@/lib/dlis/points";
import { exportPoints } from "@/lib/dlis/export";
import { Pick } from "./controls";
import { validateRegions, type Region } from "@/lib/dlis/regions";
import { TrackCanvas } from "./track-canvas";
import { TrackTools } from "./track-tools";
import { DraftEditor } from "./draft-editor";
import { LocalGallery, type LocalGalleryHandle } from "./local-gallery";
import { defaultDisplay, type DraftDocument } from "@/lib/draft-document";
import { ProfileWorkspace } from "./profile-workspace";
import {
  curveFamily,
  defaultScale,
  scaleLimits,
} from "@/lib/dlis/profile-curves";
import { FileInspector } from "./file-inspector";
import type { SampleHit } from "./original-samples";
import { timeLimits } from "@/lib/dlis/time-axis";
import { Publication } from "./publish";
import { FrameSelector, type FrameScope } from "./frame-selector";
import { Waveform } from "./waveform";
import { PointsTable } from "./points-table";
const kinds = ["GR", "CBL", "VDL", "USIT"];
const scalarKinds = ["GR", "CBL"];
function options(m: DlisMetadata | null) {
  if (!m) return [];
  return m.logicalFiles.flatMap((lf) =>
    lf.frames.flatMap((frame) =>
      frame.channels.map((channel) => ({
        value: lf.index + "|" + frame.key + "|" + channel.key,
        label: `LF ${lf.index + 1} · ${frame.name} · ${channel.name} [${channel.units || "s/u"}; ${channel.dimension.join("×")}]`,
        lf: lf.index,
        frame,
        channel,
      })),
    ),
  );
}
function depthNames(frame: FrameMetadata) {
  return frame.channels.filter(
    (c) =>
      c.dimension.reduce((a: number, b: number) => a * b, 1) === 1 &&
      metersFactor(c.units) !== null,
  );
}

export function Viewer({
  file: remoteId,
  owner, publisher,
}: {
  publisher?: UserProfile;
  file?: string;
  owner?: string;
}) {
  const [draftActive, setDraftActive] = useState(false), [publishing, setPublishing] = useState(false);
  const [selectedChannel, setSelectedChannel] = useState("");
  const [scope, setScope] = useState<FrameScope>(null);
  const [percent, setPercent] = useState(0);
  const mappingVersion = useRef(0);
  const gallery = useRef<LocalGalleryHandle>(null);
  const [display, setDisplay] = useState(defaultDisplay),
    [restored, setRestored] = useState(0);
  const { translate, message, locale, number } = useI18n();
  const [profileOpen, setProfileOpen] = useState<boolean | null>(null);
  const none = { value: "", label: translate("Nenhum canal selecionado") };
  const [file, setFile] = useState<File | null>(null),
    [meta, setMeta] = useState<DlisMetadata | null>(null),
    [busy, setBusy] = useState(remoteId ? "Carregando arquivo…" : ""),
    [error, setError] = useState(""),
    [choices, setChoices] = useState<Record<string, string>>({}),
    [tracks, setTracks] = useState<Record<string, Track>>({}),
    [zoomWindow, setZoomWindow] = useState<{
      selection: string;
      from: number;
      to: number;
    } | null>(null),
    [point, setPoint] = useState<LogPoint | null>(null),
    [points, setPoints] = useState<LogPoint[]>([]),
    [agc, setAgc] = useState(false),
    [metadataOpen, setMetadataOpen] = useState(false),
    [mappingOpen, setMappingOpen] = useState(false),
    [calibrationOpen, setCalibrationOpen] = useState(false),
    [calibration, setCalibration] = useState<CalibrationForm>({
      reference: "",
      goodMax: "",
      badMin: "",
      source: "Informado pelo usuário",
    }),
    [analyses, setAnalyses] = useState<SavedAnalysis[]>([]),
    [analysisId, setAnalysisId] = useState(""),
    [analysisName, setAnalysisName] = useState<string | null>(null),
    [dirty, setDirty] = useState(false),
    [savedAt, setSavedAt] = useState(""),
    [exportFormat, setExportFormat] = useState("csv"),
    [extra, setExtra] = useState<string[]>([]),
    [manualTrack, setManualTrack] = useState(""),
    [sample, setSample] = useState(0),
    [component, setComponent] = useState(0),
    [pendingFile, setPendingFile] = useState<File | null>(null),
    [trackErrors, setTrackErrors] = useState<Record<string, string>>({}),
    [decoding, setDecoding] = useState<Record<string, boolean>>({}),
    [progress, setProgress] = useState(""),
    [syncEnabled, setSyncEnabled] = useState(false),
    [closeRequested, setCloseRequested] = useState(false);
  const [savedAssessment, setSavedAssessment] = useState<WellAssessment | null>(
    null,
  );
  const currentAssessment = useMemo(() => {
    let cached: WellAssessment | undefined;
    return () =>
      (cached ??= wellAssessment(
        tracks,
        meta?.hash ?? "",
        meta?.logicalFiles ?? [],
      ));
  }, [tracks, meta]);
  const [regions, setRegions] = useState<Region[]>([]);
  const parser = useRef<DlisClient | null>(null),
    cache = useRef(new Map<string, Promise<DecodedFrame>>()),
    generation = useRef(0),
    input = useRef<HTMLInputElement>(null),
    remoteAbort = useRef<AbortController | null>(null),
    currentMeta = useRef<DlisMetadata | null>(null),
    selVersions = useRef<Record<string, number>>({});
  useEffect(() => () => parser.current?.destroy(), []);
  useEffect(() => {
    const f = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [dirty]);
  const loadRemoteFile = useEffectEvent(loadFile);
  useEffect(() => {
    if (!remoteId) return;
    let stopped = false;
    const controller = new AbortController();
    remoteAbort.current = controller;
    api<{ file: PublicationFile }>("files/" + encodeURIComponent(remoteId), {
      signal: controller.signal,
    })
      .then(async (d) => {
        if (stopped) return;
        const r = await authenticatedFetch(
          "/api/files/" + encodeURIComponent(remoteId) + "/content",
          { signal: controller.signal },
        );
        if (!r.ok) throw new Error("Não foi possível baixar o arquivo.");
        const blob = await r.blob();
        if (!stopped && !controller.signal.aborted)
          await loadRemoteFile(
            new File([blob], d.file.original_name),
            remoteId,
          );
      })
      .catch((e) => {
        if (!stopped && !controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!stopped && !controller.signal.aborted) setBusy("");
      });
    return () => {
      stopped = true;
      controller.abort();
    };
  }, [remoteId]);
  async function setTrack(
    kind: string,
    id: string,
    m = meta,
    depthOverride?: string,
  ) {
    const n = (selVersions.current[kind] || 0) + 1;
    selVersions.current[kind] = n;
    setChoices((c) => ({ ...c, [kind]: id }));
    setDecoding((d) => ({ ...d, [kind]: false }));
    setTracks((old) => {
      const next = { ...old };
      delete next[kind];
      return next;
    });
    if (!id) return;
    setTrackErrors((e) => ({ ...e, [kind]: "" }));
    const option = options(m).find((o) => o.value === id);
    if (!option) return;
    try {
      setDecoding((d) => ({ ...d, [kind]: true }));
      const depth = depthOverride || defaultDepthChannel(option.frame);
      const channels = option.frame.channels
        .filter(
          (c) =>
            c.name === option.channel.name ||
            c.name === depth ||
            c.dimension.reduce((a: number, b: number) => a * b, 1) === 1 ||
            /^(us|µs|μs|deg|degree|degrees|°)$/i.test(c.units),
        )
        .map((c) => c.name);
      const key = JSON.stringify([option.lf, option.frame.key, channels]);
      if (!cache.current.has(key)) {
        const task = parser.current!.decode(
          option.lf,
          option.frame.key,
          channels,
        );
        cache.current.set(key, task);
        task.catch(() => {
          if (cache.current.get(key) === task) cache.current.delete(key);
        });
        // Bound retained derived frames; currently displayed tracks keep their own arrays.
        if (cache.current.size > 6)
          cache.current.delete(cache.current.keys().next().value!);
      }
      const result = await cache.current.get(key)!;
      if (selVersions.current[kind] !== n || currentMeta.current !== m) return;
      if (!depth)
        throw new Error(
          translate(
            "Escolha manualmente o canal de profundidade em “Configurar tracks”.",
          ),
        );
      const tr = makeTrack(
        id,
        kind,
        option.lf,
        option.frame,
        option.channel,
        result,
        depth,
      );
      setTracks((t) => ({ ...t, [kind]: tr }));
    } catch (error) {
      const reason = error instanceof Error ? error.message : "UNKNOWN_ERROR";
      if (selVersions.current[kind] !== n || currentMeta.current !== m) return;
      setTrackErrors((errors) => ({ ...errors, [kind]: reason }));
      setTracks((t) => {
        const v = { ...t };
        delete v[kind];
        return v;
      });
      toast.error(`${kind}: ${message(reason)}`);
    } finally {
      if (selVersions.current[kind] === n && currentMeta.current === m)
        setDecoding((d) => ({ ...d, [kind]: false }));
    }
  }
  async function mapFrame(m: DlisMetadata, next: FrameScope) {
    const version = ++mappingVersion.current;
    setSelectedChannel("");
    setScope(next);
    for (const key of Object.keys(selVersions.current)) selVersions.current[key]++;
    setDecoding({});
    setTracks({});
    setTrackErrors({});
    setChoices({});
    setExtra([]);
    setPoint(null);
    setZoomWindow(null);
      const opts = options(m).filter(o => !next || (o.lf === next.lf && o.frame.key === next.frame));
      for (const k of kinds) {
        const matches = opts.filter(
          (o) =>
            detectChannel(
              o.channel,
              o.channel.dimension.reduce((a: number, b: number) => a * b, 1),
            ) === k,
        );
        const exact = matches.filter(
          (o) =>
            o.channel.name === k ||
            (k === "GR" && /^GR_/.test(o.channel.name)) ||
            (k === "USIT" && o.channel.name === "AIBK"),
        );
        const chosen = exact[0] ?? matches[0];
        if (version !== mappingVersion.current || m !== currentMeta.current) return;
        if (chosen) await setTrack(k, chosen.value, m);
      }
      if (version !== mappingVersion.current || m !== currentMeta.current) return;
      const known = ["SP", "RT", "RS", "RHOB", "NPHI", "DT", "CALI"];
      for (const kind of known) {
        const matches = opts.filter((o) => curveFamily(o.channel) === kind);
        if (matches.length !== 1) continue;
        setExtra((previous) => [...previous, kind]);
        await setTrack(kind, matches[0].value, m);
        if (version !== mappingVersion.current || m !== currentMeta.current) return;
      }
      if (!opts.some(o => kinds.includes(o.channel.kind) || known.includes(curveFamily(o.channel)))) {
        const fallback = opts.find(o => o.channel.kind !== "DEPTH" && defaultDepthChannel(o.frame) && o.channel.statistics?.min != null);
        if (fallback) {
          setExtra(["OTHER1"]);
          await setTrack("OTHER1", fallback.value, m);
        }
      }
  }
  async function loadFile(f: File, fileId?: string) {
    if (!isDlisName(f.name)) {
      setError("Selecione um arquivo com extensão .DLIS.");
      return;
    }
    if (f.size > 512 * 1024 * 1024) {
      setError("Arquivo excede o limite de 512 MB.");
      return;
    }
    const g = ++generation.current;
    setScope(null);
    setDraftActive(false);
    setPublishing(false);
    if (!fileId) setSyncEnabled(false);
    setPercent(0);
    currentMeta.current = null;
    setZoomWindow(null);
    setTrackErrors({});
    setDecoding({});
    setProgress("");
    setBusy("Lendo estrutura e metadados do DLIS…");
    setError("");
    parser.current?.destroy();
    cache.current.clear();
    selVersions.current = {};
    setTracks({});
    setChoices({});
    setPoint(null);
    setPoints([]);
    setRegions([]);
    setAnalyses([]);
    setAnalysisId("");
    setSavedAssessment(null);
    setSavedAt("");
    setDirty(false);
    setMeta(null);
    setFile(f);
    setDisplay(defaultDisplay);
    setExtra([]);
    setProfileOpen(null);
    try {
      parser.current = new DlisClient((phase, value) => {
        if (generation.current === g) {
          setProgress(phase);
          if (value !== undefined) setPercent(value);
        }
      });
      const m = await parser.current.parse(f);
      if (g !== generation.current) return;
      currentMeta.current = m;
      setMeta(m);
      await mapFrame(m, null);
      if (g !== generation.current) return;
      const cblRefs = m.logicalFiles.flatMap((lf) =>
        lf.parameters.filter(
          (p) =>
            /free.?pipe.*(amplitude|reference)/i.test(
              p.longName + " " + p.name,
            ) &&
            /^mv$/i.test(p.units) &&
            p.values?.length === 1 &&
            typeof p.values[0] === "number" &&
            p.values[0] > 0,
        ),
      );
      if (cblRefs.length === 1)
        setCalibration({
          reference: String(cblRefs[0].values[0]),
          source: "Parâmetro DLIS: " + cblRefs[0].name,
          goodMax: "",
          badMin: "",
        });
      else
        setCalibration({
          reference: "",
          source: "Informado pelo usuário",
          goodMax: "",
          badMin: "",
        });

      if (fileId && syncEnabled)
        post("history", { hash: m.hash, fileName: f.name, fileId }).catch((e) =>
          toast.error(message(e.message)),
        );
    } catch (error) {
      const reason = error instanceof Error ? error.message : "UNKNOWN_ERROR";
      if (g === generation.current) setError(reason);
    } finally {
      if (g === generation.current) setBusy("");
    }
  }
  useEffect(() => {
    if (!syncEnabled || !meta) return;
    let stopped = false;
    api<{ analyses: SavedAnalysis[] }>("analyses?hash=" + meta.hash)
      .then((d) => {
        if (!stopped) setAnalyses(d.analyses);
      })
      .catch((e) => {
        if (!stopped) toast.error(message(e.message));
      });
    return () => {
      stopped = true;
    };
  }, [syncEnabled, meta, message]);
  function openSelection(files: File[]) {
    if (files.length > 1) gallery.current?.select(files);
    else if (files.length === 1) requestFile(files[0]);
  }
  function takeSelection(element: HTMLInputElement) {
    const files = Array.from(element.files ?? []);
    element.value = "";
    openSelection(files);
  }
  const resumeSelection = useEffectEvent(() => {
    if (input.current?.files?.length) takeSelection(input.current);
  });
  useEffect(() => { resumeSelection(); }, []);
  function activatePicker(event: React.KeyboardEvent<HTMLLabelElement>) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      input.current?.click();
    }
  }
  function requestFile(f?: File) {
    if (!f) return;
    if (dirty) {
      setPendingFile(f);
      return;
    }
    remoteAbort.current?.abort();
    loadFile(f);
  }
  const full = useMemo(() => {
    let low = Infinity,
      high = -Infinity;
    for (const track of Object.values(tracks)) {
      const sorted = track.index.indices;
      if (sorted.length) {
        low = Math.min(low, track.depth[sorted[0]]);
        high = Math.max(high, track.depth[sorted[sorted.length - 1]]);
      }
    }
    return Number.isFinite(low) ? [low, high > low ? high : low + 1] : [0, 1];
  }, [tracks]);
  const selection = JSON.stringify(
    Object.values(tracks).map((track) => [track.id, track.depthName]),
  );
  const [from, to] =
    zoomWindow?.selection === selection
      ? [zoomWindow.from, zoomWindow.to]
      : full;
  function choosePoint(track: Track, s: number, c: number, pin = false) {
    if (!file || !meta) return;
    try {
      const cal = {
        ...calibration,
        reference: Number(calibration.reference),
        goodMax: calibration.goodMax === "" ? NaN : Number(calibration.goodMax),
        badMin: calibration.badMin === "" ? NaN : Number(calibration.badMin),
      };
      const p = pointFromTrack(track, s, c, file, meta, cal);
      setPoint(p);
      setSelectedChannel(track.id);
      if (pin) {
        setPoints((old) => [...old, p]);
        setDirty(true);
        toast.success(translate("Ponto fixado no array original."));
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : "UNKNOWN_ERROR";
      toast.error(message(reason));
    }
  }
  const decodeOriginal = useCallback((lf: number, frame: string, channels: string[]) => {
    if (!parser.current) return Promise.reject(new Error("Arquivo fechado."));
    return parser.current.decode(lf, frame, channels);
  }, []);
  function inspectSample({source, result, index, component}: SampleHit) {
    if (!source.depth) return;
    const id = [source.lf, source.frame.key, source.channel.key].join("|");
    const existing = Object.values(tracks).find(t => t.id === id);
    try {
      const track = existing ?? makeTrack(id, source.channel.kind, source.lf, source.frame, source.channel, result, source.depth);
      if (!existing && source.channel.statistics?.min != null) {
        const kind = "OTHER-" + id;
        setExtra(old => old.includes(kind) ? old : [...old, kind]);
        setChoices(old => ({ ...old, [kind]: id }));
        setTracks(old => ({ ...old, [kind]: track }));
      }
      choosePoint(track, index, component);
      const d = track.depth[index];
      if (Number.isFinite(d) && (d < from || d > to)) {
        const half = (to - from) / 2;
        changeInterval(d - half, d + half);
      }
    } catch (e) { toast.error(message(e instanceof Error ? e.message : "UNKNOWN_ERROR")); }
  }
  function changeInterval(a: number, b: number) {
    const interval = boundedInterval(a, b, full);
    if (interval) {
      setZoomWindow({ selection, from: interval[0], to: interval[1] });
    }
  }
  function zoom(f: number, r = 0.5) {
    const span = (to - from) * f,
      anchor = from + (to - from) * r;
    changeInterval(anchor - span * r, anchor + span * (1 - r));
  }
  function pan(d: number) {
    changeInterval(from + d, to + d);
  }
  function closeFile() {
    remoteAbort.current?.abort();
    generation.current++;
    currentMeta.current = null;
    parser.current?.destroy();
    parser.current = null;
    cache.current.clear();
    selVersions.current = {};
    setTracks({});
    setMeta(null);
    setFile(null);
    setPoint(null);
    setPoints([]);
    setRegions([]);
    setBusy("");
    setProgress("");
    setDecoding({});
    setDirty(false);
    setError("");
    setTrackErrors({});
    if (input.current) input.current.value = "";
  }
  async function save() {
    if (!meta || Object.values(decoding).some(Boolean)) return;
    const assessment = currentAssessment();
    const activeGeneration = generation.current;
    setBusy("Salvando análise…");
    try {
      const d = await post<{ id: string }>("analyses", {
        id: analysisId || undefined,
        hash: meta.hash,
        fileName: file?.name,
        name: analysisName ?? translate("Minha análise"),
        points,
        settings: {
          calibration,
          choices,
          from,
          to,
          agc,
          regions,
          wellAssessment: assessment,
        },
      });
      if (generation.current !== activeGeneration) return;
      setSavedAssessment(assessment);
      setAnalysisId(d.id);
      setDirty(false);
      setSavedAt(new Date().toISOString());
      const all = await api<{ analyses: SavedAnalysis[] }>(
        "analyses?hash=" + meta.hash,
      );
      if (generation.current !== activeGeneration) return;
      setAnalyses(all.analyses);
      toast.success(translate("Análise salva na sua conta."));
    } catch (error) {
      const reason = error instanceof Error ? error.message : "UNKNOWN_ERROR";
      toast.error(message(reason));
    } finally {
      if (generation.current === activeGeneration) setBusy("");
    }
  }
  async function restore(id: string) {
    const a = analyses.find((a) => a.id === id);
    if (!a || !meta) return;
    if (dirty) {
      toast.error(translate("Salve a análise atual antes de recuperar outra."));
      return;
    }
    try {
      setRegions(validateRegions(a.settings?.regions || [], meta.hash));
    } catch {
      toast.error("Marcações inválidas / Invalid annotations");
      return;
    }
    setPoints(a.points);
    setSavedAssessment(
      readWellAssessment(a.settings?.wellAssessment, meta.hash),
    );
    setAnalysisId(a.id);
    setAnalysisName(a.name);
    setCalibration(a.settings?.calibration || calibration);
    setDirty(false);
    setSavedAt(a.updated_at);
    toast.success(translate("Pontos recuperados."));
  }
  async function exportData() {
    if (!meta) return;
    try {
      await exportPoints(
        points.map((p) => ({ ...p, analysisId: analysisId || null })),
        exportFormat,
        meta.hash,
      );
      if (syncEnabled)
        await post("exports", {
          hash: meta.hash,
          analysisId,
          format: exportFormat,
          count: points.length,
        });
      toast.success(translate("Arquivo exportado."));
    } catch (error) {
      const reason = error instanceof Error ? error.message : "UNKNOWN_ERROR";
      toast.error(message(reason));
    }
  }
  const trackKinds = [...kinds, ...extra],
    opts = useMemo(() => options(meta).filter(o => !scope || (o.lf === scope.lf && o.frame.key === scope.frame)), [meta, scope]);
  const volve = meta?.logicalFiles.some(
    (lf) =>
      String(lf.origin?.fieldName).toLowerCase() === "volve" &&
      lf.origin?.wellName === "15/9-F-15 C" &&
      lf.origin?.runNumber === 2 &&
      /main pass up/i.test(
        [lf.origin?.fileSetName, ...lf.frames.map((f) => f.description)].join(
          " ",
        ),
      ),
  );
  return (
    <div className={"viewer-page" + (profileOpen ? " showing-profile" : "")}>
      <LocalGallery
        ref={gallery}
        owner={owner}
        onOpen={(f) => {
          setSyncEnabled(false);
          requestFile(f);
        }}
      />
      {owner && file && meta && !busy && (
        <details className="panel" onToggle={e => { if (e.currentTarget.open) setDraftActive(true); }}>
          <summary>{translate("Meus rascunhos")}</summary>
          {draftActive && <DraftEditor
            key={meta.hash}
            owner={owner}
            snapshot={{
              format: 1,
              hash: meta.hash,
              fileName: file.name,
              title: "",
              notes: "",
              choices,
              depths: Object.fromEntries(
                Object.entries(tracks).map(([k, v]) => [k, v.depthName]),
              ),
              extra,
              zoom: [from, to],
              agc,
              profile: !!profileOpen,
              points,
              regions,
              calibration,
              display,
            }}
            onRestore={async (doc: DraftDocument) => {
              const validRegions = validateRegions(doc.regions, meta.hash);
              setAgc(doc.agc);
              setPoints(doc.points as LogPoint[]);
              setRegions(validRegions);
              setExtra(doc.extra);
              setCalibration(doc.calibration);
              setDisplay(doc.display);
              setRestored((n) => n + 1);
              setProfileOpen(doc.profile);
              for (const k of new Set([
                ...Object.keys(choices),
                ...Object.keys(doc.choices),
              ]))
                await setTrack(k, doc.choices[k] || "", meta, doc.depths[k]);
              if (doc.zoom)
                setZoomWindow({
                  selection: JSON.stringify(
                    Object.keys(doc.choices)
                      .filter((k) => doc.choices[k] && doc.depths[k])
                      .map((k) => [doc.choices[k], doc.depths[k]]),
                  ),
                  from: doc.zoom[0],
                  to: doc.zoom[1],
                });
            }}
          />}
        </details>
      )}
      <div className="viewer-heading" onDragOver={e => e.preventDefault()} onDrop={e => {
        e.preventDefault();
        openSelection(Array.from(e.dataTransfer.files));
      }}>
        <div>
          <LibraryLink className="breadcrumb" preserveUnsaved={dirty}>
            <ArrowLeft size={13} />
            {translate("Biblioteca / Visualizador")}
          </LibraryLink>
          <h1>
            {meta?.logicalFiles[0]?.origin?.wellName ||
              translate("Visualizador DLIS")}
          </h1>
          <p>
            {file
              ? file.name
              : translate(
                  "Abra um arquivo para explorar curvas e amostras originais.",
                )}
          </p>
        </div>
        <div className="row">
          <input
            id="viewer-file"
            ref={input}
            type="file"
            aria-label={translate("Selecionar arquivo DLIS")}
            tabIndex={-1}
            accept=".dlis,.DLIS"
            multiple
            hidden
            onChange={(e) => takeSelection(e.currentTarget)}
          />
          <label className="button" htmlFor="viewer-file" role="button" tabIndex={0} onKeyDown={activatePicker}>
            <Upload size={16} />
            {translate("Abrir DLIS")}
          </label>
          {file && (
            <button
              className="button"
              onClick={() => (dirty ? setCloseRequested(true) : closeFile())}
            >
              <X size={16} />
              {translate("Fechar arquivo")}
            </button>
          )}
          {meta && (
            <button className="button" onClick={() => setMetadataOpen(true)}>
              <FileSearch size={16} />
              {translate("Metadados")}
            </button>
          )}
        </div>
      </div>
      {busy && (
        <div className="notice" role="status">
          <span>
            <progress max={100} value={percent || undefined} aria-label={message(busy)} /> {message(busy)} {progress && <small>{message(progress)}</small>}
          </span>
          {busy.includes("DLIS") && (
            <button className="button compact" onClick={closeFile}>
              {translate("Cancelar leitura")}
            </button>
          )}
        </div>
      )}
      {error && (
        <div className="notice error" role="alert">
          {message(error)}
        </div>
      )}
      {!meta && !busy ? (
        <div className="viewer-empty">
          <div
            className="upload-zone"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              openSelection(Array.from(e.dataTransfer.files));
            }}
          >
            <ScanLine size={40} />
            <h2>{translate("Seu arquivo. Cada amostra.")}</h2>
            <p>
              {translate("Selecione ou arraste arquivos DLIS. Se escolher vários, abra o perfil desejado na galeria.")}
            </p>
            <label
              className="button primary"
              htmlFor="viewer-file" role="button" tabIndex={0} onKeyDown={activatePicker}
            >
              <Upload size={16} />
              {translate("Selecionar arquivo DLIS")}
            </label>
            <span className="status-label">
              {translate(
                "O arquivo local é processado no seu navegador. Ele não é publicado.",
              )}
            </span>
          </div>
          <div className="track-preview-labels">
            {[translate("PROFUNDIDADE"), "GR", "CBL", "VDL", "USIT"].map(
              (k) => (
                <div key={k}>
                  {k}
                  <span>{translate("Aguardando dados")}</span>
                </div>
              ),
            )}
          </div>
        </div>
      ) : (
        meta && (
          <>
            <FrameSelector meta={meta} scope={scope} change={next => void mapFrame(meta, next)} />
            <div className="viewer-summary">
              <span className="badge valid">
                {translate("Dados originais")}
              </span>
              <span>
                {meta.logicalFiles.length} {translate("arquivos lógicos")} ·{" "}
                {opts.length} {translate("canais disponíveis")}
              </span>
              <span>{formatBytes(file?.size || 0, locale)}</span>
              <label className="row">
                <Switch
                  checked={syncEnabled}
                  onCheckedChange={setSyncEnabled}
                />
                {translate("Sincronizar histórico na conta")}
              </label>
            </div>
            <p className="privacy-note">
              {translate(
                "Salvar análise envia pontos e metadados à sua conta. Publicar envia o arquivo somente após confirmação.",
              )}
            </p>
            <p className="privacy-note">
              {translate(
                "Visão geral por amostras próximas; amplie para inspecionar detalhes.",
              )}
            </p>
            {file && <FileInspector key={meta.hash} file={file} meta={meta} scope={scope} point={point}
              choices={choices} toggle={id => {
                const present = Object.keys(choices).find(k => choices[k] === id);
                if (present) {
                  void setTrack(present, "");
                  setExtra(old => old.filter(k => k !== present));
                } else {
                  const kind = "OTHER-" + id;
                  setExtra(old => old.includes(kind) ? old : [...old, kind]);
                  void setTrack(kind, id);
                }
              }} selected={selectedChannel} onSelect={setSelectedChannel} onPick={inspectSample} decode={decodeOriginal} />}
            {file && publisher && ["publisher", "admin"].includes(publisher.role) &&
              <details className="panel" onToggle={e => { if (e.currentTarget.open) setPublishing(true); }}>
                <summary>{translate("Publicar DLIS")}</summary>
                {publishing && <Publication initialUser={publisher} initialFile={file} />}
              </details>}
            <div className="profile-mode-switch">
              <button
                className="button"
                aria-pressed={!profileOpen}
                onClick={() =>
                  setProfileOpen((v) => (v === null ? null : false))
                }
              >
                {translate("Leitura do ponto")}
              </button>
              <button
                className="button"
                aria-pressed={!!profileOpen}
                disabled={!Object.keys(tracks).length}
                onClick={() => setProfileOpen(true)}
              >
                {translate("Perfil composto")}
              </button>
              {profileOpen && (
                <button
                  className="button compact"
                  onClick={() => setMappingOpen(true)}
                >
                  {translate("Configurar tracks")}
                </button>
              )}
            </div>
            {profileOpen !== null && (
              <div hidden={!profileOpen}>
                <ProfileWorkspace
                  active={profileOpen}
                  key={meta.hash + restored}
                  display={display}
                  onDisplay={setDisplay}
                  metadata={meta}
                  filename={file?.name || "DLIS"}
                  tracks={tracks}
                  initial={[from, to]}
                  agc={agc}
                />
              </div>
            )}
            <div className="viewer-toolbar">
              <div className="row">
                <label className="inline-field">
                  {translate("De")}{" "}
                  <input
                    aria-label={translate("Profundidade inicial em metros")}
                    type="number"
                    step="any"
                    value={from}
                    onChange={(e) =>
                      setZoomWindow({
                        selection,
                        from: Number(e.target.value),
                        to,
                      })
                    }
                  />{" "}
                  m
                </label>
                <label className="inline-field">
                  {translate("Até")}{" "}
                  <input
                    aria-label={translate("Profundidade final em metros")}
                    type="number"
                    step="any"
                    value={to}
                    onChange={(e) =>
                      setZoomWindow({
                        selection,
                        from,
                        to: Number(e.target.value),
                      })
                    }
                  />{" "}
                  m
                </label>
                <button
                  className="icon-button"
                  aria-label={translate("Aproximar profundidade")}
                  onClick={() => zoom(0.7)}
                >
                  <Plus size={17} />
                </button>
                <button
                  className="icon-button"
                  aria-label={translate("Afastar profundidade")}
                  onClick={() => zoom(1.3)}
                >
                  <Minus size={17} />
                </button>
                <button
                  className="button compact"
                  onClick={() => {
                    setZoomWindow(null);
                  }}
                >
                  <RotateCcw size={14} />
                  {translate("Toda a profundidade")}
                </button>
              </div>
              <div className="row">
                <label className="row status-label">
                  <Switch checked={agc} onCheckedChange={setAgc} />
                  {translate("AGC visual")}
                </label>
                <button
                  className="button compact"
                  onClick={() => setMappingOpen(true)}
                >
                  <SlidersHorizontal size={14} />
                  {translate("Configurar tracks")}
                </button>
                <button
                  className="button compact"
                  onClick={() => setCalibrationOpen(true)}
                >
                  {translate("Referência CBL")}
                </button>
              </div>
            </div>
            {volve && (
              <div className="row presets">
                {[
                  [2743, 2800],
                  [2800, 2900],
                  [2900, 3000],
                  [3000, 3038],
                ].map(([a, b]) => (
                  <button
                    className="button compact"
                    key={a}
                    onClick={() => {
                      setZoomWindow({ selection, from: a, to: b });
                    }}
                  >
                    {a}–{b} m
                  </button>
                ))}
              </div>
            )}
            {to <= from && (
              <div className="notice error">
                {translate(
                  "A profundidade final deve ser maior que a inicial.",
                )}
              </div>
            )}
            {meta.warnings.length > 0 && (
              <div className="notice warning">
                {translate("O parser registrou")}
                {meta.warnings.length}
                {translate(
                  "aviso(s). Consulte os metadados antes de interpretar os dados.",
                )}
              </div>
            )}
            <div className="viewer-workspace">
              <div className="tracks-scroll">
                <div className="tracks-row">
                  <div className="depth-track">
                    <div className="track-header">
                      <strong>{translate("PROF.")}</strong>
                      <small>m</small>
                    </div>
                    <div className="depth-axis">
                      {Object.values(tracks).some(t => t.index.indices.length) && Array.from({ length: 11 }, (_, i) => (
                        <span key={i} style={{ top: i * 62 }}>
                          {number(from + ((to - from) * i) / 10, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </span>
                      ))}
                      {point && point.depth >= from && point.depth <= to && (
                        <b
                          style={{
                            top: ((point.depth - from) / (to - from)) * 620,
                          }}
                        >
                          {number(point.depth, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </b>
                      )}
                    </div>
                  </div>
                  {trackKinds.map((k) => {
                    const t = tracks[k];
                    return (
                      <div
                        className={
                          "data-track " + (k === "CBL" ? "cbl-track" : "")
                        }
                        key={k}
                      >
                        <div className="track-header">
                          <strong>
                            {k.startsWith("OTHER")
                              ? translate("OUTRA CURVA")
                              : k}
                          </strong>
                          <small
                            title={
                              typeof t?.channel.longName === "string"
                                ? t.channel.longName
                                : undefined
                            }
                          >
                            {t
                              ? `${t.channel.name} · ${t.channel.units || translate("unidade não informada")}`
                              : translate("Nenhum canal correspondente")}
                          </small>
                          <Pick
                            label={translate("Canal ") + k}
                            value={choices[k] || ""}
                            onChange={(v) => setTrack(k, v)}
                            options={[
                              none,
                              ...opts.filter((o) => {
                                const n = o.channel.dimension.reduce(
                                  (a: number, b: number) => a * b,
                                  1,
                                );
                                return scalarKinds.includes(k)
                                  ? n === 1
                                  : k === "VDL" || k === "USIT"
                                    ? n > 1
                                    : true;
                              }),
                            ]}
                          />
                        </div>
                        {t ? (
                          <>
                            <div className="track-scale">
                              {(timeLimits(t) ?? (t.stride > 1 ? [0, t.stride-1] : scaleLimits(t, t.scale ?? defaultScale(t))))
                                .slice().sort((a,b) => t.inverted ? b-a : a-b).map((v,i) =>
                                  <span key={i}>{t.stride > 1 && !timeLimits(t) ? translate("Componente") + " " : ""}
                                    {number(v,{maximumSignificantDigits:4})}{timeLimits(t) ? " µs" : ""}</span>)}
                            </div>
                            <TrackCanvas
                              track={t}
                              from={from}
                              to={to}
                              agc={agc}
                              fileHash={meta.hash}
                              regions={regions}
                              onRegions={(r) => {
                                if (currentMeta.current?.hash !== meta.hash)
                                  return;
                                setRegions(r);
                                setDirty(true);
                              }}
                              hoverDepth={point?.depth ?? null}
                              onHover={(s, c) => choosePoint(t, s, c)}
                              onPin={(s, c) => choosePoint(t, s, c, true)}
                              onZoom={zoom}
                              onPan={pan}
                            />
                            <TrackTools
                              key={t.id}
                              track={t}
                              from={from}
                              to={to}
                              agc={agc}
                              onStyle={style => setTracks(old => ({...old,[k]:{...old[k], ...style}}))}
                              onRange={(range) =>
                                setTracks((old) => ({
                                  ...old,
                                  [k]: { ...old[k], range },
                                }))
                              }
                            />
                            <div className="track-source">
                              LF {t.lf + 1}
                              {translate("· Frame")} {t.frame.name} ·{" "}
                              {t.result.frameCount} {translate("amostras")}
                            </div>
                          </>
                        ) : (
                          <div className="track-unavailable">
                            <FileSearch size={24} />
                            {decoding[k] ? (
                              <p role="status">
                                {translate(
                                  "Decodificando canais selecionados…",
                                )}
                              </p>
                            ) : (
                              <p role={trackErrors[k] ? "alert" : undefined}>
                                {trackErrors[k]
                                  ? message(trackErrors[k])
                                  : choices[k]
                                    ? translate(
                                        "Canal não pôde ser desenhado. Confira a configuração de profundidade.",
                                      )
                                    : `${k.startsWith("OTHER") ? translate("Canal") : k} — ${translate("Nenhum canal selecionado")}`}
                              </p>
                            )}
                            <small>
                              {translate("Escolha um canal real do arquivo.")}
                            </small>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
              <aside className="reading-panel">
                <div className="eyebrow">{translate("LEITURA DO PONTO")}</div>
                {point ? (
                  <>
                    <h3>{point.channel}</h3>
                    <div className="reading-value">
                      {point.rawValue === null
                        ? point.rawRepresentation
                        : number(point.rawValue, {
                            maximumSignificantDigits: 21,
                          })}
                      <small>{point.unit}</small>
                    </div>
                    {point.curve === "VDL" &&
                      tracks.VDL &&
                      point.channelKey === tracks.VDL.channel.key && (
                        <Waveform
                          track={tracks.VDL}
                          sample={point.sampleIndex}
                        />
                      )}
                    <span className="badge">
                      {translate("Valor bruto original")}
                    </span>
                    <dl className="reading-dl">
                      {Object.entries({
                        Profundidade:
                          number(point.depth, {
                            minimumFractionDigits: 4,
                            maximumFractionDigits: 4,
                          }) + " m",
                        "Prof. original":
                          number(point.depthRaw, {
                            maximumSignificantDigits: 21,
                          }) +
                          " " +
                          point.depthRawUnit,
                        "Logical file":
                          point.logicalFile || point.logicalFileIndex,
                        Frame: point.frame,
                        "Sample index": point.sampleIndex,
                        "Component index": point.componentIndex,
                        Validade: point.validity,
                        "Tempo VDL":
                          point.timeUs === null
                            ? translate("Tempo não disponível nos metadados")
                            : number(point.timeUs, {
                                maximumSignificantDigits: 21,
                              }) + " µs",
                        Azimute:
                          point.azimuth === null
                            ? translate("Azimute não disponível")
                            : number(point.azimuth, {
                                maximumSignificantDigits: 21,
                              }) + "°",
                        "Zona USIT": point.zone || translate("Não se aplica"),
                        "Micro-debonding":
                          point.microDebonding ||
                          translate("Não disponível neste arquivo"),
                        "Classificação automática":
                          point.automaticClassification ||
                          translate("Não classificado"),
                      })
                        .filter(
                          ([k]) =>
                            !(
                              (k === "Tempo VDL" && point.curve !== "VDL") ||
                              ([
                                "Azimute",
                                "Zona USIT",
                                "Micro-debonding",
                              ].includes(k) &&
                                point.curve !== "USIT") ||
                              (k === "Classificação automática" &&
                                point.curve !== "CBL")
                            ),
                        )
                        .map(([k, v]) => (
                          <div key={k}>
                            <dt>{message(k)}</dt>
                            <dd>
                              {[
                                "Validade",
                                "Zona USIT",
                                "Micro-debonding",
                                "Classificação automática",
                              ].includes(k)
                                ? message(String(v))
                                : String(v)}
                            </dd>
                          </div>
                        ))}
                    </dl>
                    <button
                      className="button primary"
                      style={{ width: "100%", marginTop: 18 }}
                      onClick={() => {
                        setPoints((p) => [
                          ...p,
                          { ...point, id: crypto.randomUUID() },
                        ]);
                        setDirty(true);
                      }}
                    >
                      <Pin size={15} />
                      {translate("Fixar ponto")}
                    </button>
                  </>
                ) : (
                  <div className="reading-empty">
                    <Pin size={27} />
                    <h3>{translate("Explore uma amostra")}</h3>
                    <p>
                      {translate("Passe o cursor para ler.")}
                      <br />
                      {translate("Clique na curva para fixar.")}
                    </p>
                    <small>
                      {translate(
                        "A leitura vem do array original, antes do ganho visual.",
                      )}
                    </small>
                  </div>
                )}
                {points.length > 0 && <details className="pinned-readings">
                  <summary>{translate("Pontos fixados")} ({points.length})</summary>
                  <div className="inspector-scroll"><table className="technical-table">
                    <thead><tr>{[translate("Profundidade"), translate("Canal"), translate("Valor bruto")].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
                    <tbody>{points.map(p => <tr key={p.id}><td>{number(p.depth)} m</td><td>{p.channel}</td><td>{p.rawRepresentation} {p.unit}</td></tr>)}</tbody>
                  </table></div>
                </details>}
                <div className="usit-legend">
                  <b>USIT · MRayl</b>
                  <p className="status-label">
                    {translate(
                      "Interpretação provisória; requer validação especializada.",
                    )}
                  </p>
                  {[
                    ["#FF0000", translate("Gás"), translate("0 ≤ Z < 0,3")],
                    [
                      "#00FFFF",
                      translate("Líquido"),
                      translate("0,3 ≤ Z < 2,6"),
                    ],
                    [
                      "linear-gradient(90deg,#FFFFCC,#000)",
                      translate("Cimento"),
                      translate("2,6 ≤ Z < 10"),
                    ],
                    ["#000000", translate("Elevada"), "Z ≥ 10"],
                    ["#008000", translate("Sem leitura"), "−2000"],
                    [
                      "#808080",
                      translate("Inválido"),
                      translate("Z < 0; exceto −2000"),
                    ],
                  ].map(([c, l, v]) => (
                    <div key={l}>
                      <i style={{ background: c }} />
                      <span>{l}</span>
                      <small>{v}</small>
                    </div>
                  ))}
                </div>
              </aside>
            </div>
            <div className="sample-picker">
              <span>{translate("Selecionar por índice:")}</span>
              <Pick
                label={translate("Track para seleção por índice")}
                value={manualTrack}
                onChange={setManualTrack}
                options={[
                  { value: "", label: translate("Escolha o track") },
                  ...Object.entries(tracks).map(([k, t]) => ({
                    value: k,
                    label: k + " · " + t.channel.name,
                  })),
                ]}
              />
              <label>
                {translate("Sample")}{" "}
                <input
                  type="number"
                  min="0"
                  value={sample}
                  onChange={(e) => setSample(Number(e.target.value))}
                />
              </label>
              <label>
                {translate("Component")}{" "}
                <input
                  type="number"
                  min="0"
                  value={component}
                  onChange={(e) => setComponent(Number(e.target.value))}
                />
              </label>
              <button
                className="button compact"
                disabled={!tracks[manualTrack]}
                onClick={() =>
                  choosePoint(tracks[manualTrack], sample, component, true)
                }
              >
                {translate("Fixar amostra")}
              </button>
            </div>
            <div className="section-heading">
              <div>
                <h2>
                  {translate("Pontos selecionados")}{" "}
                  <span className="badge">{points.length}</span>
                </h2>
                <span className="status-label">
                  {dirty
                    ? translate("Alterações ainda não salvas")
                    : savedAt
                      ? translate("Salvo em ") +
                        new Date(savedAt).toLocaleString(locale)
                      : translate("Fixe pontos e salve sua análise na conta.")}
                </span>
              </div>
              <div className="row">
                <Pick
                  label={translate("Formato de exportação")}
                  value={exportFormat}
                  onChange={setExportFormat}
                  options={["csv", "xlsx", "json"].map((v) => ({
                    value: v,
                    label: v.toUpperCase(),
                  }))}
                />
                <button
                  className="button"
                  disabled={!points.length}
                  onClick={exportData}
                >
                  <Download size={16} />
                  {translate("Exportar")}
                </button>
                <button
                  className="button primary"
                  disabled={!!busy || Object.values(decoding).some(Boolean)}
                  onClick={save}
                >
                  <Save size={16} />
                  {translate("Salvar análise")}
                </button>
              </div>
            </div>
            <div className="analysis-toolbar">
              <label className="inline-field">
                {translate("Nome da análise")}{" "}
                <input
                  value={analysisName ?? translate("Minha análise")}
                  onChange={(e) => {
                    setAnalysisName(e.target.value);
                    setDirty(true);
                  }}
                />
              </label>
              <Pick
                label={translate("Recuperar análise salva")}
                value={analysisId}
                onChange={restore}
                options={[
                  { value: "", label: translate("Recuperar análise salva") },
                  ...analyses.map((a) => ({
                    value: a.id,
                    label:
                      a.name + " · " + a.points.length + translate(" pontos"),
                  })),
                ]}
              />
              <button
                className="button compact"
                disabled={dirty}
                onClick={() => {
                  setPoints([]);
                  setRegions([]);
                  setAnalysisId("");
                  setSavedAssessment(null);
                  setAnalysisName(translate("Nova análise"));
                  setSavedAt("");
                  setDirty(false);
                }}
              >
                {translate("Nova análise")}
              </button>
            </div>
            <WellAnalysis
              current={currentAssessment}
              saved={savedAssessment}
              hasAnalysis={!!analysisId}
            />
            <div className="panel points-panel">
              {points.length ? (
                <PointsTable
                  points={points}
                  onChange={(p) => {
                    setPoints(p);
                    setDirty(true);
                  }}
                />
              ) : (
                <p className="status-label">
                  {translate(
                    "Nenhum ponto fixado. Clique em uma curva ou selecione por índice.",
                  )}
                </p>
              )}
            </div>
            <div className="viewer-audit">
              <Info size={14} />
              <span>
                SHA-256 <span className="hash">{meta.hash}</span>
                {translate(
                  "· Índices base 0 · Profundidade em metros, convertida da unidade declarada no arquivo.",
                )}
              </span>
            </div>
          </>
        )
      )}
      <Dialog open={metadataOpen} onOpenChange={setMetadataOpen}>
        <DialogContent className="large-dialog">
          <DialogHeader>
            <DialogTitle>{translate("Metadados e auditoria")}</DialogTitle>
            <DialogDescription>
              {file?.name} · {file && formatBytes(file.size, locale)} · RP66{" "}
              {meta?.version}
            </DialogDescription>
          </DialogHeader>
          {metadataOpen && meta && (
            <QualityAudit tracks={tracks} hash={meta.hash} />
          )}
          {meta?.warnings.map((w: string, i: number) => (
            <div className="notice warning" key={i}>
              {message(w)}
            </div>
          ))}
          {meta?.logicalFiles.map((lf) => (
            <section key={lf.index}>
              <h3>
                {translate("Logical file")}
                {lf.index + 1} · {lf.id || translate("ID não informado")}
              </h3>
              <dl className="meta-grid">
                {Object.entries(lf.origin || {}).map(([k, v]) => (
                  <div key={k}>
                    <dt>{message(k)}</dt>
                    <dd>
                      {v === null || v === ""
                        ? translate("Não informado")
                        : String(v)}
                    </dd>
                  </div>
                ))}
              </dl>
              {lf.frames.map((f) => (
                <details key={f.key}>
                  <summary>
                    {translate("Frame")}
                    {f.name} · {f.channels.length}
                    {translate("canais ·")}
                    {f.indexType}
                  </summary>
                  <Table className="technical-table">
                    <TableHeader>
                      <TableRow>
                        {[
                          translate("Canal"),
                          translate("Descrição"),
                          translate("Unidade"),
                          translate("Dimensão"),
                          translate("Chave"),
                          translate("Sugestão"),
                        ].map((x) => (
                          <TableHead key={x}>{x}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {f.channels.map((c) => (
                        <TableRow key={c.key}>
                          <TableCell>{c.name}</TableCell>
                          <TableCell>
                            {typeof c.longName === "string"
                              ? c.longName
                              : translate("Descrição estruturada")}
                          </TableCell>
                          <TableCell>
                            {c.units || translate("Não informada")}
                          </TableCell>
                          <TableCell>{c.dimension.join("×")}</TableCell>
                          <TableCell>{c.key}</TableCell>
                          <TableCell>
                            {c.kind === "OTHER"
                              ? translate("Não identificado")
                              : c.kind}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </details>
              ))}
              <details>
                <summary>
                  {translate("Parâmetros (")}
                  {lf.parameters.length})
                </summary>
                <pre>{JSON.stringify(lf.parameters, null, 2)}</pre>
              </details>
            </section>
          ))}
        </DialogContent>
      </Dialog>
      <Dialog open={mappingOpen} onOpenChange={setMappingOpen}>
        <DialogContent className="large-dialog">
          <DialogHeader>
            <DialogTitle>{translate("Configurar tracks e eixos")}</DialogTitle>
            <DialogDescription>
              {translate(
                "Cada track pode usar seu próprio frame. Todos compartilham a profundidade em metros; não há interpolação entre frames.",
              )}
            </DialogDescription>
          </DialogHeader>
          {trackKinds.map((k) => {
            const o = opts.find((o) => o.value === choices[k]),
              t = tracks[k];
            return (
              <div className="panel stack" key={k}>
                <b>{k}</b>
                <Pick
                  label={translate("Canal ") + k}
                  value={choices[k] || ""}
                  onChange={(v) => setTrack(k, v)}
                  options={[none, ...opts]}
                />
                {o && (
                  <>
                    <label className="form-field">
                      {translate("Canal de profundidade")}{" "}
                      <Pick
                        label={translate("Profundidade ") + k}
                        value={t?.depthName || ""}
                        onChange={(v) => setTrack(k, choices[k], meta, v)}
                        options={[
                          {
                            value: "",
                            label: translate("Selecione a profundidade"),
                          },
                          ...depthNames(o.frame).map((c) => ({
                            value: c.name,
                            label: c.name + " · " + c.units,
                          })),
                        ]}
                      />
                    </label>
                    {t && t.stride > 1 && ["VDL", "USIT"].includes(k) && (
                      <label className="form-field">
                        {k === "VDL"
                          ? translate(
                              "Canal do tempo (um valor por componente, em µs)",
                            )
                          : translate(
                              "Canal de azimute (um valor por setor, em graus)",
                            )}
                        <Pick
                          label={translate("Eixo ") + k}
                          value={
                            (k === "VDL" ? t.timeName : t.azimuthName) || ""
                          }
                          onChange={(v) =>
                            setTracks((old) => ({
                              ...old,
                              [k]: {
                                ...old[k],
                                [k === "VDL" ? "timeName" : "azimuthName"]: v,
                              },
                            }))
                          }
                          options={[
                            {
                              value: "",
                              label: translate(
                                "Não disponível / sem associação",
                              ),
                            },
                            ...o.frame.channels
                              .filter(
                                (c) =>
                                  t.result.strides[c.name] === t.stride &&
                                  (k === "VDL"
                                    ? /^(us|µs|μs)$/i.test(c.units)
                                    : /^(deg|degree|degrees|°)$/i.test(
                                        c.units,
                                      )),
                              )
                              .map((c) => ({
                                value: c.name,
                                label: c.name + " · " + c.units,
                              })),
                          ]}
                        />
                        <small>
                          {translate(
                            "Associe somente se a documentação do arquivo confirmar a correspondência componente a componente.",
                          )}
                        </small>
                      </label>
                    )}
                  </>
                )}
              </div>
            );
          })}
          <button
            className="button"
            onClick={() => setExtra((e) => [...e, "OTHER" + (e.length + 1)])}
          >
            <Plus size={16} />
            {translate("Adicionar outra curva")}
          </button>
        </DialogContent>
      </Dialog>
      <Dialog open={calibrationOpen} onOpenChange={setCalibrationOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {translate("Referência de free pipe · CBL")}
            </DialogTitle>
            <DialogDescription>
              {translate(
                "Não existem limites universais. A referência e os limiares abaixo ficam registrados com cada ponto classificado.",
              )}
            </DialogDescription>
          </DialogHeader>
          <label className="form-field">
            {translate("Amplitude de referência (mV)")}
            <input
              type="number"
              min="0"
              step="any"
              value={calibration.reference}
              onChange={(e) =>
                setCalibration({
                  ...calibration,
                  reference: e.target.value,
                  source: "Informado pelo usuário",
                })
              }
            />
          </label>
          <div className="status-label">
            {translate("Origem:")}
            {message(calibration.source)}
          </div>
          <div className="form-grid">
            <label className="form-field">
              {translate("Bom: amplitude / referência ≤")}
              <input
                type="number"
                min="0"
                step="any"
                value={calibration.goodMax}
                onChange={(e) =>
                  setCalibration({ ...calibration, goodMax: e.target.value })
                }
              />
            </label>
            <label className="form-field">
              {translate("Ruim: amplitude / referência ≥")}
              <input
                type="number"
                min="0"
                step="any"
                value={calibration.badMin}
                onChange={(e) =>
                  setCalibration({ ...calibration, badMin: e.target.value })
                }
              />
            </label>
          </div>
          <p className="status-label">
            {translate(
              "Moderado entre os limiares. Sem referência e limiares válidos, a classificação automática fica indisponível. Novos parâmetros afetam apenas os próximos pontos.",
            )}
          </p>
        </DialogContent>
      </Dialog>
      <AlertDialog open={closeRequested} onOpenChange={setCloseRequested}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{translate("Fechar arquivo")}</AlertDialogTitle>
            <AlertDialogDescription>
              {translate(
                "Há pontos ou alterações não salvos. Salve a análise para recuperá-los depois.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {translate("Voltar e salvar")}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setCloseRequested(false);
                closeFile();
              }}
            >
              {translate("Descartar e fechar")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={!!pendingFile}
        onOpenChange={(open) => {
          if (!open) setPendingFile(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {translate("Trocar de arquivo?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {translate(
                "Há pontos ou alterações não salvos. Salve a análise para recuperá-los depois.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {translate("Voltar e salvar")}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingFile) loadFile(pendingFile);
                setPendingFile(null);
              }}
            >
              {translate("Descartar e abrir")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
