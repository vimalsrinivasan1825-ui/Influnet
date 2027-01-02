import type { NextConfig } from "next";

// Same baseline the web app sends (apps/web/next.config.ts). Before 2026-11-10
// this site sent none of them (SYSTEM_AUDIT_2026-11-05, N7).
//
// HSTS is deliberately absent: Azure Static Web Apps already adds it, and a
// second copy would send the header twice.
//
// Check after a deploy with `curl -sI https://influnet.io`. If these do not
// appear, the Static Web Apps host is serving the page without going through
// Next; the fallback is `globalHeaders` in a `staticwebapp.config.json`.
// influnet.io/<username> shows the public profile that the app serves, without
// the address changing. Sign-up, log-in and the dashboard stay on the app.
const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || "https://staging.influnet.io").replace(/\/+$/, "");
const USERNAME = "[a-zA-Z0-9_]{3,30}";

// App-only paths: a visitor is sent to the app, address and all. These run
// before pages, so never list a path this site has a page for.
const APP_PATHS = [
  "login", "signup", "dashboard", "reset-password", "delete-account",
  "checkout", "influnet", "vf", "r", "early-access", "legal", "b",
];

const nextConfig: NextConfig = {
  // Profile pictures and logos the app's pages ask this site to resize.
  images: {
    remotePatterns: [{ protocol: "https", hostname: "*.supabase.co", pathname: "/storage/v1/object/public/**" }],
  },
  async redirects() {
    return [
      // A business's invite to a creator (apps/web/src/app/join/[code]).
      { source: "/join/:code([a-z0-9]{10})", destination: `${APP_URL}/join/:code`, permanent: false },
      // The Silicon Nexus S2 event pages were removed; old ad and QR links land home.
      { source: "/join/:path*", destination: "/", permanent: false },
      ...APP_PATHS.map((path) => ({
        source: `/${path}/:rest*`,
        destination: `${APP_URL}/${path}/:rest*`,
        permanent: false,
      })),
      // Old /c/<username> links.
      { source: "/c/:username", destination: "/:username", permanent: false },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [],
      afterFiles: [],
      // `fallback` runs only when this site has no page or file of its own, so
      // the marketing pages and their scripts always win.
      fallback: [
        { source: `/:username(${USERNAME})`, destination: `${APP_URL}/:username?_via=site` },
        { source: `/:username(${USERNAME})/media-kit`, destination: `${APP_URL}/:username/media-kit?_via=site` },
        // What the profile page loads: scripts and styles, data, pictures.
        { source: "/_next/static/:path*", destination: `${APP_URL}/_next/static/:path*` },
        { source: "/favicon.ico", destination: `${APP_URL}/favicon.ico` },
        { source: "/api/:path*", destination: `${APP_URL}/api/:path*` },
      ],
    };
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
