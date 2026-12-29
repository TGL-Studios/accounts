export const nameOf = (error: unknown): string => (error instanceof Error ? error.name : 'unknown');

const fieldOf = (error: unknown, field: 'code' | 'errcode'): unknown =>
  error instanceof Error && field in error ? Reflect.get(error, field) : undefined;

export const hasCode = (error: unknown, codes: readonly string[]): boolean =>
  codes.some((code) => code === fieldOf(error, 'code'));

export function logError(where: Readonly<Record<string, string>>, error: unknown): void {
  const [code, errcode] = [fieldOf(error, 'code'), fieldOf(error, 'errcode')];
  // Never its message, which could hold something about a player.
  console.error(JSON.stringify({ ...where, name: nameOf(error), code, errcode }));
}
