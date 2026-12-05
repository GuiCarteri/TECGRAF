import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DLISFile } from "../lib/vendor/dlis-parser/index.js";
import { viewerMetadata } from "../lib/dlis/viewer-metadata.js";
import { channelCSV } from "../lib/dlis/inspector-export.ts";
import {
  closestTime,
  timeCoordinates,
  timeLimits,
} from "../lib/dlis/time-axis.ts";
import { cat, makeFixture, record, set, ob, uv } from "./fixtures/dlis.mjs";
import { inspectorFixture } from "./fixtures/inspector.mjs";

test("synthetic stored fixture keeps SUL, independent logical files and every explicit object", () => {
  const bytes = readFileSync(
    new URL("./fixtures/synthetic-inspector.dlis", import.meta.url),
  );
  assert.deepEqual(bytes, inspectorFixture());
  const file = DLISFile.fromBuffer(bytes, { inspectObjects: true }),
    calls = [];
  const meta = viewerMetadata(file, (done, total) => calls.push([done, total]));
  assert.equal(meta.storageLabel.storageSetId, "SYNTHETIC TEST DATA");
  const [a, b] = meta.logicalFiles;
  for (const type of [
    "FILE-HEADER",
    "ORIGIN",
    "FRAME",
    "TOOL",
    "CHANNEL",
    "PARAMETER",
    "ZONE",
    "EQUIPMENT",
    "CALIBRATION",
    "COMMENT",
  ])
    assert.ok(
      a.objectSets.some((s) => s.type === type),
      type,
    );
  assert.equal(a.channelCount, 6);
  assert.equal(b.origin.wellName, "Second synthetic well");
  assert.deepEqual(a.parameters[0].values, [0]);
  assert.deepEqual([a.frames[0].sampleCount, b.frames[0].sampleCount], [4, 3]);
  assert.equal(b.frames[0].channels[0].statistics.min, 1075);
  assert.deepEqual(calls, [
    [1, 3],
    [2, 3],
    [3, 3],
  ]);
  const headerOnly = viewerMetadata(
    DLISFile.fromBuffer(
      cat(
        bytes.subarray(0, 80),
        record(set("FILE-HEADER", [["ID", 20]], [["F", ["metadata only"]]])),
      ),
      { inspectObjects: true },
    ),
  );
  assert.equal(headerOnly.logicalFiles[0].frames.length, 0);
});
test("summaries exclude missing cells without modifying original samples or CSV", async () => {
  const file = DLISFile.fromBuffer(makeFixture({ rows: 422 }));
  const frame = viewerMetadata(file).logicalFiles[0].frames[0],
    channels = frame.channels;
  for (const [name, width, sentinel] of [
    ["GR", 1, -999.25],
    ["VDL", 128, -999.25],
    ["AIBK", 36, -2000],
  ]) {
    const { count, missing, sentinels, min, max } = channels.find(
      (c) => c.name === name,
    ).statistics;
    assert.equal(count, 422 * width);
    assert.equal(missing, 21 * width);
    assert.deepEqual(sentinels, [sentinel]);
    assert.ok(min < max);
  }
  const raw = file.frames
    .values()
    .next()
    .value.decode({ channels: ["TDEP", "VDL"] });
  const csv = (await channelCSV(raw, frame, "VDL", "TDEP").text())
    .trim()
    .split("\r\n");
  assert.equal(csv.length, 423);
  assert.equal(csv[401].split(",").length, 130);
  assert.equal(Number(csv[401].split(",")[2]), -999.25);
});
test("a variable-length text curve preserves alignment and original text in a mixed frame", async () => {
  const head = inspectorFixture().subarray(0, 80);
  const block = record(
    set(
      "CHANNEL",
      [
        ["REPRESENTATION-CODE", 15],
        ["DIMENSION", 15],
        ["UNITS", 27],
      ],
      [
        ["DEPT", [2, 1, "ft"]],
        ["NOTE", [20, 1, ""]],
      ],
    ),
    0x80,
    3,
  );
  const frame = record(
    set("FRAME", [["CHANNELS", 23, 2]], [["F", [["DEPT", "NOTE"]]]]),
    0x80,
    4,
  );
  const data = record(
    cat(
      ob("F"),
      uv(1),
      [0x42, 0xc8, 0, 0],
      uv(3),
      Buffer.from("abc"),
      uv(2),
      [0x42, 0xca, 0, 0],
      uv(1),
      Buffer.from("z"),
    ),
    0,
    0,
  );
  const p = DLISFile.fromBuffer(cat(head, block, frame, data));
  const decoded = p.frames.values().next().value.decode();
  assert.deepEqual([...decoded.data.DEPT], [100, 101]);
  assert.deepEqual(decoded.original.NOTE, ["abc", "z"]);
  assert.equal(
    viewerMetadata(p).logicalFiles[0].frames[0].channels[1].statistics.missing,
    0,
  );
  assert.deepEqual(
    [
      ...p.frames
        .values()
        .next()
        .value.decode({ channels: ["DEPT"] }).data.DEPT,
    ],
    [100, 101],
  );
});
test("nonuniform descending waveform coordinates map to measured components and preserve gaps", () => {
  const times = Float64Array.of(90, 20, 10, 90, -999.25, 10);
  const track = {
    kind: "VDL",
    timeName: "TIME",
    stride: 3,
    result: { strides: { TIME: 3 }, data: { TIME: times } },
  };
  assert.deepEqual(timeLimits(track), [10, 90]);
  assert.equal(closestTime(timeCoordinates(track, 0), 22), 1);
  assert.equal(closestTime(timeCoordinates(track, 0), 100), null);
  assert.equal(timeCoordinates(track, 1), null);
});
test("a referenced AXIS in milliseconds supplies the measured waveform time axis", async () => {
  const { declaredTimeAxes } = await import("../lib/dlis/declared-axis.js");
  const ref = { origin: 1, copy: 0, name: "T" };
  const sets = [
    {
      type: "AXIS",
      objects: [
        {
          name: ref,
          attributes: [
            { label: "COORDINATES", units: "ms", value: [0.2] },
            { label: "SPACING", units: "µs", value: [5] },
          ],
        },
      ],
    },
    {
      type: "CHANNEL",
      objects: [
        {
          name: { ...ref, name: "VDL" },
          attributes: [
            { label: "DIMENSION", value: [3] },
            { label: "AXIS", value: [ref] },
          ],
        },
      ],
    },
  ];
  assert.deepEqual(declaredTimeAxes(sets).get("1/0/VDL"), [200, 205, 210]);
  sets[0].objects[0].attributes[0].units = "";
  assert.equal(declaredTimeAxes(sets).size, 0);
});
test("duplicate channel mnemonics keep separate identities and original measurements", () => {
  const other = { origin: 2, copy: 1, name: "GR" };
  const metadata = record(
    set(
      "CHANNEL",
      [
        ["REPRESENTATION-CODE", 15],
        ["DIMENSION", 15],
        ["UNITS", 27],
      ],
      [
        ["GR", [2, 1, "gAPI"]],
        [other, [2, 1, "gAPI"]],
      ],
    ),
    0x80,
    3,
  );
  const frame = record(
    set("FRAME", [["CHANNELS", 23, 2]], [["F", [["GR", other]]]]),
    0x80,
    4,
  );
  const stream = record(
    cat(ob("F"), uv(1), [0x41, 0x80, 0, 0, 0x42, 0, 0, 0]),
    0,
    0,
  );
  const parsed = DLISFile.fromBuffer(
    cat(inspectorFixture().subarray(0, 80), metadata, frame, stream),
  );
  const channels = viewerMetadata(parsed).logicalFiles[0].frames[0].channels;
  assert.deepEqual(
    channels.map((c) => [c.name, c.mnemonic, c.statistics.min]),
    [
      ["1/0/GR", "GR", 16],
      ["2/1/GR", "GR", 32],
    ],
  );
  const one = parsed.frames
    .values()
    .next()
    .value.decode({ qualify: true, channels: ["2/1/GR"] });
  assert.deepEqual([...one.data["2/1/GR"]], [32]);
});
