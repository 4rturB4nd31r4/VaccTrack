import { createHash } from "node:crypto";

// Pin the supplied fictional JPEGs by content. An upload filename or an attestation alone is
// insufficient for external OCR. Keep this list in sync when updating the frozen pack.
const BUNDLED_IMAGE_HASHES = new Set([
  "bff7c5911dc3669bb97bb9ac60fb829175bdf622557a653f4912aaef50003f44", // B1_Meier_p1-2.jpg
  "7209a1e663052218e092b3c6bc272bb3e139f88b92bb534c584571cce4e8d83f", // B1_Meier_p3-4.jpg
  "d1f5f8ba78bec897d1fea85ccfc214a68568e8a529bf007f5af7ea18530fe7dc", // B1_Meier_p5-6.jpg
  "be0ffd7956f7c55e858c30ec30c54164cdf1c6074f04b71ee724cf3fa4732ac5", // B2_Rochat_p1-2.jpg
  "c85a94bb288ee210ac6afbf3c53a851ef0bbee9482a66c8fadc04bd810daf3a6", // B2_Rochat_p3-4.jpg
  "e4fdd846a3c65ef53a869a1a91a0a01276bee8f127280522345dfc22e1358c6b", // B3_Zbinden_p1-2.jpg
  "1346084c5050411173af06582268e4679cbac973d8240f199d576f82a4832021", // B3_Zbinden_p3-4.jpg
  "761f90e6fe18886f012c78734223b031cac00199765d8943272cf034d082217e", // B3_Zbinden_p5-6.jpg
  "5a64e52a5428f37cee75fba98f4b8fa56d27c6c0f1641141b1f3b91e6b6d34c2", // B4_Furrer_p1-2.jpg
  "552fa67128720a356446deadd198b22e641d8c045ab6b3ff4f1f62b8e177df09", // B4_Furrer_p3-4.jpg
  "5f36a361fb99d33ba105ae95962e6115dd733af03c25943f343c531f5355fbca", // B5_Morand_p1-2.jpg
  "590502c9712bace0e8dcd471c4baa26a9d29e58e270fe72c4e3acfaf4a6825f8", // B5_Morand_p3-4.jpg
]);

export function isBundledBookletImage(bytes: Uint8Array): boolean {
  return BUNDLED_IMAGE_HASHES.has(createHash("sha256").update(bytes).digest("hex"));
}
