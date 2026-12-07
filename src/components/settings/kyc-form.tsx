"use client";

import { Upload } from "lucide-react";
import { useState } from "react";
import { submitKycAction } from "@/actions/kyc";
import { SelectField } from "@/components/auth/select-field";
import { ActionForm } from "@/components/manage/action-form";
import { KYC_DOC_LABEL, KYC_DOC_TYPES, KYC_SIDE_LABEL, isKycDocType, requiredSides, type KycDocTypeValue, type KycSideValue } from "@/lib/kyc/labels";
import { checkProofClientSide, MAX_PROOF_BYTES } from "@/lib/transfers/labels";

const FIELD: Record<KycSideValue, string> = { FRONT: "front", BACK: "back", SELFIE: "selfie" };

function FileSlot({ side, onPick }: { side: KycSideValue; onPick: (side: KycSideValue, size: number) => void }) {
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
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
          onChange={(event) => {
            const input = event.target;
            const file = input.files?.[0];
            const message = file ? checkProofClientSide(file) : null;
            if (message) input.value = "";
            setProblem(message ?? "");
            setName(file && !message ? file.name : "");
            onPick(side, file && !message ? file.size : 0);
          }}
        />
      </label>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

export function KycForm() {
  const [docType, setDocType] = useState<KycDocTypeValue>("PASSPORT");
  const [sizes, setSizes] = useState<Partial<Record<KycSideValue, number>>>({});
  const total = Object.values(sizes).reduce((sum, n) => sum + (n ?? 0), 0);
  const tooBig = total > MAX_PROOF_BYTES;
  return (
    <ActionForm action={submitKycAction} submitLabel="Submit for review" disabled={tooBig} testId="kyc-form" onSuccess={() => setSizes({})}>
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
          <FileSlot key={side} side={side} onPick={(s, size) => setSizes((prev) => ({ ...prev, [s]: size }))} />
        ))}
      </div>
      {tooBig ? (
        <p role="alert" className="text-sm text-destructive">
          The files are too large together. Keep the total under 4 MB.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">PNG, JPEG, WebP or PDF. All files together up to 4 MB. Make sure every detail is readable.</p>
      )}
    </ActionForm>
  );
}
