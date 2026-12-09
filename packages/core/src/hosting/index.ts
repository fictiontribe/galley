/**
 * hosting — "Host the editor online": creating a hosted install for one site
 * on the person's own account with a host (Fly.io, Google Cloud, Cloudflare in
 * front of a computer of yours, any server with Docker, or one a plugin registers).
 * See docs/cloud-install.md.
 */
export * from "./types";
export {
  addressProblem,
  addressProblemEnglish,
  checkAddress,
  checkAddresses,
  checkEditorName,
  defaultEditorName,
  deriveAddresses,
  depthBelow,
  EDITOR_NAME,
  editorNameProblem,
  MAX_EDITOR_NAME,
  normalizeAddress,
  resolveAddresses,
} from "./addresses";
export type { AddressesProblem, AddressField, AddressProblem, EditorNameProblem } from "./addresses";
export { CADDY_IMAGE, CLOUDFLARED_IMAGE, defaultImage, IMAGE_REFERENCE, INSTALL_PORT, installEnvironment, RECIPE_PROXIES, recipeFiles, SHARED_PROXY_NETWORK } from "./recipe";
export type { RecipeInput, RecipeProxy } from "./recipe";
export { HostingError, scrubHostingError, scrubText, secretParts, shapeForHttp } from "./errors";
export type { HostingReason } from "./errors";
export { createHostingService, PLAN_TTL_MS, repositoryAddress } from "./service";
export type { HostingService, HostingServiceOptions } from "./service";
export { BUILT_IN_EDITOR_HOSTS, builtInEditorHosts, editorHostsAbsent, registerEditorHost } from "./registry";
export { createFlyHost, FLY_API, FLY_DEFAULT_REGION, FLY_REGION_IDS, flyCost, flyRegionName, flyRegions, volumeName } from "./fly";
export { createGcpHost, GCP_DEFAULT_REGION, GCP_DISK_GB, GCP_FOLDER, GCP_IMAGE, GCP_LABEL, GCP_SIZES, gcpCost, gcpNames, gcpRecipeFiles, gcpRegionName, gcpStartupScript } from "./gcp";
export type { GcpSize } from "./gcp";
export { GCP_APIS, GCP_PERMISSIONS, GCP_ROLES, normalizeServiceAccountKey, parseServiceAccountKey, serviceAccountKeyHint } from "./gcp-api";
export { cloudflareCost, createCloudflareEditorHost } from "./cloudflare";
export { CLOUDFLARE_API } from "./cloudflare-api";
export { createOwnServerHost, ownServerCost } from "./own-server";
export { recordComment, TAG_KEY } from "./tag";
export { recordPath, setupCodePath } from "./record";
