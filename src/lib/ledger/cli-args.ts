import { parseArgs } from "node:util";

const USAGE =
  'Usage: pnpm ledger:credit --email <user email> --mode <DEMO|REAL> --asset <SYMBOL> --amount <number> --reason "<why>"';

export type CreditArgs = { email: string; mode: "DEMO" | "REAL"; asset: string; amount: string; reason: string };

export function parseCreditArgs(argv: string[]): CreditArgs {
  const { values } = parseArgs({
    args: argv,
    options: {
      email: { type: "string" },
      mode: { type: "string" },
      asset: { type: "string" },
      amount: { type: "string" },
      reason: { type: "string" },
    },
  });
  const { email, mode, asset, amount, reason } = values;
  if (!email || !mode || !asset || !amount || !reason) throw new Error(USAGE);
  const upperMode = mode.toUpperCase();
  if (upperMode !== "DEMO" && upperMode !== "REAL") throw new Error(`The mode must be DEMO or REAL. ${USAGE}`);
  return { email: email.trim().toLowerCase(), mode: upperMode, asset: asset.trim().toUpperCase(), amount, reason };
}
