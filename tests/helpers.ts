import { deflateSync } from "node:zlib";

/** PNG RVB 8 bits sans dépendance (fond factice pour les tests PDF). `noise` simule une photo. */
export function makePng(width: number, height: number, noise = false): Uint8Array {
  const rowLen = width * 3 + 1;
  const raw = Buffer.alloc(rowLen * height);
  let seed = 12345;
  for (let y = 0; y < height; y++) {
    raw[y * rowLen] = 0; // filtre « None »
    for (let x = 0; x < width; x++) {
      const i = y * rowLen + 1 + x * 3;
      let n = 0;
      if (noise) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        n = (seed >> 16) & 31;
      }
      raw[i] = (40 + (x * 120) / width + n) & 255;
      raw[i + 1] = (20 + (y * 80) / height + n) & 255;
      raw[i + 2] = (90 + n) & 255;
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // profondeur
  ihdr[9] = 2; // RVB
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", ihdr),
      chunk("IDAT", deflateSync(raw)),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
}

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return c ^ -1;
}
