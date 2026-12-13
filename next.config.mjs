const isDev = process.env.NODE_ENV === "development";

// Security headers on every response (milestone 9).
// Content-Security-Policy: only this site's own scripts, styles, fonts and
// images; no plugins; no framing; forms only post to this site.
// Scripts keep 'unsafe-inline' because Next.js inlines its startup data: a
// nonce would need every page rendered per request, and the request pages use
// Partial Prerendering, which Next.js documents as incompatible with nonces.
// Styles keep 'unsafe-inline' for React style attributes (the budget bars).
// 'unsafe-eval' is only for `next dev` (React's error overlay).
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" }, // older browsers; CSP frame-ancestors for the rest
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  // HTTPS only for two years once a browser has seen the site over HTTPS (ignored on http://localhost).
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false, // no "X-Powered-By: Next.js"
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
  cacheComponents: true,
  partialPrefetching: true,
  // The purchase order PDF reads its font files at run time: ship them with
  // that route when the app is deployed (Vercel copies only the files it traces).
  outputFileTracingIncludes: {
    // keys are globs: the brackets of [number] are escaped
    "/requests/\\[number\\]/po": ["./node_modules/@fontsource/ibm-plex-*/files/ibm-plex-*-latin-*-normal.woff"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;