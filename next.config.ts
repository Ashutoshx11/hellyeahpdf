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
  experimental: {
    useTypeScriptCli: false,
  },
};

export default nextConfig;
