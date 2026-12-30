/*
 * DJ JOMA – 3D-Szene „Am Pult“
 * Pult mit zwei Decks und Mixer in echten Proportionen, DJ JOMA als animierte Figur mit seinem Kopf
 * als 3D-Modell aus dem Presskit-Foto (tools/head), LED-Wand mit dem Presskit-Motiv, Boxen, Moving Heads, Laser, Crowd aus
 * menschlichen Silhouetten (ohne Gesicht) und ein Partner-Schild von idB.
 * Die Kamera fährt beim Scrollen durch fünf Einstellungen (Intro, Latin, Afro, Dancehall, Finale).
 *
 * Bauen:  npm install && npm run build   →  public/js/booth.<prüfsumme>.js (scripts/build.mjs legt die Szene und alle
 *         nachgeladenen Dateien unter Namen mit Prüfsumme ab, damit Browser und Cloudflare nach Änderungen nie alte
 *         Modelle/Texturen nehmen)
 * Dateien, die die Szene nachlädt (relativ zur Seite): models/dj-body.glb, models/crowd.glb, models/head.glb,
 * img/ci/head-tex.webp, img/ci/wall.jpg, img/ci/logo-yellow.png, img/idb-logo.svg
 * Körper des DJs: Avatar „Male_Adult_09“ aus der Microsoft-Rocketbox-Bibliothek (MIT-Lizenz, siehe
 * public/models/LICENSE-rocketbox.txt), umgebaut in tools/body: schwarzes T-Shirt, ohne eigenen Kopf, in Graustufen.
 * Crowd: Mixamo „X Bot“ (aus den three.js-Beispielen). Animationen entfernt, Bewegung hier im Code.
 */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, FogExp2, Group, Mesh, InstancedMesh, Object3D, Points,
  BufferGeometry, BufferAttribute, BoxGeometry, CylinderGeometry, TorusGeometry, ConeGeometry, PlaneGeometry,
  MeshStandardMaterial, MeshBasicMaterial, PointsMaterial, CanvasTexture, AmbientLight, HemisphereLight,
  PointLight, SpotLight, AdditiveBlending, DoubleSide, SRGBColorSpace, ACESFilmicToneMapping, RepeatWrapping,
  Vector2, Vector3, Quaternion, Euler, MathUtils, WebGLRenderTarget, HalfFloatType, TextureLoader, Box3,
  Raycaster, CatmullRomCurve3, Matrix4, SkinnedMesh,
} from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

/* ---------- CI-Farben und Ablauf ---------- */
const YEL = new Color("#e4d818");
const STEPS = [
  { c: new Color("#e4d818"), bpm: 100 }, // Intro
  { c: new Color("#ff7a2e"), bpm: 95 },  // Latin
  { c: new Color("#34e07c"), bpm: 106 }, // Afro
  { c: new Color("#e4d818"), bpm: 100 }, // Dancehall
  { c: new Color("#fff3a6"), bpm: 104 }, // Finale
];
// Kamera je Abschnitt. Das Publikum steht bei +z, der DJ bei z ≈ -0.62 und schaut nach +z.
const SHOTS = [
  { p: [0, 2.5, 9.6], t: [0, 2.0, -0.6] },
  { p: [-1.45, 1.72, 1.7], t: [-0.32, 1.22, -0.35] },
  { p: [0.12, 2.05, 1.75], t: [0, 1.22, -0.3] },
  { p: [1.3, 1.38, 1.6], t: [-0.35, 1.32, -0.45] },
  { p: [0, 3.3, 12.8], t: [0, 2.2, -0.6] },
];
const DJ_Z = -0.56;
// Decks und Mixer stehen auf der DJ-Seite des Pults (wie im Club), so erreicht der DJ sie mit gebeugten Armen
const EQ_Z = -0.12, DECK_X = 0.37;

// Nachgeladene Dateien unter ihrem Namen mit Prüfsumme (beim Bauen eingesetzt, siehe scripts/build.mjs)
const ASSET_FILE_MAP = typeof ASSET_FILES !== "undefined" ? ASSET_FILES : {};
const asset = (p) => ASSET_FILE_MAP[p] || p;

