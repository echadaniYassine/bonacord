/** @type {import('next').NextConfig} */
const nextConfig = {
  /* config options here */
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