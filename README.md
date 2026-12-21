# DJ JOMA · Booking-Website

Website für DJ JOMA (@djjoma18) unter djjoma.com, gehostet mit Cloudflare Pages (Projekt `djjoma`).

## Struktur
- `public/index.html` – die Seite (Porträt, 3D-Szene am Pult, Feed, Booking-Formular, Afro Vibes, Partner)
- `public/impressum.html`, `public/datenschutz.html`, `public/404.html` – Rechtstexte und Fehlerseite
- `public/img/`, `public/fonts/`, `public/models/` – Bilder, Schriften (Lizenzen liegen daneben) und 3D-Modelle
- `src/booth.src.js` – Quelltext der 3D-Szene, `npm run build` macht daraus `public/js/booth.js`
- `tools/head/` – Werkzeug, mit dem der 3D-Kopf aus dem Presskit-Foto entstanden ist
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

## Suchmaschinen
- djjoma.com ist freigegeben. Die Adressen auf pages.dev senden `X-Robots-Tag: noindex` (siehe `public/_headers`).
- Ändert sich die Domain: `public/index.html` (canonical, og:url, og:image, strukturierte Daten),
  `public/robots.txt` und `public/sitemap.xml` anpassen.
