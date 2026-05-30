import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { copyFileSync, mkdirSync } from "fs";
import { resolve } from "path";

// Copies assets/icon.png → public/icon-192.png and public/icon-512.png
// so the PWA manifest icons are available at build time and in dev.
function copyPwaIcons() {
  return {
    name: "copy-pwa-icons",
    buildStart() {
      const src = resolve(__dirname, "assets/icon.png");
      mkdirSync(resolve(__dirname, "public"), { recursive: true });
      copyFileSync(src, resolve(__dirname, "public/icon-192.png"));
      copyFileSync(src, resolve(__dirname, "public/icon-512.png"));
    },
  };
}

export default defineConfig({
  plugins: [react(), copyPwaIcons()],
  base: "/",
  build: {
    outDir: "dist",
    target: "es2018",
    assetsInlineLimit: 0,
  },
});
