import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/domain/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{
          group: ["@/application/**", "@/infrastructure/**", "@/presentation/**", "@/app/**"],
          message: "Domain layer must not depend on outer layers.",
        }],
      }],
    },
  },
  {
    files: ["src/application/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{
          group: ["@/infrastructure/**", "@/presentation/**", "@/app/**"],
          message: "Application layer must depend only on domain and its own ports.",
        }],
      }],
    },
  },
  globalIgnores([".next/**", "coverage/**", "work/**"]),
]);
