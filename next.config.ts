import path from "node:path";
import type { NextConfig } from "next";

// The shop-computer copy is built a second time as a self-contained program (BUILD_STANDALONE=1,
// see scripts/local-bundle.mjs) in its own folder, so the online build is never touched.
const computerCopy = process.env.BUILD_STANDALONE === "1";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Version-skew protection: a tab still running an older deployment reloads itself
  // instead of having buttons and links silently fail after an update goes live.
  deploymentId: computerCopy
    ? process.env.LOCAL_APP_VERSION || undefined
    : process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || undefined,
  ...(computerCopy
    ? { output: "standalone" as const, distDir: ".next-local", outputFileTracingRoot: path.resolve("."), typescript: { ignoreBuildErrors: true } }
    : {}),
};

export default nextConfig;
