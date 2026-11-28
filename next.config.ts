import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Node-only libraries used in route handlers / server code
  serverExternalPackages: ["@react-pdf/renderer", "pg", "nodemailer", "argon2"],
  outputFileTracingIncludes: { "/**": ["./public/brand/logo-horizontal.png"] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self)" },
        ],
      },
    ];
  },
  turbopack: {
    // Pin the project root (stray lockfiles may exist in the home folder).
    root: import.meta.dirname,
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
