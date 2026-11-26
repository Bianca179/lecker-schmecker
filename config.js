// Öffentliche Verbindungsdaten (der "publishable key" ist für den Browser gedacht).
// Geschützt sind die Daten durch die Zugriffsregeln (RLS) in Supabase.
window.LS_CONFIG = {
  SUPABASE_URL: "https://azctsdumbakbjuvrjxzo.supabase.co",
  SUPABASE_KEY: "sb_publishable_Gs3ObKOa8Z0A24m1nESkXQ_NlYLdAvf",
  // Optional: Webhook deiner n8n-Instanz für den Foto-Import von Rezepten.
  // Erwartet POST {image: "<base64>", mime: "image/jpeg"} und liefert
  // {title, ingredients: ["200 g Mehl", ...], steps: "..."}.
  PHOTO_IMPORT_URL: ""
};
