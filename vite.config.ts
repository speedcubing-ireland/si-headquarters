import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import { defineConfig, loadEnv } from "vite"
import { createClientEnv } from "./src/env.schema.ts"

export default defineConfig(({ mode }) => {
  const loadedEnv = loadEnv(mode, process.cwd(), "VITE_")
  createClientEnv({
    VITE_CONVEX_URL: loadedEnv.VITE_CONVEX_URL,
    VITE_CONVEX_SITE_URL: loadedEnv.VITE_CONVEX_SITE_URL,
    VITE_SPONSOR_SITE: loadedEnv.VITE_SPONSOR_SITE,
    VITE_GIT_SHA: loadedEnv.VITE_GIT_SHA,
  })

  return {
    server: {
      // Canva callbacks require 127.0.0.1 even when localhost resolves to ::1.
      host: "::",
    },
    plugins: [
      tanstackRouter({
        target: "react",
        autoCodeSplitting: true,
      }),
      react(),
      tailwindcss(),
    ],
    resolve: {
      // Nested Radix controls must share the dialog's dismissal and focus stacks.
      dedupe: [
        "@radix-ui/react-dismissable-layer",
        "@radix-ui/react-focus-scope",
      ],
      alias: {
        "@/convex": path.resolve(import.meta.dirname, "./convex"),
        "@/config": path.resolve(import.meta.dirname, "./config"),
        "@": path.resolve(import.meta.dirname, "./src"),
      },
    },
  }
})
