// Keep this empty until upstream explicitly designates a stable release.
// Record the exact reviewed Blood version and link to upstream's stability announcement here.
const stableBlood = new Set();

export function checkRelease(core, blood, approved = stableBlood) {
  if (!/^0\./.test(core) && !approved.has(blood)) {
    throw Error(`Micrograph ${core} requires a confirmed stable Blood release. Blood ${blood} has no stability approval.`);
  }
}
