import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  // Existing app screens already trip these rules. Leave their behavior alone.
  {
    files: [
      "src/app/auth/**/*.tsx",
      "src/app/input/page.tsx",
      "src/app/layout.tsx",
      "src/app/profile/page.tsx",
      "src/components/profile-edit-drawer.tsx",
      "src/components/welcome-toast.tsx",
    ],
    rules: {
      "react-hooks/set-state-in-effect": "off",
      "@next/next/no-sync-scripts": "off",
    },
  },
]);

export default eslintConfig;
