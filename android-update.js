(() => {
  'use strict';
  const cap = window.Capacitor;
  const native = cap?.getPlatform?.() === 'android' ? cap.Plugins?.AppUpdate : null;
  if (!native || !document.body || document.getElementById('android-update-banner')) return;

  const endpoint = 'https://teamsyncv11.vercel.app/api/android-release';
  let dismissed = 0;
  let lastCheck = 0;
  let busy = false;
  let appVersion;
  let offeredVersion = 0;
  let offeredHref = '';

  const ui = document.createElement('aside');
  ui.id = 'android-update-banner';
  ui.hidden = true;
  ui.setAttribute('aria-label', 'TeamSync Android update');
  ui.setAttribute('aria-live', 'polite');
  Object.assign(ui.style, {
    position: 'fixed', zIndex: '2147480000', left: '12px', right: '12px',
    bottom: 'max(16px, env(safe-area-inset-bottom))', maxWidth: '430px',
    margin: 'auto', padding: '16px', background: '#101c32', color: '#f0f5ff',
    border: '1px solid #4877a9', borderRadius: '14px',
    boxShadow: '0 8px 30px rgba(0,0,0,.36)'
  });
  const title = document.createElement('strong');
  const notes = document.createElement('p');
  Object.assign(notes.style, { margin: '8px 0', maxHeight: '90px', overflow: 'auto', whiteSpace: 'pre-wrap' });
  const status = document.createElement('p');
  status.style.margin = '8px 0';
  status.setAttribute('role', 'status');
  const buttons = document.createElement('div');
  Object.assign(buttons.style, { display: 'flex', gap: '8px', flexWrap: 'wrap' });
  const update = document.createElement('button');
  update.type = 'button';
  update.className = 'btn btn-p';
  update.textContent = 'Update now';
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'btn btn-s';
  dismiss.textContent = 'Not now';
  buttons.append(update, dismiss);
  ui.append(title, notes, status, buttons);
  document.body.append(ui);

  dismiss.addEventListener('click', () => {
    dismissed = offeredVersion;
    ui.hidden = true;
  });
  update.addEventListener('click', async () => {
    if (!offeredHref || ui.hidden) return;
    update.disabled = true;
    try {
      await native.openDownload({ url: offeredHref });
      status.textContent = 'After the browser downloads the APK, open it and choose Update. Keep the existing app installed.';
    } catch {
      status.textContent = 'Could not open the download. Try again.';
    } finally {
      update.disabled = false;
    }
  });

  async function checkRelease() {
    const now = Date.now();
    if (busy || document.hidden || now - lastCheck < 5000) return;
    busy = true;
    lastCheck = now;
    let timer;
    try {
      if (appVersion === undefined) {
        const build = await native.getBuildInfo();
        if (!Number.isSafeInteger(build?.versionCode) || build.versionCode < 1) return;
        appVersion = build.versionCode;
      }
      const abort = new AbortController();
      timer = setTimeout(() => abort.abort(), 8000);
      const result = await fetch(endpoint, { cache: 'no-store', credentials: 'omit', signal: abort.signal });
      if (!result.ok) return;
      const release = (await result.json())?.release;
      const v = release?.versionCode;
      if (!Number.isSafeInteger(v) || v <= appVersion || v > 2147483647 ||
          release.downloadUrl !== endpoint + '?download=' + v ||
          !/^[a-f0-9]{64}$/i.test(release.sha256 || '')) {
        ui.hidden = true;
        offeredHref = '';
        offeredVersion = 0;
        return;
      }
      if (v === dismissed) return;
      if (v !== offeredVersion) status.textContent = '';
      offeredVersion = v;
      offeredHref = release.downloadUrl;
      const name = typeof release.versionName === 'string' ? release.versionName.trim().slice(0, 30) : '';
      title.textContent = 'Update available' + (name ? ': TeamSync ' + name : '');
      notes.textContent = typeof release.notes === 'string' && release.notes.trim()
        ? release.notes.trim().slice(0, 1000) : 'A newer TeamSync APK is ready to download.';
      ui.hidden = false;
    } catch {
      // Offline or unavailable updates never block normal app use.
    } finally {
      clearTimeout(timer);
      busy = false;
    }
  }

  document.addEventListener('visibilitychange', checkRelease);
  setInterval(checkRelease, 60000);
  void checkRelease();
})();
