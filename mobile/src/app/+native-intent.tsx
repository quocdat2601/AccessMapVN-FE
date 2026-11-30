export function redirectSystemPath({
  path,
  initial,
}: {
  path: string;
  initial: boolean;
}): string | null {
  try {
    const normalized = path.toLowerCase();
    if (
      normalized.includes('auth/google/callback') ||
      normalized.includes('google/callback')
    ) {
      return initial ? '/login' : null;
    }
    return path;
  } catch {
    return initial ? '/' : null;
  }
}
