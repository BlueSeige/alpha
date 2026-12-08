"use client";

import { addConnectedWalletAction, removeConnectedWalletAction } from "@/actions/wallets";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { NETWORKS, type NetworkCode } from "@/lib/wallets/networks";

export function AddWalletForm({ disabled }: { disabled: boolean }) {
  return (
    <ActionForm action={addConnectedWalletAction} submitLabel="Connect wallet" disabled={disabled} testId="add-wallet-form">
      <TextField label="Name" name="label" maxLength={40} placeholder="For example: My hardware wallet" autoComplete="off" required />
      <SelectField label="Network" name="network" defaultValue="ERC20" required>
        {(Object.keys(NETWORKS) as NetworkCode[]).map((code) => (
          <option key={code} value={code}>{NETWORKS[code].label}</option>
        ))}
      </SelectField>
      <TextField label="Public address" name="address" autoComplete="off" spellCheck={false} required />
    </ActionForm>
  );
}

export function RemoveWalletForm({ id }: { id: string }) {
  return (
    <ActionForm action={removeConnectedWalletAction} submitLabel="Remove" variant="secondary" confirm={{ message: "Remove this wallet?" }} className="w-28">
      <input type="hidden" name="id" value={id} />
    </ActionForm>
  );
}
