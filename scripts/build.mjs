// Baut die 3D-Szene als public/js/booth.<prüfsumme>.js und legt alle Dateien, die sie nachlädt (Modelle, Texturen),
// zusätzlich unter einem Namen mit Prüfsumme ab (z. B. models/dj-body.<prüfsumme>.glb).
//
// Warum Prüfsummen im Dateinamen und nicht als ?v=…: Direkt nach einer Veröffentlichung beantwortet Cloudflare manche
// Anfragen noch kurz mit der alten Version. Mit ?v=… liefert die alte Version unter der neuen Adresse ihren alten Inhalt
// aus, und Cloudflare speichert ihn dort tagelang (so ist es einmal passiert). Einen neuen Dateinamen kennt die alte
// Version nicht: sie antwortet mit 404, das nicht gespeichert wird, und kurz danach kommt der richtige Inhalt.
// Unveränderte Dateien behalten ihre Prüfsumme und bleiben im Cache. Veraltete Fassungen löscht der Build.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const pub = new URL("public/", root);
const hash = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 10);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// path/name.ext → path/name.<h>.ext; ältere Fassungen (name.<10 Hex>.ext) im selben Ordner entfernen
const withHash = (rel, h) => rel.replace(/(\.[^./]+)$/, `.${h}$1`);
const dropOld = (rel, keep) => {
  const i = rel.lastIndexOf("/"), dir = new URL(rel.slice(0, i + 1), pub), file = rel.slice(i + 1);
  const dot = file.lastIndexOf("."), re = new RegExp(`^${esc(file.slice(0, dot))}\\.[0-9a-f]{10}${esc(file.slice(dot))}$`);
  for (const f of readdirSync(dir)) if (re.test(f) && f !== keep) unlinkSync(new URL(f, dir));
};

// alle asset("…")-Pfade aus dem Quelltext der Szene
const src = readFileSync(new URL("src/booth.src.js", root), "utf8");
const paths = [...new Set([...src.matchAll(/\basset\("([^"?]+)"\)/g)].map((m) => m[1]))];
if (!paths.length) throw new Error("keine asset(\"…\")-Pfade in src/booth.src.js gefunden");
const files = {};
for (const p of paths) {
  const out = withHash(p, hash(readFileSync(new URL(p, pub))));
  if (!existsSync(new URL(out, pub))) copyFileSync(new URL(p, pub), new URL(out, pub));
  dropOld(p, out.slice(out.lastIndexOf("/") + 1));
  files[p] = out;
}

const res = await build({
  entryPoints: [fileURLToPath(new URL("src/booth.src.js", root))],
  bundle: true, minify: true, format: "esm", target: "es2020", legalComments: "none",
  outfile: fileURLToPath(new URL("js/booth.js", pub)), write: false,
  define: { ASSET_FILES: JSON.stringify(files) },
  logLevel: "warning",
});
const code = res.outputFiles[0].contents;
const name = `booth.${hash(code)}.js`;
writeFileSync(new URL(`js/${name}`, pub), code);
dropOld("js/booth.js", name);
const plain = new URL("js/booth.js", pub);
if (existsSync(plain)) unlinkSync(plain); // frühere Fassung ohne Prüfsumme im Namen

// Import in der Seite auf die neue Datei zeigen lassen
const htmlFile = new URL("index.html", pub);
const html = readFileSync(htmlFile, "utf8");
const re = /import\("\.\/js\/booth(?:\.[0-9a-f]{10})?\.js(?:\?v=[0-9a-f]+)?"\)/g;
const hits = html.match(re) || [];
if (hits.length !== 1) throw new Error(`erwartet genau einen booth-Import in public/index.html, gefunden: ${hits.length}`);
writeFileSync(htmlFile, html.replace(re, `import("./js/${name}")`));
console.log(name, files);
