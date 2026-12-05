/**
 * Core DLIS / RP66 V1 parser.
 *
 * Exported classes:
 *   DLISFile    – top-level entry point
 *   LogicalFile – one logical file within a DLIS
 *   Frame       – one recording frame (wraps FRAME EFLR + FDATA IFLRs)
 */

import {
  RC_SIZE, NULL_VALUES,
  LRS_EFLR, LRS_PREDECESSOR, LRS_SUCCESSOR, LRS_CHECKSUM, LRS_TRAILING, LRS_PADDING,
} from './constants.js';
import { BinaryReader } from './BinaryReader.js';
import { parseEFLR, getAttr, normalizeRC } from './eflr.js';

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Canonical string key for an OBNAME triplet. */
function obnameKey(o) { return `${o.origin}/${o.copy}/${o.name}`; }

function isNullVal(v) {
  return !Number.isFinite(v) || NULL_VALUES.has(v);
}

// ── SUL ─────────────────────────────────────────────────────────────────────

function parseSUL(bytes) {
  if (bytes.length < 80) throw new Error('File too short for Storage Unit Label (need 80 bytes)');
  const td  = new TextDecoder('ascii', { fatal: false });
  const raw = td.decode(bytes.subarray(0, 80));
  const maxLenStr = raw.substring(15, 20).trim();
  return {
    sequenceNumber:  raw.substring(0, 4).trim(),
    version:         raw.substring(4, 9).trim(),
    structure:       raw.substring(9, 15).trim(),
    maxRecordLength: maxLenStr ? parseInt(maxLenStr, 10) : null,
    storageSetId:    raw.substring(20, 80).trim(),
  };
}

// ── VR / LRS scanner ────────────────────────────────────────────────────────

/**
 * Walk the binary data, assemble all Logical Records, and split into
 * EFLR records and FDATA IFLR blocks.
 *
 * @param {Uint8Array} bytes
 * @param {string[]}   warnings  mutable array for diagnostic messages
 * @returns {{ eflrRecords: Array, iflrBlocks: Map }}
 *   eflrRecords: [ { data: Uint8Array, lrsType: number } ]
 *   iflrBlocks:  Map< frameKey:string, [ { data: Uint8Array, bodyOffset: number } ] >
 */
