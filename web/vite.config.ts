import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import type { Plugin } from "vite";

// Endereço público do site, usado nas tags de pré-visualização de link (og:image
// precisa de URL absoluta). No Netlify via Git a variável URL já vem pronta; para
// build local (deploy arrastando a pasta), rode: SITE_URL=https://seu-site.netlify.app npm run build
const injectSiteUrl = (siteUrl: string): Plugin => ({
  name: "inject-site-url",
  transformIndexHtml: (html) => html.replaceAll("%SITE_URL%", siteUrl),
});

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const siteUrl = (env.SITE_URL ?? env.URL ?? "").replace(/\/$/, "");
  return {
    plugins: [react(), tailwindcss(), injectSiteUrl(siteUrl)],
    build: {
      rollupOptions: {
        // duas páginas: o portfólio e o Estúdio 3D
        input: { main: "index.html", estudio: "estudio.html" },
        output: {
          // three.js e a pilha de animação em chunks próprios (cache melhor entre deploys)
          manualChunks: (id: string) => {
            if (id.includes("node_modules/three")) return "three";
            if (/node_modules\/(gsap|motion|framer-motion|lenis)/.test(id)) return "motion";
            return undefined;
          },
        },
      },
    },
  };
});
