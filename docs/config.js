// App text config — change the product name here (colors/logo are in theme.css).
// Note: the installed-app name on the home screen comes from manifest.webmanifest.
(typeof window !== "undefined" ? window : self).APP_CONFIG = {
  productName: "PCM SiteWalk 360",
  companyName: "Paulson-Cheek Mechanical",
  companyShort: "PCM",
  prototypeLabel: "Prototype — sample data",
  // Microsoft OneDrive upload: the Entra app registration's IDs (not secrets). Leave blank to enter them
  // in the app instead (About → Microsoft OneDrive).
  msClientId: "e5df1f94-ddd1-4e95-98d9-66dd30db703c",
  msTenantId: "a481c7cf-e0a2-422d-92c2-852c10e4b358",
  // "" = the real app. "test" = the test copy (tools/publish_test.sh sets it): its own storage on the phone + a TEST label.
  instance: "",
  // Bump when you change app files so installed phones pick up the new version.
  version: "2.6.0"
};
