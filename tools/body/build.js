// Baut den Körper von DJ JOMA aus dem Rocketbox-Avatar „Male_Adult_09“ (FBX) als glTF ohne Texturen:
// - nur das Körper-Material (T-Shirt, Arme, Hände, Jeans, Schuhe); Kopf, Haar und Gesichtsknochen fallen weg,
//   den Kopf liefert das Foto-Modell (models/head.glb)
// - Oberschenkel hängen danach an der Hüfte statt an der Wirbelsäule (wie bei Mixamo), sonst schwingen die Beine
//   mit, wenn sich der Oberkörper zum Pult neigt
// - Knochen heißen wie bei Mixamo (Hips, Spine, LeftArm …), damit die Szene sie wie bisher findet
// - Maßstab: 1,80 m Körpergröße (mit dem weggelassenen Kopf gemessen), Füße auf y = 0, Gesicht nach +z
// Aufruf (Repository-Hauptordner): node tools/body/build.js <Male_Adult_09.fbx> <ausgabe.glb>
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const [fbx, outFile] = process.argv.slice(2);
const THREE_DIR = path.resolve(__dirname, '../../node_modules/three');
(async () => {
  const browser = await chromium.launch(); const page = await browser.newPage();
  page.on('console', (m) => console.log('[page]', m.text()));
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.route('http://local/**', async (route) => {
    const p = decodeURIComponent(new URL(route.request().url()).pathname);
    if (p === '/') return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>' });
    if (p.startsWith('/three/')) return route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(path.join(THREE_DIR, p.slice(7))) });
    if (p === '/model.fbx') return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: fs.readFileSync(fbx) });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto('http://local/');
  const b64 = await page.evaluate(async () => {
    const THREE = await import('three');
    const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
    const { mergeVertices } = await import('three/addons/utils/BufferGeometryUtils.js');
    const mgr = new THREE.LoadingManager();
    mgr.setURLModifier((u) => (/\.(tga|png|jpg)$/i.test(u) ? 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==' : u));
    const src = await new FBXLoader(mgr).loadAsync('/model.fbx');
    src.updateMatrixWorld(true);
    const fullHeight = new THREE.Box3().setFromObject(src).max.y; // mit Kopf und Haar
    let mesh; src.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });

    // Knochen umbenennen (Biped → Mixamo-Namen ohne Präfix)
    const side = { L: 'Left', R: 'Right' }, fingers = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
    const rename = (n) => {
      const m = n.replace(/^Bip01_?/, '');
      const fixed = { '': 'Hips', Pelvis: 'Pelvis', Spine: 'Spine', Spine1: 'Spine1', Spine2: 'Spine2', Neck: 'Neck', Head: 'Head' }[m];
      if (fixed) return fixed;
      let r;
      if ((r = m.match(/^([LR])_(Clavicle|UpperArm|Forearm|Hand|Thigh|Calf|Foot|Toe0)$/))) return side[r[1]] + { Clavicle: 'Shoulder', UpperArm: 'Arm', Forearm: 'ForeArm', Hand: 'Hand', Thigh: 'UpLeg', Calf: 'Leg', Foot: 'Foot', Toe0: 'ToeBase' }[r[2]];
      if ((r = m.match(/^([LR])_Finger(\d)(\d?)$/))) return side[r[1]] + 'Hand' + fingers[+r[2]] + (r[3] === '' ? 1 : +r[3] + 1);
      return null; // Gesicht, Augen, Fußspuren
    };
    const oldBones = mesh.skeleton.bones;
    const keep = oldBones.map((bn) => rename(bn.name) !== null);
    // Oberschenkel an die Hüfte hängen (Weltlage bleibt, die Bindung an die Haut damit auch)
    const byName = Object.fromEntries(oldBones.map((bn) => [bn.name, bn]));
    byName.Bip01_Pelvis.attach(byName.Bip01_L_Thigh); byName.Bip01_Pelvis.attach(byName.Bip01_R_Thigh);
    // Gesichtsknochen und Fußspuren entfernen
    src.traverse((o) => { o.userData = {}; });
    const drop = []; src.traverse((o) => { if ((o.isBone && rename(o.name) === null) || o.name === 'Bip01_Footsteps') drop.push(o); });
    drop.forEach((o) => o.parent && o.parent.remove(o));

    // nur die Dreiecke des Körper-Materials, UV nach glTF-Art (Ursprung oben links)
    const g = mesh.geometry, idx = [];
    for (const gr of g.groups) if (gr.materialIndex === 0) for (let i = gr.start; i < gr.start + gr.count; i++) idx.push(i);
    const remap = new Map(); const newBones = [], newInv = [];
    // Wurzel (Bip01, später „Hips“) trägt keine Haut und fehlt deshalb im Skelett: als Gelenk aufnehmen, damit sie ein
    // Knochen bleibt (die Szene federt die Figur über ihre Position)
    const hips = src.getObjectByName('Bip01');
    if (!oldBones.includes(hips)) { newBones.push(hips); newInv.push(hips.matrixWorld.clone().invert()); }
    oldBones.forEach((bn, i) => { if (keep[i]) { remap.set(i, newBones.length); newBones.push(bn); newInv.push(mesh.skeleton.boneInverses[i].clone()); } });
    const take = (attr, size, fn) => { const out = new Float32Array(idx.length * size); idx.forEach((v, j) => { for (let k = 0; k < size; k++) out[j * size + k] = fn ? fn(attr.getComponent(v, k), k) : attr.getComponent(v, k); }); return out; };
    const named = []; src.traverse((o) => { if (/^Bip01/.test(o.name)) named.push(o); }); named.forEach((o) => { const n = rename(o.name); if (n) o.name = n; });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(take(g.attributes.position, 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(take(g.attributes.normal, 3), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(take(g.attributes.uv, 2, (x, k) => (k === 1 ? 1 - x : x)), 2));
    let missing = 0;
    const si = take(g.attributes.skinIndex, 4, (x) => { if (!remap.has(x)) { missing++; return 0; } return remap.get(x); });
    const sw = take(g.attributes.skinWeight, 4);
    for (let j = 0; j < idx.length; j++) for (let k = 0; k < 4; k++) if (!remap.has(g.attributes.skinIndex.getComponent(idx[j], k))) sw[j * 4 + k] = 0;
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(si), 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    geo.normalizeSkinWeights?.();
    const merged = mergeVertices(geo, 1e-4);
    const mat = new THREE.MeshStandardMaterial({ name: 'body', roughness: 1, metalness: 0 });
    const body = new THREE.SkinnedMesh(merged, mat); body.name = 'Body';
    const parent = mesh.parent; parent.remove(mesh); parent.add(body);
    body.bind(new THREE.Skeleton(newBones, newInv), mesh.bindMatrix.clone());
    // Maßstab in Metern, Füße auf 0
    src.scale.setScalar(1.8 / fullHeight); src.updateMatrixWorld(true);
    const lights = []; src.traverse((o) => { if (o.isLight) lights.push(o); }); lights.forEach((o) => o.parent.remove(o));
    const box = new THREE.Box3().setFromObject(body);
    console.log(`Körper: ${merged.attributes.position.count} Punkte, ${merged.index.count / 3} Dreiecke, ${newBones.length} Knochen, fehlende Gewichte: ${missing}, Höhe ohne Kopf ${box.max.y.toFixed(3)} m (Füße ${box.min.y.toFixed(3)})`);
    const glb = await new GLTFExporter().parseAsync(src, { binary: true, onlyVisible: false });
    let s = ''; const u8 = new Uint8Array(glb); for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  });
  fs.writeFileSync(outFile, Buffer.from(b64, 'base64'));
  console.log('geschrieben', outFile, fs.statSync(outFile).size, 'Bytes');
  await browser.close();
})();
