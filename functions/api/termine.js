/**
 * Cloudflare Pages Function: Termine von DJ JOMA
 *   GET  /api/termine   öffentlich: die kommenden Termine (für die Startseite)
 *   POST /api/termine   Verwaltung über /termine-eintragen, nur mit Passwort:
 *                       { passwort, aktion: "liste" | "neu" | "loeschen", termin?, id? }
 *
 * Einstellungen (Cloudflare → Workers & Pages → djjoma → Einstellungen):
 *   Bindung "KV-Namespace"  TERMINE            Speicher für die Termine
 *   TERMINE_PASSWORT        (Geheimnis!)       Passwort für die Seite /termine-eintragen
 * Nach dem Anlegen einmal neu veröffentlichen, sonst kennt die Funktion beides nicht.
 */

const PREFIX = "termin:"; // jeder Termin unter eigenem Schlüssel: kein Überschreiben, Löschen ist eindeutig
const MAX_TERMINE = 100;
const MAX_BODY_BYTES = 4_000;
const PUBLIC_LIMIT = 20;
const KEEP_PAST_DAYS = 30; // vergangene Termine noch so lange in der Verwaltung zeigen

const json = (status, data, extraHeaders = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });

/** Heutiges Datum in Deutschland als JJJJ-MM-TT */
function today(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(d)
      .map((x) => [x.type, x.value])
  );
  return `${p.year}-${p.month}-${p.day}`;
}

const byDate = (a, b) => (a.datum + (a.uhrzeit || "")).localeCompare(b.datum + (b.uhrzeit || ""));
const isTermin = (t) => t && typeof t === "object" && typeof t.datum === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t.datum) && typeof t.id === "string";

/** Text säubern: nur Zeichenketten, keine Steuer- oder Richtungszeichen, Länge nach Zeichen begrenzen */
function clean(v, max) {
  if (typeof v !== "string") return "";
  const s = v.normalize("NFC")
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(s).slice(0, max).join("").trim();
}

/** Alle gespeicherten Termine (Daten stehen in den Metadaten, sonst im Wert) */
async function load(env) {
  const out = [];
  let cursor;
  do {
    const page = await env.TERMINE.list({ prefix: PREFIX, cursor });
    for (const k of page.keys) {
      let t = k.metadata;
      if (!isTermin(t)) {
        try { t = JSON.parse((await env.TERMINE.get(k.name)) || "null"); } catch (_) { t = null; }
      }
      if (isTermin(t)) out.push(t);
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return out.sort(byDate);
}

async function save(env, t) {
  const value = JSON.stringify(t);
  const small = new TextEncoder().encode(value).length <= 1000;
  await env.TERMINE.put(PREFIX + t.id, value, small ? { metadata: t } : undefined);
}

/** Passwort prüfen, ohne über die Laufzeit etwas zu verraten */
async function passwordOk(given, env) {
  const expected = env.TERMINE_PASSWORT || "";
  if (!expected || typeof given !== "string" || !given || given.length > 500) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
    crypto.subtle.digest("SHA-256", enc.encode(given)),
  ]);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** Neuen Termin prüfen. Gibt [termin, null] oder [null, fehlerfeld] zurück. */
function parseTermin(t) {
  if (!t || typeof t !== "object") return [null, "termin"];
  const datum = typeof t.datum === "string" ? t.datum.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) return [null, "datum"];
  const d = new Date(`${datum}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== datum) return [null, "datum"];
  if (datum < today()) return [null, "vergangen"];
  if (datum > today(3 * 366)) return [null, "datum"];
  const uhrzeit = typeof t.uhrzeit === "string" ? t.uhrzeit.trim() : "";
  if (uhrzeit && !/^([01]\d|2[0-3]):[0-5]\d$/.test(uhrzeit)) return [null, "uhrzeit"];
  const titel = clean(t.titel, 80);
  if (!titel) return [null, "titel"];
  const stadt = clean(t.stadt, 60);
  if (!stadt) return [null, "stadt"];
  const location = clean(t.location, 80);
  let link = clean(t.link, 300).replace(/\s/g, "");
  if (link) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(link) && !/^https?:\/\//i.test(link)) return [null, "link"]; // mailto:, tel:, javascript: …
    if (!/^https?:\/\//i.test(link)) link = `https://${link}`;
    try {
      const u = new URL(link);
      if (u.protocol !== "https:" && u.protocol !== "http:") return [null, "link"];
      if (u.username || u.password || !u.hostname.includes(".")) return [null, "link"];
      link = u.href;
    } catch (_) {
      return [null, "link"];
    }
  }
  return [{ id: crypto.randomUUID().replace(/-/g, "").slice(0, 12), datum, uhrzeit, titel, location, stadt, link }, null];
}

