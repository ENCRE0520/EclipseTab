import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const releaseDir = path.join(rootDir, 'release');

const pkgPath = path.join(rootDir, 'package.json');
const distManifestPath = path.join(distDir, 'manifest.json');

if (!fs.existsSync(distManifestPath)) {
    console.error(`Missing ${distManifestPath}. Run "npm run build" before packaging.`);
    process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const distManifest = JSON.parse(fs.readFileSync(distManifestPath, 'utf8'));
const version = pkg.version;

if (!version || distManifest.version !== version) {
    console.error(
        `Version mismatch: package.json is "${version}", dist/manifest.json is "${distManifest.version}".`
    );
    process.exit(1);
}

fs.mkdirSync(releaseDir, { recursive: true });

const targets = [
    {
        name: 'chrome',
        outputZip: path.join(releaseDir, `eclipse-tab-chrome-v${version}.zip`),
        transformManifest: (base) => {
            const manifest = JSON.parse(JSON.stringify(base));
            delete manifest.browser_specific_settings;
            delete manifest.chrome_settings_overrides;
            return manifest;
        },
    },
    {
        name: 'firefox',
        outputZip: path.join(releaseDir, `eclipse-tab-firefox-v${version}.zip`),
        transformManifest: (base) => {
            const manifest = JSON.parse(JSON.stringify(base));
            manifest.chrome_settings_overrides = {
                homepage: 'index.html',
            };
            return manifest;
        },
    },
];

for (const target of targets) {
    const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), `eclipse-tab-${target.name}-`));

    try {
        fs.cpSync(distDir, stageDir, {
            recursive: true,
            filter: (src) => {
                const base = path.basename(src);
                return base !== '.DS_Store' && base !== '__MACOSX' && !base.endsWith('.zip');
            },
        });

        const manifest = target.transformManifest(distManifest);
        fs.writeFileSync(
            path.join(stageDir, 'manifest.json'),
            JSON.stringify(manifest, null, 4) + '\n',
            'utf8'
        );

        fs.rmSync(target.outputZip, { force: true });

        const entries = fs.readdirSync(stageDir).sort();
        execFileSync('zip', ['-r', '-q', target.outputZip, ...entries], {
            cwd: stageDir,
            stdio: 'inherit',
        });

        const { size } = fs.statSync(target.outputZip);
        const sizeKb = (size / 1024).toFixed(2);
        console.log(`[${target.name}] ${target.outputZip} (${sizeKb} KB)`);
    } finally {
        fs.rmSync(stageDir, { recursive: true, force: true });
    }
}
