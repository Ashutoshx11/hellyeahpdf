import { existsSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";

// qpdf-wasm's loader mentions these Node built-ins behind a Node-only branch; browser bundles get an empty module.
const nodeOnlyModules = ["fs", "path", "crypto"] as const;

// transformers.js imports ONNX Runtime's "bundle" build, which makes the bundler copy its 27 MB WebAssembly into
// every build's static files. The plain build loads that file from `wasmPaths` instead, which the speech worker
// points at /ort/<version>/ (copied there by scripts/sync-ort-assets.mjs), outside the offline precache.
// It must be the copy transformers.js depends on, the one that script copies the WebAssembly from: the image AI tools
// pin a different onnxruntime-web at the top level, and its JS doesn't match that WebAssembly.
const transformersOrt = "./node_modules/@huggingface/transformers/node_modules/onnxruntime-web/dist/ort.webgpu.min.mjs";
const ortWebGpu = existsSync(transformersOrt) ? transformersOrt : "./node_modules/onnxruntime-web/dist/ort.webgpu.min.mjs";

// The site's real address (keep in step with SITE_URL in lib/navigation/site.ts) and the Vercel address it replaced.
const SITE = "https://www.hellyeahtools.com";
const OLD_HOST = "hellyeahpdf.vercel.app";

const nextConfig: NextConfig = {
  // The LaTeX engine asks for a missing TeX file as /latex/<version>/tl/<kpathsea format>/<name>; there is one copy per name.
  async rewrites() {
    return [{ source: "/latex/:version(\\d+\\.\\d+\\.\\d+)/tl/:format(\\d+)/:name", destination: "/latex/:version/tl/:name" }];
  },
  devIndicators: false,
  turbopack: {
    root: process.cwd(),
    resolveAlias: {
      ...Object.fromEntries(nodeOnlyModules.map((name) => [name, { browser: "./lib/document-runtime/engines/empty-node-module.ts" }])),
      "onnxruntime-web/webgpu": ortWebGpu,
    },
  },
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = { ...config.resolve.fallback, ...Object.fromEntries(nodeOnlyModules.map((name) => [name, false])) };
      config.resolve.alias = { ...config.resolve.alias, "onnxruntime-web/webgpu$": join(process.cwd(), ortWebGpu) };
    }
    return config;
  },
  // LibreOffice's threaded WebAssembly needs SharedArrayBuffer, which needs cross-origin isolation.
  // Scoped to the converter page and its engine files so pop-ups and other pages are unaffected.
  // AI Tools was a placeholder that has been dropped; old links land on the dashboard.
  // Home lives at /dashboard; a permanent redirect tells search engines to credit it with links to the bare domain.
  redirects: async () => [
    // The old address sends people and search engines to the real domain, keeping the path.
    { source: "/", has: [{ type: "host", value: OLD_HOST }], destination: `${SITE}/dashboard`, permanent: true },
    { source: "/:path*", has: [{ type: "host", value: OLD_HOST }], destination: `${SITE}/:path*`, permanent: true },
    { source: "/", destination: "/dashboard", permanent: true },
    { source: "/tools/ai-tools", destination: "/dashboard", permanent: true },
  ],
  headers: async () => [
    {
      // Engine files are copied into folders named after their pinned package version (scripts/sync-*-assets.mjs),
      // so a URL never changes content: browsers may keep them for a year without asking again.
      // Bumping a package (including @tesseract.js-data, which lives under the tesseract.js version) must change the folder.
      source: "/:engine(pdfjs|qpdf|embedpdf|libreoffice|harfbuzz|tesseract|onnxruntime|ffmpeg|latex)/:version(\\d+\\.\\d+\\.\\d+)/:path*",
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    },
    {
      // ONNX Runtime Web for the speech tools, in a folder named after its exact (pre-release) version.
      source: "/ort/:version(\\d+\\.\\d+\\.\\d+[\\w.-]*)/:path*",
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
