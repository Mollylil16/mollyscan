import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Recette de bout en bout : API HTTP réelle (serveur Next démarré à part) + base Supabase réelle.
 * Lancement : `npm run dev` (port 3000) puis `npm run test:e2e`.
 * Les fichiers `*.e2e.ts` ne sont PAS repris par `npm test` (qui ne lit que `*.test.ts`).
 */
export default defineConfig({
  root: fileURLToPath(new URL("../..", import.meta.url)),
  resolve: { alias: { "@": fileURLToPath(new URL("../../src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["tests/e2e/**/*.e2e.ts"],
    // un seul fichier, scénarios séquentiels (état partagé), base distante : délais généreux
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 180_000,
    reporters: ["verbose"],
  },
});
