"use client";

import { useState } from "react";
import { requestWithdrawalAction } from "@/actions/transfers";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { TextareaField } from "@/components/manage/textarea-field";
import { DialogTop } from "@/components/transfers/dialog-top";
import { ExampleDetailsNotice } from "@/components/transfers/example-details-notice";
import { Button } from "@/components/ui/button";
import { SuccessPanel } from "@/components/ui/success-check";
import { Dialog, DialogClose, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { formatUsd } from "@/lib/admin/format";
import { BANK_DETAILS_MIN } from "@/lib/transfers/labels";
import type { WithdrawAsset } from "@/lib/transfers/queries";
import { cn } from "@/lib/utils";

type Method = "CRYPTO" | "BANK";
type Step = "method" | "form" | "done";
export type WithdrawStart = { symbol: string; kind: "CRYPTO" | "FIAT" };

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  assets: WithdrawAsset[];
  start?: WithdrawStart | null;
  /** Simulation mode: the payout details are examples, and the dialog says so. */
  simulation: boolean;
};

export function WithdrawDialog({ open, onOpenChange, assets, start, simulation }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="withdraw-dialog">
        <WithdrawFlow assets={assets} start={start ?? null} simulation={simulation} />
      </DialogContent>
    </Dialog>
  );
}

const onlyNetwork = (asset: WithdrawAsset | undefined): string => (asset && asset.networks.length === 1 ? asset.networks[0].code : "");

