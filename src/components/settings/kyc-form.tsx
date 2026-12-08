"use client";

import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { submitKycAction } from "@/actions/kyc";
import { SelectField } from "@/components/auth/select-field";
import { ActionForm } from "@/components/manage/action-form";
import { FieldError } from "@/components/ui/form-error";
import { KYC_DOC_LABEL, KYC_DOC_TYPES, KYC_SIDE_LABEL, isKycDocType, requiredSides, type KycDocTypeValue, type KycSideValue } from "@/lib/kyc/labels";
import { checkProofClientSide, MAX_PROOF_BYTES } from "@/lib/transfers/labels";
import { downscaleImage } from "./downscale-image";

const FIELD: Record<KycSideValue, string> = { FRONT: "front", BACK: "back", SELFIE: "selfie" };

function FileSlot({ side, onPick, onBusy }: { side: KycSideValue; onPick: (side: KycSideValue, size: number) => void; onBusy: (side: KycSideValue, busy: boolean) => void }) {
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
  // Only the latest pick may update the slot, if the user chooses again while a photo is still being shrunk.
  const latest = useRef(0);

  // Photos are shrunk in the browser first (max 1600 px, JPEG), so three phone-camera shots fit the 4 MB request limit.
  async function pick(input: HTMLInputElement) {
    const ticket = ++latest.current;
    const original = input.files?.[0];
    if (!original) {
      setProblem("");
      setName("");
      onPick(side, 0);
      return;
    }
    onBusy(side, true);
    onPick(side, 0);
    const file = await downscaleImage(original);
    if (ticket !== latest.current) return;
    if (file !== original) {
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
    }
    const message = checkProofClientSide(file);
    if (message) input.value = "";
    setProblem(message ?? "");
    setName(!message ? file.name : "");
    onPick(side, !message ? file.size : 0);
    onBusy(side, false);
  }

  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">{KYC_SIDE_LABEL[side]}</p>
      <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-secondary/60 p-4 text-sm font-medium text-primary focus-within:ring-3 focus-within:ring-ring/50">
        <Upload className="size-4 shrink-0" />
        <span className="min-w-0 truncate">{name || "Click here to upload"}</span>
        <input
          type="file"
          name={FIELD[side]}
          accept="image/png,image/jpeg,image/webp,application/pdf"
          aria-label={KYC_SIDE_LABEL[side]}
          className="sr-only"
          onChange={(event) => void pick(event.target)}
        />
      </label>
      {problem && <FieldError>{problem}</FieldError>}
    </div>
  );
}

export function KycForm() {
  const [docType, setDocType] = useState<KycDocTypeValue>("PASSPORT");
  const [sizes, setSizes] = useState<Partial<Record<KycSideValue, number>>>({});
  const [busy, setBusy] = useState<Partial<Record<KycSideValue, boolean>>>({});
  const working = Object.values(busy).some(Boolean);
  const total = Object.values(sizes).reduce((sum, n) => sum + (n ?? 0), 0);
  const tooBig = total > MAX_PROOF_BYTES;
  return (
    <ActionForm action={submitKycAction} submitLabel="Submit for review" disabled={tooBig || working} testId="kyc-form" onSuccess={() => setSizes({})} toast={{ title: "Documents submitted" }} celebrate={{ title: "Documents submitted", description: "We will notify you when they have been reviewed." }}>
      <SelectField
        label="Document type"
        name="docType"
        value={docType}
        onChange={(event) => isKycDocType(event.target.value) && setDocType(event.target.value)}
      >
        {KYC_DOC_TYPES.map((type) => (
          <option key={type} value={type}>
            {KYC_DOC_LABEL[type]}
          </option>
        ))}
      </SelectField>
      {/* Keyed by type so a changed document type starts with empty pickers. */}
      <div key={docType} className="space-y-4">
        {requiredSides(docType).map((side) => (
          <FileSlot
            key={side}
            side={side}
            onPick={(s, size) => setSizes((prev) => ({ ...prev, [s]: size }))}
            onBusy={(s, isBusy) => setBusy((prev) => ({ ...prev, [s]: isBusy }))}
          />
        ))}
      </div>
      {tooBig ? (
        <FieldError>The files are too large together. Keep the total under 4 MB.</FieldError>
      ) : (
        <p className="text-xs text-muted-foreground">PNG, JPEG, WebP or PDF. All files together up to 4 MB. Photos are shrunk automatically before upload. Make sure every detail is readable.</p>
      )}
    </ActionForm>
  );
}
