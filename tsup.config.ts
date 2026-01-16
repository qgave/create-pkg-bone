import { defineConfig } from 'tsup';
import { readFileSync } from 'node:fs';

const packageJson = JSON.parse(readFileSync('package.json', 'utf-8'));

export default defineConfig({
    entry: ['src/index.ts'],
    format: ['esm'],
    clean: true,
    minify: false,
    dts: false,
    sourcemap: false,
    target: 'node18',
    env: {
        CLI_VERSION: packageJson.version,
    },
});
