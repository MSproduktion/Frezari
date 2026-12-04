// Programmeinstellungen: Sprache, Darstellung (hell/dunkel, Größe, Farben), Navigation, Rechnen
export const DEFAULT_SETTINGS = {
  lang: 'de',
  langAsked: false,           // beim ersten Start schon nach der Sprache gefragt
  theme: 'dark',              // dark | light | system
  uiScale: 1,                 // 0.8 … 1.5
  fontSize: 13,
  accent: '#d4a03c',          // Gold wie die Fräser in Symbolen und Erklärbildern (vorher Orange #f0a030)
  colors: {
    model: '#9fb0c6', stock: '#e0a860', cut: '#3d9df3', rapid: '#ff4d4d', link: '#43d17a',
    ramp: '#e040fb', plunge: '#ffd000', thread: '#ff8a2a',
  },
  stockOpacity: 0.16,
  showGrid: true,
  zoomToCursor: true,
  orbitSpeed: 1,
  defaultAccuracy: 'auto',
  maxWorkers: 0,              // 0 = automatisch
  customPosts: [],
  nativeFrame: false,         // true = Fensterrahmen des Systems statt eigener Titelleiste
  panelLeft: 0,               // Breite der Seitenleisten in px, 0 = Standard
  panelRight: 0,
  toolbarHelp: true,
  guideDone: {},              // Strategien, deren Führung man schon einmal bis zum Ende durchgegangen ist
  guide: true,                // Geführte Einstellung startet bei jeder neuen Operation (guide.js)          // Erklärung beim Verweilen über einem Symbol der Werkzeugleiste
  toolbarIcon: 0,             // Größe der Symbole oben in px (Werkzeugleiste in der Höhe ziehen), 0 = Standard
  simHigh: false,             // Simulation: hohe Auflösung des Rohteils (mehr Rechenleistung)
  measSnap: { corner: true, mid: true, circle: true, edge: true, stock: true },   // Messen: worauf eingerastet wird
  showLift: true,             // Reiter „Höhen“: Ebene der Sicherheits-/Abhebehöhe im Bild
  ncToolCheck: true,          // vor dem NC-Code die Werkzeugübersicht zeigen
  updateCheck: null,          // automatisch nach neuen Versionen suchen: null = nie eingestellt (gilt als an), true/false = Schalter
  updateNext: 0,              // frühestens dann wieder nachsehen (ms seit 1970)
  updateSkip: '',             // diese Version nicht mehr melden („Diese Version überspringen“)
};

export const SETTINGS = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
const listeners = new Set();
export function onSettings(fn) { listeners.add(fn); }

export async function loadSettings() {
  const st = await window.fw?.storeGet('einstellungen');
  if (st && typeof st === 'object') {
    Object.assign(SETTINGS, st);
    SETTINGS.colors = Object.assign({}, DEFAULT_SETTINGS.colors, st.colors || {});
    SETTINGS.customPosts = Array.isArray(st.customPosts) ? st.customPosts : [];
  }
  applySettings();
}
// nur speichern, ohne alles neu anzuwenden (z. B. Breite der Seitenleisten)
export function storeSettings() { window.fw?.storeSet('einstellungen', SETTINGS); }
export function saveSettings() { window.fw?.storeSet('einstellungen', SETTINGS); applySettings(); }
export function resetSettings() {
  const keepPosts = SETTINGS.customPosts;
  Object.assign(SETTINGS, JSON.parse(JSON.stringify(DEFAULT_SETTINGS)));
  SETTINGS.customPosts = keepPosts;
  saveSettings();
}

export function isLight() {
  if (SETTINGS.theme === 'light') return true;
  if (SETTINGS.theme === 'system') return !!window.matchMedia?.('(prefers-color-scheme: light)').matches;
  return false;
}

export function applySettings() {
  const r = document.documentElement;
  r.classList.toggle('light', isLight());
  r.style.setProperty('--accent', SETTINGS.accent);
  r.style.fontSize = SETTINGS.fontSize + 'px';
  document.body.style.fontSize = SETTINGS.fontSize + 'px';
  window.fw?.setZoom?.(Math.max(0.7, Math.min(1.6, +SETTINGS.uiScale || 1)));
  r.lang = SETTINGS.lang;
  applyPanels();
  for (const fn of listeners) { try { fn(SETTINGS); } catch (e) { console.error(e); } }
}
window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', () => { if (SETTINGS.theme === 'system') applySettings(); });

// Breite der Seitenleisten (0 = Standard aus dem Stylesheet)
export const PANEL_LIMITS = { left: [170, 460], right: [290, 640], icon: [22, 72] };
export const TB_ICON = 36;   // Standardgröße der Symbole oben (px)
export function applyPanels() {
  const app = document.getElementById('app'); if (!app) return;
  const set = (v, k, lim) => { if (+v > 0) app.style.setProperty(k, Math.max(lim[0], Math.min(lim[1], +v)) + 'px'); else app.style.removeProperty(k); };
  set(SETTINGS.panelLeft, '--lw', PANEL_LIMITS.left);
  set(SETTINGS.panelRight, '--rw', PANEL_LIMITS.right);
  set(SETTINGS.toolbarIcon, '--tbi', PANEL_LIMITS.icon);
}