export function initBooth(section, opts = {}) {
  const canvas = section.querySelector("canvas");
  const RM = opts.reducedMotion;
  let api = null; // wird ganz unten gesetzt; vorher darf nichts start() aufrufen
  const mobile = matchMedia("(max-width: 760px)").matches || matchMedia("(pointer: coarse)").matches;
  // Glow (Bloom) nur am Desktop mit Animation; ohne Composer glättet der Renderer die Kanten selbst (MSAA)
  const bloomOn = !mobile && !RM;

  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: !bloomOn, powerPreference: "high-performance" });
  } catch (e) {
    return null; // kein WebGL: die Seite zeigt den Fallback
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, mobile ? 1.4 : 1.25));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new Scene();
  scene.background = new Color("#0b0c0c");
  scene.fog = new FogExp2("#0b0c0c", 0.05);
  const cam = new PerspectiveCamera(42, 1, 0.05, 120);
  const texLoader = new TextureLoader();

  /* ---------- Licht ---------- */
  scene.add(new AmbientLight("#ffffff", 0.32));
  scene.add(new HemisphereLight("#fffbe0", "#0b0c0c", 0.5));
  const key = new SpotLight("#ffffff", 40, 12, Math.PI / 5, 0.6, 1.3);
  key.position.set(0, 4.2, 2.2); key.target.position.set(0, 1.3, DJ_Z);
  scene.add(key, key.target);
  const wash = new PointLight(YEL.clone(), 14, 10, 1.6); wash.position.set(0, 2.6, -1.8); scene.add(wash);
  const front = new PointLight("#ffffff", 10, 9, 1.6); front.position.set(0, 2.0, 3.2); scene.add(front);

  /* ---------- Materialien ---------- */
  const mBody = new MeshStandardMaterial({ color: "#121313", metalness: 0.5, roughness: 0.5 });
  const mTop = new MeshStandardMaterial({ color: "#1e2020", metalness: 0.45, roughness: 0.35 });
  const mMetal = new MeshStandardMaterial({ color: "#9aa0a0", metalness: 0.9, roughness: 0.25 });
  const mKnob = new MeshStandardMaterial({ color: "#e8e8e4", metalness: 0.3, roughness: 0.4 });
  const mBlack = new MeshStandardMaterial({ color: "#060707", metalness: 0.2, roughness: 0.8 });
  const glow = (c) => new MeshBasicMaterial({ color: c, toneMapped: false });
  const accentMats = []; // Materialien, die die Abschnittsfarbe übernehmen
  const accent = (strength = 1) => { const m = glow(YEL.clone().multiplyScalar(strength)); m.userData.k = strength; accentMats.push(m); return m; };
  const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };
  const canvasTex = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t; };
  const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

  /* ---------- Pult in echten Proportionen ---------- */
  const rig = new Group(); scene.add(rig);
  rig.add(at(new Mesh(new BoxGeometry(2.8, 0.95, 0.85), mBody), 0, 0.475, 0));
  // Frontblende: schwarz mit dem gelben „DJ JOMA“-Logo aus dem Presskit
  const fc = document.createElement("canvas"); fc.width = 1024; fc.height = 330;
  const frontTex = new CanvasTexture(fc); frontTex.colorSpace = SRGBColorSpace;
  const drawFront = (logo) => {
    const g = fc.getContext("2d"); g.fillStyle = "#070808"; g.fillRect(0, 0, fc.width, fc.height);
    g.fillStyle = "rgba(228,216,24,.18)"; for (let x = -40; x < fc.width; x += 18) { g.beginPath(); g.moveTo(x, fc.height); g.lineTo(x + 60, 0); g.lineTo(x + 66, 0); g.lineTo(x + 6, fc.height); g.fill(); }
    if (logo) { const h = 170, w = (logo.width / logo.height) * h; g.drawImage(logo, (fc.width - w) / 2, (fc.height - h) / 2, w, h); }
    frontTex.needsUpdate = true;
  };
  drawFront(null);
  loadImg(asset("img/ci/logo-yellow.png")).then(drawFront).catch(() => {});
  const frontMat = new MeshBasicMaterial({ map: frontTex, toneMapped: false });
  rig.add(at(new Mesh(new PlaneGeometry(2.8, 0.9), frontMat), 0, 0.475, 0.426));
  rig.add(at(new Mesh(new BoxGeometry(2.8, 0.018, 0.018), accent(1.5)), 0, 0.94, 0.43));
  rig.add(at(new Mesh(new BoxGeometry(2.8, 0.018, 0.018), accent(1.2)), 0, 0.02, 0.43));

  const labelTex = canvasTex(256, 256, (g, w) => {
    const m = w / 2; g.fillStyle = "#0b0c0c"; g.fillRect(0, 0, w, w);
    for (let r = 40; r < 126; r += 3) { g.strokeStyle = `rgba(255,255,255,${0.04 + (r % 9) * 0.006})`; g.beginPath(); g.arc(m, m, r, 0, 7); g.stroke(); }
    g.fillStyle = "#e4d818"; g.beginPath(); g.arc(m, m, 46, 0, 7); g.fill();
    g.fillStyle = "#0b0c0c"; g.font = "900 26px Impact, sans-serif"; g.textAlign = "center"; g.fillText("JOMA", m, m + 9);
    g.fillStyle = "#ffffff"; g.fillRect(m - 3, 6, 6, 34);
  });
  const waveTex = canvasTex(512, 64, (g, w, h) => {
    g.fillStyle = "#050606"; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 2) { const v = Math.abs(Math.sin(x * 0.05) * Math.sin(x * 0.013) + 0.3 * Math.sin(x * 0.3)); const b = 3 + v * h * 0.4; g.fillStyle = x % 64 < 2 ? "#fff" : "#e4d818"; g.fillRect(x, h / 2 - b, 1, b * 2); }
  });
  waveTex.wrapS = RepeatWrapping; waveTex.repeat.x = 0.5;

  const jogs = [], pitchKnobs = [], screens = [], plays = [];
  const JOG = {};
  const makeDeck = (x, side) => {
    const d = new Group(); d.position.set(x, 0, EQ_Z); rig.add(d);
    d.add(at(new Mesh(new BoxGeometry(0.36, 0.05, 0.46), mTop), 0, 0.975, 0));
    const jog = new Group(); jog.position.set(0, 1.003, 0.015); d.add(jog);
    jog.add(new Mesh(new CylinderGeometry(0.112, 0.115, 0.012, 48), mMetal));
    const plat = new Mesh(new CylinderGeometry(0.1, 0.1, 0.016, 48), [mBlack, new MeshBasicMaterial({ map: labelTex }), mBlack]);
    plat.position.y = 0.004; jog.add(plat); jogs.push(plat);
    const ring = new Mesh(new TorusGeometry(0.108, 0.003, 6, 64), accent(1.8)); ring.rotation.x = Math.PI / 2; ring.position.y = 0.008; jog.add(ring);
    JOG[side] = new Vector3(x, 1.03, 0.015 + EQ_Z);
    // Display (zum DJ geneigt), Play/Cue, Pitch
    const scr = new Group(); scr.position.set(0, 1.03, 0.175); scr.rotation.x = 0.9; d.add(scr);
    scr.add(new Mesh(new BoxGeometry(0.26, 0.12, 0.012), mBody));
    const wm = new MeshBasicMaterial({ map: waveTex, toneMapped: false }); const w = new Mesh(new PlaneGeometry(0.24, 0.1), wm); w.position.z = -0.007; w.rotation.y = Math.PI; scr.add(w); screens.push(wm);
    const play = new Mesh(new CylinderGeometry(0.018, 0.018, 0.008, 20), glow("#3dff9a")); play.position.set(-0.13, 1.003, -0.19); d.add(play); plays.push(play);
    d.add(at(new Mesh(new CylinderGeometry(0.018, 0.018, 0.008, 20), glow("#ff9a3d")), -0.13, 1.003, -0.14));
    d.add(at(new Mesh(new BoxGeometry(0.01, 0.004, 0.2), mBlack), 0.15, 1.002, -0.01));
    const pk = at(new Mesh(new BoxGeometry(0.03, 0.012, 0.02), mKnob), 0.15, 1.008, -0.01); d.add(pk); pitchKnobs.push(pk);
    for (let i = 0; i < 8; i++) d.add(at(new Mesh(new BoxGeometry(0.028, 0.006, 0.022), accent(0.9)), -0.105 + i * 0.03, 1.002, 0.135));
  };
  makeDeck(-DECK_X, "L"); makeDeck(DECK_X, "R");

  // Mixer
  const mixer = new Group(); mixer.position.z = EQ_Z; rig.add(mixer);
  mixer.add(at(new Mesh(new BoxGeometry(0.34, 0.06, 0.46), mTop), 0, 0.98, 0));
  const chX = [-0.105, -0.035, 0.035, 0.105], knobs = [], faders = [];
  const knobGeo = new CylinderGeometry(0.011, 0.013, 0.014, 16);
  chX.forEach((x) => [0.18, 0.135, 0.09, 0.045].forEach((z) => { const k = at(new Mesh(knobGeo, mKnob), x, 1.017, z); mixer.add(k); knobs.push(k); }));
  chX.forEach((x) => { mixer.add(at(new Mesh(new BoxGeometry(0.008, 0.004, 0.11), mBlack), x, 1.011, -0.1)); const f = at(new Mesh(new BoxGeometry(0.026, 0.014, 0.016), mKnob), x, 1.018, -0.1); mixer.add(f); faders.push(f); });
  mixer.add(at(new Mesh(new BoxGeometry(0.13, 0.004, 0.008), mBlack), 0, 1.011, -0.19));
  const xfader = at(new Mesh(new BoxGeometry(0.016, 0.014, 0.028), mKnob), 0, 1.018, -0.19); mixer.add(xfader);
  const VU_N = 10, dummy = new Object3D(), col = new Color();
  const vu = new InstancedMesh(new BoxGeometry(0.012, 0.004, 0.006), new MeshBasicMaterial({ toneMapped: false }), chX.length * VU_N);
  chX.forEach((x, ci) => { for (let i = 0; i < VU_N; i++) { dummy.position.set(x + 0.022, 1.012, -0.02 + i * 0.007); dummy.updateMatrix(); vu.setMatrixAt(ci * VU_N + i, dummy.matrix); vu.setColorAt(ci * VU_N + i, col.set("#111")); } });
  mixer.add(vu);
  // Kopfhörer auf dem Pult
  const phones = new Group(); phones.position.set(-1.05, 0.97, -0.1); phones.rotation.set(-Math.PI / 2, 0, 0.6); rig.add(phones);
  phones.add(new Mesh(new TorusGeometry(0.085, 0.01, 8, 24, Math.PI), mBlack));
  [-0.085, 0.085].forEach((x) => { const cup = new Mesh(new CylinderGeometry(0.04, 0.04, 0.03, 20), mBody); cup.rotation.z = Math.PI / 2; cup.position.set(x, -0.005, 0); phones.add(cup); });

  /* ---------- Boxen ---------- */
  const woofers = [];
  [-3.3, 3.3].forEach((x) => {
    const s = new Group(); s.position.set(x, 0, 0.2); s.rotation.y = x > 0 ? -0.2 : 0.2; scene.add(s);
    s.add(at(new Mesh(new BoxGeometry(0.9, 2.2, 0.8), mBody), 0, 1.1, 0));
    [[0.65, 0.32], [1.45, 0.18], [1.95, 0.08]].forEach(([y, r], i) => {
      const cone = new Mesh(new CylinderGeometry(r, r * 0.55, 0.1, 36, 1, true), mBlack); cone.rotation.x = Math.PI / 2; cone.position.set(0, y, 0.4); s.add(cone);
      const ring = new Mesh(new TorusGeometry(r, 0.02, 8, 40), mMetal); ring.position.set(0, y, 0.41); s.add(ring);
      if (i === 0) woofers.push(cone);
    });
    s.add(at(new Mesh(new BoxGeometry(0.8, 0.025, 0.02), accent(1.2)), 0, 0.15, 0.41));
  });

  /* ---------- LED-Wand mit dem Presskit-Motiv ---------- */
  const WALL_W = 9.4, WALL_H = WALL_W * (524 / 1024);
  const wc = document.createElement("canvas"); wc.width = 4; wc.height = 2;
  const wallTex = new CanvasTexture(wc); wallTex.colorSpace = SRGBColorSpace; wallTex.anisotropy = 4;
  const wallMat = new MeshBasicMaterial({ map: wallTex, toneMapped: false, color: new Color(0.7, 0.7, 0.7) });
  const wall = new Mesh(new PlaneGeometry(WALL_W, WALL_H), wallMat); wall.position.set(0, 0.55 + WALL_H / 2, -2.6); scene.add(wall);
  const buildWall = (img) => {
    // Bild in einzelne LED-Punkte zerlegen: jede LED ein Quadrat, dazwischen dunkle Fugen
    const cols = mobile ? 128 : 176, rows = Math.round(cols * 524 / 1024), px = mobile ? 6 : 8;
    const s = document.createElement("canvas"); s.width = cols; s.height = rows;
    const sg = s.getContext("2d"); sg.drawImage(img, 0, 0, cols, rows);
    const data = sg.getImageData(0, 0, cols, rows).data;
    wc.width = cols * px; wc.height = rows * px;
    const g = wc.getContext("2d"); g.fillStyle = "#020202"; g.fillRect(0, 0, wc.width, wc.height);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = (y * cols + x) * 4, r = data[i], gg = data[i + 1], b = data[i + 2];
      // Papierweiß etwas abdunkeln, damit Gesicht und Schrift leuchten statt der Fläche
      const lum = (r + gg + b) / 765, k = lum > 0.85 ? 0.62 : 1;
      g.fillStyle = `rgb(${(r * k) | 0},${(gg * k) | 0},${(b * k) | 0})`; g.fillRect(x * px + 1, y * px + 1, px - 2, px - 2);
    }
    wallTex.dispose(); wallTex.needsUpdate = true;
    if (RM && api) start();
  };
  loadImg(asset("img/ci/wall.jpg")).then(buildWall).catch(() => {});
  // Lichtbalken, der über die Wand läuft
  const sweepMat = new MeshBasicMaterial({ color: YEL.clone(), transparent: true, opacity: 0.25, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
  const sweep = new Mesh(new PlaneGeometry(0.7, WALL_H), sweepMat); sweep.position.set(0, wall.position.y, -2.58); scene.add(sweep);

  /* ---------- Partner-Schild von idB ---------- */
  const sc = document.createElement("canvas"); sc.width = 900; sc.height = 560;
  const signTex = new CanvasTexture(sc); signTex.colorSpace = SRGBColorSpace; signTex.anisotropy = 4;
  const wrap = (g, text, x, y, maxW, lh) => { let line = ""; for (const w of text.split(" ")) { const tt = line ? line + " " + w : w; if (g.measureText(tt).width > maxW && line) { g.fillText(line, x, y); line = w; y += lh; } else line = tt; } g.fillText(line, x, y); };
  const drawSign = (logo) => {
    const g = sc.getContext("2d"), W = sc.width, H = sc.height;
    g.fillStyle = "#08080b"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#3d5afe"; g.fillRect(0, 0, W, 14); g.fillRect(0, H - 14, W, 14);
    g.textAlign = "left"; g.fillStyle = "#7b8cff"; g.font = "700 30px Barlow, Arial, sans-serif"; g.fillText("PARTNER VON DJ JOMA", 56, 82);
    if (logo) { const h = 120, w = (logo.width / logo.height) * h; g.drawImage(logo, 56, 116, w, h); }
    else { g.fillStyle = "#fff"; g.font = "900 110px Arial"; g.fillText("idB", 56, 220); }
    g.fillStyle = "#ffffff"; g.font = "700 44px Barlow, Arial, sans-serif";
    wrap(g, "Der DJ sorgt für Stimmung. Wir sorgen für reibungslose digitale Prozesse.", 56, 318, W - 112, 54);
    g.fillStyle = "#7b8cff"; g.font = "600 32px Barlow, Arial, sans-serif"; g.fillText("idbranding.de", 56, H - 50);
    signTex.needsUpdate = true;
    if (RM && api) start();
  };
  drawSign(null);
  Promise.all([loadImg(asset("img/idb-logo.svg")), document.fonts ? document.fonts.ready : null]).then(([l]) => drawSign(l)).catch(() => {});
  const sign = new Group(); scene.add(sign);
  const placeSign = (narrow) => { sign.position.set(narrow ? 1.75 : 4.6, narrow ? 3.7 : 2.6, narrow ? 0.2 : -0.9); sign.rotation.y = narrow ? -0.2 : -0.55; sign.scale.setScalar(narrow ? 0.95 : 1.35); };
  placeSign(false);
  // Helligkeit des Schilds: Weiß bleibt unter der Glow-Schwelle (0.82), damit es nicht grell überstrahlt
  const SIGN_LEVEL = 0.76;
  const signMat = new MeshBasicMaterial({ map: signTex, toneMapped: false, fog: false, color: new Color(SIGN_LEVEL, SIGN_LEVEL, SIGN_LEVEL) });
  sign.add(new Mesh(new PlaneGeometry(1.9, 1.18), signMat));
  sign.add(at(new Mesh(new BoxGeometry(2.0, 1.28, 0.06), mBody), 0, 0, -0.04));
  sign.add(at(new Mesh(new BoxGeometry(2.0, 0.02, 0.02), glow(new Color("#3d5afe").multiplyScalar(1.6))), 0, -0.66, 0.02));
  [-0.8, 0.8].forEach((x) => sign.add(at(new Mesh(new CylinderGeometry(0.008, 0.008, 2.0), mMetal), x, 1.6, -0.02)));

  /* ---------- Traverse mit Moving Heads ---------- */
  scene.add(at(new Mesh(new BoxGeometry(10, 0.14, 0.14), mMetal), 0, 5.2, -1.2));
  const beams = [], heads = [];
  const beamGeo = new ConeGeometry(0.5, 8, 24, 1, true); beamGeo.translate(0, -4, 0);
  for (let i = 0; i < 6; i++) {
    const h = new Group(); h.position.set(-4 + i * 1.6, 5.05, -1.2); scene.add(h); heads.push(h);
    h.add(new Mesh(new CylinderGeometry(0.14, 0.18, 0.26, 16), mBody));
    const b = new Mesh(beamGeo, new MeshBasicMaterial({ color: YEL.clone(), transparent: true, opacity: 0.06, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false }));
    h.add(b); beams.push(b);
  }

  /* ---------- Laser ---------- */
  const lasers = new Group(); lasers.position.set(0, 0.55 + WALL_H + 0.04, -2.5); scene.add(lasers); // Austritt an der Oberkante der LED-Wand
  lasers.add(at(new Mesh(new BoxGeometry(0.5, 0.08, 0.12), new MeshStandardMaterial({ color: "#111", roughness: 0.6 })), 0, 0, -0.04));
  const lgeo = new CylinderGeometry(0.005, 0.018, 24, 6, 1, true); lgeo.translate(0, 12, 0); lgeo.rotateX(Math.PI / 2);
  const laserList = [];
  for (let i = 0; i < (mobile ? 10 : 16); i++) {
    const m = new Mesh(lgeo, new MeshBasicMaterial({ color: YEL.clone(), transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
    lasers.add(m); laserList.push(m);
  }

  /* ---------- Boden und Dunst ---------- */
  const floor = new Mesh(new PlaneGeometry(60, 60), new MeshStandardMaterial({ color: "#0d0e0e", metalness: 0.7, roughness: 0.35 }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const PN = mobile ? 500 : 1300, pos = new Float32Array(PN * 3);
  for (let i = 0; i < PN; i++) { pos[i * 3] = ((i * 97) % 240) / 10 - 12; pos[i * 3 + 1] = ((i * 61) % 70) / 10; pos[i * 3 + 2] = ((i * 43) % 200) / 10 - 6; }
  const pg = new BufferGeometry(); pg.setAttribute("position", new BufferAttribute(pos, 3));
  const dust = new Points(pg, new PointsMaterial({ color: "#fffbe0", size: 0.03, transparent: true, opacity: 0.45, blending: AdditiveBlending, depthWrite: false }));
  scene.add(dust);

  /* ---------- Figuren: Hilfen für Knochen und Arm-IK ---------- */
  const V = () => new Vector3(), Q = () => new Quaternion();
  const tA = V(), tB = V(), tC = V(), tE = V(), tD = V(), tN = V(), tP = V(), tO = V(), qa = Q(), qb = Q(), qc = Q();
  const findBones = (root) => { const b = {}; root.traverse((o) => { if (o.isBone) b[o.name.replace(/^mixamorig:?/, "")] = o; }); return b; };
  // Knochen so drehen, dass sein Kind (bei childNow) in Richtung target zeigt
  const aim = (bone, childNow, target) => {
    bone.getWorldPosition(tP);
    tD.copy(childNow).sub(tP).normalize(); tN.copy(target).sub(tP).normalize();
    qa.setFromUnitVectors(tD, tN);
    bone.getWorldQuaternion(qb); qa.multiply(qb);
    bone.parent.getWorldQuaternion(qc).invert();
    bone.quaternion.copy(qc.multiply(qa));
    bone.updateMatrixWorld(true);
  };
  // Zwei-Knochen-IK: Hand an target, Ellbogen Richtung pole
  const solveArm = (arm, fore, hand, target, pole) => {
    arm.getWorldPosition(tA); fore.getWorldPosition(tB); hand.getWorldPosition(tC);
    const l1 = tA.distanceTo(tB), l2 = tB.distanceTo(tC);
    const d = Math.max(0.01, Math.min(tA.distanceTo(target), (l1 + l2) * 0.995));
    tD.copy(target).sub(tA).normalize();
    const cosA = MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
    tN.copy(pole).sub(tA); tN.sub(tE.copy(tD).multiplyScalar(tN.dot(tD))).normalize();
    tO.copy(tA).addScaledVector(tD, l1 * cosA).addScaledVector(tN, l1 * sinA);
    aim(arm, tB, tO);
    hand.getWorldPosition(tC);
    aim(fore, tC, target);
  };
  // Knochen um eine Achse der Figur drehen (links = Querachse zum Beugen, oben = Hochachse zum Drehen). Die Achse ist
  // pro Knochen aus der Ruhepose ins lokale System umgerechnet, so ist egal, wie das Modell seine Knochen ausrichtet.
  const DOWN3 = new Vector3(0, -1, 0);
  const pronate = (fore, hand, palmLocal, want) => {
    fore.getWorldPosition(tA); hand.getWorldPosition(tB);
    const axis = tC.subVectors(tB, tA).normalize();
    hand.getWorldQuaternion(qb); tD.copy(palmLocal).applyQuaternion(qb);
    tD.addScaledVector(axis, -tD.dot(axis)); tN.copy(want).addScaledVector(axis, -want.dot(axis));
    if (tD.lengthSq() < 1e-6 || tN.lengthSq() < 1e-6) return;
    tD.normalize(); tN.normalize();
    const ang = MathUtils.clamp(Math.atan2(tE.crossVectors(tD, tN).dot(axis), tD.dot(tN)), -1.6, 1.6);
    // wie beim echten Arm verteilt: gut die Hälfte im Unterarm, der Rest am Handgelenk (sonst knickt die Haut am Ellbogen)
    [[fore, 0.55], [hand, 0.45]].forEach(([bone, f]) => {
      qa.setFromAxisAngle(axis, ang * f);
      bone.getWorldQuaternion(qb); qa.multiply(qb);
      bone.parent.getWorldQuaternion(qc).invert();
      bone.quaternion.copy(qc.multiply(qa)); bone.updateMatrixWorld(true);
    });
  };
  const rotChar = (bone, axes, angle) => { const a = bone && axes.get(bone); if (a) { qa.setFromAxisAngle(a, angle); bone.quaternion.multiply(qa); } };
  const UP = new Vector3(0, 1, 0);
  const frame3 = (b) => {
    const L = b.LeftArm.getWorldPosition(V()), R = b.RightArm.getWorldPosition(V());
    const fwd = V().crossVectors(UP, V().subVectors(R, L)).normalize();
    return { L, R, fwd, outL: V().subVectors(L, R).normalize(), outR: V().subVectors(R, L).normalize() };
  };
  // Ellbogen nach außen, unten und hinten
  const poleFor = (sh, out, fwd) => sh.clone().addScaledVector(out, 0.45).addScaledVector(UP, -0.35).addScaledVector(fwd, -0.45);
  const fitHeight = (root, h) => { root.updateMatrixWorld(true); const box = new Box3().setFromObject(root); const s = h / (box.max.y - box.min.y); root.scale.multiplyScalar(s); root.updateMatrixWorld(true); const b2 = new Box3().setFromObject(root); root.position.y -= b2.min.y; root.updateMatrixWorld(true); };

  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);

  /* ---------- DJ JOMA ---------- */
  let dj = null;
  // Kopf: aus dem frontalen Presskit-Foto gebautes 3D-Modell (Gesichtsrelief, Schädel, Ohren, Hinterkopf).
  // Vorne ist das Foto selbst die Textur, hinten färben Vertexfarben Haar, Fade und Hals.
  let headObj = null, headTexReady = false, headFailed = false;
  // Der Körper hat keinen eigenen Kopf: er erscheint erst, wenn JOMAs Kopf sitzt. Fehlt Modell oder Textur, bleibt der
  // DJ ganz weg (nie ohne Kopf, nie als dunkle Maske).
  const headFail = () => {
    headFailed = true;
    if (dj) dj.root.visible = false;
    if (RM) start();
  };
  const headTex = texLoader.load(asset("img/ci/head-tex.webp"), () => { headTexReady = true; mountHead(); if (RM) start(); }, undefined, headFail);
  headTex.colorSpace = SRGBColorSpace; headTex.flipY = false; headTex.anisotropy = 4; // UVs nach glTF-Art (Ursprung oben links)
  // Das Foto ist schon ausgeleuchtet: zum großen Teil als Eigenleuchten zeigen (sieht aus wie das Foto),
  // nur zum Teil vom Bühnenlicht beleuchten (sonst doppelte Schatten unter Stirn und Augen)
  const HEAD_GLOW = 0.62;
  // Das Foto ist schwarz-weiß: ein warmer Hautton (wie am Körper, tools/body/textures.py) macht Gesicht und Arme
  // gleich warm statt grau. Haar und Bart bleiben dunkel, weil der Ton nur die Helligkeit des Fotos einfärbt.
  const SKIN_TINT = new Color(1.3, 1.0, 0.74), HEAD_TINT = new Color(1.5, 1.0, 0.55); // Kopf leuchtet zum Teil selbst: etwas kräftiger, damit Gesicht und Arme gleich warm wirken
  const headMat = new MeshStandardMaterial({ map: headTex, color: HEAD_TINT.clone().multiplyScalar(0.28), vertexColors: true, roughness: 1, metalness: 0, emissive: HEAD_TINT.clone(), emissiveMap: headTex, emissiveIntensity: HEAD_GLOW });
  // Das Bühnenlicht wirkt auf Kopf und Körper nur als Helligkeit, nicht als Farbe: JOMA bleibt schwarz-weiß wie auf
  // dem Presskit-Foto (sonst färbt das farbige Licht hinter dem DJ Haar, Nase und Arme grün, gelb oder orange).
  // Der Kopf (Foto) bekommt keinen Glanz. Der Körper behält ihn als graues Licht auf der Haut; auf Stoff (sehr rau) nur
  // schwach, sonst wirkt das schwarze T-Shirt im Scheinwerfer grau (bei so dunklem Stoff überwiegt sonst der Glanz).
  const grayLight = (shine) => [
    "#include <lights_fragment_end>",
    "  {",
    "    const vec3 LW = vec3( 0.2126, 0.7152, 0.0722 );",
    // nur das Licht grau machen, die Eigenfarbe (warme Haut) bleiben lassen: Helligkeit × Farbton der Oberfläche
    "    vec3 tone = diffuseColor.rgb / max( dot( diffuseColor.rgb, LW ), 1e-4 );",
    "    reflectedLight.directDiffuse = vec3( dot( reflectedLight.directDiffuse, LW ) ) * tone;",
    "    reflectedLight.indirectDiffuse = vec3( dot( reflectedLight.indirectDiffuse, LW ) ) * tone;",
    shine ? "    float sheen = 1.0 - 0.8 * smoothstep( 0.8, 0.92, roughnessFactor );" : "    float sheen = 0.0;",
    "    reflectedLight.directSpecular = vec3( dot( reflectedLight.directSpecular, LW ) ) * sheen;",
    "    reflectedLight.indirectSpecular = vec3( dot( reflectedLight.indirectSpecular, LW ) ) * sheen;",
    "  }",
  ].join("\n");
  // Eigenleuchten folgt den Vertexfarben, sonst würde der Hinterkopf weiß leuchten
  headMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <emissivemap_fragment>", [
        "#include <emissivemap_fragment>",
        "#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )",
        "  totalEmissiveRadiance *= vColor.rgb;",
        "#endif",
      ].join("\n"))
      .replace("#include <lights_fragment_end>", grayLight(false));
  };
  // Kopfmodell ist in echten Maßen (Meter, Ursprung = Halsschnitt, Gesicht nach +z), der Körper ist 1,80 m groß.
  // Der Hals des Kopfmodells läuft unter dem Ursprung noch ein Stück weiter und steckt im Kragen des T-Shirts.
  // Etwas größer als real (der Körper hat breite Schultern) und etwas höher, damit zwischen Bart und Kragen Hals bleibt.
  const HEAD_SIZE = 1.06, HEAD_DY = 0.012;
  /* ---------- Silberkette mit Medaille wie auf dem Presskit-Foto ---------- */
  // Feine Figarokette (drei kurze, ein langes Glied) um den Halsansatz, vorn als V bis knapp unter den Kragen, daran eine
  // kleine ovale Medaille. Der Verlauf wird einmal in der Ruhepose auf das T-Shirt gelegt (Strahlen auf den Körper) und
  // hängt dann fest am Oberkörper (Spine2) wie der Kopf. Ohne Umgebungsbild wäre reines Metall fast schwarz: deshalb zum
  // Teil hell-matt (bleibt auf dem schwarzen Shirt sichtbar), dazu die Glanzpunkte der Scheinwerfer.
  const silver = new MeshStandardMaterial({ color: "#d4d4d4", metalness: 0.55, roughness: 0.28, emissive: new Color("#1e1e1e") });
  // Medaille: flach zum Scheinwerfer, deshalb matter und dunkler, sonst strahlt sie im Glow wie eine Lampe
  const medalMat = new MeshStandardMaterial({ color: "#9a9a9a", metalness: 0.35, roughness: 0.6, emissive: new Color("#0e0e0e") });
  [silver, medalMat].forEach((m) => { m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("#include <lights_fragment_end>", grayLight(true)); }; });
  const addChain = () => {
    const { b, body } = dj;
    const C = b.Neck.getWorldPosition(V()), F = frame3(b).fwd, Lf = V().crossVectors(UP, F).normalize();
    const DOWN = UP.clone().negate(), BACK = F.clone().negate();
    const at = (x, y, z) => C.clone().addScaledVector(Lf, x).addScaledVector(UP, y).addScaledVector(F, z); // relativ zum Halsansatz
    // Oberfläche rund um den Hals einmal in der Ruhepose ausrechnen (Weltkoordinaten, nur Dreiecke bis 30 cm um den
    // Halsansatz): Strahlen gegen das bewegliche Modell rechneten sonst bei jedem Dreieck das Skelett neu
    const vn = body.geometry.attributes.position.count, wp = new Float32Array(vn * 3), tv = V();
    for (let i = 0; i < vn; i++) body.getVertexPosition(i, tv).applyMatrix4(body.matrixWorld).toArray(wp, i * 3);
    const ix = body.geometry.index.array, near = [], nearIdx = [];
    for (let i = 0; i < ix.length; i += 3) {
      if (tv.fromArray(wp, ix[i] * 3).distanceTo(C) > 0.3) continue;
      for (let k = 0; k < 3; k++) { near.push(wp[ix[i + k] * 3], wp[ix[i + k] * 3 + 1], wp[ix[i + k] * 3 + 2]); nearIdx.push(ix[i + k]); }
    }
    const shellGeo = new BufferGeometry(); shellGeo.setAttribute("position", new BufferAttribute(new Float32Array(near), 3));
    const shell = new Mesh(shellGeo, new MeshBasicMaterial()); // nur Außenseiten: Strahlen durch den Halsausschnitt treffen nichts
    const ray = new Raycaster();
    const hit = (from, dir) => {
      ray.set(from, dir); const h = ray.intersectObject(shell, false)[0];
      return h ? { p: h.point.clone(), n: h.face.normal.clone(), f: h.face, bc: h.barycoord.clone() } : null;
    };
    // Halsausschnitt vorn: höchster Punkt der Mittellinie, an dem ein Strahl von vorn die Brust trifft
    let neckY = -0.03;
    for (let y = 0.02; y > -0.14; y -= 0.004) { const h = hit(at(0, y, 0.4), BACK); if (h && F.dot(V().subVectors(h.p, C)) > 0.03) { neckY = y; break; } }
    const vY = neckY - 0.021; // Spitze des V direkt unter dem Kragenbündchen, wie auf dem Foto
    const RX = 0.07, RZ = 0.08; // Abstand zum Halsmittelpunkt (seitlich, hinten): frei vom Hals, auch wenn sich der Kopf dreht
    const pts = [], nrm = [];
    const add = (h) => { if (h) { pts.push(h.p.clone().addScaledVector(h.n, 0.0025)); nrm.push(h.n); } };
    // hinten und seitlich: von oben auf Kragen und Schultern. Wo der Halsausschnitt weiter ist, weiter außen suchen,
    // bis die Kette auf dem Kragen aufliegt (sonst fiele sie durch den Ausschnitt)
    const ell = (r) => 1 / Math.hypot(Math.sin(r) / RX, Math.cos(r) / RZ);
    const side = [];
    for (let a = 80; a <= 280; a += 12) {
      const r = a * Math.PI / 180;
      for (let k = 1; k < 1.9; k += 0.05) {
        const R = ell(r) * k, h = hit(at(Math.sin(r) * R, 0.25, Math.cos(r) * R), DOWN);
        if (h && UP.dot(V().subVectors(h.p, C)) > -0.08) { side.push(h); break; }
      }
    }
    // vorn: von vorn auf Kragen und Brust, als leicht gerundetes V von der Seite zur Spitze (Punkte von der Seite her)
    const rel = (q) => [Lf.dot(V().subVectors(q, C)), UP.dot(V().subVectors(q, C))];
    const front = (S) => {
      const [xS, yS] = rel(S.p), out = [];
      for (let k = 1; k <= 7; k++) {
        const u = 1 - k / 8, h = hit(at(xS * u, vY + (yS - vY) * Math.pow(u, 1.25), 0.4), BACK);
        if (h && F.dot(V().subVectors(h.p, C)) > 0) out.push(h);
      }
      return out;
    };
    const tipHit = hit(at(0, vY, 0.4), BACK);
    if (side.length < 3 || !tipHit) { shellGeo.dispose(); return; } // Körper passt nicht (anderes Modell): lieber ohne Kette
    const left = front(side[0]), right = front(side[side.length - 1]);
    // Reihenfolge: Spitze, rechts hoch, hinten herum, links wieder runter zur Spitze
    add(tipHit);
    right.slice().reverse().forEach(add); side.slice().reverse().forEach(add); left.forEach(add);
    const curve = new CatmullRomCurve3(pts, true, "centripetal");
    // Hautgewichte des Shirts an einem Treffpunkt (aus den drei Ecken des Dreiecks gemischt): die Kette bewegt sich
    // damit genau wie der Stoff darunter, auch an Kragen und Schultern
    const SI = body.geometry.attributes.skinIndex, SW = body.geometry.attributes.skinWeight;
    const weights = (h) => {
      const acc = new Map();
      [h.f.a, h.f.b, h.f.c].forEach((vi, k) => { const v = nearIdx[vi], bw = h.bc.getComponent(k); for (let j = 0; j < 4; j++) { const wgt = SW.getComponent(v, j) * bw; if (wgt > 0) acc.set(SI.getComponent(v, j), (acc.get(SI.getComponent(v, j)) || 0) + wgt); } });
      const top = [...acc].sort((x, y) => y[1] - x[1]).slice(0, 4), sum = top.reduce((q, e) => q + e[1], 0);
      while (top.length < 4) top.push([0, 0]);
      return top.map(([i, wgt]) => [i, wgt / sum]);
    };
    // Glieder: drei kurze, ein langes, flach auf dem Stoff wie bei einer echten Figarokette. Jedes Glied wird auf die
    // Oberfläche gelegt (Strahl zur Oberfläche hin), nichts schwebt.
    const LEN = curve.getLength(), SHORT = 0.0023, LONG = 0.0058, W = 0.0022, LIFT = W * 0.3 + 0.0008;
    const links = []; for (let s0 = 0, i = 0; s0 < LEN - 0.002; i++) { const pitch = i % 4 === 3 ? LONG : SHORT; links.push({ s: s0 + pitch / 2, len: pitch + 0.0012 }); s0 += pitch; }
    let last = null;
    links.forEach((l) => {
      const u = l.s / LEN, P0 = curve.getPointAt(u), n0 = nrm[Math.round(u * pts.length) % pts.length];
      const h = hit(P0.clone().addScaledVector(n0, 0.03), n0.clone().negate());
      const ok = h && h.p.distanceTo(P0) < 0.04;
      l.n = ok ? h.n : n0.clone(); l.p = ok ? h.p.clone().addScaledVector(h.n, LIFT) : P0; l.w = ok ? weights(h) : last; last = l.w || last;
    });
    for (let i = 0; i < links.length; i++) if (!links[i].w) links[i].w = links.find((l) => l.w).w;
    // leicht glätten (Strahltreffer springen an Dreieckskanten), dann Richtung aus den Nachbarn
    for (let pass = 0; pass < 4; pass++) {
      const sm = links.map((l, i) => { const a = links[(i - 1 + links.length) % links.length], c = links[(i + 1) % links.length]; return l.p.clone().multiplyScalar(2).add(a.p).add(c.p).multiplyScalar(0.25); });
      links.forEach((l, i) => { l.p = sm[i]; });
    }
    // alles in eine Geometrie mit Hautgewichten; Medaille als zweite Materialgruppe
    const posA = [], norA = [], idxA = [], siA = [], swA = [], m = new Matrix4(), nm = new Matrix4(), tq = V(), w = V(), n = V();
    const put = (geo, mat, wts) => {
      const base = posA.length / 3, gp = geo.attributes.position, gn = geo.attributes.normal;
      for (let i = 0; i < gp.count; i++) {
        tq.fromBufferAttribute(gp, i).applyMatrix4(mat); posA.push(tq.x, tq.y, tq.z);
        tq.fromBufferAttribute(gn, i).applyMatrix4(nm.extractRotation(mat)).normalize(); norA.push(tq.x, tq.y, tq.z);
        wts.forEach(([bi, wgt]) => { siA.push(bi); swA.push(wgt); });
      }
      const gi = geo.index.array; for (let i = 0; i < gi.length; i++) idxA.push(base + gi[i]);
    };
    const ring = new TorusGeometry(1, 0.22, 5, 12);
    links.forEach((l, i) => {
      const a = links[(i - 1 + links.length) % links.length].p, c = links[(i + 1) % links.length].p;
      const t = V().subVectors(c, a).normalize();
      n.copy(l.n).addScaledVector(t, -l.n.dot(t)).normalize(); w.crossVectors(n, t).normalize();
      m.makeBasis(t.clone().multiplyScalar(l.len / 2), w.clone().multiplyScalar(W / 2), n.clone().multiplyScalar(W * 0.3)).setPosition(l.p);
      put(ring, m, l.w);
    });
    const chainEnd = idxA.length;
    // Medaille: oval, mit Rand und Öse, hängt an der Spitze und liegt flach auf dem Shirt
    const tipL = links.reduce((q, l) => (UP.dot(l.p) < UP.dot(q.p) ? l : q), links[0]);
    const tipN = tipL.n, down = DOWN.clone().addScaledVector(tipN, -DOWN.dot(tipN)).normalize(), across = V().crossVectors(tipN, down).normalize();
    const mh = hit(tipL.p.clone().addScaledVector(down, 0.01).addScaledVector(tipN, 0.03), tipN.clone().negate());
    const mw = mh ? weights(mh) : tipL.w, mn = mh ? mh.n : tipN;
    const center = (mh ? mh.p : tipL.p.clone().addScaledVector(down, 0.01)).clone().addScaledVector(mn, 0.0014);
    const frame = new Matrix4().makeBasis(across, down.clone().negate(), mn).setPosition(center);
    const disc = new CylinderGeometry(1, 1, 1, 24); disc.rotateX(Math.PI / 2); disc.scale(0.0052, 0.0068, 0.0012);
    const rim = new TorusGeometry(1, 0.09, 4, 24); rim.scale(0.0052, 0.0068, 0.012);
    const bail = new TorusGeometry(0.0016, 0.0004, 4, 10); bail.rotateY(Math.PI / 2); bail.translate(0, 0.0082, 0);
    const discStart = idxA.length; put(disc, frame, mw); const discEnd = idxA.length; put(rim, frame, mw); put(bail, frame, mw);
    [ring, disc, rim, bail].forEach((g) => g.dispose());
    // in den Raum vor dem Skinning umrechnen: je Glied dieselbe Mischung der Knochen, also eine feste Matrix pro Ecke
    const skel = body.skeleton, BM = body.bindMatrix, BMI = body.bindMatrixInverse, MW = body.matrixWorld;
    const blend = new Matrix4(), tmpM = new Matrix4(), inv = new Matrix4();
    for (let v = 0; v < posA.length / 3; v++) {
      blend.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      for (let j = 0; j < 4; j++) { const wgt = swA[v * 4 + j]; if (!wgt) continue; tmpM.multiplyMatrices(skel.bones[siA[v * 4 + j]].matrixWorld, skel.boneInverses[siA[v * 4 + j]]); for (let e = 0; e < 16; e++) blend.elements[e] += tmpM.elements[e] * wgt; }
      inv.multiplyMatrices(MW, BMI).multiply(blend).multiply(BM).invert();
      tq.fromArray(posA, v * 3).applyMatrix4(inv).toArray(posA, v * 3);
      tq.fromArray(norA, v * 3).transformDirection(inv).toArray(norA, v * 3);
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array(posA), 3));
    geo.setAttribute("normal", new BufferAttribute(new Float32Array(norA), 3));
    geo.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(siA), 4));
    geo.setAttribute("skinWeight", new BufferAttribute(new Float32Array(swA), 4));
    geo.setIndex(idxA);
    geo.addGroup(0, chainEnd, 0); geo.addGroup(chainEnd, discStart - chainEnd, 0); geo.addGroup(discStart, discEnd - discStart, 1); geo.addGroup(discEnd, idxA.length - discEnd, 0);
    shellGeo.dispose(); shell.material.dispose();
    const chain = new SkinnedMesh(geo, [silver, medalMat]); chain.frustumCulled = false;
    chain.position.copy(body.position); chain.quaternion.copy(body.quaternion); chain.scale.copy(body.scale);
    body.parent.add(chain); chain.updateMatrixWorld(true);
    chain.bind(skel, BM.clone());
  };
  const mountHead = () => {
    if (!dj || !headObj || !headTexReady || headFailed || dj.headOn) return;
    const { b, root, rest } = dj;
    // in der Ruhepose ansetzen, damit der Kopf geradeaus schaut wie die Figur
    rest.forEach((r, bone) => { bone.quaternion.copy(r.q); bone.position.copy(r.p); });
    root.updateMatrixWorld(true);
    const neck = b.Neck.getWorldPosition(V());
    const holder = new Group(); holder.add(headObj);
    holder.scale.setScalar(HEAD_SIZE); holder.position.set(neck.x, neck.y + HEAD_DY, neck.z);
    scene.add(holder); holder.updateMatrixWorld(true);
    b.Spine2.attach(holder); // sitzt auf dem Oberkörper; Blickrichtung kommt unten aus animateDJ
    dj.holder = holder; dj.headOn = true;
    addChain(); // noch in der Ruhepose: Kette auf das Shirt legen
    root.visible = true; // erst jetzt zeigen: nie ohne Kopf
  };
  loader.load(asset("models/head.glb"), (g) => {
    g.scene.traverse((o) => { if (o.isMesh) o.material = headMat; });
    g.scene.updateMatrixWorld(true);
    headObj = g.scene; mountHead(); if (RM) start();
  }, undefined, headFail);
  // Körper: Material aus dem Modell (Farbe, Stofffalten als Normalen, Rauheit), Licht nur als Helligkeit wie beim Kopf
  loader.load(asset("models/dj-body.glb"), (gltf) => {
    const root = gltf.scene; // schon in Metern, 1,80 m groß, Füße auf 0 (tools/body)
    root.visible = false;
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      const m = o.material;
      m.side = DoubleSide; // durch den Halsausschnitt sieht man die Innenseite des Shirts, nicht den Hintergrund
      m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("#include <lights_fragment_end>", grayLight(true)); };
    });
    scene.add(root); root.updateMatrixWorld(true);
    const b = findBones(root);
    // zum Publikum (+z) drehen, falls das Modell andersherum steht
    if (frame3(b).fwd.z < 0) root.rotation.y += Math.PI;
    root.position.z = DJ_Z; root.updateMatrixWorld(true);
    const fr = frame3(b);
    const neg = fr.L.x < fr.R.x ? "Left" : "Right", pos = neg === "Left" ? "Right" : "Left"; // Arm auf der linken (−x) bzw. rechten Bildseite
    const rest = new Map(); root.traverse((o) => { if (o.isBone) rest.set(o, { q: o.quaternion.clone(), p: o.position.clone() }); });
    // Achsen der Figur je Knochen ins lokale System der Ruhepose umrechnen (für rotChar)
    const LEFT = V().crossVectors(UP, fr.fwd).normalize(), axL = new Map(), axU = new Map();
    root.traverse((o) => { if (o.isBone) { const qi = o.getWorldQuaternion(Q()).invert(); axL.set(o, LEFT.clone().applyQuaternion(qi)); axU.set(o, UP.clone().applyQuaternion(qi)); } });
    let body = null; root.traverse((o) => { if (o.isSkinnedMesh) body = o; });
    // Handfläche je Hand im lokalen System: in der Ruhepose (A-Pose) zeigen die Handflächen zum Körper
    const palm = {};
    ["Left", "Right"].forEach((sd) => { palm[sd] = LEFT.clone().multiplyScalar(sd === "Left" ? -1 : 1).applyQuaternion(b[sd + "Hand"].getWorldQuaternion(Q()).invert()); });
    dj = { root, b, body, rest, neg, pos, axL, axU, palm, lT: JOG.L.clone(), rT: new Vector3(0.05, 1.04, -0.08), headOn: false, holder: null };
    mountHead(); // setzt JOMAs Kopf auf, sobald Kopfmodell und Textur geladen sind
    if (RM) start();
  }, undefined, () => {});

  /* ---------- Crowd: menschliche Silhouetten ohne Gesicht ---------- */
  const crowdMeshes = [], people = [];
  const CN = mobile ? 42 : 110;
  const crowdMat = new MeshStandardMaterial({ color: "#131414", roughness: 0.85, metalness: 0.05 });
  loader.load(asset("models/crowd.glb"), (gltf) => {
    const root = gltf.scene; fitHeight(root, 1.72); root.updateMatrixWorld(true);
    const b = findBones(root);
    const rest = new Map(); root.traverse((o) => { if (o.isBone) rest.set(o, o.quaternion.clone()); });
    const skinned = []; root.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });
    // Posen über die gleiche Arm-IK: beide Arme hoch, ein Arm hoch, Arme angewinkelt, locker
    // [außen, oben, vorn] je Arm
    const POSES = [
      [[0.18, 0.55, 0.1], [0.18, 0.55, 0.1]],
      [[0.08, -0.45, 0.12], [0.12, 0.6, 0.12]],
      [[-0.08, -0.12, 0.32], [-0.08, -0.12, 0.32]],
      [[0.1, -0.5, 0.05], [0.1, -0.5, 0.05]],
    ];
    const fr0 = frame3(b), baseRot = fr0.fwd.z > 0 ? Math.PI : 0; // alle schauen Richtung Pult (−z)
    const off = (sh, out, fwd, [o, u, f]) => sh.clone().addScaledVector(out, o).addScaledVector(UP, u).addScaledVector(fwd, f);
    POSES.forEach(([ol, or], pi) => {
      rest.forEach((q, bone) => bone.quaternion.copy(q)); root.updateMatrixWorld(true);
      const fr = frame3(b);
      solveArm(b.LeftArm, b.LeftForeArm, b.LeftHand, off(fr.L, fr.outL, fr.fwd, ol), poleFor(fr.L, fr.outL, fr.fwd));
      solveArm(b.RightArm, b.RightForeArm, b.RightHand, off(fr.R, fr.outR, fr.fwd, or), poleFor(fr.R, fr.outR, fr.fwd));
      root.updateMatrixWorld(true);
      // Gepose Figur in feste Geometrie „backen“ (ein Mesh pro Pose, viele Instanzen)
      const parts = [];
      skinned.forEach((m) => {
        m.skeleton.update();
        const g = m.geometry, n = g.attributes.position.count, out = new Float32Array(n * 3), v = V();
        for (let i = 0; i < n; i++) { v.fromBufferAttribute(g.attributes.position, i); m.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld); out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z; }
        parts.push({ pos: out, idx: g.index ? g.index.array : null, n });
      });
      let total = 0, totalIdx = 0; parts.forEach((p) => { total += p.n; totalIdx += p.idx ? p.idx.length : 0; });
      const P = new Float32Array(total * 3), I = new Uint32Array(totalIdx); let o = 0, oi = 0;
      parts.forEach((p) => { P.set(p.pos, o * 3); if (p.idx) { for (let kk = 0; kk < p.idx.length; kk++) I[oi + kk] = p.idx[kk] + o; oi += p.idx.length; } o += p.n; });
      const geo = new BufferGeometry(); geo.setAttribute("position", new BufferAttribute(P, 3)); geo.setIndex(new BufferAttribute(I, 1)); geo.computeVertexNormals();
      const count = Math.ceil(CN / POSES.length);
      const im = new InstancedMesh(geo, crowdMat, count); im.frustumCulled = false; scene.add(im); crowdMeshes.push(im);
      let used = 0;
      for (let kk = 0; kk < count; kk++) {
        const idx = kk * POSES.length + pi; if (idx >= CN) break;
        const z = 2.0 + ((idx * 37) % 46) / 10; let x = (((idx * 53) % 90) / 10 - 4.5) * (0.75 + z / 14);
        if (Math.abs(x) < 1.3) x += Math.sign(x || 1) * 1.4; // Blick auf den DJ frei lassen
        people.push({ im, k: kk, x, z, s: 0.92 + ((idx * 17) % 16) / 100, ph: (idx * 0.618) % 1, rot: baseRot + Math.sin(idx) * 0.35 });
        used++;
      }
      im.count = used;
    });
    if (RM) start();
  }, undefined, () => {});

  /* ---------- Nachbearbeitung (Glow) ---------- */
  let composer = null, bloom = null;
  if (bloomOn) {
    composer = new EffectComposer(renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }));
    composer.addPass(new RenderPass(scene, cam));
    bloom = new UnrealBloomPass(new Vector2(256, 256), 0.6, 0.5, 0.82);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  /* ---------- Größe ---------- */
  // Niedriges Querformat (Handy quer): die feste Kopfzeile deckt viel ab. In der frontalen Nahaufnahme wird das Bild
  // deshalb um bis zu die halbe Leistenhöhe nach unten geschoben (Kopf nicht unter der Leiste); in den anderen
  // Einstellungen nicht, sonst rutscht der DJ in die Überschrift.
  let viewW = 0, viewH = 0, viewFov = 42, insetMax = 0, insetNow = -1, lastClose = 0;
  const applyView = (inset) => {
    if (Math.abs(inset - insetNow) < 0.5) return;
    insetNow = inset;
    if (inset >= 0.5) {
      const fullH = viewH + inset;
      cam.aspect = viewW / fullH;
      cam.fov = MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(viewFov / 2)) * fullH / viewH));
      cam.setViewOffset(viewW, fullH, 0, 0, viewW, viewH);
    } else {
      cam.clearViewOffset(); cam.aspect = viewW / viewH; cam.fov = viewFov;
    }
    cam.updateProjectionMatrix();
  };
  const size = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    viewW = w; viewH = h; viewFov = w / h < 0.8 ? 60 : 42;
    const navH = (document.querySelector(".nav") || {}).offsetHeight || 0;
    insetMax = h < 520 && w / h > 1.4 ? Math.min(navH, h * 0.25) : 0;
    insetNow = -1; applyView(insetMax * lastClose);
    placeSign(w / h < 0.8);
    if (composer) composer.setSize(w, h);
    if (RM && api) start(); // ohne Animation: nach jeder Größenänderung einmal neu zeichnen
  };
  size();
  const ro = new ResizeObserver(size); ro.observe(canvas);

  /* ---------- Steuerung ---------- */
  let progress = opts.progress || 0, shown = progress, visible = opts.visible ?? true, running = false, last = 0, t = 0, beatT = 0.5;
  let mx = 0, my = 0, sx = 0, sy = 0;
  if (!RM) addEventListener("pointermove", (e) => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; }, { passive: true });
  const curColor = YEL.clone(), tmp = new Color(), pA = V(), pB = V(), lA = V(), lB = V(), look = V(), lp = V(), rp = V(), sL = V(), sR = V();
  const ease = (x) => x * x * (3 - 2 * x);
  const eul = new Euler();

  const animateDJ = (dt, kick, ph) => {
    if (!dj) return;
    const { b, rest, axL, axU } = dj;
    rest.forEach((r, bone) => { bone.quaternion.copy(r.q); bone.position.copy(r.p); });
    // Federn in den Knien, Oberkörper zum Pult geneigt, leichtes Wiegen
    const bounce = RM ? 0 : kick;
    b.Hips.position.y = rest.get(b.Hips).p.y - bounce * 3.2;
    rotChar(b.Hips, axU, RM ? 0 : Math.sin(t * 0.9) * 0.04);
    rotChar(b.LeftUpLeg, axL, -0.12 - bounce * 0.22); rotChar(b.LeftLeg, axL, 0.22 + bounce * 0.42);
    rotChar(b.RightUpLeg, axL, -0.12 - bounce * 0.22); rotChar(b.RightLeg, axL, 0.22 + bounce * 0.42);
    rotChar(b.Spine, axL, 0.2 + bounce * 0.05); rotChar(b.Spine1, axL, 0.12);
    rotChar(b.Spine2, axU, RM ? 0 : Math.sin(t * 0.45) * 0.06);
    dj.root.updateMatrixWorld(true);
    // Was die Hände gerade machen (8-Takt-Zyklus): scratchen + Fader, Hand hoch, Mixer + rechtes Deck
    const cyc = Math.floor(beatT) % 8;
    // Ziel ist das Handgelenk: es liegt etwas höher und näher am DJ als die Stelle, die die Finger berühren
    // (Finger auf dem vorderen Rand des Jogwheels bzw. auf Fadern und Reglern)
    if (RM || cyc < 4) {
      lp.copy(JOG.L).add(tA.set(Math.cos(t * 7) * 0.03, 0.045, -0.085 + Math.sin(t * 7) * 0.02));
      rp.set(0.035 + Math.sin(t * 1.3) * 0.04, 1.07, EQ_Z - 0.17 + Math.sin(t * 2.1) * 0.03);
    } else if (cyc < 6) {
      lp.copy(JOG.L).add(tA.set(0, 0.045, -0.085));
      rp.set(0.38, 2.05 + Math.sin(t * 6) * 0.06, DJ_Z + 0.25);
    } else {
      lp.set(-0.1 + Math.sin(t * 1.7) * 0.02, 1.07, EQ_Z + 0.03);
      rp.copy(JOG.R).add(tA.set(Math.sin(t * 5) * 0.03, 0.045, -0.085 + Math.cos(t * 5) * 0.02));
    }
    const k = RM ? 1 : Math.min(1, dt * 6 || 1);
    dj.lT.lerp(lp, k); dj.rT.lerp(rp, k);
    const fr = frame3(b), N = dj.neg, P = dj.pos;
    const shN = N === "Left" ? fr.L : fr.R, shP = N === "Left" ? fr.R : fr.L, outN = N === "Left" ? fr.outL : fr.outR, outP = N === "Left" ? fr.outR : fr.outL;
    solveArm(b[N + "Arm"], b[N + "ForeArm"], b[N + "Hand"], dj.lT, poleFor(shN, outN, fr.fwd));
    solveArm(b[P + "Arm"], b[P + "ForeArm"], b[P + "Hand"], dj.rT, poleFor(shP, outP, fr.fwd));
    // Unterarm um die eigene Achse drehen (wie beim echten Arm), bis die Handfläche aufs Pult zeigt; die erhobene Hand
    // zeigt zum Publikum. Das Handgelenk bleibt dabei an seinem Platz.
    const up = cyc >= 4 && cyc < 6 && !RM;
    // Handflächen nach unten, leicht zur Körpermitte geneigt (Daumen etwas oben), wie DJs die Hände auflegen
    const inward = (sd) => V().crossVectors(UP, fr.fwd).normalize().multiplyScalar(sd === "Left" ? -0.45 : 0.45).add(DOWN3).normalize();
    pronate(b[N + "ForeArm"], b[N + "Hand"], dj.palm[N], inward(N));
    pronate(b[P + "ForeArm"], b[P + "Hand"], dj.palm[P], up ? fr.fwd : inward(P));
    // Blick zum Zuschauer: der Kopf dreht sich zur Kamera, so ist das Gesicht fast von vorn zu sehen wie auf dem Foto.
    // Zu 85 % (ein Hauch 3D bleibt), nickt dabei im Takt. Gerechnet in der Welt, dann ins System des Oberkörpers (Spine2).
    if (dj.holder) {
      const h = dj.holder;
      h.parent.getWorldQuaternion(qb);
      h.getWorldPosition(tP); tP.y += 0.13 * HEAD_SIZE; // ungefähr Gesichtsmitte
      tD.copy(cam.position).sub(tP);
      const yaw = MathUtils.clamp(Math.atan2(tD.x, tD.z), -0.75, 0.75);
      const pitch = MathUtils.clamp(Math.atan2(tD.y, Math.hypot(tD.x, tD.z)), -0.3, 0.45);
      const nod = RM ? 0 : Math.sin(ph * Math.PI * 2) * 0.07;
      qa.setFromEuler(eul.set(-pitch * 0.85 + nod, yaw * 0.85, 0, "YXZ"));
      h.quaternion.copy(qb.invert()).multiply(qa); // Kamerafahrt ist bereits geglättet → direkt folgen, Nicken bleibt exakt
    }
    // Gesicht bleibt im Bühnenlicht lesbar, pulsiert leicht mit dem Beat
    headMat.emissiveIntensity = HEAD_GLOW + kick * 0.04;
  };

  function frame(now) {
    if (!visible) { running = false; return; }
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    if (!RM) t += dt;
    shown += (progress - shown) * Math.min(1, dt * 4 || 1);
    // Einstellung n liegt in der Mitte von Textabschnitt n
    const f = MathUtils.clamp((MathUtils.clamp(shown, 0, 1) * SHOTS.length - 0.5) / (SHOTS.length - 1), 0, 1) * (SHOTS.length - 1),
      i0 = Math.min(SHOTS.length - 2, Math.floor(f)), k = ease(f - i0);
    const close = Math.min(1, Math.max(0, 1 - Math.abs(f - 2) / 1.2));
    lastClose = close; applyView(insetMax * close);
    pA.fromArray(SHOTS[i0].p); pB.fromArray(SHOTS[i0 + 1].p); lA.fromArray(SHOTS[i0].t); lB.fromArray(SHOTS[i0 + 1].t);
    sx += (mx - sx) * 0.05; sy += (my - sy) * 0.05;
    cam.position.lerpVectors(pA, pB, k); cam.position.x += sx * 0.5 * (1 - close * 0.7); cam.position.y -= sy * 0.25 * (1 - close * 0.7);
    look.lerpVectors(lA, lB, k);
    if (cam.aspect < 0.8 && close > 0) cam.position.sub(look).multiplyScalar(1 + 0.35 * close).add(look);
    cam.lookAt(look);
    const stepIdx = Math.round(f);
    tmp.copy(STEPS[i0].c).lerp(STEPS[i0 + 1].c, k); curColor.lerp(tmp, RM ? 1 : 0.08);
    const bpm = MathUtils.lerp(STEPS[i0].bpm, STEPS[i0 + 1].bpm, k);
    beatT += RM ? 0 : dt * bpm / 60;
    const ph = beatT % 1, kick = RM ? 0.15 : Math.exp(-ph * 7), bar = Math.floor(beatT) % 4;

    accentMats.forEach((m) => m.color.copy(curColor).multiplyScalar(m.userData.k * (0.75 + kick * 0.6)));
    wash.color.copy(curColor); wash.intensity = (10 + kick * 22) * (1 - close * 0.4);
    key.color.copy(curColor).lerp(tmp.set("#ffffff"), 0.7);
    frontMat.color.setScalar(0.75 + kick * 0.4);
    wallMat.color.setScalar(0.55 + kick * 0.28);
    sweep.position.x = Math.sin(t * 0.7) * (WALL_W / 2 - 0.4); sweepMat.color.copy(curColor); sweepMat.opacity = 0.1 + kick * 0.15;
    signMat.color.setScalar(SIGN_LEVEL + kick * 0.04);

    jogs.forEach((j, n) => { j.rotation.y -= dt * (RM ? 0 : 3.49) * (n ? 1.02 : 1); });
    screens.forEach((m) => { m.map.offset.x += dt * 0.08; });
    pitchKnobs.forEach((p, n) => { p.position.z = -0.01 + Math.sin(t * 0.4 + n) * 0.06; });
    plays.forEach((p) => p.material.color.set(ph < 0.5 ? "#3dff9a" : "#0e3a24"));
    faders.forEach((fd, n) => { fd.position.z = -0.1 + Math.sin(t * 0.6 + n * 1.3) * 0.04; });
    xfader.position.x = Math.sin(t * 0.35) * 0.05;
    knobs.forEach((kn, n) => { kn.rotation.y = Math.sin(t * 0.5 + n) * 1.2; });
    for (let c = 0; c < 4; c++) {
      const lvl = Math.round((0.35 + 0.65 * Math.abs(Math.sin(beatT * Math.PI + c * 0.7)) * (0.55 + kick * 0.45)) * VU_N);
      for (let s = 0; s < VU_N; s++) vu.setColorAt(c * VU_N + s, s < lvl ? col.set(s > 7 ? "#ff5a4a" : s > 5 ? "#e4d818" : "#3dff9a") : col.set("#151515"));
    }
    vu.instanceColor.needsUpdate = true;
    woofers.forEach((w) => w.scale.set(1, 1 + kick * 0.5, 1));

    const wide = Math.max(0, 1 - Math.min(f, SHOTS.length - 1 - f) / 0.6); // 1 = Intro/Finale
    heads.forEach((h, n) => { h.rotation.z = Math.sin(t * 0.9 + n * 0.8) * 0.55; h.rotation.x = 0.35 + Math.sin(t * 0.7 + n) * 0.3; });
    beams.forEach((bm, n) => { bm.visible = wide > 0.01; bm.material.color.copy(curColor); bm.material.opacity = (0.04 + kick * 0.06 + (n % 2 === bar % 2 ? 0.02 : 0)) * wide; });
    const lOn = (stepIdx >= 2 ? 1 : stepIdx === 0 ? 0.5 : 0.25) * (1 - close * 0.9);
    laserList.forEach((l, n) => {
      const a = (n / (laserList.length - 1) - 0.5) * 1.5;
      l.rotation.set(0.24 + Math.sin(t * 1.3 + n * 0.4) * 0.1, a + Math.sin(t * 0.8) * 0.25, 0);
      l.material.color.copy(n % 3 === 0 ? tmp.set("#ffffff") : curColor); l.material.opacity = (0.22 + kick * 0.45) * lOn;
    });
    // Crowd hüpft im Takt
    people.forEach((p, n) => {
      const jump = RM ? 0 : Math.max(0, Math.sin((beatT + p.ph * 0.3) * Math.PI * 2)) * 0.1 * p.s;
      dummy.position.set(p.x, jump, p.z); dummy.scale.setScalar(p.s); dummy.rotation.set(0, p.rot + (RM ? 0 : Math.sin(t + n) * 0.12), 0); dummy.updateMatrix();
      p.im.setMatrixAt(p.k, dummy.matrix);
    });
    crowdMeshes.forEach((m) => { m.instanceMatrix.needsUpdate = true; });
    animateDJ(dt, kick, ph);
    dust.rotation.y = t * 0.015;
    // in allen Nahaufnahmen nur wirklich Helles glühen lassen (LEDs), nicht das beleuchtete Gesicht
    if (bloom) { bloom.strength = (0.55 + kick * 0.25) * (1 - close * 0.35); bloom.threshold = 0.82 + 0.1 * (1 - wide); }

    if (composer) composer.render(); else renderer.render(scene, cam);
    if (!RM) requestAnimationFrame(frame); else running = false;
  }
  function start() { if (!running && visible) { running = true; last = 0; requestAnimationFrame(frame); } }

  api = {
    setProgress(p) { if (p === progress) return; progress = p; if (RM) start(); },
    setVisible(v) { visible = v; if (v) start(); },
    dispose() { visible = false; ro.disconnect(); renderer.dispose(); },
  };
  start();
  return api;
}
