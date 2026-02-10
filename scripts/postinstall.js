/**
 * Postinstall patch: Fix SDK response validation bug.
 * The slack-apimatic-sdk-sdk expects `ok` to be a string but Slack
 * returns it as a boolean, causing ResponseValidationError.
 * This patch makes validation lenient (returns raw value on mismatch).
 */
const fs = require('fs');
const path = require('path');

const filePath = path.join(
  __dirname,
  '..',
  'node_modules',
  '@apimatic',
  'core',
  'lib',
  'http',
  'requestBuilder.js'
);

if (!fs.existsSync(filePath)) {
  console.log('[postinstall] requestBuilder.js not found, skipping patch.');
  process.exit(0);
}

let content = fs.readFileSync(filePath, 'utf-8');

const original = `    if (mappingResult.errors) {
        throw errorCreater(mappingResult.errors);
    }`;

const patched = `    if (mappingResult.errors) {
        // Lenient mode: return raw value instead of throwing on schema mismatch
        return value;
    }`;

if (content.includes(patched)) {
  console.log('[postinstall] SDK already patched.');
} else if (content.includes(original)) {
  content = content.replace(original, patched);
  fs.writeFileSync(filePath, content, 'utf-8');
  console.log('[postinstall] SDK response validation patched successfully.');
} else {
  console.log('[postinstall] Could not find validation code to patch.');
}
