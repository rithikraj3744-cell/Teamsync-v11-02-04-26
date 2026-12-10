const { mkdirSync, copyFileSync, existsSync, readFileSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const root = resolve(__dirname, '..');
const dest = resolve(root, 'www');
mkdirSync(dest, { recursive: true });
for (const file of ['team-activity.js','teamsync-icon.png', 'app.js', 'device-login.js', 'surveys.js', 'survey-inbox.js', 'styles.css', 'portal.css', 'workspace.css', 'notifications-config.js', 'firebase-messaging-sw.js']) {
  copyFileSync(resolve(root, file), resolve(dest, file));
}
const scripts = ['android-update.js'];
// Added on the coordinated release branch; never referenced by the web HTML.
if (existsSync(resolve(root, 'android-release-manager.js'))) scripts.push('android-release-manager.js');
for (const file of scripts) copyFileSync(resolve(root, file), resolve(dest, file));
const index = readFileSync(resolve(root, 'index.html'), 'utf8');
if (!index.includes('</body>')) throw new Error('Missing closing body tag in TeamSync index.');
const tags = scripts.map(file => '<script src="' + file + '"></script>').join('\n');
writeFileSync(resolve(dest, 'index.html'), index.replace('</body>', tags + '\n</body>'));
