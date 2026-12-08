// Thin browser-only canvas wrapper. The sizing math is unit tested in src/lib/kyc/resize.test.ts; this part cannot run in node.
import { downscaledName, fitWithin, isDownscalable, JPEG_QUALITY } from "@/lib/kyc/resize";

/**
 * Re-encodes a photo as a JPEG with its long side at most 1600 px. PDFs and files the browser cannot decode are returned unchanged,
 * and so is the original when re-encoding would not make it smaller, so the caller can always use the result.
 */
export async function downscaleImage(file: File): Promise<File> {
  if (!isDownscalable(file.type)) return file;
  try {
    // imageOrientation applies the EXIF rotation, so a portrait phone photo is not saved sideways.
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const { width, height } = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    // JPEG has no alpha: paint white first so a transparent PNG does not turn black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], downscaledName(file.name), { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    return file;
  }
}