function scanRecords(bytes, warnings) {
  const view      = new DataView(bytes.buffer, bytes.byteOffset);
  const fileSize  = bytes.length;
  const eflrRecords = [];
  const iflrMap   = new Map();
  let logicalIndex = -1;

  let pos    = 80; // skip SUL
  let curLR  = null;
  let encryptedSegments = 0;

  while (pos + 4 <= fileSize) {
    const vrLen  = view.getUint16(pos, false);
    const vrMark = bytes[pos + 2]; // version byte — always 0xFF per RP66V1 §2.3.6

    // 0xFF is the only valid version marker; type byte (pos+3) is 0x01 standard or 0x00 Schlumberger
    if (vrMark !== 0xFF) throw new Error('Cabeçalho de registro inválido: leitura interrompida sem recuperação heurística.');

    if (vrLen < 4 || pos + vrLen > fileSize) throw new Error('Registro visível truncado.');
    const vrEnd = Math.min(pos + vrLen, fileSize);
    let   lrsPos = pos + 4;
    pos = vrEnd; // advance now, before inner loop may break

    while (lrsPos + 4 <= vrEnd) {
      const lrsLen  = view.getUint16(lrsPos,     false);
      const lrsAttr = bytes[lrsPos + 2];
      const lrsType = bytes[lrsPos + 3];

      if (lrsLen < 4 || lrsPos + lrsLen > vrEnd) {
        throw new Error('Comprimento de segmento DLIS inválido.');
      }

      const isEFLR  =  !!(lrsAttr & LRS_EFLR);
      // Predecessor/Successor bits: SET means the segment is NOT first/last.
      // A standalone segment (e.g. attr=0x80) has both bits CLEAR → isFirst=true, isLast=true.
      const isFirst = !(lrsAttr & LRS_PREDECESSOR);
      const isLast  = !(lrsAttr & LRS_SUCCESSOR);
      if (lrsAttr & 0x10) {
        // Opaque vendor metadata may coexist with readable standard channels.
        // Encrypted FILE-HEADER or FDATA cannot be attributed safely: fail closed.
        if (lrsType === 0) throw new Error('Arquivo contém dados ou cabeçalho criptografados não suportados.');
        encryptedSegments++;
        curLR = null;
        lrsPos += lrsLen;
        continue;
      }
      if (lrsAttr & 0x08) throw new Error('Pacote de criptografia sem indicador de criptografia.');
      const hasTL   =  !!(lrsAttr & LRS_TRAILING);
      const hasCRC  =  !!(lrsAttr & LRS_CHECKSUM);
      const hasPad  =  !!(lrsAttr & LRS_PADDING);

      let bodyStart = lrsPos + 4;
      let bodyEnd   = lrsPos + lrsLen;

      // Strip trailers (spec §2.2.2.4): Trailing Length (2B) → Checksum (2B) → Padding
      if (hasTL) {
        if (bodyEnd - bodyStart < 2 || view.getUint16(bodyEnd - 2, false) !== lrsLen)
          throw new Error('Comprimento final de segmento DLIS inválido.');
        bodyEnd -= 2;
      }
      if (hasCRC && bodyEnd - bodyStart >= 2) bodyEnd -= 2;
      if (hasPad && bodyEnd > bodyStart) {
        const nPad = bytes[bodyEnd - 1];
        if (nPad < 1 || nPad > bodyEnd-bodyStart) throw new Error('Padding RP66 inválido.');
        bodyEnd -= nPad;
      }

      const body = bodyEnd > bodyStart
        ? bytes.subarray(bodyStart, bodyEnd)
        : new Uint8Array(0);

      if (isFirst) {
        if (curLR) throw new Error('Registro lógico DLIS incompleto.');
        curLR = { isEFLR, lrsType, chunks: [] };
      }
      if (!curLR || curLR.isEFLR !== isEFLR || curLR.lrsType !== lrsType)
        throw new Error('Continuação de registro DLIS inconsistente.');
      curLR.chunks.push(body);

      if (isLast && curLR) {
        const totalLen = curLR.chunks.reduce((s, c) => s + c.length, 0);
        if (totalLen > 0) {
          const assembled = curLR.chunks.length === 1 ? curLR.chunks[0] : new Uint8Array(totalLen);
          let off = 0;
          if (curLR.chunks.length > 1) for (const c of curLR.chunks) { assembled.set(c, off); off += c.length; }

          if (curLR.isEFLR) {
            if (curLR.lrsType === 0) logicalIndex++;
            eflrRecords.push({ data: assembled, lrsType: curLR.lrsType, logicalIndex: Math.max(0,logicalIndex) });
          } else if (curLR.lrsType === 0x00) {
            // FDATA: read frame OBNAME + first frame-number, then store body offset
            try {
              const r = new BinaryReader(assembled);
              const frameRef   = r.obname();
              const bodyOffset = r.pos;       // past OBNAME; frame numbers follow
              const key        = Math.max(0,logicalIndex) + '|' + obnameKey(frameRef);
              if (!iflrMap.has(key)) iflrMap.set(key, []);
              iflrMap.get(key).push({ data: assembled, bodyOffset });
            } catch (e) {
              warnings.push(`FDATA IFLR skipped: ${e.message}`);
            }
          }
          // NOFORMAT (0x01) IFLRs are intentionally ignored
        }
        curLR = null;
      }

      lrsPos += lrsLen;
    }
  }
  if (curLR || pos !== fileSize) throw new Error('Arquivo DLIS truncado.');
  if (encryptedSegments) warnings.push('Metadados criptografados ignorados; somente registros acessíveis são exibidos.');
  return { eflrRecords, iflrMap };
}

