/**
 * Cloudflare Pages Function: Booking-Formular von DJ JOMA, Versand über Resend
 * Erreichbar unter:  POST /api/anfrage
 *
 * Einstellungen (Cloudflare → Pages-Projekt → Einstellungen → Variablen und Geheimnisse):
 *   RESEND_API_KEY  (Geheimnis!)  API-Schlüssel von resend.com
 *   MAIL_TO         (optional) Empfänger, mehrere mit Komma. Standard: dj18joma@gmx.de
 *   MAIL_BCC        (optional) Blindkopie, mehrere mit Komma – für die anderen unsichtbar
 *   MAIL_FROM       Absender auf einer bei Resend bestätigten Domain:
 *                   "DJ JOMA Website <formular@idbranding.de>"
 *   SITE_NAME       (optional) Name im Mail-Kopf. Standard: "DJ JOMA · Booking"
 *   ALLOWED_ORIGINS (optional) erlaubte Herkunft, mehrere mit Komma:
 *                   "https://djjoma.com, https://www.djjoma.com"
 *                   Leer = nur gleiche Domain wie die Website.
 */


const MAX_BODY_BYTES = 20_000;   // größere Anfragen werden abgelehnt
const MAX_FIELDS = 40;
const MAX_VALUE_LEN = 5_000;
const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;

const json = (status, data, extraHeaders = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store", ...extraHeaders },
  });

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Zeilenumbrüche aus Kopfzeilen entfernen (Schutz vor Header-Injection) */
const oneLine = (s) => String(s).replace(/[\r\n]+/g, " ").trim();

