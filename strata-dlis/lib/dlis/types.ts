export interface ChannelMetadata {
  timeCoordinatesUs?: number[];
  mnemonic?: string;
  statistics?: { count: number; missing: number; min: number | null; max: number | null; sentinels: number[] };
  key: string;
  name: string;
  longName: unknown;
  units: string;
  dimension: number[];
  kind: string;
}

export interface FrameMetadata {
  sampleCount?: number;
  readError?: string;
  key: string;
  name: string;
  description: string;
  indexType: string;
  direction: string;
  spacing: number | null;
  channels: ChannelMetadata[];
  channelNames: string[];
}

export interface OriginMetadata {
  wellName?: string;
  fieldName?: string;
  company?: string;
  creationTime?: string | null;
  creationTimeZone?: string | null;
  fileSetName?: string;
  descentNumber?: number | string | null;
  runNumber?: number | string | null;
}

export interface ObjectSet {
  type: string;
  name: string;
  objects: { name: { origin: number; copy: number; name: string }; attributes: { label: string; value: unknown[] | null; units: string }[] }[];
}

export interface DlisMetadata {
  storageLabel?: Record<string, string | number | null>;
  hash: string;
  version: string;
  warnings: string[];
  logicalFiles: {
    index: number;
    channelCount?: number;
    objectSets?: ObjectSet[];
    id: string;
    origin: OriginMetadata | null;
    origins?: OriginMetadata[];
    tools?: {
      name: string;
      key: string;
      genericName: string;
      trademarkName: string;
    }[];
    parameters: {
      name: string;
      longName: unknown;
      units: string;
      values: unknown[];
    }[];
    frames: FrameMetadata[];
  }[];
}

export interface DecodedFrame {
  original?: Record<string, unknown[]>;
  frameCount: number;
  frameNumbers: Int32Array<ArrayBuffer>;
  data: Record<string, Float64Array<ArrayBuffer>>;
  strides: Record<string, number>;
  channels: { name: string; dimension: number[]; units: string }[];
}

export interface FrameValidation {
  lf: number;
  frame: string;
  samples?: number;
  depthRangeMeters?: number[] | null;
  ok: boolean;
  error?: string;
}

export interface CalibrationForm {
  reference: string;
  source: string;
  goodMax: string;
  badMin: string;
}

export interface CurveThumbnail {
  frame: string;
  lf: number;
  channel: string;
  unit: string;
  points: ([number, number] | null)[];
}
export interface InspectedDlis extends DlisMetadata {
  validation: FrameValidation[];
  thumbnail: CurveThumbnail | null;
}
