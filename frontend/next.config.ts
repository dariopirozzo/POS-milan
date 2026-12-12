import withPWAInit from "next-pwa";
import defaultCaching from "next-pwa/cache";
import type { NextConfig } from "next";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  runtimeCaching: [
    { urlPattern: ({ request }: { request: Request }) => request.headers.has("authorization") || new URL(request.url).pathname.endsWith("/auth/login-status"), handler: "NetworkOnly" },
    ...defaultCaching,
  ],
  register: true,
  skipWaiting: true,
});

const apiProxyTarget =
  process.env.LOCAL_API_PROXY_TARGET ||
  (process.env.NODE_ENV === "development"
    ? "http://127.0.0.1:4001"
    : undefined);
const tunnelOrigin = process.env.LOCAL_TUNNEL_ORIGIN;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: process.cwd(),
  allowedDevOrigins: tunnelOrigin ? [new URL(tunnelOrigin).hostname] : [],
  experimental: apiProxyTarget ? { proxyClientMaxBodySize: "32mb" } : undefined,
  async rewrites() {
    return apiProxyTarget
      ? [
          {
            source: "/api/:path*",
            destination: `${apiProxyTarget.replace(/\/$/, "")}/:path*`,
          },
        ]
      : [];
  },
};

export default withPWA(nextConfig);