// ── EFLR processors ─────────────────────────────────────────────────────────

function processFileHeader(eflr, out) {
  for (const obj of eflr.objects) {
    out.fileHeaders.push({
      id:    getAttr(obj, 'ID') || '',
      seqNo: getAttr(obj, 'SEQUENCE-NUMBER') || '',
    });
  }
}

function processOrigin(eflr, out) {
  for (const obj of eflr.objects) {
    const date = getAttr(obj, 'CREATION-TIME');
    const zone = date?.rp66Zone;
    out.origins.push({
      key:          obj.name ? obnameKey(obj.name) : '',
      fileId:       getAttr(obj, 'FILE-ID') || '',
      fileSetName:  getAttr(obj, 'FILE-SET-NAME') || '',
      fileSetNumber:getAttr(obj, 'FILE-SET-NUMBER') ?? 0,
      fileNumber:   getAttr(obj, 'FILE-NUMBER') ?? 1,
      fileType:     getAttr(obj, 'FILE-TYPE') || '',
      product:      getAttr(obj, 'PRODUCT') || '',
      version:      getAttr(obj, 'VERSION') || '',
      creationTime: date instanceof Date ? date.toISOString().replace(/Z$/, zone === 2 ? 'Z' : '') : null,
      creationTimeZone: ['local-standard', 'local-daylight', 'GMT'][zone] || null,
      orderNumber:  getAttr(obj, 'ORDER-NUMBER') || '',
      descentNumber:getAttr(obj, 'DESCENT-NUMBER') ?? null,
      runNumber:    getAttr(obj, 'RUN-NUMBER') ?? null,
      wellId:       getAttr(obj, 'WELL-ID') || '',
      wellName:     getAttr(obj, 'WELL-NAME') || '',
      fieldName:    getAttr(obj, 'FIELD-NAME') || '',
      producerCode: getAttr(obj, 'PRODUCER-CODE') ?? 0,
      producerName: getAttr(obj, 'PRODUCER-NAME') || '',
      company:      getAttr(obj, 'COMPANY') || '',
    });
  }
}

function processChannels(eflr, channels) {
  for (const obj of eflr.objects) {
    if (!obj.name) continue;
    const key      = obnameKey(obj.name);
    const prev     = channels.get(key);
    const rc_raw   = getAttr(obj, 'REPRESENTATION-CODE');
    const dimRaw   = getAttr(obj, 'DIMENSION');
    const dim      = dimRaw
      ? (Array.isArray(dimRaw) ? dimRaw.map(Number).reverse() : [Number(dimRaw)])
      : null;
    // Preserve existing repcode/dimension if this EFLR doesn't carry them
    // (Baker Hughes writes both a standard CHANNEL EFLR and a vendor 440-CHANNEL EFLR;
    // the vendor one lacks REPRESENTATION-CODE and DIMENSION but would otherwise
    // overwrite the correct values from the standard EFLR with defaults)
    const repcode   = rc_raw  != null ? normalizeRC(rc_raw)  : (prev?.repcode ?? null);
    const dimension = dim     != null ? dim                   : (prev?.dimension ?? []);
    const props = (() => {
      const p = getAttr(obj, 'PROPERTIES');
      return p ? (Array.isArray(p) ? p : [p]) : (prev?.properties ?? []);
    })();
    channels.set(key, {
      key,
      name:      obj.name.name,
      obname:    obj.name,
      longName:  getAttr(obj, 'LONG-NAME') || prev?.longName || '',
      units:     getAttr(obj, 'UNITS') || getAttr(obj, 'UNIT') || prev?.units || '',
      repcode,
      dimension,
      properties: props,
      minValue: getAttr(obj, 'MINIMUM-VALUE') ?? prev?.minValue ?? null,
      maxValue: getAttr(obj, 'MAXIMUM-VALUE') ?? prev?.maxValue ?? null,
    });
  }
}

