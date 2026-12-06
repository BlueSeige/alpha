import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Resend } from "resend";

export type Mail = { to: string; subject: string; text: string };

/** Where the dev outbox stores mail for `to`. The address is sanitised so it can never escape `.dev-mail`. */
export function devOutboxPath(to: string, root: string = process.cwd()): string {
  const safe = to.toLowerCase().replace(/[^a-z0-9@._-]/g, "_").replace(/\.{2,}/g, "_");
  return path.join(root, ".dev-mail", `${safe}.txt`);
}

/**
 * Production: Resend (needs RESEND_API_KEY and EMAIL_FROM).
 * Development/test without a key: write the message to `.dev-mail/<address>.txt` and log it,
 * so reset links can be read without an email account.
 */
export async function sendMail(mail: Mail, options: { outboxRoot?: string } = {}): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (key) {
    const from = process.env.EMAIL_FROM;
    if (!from) throw new Error("EMAIL_FROM must be set when RESEND_API_KEY is set");
    const { error } = await new Resend(key).emails.send({
      from,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
    });
    if (error) throw new Error(`Resend failed: ${error.message}`);
    return;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("RESEND_API_KEY is required in production");
  }

  const file = devOutboxPath(mail.to, options.outboxRoot);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `To: ${mail.to}\nSubject: ${mail.subject}\n\n${mail.text}\n`, "utf8");
  console.log(`[dev mail] ${mail.subject} -> ${mail.to}\n${mail.text}`);
}
