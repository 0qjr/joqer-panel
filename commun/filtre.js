const REGLES = [
  [/\x1b\[[0-9;?]*[A-Za-z]/g, ''],
  [/[\0-\x08\x0b-\x1f\x7f]/g, ''],
  [/\^[0-9]/g, ''],
  [/\bcfxk_[A-Za-z0-9_]+/g, '[clé]'],
  [/\b(?:https?:\/\/)?(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\/\S+/gi, '[webhook]'],
  [/\b[a-z][a-z0-9+.-]*:\/\/[^\s/@]+@\S+/gi, '[adresse]'],
  [/\b(Bearer|Basic|Bot)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [jeton]'],
  [/\b((?:api[_-]?key|licen[cs]e[_-]?key|sv_licenseKey|token|jeton|secret|password|passwd|pwd|mot de passe|mysql_connection_string|steam_webApiKey)["']?\s*[:=\s]\s*)("[^"]*"|'[^']*'|\S+)/gi, '$1[masqué]'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, '[jeton]'],
  [/(?:\b[A-Za-z]:|\\\\[\w.-]+)[\\/][^\s"'<>|:]*(?:[ ][^\s"'<>|:\\/]+[\\/][^\s"'<>|:]*)*/g, '[chemin]'],
  [/(^|[\s"'(=[])\/(?:home|root|etc|opt|srv|usr|var|mnt|tmp|data|proc|app)\/[^\s"'<>|)\]]*/g, '$1[chemin]'],
  [/@?\b[\w.-]+(?:\/[\w.[\]-]+)+\.(?:lua|js|json|cfg|sql|log|env)\b(?::\d+)?/gi, '[fichier]'],
  [/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b/g, '[ip]'],
  [/(?<![\w:])(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{0,4}(?![\w:])/gi, '[ip]'],
  [/(?<![\w:])(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?::[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6}(?:%\w+)?(?![\w:])/gi, '[ip]'],
];
const LONG_HEXA = /(?<!\b(?:license2?|fivem|discord|steam|live|xbl):)\b[0-9a-f]{32,}\b/gi;

export const LIGNE_MAX = 500;

export function filtrer(ligne) {
  let texte = String(ligne);
  if (texte.length > 4000) texte = texte.slice(0, 4000);
  for (const [regle, remplace] of REGLES) texte = texte.replace(regle, remplace);
  texte = texte.replace(LONG_HEXA, '[jeton]').trimEnd();
  return texte.length > LIGNE_MAX ? `${texte.slice(0, LIGNE_MAX)}…` : texte;
}

export function temoin(ligne, phrases) {
  return phrases.some((phrase) => phrase && String(ligne).includes(phrase));
}
