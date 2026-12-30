export const supportScreenshotBucket = "support-screenshots";
export const supportScreenshotMaxBytes = 5 * 1024 * 1024;
export const supportScreenshotAccept = ".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp";

export async function supportScreenshotFormat(file: Blob) {
  if (file.size < 12 || file.size > supportScreenshotMaxBytes) return null;

  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => header[index] === byte)) {
    return { extension: "png", contentType: "image/png" };
  }
  if (header[0] === 255 && header[1] === 216 && header[2] === 255) {
    return { extension: "jpg", contentType: "image/jpeg" };
  }
  const signature = new TextDecoder().decode(header);
  if (signature.startsWith("RIFF") && signature.slice(-4) === "WEBP") {
    return { extension: "webp", contentType: "image/webp" };
  }
  return null;
}
