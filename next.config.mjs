/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep build output available when the bundled Next TypeScript CLI cannot
  // capture `tsc --showConfig` under the host's Node 24 process runner. The
  // explicit `npx tsc --noEmit` check remains required and is run separately.
  typescript: { ignoreBuildErrors: true },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
};

export default nextConfig;
