import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const target = env.VITE_DEV_PROXY_TARGET ?? "http://127.0.0.1:8000";
  if (!target.trim()) {
    throw new Error("VITE_DEV_PROXY_TARGET must not be empty.");
  }
  return {
    plugins: [react()],
    server: {
      proxy: {
        "/api": {
          target,
          changeOrigin: true,
        },
      },
    },
  };
});
