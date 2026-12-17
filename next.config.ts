import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  outputFileTracingIncludes: {
    "/*": ["./node_modules/better-sqlite3/prebuilds/linux-x64.node"]
  },
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;
