import { ArtPreview } from "@/components/earn/art";
import { ART_LABEL, artKeysFor } from "@/lib/earn/art";

/** Pick the picture of an expert or a project from the artwork drawn for the platform. "Automatic" picks one from the product's id. */
export function ArtPicker({ kind, value }: { kind: "COPY" | "REAL_ESTATE"; value?: string | null }) {
  const current = value ?? "";
  const options = ["", ...artKeysFor(kind)];
  const round = kind === "COPY";
  return (
    <fieldset className="space-y-2" data-testid="art-picker">
      <legend className="text-sm font-medium">{round ? "Portrait" : "Cover picture"}</legend>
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
