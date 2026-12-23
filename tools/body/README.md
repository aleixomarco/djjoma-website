# Körper des DJs aus dem Rocketbox-Avatar

Baut `public/models/dj-body.glb`, den Körper, den DJ JOMA in der 3D-Szene „Am Pult“ trägt. Der Kopf kommt aus
`tools/head` (Presskit-Foto), der Körper hier aus einem frei lizenzierten, realistischen 3D-Menschen.

Quelle: Avatar `Male_Adult_09` aus der [Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox)
(MIT-Lizenz; der Lizenztext liegt als `public/models/LICENSE-rocketbox.txt` neben dem Modell und muss dort bleiben).

So entsteht der Körper:
1. `textures.py`: T-Shirt schwarz wie auf dem Presskit-Foto, fremder Aufdruck vorn und ein Tattoo am Unterarm entfernt,
   alles in Graustufen (passend zum Schwarz-Weiß-Kopf), Jeans dunkler, Haut so hell wie JOMAs Gesicht im Bühnenlicht.
   Rauheit aus der Glanzkarte (Haut etwas glänzender, Baumwolle matt).
2. `build.js` (three.js im Browser): nur das Körper-Material bleibt (Kopf, Haar, Gesichtsknochen fallen weg),
   die Oberschenkel hängen danach an der Hüfte statt an der Wirbelsäule (wie bei Mixamo, sonst schwingen die Beine
   mit, wenn sich der Oberkörper zum Pult neigt), die Knochen heißen wie bei Mixamo (`Hips`, `Spine`, `LeftArm` …).
   Maßstab 1,80 m (mit dem weggelassenen Kopf gemessen), Füße auf 0, Gesicht nach +z.
3. `pack.mjs`: Texturen als WebP anhängen (Farbe und Normalen 1024 px, Rauheit 512 px), meshopt-Kompression.

Die Szene (`src/booth.src.js`) dreht die Gelenke um Achsen der Figur, nicht um die lokalen Achsen der Knochen, und
zeigt den Körper erst, wenn der Kopf sitzt.

## Neu bauen (vom Repository-Hauptordner aus)
```bash
git clone --depth 1 --filter=blob:none --sparse https://github.com/microsoft/Microsoft-Rocketbox tools/body/rocketbox
git -C tools/body/rocketbox sparse-checkout set --no-cone '/Assets/Avatars/Adults/Male_Adult_09/'
python3 -m venv tools/body/.venv && tools/body/.venv/bin/pip install numpy opencv-python-headless pillow
tools/body/.venv/bin/python tools/body/textures.py tools/body/rocketbox/Assets/Avatars/Adults/Male_Adult_09/Textures tools/body/out
npm i --no-save playwright @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
npx playwright install chromium   # nur falls noch kein Chromium für Playwright da ist
node tools/body/build.js tools/body/rocketbox/Assets/Avatars/Adults/Male_Adult_09/Export/Male_Adult_09.fbx tools/body/out/body-raw.glb
node tools/body/pack.mjs tools/body/out/body-raw.glb tools/body/out public/models/dj-body.glb
npm run build                     # neue Prüfsummen → Browser laden das neue Modell
```
Die Bereiche in `textures.py` (Aufdruck, Tattoo, T-Shirt, Ärmel, Jeans) sind Pixel-Koordinaten im UV-Layout dieses
Avatars. Für einen anderen Avatar müssen sie neu bestimmt und das Ergebnis in der Szene geprüft werden.
