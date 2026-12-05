import { Buffer } from "node:buffer";

interface ImageInfo {
  mediaType: "image/jpeg" | "image/png";
  width: number;
  height: number;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_FRAME_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function exifSwapsAxes(app1: Buffer): boolean {
  if (app1.length < 14 || app1.toString("ascii", 0, 6) !== "Exif\0\0") return false;
  const order = app1.toString("ascii", 6, 8);
  if (order !== "II" && order !== "MM") return false;
  const littleEndian = order === "II";
  const uint16 = (offset: number) => littleEndian ? app1.readUInt16LE(offset) : app1.readUInt16BE(offset);
  const uint32 = (offset: number) => littleEndian ? app1.readUInt32LE(offset) : app1.readUInt32BE(offset);
  if (uint16(8) !== 42) return false;
  const firstIfd = 6 + uint32(10);
  if (firstIfd < 14 || firstIfd + 2 > app1.length) return false;
  const count = uint16(firstIfd);
  for (let i = 0; i < count; i++) {
    const entry = firstIfd + 2 + i * 12;
    if (entry + 12 > app1.length) return false;
    if (uint16(entry) === 0x0112 && uint16(entry + 2) === 3 && uint32(entry + 4) === 1) {
      const orientation = uint16(entry + 8);
      return orientation >= 5 && orientation <= 8;
    }
  }
  return false;
}

export function bookletImageInfo(bytes: Buffer): ImageInfo | null {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(PNG_SIGNATURE) && bytes.toString("ascii", 12, 16) === "IHDR") {
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    return width && height ? { mediaType: "image/png", width, height } : null;
  }

  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  let swapsAxes = false;
  let width = 0;
  let height = 0;
  while (offset + 4 <= bytes.length && bytes[offset++] === 0xff) {
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === undefined || marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break;
    const length = bytes.readUInt16BE(offset);
    const end = offset + length;
    if (length < 2 || end > bytes.length) return null;
    if (marker === 0xe1) swapsAxes ||= exifSwapsAxes(bytes.subarray(offset + 2, end));
    if (JPEG_FRAME_MARKERS.has(marker) && length >= 7) {
      height = bytes.readUInt16BE(offset + 3);
      width = bytes.readUInt16BE(offset + 5);
    }
    offset = end;
  }
  if (!width || !height) return null;
  return {
    mediaType: "image/jpeg",
    width: swapsAxes ? height : width,
    height: swapsAxes ? width : height,
  };
}
