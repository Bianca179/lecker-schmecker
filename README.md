# Lecker Schmecker

Die Familien-Ernährungs-App: gemeinsam Wünsche sammeln, Rezepte ablegen, Einkaufsliste live teilen.
Stufe 1 ist drin (Profile mit PIN, Wünsche per Wisch-Karten, geteilte Live-Liste, Rezepte). Wochenplan, Schulbox und Wunschkonto folgen.

## Aufbau
- Reine Web-App aus Dateien (kein Build nötig): `index.html`, `app.js`, `style.css`, `sw.js`, `manifest.webmanifest`
- Daten: Supabase, Projekt **Lecker Schmecker**, Frankfurt. Tabellen und Zugriffsregeln: `supabase/001_stufe1.sql`
- Jede Familie ist ein eigenes Konto und sieht nur ihre Daten (Zugriffsregeln in der Datenbank).
- Die PIN wechselt nur zwischen den Profilen am Handy. Sie ist kein Sicherheitsschloss, denn alle Handys der Familie sind mit dem Familienkonto angemeldet.

## Online stellen mit Netlify
1. Netlify, "Add new site", "Import an existing project", GitHub, Repo `lecker-schmecker` wählen.
2. Build command leer lassen, Publish directory `.` (steht auch in `netlify.toml`).
3. Deploy. Du bekommst eine Adresse. Jede Änderung im Repo geht danach automatisch live.

## Aufs Handy legen
- iPhone: Adresse in **Safari** öffnen, Teilen, "Zum Home-Bildschirm".
- Android: in Chrome öffnen, Menü, "Zum Startbildschirm hinzufügen".

## Erste Schritte in der App
1. Ein Elternteil legt die Familie an (E-Mail und Passwort) und bestätigt die E-Mail.
2. Personen anlegen (Eltern und Kinder, jeweils mit PIN).
3. Kinderhandys einrichten: Adresse öffnen, mit dem Familienkonto anmelden, Profil wählen.

## Foto-Import von Rezepten
In `config.js` den Eintrag `PHOTO_IMPORT_URL` auf einen n8n-Webhook setzen. Der Webhook bekommt `{image, mime}` und liefert `{title, ingredients[], steps}`. Ohne Eintrag zeigt die App einen Hinweis und der Rezepttext kann eingefügt werden.

## Offen
- Supabase: E-Mail-Bestätigung beim Anlegen ist standardmäßig an. Wer das nicht will, schaltet es im Dashboard unter Authentication aus.
