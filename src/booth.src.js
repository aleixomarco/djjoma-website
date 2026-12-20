/*
 * DJ JOMA – 3D-Szene „Am Pult“
 * Ein DJ-Pult mit zwei Decks und Mixer, Boxen, Moving Heads, Lasern, LED-Wand und Crowd.
 * Die Kamera fährt beim Scrollen durch fünf Einstellungen (Intro, Latin, Afro, Dancehall, Finale).
 *
 * Bauen:  npm install && npm run build   →  public/js/booth.js
 * Die Seite lädt public/js/booth.js erst, wenn der Abschnitt #pult in die Nähe kommt.
 */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, FogExp2, Group, Mesh, InstancedMesh, Object3D, Points,
  BufferGeometry, BufferAttribute, BoxGeometry, CylinderGeometry, SphereGeometry, TorusGeometry, ConeGeometry,
  PlaneGeometry, MeshStandardMaterial, MeshBasicMaterial, PointsMaterial, CanvasTexture, AmbientLight,
  HemisphereLight, PointLight, SpotLight, AdditiveBlending, DoubleSide, SRGBColorSpace, ACESFilmicToneMapping,
  RepeatWrapping, Vector2, Vector3, MathUtils, WebGLRenderTarget, HalfFloatType,
} from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

/* ---------- Farben und Ablauf ---------- */
const MINT = new Color("#a9e4d7");
// Pro Abschnitt: Lichtfarbe und Tempo (BPM)
const STEPS = [
  { c: new Color("#a9e4d7"), bpm: 100 }, // Intro
  { c: new Color("#ff8a3d"), bpm: 95 },  // Latin
  { c: new Color("#2fe08a"), bpm: 106 }, // Afro
  { c: new Color("#f4e11c"), bpm: 100 }, // Dancehall
  { c: new Color("#bff3e6"), bpm: 104 }, // Finale
];
// Kamera: Position und Blickpunkt je Abschnitt (DJ steht bei -z, Publikum bei +z)
const SHOTS = [
  { p: [0, 3.5, 11.5], t: [0, 1.6, 0] },
  { p: [-3.9, 3.0, -2.9], t: [-2.3, 1.0, 0.1] },
  { p: [0.25, 4.4, -2.1], t: [0, 0.95, 0.2] },
  { p: [4.1, 1.75, -2.3], t: [2.3, 1.05, 0.1] },
  { p: [0, 4.2, 14], t: [0, 2.3, 0] },
];

