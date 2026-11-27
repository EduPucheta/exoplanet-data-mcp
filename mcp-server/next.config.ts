import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Load the Google client from node_modules at runtime instead of bundling it.
  serverExternalPackages: ["@google-cloud/bigquery"],
};

export default nextConfig;
