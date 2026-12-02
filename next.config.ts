import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  async rewrites() {
    // Uploaded files that did not exist when `next start` began are not served
    // from public/ in production; this plain rewrite (applied after the public
    // file check) hands them to app/api/uploads/[...path]/route.ts instead.
    return [{ source: "/uploads/:path*", destination: "/api/uploads/:path*" }];
  },
};

export default nextConfig;