/** A plain positive decimal. Rejects "", "abc", "1e5", "Infinity" and "-1", which Number() would otherwise let through or turn into NaN. */
const AMOUNT = /^\d+(\.\d+)?$/;
const positiveAmount = (raw: string): number => {
  const text = raw.trim();
  if (!AMOUNT.test(text)) return 0;
  const parsed = Number(text);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

function WithdrawFlow({ assets, start, simulation }: { assets: WithdrawAsset[]; start: WithdrawStart | null; simulation: boolean }) {
  const crypto = assets.filter((a) => a.kind === "CRYPTO");
  const fiat = assets.filter((a) => a.kind === "FIAT");
  const startMethod: Method | null = start ? (start.kind === "FIAT" ? "BANK" : "CRYPTO") : null;
  const startAsset = start ? assets.find((a) => a.symbol === start.symbol && a.kind === start.kind) : undefined;

  const [step, setStep] = useState<Step>(startMethod ? "form" : "method");
  const [method, setMethod] = useState<Method>(startMethod ?? "CRYPTO");
  const [symbol, setSymbol] = useState(startAsset?.symbol ?? (startMethod === "BANK" ? (fiat.find((a) => a.symbol === "USD") ?? fiat[0])?.symbol ?? "" : ""));
  const [network, setNetwork] = useState(() => onlyNetwork(startAsset));
  const [address, setAddress] = useState("");
  const [bankDetails, setBankDetails] = useState("");
  const [amount, setAmount] = useState("");
  const [code, setCode] = useState("");
  const [doneMessage, setDoneMessage] = useState("");

  const asset = assets.find((a) => a.symbol === symbol);
  const units = positiveAmount(amount);
  const total = asset ? units * Number(asset.priceUsd) : 0;
  const value = Number.isFinite(total) ? total : 0;

  if (step === "done") {
    return (
      <>
        <DialogTop title="Withdrawal requested" />
        <DialogDescription>An administrator will review your request.</DialogDescription>
        <SuccessPanel title="Sent for review" description={doneMessage} className="mt-2" />
        <DialogClose asChild><Button className="mt-6 h-11 w-full">Done</Button></DialogClose>
      </>
    );
  }

  if (step === "method") {
    return (
      <>
        <DialogTop title="Select withdrawal method" />
        <DialogDescription>To make a withdrawal, choose your preferred method, and click on the continue button.</DialogDescription>
        <fieldset className="mt-4 space-y-2">
          <legend className="mb-2 text-xs font-medium text-muted-foreground">Available methods</legend>
          {([["CRYPTO", "Crypto"], ["BANK", "Bank Transfer"]] as const).map(([m, label]) => (
            <button
              key={m}
              type="button"
              aria-pressed={method === m}
              onClick={() => { setMethod(m); setSymbol(m === "BANK" ? ((fiat.find((a) => a.symbol === "USD") ?? fiat[0])?.symbol ?? "") : ""); setNetwork(""); }}
              className={cn("h-12 w-full rounded-xl border px-4 text-left text-sm", method === m ? "border-primary bg-secondary font-medium" : "border-transparent bg-secondary/50 text-muted-foreground")}
            >
              {label}
            </button>
          ))}
        </fieldset>
        <Button className="mt-6 h-11 w-full" onClick={() => setStep("form")}>Continue</Button>
      </>
    );
  }

  const ready =
    units > 0 &&
    code.trim() !== "" &&
    (method === "CRYPTO" ? symbol !== "" && network !== "" && address.trim() !== "" : symbol !== "" && bankDetails.trim().length >= BANK_DETAILS_MIN);
  const available = `${asset?.available ?? "0"} ${symbol}`.trim();

  return (
    <>
      <DialogTop title={method === "CRYPTO" ? "Crypto withdrawal" : "Bank withdrawal"} onBack={() => setStep("method")} />
      <DialogDescription>
        {method === "CRYPTO"
          ? "Select your token, enter your address, amount and withdrawal code, and click the button below."
          : "Enter your bank details, amount and withdrawal code, and click the button below."}
      </DialogDescription>
      <ActionForm
        action={requestWithdrawalAction}
        submitLabel="Request withdrawal"
        disabled={!ready}
        resetOnSuccess={false}
        onSuccess={(message) => { setDoneMessage(message); setStep("done"); }}
        className="mt-4"
        testId="withdraw-form"
        toast={{ title: "Withdrawal requested", errorTitle: "Withdrawal not requested" }}
      >
        <input type="hidden" name="method" value={method} />
        {method === "CRYPTO" ? (
          <>
            <SelectField
              label="Asset"
              name="symbol"
              value={symbol}
              onChange={(event) => { setSymbol(event.target.value); setNetwork(onlyNetwork(assets.find((a) => a.symbol === event.target.value))); }}
            >
              <option value="">Select asset</option>
              {crypto.map((a) => <option key={a.symbol} value={a.symbol}>{a.name} ({a.symbol})</option>)}
            </SelectField>
            <SelectField label="Network" name="network" value={network} disabled={!asset} onChange={(event) => setNetwork(event.target.value)}>
              <option value="">{asset ? "Select network" : "Select asset first"}</option>
              {asset?.networks.map((n) => <option key={n.code} value={n.code}>{n.label}</option>)}
            </SelectField>
            <TextField label="Address" name="address" autoComplete="off" spellCheck={false} placeholder="Wallet address" value={address} onChange={(event) => setAddress(event.target.value)} required />
            {simulation && <ExampleDetailsNotice />}
            <TextField
              label="Amount"
              name="amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00000000"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              endAdornment={<span className="text-sm font-semibold">{symbol}</span>}
              className="pr-16"
              required
            />
          </>
        ) : (
          <>
            <TextareaField label="Bank details" name="bankDetails" placeholder="Your bank details" rows={5} maxLength={1000} value={bankDetails} onChange={(event) => setBankDetails(event.target.value)} required />
            {simulation && <ExampleDetailsNotice />}
            <div className="grid grid-cols-[1fr_7rem] items-end gap-2">
              <TextField label="Amount" name="amount" inputMode="decimal" autoComplete="off" placeholder="1000" value={amount} onChange={(event) => setAmount(event.target.value)} required />
              <SelectField label="Currency" name="symbol" value={symbol} onChange={(event) => setSymbol(event.target.value)}>
                {fiat.map((a) => <option key={a.symbol} value={a.symbol}>{a.symbol}</option>)}
              </SelectField>
            </div>
          </>
        )}
        <TextField
          label="Withdrawal code"
          name="code"
          autoComplete="off"
          spellCheck={false}
          placeholder="The code support gave you"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          required
        />
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-muted-foreground">Available balance</dt><dd className="font-medium tabular-nums" data-testid="withdraw-available">{available}</dd></div>
          {method === "BANK" && (
            <div className="flex justify-between"><dt className="text-muted-foreground">Total in USD</dt><dd className="font-medium tabular-nums">{formatUsd(String(value))}</dd></div>
          )}
        </dl>
        <div className="flex justify-between border-t border-border pt-4 text-sm">
          <span className="text-muted-foreground">Total withdrawal value</span>
          <span className="font-semibold tabular-nums" data-testid="withdraw-total">{formatUsd(String(value))}</span>
        </div>
      </ActionForm>
    </>
  );
}
