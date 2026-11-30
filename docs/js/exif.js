/* Minimal JPEG reader: EXIF capture time + pixel size, without decoding the image.
   Works in browser (window.Exif) and Node (module.exports) for tests. */
(function (root) {
  function parse(buf) {
    const dv = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer, buf.byteOffset || 0, buf.byteLength);
    const out = { width: null, height: null, dateTimeOriginal: null, dateTime: null, offsetTime: null, subSec: null };
    if (dv.byteLength < 4 || dv.getUint16(0) !== 0xffd8) return out; // not a JPEG
    let p = 2;
    while (p + 4 <= dv.byteLength) {
      if (dv.getUint8(p) !== 0xff) { p++; continue; }
      const marker = dv.getUint8(p + 1);
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { p += 2; continue; }
      if (marker === 0xd9 || marker === 0xda) break; // end / start of scan
      const len = dv.getUint16(p + 2);
      const seg = p + 4;
      if (marker === 0xe1 && seg + 6 <= dv.byteLength && dv.getUint32(seg) === 0x45786966) { // "Exif"
        try { readTiff(dv, seg + 6, Math.min(dv.byteLength, p + 2 + len), out); } catch (e) { /* ignore bad EXIF */ }
      }
      if ((marker >= 0xc0 && marker <= 0xcf) && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc && seg + 5 <= dv.byteLength) {
        out.height = dv.getUint16(seg + 1);
        out.width = dv.getUint16(seg + 3);
      }
      p += 2 + len;
    }
    return out;
  }
  function readTiff(dv, t, end, out) {
    const le = dv.getUint16(t) === 0x4949;
    const u16 = (o) => dv.getUint16(t + o, le), u32 = (o) => dv.getUint32(t + o, le);
    const str = (o, n) => { let s = ""; for (let i = 0; i < n && t + o + i < end; i++) { const c = dv.getUint8(t + o + i); if (!c) break; s += String.fromCharCode(c); } return s; };
    function ifd(off, cb) {
      if (!off || t + off + 2 > end) return;
      const n = u16(off);
      for (let i = 0; i < n; i++) {
        const e = off + 2 + i * 12;
        if (t + e + 12 > end) break;
        const tag = u16(e), type = u16(e + 2), count = u32(e + 4);
        const valOff = type === 2 && count > 4 ? u32(e + 8) : e + 8;
        cb(tag, type, count, valOff, e);
      }
    }
    let exifPtr = 0;
    ifd(u32(4), (tag, type, count, vo, e) => {
      if (tag === 0x8769) exifPtr = u32(e + 8);
      if (tag === 0x0132) out.dateTime = str(vo, count);
    });
    ifd(exifPtr, (tag, type, count, vo) => {
      if (tag === 0x9003) out.dateTimeOriginal = str(vo, count);
      if (tag === 0x9011) out.offsetTime = str(vo, count);
      if (tag === 0x9291) out.subSec = str(vo, count);
    });
  }
  /** EXIF "YYYY:MM:DD HH:MM:SS" (+offset "+HH:MM") -> epoch ms. Without offset it's read as device-local time. */
  function toMs(s, offset, subSec) {
    if (!s) return null;
    const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s.trim());
    if (!m || m[1] === "0000") return null;
    const frac = subSec && /^\d+$/.test(subSec) ? Number("0." + subSec) * 1000 : 0;
    if (offset && /^[+-]\d{2}:\d{2}$/.test(offset)) {
      return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${offset}`) + frac;
    }
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() + frac;
  }
  /** Read capture info from a File/Blob (only the first 512 KB is read). */
  async function fromFile(file) {
    const head = await file.slice(0, 524288).arrayBuffer();
    const r = parse(head);
    r.takenAt = toMs(r.dateTimeOriginal, r.offsetTime, r.subSec);
    r.source = r.takenAt != null ? "exif" : null;
    return r;
  }
  const Exif = { parse, toMs, fromFile };
  if (typeof module !== "undefined" && module.exports) module.exports = Exif; else root.Exif = Exif;
})(typeof self !== "undefined" ? self : this);
