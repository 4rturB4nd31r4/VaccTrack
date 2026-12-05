import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  agentRules: false,
  outputFileTracingIncludes: {
    "/api/v1/evaluate": ["./GSK_Data_Pack/*.xlsx", "./GSK_Data_Pack/01_Official_documents/*.pdf"],
  },
  experimental: {
    agentUpgrade: false,
  },
};

export default nextConfig;
