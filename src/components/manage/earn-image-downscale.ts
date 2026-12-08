// Thin browser-only canvas wrapper (the sizing math is shared with the KYC form and unit tested in src/lib/kyc/resize.test.ts).
import { EARN_IMAGE_MAX_BYTES } from "@/lib/earn/art";
import { fitWithin } from "@/lib/kyc/resize";

const QUALITY = 0.85;

const withExtension = (name: string, extension: string) => `${name.replace(/\.[a-z0-9]+$/i, "") || "picture"}.${extension}`;

/**
 * Shrinks a picture so its long side is at most `maxEdge` px and it is well under the upload limit: WebP (keeps transparency) where the
 * browser can write it, otherwise JPEG on white. A picture that is already small enough is returned untouched. Throws when the browser
 * cannot read the file.
 */
export async function downscaleEarnImage(file: File, maxEdge: number): Promise<File> {
  // imageOrientation applies the EXIF rotation, so a portrait phone photo is not saved sideways.
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const { width, height, scaled } = fitWithin(bitmap.width, bitmap.height, maxEdge);
    if (!scaled && file.size <= EARN_IMAGE_MAX_BYTES) return file;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No canvas");
    context.drawImage(bitmap, 0, 0, width, height);
    let blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", QUALITY));
    if (blob?.type !== "image/webp") {
      // This browser cannot write WebP: JPEG has no alpha, so paint white under the picture first.
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
      blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
    }
    if (!blob) throw new Error("Could not encode");
    if (!scaled && blob.size >= file.size) return file;
    return new File([blob], withExtension(file.name, blob.type === "image/webp" ? "webp" : "jpg"), { type: blob.type, lastModified: Date.now() });
  } finally {
    bitmap.close();
  }
}
