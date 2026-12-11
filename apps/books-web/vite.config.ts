import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { redact } from "@tanstack/redact/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  ssr: { noExternal: true },
  plugins: [
    tailwindcss(),
    tanstackStart({ router: { routeTreeFileHeader: [] } }),
    react(),
    redact(),
  ],
});
