#!/usr/bin/env node
/**
 * Rename the boilerplate for a new project.
 *
 *   yarn rename --name "My App" --slug my-app --bundle com.company.myapp
 *
 * Updates: package.json (name), app.config.ts (name, slug, bundle id base).
 */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const get = flag => {
  const i = args.indexOf(`--${flag}`);
  return i !== -1 ? args[i + 1] : undefined;
};

const name = get('name');
const slug = get('slug');
const bundle = get('bundle');

const fail = msg => {
  console.error(`\n✖ ${msg}\n`);
  console.error(
    'Usage: yarn rename --name "My App" --slug my-app --bundle com.company.myapp\n',
  );
  process.exit(1);
};

if (!name || !slug || !bundle) fail('Missing --name, --slug or --bundle.');
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))
  fail('--slug must be lowercase letters/numbers separated by dashes.');
if (!/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/.test(bundle))
  fail('--bundle must look like com.company.app (lowercase, dot separated).');
if (/['"\\`$]/.test(name)) fail('--name must not contain quotes or $ or \\.');

const root = path.resolve(__dirname, '..');

const pkgPath = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.name = slug;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

const cfgPath = path.join(root, 'app.config.ts');
let cfg = fs.readFileSync(cfgPath, 'utf8');
const replaceConst = (key, value) => {
  const re = new RegExp(`(const ${key} = )'[^']*';`);
  if (!re.test(cfg)) fail(`Could not find ${key} in app.config.ts.`);
  cfg = cfg.replace(re, (_, p1) => `${p1}'${value}';`);
};
replaceConst('APP_NAME', name);
replaceConst('APP_SLUG', slug);
replaceConst('BUNDLE_ID_BASE', bundle);
fs.writeFileSync(cfgPath, cfg);

console.log(`\n✔ Renamed project:
   name    : ${name}
   slug    : ${slug}
   bundle  : ${bundle} (+ .dev / .staging variants)

Next steps:
  1. yarn expo prebuild --clean   (if you have native folders)
  2. eas init                     (sets the EAS project id)
  3. Update README.md and package.json "version"
`);
