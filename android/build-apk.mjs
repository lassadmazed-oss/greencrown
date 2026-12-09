// Green Crown · builds the Android app and puts it on the site.
//   node android/build-apk.mjs
// 1. checks the signing key is there (Desktop\green-crown-android-cle, never in git);
// 2. builds the signed release APK with Gradle (Java from Android Studio);
// 3. checks the signature, then copies it to app/greencrown.apk, which the site links to.
// Before a new version: add one to versionCode and change versionName in android/app/build.gradle.kts.
// Then push to main: GitHub Pages publishes the new APK with the site.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const site = join(here, '..');
const win = process.platform === 'win32';

const gradle = readFileSync(join(here, 'app', 'build.gradle.kts'), 'utf8');
const code = gradle.match(/versionCode\s*=\s*(\d+)/)?.[1];
const name = gradle.match(/versionName\s*=\s*"([^"]+)"/)?.[1];
if (!code || !name) throw new Error('versionCode / versionName not found in android/app/build.gradle.kts');

const key = process.env.GREENCROWN_ANDROID_KEY || join(homedir(), 'Desktop', 'green-crown-android-cle', 'cle.properties');
if (!existsSync(key)) throw new Error(`signing key not found: ${key}\nWithout the same key, Android refuses to update the installed app.`);

const sdk = process.env.ANDROID_HOME || join(homedir(), 'AppData', 'Local', 'Android', 'Sdk');
const env = { ...process.env, ANDROID_HOME: sdk };
const studioJava = 'C:/Program Files/Android/Android Studio/jbr';
if (!env.JAVA_HOME && existsSync(studioJava)) env.JAVA_HOME = studioJava;

console.log(`Building Green Crown ${name} (${code})…`);
execFileSync(win ? 'cmd' : './gradlew', win ? ['/c', join(here, 'gradlew.bat'), '--quiet', 'assembleRelease'] : ['--quiet', 'assembleRelease'],
  { cwd: here, env, stdio: 'inherit' });

const apk = join(here, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
if (!existsSync(apk)) throw new Error('the build made no app-release.apk');

const tools = join(sdk, 'build-tools');
const latest = readdirSync(tools).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop();
const signer = join(tools, latest, win ? 'apksigner.bat' : 'apksigner');
const certs = execFileSync(win ? 'cmd' : signer, win ? ['/c', signer, 'verify', '--print-certs', apk] : ['verify', '--print-certs', apk],
  { env, encoding: 'utf8' });
const sha = certs.match(/SHA-256 digest:\s*([0-9a-f]+)/i)?.[1];
if (!sha) throw new Error('the APK is not signed');

mkdirSync(join(site, 'app'), { recursive: true });
const out = join(site, 'app', 'greencrown.apk');
copyFileSync(apk, out);
console.log(`OK  app/greencrown.apk · ${name} (${code}) · ${Math.round(statSync(out).size / 1024)} KB · key ${sha.slice(0, 8)}…${sha.slice(-8)}`);
console.log('Push to main and GitHub Pages publishes it with the site.');
