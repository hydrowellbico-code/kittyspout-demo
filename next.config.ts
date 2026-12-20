import type { NextConfig } from "next";

/**
 * Static export for GitHub Pages (https://hydrowellbico-code.github.io/kittyspout-demo/).
 * The local version's rewrites / proxy / route handlers (AJAX cart, CDN size variants, Section Rendering API…)
 * are replaced by public/portfolio-shim.js and the pre-rendered JSON of src/app/shim-data.
 */
const basePath = "/kittyspout-demo";

const nextConfig: NextConfig = {
  output: "export",
  basePath,
  assetPrefix: basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  devIndicators: false,
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  // when node_modules is a junction to another checkout, Turbopack needs a root that contains both
  ...(process.env.TURBOPACK_ROOT ? { turbopack: { root: process.env.TURBOPACK_ROOT } } : {}),
};

export default nextConfig;
