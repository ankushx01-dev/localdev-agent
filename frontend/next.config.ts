import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: process.cwd(),
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
};

export default nextConfig;
