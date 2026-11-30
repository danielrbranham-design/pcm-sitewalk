// App text config — change the product name here (colors/logo are in theme.css).
// Note: the installed-app name on the home screen comes from manifest.webmanifest.
(typeof window !== "undefined" ? window : self).APP_CONFIG = {
  productName: "PCM SiteWalk 360",
  companyName: "Paulson-Cheek Mechanical",
  companyShort: "PCM",
  prototypeLabel: "Prototype — sample data",
  // Microsoft OneDrive upload: the Entra app registration's IDs (not secrets). Leave blank to enter them
  // in the app instead (About → Microsoft OneDrive).
  msClientId: "",
  msTenantId: "",
  // Bump when you change app files so installed phones pick up the new version.
  version: "2.2.0"
};
