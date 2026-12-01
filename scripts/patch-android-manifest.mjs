import { readFile, writeFile } from "node:fs/promises";
const manifestPath = "android/app/src/main/AndroidManifest.xml";
let manifest = await readFile(manifestPath, "utf8");
const permission = '<uses-permission android:name="android.permission.RECORD_AUDIO" />';
const queries = ["<queries>", '  <intent>', '    <action android:name="android.speech.RecognitionService" />', "  </intent>", '  <package android:name="ir.mservices.market" />', "</queries>"].join("\n");
if (!manifest.includes("android.permission.RECORD_AUDIO")) manifest = manifest.replace(/<application\\b/, permission + "\n    <application");
if (!manifest.includes("android.speech.RecognitionService")) manifest = manifest.replace(/<application\\b/, queries + "\n    <application");
if (!manifest.includes("ir.mservices.market")) manifest = manifest.replace(/<queries>[\\s\\S]*?<\\/queries>/, match => match.replace("</queries>", '  <package android:name="ir.mservices.market" />\n</queries>'));
if (!manifest.includes("android.permission.RECORD_AUDIO") || !manifest.includes("android.speech.RecognitionService")) throw new Error("Could not safely patch Android manifest.");
await writeFile(manifestPath, manifest, "utf8");
console.log("Android microphone, speech and Myket package visibility configured.");

const gradlePath = "android/app/build.gradle";
let gradle = await readFile(gradlePath, "utf8");
if (!gradle.includes("maven.myket.ir")) {
  if (/repositories\\s*\\{/.test(gradle)) gradle = gradle.replace(/repositories\\s*\\{/, match => match + '\\n        maven { url "https://maven.myket.ir" }');
  else gradle = gradle.replace(/dependencies\\s*\\{/, 'repositories { maven { url "https://maven.myket.ir" } }\\n\\ndependencies {');
}
if (!gradle.includes("ir.myket:billing:2.2")) gradle = gradle.replace(/dependencies\\s*\\{/, match => match + '\\n    implementation "ir.myket:billing:2.2"');
if (!gradle.includes("marketApplicationId")) {
  const publicKey = (process.env.MYKET_IAB_PUBLIC_KEY || "").trim();
  if (!publicKey) throw new Error("MYKET_IAB_PUBLIC_KEY is required for a release build.");
  const escapedKey = publicKey.replace(/\\\\/g, "\\\\\\\\").replace(/"/g, '\\\\"');
  gradle = gradle.replace(/defaultConfig\\s*\\{/, 'defaultConfig {\\n        manifestPlaceholders = [marketApplicationId: "ir.mservices.market", marketBindAddress: "ir.mservices.market.InAppBillingService.BIND", marketPermission: "ir.mservices.market.BILLING"]\\n        buildConfigField "String", "IAB_PUBLIC_KEY", "\\\\\"' + escapedKey + '\\\\\""');
}
if (!gradle.includes("buildFeatures {")) gradle = gradle.replace(/android\\s*\\{/, 'android {\\n    buildFeatures { buildConfig true }');
if (!gradle.includes("signingConfigs {")) {
  const signing = `
    signingConfigs {
        release {
            storeFile file(System.getenv("LIR9_KEYSTORE_PATH"))
            storePassword System.getenv("LIR9_KEYSTORE_PASSWORD")
            keyAlias System.getenv("LIR9_KEY_ALIAS")
            keyPassword System.getenv("LIR9_KEY_PASSWORD")
        }
    }
`;
  gradle = gradle.replace(/buildTypes\\s*\\{/, signing + '\\n    buildTypes {');
}
if (!gradle.includes("signingConfig signingConfigs.release")) {
  gradle = gradle.replace(/release\\s*\\{/, match => match + '\\n            signingConfig signingConfigs.release');
}
await writeFile(gradlePath, gradle, "utf8");
console.log("Myket SDK, public key and release signing configured.");
