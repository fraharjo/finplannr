import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: false,
  ...(process.env.SANDBOX_WORKER_THREADS === "1"
    ? {
        experimental: {
          turbopackPluginRuntimeStrategy: "forceWorkerThreads",
        },
      }
    : {}),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
