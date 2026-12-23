import type { NextConfig } from "next";
import { execSync } from "node:child_process";
import { securityHeaders } from "./src/lib/security-headers";

// One id per deployed build. Cloudflare Workers Builds exposes the commit SHA;
// local builds fall back to git, then to the build time.
function resolveDeploymentId(): string {
  const fromEnv =
    process.env.NEXT_DEPLOYMENT_ID ||
    process.env.WORKERS_CI_COMMIT_SHA ||
    process.env.CF_PAGES_COMMIT_SHA ||
    process.env.GITHUB_SHA;
  if (fromEnv) return fromEnv.slice(0, 12);
  try {
    return execSync("git rev-parse --short=12 HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return `b${Date.now().toString(36)}`;
  }
}

const deploymentId = resolveDeploymentId();

const nextConfig: NextConfig = {
  // Version-skew protection: a tab still running an older deployment gets a
  // full reload on its next navigation instead of mixing old JS/CSS with the
  // new pages (the "old design shows, then the new one" effect after deploys).
  deploymentId,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders(process.env.NODE_ENV === "development") }];
  },
  env: {
    NEXT_PUBLIC_APP_VERSION: deploymentId,
  },
  turbopack: {
    resolveAlias: {
      // Browser: full Firestore SDK. Server (Cloudflare Workers): fetch-based Lite SDK,
      // because the full SDK's gRPC/protobuf code uses eval, which Workers block.
      "firebase/firestore": {
        browser: "@firebase/firestore",
        default: "./src/lib/firestore-server-shim.ts",
      },
    },
  },
};

export default nextConfig;
