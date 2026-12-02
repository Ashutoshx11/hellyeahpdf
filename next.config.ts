import type { NextConfig } from "next";

// qpdf-wasm's loader mentions these Node built-ins behind a Node-only branch; browser bundles get an empty module.
const nodeOnlyModules = ["fs", "path", "crypto"] as const;

const nextConfig: NextConfig = {
  devIndicators: false,
  turbopack: {
    root: process.cwd(),
    resolveAlias: Object.fromEntries(
      nodeOnlyModules.map((name) => [name, { browser: "./lib/document-runtime/engines/empty-node-module.ts" }]),
    ),
  },
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = { ...config.resolve.fallback, ...Object.fromEntries(nodeOnlyModules.map((name) => [name, false])) };
    }
    return config;
  },
  // LibreOffice's threaded WebAssembly needs SharedArrayBuffer, which needs cross-origin isolation.
  // Scoped to the converter page and its engine files so pop-ups and other pages are unaffected.
  // AI Tools was a placeholder that has been dropped; old links land on the dashboard.
  redirects: async () => [{ source: "/tools/ai-tools", destination: "/dashboard", permanent: true }],
  headers: async () => [
    {
      // Engine files are copied into folders named after their pinned package version (scripts/sync-*-assets.mjs),
      // so a URL never changes content: browsers may keep them for a year without asking again.
      // Bumping a package (including @tesseract.js-data, which lives under the tesseract.js version) must change the folder.
      source: "/:engine(pdfjs|qpdf|embedpdf|libreoffice|harfbuzz|tesseract|onnxruntime|ffmpeg)/:version(\\d+\\.\\d+\\.\\d+)/:path*",
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    },
    {
      source: "/fonts/:family/:version(\\d+\\.\\d+\\.\\d+)/:path*",
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    },
    {
      source: "/tools/office-to-pdf",
      headers: [
        { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
      ],
    },
    {
      // Workers started by the isolated converter page (our PDF worker, pdf.js) must carry COEP too.
      // On ordinary scripts and pages this header has no effect.
      source: "/_next/static/:path*",
      headers: [{ key: "Cross-Origin-Embedder-Policy", value: "require-corp" }],
    },
    {
      source: "/pdfjs/:path*",
      headers: [{ key: "Cross-Origin-Embedder-Policy", value: "require-corp" }],
    },
    {
      source: "/libreoffice/:path*",
      headers: [
        { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
        { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
      ],
    },
  ],
  experimental: {
    useTypeScriptCli: false,
  },
};

export default nextConfig;
