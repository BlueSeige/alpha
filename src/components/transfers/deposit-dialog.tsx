"use client";

import { Download, Upload } from "lucide-react";
import { useState } from "react";
import { requestDepositAction } from "@/actions/transfers";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { CopyField, CopyRow } from "@/components/transfers/copy-field";
import { DialogTop } from "@/components/transfers/dialog-top";
import { ExampleDetailsNotice } from "@/components/transfers/example-details-notice";
import { Stepper, type StepItem } from "@/components/transfers/stepper";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/form-error";
import { SuccessPanel } from "@/components/ui/success-check";
import { Dialog, DialogClose, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { brand } from "@/config/brand";
import { formatUsd } from "@/lib/admin/format";
import { bankDetailsHtml, openPrintable } from "@/lib/transfers/bank-print";
import { LOCKED, isUnlocked, markCopied, type CopyGate } from "@/lib/transfers/copy-gate";
import { LIMITS, METHOD_LABEL, PROVIDERS, buyStepsFor, checkProofClientSide, type ProviderCode } from "@/lib/transfers/labels";
import type { DepositChoices } from "@/lib/transfers/queries";
import { cn } from "@/lib/utils";

type Method = "CRYPTO" | "BANK" | "BUY_CRYPTO";
type Step = "method" | "options" | "confirm" | "done";
export type DepositStart = { symbol: string; kind: "CRYPTO" | "FIAT" };

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  choices: DepositChoices;
  start?: DepositStart | null;
  /** Simulation mode: the payment details are examples, and the dialog says so. */
  simulation: boolean;
};

export function DepositDialog({ open, onOpenChange, choices, start, simulation }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="deposit-dialog">
        <DepositFlow choices={choices} start={start ?? null} simulation={simulation} />
      </DialogContent>
    </Dialog>
  );
}

const onlyNetwork = (choices: DepositChoices, symbol: string): string => {
  const networks = choices.crypto.filter((c) => c.symbol === symbol);
  return networks.length === 1 ? networks[0].network : "";
};

