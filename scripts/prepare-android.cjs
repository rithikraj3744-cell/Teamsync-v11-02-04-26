const { mkdirSync, copyFileSync } = require('node:fs');
const { resolve } = require('node:path');
const root = resolve(__dirname, '..');
const dest = resolve(root, 'www');
mkdirSync(dest, { recursive: true });
for (const file of ['team-activity.js','teamsync-icon.png', 'index.html', 'app.js', 'device-login.js', 'surveys.js', 'survey-inbox.js', 'styles.css', 'portal.css', 'workspace.css', 'notifications-config.js', 'firebase-messaging-sw.js']) {
  copyFileSync(resolve(root, file), resolve(dest, file));
}
