const configuredDeploymentVersion = String(
  process.env.SCRIBER_DEPLOYMENT_VERSION ??
    process.env.APP_VERSION ??
    "",
).trim();

// Keep this value stable between API and client deployments. Set
// SCRIBER_DEPLOYMENT_VERSION during a release to make stale clients detectable.
export const DEPLOYMENT_VERSION = configuredDeploymentVersion || "1.0.0";