function extractChanRefs(obj) {
  const raw = getAttr(obj, 'CHANNELS');
  if (!raw) return [];
  const arr = Array.isArray(raw) ? raw : [raw];
  const refs = arr.filter(Boolean).map(r => {
    if (r && typeof r === 'object' && r.type !== undefined && r.name) return r.name;
    return r;
  });
  return refs;
}

function processFrames(eflr, frames) {
  let inheritedRefs = []; // carry chanRefs from empty-name "header" objects (Baker Hughes Atlas)
  for (const obj of eflr.objects) {
    if (!obj.name) continue;

    if (!obj.name.name) {
      // Empty-name object: Baker Hughes puts CHANNELS values here; the next named object
      // references this frame in FDATA but has no CHANNELS override of its own.
      const refs = extractChanRefs(obj);
      if (refs.length > 0) inheritedRefs = refs;
      continue; // no FDATA for empty-name key — do not add to frames
    }

    const key = obnameKey(obj.name);
    let chanRefs = extractChanRefs(obj);
    if (chanRefs.length === 0 && inheritedRefs.length > 0) chanRefs = inheritedRefs;
    inheritedRefs = [];

    frames.set(key, {
      key,
      name:        obj.name.name,
      obname:      obj.name,
      description: getAttr(obj, 'DESCRIPTION') || '',
      channelRefs: chanRefs,
      indexType:   getAttr(obj, 'INDEX-TYPE') || '',
      direction:   getAttr(obj, 'DIRECTION') || 'INCREASING',
      spacing:     getAttr(obj, 'SPACING'),
    });
  }
}

function processParameters(eflr, parameters) {
  for (const obj of eflr.objects) {
    if (!obj.name) continue;
    const vals  = getAttr(obj, 'VALUES');
    const zones = getAttr(obj, 'ZONES');
    parameters.push({
      name:      obj.name.name,
      longName:  getAttr(obj, 'LONG-NAME') || '',
      values:    vals != null ? (Array.isArray(vals) ? vals : [vals]) : [],
      units:     getAttr(obj, 'UNITS') || obj.attributes.find(a => a.label === 'VALUES')?.units || '',
      zones:     zones ? (Array.isArray(zones) ? zones : [zones]) : [],
    });
  }
}

export function duplicateNames(channels) {
  const names = new Set(), duplicates = new Set();
  for (const ch of channels) {
    if (names.has(ch.name)) duplicates.add(ch.name);
    names.add(ch.name);
  }
  return duplicates;
}

// ── Frame decoder ────────────────────────────────────────────────────────────


/**
 * Decode all FDATA blocks for one frame and return typed arrays.
 *
 * @param {Object}        frameMeta   – parsed FRAME EFLR metadata
 * @param {Map}           channels    – channel registry from processChannels
 * @param {Array}         iflrBlocks  – [ { data: Uint8Array, bodyOffset: number } ]
 * @returns {DecodeResult|null}
 */
