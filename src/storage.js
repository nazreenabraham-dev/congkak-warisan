// Persistent key-value storage.
// Uses Capacitor Preferences on native (and on web it is backed by localStorage),
// with a hard localStorage fallback so the app never crashes if the plugin is absent.
import { Preferences } from "@capacitor/preferences";

export const storage = {
  async get(key) {
    try {
      const { value } = await Preferences.get({ key });
      return value;
    } catch (e) {
      try { return localStorage.getItem(key); } catch (_) { return null; }
    }
  },
  async set(key, value) {
    try {
      await Preferences.set({ key, value });
    } catch (e) {
      try { localStorage.setItem(key, value); } catch (_) {}
    }
  },
};
