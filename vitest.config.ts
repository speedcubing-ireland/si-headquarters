import { globSync, readFileSync } from "node:fs"
import path from "node:path"
import { configDefaults, defineConfig } from "vitest/config"

const testGlobs = [
  "config/**/*.test.{ts,tsx,js,jsx}",
  "convex/**/*.test.{ts,tsx,js,jsx}",
  "scripts/**/*.test.{ts,tsx,js,jsx}",
  "src/**/*.test.{ts,tsx,js,jsx}",
]

const mockingTests = globSync(testGlobs).filter((file) =>
  /\bvi\.mock\(/.test(readFileSync(file, "utf8"))
)

export default defineConfig({
  resolve: {
    alias: {
      "@/config/lib/organisation": path.resolve(
        import.meta.dirname,
        "./config/lib/organisation.testFixture.ts"
      ),
      "@/convex": path.resolve(import.meta.dirname, "./convex"),
      "@/config": path.resolve(import.meta.dirname, "./config"),
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  test: {
    environment: "edge-runtime",
    setupFiles: ["./vitest.setup.ts"],
    testTimeout: 15000,
    projects: [
      {
        extends: true,
        test: {
          name: "fast",
          isolate: false,
          include: testGlobs,
          exclude: [...configDefaults.exclude, ...mockingTests],
        },
      },
      {
        extends: true,
        test: {
          name: "isolated",
          isolate: true,
          include: mockingTests,
        },
      },
    ],
  },
})
