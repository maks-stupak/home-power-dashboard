export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Invalid data");
  return Object.fromEntries(Object.entries(value));
}
