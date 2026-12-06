export const text = (fd: FormData, key: string): string => {
  const value = fd.get(key);
  return typeof value === "string" ? value : "";
};

export function oneOf<T extends string>(value: string | null | undefined, allowed: readonly T[]): T | undefined {
  return allowed.find((candidate) => candidate === value);
}

export const keyOf = (fd: FormData): string | null => text(fd, "idempotencyKey").trim() || null;

/** A confirmation as plain data, so a Server Component can hand it to the client form. `{field}` is filled from the form. */
export type ConfirmSpec = { message: string; when?: { field: string; equals: string } };

/** The message to show before submitting, or null when no confirmation is needed. */
export function confirmMessage(spec: ConfirmSpec | undefined, fd: FormData): string | null {
  if (!spec) return null;
  if (spec.when && text(fd, spec.when.field) !== spec.when.equals) return null;
  return spec.message.replace(/\{(\w+)\}/g, (_, field: string) => text(fd, field));
}
