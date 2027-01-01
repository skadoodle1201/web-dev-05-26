import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The Express backend owns /api, so the dev server hands those requests over.
export default defineConfig({
  plugins: [react()],
  // Never ship source maps: they expose the original source to anyone who
  // opens devtools on the deployed site.
  build: {
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:3000",
        changeOrigin: true,
      },
      // Socket.IO needs the websocket upgrade proxied too, otherwise the
      // dev server would be single player only.
      "/socket.io": {
        target: "http://localhost:3000",
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
