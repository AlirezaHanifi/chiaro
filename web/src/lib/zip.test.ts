import { describe, expect, it } from "vitest";
import { crc32, zipBytes } from "./zip";

const bytes = (s: string) => new TextEncoder().encode(s);

describe("zip writer", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(bytes("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it("writes local headers, a central directory and a closing record", () => {
    const z = zipBytes([
      { name: "01-palette-post.png", data: bytes("hello") },
      { name: "02-frames-post.png", data: bytes("123456789") },
    ]);
    const v = new DataView(z.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint16(8, true)).toBe(0); // stored
    expect(v.getUint32(14, true)).toBe(crc32(bytes("hello")));
    expect(v.getUint32(18, true)).toBe(5);
    expect(new TextDecoder().decode(z.slice(30, 30 + 19))).toBe("01-palette-post.png");
    const end = z.length - 22;
    expect(v.getUint32(end, true)).toBe(0x06054b50);
    expect(v.getUint16(end + 8, true)).toBe(2);
    expect(v.getUint16(end + 10, true)).toBe(2);
    const cdOffset = v.getUint32(end + 16, true);
    expect(v.getUint32(cdOffset, true)).toBe(0x02014b50);
    expect(v.getUint32(end + 12, true)).toBe(end - cdOffset);
    // The second central entry points at the second local header and carries its CRC.
    const second = cdOffset + 46 + "01-palette-post.png".length;
    expect(v.getUint32(second, true)).toBe(0x02014b50);
    expect(v.getUint32(second + 16, true)).toBe(0xcbf43926);
    expect(v.getUint32(v.getUint32(second + 42, true), true)).toBe(0x04034b50);
  });

  it("makes a valid empty archive", () => {
    const z = zipBytes([]);
    expect(z.length).toBe(22);
    expect(new DataView(z.buffer).getUint32(0, true)).toBe(0x06054b50);
  });
});
