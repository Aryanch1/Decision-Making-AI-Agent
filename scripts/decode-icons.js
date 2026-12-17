// Decodes assets/icon.b64 into the PNG files Expo expects.
// The icon ships as base64 text so the repository stays text only.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const data = Buffer.from(fs.readFileSync(path.join(root, 'assets', 'icon.b64'), 'utf8'), 'base64');
for (const name of ['icon.png', 'adaptive-icon.png', 'splash.png', 'favicon.png']) {
  fs.writeFileSync(path.join(root, 'assets', name), data);
}
console.log('Icons written from assets/icon.b64');
