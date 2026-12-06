import { cookies } from "next/headers";
import { MODE_COOKIE, parseMode, type AccountMode } from "@/lib/mode";

export async function getAccountMode(): Promise<AccountMode> {
  const store = await cookies();
  return parseMode(store.get(MODE_COOKIE)?.value);
}
