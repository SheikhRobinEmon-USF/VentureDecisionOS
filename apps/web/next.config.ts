import path from "node:path";
import type { NextConfig } from "next";

// Static export in every mode: the public demo is served as files (GitHub Pages) and the local UI
// talks to FastAPI from the browser. No server actions, route handlers, middleware or image optimizer.
// Set NEXT_PUBLIC_BASE_PATH=/VentureDecisionOS only for a project-site deployment of that exact repo.
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const config: NextConfig = {
  output: "export",
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@vdos/domain", "@vdos/contracts"],
  turbopack: { root: path.join(import.meta.dirname, "../..") },
};

export default config;
