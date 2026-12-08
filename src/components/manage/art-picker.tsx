import { ArtPreview } from "@/components/earn/art";
import { EarnImageField } from "@/components/manage/earn-image-field";
import { ART_LABEL, artKeysFor } from "@/lib/earn/art";

/**
 * The picture of an expert or a project: upload your own (it wins), or pick one of the artwork drawn for the platform (the fallback).
 * "Automatic" picks artwork from the product's id.
 */
export function ArtPicker({ kind, value, imageId }: { kind: "COPY" | "REAL_ESTATE"; value?: string | null; imageId?: string | null }) {
  const current = value ?? "";
  const options = ["", ...artKeysFor(kind)];
  const round = kind === "COPY";
  return (
    <fieldset className="space-y-2" data-testid="art-picker">
      <legend className="text-sm font-medium">{round ? "Portrait" : "Cover picture"}</legend>
      <EarnImageField key={imageId ?? "none"} kind={kind} imageId={imageId} />
      <p className="text-xs text-muted-foreground">Or use one of our illustrations{imageId ? " (shown only if you remove your image)" : ""}:</p>
      <div className="flex flex-wrap gap-2">
        {options.map((key) => (
          <label key={key || "auto"} className="cursor-pointer">
            <input type="radio" name="imageKey" value={key} defaultChecked={current === key} className="peer sr-only" />
            <span className="flex flex-col items-center gap-1 rounded-xl border border-border p-1.5 text-xs text-muted-foreground peer-checked:border-primary peer-checked:text-foreground peer-checked:ring-2 peer-checked:ring-primary/60 peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
              {key ? <ArtPreview kind={kind} artKey={key} className={round ? "size-12" : "h-12 w-20 rounded-md"} /> : <span aria-hidden className={round ? "flex size-12 items-center justify-center rounded-full bg-secondary" : "flex h-12 w-20 items-center justify-center rounded-md bg-secondary"}>Auto</span>}
              <span>{key ? ART_LABEL[key as keyof typeof ART_LABEL] : "Automatic"}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
