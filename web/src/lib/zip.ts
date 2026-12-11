/** A minimal ZIP writer: files are stored, not compressed (PNG already is), so it is a few headers
 * and a CRC. Enough for a handful of images; no ZIP64, so a total under 4 GB. */

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 (the zip/PNG polynomial) of the bytes. */
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = (TABLE[(c ^ (data[i] as number)) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

/** DOS time and date words for a Date (2-second resolution, years from 1980). */
function dosStamp(d: Date): { time: number; date: number } {
  const year = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** The bytes of a store-only zip holding `entries`, in order. Names are written as UTF-8. */
export function zipBytes(entries: ZipEntry[], when: Date = new Date()): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const { time, date } = dosStamp(when);
  const names = entries.map((e) => enc.encode(e.name));
  const local = entries.reduce((n, e, i) => n + 30 + (names[i] as Uint8Array).length + e.data.length, 0);
  const central = entries.reduce((n, _, i) => n + 46 + (names[i] as Uint8Array).length, 0);
  const out = new Uint8Array(new ArrayBuffer(local + central + 22));
  const v = new DataView(out.buffer);
  let p = 0;
  const offsets: number[] = [];
  const crcs: number[] = [];
  entries.forEach((e, i) => {
    const name = names[i] as Uint8Array;
    const crc = crc32(e.data);
    crcs.push(crc);
    offsets.push(p);
    v.setUint32(p, 0x04034b50, true); // local file header
    v.setUint16(p + 4, 20, true); // version needed
    v.setUint16(p + 6, 0x0800, true); // flags: UTF-8 names
    v.setUint16(p + 8, 0, true); // method: stored
    v.setUint16(p + 10, time, true);
    v.setUint16(p + 12, date, true);
    v.setUint32(p + 14, crc, true);
    v.setUint32(p + 18, e.data.length, true);
    v.setUint32(p + 22, e.data.length, true);
    v.setUint16(p + 26, name.length, true);
    v.setUint16(p + 28, 0, true); // no extra field
    out.set(name, p + 30);
    out.set(e.data, p + 30 + name.length);
    p += 30 + name.length + e.data.length;
  });
  const centralStart = p;
  entries.forEach((e, i) => {
    const name = names[i] as Uint8Array;
    v.setUint32(p, 0x02014b50, true); // central directory header
    v.setUint16(p + 4, 20, true); // version made by
    v.setUint16(p + 6, 20, true); // version needed
    v.setUint16(p + 8, 0x0800, true);
    v.setUint16(p + 10, 0, true);
    v.setUint16(p + 12, time, true);
    v.setUint16(p + 14, date, true);
    v.setUint32(p + 16, crcs[i] as number, true);
    v.setUint32(p + 20, e.data.length, true);
    v.setUint32(p + 24, e.data.length, true);
    v.setUint16(p + 28, name.length, true);
    // extra, comment, disk, internal and external attributes stay zero
    v.setUint32(p + 42, offsets[i] as number, true);
    out.set(name, p + 46);
    p += 46 + name.length;
  });
  v.setUint32(p, 0x06054b50, true); // end of central directory
  v.setUint16(p + 8, entries.length, true);
  v.setUint16(p + 10, entries.length, true);
  v.setUint32(p + 12, p - centralStart, true);
  v.setUint32(p + 16, centralStart, true);
  return out;
}

/** The zip as a downloadable Blob. */
export function makeZip(entries: ZipEntry[], when?: Date): Blob {
  return new Blob([zipBytes(entries, when)], { type: "application/zip" });
}
