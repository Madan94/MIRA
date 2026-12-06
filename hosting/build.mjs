// Bundle the SDK's mixed ESM/CommonJS dependencies for the Vercel Node runtime.
import { build } from 'esbuild';

await build({
  entryPoints: ['hosting/gateway.mjs'], outfile: '.hosted/gateway.mjs',
  bundle: true, platform: 'node', format: 'esm', target: 'node24',
  banner: { js: "import { createRequire as createNodeRequire } from 'node:module'; const require = createNodeRequire(import.meta.url);" },
});
