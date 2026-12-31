import { rasterUploadFormat } from "./raster-image";

export const marketingFlyerBucket = "hgo-marketing-flyers";
export const marketingUuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export async function marketingFlyerFormat(file: Blob) {
  const format = await rasterUploadFormat(file);
  return format?.extension === "webp" ? null : format;
}
