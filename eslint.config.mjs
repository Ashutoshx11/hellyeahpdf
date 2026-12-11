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
    "musicblocks/**",
    "musicblocks-pr-8638/**",
    // Engine files copied from pinned packages by the assets:* scripts.
    "public/pdfjs/**",
    "public/onnxruntime/**",
    "public/qpdf/**",
    "public/embedpdf/**",
    "public/libreoffice/**",
    "public/tesseract/**",
    "public/harfbuzz/**",
    "public/ffmpeg/**",
    "public/ort/**",
    "public/latex/**",
    "public/sw.js",
    "test-results/**",
    "playwright-report/**",
  ]),
]);

export default eslintConfig;
