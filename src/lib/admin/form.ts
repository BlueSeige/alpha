export const text = (fd: FormData, key: string): string => {
  const value = fd.get(key);
  return typeof value === "string" ? value : "";
};

export function oneOf<T extends string>(value: string | null | undefined, allowed: readonly T[]): T | undefined {
  return allowed.find((candidate) => candidate === value);
}

export const keyOf = (fd: FormData): string | null => text(fd, "idempotencyKey").trim() || null;
