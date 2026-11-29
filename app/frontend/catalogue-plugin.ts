import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";

/**
 * Serve the protein catalogue from the one file that owns it.
 *
 * `/api/targets` returns `{target_id, dim}` and nothing else. Neither field is
 * usable: an accession says nothing to a reader, and `dim` is the embedding
 * width (1280 for all 229 of them), so printing it where a measured-pair count
 * belongs dresses an unrelated number up as evidence. The gene symbols and the
 * per-target measured counts live in `data/processed/kiba_target_catalogue.json`,
 * built by `src/46_target_catalogue.py`.
 *
 * The first version copied that file into `public/`. That is a second copy in
 * version control: regenerate the catalogue and the interface keeps serving the
 * old one, silently, with no test that would notice. This plugin reads the
 * original instead — in dev it is served from memory, in a build it is emitted
 * as an asset. One file, one owner.
 *
 * **This is a stopgap, not the answer.** Baking the catalogue into the bundle
 * means the interface and the service can still disagree, just at a different
 * moment: a deployment whose backend has a different split would serve counts
 * from this one. The right fix is for `list_targets()` to join the catalogue,
 * which is written up as G3 in `docs/frontend/BACKEND_GAPS.md` and is the
 * project owner's call, not mine.
 *
 * Missing input fails the build. A frontend that quietly ships without gene
 * names is a frontend that shows 229 accession numbers to someone who cannot
 * read them, and nobody finds out until a demo.
 */
export function catalogue(): Plugin {
  const source = resolve(import.meta.dirname, "../../data/processed/kiba_target_catalogue.json");
  const route = "/targets.json";
  let body = "";

  const load = () => {
    try {
      body = readFileSync(source, "utf8");
    } catch {
      throw new Error(
        `${source} is missing. Run \`python src/46_target_catalogue.py\` to build it.`,
      );
    }
    // Parse it here so a corrupt file fails the build rather than the browser.
    const parsed: unknown = JSON.parse(body);
    const targets =
      typeof parsed === "object" && parsed !== null && "targets" in parsed
        ? parsed.targets
        : null;
    if (!Array.isArray(targets) || targets.length === 0) {
      throw new Error(`${source} has no targets array.`);
    }
    return targets.length;
  };

  return {
    name: "orbit:catalogue",

    buildStart() {
      const n = load();
      this.info(`catalogue: ${n} targets from data/processed (sha256 ${createHash("sha256").update(body).digest("hex").slice(0, 12)})`);
    },

    // Dev only. `public/` is not involved, and neither is preview: preview
    // serves `dist/` without running `buildStart`, so a middleware here would
    // answer 200 with an empty body and shadow the asset that is actually
    // there. That is exactly what the first version did -- the catalogue
    // fetched clean and parsed to zero targets, and the interface fell back to
    // accession numbers as if the file were missing.
    configureServer(server) {
      server.middlewares.use(route, (_req, res) => {
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.end(body);
      });
    },

    generateBundle() {
      // `fileName`, not `name`: the fetch in src/lib/catalogue.ts asks for
      // `/targets.json` literally, so this asset must not get a content hash.
      this.emitFile({ type: "asset", fileName: "targets.json", source: body });
    },
  };
}