function decodeFrame(frameMeta, channels, iflrBlocks, selectedNames, observe, qualify) {
  if (!iflrBlocks || iflrBlocks.length === 0) return null;

  // ── Resolve channel list ─────────────────────────────────────
  const chanList = [];
  for (const ref of frameMeta.channelRefs) {
    const key = obnameKey(ref);
    let ch = channels.get(key);
    if (!ch) throw new Error('Canal referenciado sem metadados exatos: ' + key);
    if (!ch.dimension.length || ch.dimension.some(n=>!Number.isInteger(n)||n<1) || !(Number.isInteger(ch.repcode) && ch.repcode >= 1 && ch.repcode <= 27)) throw new Error('Dimensão ou representação não suportada: ' + ch.name);

    chanList.push({...ch});
  }
  if (chanList.length === 0) return null;
  const duplicates = duplicateNames(chanList);
  if (duplicates.size && !qualify) throw new Error('Mnemonic duplicado no mesmo frame: ' + [...duplicates][0]);
  for (const ch of chanList) if (duplicates.has(ch.name)) ch.name = ch.key;

  // ── Build decode plan ────────────────────────────────────────
  const plan = chanList.map(ch => {
    const n  = ch.dimension.reduce((a, b) => a * b, 1) || 1;
    const sz = RC_SIZE[ch.repcode];
    return { ch, n, sz, totalBytes: n * (sz || 1) };
  });
  const selected = selectedNames ? new Set(selectedNames) : null;
  if (selected && [...selected].some(name => !chanList.some(ch => ch.name === name)))
    throw new Error('Canal solicitado não pertence ao frame.');
  const outputPlan = observe ? [] : plan.filter(p => !selected || selected.has(p.ch.name));
  const bytesPerFrame = plan.reduce((s, p) => s + p.totalBytes, 0);
  if (bytesPerFrame === 0) return null;

  // ── Count total frames across all IFLR blocks ────────────────
  // Each IFLR body: [UVARI frame_no][samples per channel]* (repeating)
  // We approximate: body / (1 + bytesPerFrame) — frame number is at least 1 byte
  let totalFrames = 0;
  for (const blk of iflrBlocks) {
    const bodyLen = blk.data.length - blk.bodyOffset;
    // UVARI frame number takes 1-4 bytes; use 1 for count estimation
    if (bytesPerFrame > 0) totalFrames += Math.max(0, Math.floor(bodyLen / (1 + bytesPerFrame)));
  }
  if (totalFrames === 0) throw new Error('Frame truncado ou sem amostras completas.');

  // ── Allocate output arrays ────────────────────────────────────
  if (plan.some(p => !p.sz)) totalFrames = Math.min(totalFrames, 2048);
  const buffers = Object.create(null);
  const original = Object.create(null);
  for (const { ch, n } of outputPlan) {
    buffers[ch.name] = new Float64Array(totalFrames * n);
    if ([3,4,8,9,10,11,19,20,21,23,24,25,26,27].includes(ch.repcode)) original[ch.name] = [];
  }
  let frameNumbers = new Int32Array(observe ? 0 : totalFrames);

  // ── Decode ────────────────────────────────────────────────────
  let fi = 0;
  for (const blk of iflrBlocks) {
    const r = new BinaryReader(blk.data, blk.bodyOffset);

    while (!r.eof()) {
      // Grow buffers if we underestimated
      if (!observe && fi >= frameNumbers.length) {
        const newSize = fi * 2;
        const newFN   = new Int32Array(newSize);
        newFN.set(frameNumbers);
        frameNumbers = newFN;
        for (const { ch, n } of outputPlan) {
          const old = buffers[ch.name];
          const neo = new Float64Array(newSize * n);
          neo.set(old);
          buffers[ch.name] = neo;
        }
      }

      // Read frame number (UVARI)
      if (r.rem < 1) break;
      let frameNo;
      frameNo = r.uvari();

      // Decode all channels in order
      let ok = true;
      for (const { ch, n, sz } of plan) {
        if (r.rem < sz * n) { ok = false; break; }
        if (sz && selected && !selected.has(ch.name)) { r.skip(sz*n); continue; }
        const arr = buffers[ch.name];
        for (let d = 0; d < n; d++) {
          try {
            const record = r.sampleValue(ch.repcode);
            const measured = record && typeof record === 'object' && 'value' in record ? record.value : record;
            if (observe) observe(ch.key, measured);
            else if (arr) {
              arr[fi * n + d] = typeof measured === 'number' ? measured : NaN;
              if (original[ch.name]) original[ch.name].push(record);
            }
          } catch { ok = false; break; }
        }
        if (!ok) break;
      }
      if (!ok) throw new Error('Frame truncado ou representação não suportada. Nenhum resultado parcial será usado.');

      if (!observe) frameNumbers[fi] = frameNo;
      fi++;
    }
  }

  // ── Trim to actual decoded count ─────────────────────────────
  const frameCount = fi;
  const data = Object.create(null);
  const strides = Object.create(null);
  for (const { ch, n } of outputPlan) {
    data[ch.name]    = buffers[ch.name].slice(0, frameCount * n);
    strides[ch.name] = n;
  }

  return {
    frameCount,
    original,
    frameNumbers: frameNumbers.slice(0, frameCount),
    channels: outputPlan.map(p => ({
      name:      p.ch.name,
      longName:  p.ch.longName,
      units:     p.ch.units,
      repcode:   p.ch.repcode,
      dimension: p.ch.dimension,
    })),
    data,
    strides,
  };
}

