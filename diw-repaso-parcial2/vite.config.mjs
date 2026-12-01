// vite.config.mjs — 👀 ya está hecho. Dos páginas: la portada (SASS) y «Visítanos» (solo Tailwind).
// Lo de public/ se sirve tal cual: public/img/plaza-960.jpg está en /img/plaza-960.jpg
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [tailwindcss()],
  css: { devSourcemap: true }, // F12 muestra el .scss y la línea de cada regla
  build: {
    rollupOptions: {
      input: { portada: "index.html", visitanos: "visitanos.html" },
    },
  },
  // server: { watch: { usePolling: true } },  // solo si al guardar no se actualiza (Docker Desktop en Windows)
});
