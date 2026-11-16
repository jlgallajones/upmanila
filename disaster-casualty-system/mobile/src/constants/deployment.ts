const configuredDeploymentVersion = String(
  process.env.EXPO_PUBLIC_DEPLOYMENT_VERSION ?? "",
).trim();

// Match this value with SCRIBER_DEPLOYMENT_VERSION on the API for each release.
export const CLIENT_DEPLOYMENT_VERSION =
  configuredDeploymentVersion || "1.0.0";