// ── Frame class ──────────────────────────────────────────────────────────────

export class Frame {
  /** @internal */
  constructor(meta, logicalFile) {
    this._meta = meta;
    this._lf   = logicalFile;
  }

  get key()         { return this._meta.key; }
  get name()        { return this._meta.name; }
  get description() { return this._meta.description; }
  get indexType()   { return this._meta.indexType; }
  get direction()   { return this._meta.direction; }
  get spacing()     { return this._meta.spacing; }

  /** Names of channels in this frame (in recording order). */
  get channelNames() {
    return this._meta.channelRefs.map(r => r.name);
  }

  /** Fully resolved Channel objects for this frame. */
  get channels() {
    return this._meta.channelRefs
      .map(r => this._lf.channels.get(obnameKey(r)))
      .filter(Boolean);
  }

  /**
   * Decode all FDATA records for this frame.
   *
   * @returns {DecodeResult}
   *   {
   *     frameCount  : number,
   *     frameNumbers: Int32Array,
   *     channels    : { name, longName, units, repcode, dimension }[],
   *     data        : { [channelName]: Float64Array },
   *     strides     : { [channelName]: number }  // 1 for scalar, N for array
   *   }
   */
  decode(options = {}) {
    const blocks = this._lf._iflrMap.get(this._meta.key) || [];
    return decodeFrame(this._meta, this._lf.channels, blocks, options.channels, options.observe, options.qualify);
  }

  /**
   * Export scalar channels to CSV.
   * @param {{ channels?: string[], nullStr?: string }} [opts]
   * @returns {string}
   */
  toCSV(opts = {}) {
    const result = this.decode();
    if (!result) return '';
    const { nullStr = '' } = opts;
    const cols = opts.channels
      ? result.channels.filter(c => opts.channels.includes(c.name))
      : result.channels.filter(c => result.strides[c.name] === 1);

    const lines = [cols.map(c => c.name).join(',')];
    for (let i = 0; i < result.frameCount; i++) {
      lines.push(cols.map(c => {
        const v = result.data[c.name][i];
        return isNullVal(v) ? nullStr : v.toPrecision(8);
      }).join(','));
    }
    return lines.join('\n');
  }