export function initBooth(section, opts = {}) {
  const canvas = section.querySelector("canvas");
  const RM = opts.reducedMotion;
  const mobile = matchMedia("(max-width: 760px)").matches || matchMedia("(pointer: coarse)").matches;

  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  } catch (e) {
    return null; // kein WebGL: die Seite zeigt den Fallback
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, mobile ? 1.4 : 1.25));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new Scene();
  scene.background = new Color("#0a1716");
  scene.fog = new FogExp2("#0a1716", 0.045);
  const cam = new PerspectiveCamera(42, 1, 0.1, 120);

  /* ---------- Licht ---------- */
  scene.add(new AmbientLight("#9fd8cc", 0.35));
  scene.add(new HemisphereLight("#cfeee7", "#0a1716", 0.45));
  const key = new SpotLight("#ffffff", 60, 18, Math.PI / 6, 0.6, 1.4);
  key.position.set(0, 6.5, 2.5); key.target.position.set(0, 1, 0);
  scene.add(key, key.target);
  const wash = new PointLight(MINT.clone(), 25, 14, 1.6); wash.position.set(0, 3.2, -2.2); scene.add(wash);
  const front = new PointLight("#ffffff", 14, 12, 1.6); front.position.set(0, 2.4, 4.5); scene.add(front);

  /* ---------- Materialien ---------- */
  const mBody = new MeshStandardMaterial({ color: "#0f1c1c", metalness: 0.55, roughness: 0.45 });
  const mTop = new MeshStandardMaterial({ color: "#1b2b2b", metalness: 0.5, roughness: 0.35 });
  const mMetal = new MeshStandardMaterial({ color: "#8fa6a3", metalness: 0.9, roughness: 0.25 });
  const mKnob = new MeshStandardMaterial({ color: "#d7e6e3", metalness: 0.3, roughness: 0.4 });
  const mBlack = new MeshStandardMaterial({ color: "#050909", metalness: 0.2, roughness: 0.8 });
  const glow = (c) => new MeshBasicMaterial({ color: c, toneMapped: false });
  const accentMats = []; // Materialien, die die Abschnittsfarbe übernehmen
  const accent = (strength = 1) => { const m = glow(MINT.clone().multiplyScalar(strength)); m.userData.k = strength; accentMats.push(m); return m; };

  const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };
  const tex = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t; };

  /* ---------- Pult ---------- */
  const rig = new Group(); scene.add(rig);
  const booth = new Mesh(new BoxGeometry(8, 0.92, 2.8), mBody); booth.position.y = 0.46; rig.add(booth);
  // Frontblende mit Schriftzug, leuchtet im Takt
  const frontTex = tex(1024, 128, (g, w, h) => {
    g.fillStyle = "#081211"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(169,228,215,.35)"; g.lineWidth = 2;
    for (let x = 0; x < w; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 40, h); g.stroke(); }
    g.fillStyle = "#ffffff"; g.font = "900 64px Anton, Impact, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("DJ  JOMA", w / 2, h / 2 + 4);
  });
  const frontMat = new MeshBasicMaterial({ map: frontTex, toneMapped: false });
  const frontPanel = new Mesh(new PlaneGeometry(8, 0.9), frontMat); frontPanel.position.set(0, 0.46, 1.401); rig.add(frontPanel);
  const strip = new Mesh(new BoxGeometry(8, 0.03, 0.03), accent(1.4)); strip.position.set(0, 0.9, 1.41); rig.add(strip);
  const strip2 = strip.clone(); strip2.position.y = 0.03; rig.add(strip2);

  // Plattenteller-Beschriftung
  const labelTex = tex(256, 256, (g, w) => {
    const m = w / 2; g.fillStyle = "#0b1414"; g.fillRect(0, 0, w, w);
    for (let r = 40; r < 126; r += 3) { g.strokeStyle = `rgba(255,255,255,${0.03 + (r % 9) * 0.006})`; g.beginPath(); g.arc(m, m, r, 0, 7); g.stroke(); }
    g.fillStyle = "#a9e4d7"; g.beginPath(); g.arc(m, m, 38, 0, 7); g.fill();
    g.fillStyle = "#0b1414"; g.font = "900 22px Anton, Impact, sans-serif"; g.textAlign = "center"; g.fillText("JOMA", m, m + 8);
    g.fillStyle = "#ffffff"; g.fillRect(m - 2, 8, 4, 30); // Markierung, damit man das Drehen sieht
  });
  // Wellenform fürs Display
  const waveTex = tex(1024, 128, (g, w, h) => {
    g.fillStyle = "#03100e"; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 3) {
      const v = Math.abs(Math.sin(x * 0.031) * Math.sin(x * 0.0071) + 0.35 * Math.sin(x * 0.19));
      const bar = 8 + v * (h * 0.42); g.fillStyle = x % 96 < 3 ? "#ffffff" : "#a9e4d7"; g.fillRect(x, h / 2 - bar, 2, bar * 2);
    }
  });
  waveTex.wrapS = RepeatWrapping; waveTex.repeat.x = 0.5;

  const jogs = [], ledRings = [], pitchKnobs = [], screens = [];
  const makeDeck = (x) => {
    const d = new Group(); d.position.set(x, 0, 0); rig.add(d);
    d.add(at(new Mesh(new BoxGeometry(1.9, 0.14, 2.45), mTop), 0, 0.99, 0));
    // Jogwheel
    const jog = new Group(); jog.position.set(0, 1.07, -0.12); d.add(jog);
    jog.add(new Mesh(new CylinderGeometry(0.72, 0.74, 0.05, 64), mMetal));
    const plat = new Mesh(new CylinderGeometry(0.64, 0.64, 0.07, 64), [mBlack, new MeshBasicMaterial({ map: labelTex }), mBlack]);
    plat.position.y = 0.01; jog.add(plat); jogs.push(plat);
    const ring = new Mesh(new TorusGeometry(0.69, 0.014, 8, 96), accent(1.6)); ring.rotation.x = Math.PI / 2; ring.position.y = 0.035; jog.add(ring); ledRings.push(ring);
    // Display (zum DJ geneigt)
    const scr = new Group(); scr.position.set(0, 1.2, 0.88); scr.rotation.x = -0.95; d.add(scr);
    scr.add(new Mesh(new BoxGeometry(1.36, 0.66, 0.06), mBody));
    const wmat = new MeshBasicMaterial({ map: waveTex, toneMapped: false, side: DoubleSide });
    const w = new Mesh(new PlaneGeometry(1.24, 0.54), wmat); w.position.z = -0.035; w.rotation.y = Math.PI; scr.add(w); screens.push(wmat);
    // Play / Cue
    const play = new Mesh(new CylinderGeometry(0.11, 0.11, 0.04, 32), glow("#3dff9a")); play.position.set(-0.6, 1.07, -0.98); d.add(play);
    const cue = new Mesh(new CylinderGeometry(0.11, 0.11, 0.04, 32), glow("#ff9a3d")); cue.position.set(-0.6, 1.07, -0.7); d.add(cue);
    play.userData.blink = true; d.userData.play = play;
    // Pitch-Fader
    const slot = new Mesh(new BoxGeometry(0.06, 0.02, 1.0), mBlack); slot.position.set(0.76, 1.065, -0.1); d.add(slot);
    const pk = new Mesh(new BoxGeometry(0.16, 0.06, 0.1), mKnob); pk.position.set(0.76, 1.09, -0.1); d.add(pk); pitchKnobs.push(pk);
    // Hot-Cue-Pads
    for (let i = 0; i < 8; i++) { const pad = new Mesh(new BoxGeometry(0.15, 0.03, 0.12), accent(0.9)); pad.position.set(-0.52 + i * 0.15, 1.07, 0.55); d.add(pad); }
    return d;
  };
  const deckL = makeDeck(-2.3), deckR = makeDeck(2.3);

  // Mixer
  const mixer = new Group(); rig.add(mixer);
  mixer.add(at(new Mesh(new BoxGeometry(1.5, 0.16, 2.45), mTop), 0, 1.0, 0));
  const chX = [-0.5, -0.17, 0.17, 0.5];
  const knobGeo = new CylinderGeometry(0.06, 0.07, 0.07, 20);
  const knobs = [];
  chX.forEach((x) => [0.95, 0.72, 0.49, 0.26].forEach((z) => { const k = new Mesh(knobGeo, mKnob); k.position.set(x, 1.11, z); mixer.add(k); knobs.push(k); }));
  const faders = [];
  chX.forEach((x) => {
    const s = new Mesh(new BoxGeometry(0.05, 0.02, 0.6), mBlack); s.position.set(x, 1.085, -0.55); mixer.add(s);
    const f = new Mesh(new BoxGeometry(0.15, 0.07, 0.09), mKnob); f.position.set(x, 1.11, -0.55); mixer.add(f); faders.push(f);
  });
  const xs = new Mesh(new BoxGeometry(0.7, 0.02, 0.05), mBlack); xs.position.set(0, 1.085, -1.05); mixer.add(xs);
  const xfader = new Mesh(new BoxGeometry(0.09, 0.07, 0.16), mKnob); xfader.position.set(0, 1.11, -1.05); mixer.add(xfader);
  // VU-Meter: 4 Kanäle × 10 Segmente
  const VU_N = 10, vuGeo = new BoxGeometry(0.07, 0.02, 0.028);
  const vu = new InstancedMesh(vuGeo, new MeshBasicMaterial({ toneMapped: false }), chX.length * VU_N);
  const dummy = new Object3D(), col = new Color();
  chX.forEach((x, ci) => { for (let i = 0; i < VU_N; i++) { dummy.position.set(x + 0.12, 1.095, -0.02 + i * 0.034); dummy.updateMatrix(); vu.setMatrixAt(ci * VU_N + i, dummy.matrix); vu.setColorAt(ci * VU_N + i, col.set("#122")); } });
  mixer.add(vu);

  // Kopfhörer neben dem linken Deck
  const phones = new Group(); phones.position.set(-3.65, 0.98, -0.45); phones.rotation.set(-Math.PI / 2, 0, 0.5); rig.add(phones);
  const band = new Mesh(new TorusGeometry(0.28, 0.035, 10, 32, Math.PI), mBlack); phones.add(band);
  [-0.28, 0.28].forEach((x) => { const cup = new Mesh(new CylinderGeometry(0.12, 0.12, 0.09, 24), mBody); cup.rotation.z = Math.PI / 2; cup.position.set(x, -0.02, 0); phones.add(cup); });

  /* ---------- Boxen ---------- */
  const woofers = [];
  [-5.3, 5.3].forEach((x) => {
    const s = new Group(); s.position.set(x, 0, 0.4); s.rotation.y = x > 0 ? -0.18 : 0.18; scene.add(s);
    s.add(at(new Mesh(new BoxGeometry(1.2, 2.8, 1.0), mBody), 0, 1.4, 0));
    [[0.85, 0.42], [1.85, 0.24], [2.45, 0.11]].forEach(([y, r], i) => {
      const cone = new Mesh(new CylinderGeometry(r, r * 0.55, 0.12, 40, 1, true), mBlack); cone.rotation.x = Math.PI / 2; cone.position.set(0, y, 0.5); s.add(cone);
      const ring = new Mesh(new TorusGeometry(r, 0.025, 8, 48), mMetal); ring.position.set(0, y, 0.51); s.add(ring);
      if (i === 0) woofers.push(cone);
    });
    const led = new Mesh(new BoxGeometry(1.0, 0.03, 0.02), accent(1.2)); led.position.set(0, 0.2, 0.51); s.add(led);
  });

  /* ---------- LED-Wand hinter dem DJ ---------- */
  const WX = mobile ? 28 : 44, WY = mobile ? 12 : 18, cell = 0.24;
  const wall = new InstancedMesh(new PlaneGeometry(cell * 0.86, cell * 0.86), new MeshBasicMaterial({ toneMapped: false }), WX * WY);
  for (let y = 0, i = 0; y < WY; y++) for (let x = 0; x < WX; x++, i++) { dummy.position.set((x - WX / 2 + 0.5) * cell, 0.6 + y * cell, -3.4); dummy.updateMatrix(); wall.setMatrixAt(i, dummy.matrix); wall.setColorAt(i, col.set("#000")); }
  scene.add(wall);

  /* ---------- Traverse mit Moving Heads ---------- */
  const truss = new Mesh(new BoxGeometry(13, 0.16, 0.16), mMetal); truss.position.set(0, 5.6, -1); scene.add(truss);
  const beams = [], heads = [];
  const beamGeo = new ConeGeometry(0.55, 9, 24, 1, true); beamGeo.translate(0, -4.5, 0);
  for (let i = 0; i < 6; i++) {
    const h = new Group(); h.position.set(-5 + i * 2, 5.45, -1); scene.add(h); heads.push(h);
    h.add(new Mesh(new CylinderGeometry(0.16, 0.2, 0.3, 16), mBody));
    const bm = new MeshBasicMaterial({ color: MINT.clone(), transparent: true, opacity: 0.08, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false });
    const b = new Mesh(beamGeo, bm); h.add(b); beams.push(b);
  }

  /* ---------- Laser ---------- */
  const lasers = new Group(); lasers.position.set(0, 3.2, -3.2); scene.add(lasers);
  const lgeo = new CylinderGeometry(0.006, 0.02, 26, 6, 1, true); lgeo.translate(0, 13, 0); lgeo.rotateX(Math.PI / 2);
  const laserList = [];
  for (let i = 0; i < (mobile ? 10 : 16); i++) {
    const m = new Mesh(lgeo, new MeshBasicMaterial({ color: MINT.clone(), transparent: true, opacity: 0.55, blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
    lasers.add(m); laserList.push(m);
  }

  /* ---------- Boden, Crowd, Dunst ---------- */
  const floor = new Mesh(new PlaneGeometry(80, 80), new MeshStandardMaterial({ color: "#0b1514", metalness: 0.7, roughness: 0.35 }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const CN = mobile ? 70 : 150;
  const bodyGeo = new CylinderGeometry(0.2, 0.26, 1.1, 10); bodyGeo.translate(0, 0.55, 0);
  const headGeo = new SphereGeometry(0.16, 12, 10); headGeo.translate(0, 1.32, 0);
  const crowdMat = new MeshStandardMaterial({ color: "#0d1a19", roughness: 0.9 });
  const crowdB = new InstancedMesh(bodyGeo, crowdMat, CN), crowdH = new InstancedMesh(headGeo, crowdMat, CN);
  const people = [];
  for (let i = 0; i < CN; i++) {
    const z = 2.9 + ((i * 37) % 50) / 10, x = (((i * 53) % 120) / 10 - 6) * (0.7 + z / 18);
    const xx = Math.abs(x) < 1.6 && z < 5.5 ? x + Math.sign(x || 1) * 1.8 : x;
    people.push({ x: xx, z, s: 0.78 + ((i * 17) % 22) / 100, ph: (i * 0.618) % 1 });
  }
  scene.add(crowdB, crowdH);
  const PN = mobile ? 500 : 1400, pos = new Float32Array(PN * 3);
  for (let i = 0; i < PN; i++) { pos[i * 3] = ((i * 97) % 300) / 10 - 15; pos[i * 3 + 1] = ((i * 61) % 80) / 10; pos[i * 3 + 2] = ((i * 43) % 240) / 10 - 8; }
  const pg = new BufferGeometry(); pg.setAttribute("position", new BufferAttribute(pos, 3));
  const dust = new Points(pg, new PointsMaterial({ color: "#cfeee7", size: 0.035, transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false }));
  scene.add(dust);

  /* ---------- Nachbearbeitung (Glow) ---------- */
  const bloomOn = !mobile;
  let composer = null, bloom = null;
  if (bloomOn) {
    composer = new EffectComposer(renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }));
    composer.addPass(new RenderPass(scene, cam));
    bloom = new UnrealBloomPass(new Vector2(256, 256), 0.6, 0.5, 0.28);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  /* ---------- Größe ---------- */
  let api = null; // wird unten gesetzt; size() darf start() erst danach aufrufen
  const size = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    cam.aspect = w / h; cam.fov = w / h < 0.8 ? 58 : 42; cam.updateProjectionMatrix();
    if (composer) composer.setSize(w, h);
    if (RM && api) start(); // ohne Animation: nach jeder Größenänderung einmal neu zeichnen
  };
  size();
  const ro = new ResizeObserver(size); ro.observe(canvas);

  /* ---------- Steuerung ---------- */
  let progress = opts.progress || 0, shown = progress, visible = opts.visible ?? true, running = false, last = 0, t = 0, beatT = 0;
  let mx = 0, my = 0, sx = 0, sy = 0;
  if (!RM) addEventListener("pointermove", (e) => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; }, { passive: true });
  const curColor = MINT.clone(), tmp = new Color(), pA = new Vector3(), pB = new Vector3(), tA = new Vector3(), tB = new Vector3(), look = new Vector3();
  const ease = (x) => x * x * (3 - 2 * x);

  const frame = (now) => {
    if (!visible) { running = false; return; }
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    if (!RM) t += dt;
    shown += (progress - shown) * Math.min(1, dt * 4 || 1);
    // Abschnitt und Zwischenwert
    const f = MathUtils.clamp((MathUtils.clamp(shown, 0, 1) * SHOTS.length - 0.5) / (SHOTS.length - 1), 0, 1) * (SHOTS.length - 1), i0 = Math.min(SHOTS.length - 2, Math.floor(f)), k = ease(f - i0);
    const close = Math.min(1, Math.max(0, 1 - Math.abs(f - 2) / 1.2)); // 1 = mitten in den Nahaufnahmen
    pA.fromArray(SHOTS[i0].p); pB.fromArray(SHOTS[i0 + 1].p); tA.fromArray(SHOTS[i0].t); tB.fromArray(SHOTS[i0 + 1].t);
    sx += (mx - sx) * 0.05; sy += (my - sy) * 0.05;
    cam.position.lerpVectors(pA, pB, k); cam.position.x += sx * 0.8; cam.position.y -= sy * 0.4;
    look.lerpVectors(tA, tB, k); cam.lookAt(look);
    // Farbe und Tempo
    const stepIdx = Math.round(f), st = STEPS[stepIdx];
    tmp.copy(STEPS[i0].c).lerp(STEPS[i0 + 1].c, k); curColor.lerp(tmp, 0.08);
    const bpm = MathUtils.lerp(STEPS[i0].bpm, STEPS[i0 + 1].bpm, k);
    beatT += RM ? 0 : dt * bpm / 60;
    const ph = beatT % 1, kick = RM ? 0.15 : Math.exp(-ph * 7), bar = Math.floor(beatT) % 4;

    accentMats.forEach((m) => m.color.copy(curColor).multiplyScalar(m.userData.k * (0.75 + kick * 0.6)));
    wash.color.copy(curColor); wash.intensity = (14 + kick * 30) * (1 - close * 0.5);
    key.color.copy(curColor).lerp(tmp.set("#ffffff"), 0.6); key.intensity = 60 * (1 - close * 0.55);
    frontMat.color.setScalar(0.7 + kick * 0.5);

    // Decks
    jogs.forEach((j, n) => { j.rotation.y -= dt * (RM ? 0 : 3.49) * (n ? 1.02 : 1); });
    screens.forEach((m) => { m.map.offset.x += dt * 0.08; m.color.copy(curColor).lerp(tmp.set("#ffffff"), 0.5); });
    pitchKnobs.forEach((p, n) => { p.position.z = -0.1 + Math.sin(t * 0.4 + n) * 0.3; });
    [deckL, deckR].forEach((d) => { d.userData.play.material.color.setScalar(ph < 0.5 ? 1 : 0.25).multiply(tmp.set("#3dff9a")); });
    // Mixer
    faders.forEach((fd, n) => { fd.position.z = -0.55 + Math.sin(t * 0.6 + n * 1.3) * 0.22; });
    xfader.position.x = Math.sin(t * 0.35) * 0.28;
    knobs.forEach((kn, n) => { kn.rotation.y = Math.sin(t * 0.5 + n) * 1.2; });
    for (let c = 0; c < 4; c++) {
      const lvl = Math.round((0.35 + 0.65 * Math.abs(Math.sin(beatT * Math.PI + c * 0.7)) * (0.55 + kick * 0.45)) * VU_N);
      for (let s = 0; s < VU_N; s++) vu.setColorAt(c * VU_N + s, s < lvl ? col.set(s > 7 ? "#ff5a4a" : s > 5 ? "#f4e11c" : "#3dff9a") : col.set("#0f1d1d"));
    }
    vu.instanceColor.needsUpdate = true;
    // Boxen pumpen
    woofers.forEach((w) => w.scale.set(1, 1 + kick * 0.5, 1));
    // LED-Wand: Wellen in der Abschnittsfarbe
    for (let y = 0, i = 0; y < WY; y++) for (let x = 0; x < WX; x++, i++) {
      const v = 0.5 + 0.5 * Math.sin(x * 0.35 - t * 2.4 + Math.sin(y * 0.4 + t) * 1.5);
      const eq = y < (WY * (0.3 + 0.7 * Math.abs(Math.sin(x * 0.7 + beatT * 1.7)))) * (0.4 + kick * 0.6) ? 1 : 0.12;
      col.copy(curColor).multiplyScalar((stepIdx === 2 ? eq : v) * (0.22 + kick * 0.6)); wall.setColorAt(i, col);
    }
    wall.instanceColor.needsUpdate = true;
    // Moving Heads und Laser
    heads.forEach((h, n) => { h.rotation.z = Math.sin(t * 0.9 + n * 0.8) * 0.55; h.rotation.x = 0.35 + Math.sin(t * 0.7 + n) * 0.3; });
    const wide = Math.max(0, 1 - Math.min(f, SHOTS.length - 1 - f) / 0.6); // 1 = Intro/Finale
    beams.forEach((b, n) => { b.visible = wide > 0.01; b.material.color.copy(curColor); b.material.opacity = (0.045 + kick * 0.07 + (n % 2 === bar % 2 ? 0.025 : 0)) * wide; });
    const lOn = (stepIdx >= 2 ? 1 : stepIdx === 0 ? 0.5 : 0.25) * (1 - close * 0.9);
    laserList.forEach((l, n) => {
      const a = (n / (laserList.length - 1) - 0.5) * 1.5;
      l.rotation.set(-0.12 + Math.sin(t * 1.3 + n * 0.4) * 0.12, a + Math.sin(t * 0.8) * 0.25, 0);
      l.material.color.copy(n % 3 === 0 ? tmp.set("#ffffff") : curColor); l.material.opacity = (0.25 + kick * 0.5) * lOn;
    });
    // Crowd hüpft im Takt
    people.forEach((p, n) => {
      const jump = Math.max(0, Math.sin((beatT + p.ph * 0.3) * Math.PI * 2)) * 0.14 * p.s;
      dummy.position.set(p.x, jump, p.z); dummy.scale.setScalar(p.s); dummy.rotation.y = Math.sin(t + n) * 0.2; dummy.updateMatrix();
      crowdB.setMatrixAt(n, dummy.matrix); crowdH.setMatrixAt(n, dummy.matrix);
    });
    crowdB.instanceMatrix.needsUpdate = true; crowdH.instanceMatrix.needsUpdate = true;
    dust.rotation.y = t * 0.015;
    if (bloom) bloom.strength = (0.5 + kick * 0.25) * (1 - close * 0.35);

    if (composer) composer.render(); else renderer.render(scene, cam);
    if (!RM) requestAnimationFrame(frame); else running = false;
  };
  const start = () => { if (!running && visible) { running = true; last = 0; requestAnimationFrame(frame); } };

  api = {
    setProgress(p) { if (p === progress) return; progress = p; if (RM) start(); },
    setVisible(v) { visible = v; if (v) start(); },
    dispose() { visible = false; ro.disconnect(); renderer.dispose(); },
  };
  start();
  return api;
}
