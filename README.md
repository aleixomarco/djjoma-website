# DJ JOMA · Booking-Website

Website für DJ JOMA (@djjoma18) unter djjoma.com, gehostet mit Cloudflare Pages (Projekt `djjoma`).

## Struktur
- `public/index.html` – die Seite (Porträt, 3D-Szene am Pult, Feed, Booking-Formular, Afro Vibes, Partner)
- `public/impressum.html`, `public/datenschutz.html`, `public/404.html` – Rechtstexte und Fehlerseite
- `public/img/`, `public/fonts/`, `public/models/` – Bilder, Schriften (Lizenzen liegen daneben) und 3D-Modelle
- `src/booth.src.js` – Quelltext der 3D-Szene, `npm run build` macht daraus `public/js/booth.<prüfsumme>.js` und legt
  Modelle und Texturen der Szene zusätzlich unter Namen mit Prüfsumme ab (siehe `scripts/build.mjs`, warum)
- `tools/head/` – Werkzeug, mit dem der 3D-Kopf aus dem Presskit-Foto entstanden ist
- `tools/body/` – Werkzeug für den Körper des DJs (Rocketbox-Avatar, MIT-Lizenz: schwarzes T-Shirt, ohne eigenen Kopf)
- `functions/api/anfrage.js` – Formular-Versand über Resend (`POST /api/anfrage`)

## Cloudflare Pages
- Produktionszweig `main`, Ausgabeordner `public`
- Einstellungen → Variablen und Geheimnisse:
  - `RESEND_API_KEY` (Geheimnis) – eigener Schlüssel „djjoma“ aus dem Resend-Konto von idB, Sending access für idbranding.de
  - `MAIL_FROM` = `DJ JOMA Website <formular@idbranding.de>` (Absender-Domain, die bei Resend bestätigt ist)
  - `ALLOWED_ORIGINS` = `https://djjoma.com, https://www.djjoma.com`
  - `MAIL_TO` (optional) – Standard ist dj18joma@gmx.de
- Geänderte Variablen gelten erst nach der nächsten Veröffentlichung.
- Domains: `djjoma.com` und `www.djjoma.com`

## Termine
- JOMA trägt neue Auftritte unter `https://djjoma.com/termine-eintragen` ein (Passwort nötig). Sie erscheinen nach wenigen
  Minuten auf der Startseite unter „Live erleben“; vergangene Termine blendet die Seite von selbst aus.
- Technik: `functions/api/termine.js` speichert die Termine im KV-Namespace mit der Bindung `TERMINE`.
- Einmalig einrichten (Cloudflare → Workers & Pages → djjoma → Einstellungen):
  - Bindung „KV-Namespace“ mit dem Variablennamen `TERMINE` (Namespace z. B. `djjoma-termine`)
  - `TERMINE_PASSWORT` (Geheimnis) – das Passwort für JOMA, mindestens 16 zufällige Zeichen (im Passwort-Manager speichern)
  - danach neu veröffentlichen

## Suchmaschinen
- djjoma.com ist freigegeben. Die Adressen auf pages.dev senden `X-Robots-Tag: noindex` (siehe `public/_headers`).
- Ändert sich die Domain: `public/index.html` (canonical, og:url, og:image, strukturierte Daten),
  `public/robots.txt` und `public/sitemap.xml` anpassen.