  /**
   * Export scalar channels to LAS 2.0.
   * @param {{ metadata?: Object, nullValue?: number }} [opts]
   * @returns {string}
   */
  toLAS(opts = {}) {
    const result = this.decode();
    if (!result) return '';

    const origin     = this._lf.origin || {};
    const nullOut    = opts.nullValue ?? -9999.25;
    const allCols    = result.channels.filter(c => result.strides[c.name] === 1);
    const depthCh    = allCols[0];
    const dataCols   = opts.channels
      ? allCols.filter(c => opts.channels.includes(c.name))
      : allCols;

    if (!depthCh || dataCols.length === 0) return '';

    const depthArr = result.data[depthCh.name];
    let strt = null, stop = null;
    for (let i = 0; i < result.frameCount; i++) {
      if (!isNullVal(depthArr[i])) { if (strt == null) strt = depthArr[i]; stop = depthArr[i]; }
    }

    const now = new Date().toISOString().slice(0, 10);
    const lines = [
      '~VERSION -------------------------------------------',
      ' VERS. 2.0               : LAS FORMAT VERSION 2.0',
      ' WRAP. NO                : ONE LINE PER DEPTH STEP',
      '~WELL ----------------------------------------------',
      ` WELL. ${(origin.wellName || 'UNKNOWN').padEnd(20)}: WELL NAME`,
      ` FLD . ${(origin.fieldName || 'UNKNOWN').padEnd(20)}: FIELD`,
      ` COMP. ${(origin.company || 'UNKNOWN').padEnd(20)}: COMPANY`,
      ` STRT. ${depthCh.units.padEnd(6)} ${strt != null ? strt.toFixed(4) : '0'}: START DEPTH`,
      ` STOP. ${depthCh.units.padEnd(6)} ${stop != null ? stop.toFixed(4) : '0'}: STOP DEPTH`,
      ` STEP. ${depthCh.units.padEnd(6)} ${this._meta.spacing != null ? this._meta.spacing.toFixed(4) : '0'}: STEP`,
      ` NULL. -9999.25              : NULL VALUE`,
      ` DATE. ${now.padEnd(20)}: DATE`,
      '~CURVE ---------------------------------------------',
    ];

    for (const c of dataCols) {
      lines.push(` ${c.name.padEnd(6)}. ${(c.units || '').padEnd(10)}: ${c.longName || c.name}`);
    }

    lines.push('~A         ' + dataCols.map(c => c.name).join('  '));

    for (let i = 0; i < result.frameCount; i++) {
      lines.push(dataCols.map(c => {
        const v = result.data[c.name][i];
        return isNullVal(v) ? nullOut.toFixed(4).padStart(12) : v.toFixed(4).padStart(12);
      }).join(''));
    }
    return lines.join('\n');
  }
}

// ── LogicalFile class ────────────────────────────────────────────────────────

export class LogicalFile {
  /** @internal */
  constructor({ id, origin, origins, tools, objectSets, channels, frames, parameters, iflrMap }) {
    this.id         = id;
    this.origin     = origin || null;
    this.origins = origins;
    this.tools = tools;
    this.objectSets = objectSets;
    this._channels  = channels;  // Map<key, ChannelInfo>
    this._frameMeta = frames;    // Map<key, frameMeta>
    this._iflrMap   = iflrMap;   // Map<key, [{data, bodyOffset}]>
    this.parameters = parameters;

    // Build Frame objects
    this._frames = new Map();
    for (const [key, meta] of frames) {
      this._frames.set(key, new Frame(meta, this));
    }
  }

  /**
   * All channels keyed by 'origin/copy/name'.
   * @type {Map<string, ChannelInfo>}
   */
  get channels() { return this._channels; }

  /**
   * All frames keyed by 'origin/copy/name'.
   * @type {Map<string, Frame>}
   */
  get frames() { return this._frames; }

  /**
   * Find a Frame by channel name (case-insensitive).
   * @param {string} name
   * @returns {Frame|undefined}
   */
  getFrame(name) {
    const lower = name.toLowerCase();
    for (const f of this._frames.values()) {
      if (f.name.toLowerCase() === lower) return f;
    }
    // Also search by any part of the key
    for (const [k, f] of this._frames) {
      if (k.toLowerCase().endsWith('/' + lower)) return f;
    }
    return undefined;
  }

  /**
   * Find a Channel by name (case-insensitive).
   * @param {string} name
   * @returns {ChannelInfo|undefined}
   */
  getChannel(name) {
    const lower = name.toLowerCase();
    for (const ch of this._channels.values()) {
      if (ch.name.toLowerCase() === lower) return ch;
    }
    return undefined;
  }
}

// ── DLISFile class ───────────────────────────────────────────────────────────

