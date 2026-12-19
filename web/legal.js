(async function(){
  const versionEl = document.getElementById('legal-version');
  const dateEl = document.getElementById('legal-date');
  const reviewedEl = document.getElementById('legal-reviewed');
  const setText = (id, value) => { const el = document.getElementById(id); if (el && value) el.textContent = value; };
  const setLink = (id, href, text) => { const el = document.getElementById(id); if (!el) return; if (href) el.href = href; if (text) el.textContent = text; };
  const fillList = (id, items) => {
    const el = document.getElementById(id);
    if (!el || !Array.isArray(items) || !items.length) return;
    el.innerHTML = '';
    for (const item of items) { const li = document.createElement('li'); li.textContent = String(item); el.appendChild(li); }
  };
  try {
    const res = await fetch('./PRIVACY_MANIFEST.json', { cache: 'no-store' });
    if (!res.ok) return;
    const m = await res.json();
    if (versionEl && m.version) versionEl.textContent = m.version;
    if (dateEl && m.effectiveDate) dateEl.textContent = m.effectiveDate;
    if (reviewedEl && m.lastReviewed) reviewedEl.textContent = m.lastReviewed;
    setText('controller-name', m.controller?.name);
    setText('controller-email', m.controller?.email);
    setLink('controller-email-link', m.controller?.email ? `mailto:${m.controller.email}` : null, null);
    setText('controller-address', m.controller?.address);
    setLink('rights-email-link', m.rightsContactEmail ? `mailto:${m.rightsContactEmail}?subject=Datos%20personales` : null, null);
    setText('rights-email', m.rightsContactEmail || m.controller?.email);
    setLink('aaip-link', m.aaip?.url, null);
    setText('aaip-name', m.aaip?.name);
    setText('retention-summary', m.retention);
    fillList('data-map', m.dataMap);
    fillList('third-parties', m.thirdParties);
    fillList('native-permissions', m.nativePermissions);
  } catch (_) {}
})();