function DepositFlow({ choices, start, simulation }: { choices: DepositChoices; start: DepositStart | null; simulation: boolean }) {
  const startMethod: Method | null = start ? (start.kind === "FIAT" ? "BANK" : "CRYPTO") : null;
  const startSymbol = start?.kind === "CRYPTO" && choices.crypto.some((c) => c.symbol === start.symbol) ? start.symbol : "";
  const [step, setStep] = useState<Step>(startMethod ? "options" : "method");
  const [method, setMethod] = useState<Method>(startMethod ?? "CRYPTO");
  const [provider, setProvider] = useState<ProviderCode | "">("");
  const [symbol, setSymbol] = useState(startSymbol);
  const [network, setNetwork] = useState(() => onlyNetwork(choices, startSymbol));
  const [country, setCountry] = useState("");
  const [gate, setGate] = useState<CopyGate>(LOCKED);
  const [amount, setAmount] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState("");
  const [doneMessage, setDoneMessage] = useState("");

  const symbols = [...new Map(choices.crypto.map((c) => [c.symbol, c])).values()];
  const networks = choices.crypto.filter((c) => c.symbol === symbol);
  const choice = choices.crypto.find((c) => c.symbol === symbol && c.network === network);
  const bank = choices.banks.find((b) => b.country === country);
  const gateKey =
    method === "BANK" ? (bank ? `BANK:${country}` : null)
    : choice && (method === "CRYPTO" || provider) ? `${method}:${symbol}:${network}:${provider}` : null;
  const unlocked = isUnlocked(gate, gateKey);
  const markCopy = () => setGate(markCopied(gateKey));

  const pickSymbol = (value: string) => {
    setSymbol(value);
    setNetwork(onlyNetwork(choices, value));
  };

  if (step === "done") {
    return (
      <>
        <DialogTop title="Deposit submitted" />
        <DialogDescription>An administrator will review your payment.</DialogDescription>
        <SuccessPanel title="Sent for review" description={doneMessage} className="mt-2" />
        <DialogClose asChild><Button className="mt-6 h-11 w-full">Done</Button></DialogClose>
      </>
    );
  }

  if (step === "method") {
    return (
      <>
        <DialogTop title="Make a deposit" />
        <DialogDescription>To make a deposit, choose your preferred method, and click on the continue button.</DialogDescription>
        <fieldset className="mt-4 space-y-2">
          <legend className="mb-2 text-xs font-medium text-muted-foreground">Payment options</legend>
          {(["CRYPTO", "BANK", "BUY_CRYPTO"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={method === m}
              onClick={() => setMethod(m)}
              className={cn("h-12 w-full rounded-xl border px-4 text-left text-sm", method === m ? "border-primary bg-secondary font-medium" : "border-transparent bg-secondary/50 text-muted-foreground")}
            >
              {METHOD_LABEL[m]}
            </button>
          ))}
        </fieldset>
        <Button className="mt-6 h-11 w-full" onClick={() => setStep("options")}>Continue</Button>
      </>
    );
  }

  if (step === "confirm") {
    const unit = method === "BANK" ? "USD" : symbol;
    const price = method === "BANK" ? "1" : (choice?.priceUsd ?? "0");
    const value = Number(amount) > 0 ? Number(amount) * Number(price) : 0;
    const ready = Number(amount) > 0 && fileName !== "";
    return (
      <>
        <DialogTop title="Confirmation" onBack={() => { setFileName(""); setFileError(""); setStep("options"); }} />
        <DialogDescription>Enter the amount you sent and upload your payment proof.</DialogDescription>
        <ActionForm
          action={requestDepositAction}
          submitLabel="I have made this deposit"
          disabled={!ready}
          resetOnSuccess={false}
          onSuccess={(message) => { setDoneMessage(message); setStep("done"); }}
          className="mt-4"
          testId="deposit-form"
          toast={{ title: "Deposit submitted", errorTitle: "Deposit not submitted" }}
        >
          <input type="hidden" name="method" value={method} />
          {method !== "BANK" && <input type="hidden" name="symbol" value={symbol} />}
          {method !== "BANK" && <input type="hidden" name="network" value={network} />}
          {method === "BUY_CRYPTO" && <input type="hidden" name="provider" value={provider} />}
          {method === "BANK" && <input type="hidden" name="country" value={country} />}
          <TextField
            label="Amount"
            name="amount"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            endAdornment={<span className="text-sm font-semibold">{unit}</span>}
            className="pr-16"
            required
          />
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Current {unit} balance</dt><dd className="font-medium tabular-nums">{choices.balances[unit] ?? "0"} {unit}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Minimum deposit</dt><dd className="font-medium">{formatUsd(LIMITS.minDepositUsd)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Maximum deposit</dt><dd className="font-medium">{formatUsd(LIMITS.maxDepositUsd)}</dd></div>
          </dl>
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Payment proof</p>
            <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-secondary/60 p-4 text-sm font-medium text-primary focus-within:ring-3 focus-within:ring-ring/50">
              <Upload className="size-4 shrink-0" />
              <span className="min-w-0 truncate">{fileName || "Click here to upload payment proof"}</span>
              <input
                type="file"
                name="proof"
                accept="image/png,image/jpeg,image/webp,application/pdf"
                aria-label="Payment proof"
                className="sr-only"
                onChange={(event) => {
                  const input = event.target;
                  const file = input.files?.[0];
                  const problem = file ? checkProofClientSide(file) : null;
                  if (problem) input.value = ""; // nothing stale stays selected, so it cannot be submitted
                  setFileError(problem ?? "");
                  setFileName(file && !problem ? file.name : "");
                }}
              />
            </label>
            {fileError ? (
              <FieldError>{fileError}</FieldError>
            ) : (
              <p className="text-xs text-muted-foreground">PNG, JPEG, WebP or PDF, up to 4 MB.</p>
            )}
          </div>
          <div className="flex justify-between border-t border-border pt-4 text-sm">
            <span className="text-muted-foreground">Total deposit value</span>
            <span className="font-semibold tabular-nums" data-testid="deposit-total">{formatUsd(String(value))}</span>
          </div>
        </ActionForm>
      </>
    );
  }

  // step === "options"
  const noOptions =
    method === "BANK" ? choices.banks.length === 0 : choices.crypto.length === 0;
  const tokenSelect = (
    <SelectField label="Token" value={symbol} onChange={(event) => pickSymbol(event.target.value)}>
      <option value="">Select token</option>
      {symbols.map((s) => <option key={s.symbol} value={s.symbol}>{s.name} ({s.symbol})</option>)}
    </SelectField>
  );
  const networkSelect = (
    <SelectField label="Network" value={network} disabled={!symbol} onChange={(event) => setNetwork(event.target.value)}>
      <option value="">{symbol ? "Select network" : "Select token to deposit"}</option>
      {networks.map((n) => <option key={n.network} value={n.network}>{n.networkLabel}</option>)}
    </SelectField>
  );
  const confirmHint = <p className="text-sm text-muted-foreground">Click on the &lsquo;continue&rsquo; button at the bottom to proceed to deposit confirmation</p>;

  let steps: StepItem[];
  if (method === "BANK") {
    steps = [
      {
        title: "Select a country",
        state: country ? ("done" as const) : ("active" as const),
        children: (
          <SelectField label="Country" value={country} onChange={(event) => setCountry(event.target.value)}>
            <option value="">Select a country</option>
            {choices.banks.map((b) => <option key={b.country} value={b.country}>{b.countryName}</option>)}
          </SelectField>
        ),
      },
      {
        title: "Bank details",
        state: unlocked ? ("done" as const) : bank ? ("active" as const) : ("todo" as const),
        children: bank && (
          <div className="rounded-xl bg-secondary/60 p-3" onCopy={markCopy}>
            <div className="mb-1 flex items-center justify-between">
              <span className="border-l-2 border-primary pl-2 text-sm font-semibold">Bank transfer</span>
              <button
                type="button"
                onClick={() => { openPrintable(bankDetailsHtml(bank, brand.name)); markCopy(); }}
                className="flex items-center gap-1 text-xs font-medium text-primary"
              >
                Download as PDF <Download className="size-3.5" />
              </button>
            </div>
            <CopyRow label="Recipient name" value={bank.recipientName} onCopied={markCopy} />
            <CopyRow label="Recipient address" value={bank.recipientAddress} onCopied={markCopy} />
            <CopyRow label="Account number" value={bank.accountNumber} onCopied={markCopy} />
            <CopyRow label="Routing number" value={bank.routingNumber} onCopied={markCopy} />
            <CopyRow label="Bank name" value={bank.bankName} onCopied={markCopy} />
            {simulation && <ExampleDetailsNotice />}
          </div>
        ),
      },
      { title: "Deposit confirmation", state: "todo" as const, children: confirmHint },
    ];
  } else if (method === "BUY_CRYPTO") {
    steps = [
      {
        title: "Select funding method",
        state: provider ? ("done" as const) : ("active" as const),
        children: (
          <div className="flex gap-2">
            {(Object.keys(PROVIDERS) as ProviderCode[]).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={provider === p}
                onClick={() => setProvider(p)}
                className={cn("h-11 flex-1 rounded-xl border text-sm font-medium", provider === p ? "border-primary bg-secondary" : "border-transparent bg-secondary/50 text-muted-foreground")}
              >
                {PROVIDERS[p].label}
              </button>
            ))}
          </div>
        ),
      },
      { title: "Select token to buy", state: symbol ? ("done" as const) : provider ? ("active" as const) : ("todo" as const), children: tokenSelect },
      { title: "Select network", state: network ? ("done" as const) : symbol ? ("active" as const) : ("todo" as const), children: networkSelect },
      {
        title: choice ? `Copy the ${symbol} deposit address` : "Copy the deposit address",
        state: unlocked ? ("done" as const) : choice && provider ? ("active" as const) : ("todo" as const),
        children: choice && provider && (
          <div className="space-y-3" onCopy={markCopy}>
            <CopyField label={`${symbol} deposit address`} value={choice.address} onCopied={markCopy} />
            {simulation && <ExampleDetailsNotice />}
            <ol className="space-y-1.5 text-sm">
              {buyStepsFor(provider).map((text, index) => (
                <li key={text} className="flex gap-2 rounded-lg bg-secondary/50 px-3 py-2"><span className="text-muted-foreground">{index + 1}</span>{text}</li>
              ))}
            </ol>
          </div>
        ),
      },
      { title: "Deposit confirmation", state: "todo" as const, children: confirmHint },
    ];
  } else {
    steps = [
      { title: "Select token to deposit", state: symbol ? ("done" as const) : ("active" as const), children: tokenSelect },
      { title: "Select network", state: network ? ("done" as const) : symbol ? ("active" as const) : ("todo" as const), children: networkSelect },
      {
        title: "Deposit details",
        state: unlocked ? ("done" as const) : choice ? ("active" as const) : ("todo" as const),
        children: choice && (
          <div className="space-y-2" onCopy={markCopy}>
            <CopyField label={`${symbol} deposit address`} value={choice.address} onCopied={markCopy} />
            {simulation && <ExampleDetailsNotice />}
            <p className="text-xs text-muted-foreground">Send only {symbol} on the {choice.networkLabel} network to this address.</p>
          </div>
        ),
      },
      { title: "Deposit confirmation", state: "todo" as const, children: confirmHint },
    ];
  }

  return (
    <>
      <DialogTop title={method === "BANK" ? "Bank transfer" : method === "BUY_CRYPTO" ? "Buy crypto" : "Crypto deposit"} onBack={() => setStep("method")} />
      <DialogDescription>
        {method === "BANK"
          ? "Select a country, make payment using the details shown, and click on the continue button."
          : "Select your token and network, make payment to the address shown, and click on the continue button."}
      </DialogDescription>
      {noOptions ? (
        <p className="mt-6 rounded-xl bg-secondary/60 p-4 text-sm text-muted-foreground">
          {method === "BANK" ? "Bank transfer is not available yet." : "Deposits for this method are not available yet."}
        </p>
      ) : (
        <div className="mt-4"><Stepper steps={steps} /></div>
      )}
      <Button className="mt-6 h-11 w-full" disabled={!unlocked} onClick={() => setStep("confirm")}>Continue</Button>
    </>
  );
}