export class DLISFile {
  /** @internal */
  constructor({ sul, logicalFiles, warnings }) {
    this.sul          = sul;
    this.logicalFiles = logicalFiles;
    this.warnings     = warnings;
  }

  /**
   * Parse a DLIS file from an ArrayBuffer (works in browser and Node.js).
   * @param {ArrayBuffer} buffer
   * @returns {DLISFile}
   */
  static fromBuffer(buffer, { inspectObjects = false } = {}) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const warnings = [];

    // 1. Storage Unit Label
    const sul = parseSUL(bytes);
    if (sul.version !== 'V1.00') warnings.push(`Unexpected DLIS version: ${sul.version}`);
    if (sul.structure !== 'RECORD') warnings.push(`Unexpected storage structure: ${sul.structure}`);

    // 2. Scan VRs → collect EFLRs + FDATA blocks
    const { eflrRecords, iflrMap } = scanRecords(bytes, warnings);

    // STRATA strict fork: keep each FILE-HEADER scope separate. Never merge
    // channel/frame identities across logical files and never reconcile by name.
    const logicalFiles=[];
    const groupIds=[...new Set(eflrRecords.map(r=>r.logicalIndex))];
    for(const group of groupIds){
      const channels=new Map(), frames=new Map(), parameters=[], origins=[], tools=[], objectSets=[], fileHeaders=[];
      for(const rec of eflrRecords.filter(r=>r.logicalIndex===group)){
        try{
          const eflr=parseEFLR(rec.data), st=eflr.type.toUpperCase();
          if (inspectObjects) objectSets.push({type: st, name: eflr.name, objects: eflr.objects});
          switch(st){
            case 'FILE-HEADER': processFileHeader(eflr,{fileHeaders});break;
            case 'ORIGIN': processOrigin(eflr,{origins});break;
            case 'TOOL':
              for (const obj of eflr.objects) if (obj.name) tools.push({
                key: obnameKey(obj.name), name: obj.name.name,
                genericName: getAttr(obj, 'GENERIC-NAME') || '',
                trademarkName: getAttr(obj, 'TRADEMARK-NAME') || '',
              });
              break;
            case 'CHANNEL': processChannels(eflr,channels);break;
            case 'FRAME': processFrames(eflr,frames);break;
            case 'PARAMETER': processParameters(eflr,parameters);break;
          }
        }catch(e){warnings.push('Logical file '+group+': metadados não decodificados: '+e.message);}
      }
      const localMap=new Map();
      for(const [key,blocks] of iflrMap) if(key.startsWith(group+'|')) localMap.set(key.slice(String(group).length+1),blocks);
      const origin=origins[0]||null;
      logicalFiles.push(new LogicalFile({id:fileHeaders[0]?.id||'',origin,origins,tools,objectSets,channels,frames,parameters,iflrMap:localMap}));
    }

    return new DLISFile({ sul, logicalFiles, warnings });
  }

  /**
   * Parse a DLIS file from a filesystem path (Node.js only).
   * @param {string} filePath
   * @returns {Promise<DLISFile>}
   */
  static async fromFile(filePath) {
    if (typeof process === 'undefined' || !process.versions?.node) {
      throw new Error('DLISFile.fromFile() is only available in Node.js');
    }
    const { readFile } = await import('fs/promises');
    const buf = await readFile(filePath);
    const ab  = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    return DLISFile.fromBuffer(ab);
  }

  /**
   * Shortcut to channels of the first logical file.
   * @type {Map<string, ChannelInfo>}
   */
  get channels() { return this.logicalFiles[0]?.channels ?? new Map(); }

  /**
   * Shortcut to frames of the first logical file.
   * @type {Map<string, Frame>}
   */
  get frames() { return this.logicalFiles[0]?.frames ?? new Map(); }

  /**
   * Shortcut to origin metadata of the first logical file.
   */
  get origin() { return this.logicalFiles[0]?.origin ?? null; }
}
