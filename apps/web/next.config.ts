import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Emit browser source maps so a Sentry stack trace names a real file and
  // line instead of a minified chunk offset.
  //
  // These maps are NOT served to users: the runner stage of apps/web/Dockerfile
  // deletes every .map after copying the static assets, and the deploy uploads
  // them to Sentry first (scripts/upload-sentry-sourcemaps.sh). A .map sitting
  // next to a bundle would hand any visitor the original TypeScript.
  //
  // Cost is build time and image-build disk, both in CI only.
  productionBrowserSourceMaps: true,
  // Workspace packages ship raw TypeScript (no build step), so Next has to
  // compile them the same way it compiles src/.
  transpilePackages: [
    "@influnet/api",
    "@influnet/core",
    "@influnet/tokens",
    "@influnet/types",
  ],
  // The longest a prerendered page may be served after it was made; past this a
  // visitor waits for a fresh one. Next's default is a year, which would show a
  // hidden or deleted profile to the next person who opened it. Only
  // app/public-profile uses timed prerendering.
  expireTime: 60,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
  // Baseline hardening headers. A CSP is deliberately not set here: it needs an
  // inventory of every script/style/img origin (Razorpay, Stream, Cloudinary,
  // Sentry) and would break pages if guessed.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
          // Report-only until the browser console shows no violations from real traffic.
          {
            key: "Content-Security-Policy-Report-Only",
            value: "object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'",
          },
        ],
      },
      // The phone app's files are named after their contents, so a phone keeps them.
      ...["/m/_expo/:path*", "/m/assets/:path*"].map((source) => ({
        source,
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      })),
    ];
  },
  async redirects() {
    // The early-access (Founder Pass) page was taken down; old links land home.
    return [
      { source: "/early-access", destination: "/", permanent: false },
      // Messages link to the app's verification screen. The website keeps that in settings.
      { source: "/dashboard/verification", destination: "/dashboard/settings?show=bio", permanent: false },
    ];
  },
  async rewrites() {
    return [
      // Discover is disabled for V1 (see the destination page's comment for
      // why this has to be a rewrite to a route outside app/dashboard/,
      // rather than a page living directly at this path).
      { source: "/dashboard/discover", destination: "/dashboard-discover-disabled" },
      // Every screen of the phone app is one page (lib/phone-app.ts). A missing
      // file under /m stays a 404.
      { source: "/m", destination: "/m/index.html" },
      { source: "/m/:path((?!_expo/|assets/).*)", destination: "/m/index.html" },
    ];
  },
};

export default nextConfig;
