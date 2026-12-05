// Small, synthetic RP66 storage unit. Two logical files reuse FRAME and GR.
import { cat, makeFixture, record, set, ob, uv } from "./dlis.mjs";
export function inspectorFixture() {
  const objects = [
    ["EQUIPMENT", "SONDE"],
    ["ZONE", "INTERVAL"],
    ["CALIBRATION", "CAL"],
    ["COMMENT", "NOTE"],
  ].map(([type, name], i) =>
    record(
      set(type, [["DESCRIPTION", 20]], [[name, ["Synthetic " + type]]]),
      0x80,
      i + 9,
    ),
  );
  const zero = record(
    set(
      "PARAMETER",
      [
        ["VALUES", 2],
        ["UNITS", 27],
      ],
      [["ZERO", [0, "mV"]]],
    ),
    0x80,
    5,
  );
  return cat(
    makeFixture({ rows: 4, catalogDetails: true }),
    record(
      set(
        "FRAME",
        [
          ["CHANNELS", 23, 2],
          ["INDEX-TYPE", 19],
        ],
        [["REPEAT", [["TDEP", "GR"], "BOREHOLE-DEPTH"]]],
      ),
      0x80,
      4,
    ),
    record(
      cat(ob("REPEAT"), uv(1), [0x44, 0x7a, 0, 0, 0x41, 0x80, 0, 0]),
      0,
      0,
    ),
    ...objects,
    zero,
    makeFixture({
      rows: 3,
      depthOffset: 75,
      wellName: "Second synthetic well",
    }).subarray(80),
  );
}
