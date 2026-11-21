export function normalizePlayerName(value: string | null | undefined): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*-\s*(under|over)\b.*$/i, '')
    .replace(/\s*-\s*games in the series.*$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function nameTokens(normalizedFullName: string): string[] {
  return normalizedFullName.split(' ').filter(Boolean);
}

/**
 * True when the bet name looks abbreviated, e.g. "j johnson" / "j brown".
 */
export function isAbbreviatedFirstName(normalizedFullName: string): boolean {
  const parts = nameTokens(normalizedFullName);
  return parts.length >= 2 && parts[0].length === 1;
}

export function lastNameToken(normalizedFullName: string): string | null {
  const parts = nameTokens(normalizedFullName);
  if (parts.length < 2) {
    return null;
  }
  return parts[parts.length - 1] ?? null;
}

/**
 * "j johnson" style key from a full normalized name.
 */
export function toInitialLastNameKey(
  normalizedFullName: string,
): string | null {
  const parts = nameTokens(normalizedFullName);
  if (parts.length < 2) {
    return null;
  }
  const first = parts[0];
  const last = parts[parts.length - 1];
  if (!first || !last) {
    return null;
  }
  return `${first[0]} ${last}`;
}
