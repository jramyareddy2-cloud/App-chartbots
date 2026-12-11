import type { NextConfig } from "next";

// The browser calls /api/* on this origin; Next forwards it to the FastAPI service.
// Set API_URL in Vercel to the deployed API (for example https://r-cloud-ai-api.vercel.app).
const API_URL = process.env.API_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;
