/** The billing documents an admin can send from the console. Each one becomes a formatted PDF attached to a notification. */
export type BillingTemplate = { key: string; name: string; summary: string; body: string };

export const BILLS: BillingTemplate[] = [
  {
    key: "insurance",
    name: "Insurance",
    summary: "Coverage certificate for your held balances",
    body:
      "This certificate confirms that the balances held on your Primestone Capitals account are covered by our custody insurance programme. " +
      "Coverage applies to demo and real accounts and is reviewed at the start of each term. Should a claim become due, the insured amount is " +
      "credited to the account in US dollars within five business days.",
  },
  {
    key: "ofac",
    name: "OFAC",
    summary: "Sanctions screening clearance",
    body:
      "Your account has been screened against the sanctions lists we maintain and no match was found. This clearance is re-checked whenever a " +
      "deposit or withdrawal is decided. If your details change, please tell us so the screening stays accurate.",
  },
  {
    key: "staking",
    name: "Staking",
    summary: "Staking rewards statement",
    body:
      "This statement lists the staking rewards credited to your account during the period covered by the document. Rewards are calculated from " +
      "the average held balance and are paid in US dollars. You can request a statement for any past period from the support chat.",
  },
  {
    key: "statement",
    name: "Statement",
    summary: "Account activity statement",
    body:
      "This statement summarises the activity on your account: deposits, withdrawals, trades and swaps, with the resulting balances. Figures are " +
      "shown in US dollars and follow the platform ledger, which is the source of truth for your balances.",
  },
  {
    key: "receipt",
    name: "Receipt",
    summary: "Payment receipt",
    body:
      "This receipt confirms the payment recorded on your account, including the reference, the amount and the date of the transfer. Keep it for " +
      "your records; a duplicate can be requested from the support chat at any time.",
  },
];

export const isBillKey = (value: string): value is string => BILLS.some((bill) => bill.key === value);