// Hängt die Texturen an den Körper (WebP) und komprimiert das Modell (meshopt).
// Aufruf: node pack.mjs <body-raw.glb> <tex-Ordner> <ausgabe.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { prune, dedup, quantize, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import path from 'node:path';
await MeshoptEncoder.ready;
const [src, texDir, dst] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);
doc.createExtension(EXTTextureWebP).setRequired(true);
const webp = async (file, size, opts) => sharp(path.join(texDir, file)).resize(size, size, { kernel: 'lanczos3' }).webp(opts).toBuffer();
const tex = async (name, file, size, opts) => doc.createTexture(name).setImage(await webp(file, size, opts)).setMimeType('image/webp').setURI(name + '.webp');
const [color, normal, orm] = await Promise.all([
  tex('body-color', 'body-color.png', Number(process.env.COLOR_SIZE || 1024), { quality: 88, smartSubsample: true }),
  tex('body-normal', 'body-normal.png', 1024, { quality: 92 }),
  tex('body-orm', 'body-orm.png', 512, { quality: 85 }),
]);
for (const m of doc.getRoot().listMaterials()) {
  m.setBaseColorTexture(color).setNormalTexture(normal).setMetallicRoughnessTexture(orm).setRoughnessFactor(1).setMetallicFactor(0);
}
await doc.transform(prune(), dedup(), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
await io.write(dst, doc);
for (const t of doc.getRoot().listTextures()) console.log(t.getName(), t.getImage().byteLength, 'Bytes');
