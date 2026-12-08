"use client";

import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { UploadedImage } from "@/components/earn/uploaded-image";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/form-error";
import { EARN_IMAGE_MAX_BYTES, EARN_IMAGE_MAX_EDGE, EARN_IMAGE_SIZE, EARN_IMAGE_TYPES } from "@/lib/earn/art";
import { cn } from "@/lib/utils";
import { downscaleEarnImage } from "./earn-image-downscale";

const ACCEPT = EARN_IMAGE_TYPES.join(",");

/**
 * "Upload your own image" for an expert (square portrait) or a project (16:9 cover). The picture is shrunk in the browser, shown at once,
 * and sent with the rest of the form (field `image`); it wins over the built-in artwork. Remove sends `removeImage=1`, so the artwork shows again.
 */
export function EarnImageField({ kind, imageId }: { kind: "COPY" | "REAL_ESTATE"; imageId?: string | null }) {
  const round = kind === "COPY";
  const inputRef = useRef<HTMLInputElement>(null);
  const latest = useRef(0);
  const [preview, setPreview] = useState<{ url: string; name: string; size: number } | null>(null);
  const [removed, setRemoved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [problem, setProblem] = useState("");

  const clearPreview = useCallback(() => setPreview((current) => {
    if (current) URL.revokeObjectURL(current.url);
    return null;
  }), []);

  // The form resets after a product was added: start the field afresh too.
  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return;
    const onReset = () => {
      latest.current++;
      clearPreview();
      setRemoved(false);
      setProblem("");
      setBusy(false);
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [clearPreview]);

  async function choose(original: File | undefined) {
    const input = inputRef.current;
    if (!input || !original) return;
    const ticket = ++latest.current;
    setProblem("");
    if (!EARN_IMAGE_TYPES.some((type) => type === original.type)) {
      input.value = "";
      setProblem("Choose a PNG, JPEG or WebP picture.");
      return;
    }
    setBusy(true);
    try {
      const file = await downscaleEarnImage(original, EARN_IMAGE_MAX_EDGE[kind]);
      if (ticket !== latest.current) return;
      if (file.size > EARN_IMAGE_MAX_BYTES) {
        input.value = "";
        setProblem("That picture is still too large after shrinking it (maximum 1.5 MB). Try a simpler picture.");
        return;
      }
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
      clearPreview();
      setPreview({ url: URL.createObjectURL(file), name: file.name, size: file.size });
      setRemoved(false);
    } catch {
      if (ticket !== latest.current) return;
      input.value = "";
      setProblem("That file could not be read as a picture. Choose another one.");
    } finally {
      if (ticket === latest.current) setBusy(false);
    }
  }

  function remove() {
    latest.current++;
    if (inputRef.current) inputRef.current.value = "";
    clearPreview();
    setProblem("");
    setBusy(false);
    setRemoved(true);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void choose(event.dataTransfer.files[0]);
  }

  const showCurrent = Boolean(imageId) && !removed && !preview;
  const hasPicture = Boolean(preview) || showCurrent;
  const box = round ? "size-20 rounded-full" : "aspect-video w-36 rounded-lg";
  const size = EARN_IMAGE_SIZE[kind];
  return (
    <div
      data-testid="earn-image-field"
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={cn("space-y-2 rounded-xl border border-dashed border-border p-3", dragging && "border-primary bg-primary/5")}
    >
      <p className="text-sm font-medium">Upload your own image</p>
      <div className="flex flex-wrap items-center gap-3">
        <div className={cn("relative flex shrink-0 items-center justify-center overflow-hidden bg-secondary text-muted-foreground", box)} data-testid="earn-image-preview">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview.url} alt="Preview of the picture you chose" width={size.width} height={size.height} className="size-full object-cover" />
          ) : showCurrent && imageId ? (
            <UploadedImage key={imageId} id={imageId} alt="The current picture" {...size} fallback={<ImagePlus aria-hidden className="size-5" />} />
          ) : (
            <ImagePlus aria-hidden className="size-5" />
          )}
          {busy && <span className="absolute inset-0 flex items-center justify-center bg-background/60"><Loader2 aria-hidden className="size-5 animate-spin" /></span>}
        </div>
        <div className="space-y-1.5">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" className="h-10" onClick={() => inputRef.current?.click()} disabled={busy}>
              <ImagePlus aria-hidden /> {hasPicture ? "Replace image" : "Choose an image"}
            </Button>
            {hasPicture && (
              <Button type="button" variant="ghost" className="h-10" onClick={remove} data-testid="earn-image-remove">
                <Trash2 aria-hidden /> Remove
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {preview
              ? `${preview.name} (${Math.max(1, Math.round(preview.size / 1024))} KB), saved when you press the button below.`
              : removed
                ? "The image is removed when you save. The artwork below shows instead."
                : round ? "A square portrait. Drag a file here or choose one; PNG, JPEG or WebP, shrunk to 600 px." : "A 16:9 cover. Drag a file here or choose one; PNG, JPEG or WebP, shrunk to 1200 px."}
          </p>
        </div>
      </div>
      <input ref={inputRef} type="file" name="image" accept={ACCEPT} aria-label="Upload your own image" className="sr-only" onChange={(event) => void choose(event.target.files?.[0])} />
      <input type="hidden" name="removeImage" value={removed && !preview ? "1" : ""} />
      {problem && <FieldError>{problem}</FieldError>}
      <p className="text-xs text-muted-foreground">When an image is uploaded it is shown instead of the artwork. If it cannot load, the artwork shows.</p>
    </div>
  );
}
