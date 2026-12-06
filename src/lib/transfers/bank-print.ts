import type { BankOption } from "@/lib/transfers/bank-details";

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => ENTITIES[char]);

/** A print-ready page of the bank details. The user saves it as a PDF from the browser's print dialog. */
export function bankDetailsHtml(bank: BankOption, brandName: string): string {
  const rows: [string, string][] = [
    ["Recipient name", bank.recipientName],
    ["Recipient address", bank.recipientAddress],
    ["Account number", bank.accountNumber],
    ["Routing number", bank.routingNumber],
    ["Bank name", bank.bankName],
  ];
  const body = rows.map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(brandName)} bank transfer details</title>
<style>body{font-family:system-ui,sans-serif;margin:48px;color:#111}h1{font-size:20px}th{text-align:left;padding:8px 24px 8px 0;color:#555;font-weight:500}td{padding:8px 0;font-weight:600}</style>
</head><body><h1>${escapeHtml(brandName)}: bank transfer details (${escapeHtml(bank.countryName)})</h1><table>${body}</table></body></html>`;
}

/** Opens the page in a new window and prints it. False when the browser blocked the window. */
export function openPrintable(html: string): boolean {
  const win = window.open("", "_blank");
  if (!win) return false;
  win.document.write(html);
  win.document.close();
  win.focus();
  win.print();
  return true;
}