const publicView = (t) => ({ id: t.id, datum: t.datum, uhrzeit: t.uhrzeit || "", titel: t.titel || "", location: t.location || "", stadt: t.stadt || "", link: t.link || "" });

// Die öffentliche Liste wird pro Cloudflare-Standort 5 Minuten zwischengespeichert. Grund: Im kostenlosen
// Tarif erlaubt KV nur 1.000 Listen-Abrufe pro Tag; ohne Zwischenspeicher wäre das bei vielen Besuchern zu wenig.
const EDGE_TTL = 300;
const cacheKey = (request) => new Request(new URL("/api/termine", request.url).toString(), { method: "GET" });
const edgeCache = () => (typeof caches !== "undefined" && caches.default ? caches.default : null);

export async function onRequestGet({ request, env, waitUntil }) {
  if (!env.TERMINE) return json(200, { termine: [] }, { "Cache-Control": "public, max-age=60" });
  const cache = edgeCache();
  if (cache) {
    const hit = await cache.match(cacheKey(request));
    if (hit) {
      const res = new Response(hit.body, hit);
      res.headers.set("Cache-Control", "public, max-age=60");
      return res;
    }
  }
  let list;
  try {
    list = await load(env);
  } catch (e) {
    console.error("Termine: Lesen fehlgeschlagen", e);
    return json(502, { termine: [] });
  }
  const from = today();
  const termine = list.filter((t) => t.datum >= from).slice(0, PUBLIC_LIMIT).map(publicView);
  if (cache) {
    const put = cache.put(cacheKey(request), json(200, { termine }, { "Cache-Control": `public, max-age=${EDGE_TTL}` }));
    if (typeof waitUntil === "function") waitUntil(put); else await put;
  }
  return json(200, { termine }, { "Cache-Control": "public, max-age=60" });
}

export async function onRequestPost({ request, env }) {
  // Nur von der eigenen Seite aus
  const origin = request.headers.get("Origin");
  if (!origin || origin !== new URL(request.url).origin) return json(403, { ok: false, error: "origin" });
  if (!env.TERMINE || !env.TERMINE_PASSWORT) return json(503, { ok: false, error: "nicht_eingerichtet" });
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY_BYTES) return json(413, { ok: false, error: "zu_gross" });

  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return json(413, { ok: false, error: "zu_gross" });
  let body;
  try {
    body = JSON.parse(raw);
  } catch (_) {
    return json(400, { ok: false, error: "bad_request" });
  }
  if (!body || typeof body !== "object") return json(400, { ok: false, error: "bad_request" });

  if (!(await passwordOk(body.passwort, env))) {
    await new Promise((r) => setTimeout(r, 600)); // Raten etwas bremsen; Schutz ist das lange Passwort
    return json(401, { ok: false, error: "passwort" });
  }

  let list;
  try {
    list = await load(env);
    // Alte Termine aufräumen
    const keepFrom = today(-KEEP_PAST_DAYS);
    const old = list.filter((t) => t.datum < keepFrom);
    await Promise.all(old.map((t) => env.TERMINE.delete(PREFIX + t.id)));
    list = list.filter((t) => t.datum >= keepFrom);
  } catch (e) {
    console.error("Termine: Lesen fehlgeschlagen", e);
    return json(502, { ok: false, error: "speicher" });
  }

  try {
    if (body.aktion === "neu") {
      const [termin, field] = parseTermin(body.termin);
      if (!termin) return json(422, { ok: false, error: field });
      if (list.length >= MAX_TERMINE) return json(422, { ok: false, error: "zu_viele" });
      await save(env, termin);
      list = [...list.filter((t) => t.id !== termin.id), termin];
    } else if (body.aktion === "loeschen") {
      const id = typeof body.id === "string" ? body.id.replace(/[^a-z0-9]/gi, "").slice(0, 40) : "";
      if (!id) return json(400, { ok: false, error: "bad_request" });
      await env.TERMINE.delete(PREFIX + id); // gibt es den Termin schon nicht mehr, ist das auch in Ordnung
      list = list.filter((t) => t.id !== id);
    } else if (body.aktion !== "liste") {
      return json(400, { ok: false, error: "bad_request" });
    }
  } catch (e) {
    console.error("Termine: Speichern fehlgeschlagen", e);
    return json(502, { ok: false, error: "speicher" });
  }
  // Zwischenspeicher an diesem Standort leeren, damit die Änderung hier sofort sichtbar ist
  if ((body.aktion === "neu" || body.aktion === "loeschen") && edgeCache()) {
    try { await edgeCache().delete(cacheKey(request)); } catch (_) {}
  }
  return json(200, { ok: true, heute: today(), termine: list.sort(byDate).map(publicView) });
}
