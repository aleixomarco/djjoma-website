# DJ JOMA · Booking-Website

Website für DJ JOMA (@djjoma18) unter djjoma.com, gehostet mit Cloudflare Pages.
Kein Build-Schritt: `public/` wird so veröffentlicht, wie es ist. Erstellt von idB – Digital Business.

## Struktur
- `public/index.html` – die Seite (Profil, Buttons, Booking-Formular, Feed, Live)
- `public/impressum.html`, `public/datenschutz.html` – Rechtstexte mit **gelb markierten Platzhaltern**
- `public/img/`, `public/fonts/` – Bilder und Schrift (Nunito, OFL-Lizenz liegt daneben)
- `functions/api/anfrage.js` – Formular-Versand über Resend (`POST /api/anfrage`)

## Cloudflare Pages einrichten
1. Workers & Pages → Erstellen → Pages → Mit Git verbinden → dieses Repository wählen
2. Projektname: `djjoma`, Produktionszweig: `main`
3. Framework preset: **None**, Build command: *(leer)*, Build output directory: **public**
4. Root directory: *(leer lassen)*
5. Einstellungen → Variablen und Geheimnisse:
   - `RESEND_API_KEY` (Geheimnis) – derselbe Schlüssel wie bei idbranding.de
   - `MAIL_FROM` = `DJ JOMA Website <formular@idbranding.de>` (bis djjoma.com bei Resend bestätigt ist)
   - `ALLOWED_ORIGINS` = `https://djjoma.com, https://www.djjoma.com`
   - `MAIL_TO` (optional) – Standard ist dj18joma@gmx.de
6. Benutzerdefinierte Domains → `djjoma.com` und `www.djjoma.com` hinzufügen

## Vor dem Livegang
- In `public/_headers` die Zeile `X-Robots-Tag: noindex` löschen, damit Google die Seite findet
- Impressum und Datenschutz mit JOMAs Angaben füllen (alle gelben `[…]`-Stellen) und prüfen lassen
- Domain ist `djjoma.com`. Ändert sie sich: in `public/index.html` (canonical, og:image),
  `public/robots.txt` und `public/sitemap.xml` anpassen
