import { RC, RC_BY_NAME } from './constants.js';
import { BinaryReader } from './BinaryReader.js';

/**
 * Parse an assembled EFLR body (bytes after LRS headers have been stripped).
 *
 * Returns:
 *   { type: string, name: string, objects: Array<{name, attributes}>, template: Array }
 */
export function parseEFLR(data) {
  const r = data instanceof Uint8Array
    ? new BinaryReader(data)
    : new BinaryReader(data);

  // ── SET descriptor ────────────────────────────────────────────
  const sd      = r.u8();
  const hasType = !!(sd & 0x10); // bit 4
  const hasName = !!(sd & 0x08); // bit 3
  const setType = hasType ? r.ident() : '';
  const setName = hasName ? r.ident() : '';

  // ── Template ──────────────────────────────────────────────────
  const template = [];
  while (!r.eof()) {
    const pk   = r.peek();
    if (pk < 0) break;
    const role = (pk >> 5) & 0x07;
    if (role !== 1 && role !== 2) break; // not ATTRIB (1) or INVATR (2)

    const ad = r.u8();
    const attr = {
      invariant: role === 2, label: '', count: 1, repcode: RC.IDENT, units: '', value: null,
    };
    if (ad & 0x10) attr.label   = r.ident();
    if (ad & 0x08) attr.count   = r.uvari();
    if (ad & 0x04) attr.repcode = r.u8();
    if (ad & 0x02) attr.units   = r.ident();
    if (ad & 0x01) {
      attr.value = [];
      for (let i = 0; i < attr.count; i++) {
        attr.value.push(r.val(attr.repcode));
      }
    }
    template.push(attr);
  }

  // ── Objects ───────────────────────────────────────────────────
  const objects = [];
  while (!r.eof()) {
    const pk = r.peek();
    if (pk < 0) break;
    const role = (pk >> 5) & 0x07;
    if (role !== 3) break; // not OBJECT

    r.u8(); // consume OBJECT descriptor byte (always 0x70 per spec)
    const objName = r.obname(); // OBNAME always follows OBJECT

    // Start with deep copy of template defaults
    const attrs = template.map(t => ({
      label:   t.label,
      count:   t.count,
      repcode: t.repcode,
      units:   t.units,
      value:   t.value ? [...t.value] : null,
    }));

    let ai = 0;
    while (!r.eof() && ai < template.length) {
      if (template[ai].invariant) { ai++; continue; }
      const pk2  = r.peek();
      if (pk2 < 0) break;
      const role2 = (pk2 >> 5) & 0x07;
      if (role2 === 3 || role2 >= 5) break; // next OBJECT or new SET

      const ad2 = r.u8();

      if (role2 === 0) {
        // ABSATR explicitly removes the attribute; it must not inherit defaults.
        attrs[ai] = { ...attrs[ai], value: null, count: 0 };
        ai++; continue;
      }

      // ATTRIB override
      const at = { ...attrs[ai] };
      if (ad2 & 0x10) at.label   = r.ident();
      if (ad2 & 0x08) at.count   = r.uvari();
      if (ad2 & 0x04) at.repcode = r.u8();
      if (ad2 & 0x02) at.units   = r.ident();
      if (ad2 & 0x01) {
        at.value = [];
        for (let i = 0; i < at.count; i++) {
          at.value.push(r.val(at.repcode));
        }
      }
      attrs[ai] = at;
      ai++;
    }

    objects.push({ name: objName, attributes: attrs });
  }

  return { type: setType, name: setName, objects, template };
}

/**
 * Get a single attribute value from a parsed EFLR object.
 * Returns the value directly for count=1, or an array for count>1.
 * Returns null if attribute is absent.
 */
export function getAttr(obj, label) {
  const a = obj.attributes.find(a => a.label === label);
  if (!a || !a.value || a.value.length === 0) return null;
  return a.value.length === 1 ? a.value[0] : a.value;
}

/**
 * Normalize representation code: accepts numeric code or name string.
 * @param {number|string} rc
 * @returns {number}
 */
export function normalizeRC(rc) {
  if (typeof rc === 'number') return rc;
  if (typeof rc === 'string') {
    const code = RC_BY_NAME[rc.trim().toUpperCase()];
    if (code != null) return code;
  }
  return null; // Unknown encodings must never be guessed.
}
