import "server-only";

/**
 * CSV pour Excel FR : séparateur « ; », fin de ligne CRLF, BOM UTF-8.
 * Les cellules commençant par = + - @ (ou tabulation) sont préfixées d'une apostrophe
 * pour neutraliser l'injection de formules (noms d'acheteurs saisis sur place).
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let s = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  const lines = [header, ...rows].map((r) => r.map(csvCell).join(";"));
  return `﻿${lines.join("\r\n")}\r\n`;
}
