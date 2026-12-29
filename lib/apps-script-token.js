// Shared secret helper for Google Apps Script requests.
// GET requests pass ?token=... (Apps Script doGet cannot read custom headers).
// POST requests send the token in the JSON body so it stays out of URL query logs.

function getAppsScriptToken() {
  return process.env.APPS_SCRIPT_TOKEN ? process.env.APPS_SCRIPT_TOKEN.trim() : "";
}

function withAppsScriptToken(urlString) {
  const token = getAppsScriptToken();
  if (!token) return urlString;
  const u = new URL(urlString);
  if (u.hostname.toLowerCase() === "script.google.com") {
    u.searchParams.set("token", token);
  }
  return u.toString();
}

module.exports = { getAppsScriptToken, withAppsScriptToken };
