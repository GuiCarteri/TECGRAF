import { z } from "zod";
const range = z.tuple([z.number(), z.number()]);
const textMap = z.record(z.string(), z.string());
const str=z.string(),num=z.number(),maybe=num.nullable();
const point=z.object({
id:str,fileHash:str,fileName:str,logicalFile:str,logicalFileIndex:num,frame:str,frameKey:str,channel:str,channelKey:str,sampleIndex:num,frameNumber:num,componentIndex:num,dimensions:str,depth:num,depthRaw:num,depthRawUnit:str.optional(),depthUnit:str,curve:str,rawValue:maybe,rawRepresentation:str,unit:str,validity:str,timeUs:maybe,azimuth:maybe,microDebonding:str.nullable(),zone:str.nullable(),automaticClassification:str.nullable(),manualClassification:str,observation:str,reference:z.object({value:num,unit:str,source:str,goodMax:num.optional(),badMin:num.optional()}).nullable()
});
export const draftSchema = z.object({
  format: z.literal(1),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  fileName: z.string().max(500),
  title: z.string().max(240),
  notes: z.string().max(100000),
  choices: textMap,
  depths: textMap,
  extra: z.array(z.string()).max(512),
  zoom: range.nullable(),
  agc: z.boolean(),
  profile: z.boolean(),
  points: z.array(point).max(20000),
  regions: z.array(z.looseObject({ id: z.string() })).max(1000),
  calibration: z.object({
    source: z.string(),
    reference: z.string(),
    goodMax: z.string(),
    badMin: z.string(),
  }),
  display: z.object({
    accessible: z.boolean(),
    cross: z.boolean(),
    scales: z.record(z.string(), z.enum(["linear", "log"])),
    zoom: range.nullable(),
    marks: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        from: z.number(),
        to: z.number(),
        lithology: z.string(),
        legend: z.string().optional(),
      }),
    ),
  }),
});
export type DraftDocument = z.infer<typeof draftSchema>;
export type DisplaySettings = DraftDocument["display"];
export const defaultDisplay: DisplaySettings = {
  accessible: false,
  cross: true,
  scales: {},
  zoom: null,
  marks: [],
};
export interface Revision {
  id: string;
  revision: number;
  mutation: string;
  document: DraftDocument;
  published: boolean;
  savedAt: string;
}
