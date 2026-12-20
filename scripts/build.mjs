// Baut public/js/booth.js und hängt Prüfsummen an alle Dateien, die die 3D-Szene nachlädt, sowie an booth.js selbst.
// So holen Browser nach einer Änderung sofort die neuen Dateien, obwohl /js, /img und /models lange gecacht werden
// (siehe public/_headers). Unveränderte Dateien behalten ihre Prüfsumme und bleiben im Cache.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const pub = new URL("public/", root);
const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 10);

// alle asset("…")-Pfade aus dem Quelltext der Szene
const src = readFileSync(new URL("src/booth.src.js", root), "utf8");
const paths = [...new Set([...src.matchAll(/\basset\("([^"?]+)"\)/g)].map((m) => m[1]))];
if (!paths.length) throw new Error("keine asset(\"…\")-Pfade in src/booth.src.js gefunden");
const versions = Object.fromEntries(paths.map((p) => [p, hash(new URL(p, pub))]));

await build({
  entryPoints: [fileURLToPath(new URL("src/booth.src.js", root))],
  bundle: true, minify: true, format: "esm", target: "es2020", legalComments: "none",
  outfile: fileURLToPath(new URL("js/booth.js", pub)),
  define: { ASSET_V: JSON.stringify(versions) },
  logLevel: "warning",
});

// Import in der Seite auf die neue booth.js zeigen lassen
const v = hash(new URL("js/booth.js", pub));
const htmlFile = new URL("index.html", pub);
const html = readFileSync(htmlFile, "utf8");
const re = /import\("\.\/js\/booth\.js(?:\?v=[0-9a-f]+)?"\)/g;
const hits = html.match(re) || [];
if (hits.length !== 1) throw new Error(`erwartet genau einen booth.js-Import in public/index.html, gefunden: ${hits.length}`);
writeFileSync(htmlFile, html.replace(re, `import("./js/booth.js?v=${v}")`));
console.log(`booth.js?v=${v}`, versions);