/** Absender reparieren: "Name mail@x.de" (ohne <>) oder mit Anführungszeichen → "Name <mail@x.de>" */
function normalizeFrom(v) {
  const s = oneLine(v).replace(/^["']+|["']+$/g, "").trim();
  if (/<[^<>]+@[^<>]+>/.test(s)) return s;
  const m = s.match(/^(.*?)\s*([^\s<>"]+@[^\s<>"]+)$/);
  if (!m) return s;
  return m[1] ? `${m[1].replace(/["']/g, "").trim()} <${m[2]}>` : m[2];
}

function allowedOrigin(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return null; // z. B. curl – wird unten abgelehnt
  const self = new URL(request.url).origin;
  const list = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (origin === self || list.includes(origin)) return origin;
  // Vorschau-Adressen von Cloudflare Pages (*.pages.dev) des eigenen Projekts erlauben
  try {
    const o = new URL(origin), s = new URL(self);
    if (o.hostname.endsWith(".pages.dev") && s.hostname.endsWith(".pages.dev")) {
      const project = s.hostname.split(".").slice(-3)[0];
      if (o.hostname.split(".").slice(-3)[0] === project) return origin;
    }
  } catch (_) {}
  return null;
}

async function readFields(request) {
  const type = request.headers.get("Content-Type") || "";
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) throw new Error("too_large");
  let data = {};
  if (type.includes("application/json")) {
    data = JSON.parse(raw || "{}");
  } else if (type.includes("application/x-www-form-urlencoded")) {
    const p = new URLSearchParams(raw);
    for (const k of new Set(p.keys())) data[k] = p.getAll(k).join(", ");
  } else {
    throw new Error("bad_type");
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("bad_body");
  const out = {};
  let n = 0;
  for (const [k, v] of Object.entries(data)) {
    if (++n > MAX_FIELDS) break;
    const val = Array.isArray(v) ? v.join(", ") : String(v ?? "");
    out[oneLine(k).slice(0, 100)] = val.slice(0, MAX_VALUE_LEN).trim();
  }
  return out;
}

/**
 * Felder in Abschnitte einteilen. Das Formular kann optional `_groups` mitschicken:
 * JSON [["Abschnitt", ["Feld A", "Feld B"]], ...]. Alles Übrige landet unter „Weitere Angaben“.
 */
function buildGroups(rows, groupsJson) {
  const map = new Map(rows);
  const out = [];
  let spec = [];
  try { spec = JSON.parse(groupsJson || "[]"); } catch (_) {}
  if (Array.isArray(spec)) {
    for (const g of spec.slice(0, 12)) {
      if (!Array.isArray(g) || typeof g[0] !== "string" || !Array.isArray(g[1])) continue;
      const items = g[1].filter((k) => map.has(k)).map((k) => [k, map.get(k)]);
      items.forEach(([k]) => map.delete(k));
      if (items.length) out.push([g[0].slice(0, 80), items]);
    }
  }
  if (map.size) out.push([out.length ? "Weitere Angaben" : "Angaben", [...map]]);
  return out;
}

function buildText(subject, groups, site, when) {
  const parts = [subject, ""];
  for (const [title, items] of groups) {
    parts.push(title.toUpperCase(), "—".repeat(Math.min(title.length, 40)));
    for (const [k, v] of items) parts.push(`${k}:`, `  ${String(v).replace(/\n/g, "\n  ")}`, "");
    parts.push("");
  }
  parts.push(`Gesendet über das Formular auf ${site} am ${when}.`, "Mit „Antworten“ schreibst du direkt der anfragenden Person.");
  return parts.join("\n");
}

function linkify(k, v) {
  const e = escapeHtml(v);
  if (/telefon/i.test(k)) {
    const tel = String(v).replace(/[^\d+]/g, "");
    return `<a href="tel:${escapeHtml(tel)}" style="color:#3D5AFE;text-decoration:none">${e}</a>`;
  }
  if (/e-?mail/i.test(k) && EMAIL_RE.test(v)) return `<a href="mailto:${e}" style="color:#3D5AFE;text-decoration:none">${e}</a>`;
  return e;
}

function buildHtml(subject, groups, site, when) {
  const section = ([title, items], i) => `
<tr><td style="padding:${i ? "28px" : "24px"} 32px 0">
  <div style="font-size:12px;letter-spacing:1.5px;text-transform:uppercase;font-weight:bold;color:#3D5AFE;border-bottom:2px solid #6F84FF;padding-bottom:6px;margin-bottom:6px">${escapeHtml(title)}</div>
  ${items.map(([k, v]) => `
  <div style="padding:10px 0;border-bottom:1px solid #eeeeee">
    <div style="font-size:13px;color:#777777;margin-bottom:3px">${escapeHtml(k)}</div>
    <div style="font-size:${String(v).length > 120 ? "15px" : "16px"};color:#141414;font-weight:${String(v).length > 120 ? "normal" : "bold"};white-space:pre-wrap">${linkify(k, v)}</div>
  </div>`).join("")}
</td></tr>`;
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f2f2f2;font-family:Arial,Helvetica,sans-serif;line-height:1.5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f2f2;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:10px;overflow:hidden">
<tr><td style="background:#0B0B0D;padding:24px 32px">
  <div style="font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#6F84FF;font-weight:bold">${escapeHtml(site)}</div>
  <div style="font-size:22px;color:#ffffff;font-weight:bold;margin-top:6px">${escapeHtml(subject)}</div>
  <div style="font-size:13px;color:#aaaaaa;margin-top:6px">${escapeHtml(when)}</div>
</td></tr>
${groups.map(section).join("")}
<tr><td style="padding:28px 32px 28px">
  <div style="font-size:12px;color:#999999">Gesendet über das Formular auf ${escapeHtml(site)}.<br>Mit „Antworten“ schreibst du direkt der anfragenden Person.</div>
</td></tr>
</table></td></tr></table>
</body></html>`;
}

export async function onRequestOptions({ request, env }) {
  const origin = allowedOrigin(request, env);
  if (!origin) return new Response(null, { status: 403 });
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Accept",
      "Access-Control-Max-Age": "86400",
    },
  });
}

export async function onRequestPost({ request, env }) {
  const origin = allowedOrigin(request, env);
  if (!origin) return json(403, { ok: false, error: "origin" });
  const cors = { "Access-Control-Allow-Origin": origin, Vary: "Origin" };

  if (!env.RESEND_API_KEY || !env.MAIL_FROM) {
    console.error("Formular: RESEND_API_KEY oder MAIL_FROM fehlt");
    return json(500, { ok: false, error: "config" }, cors);
  }

  let fields;
  try {
    fields = await readFields(request);
  } catch (e) {
    return json(400, { ok: false, error: e.message === "too_large" ? "too_large" : "bad_request" }, cors);
  }

  // Spam: verstecktes Feld ausgefüllt → so tun, als hätte es geklappt
  if (fields._gotcha) return json(200, { ok: true }, cors);

  const replyTo = fields.email || fields["E-Mail"] || "";
  if (!EMAIL_RE.test(replyTo)) return json(422, { ok: false, error: "email" }, cors);

  const site = oneLine(env.SITE_NAME || "DJ JOMA · Booking");
  const subject = oneLine(fields._subject || `Neue Anfrage über ${site}`).slice(0, 150);

  // Interne Felder (beginnen mit _) und das technische "email"-Feld nicht doppelt anzeigen
  const rows = Object.entries(fields).filter(
    ([k, v]) => v && !k.startsWith("_") && !(k === "email" && fields["E-Mail"])
  );
  if (rows.length === 0) return json(422, { ok: false, error: "empty" }, cors);

  const when = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "long", timeStyle: "short" }) + " Uhr";
  const groups = buildGroups(rows, fields._groups);
  const text = buildText(subject, groups, site, when);
  const html = buildHtml(subject, groups, site, when);

  const splitList = (v) => String(v || "").split(",").map((s) => s.trim()).filter(Boolean);
  const to = splitList(env.MAIL_TO || "dj18joma@gmx.de");
  const bcc = splitList(env.MAIL_BCC);

  let res;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: normalizeFrom(env.MAIL_FROM), to, ...(bcc.length ? { bcc } : {}), reply_to: replyTo, subject, text, html }),
    });
  } catch (e) {
    console.error("Formular: Resend nicht erreichbar", e);
    return json(502, { ok: false, error: "send" }, cors);
  }
  if (!res.ok) {
    console.error("Formular: Resend-Fehler", res.status, await res.text().catch(() => ""));
    return json(502, { ok: false, error: "send" }, cors);
  }
  return json(200, { ok: true }, cors);
}
