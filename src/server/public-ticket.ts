import "server-only";

/**
 * Initiales d'un nom pour l'affichage public (« Awa Ndiaye » → « A. N. »). Les mots qui ne
 * commencent pas par une lettre sont ignorés ; 3 initiales au plus. null si rien d'exploitable.
 */
export function initials(name: string | null): string | null {
  if (!name) return null;
  const letters = name
    .trim()
    .split(/\s+/)
    .map((w) => w.normalize("NFC").charAt(0))
    .filter((c) => /\p{L}/u.test(c))
    .slice(0, 3)
    .map((c) => `${c.toUpperCase()}.`);
  return letters.length ? letters.join(" ") : null;
}
