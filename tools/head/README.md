# 3D-Kopf aus dem Presskit-Foto

Baut `public/models/head.glb` und `public/img/ci/head-tex.webp` – den Kopf, den DJ JOMA in der 3D-Szene „Am Pult“ trägt.
Das frontale Presskit-Foto ist dabei selbst die Oberfläche des Kopfes: Foto und Kopf sind eins.

So entsteht der Kopf:
1. Weiße Sticker-Kontur entfernen, Kopf gerade drehen (im Foto ~5° geneigt), angeschnittenes Haar oben aus dem Haar ergänzen.
2. MediaPipe Face Landmarker liefert 478 Gesichtspunkte mit Tiefe → echtes Relief von Stirn, Augen, Nase, Mund, Kinn.
   An der Nasenbasis wird das Relief geglättet, damit die Nasenfalte von schräg nicht verschmiert.
3. Schädel, Haar und Hals entstehen durch „Aufblasen“ der Kopfsilhouette (Poisson auf z²), der Hinterkopf ebenso;
   Scheitel und Halsschnitt sind geschlossen.
4. Ohren werden aus der Silhouette gelöst und als eigene, nach hinten geneigte Flächen gebaut.
5. Hinterkopf und Seiten bekommen Haar-, Fade- und Halsfarben aus dem Foto; der Fotorand blendet ringsum hinein.
   Stark gedehnte Flanken (Wange zum Ohr) bekommen nur den weichen Grundton, damit keine Streifen entstehen.
6. Ausgabe als glTF in Metern (Ursprung = Halsansatz, Gesicht nach +z, UV-Ursprung oben links), danach meshopt.
   Der Maßstab kommt aus dem Abstand der äußeren Augenwinkel (`EYE_CM`, 8,8 cm).

## Neu bauen (vom Repository-Hauptordner aus)
```bash
python3 -m venv tools/head/.venv && tools/head/.venv/bin/pip install mediapipe scipy pillow
curl -o tools/head/face_landmarker.task https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
tools/head/.venv/bin/python tools/head/build_head.py     # → tools/head/out/head.glb, head-tex.webp
npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
node tools/head/pack.mjs tools/head/out/head.glb public/models/head.glb
cp tools/head/out/head-tex.webp public/img/ci/head-tex.webp
npm run build                                            # neue Prüfsummen → Browser laden die neuen Dateien
```
MediaPipe bringt OpenCV selbst mit (kein zweites OpenCV-Paket installieren). Unter Linux braucht es
`libegl1 libgles2 libgl1 libglib2.0-0`.

Quelle: `src/joma-front.png` (Foto aus dem Presskit) und `src/joma-front-mask.png` (Freisteller).
Für ein anderes frontales Foto mit neutralem Blick folgt der Maßstab aus dem Augenabstand (`EYE_CM`). Viele andere
Werte sind aber in Foto-Pixeln auf dieses Bild (1080 × 745, Augenabstand ~172 px) abgestimmt (z. B. `PAD`, `BAND`,
Glättungen, Ohr-Erkennung): bei anderer Auflösung das Foto vorher so skalieren, dass der Augenabstand ähnlich ist,
oder die Werte nachjustieren – und das Ergebnis in der Szene prüfen.
