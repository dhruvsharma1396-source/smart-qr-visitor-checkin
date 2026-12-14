(function () {
  'use strict';

  const STORAGE_KEY = 'veropass_state_v1';
  const SECRET_SALT = 'VP-SIGN-2026-KEY';
  const TOKEN_INTERVAL_SEC = 60;

  let state = null;
  let activeView = 'kiosk';
  let kioskToken = generateKioskToken();
  let countdownSec = TOKEN_INTERVAL_SEC;
  let countdownTimer = null;
  let currentMobilePassId = null;
  let consoleFilter = 'ALL';
  let consoleQuery = '';
  let cameraStream = null;
  let scanRafId = null;
  let channel = null;

  if ('BroadcastChannel' in window) {
    channel = new BroadcastChannel('veropass_sync');
    channel.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'STATE_UPDATED') {
        state = loadState();
        renderAll();
      }
    });
  }

  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      state = loadState();
      renderAll();
    }
  });

  // ==================== UTILITIES ====================
  function computeSig(str) {
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    const input = str + '|' + SECRET_SALT;
    for (let i = 0; i < input.length; i++) {
      const ch = input.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= ch + i;
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
    const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
    return (p1 + p2).slice(0, 10).toUpperCase();
  }

  function generateKioskToken() {
    const rand = Math.floor(100000 + Math.random() * 900000);
    return 'KT-' + rand.toString(36).toUpperCase();
  }

  function generatePassId() {
    const suffix = Math.floor(1000 + Math.random() * 9000);
    return 'VP-2026-' + suffix;
  }

  function formatTime(isoStr) {
    if (!isoStr) return '—';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function buildPassPayload(visitor) {
    const core = `${visitor.id}|${visitor.fullName}|${visitor.expiresAt}`;
    return JSON.stringify({
      v: 1,
      id: visitor.id,
      name: visitor.fullName,
      company: visitor.company,
      host: visitor.host,
      exp: visitor.expiresAt,
      sig: computeSig(core)
    });
  }

  function verifyPassPayload(rawText) {
    const trimmed = (rawText || '').trim();
    if (!trimmed) {
      return { ok: false, reason: 'Empty QR code or pass ID.' };
    }

    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (!parsed.id || !parsed.sig || !parsed.exp) {
          return { ok: false, reason: 'Malformed VeroPass QR payload.' };
        }
        const expected = computeSig(`${parsed.id}|${parsed.name}|${parsed.exp}`);
        if (parsed.sig !== expected) {
          return { ok: false, reason: 'Cryptographic signature mismatch — QR may be tampered.' };
        }
        if (Date.now() > new Date(parsed.exp).getTime()) {
          return { ok: false, reason: 'Pass has expired.', id: parsed.id };
        }
        const record = state.visitors.find((v) => v.id === parsed.id);
        if (!record) {
          return { ok: false, reason: `Pass ${parsed.id} is not registered in this building directory.` };
        }
        return { ok: true, visitor: record, verifiedBy: 'Signed QR Payload' };
      } catch (_err) {
        return { ok: false, reason: 'Unrecognized JSON QR payload.' };
      }
    }

    const match = state.visitors.find((v) => v.id.toUpperCase() === trimmed.toUpperCase());
    if (!match) {
      return { ok: false, reason: `No visitor pass found matching "${trimmed}".` };
    }
    if (Date.now() > new Date(match.expiresAt).getTime()) {
      return { ok: false, reason: `Pass ${match.id} has expired.`, visitor: match };
    }
    return { ok: true, visitor: match, verifiedBy: 'Directory Pass ID' };
  }

  function getDefaultVisitors() {
    const now = Date.now();
    const min = 60 * 1000;
    const hr = 60 * min;
    return [
      {
        id: 'VP-2026-4812',
        fullName: 'Ananya Deshmukh',
        email: 'ananya@kinetix.io',
        phone: '+91 98201 44120',
        company: 'Kinetix Cloud',
        purpose: 'Meeting',
        host: 'Priya Sharma (Engineering)',
        notes: 'Laptop #KX-19',
        status: 'CHECKED_IN',
        kiosk: 'Apex Tower — Main Lobby A',
        createdAt: new Date(now - 45 * min).toISOString(),
        checkedInAt: new Date(now - 44 * min).toISOString(),
        checkedOutAt: null,
        expiresAt: new Date(now + 8 * hr).toISOString()
      },
      {
        id: 'VP-2026-3905',
        fullName: 'Lucas Meyer',
        email: 'lmeyer@nordicfreight.com',
        phone: '+1 415 555 0148',
        company: 'Nordic Freight Co.',
        purpose: 'Delivery',
        host: 'Marcus Vance (Operations)',
        notes: 'Server rack parcel',
        status: 'PENDING',
        kiosk: 'Apex Tower — Main Lobby A',
        createdAt: new Date(now - 12 * min).toISOString(),
        checkedInAt: null,
        checkedOutAt: null,
        expiresAt: new Date(now + 6 * hr).toISOString()
      },
      {
        id: 'VP-2026-7120',
        fullName: 'Sophia Chen',
        email: 'sophia.chen@designlab.co',
        phone: '+1 650 555 0199',
        company: 'DesignLab Studio',
        purpose: 'Interview',
        host: 'Elena Rostova (People & Talent)',
        notes: 'Portfolio review',
        status: 'PRE_REGISTERED',
        kiosk: 'Pre-Registered',
        createdAt: new Date(now - 90 * min).toISOString(),
        checkedInAt: null,
        checkedOutAt: null,
        expiresAt: new Date(now + 10 * hr).toISOString()
      },
      {
        id: 'VP-2026-2058',
        fullName: 'Rohan Kapoor',
        email: 'rohan@gridworks.in',
        phone: '+91 98110 77432',
        company: 'GridWorks Energy',
        purpose: 'Maintenance',
        host: 'Aisha Patel (Security & Facilities)',
        notes: 'HVAC inspection',
        status: 'CHECKED_OUT',
        kiosk: 'Apex Tower — Main Lobby A',
        createdAt: new Date(now - 3 * hr).toISOString(),
        checkedInAt: new Date(now - 175 * min).toISOString(),
        checkedOutAt: new Date(now - 35 * min).toISOString(),
        expiresAt: new Date(now + 5 * hr).toISOString()
      }
    ];
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.settings && Array.isArray(parsed.visitors)) {
          return parsed;
        }
      }
    } catch (_err) {
      // Fallback to seed state
    }
    const seed = {
      settings: {
        kioskName: 'Apex Tower — Main Lobby A',
        approvalMode: 'INSTANT',
        autoRotate: true
      },
      visitors: getDefaultVisitors()
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    } catch (_err) {
      // Ignore storage quota errors in private browsing
    }
    return seed;
  }

  function saveState(nextState = state, broadcast = true) {
    state = nextState;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      if (broadcast && channel) {
        channel.postMessage({ type: 'STATE_UPDATED' });
      }
    } catch (_err) {
      // Ignore storage quota errors in private browsing
    }
  }

  function showToast(message) {
    const region = document.getElementById('toast-region');
    if (!region) return;
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    region.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3400);
  }

  function drawQrToCanvas(canvas, text, sizePx) {
    if (!canvas || typeof window.qrcode !== 'function') return;
    const qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const count = qr.getModuleCount();
    const quiet = 3;
    const totalModules = count + quiet * 2;
    const scale = Math.max(2, Math.floor(sizePx / totalModules));
    const dim = totalModules * scale;

    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, dim, dim);
    ctx.fillStyle = '#0f172a';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) {
          ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
        }
      }
    }
  }

  function statusMeta(status) {
    switch (status) {
      case 'CHECKED_IN':
        return { label: 'CHECKED IN', cls: 'status-checked-in' };
      case 'PENDING':
        return { label: 'PENDING APPROVAL', cls: 'status-pending' };
      case 'PRE_REGISTERED':
        return { label: 'PRE-REGISTERED', cls: 'status-pre-reg' };
      case 'CHECKED_OUT':
        return { label: 'CHECKED OUT', cls: 'status-checked-out' };
      case 'REVOKED':
        return { label: 'REVOKED', cls: 'status-revoked' };
      default:
        return { label: status, cls: 'status-checked-out' };
    }
  }

  // ==================== NAVIGATION ====================
  function setActiveView(viewName) {
    if (activeView === 'scanner' && viewName !== 'scanner') {
      stopCamera();
    }
    activeView = viewName;
    document.querySelectorAll('.view-panel').forEach((panel) => {
      panel.classList.toggle('is-active', panel.id === 'view-' + viewName);
    });
    document.querySelectorAll('.nav-tab').forEach((tab) => {
      const isMatch = tab.dataset.view === viewName;
      tab.classList.toggle('is-active', isMatch);
      tab.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    });
    if (viewName === 'kiosk') {
      renderKiosk();
    } else if (viewName === 'scanner') {
      renderScannerChips();
    } else if (viewName === 'console') {
      renderConsole();
    }
  }

  function getKioskCheckInUrl() {
    const base = window.location.href.split('?')[0].split('#')[0];
    const params = new URLSearchParams({
      view: 'checkin',
      kiosk: state.settings.kioskName,
      token: kioskToken
    });
    return `${base}?${params.toString()}`;
  }

  // ==================== VIEW 1: LOBBY KIOSK ====================
  function renderKiosk() {
    document.getElementById('header-kiosk-pill').textContent = state.settings.kioskName;
    document.getElementById('kiosk-location-label').textContent = state.settings.kioskName;
    document.getElementById('kiosk-policy-tag').textContent =
      state.settings.approvalMode === 'INSTANT' ? 'Instant Digital Pass' : 'Host Approval Mode';
    document.getElementById('kiosk-token-display').textContent = kioskToken;

    const canvas = document.getElementById('kiosk-qr-canvas');
    drawQrToCanvas(canvas, getKioskCheckInUrl(), 250);

    const onsite = state.visitors.filter((v) => v.status === 'CHECKED_IN').length;
    const pending = state.visitors.filter((v) => v.status === 'PENDING').length;
    const today = state.visitors.length;

    document.getElementById('kiosk-stat-onsite').textContent = onsite;
    document.getElementById('kiosk-stat-today').textContent = today;
    document.getElementById('kiosk-stat-pending').textContent = pending;
    document.getElementById('nav-onsite-badge').textContent = onsite;

    const feed = document.getElementById('kiosk-recent-feed');
    feed.replaceChildren();
    const recent = state.visitors.slice(0, 4);
    if (recent.length === 0) {
      const emptyLi = document.createElement('li');
      emptyLi.className = 'recent-feed-item';
      emptyLi.textContent = 'No visitors recorded yet today.';
      feed.appendChild(emptyLi);
      return;
    }

    recent.forEach((v) => {
      const li = document.createElement('li');
      li.className = 'recent-feed-item';
      const left = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = v.fullName;
      const sub = document.createElement('span');
      sub.textContent = `${v.company} • ${v.purpose}`;
      left.append(strong, sub);

      const badge = document.createElement('span');
      const meta = statusMeta(v.status);
      badge.className = `status-pill ${meta.cls}`;
      badge.textContent = meta.label;

      li.append(left, badge);
      feed.appendChild(li);
    });
  }

  function startKioskCountdown() {
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = setInterval(() => {
      const timerWrap = document.getElementById('kiosk-timer-wrap');
      if (!state.settings.autoRotate) {
        document.getElementById('kiosk-countdown').textContent = 'Static';
        if (timerWrap) timerWrap.style.opacity = '0.6';
        return;
      }
      if (timerWrap) timerWrap.style.opacity = '1';
      countdownSec -= 1;
      if (countdownSec <= 0) {
        countdownSec = TOKEN_INTERVAL_SEC;
        kioskToken = generateKioskToken();
        if (activeView === 'kiosk') {
          renderKiosk();
        }
      }
      document.getElementById('kiosk-countdown').textContent = countdownSec + 's';
      const circle = document.getElementById('kiosk-timer-circle');
      if (circle) {
        const circumference = 50.26;
        const offset = circumference * (1 - countdownSec / TOKEN_INTERVAL_SEC);
        circle.style.strokeDashoffset = offset.toFixed(2);
      }
    }, 1000);
  }

  // ==================== VIEW 2: MOBILE CHECK-IN ====================
  function updateCheckInBanner(kioskLabel, tokenLabel) {
    document.getElementById('checkin-kiosk-badge').textContent = 'Verified Kiosk: ' + kioskLabel;
    document.getElementById('checkin-token-meta').textContent = 'Session token ' + tokenLabel + ' • Active';
  }

  function showIssuedMobilePass(visitorId) {
    const visitor = state.visitors.find((v) => v.id === visitorId);
    if (!visitor) return;
    currentMobilePassId = visitor.id;

    document.getElementById('checkin-form-container').hidden = true;
    document.getElementById('checkin-pass-container').hidden = false;

    const meta = statusMeta(visitor.status);
    document.getElementById('pass-name').textContent = visitor.fullName;
    document.getElementById('pass-company').textContent = visitor.company;
    const pill = document.getElementById('pass-status-pill');
    pill.textContent = meta.label;
    pill.className = 'status-pill ' + meta.cls;

    document.getElementById('pass-id-display').textContent = visitor.id;
    document.getElementById('pass-host').textContent = visitor.host;
    document.getElementById('pass-purpose').textContent = visitor.purpose;
    document.getElementById('pass-checkin-time').textContent = formatTime(visitor.checkedInAt || visitor.createdAt);
    document.getElementById('pass-expiry-time').textContent = formatTime(visitor.expiresAt);

    const checkoutBtn = document.getElementById('mobile-checkout-btn');
    checkoutBtn.disabled = visitor.status === 'CHECKED_OUT' || visitor.status === 'REVOKED';
    checkoutBtn.textContent = visitor.status === 'CHECKED_OUT' ? 'Checked Out' : 'Self Check Out';

    const canvas = document.getElementById('mobile-pass-qr-canvas');
    drawQrToCanvas(canvas, buildPassPayload(visitor), 210);
  }

  function resetMobileToForm() {
    currentMobilePassId = null;
    const form = document.getElementById('walkin-form');
    form.reset();
    document.getElementById('checkin-pass-container').hidden = true;
    document.getElementById('checkin-form-container').hidden = false;
    updateCheckInBanner(state.settings.kioskName, kioskToken);
  }

  function downloadPassPng(canvasId, passId) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `${passId || 'veropass'}-qr.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('QR pass downloaded as PNG.');
  }

  function printVisitorBadge(visitor) {
    const sheet = document.getElementById('print-badge-sheet');
    if (!sheet || !visitor) return;
    sheet.replaceChildren();

    const card = document.createElement('div');
    card.style.cssText = 'max-width:340px;border:2px solid #0f172a;border-radius:14px;padding:20px;text-align:center;';

    const brand = document.createElement('div');
    brand.style.cssText = 'font-size:12px;font-weight:800;letter-spacing:0.12em;color:#1d4ed8;margin-bottom:6px;';
    brand.textContent = 'VISITOR ACCESS BADGE';

    const name = document.createElement('h1');
    name.style.cssText = 'margin:0;font-size:22px;';
    name.textContent = visitor.fullName;

    const comp = document.createElement('p');
    comp.style.cssText = 'margin:4px 0 14px;color:#475569;font-size:14px;';
    comp.textContent = visitor.company;

    const canvas = document.createElement('canvas');
    drawQrToCanvas(canvas, buildPassPayload(visitor), 180);

    const idEl = document.createElement('div');
    idEl.style.cssText = 'margin:10px 0;font-family:monospace;font-weight:700;font-size:14px;';
    idEl.textContent = visitor.id;

    const hostEl = document.createElement('p');
    hostEl.style.cssText = 'margin:4px 0;font-size:13px;';
    hostEl.textContent = 'Host: ' + visitor.host;

    const timeEl = document.createElement('p');
    timeEl.style.cssText = 'margin:4px 0;font-size:12px;color:#475569;';
    timeEl.textContent = `Purpose: ${visitor.purpose} • Valid until ${formatTime(visitor.expiresAt)}`;

    card.append(brand, name, comp, canvas, idEl, hostEl, timeEl);
    sheet.appendChild(card);
    window.print();
  }

  // ==================== VIEW 3: GATE SCANNER ====================
  function renderScannerChips() {
    const container = document.getElementById('scanner-quick-chips');
    if (!container) return;
    container.replaceChildren();

    state.visitors.slice(0, 4).forEach((v) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'test-chip';
      btn.textContent = `${v.id} (${v.fullName.split(' ')[0]})`;
      btn.addEventListener('click', () => {
        runGateVerification(buildPassPayload(v));
      });
      container.appendChild(btn);
    });

    const badBtn = document.createElement('button');
    badBtn.type = 'button';
    badBtn.className = 'test-chip';
    badBtn.textContent = 'Tampered QR Test';
    badBtn.addEventListener('click', () => {
      runGateVerification(JSON.stringify({
        v: 1,
        id: 'VP-2026-9999',
        name: 'Forged Guest',
        exp: new Date(Date.now() + 3600000).toISOString(),
        sig: 'INVALID000'
      }));
    });
    container.appendChild(badBtn);
  }

  function runGateVerification(rawText) {
    const emptyEl = document.getElementById('scan-result-empty');
    const bodyEl = document.getElementById('scan-result-body');
    emptyEl.hidden = true;
    bodyEl.hidden = false;
    bodyEl.replaceChildren();

    const res = verifyPassPayload(rawText);

    const banner = document.createElement('div');
    const title = document.createElement('strong');
    const desc = document.createElement('p');

    if (!res.ok) {
      banner.className = 'scan-outcome-banner is-invalid';
      title.textContent = 'Verification Failed';
      desc.textContent = res.reason;
      banner.append(title, desc);
      bodyEl.appendChild(banner);
      return;
    }

    const v = res.visitor;
    if (v.status === 'REVOKED' || v.status === 'CHECKED_OUT') {
      banner.className = 'scan-outcome-banner is-invalid';
      title.textContent = v.status === 'REVOKED' ? 'Pass Revoked — Deny Entry' : 'Already Checked Out';
      desc.textContent = `Verified via ${res.verifiedBy}. Current status: ${statusMeta(v.status).label}.`;
    } else if (v.status === 'PENDING') {
      banner.className = 'scan-outcome-banner is-warn';
      title.textContent = 'Awaiting Host Approval';
      desc.textContent = `Verified via ${res.verifiedBy}, but host approval is still pending.`;
    } else {
      banner.className = 'scan-outcome-banner is-valid';
      title.textContent = v.status === 'PRE_REGISTERED' ? 'Valid Pre-Reg Pass — Ready for Check-In' : 'Valid Active Pass — Access Granted';
      desc.textContent = `Cryptographic check passed (${res.verifiedBy}).`;
    }
    banner.append(title, desc);

    const dl = document.createElement('dl');
    dl.className = 'pass-meta-grid';
    const pairs = [
      ['Visitor', `${v.fullName} (${v.company})`],
      ['Pass ID', v.id],
      ['Host', v.host],
      ['Status', statusMeta(v.status).label],
      ['Check-In', formatTime(v.checkedInAt)],
      ['Valid Until', formatTime(v.expiresAt)]
    ];
    pairs.forEach(([k, val]) => {
      const wrap = document.createElement('div');
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = val;
      wrap.append(dt, dd);
      dl.appendChild(wrap);
    });

    const actions = document.createElement('div');
    actions.className = 'pass-action-row';

    if (v.status === 'PRE_REGISTERED' || v.status === 'PENDING') {
      const admitBtn = document.createElement('button');
      admitBtn.type = 'button';
      admitBtn.className = 'btn btn-primary';
      admitBtn.textContent = v.status === 'PENDING' ? 'Approve & Check In' : 'Check In Visitor';
      admitBtn.addEventListener('click', () => {
        updateVisitorStatus(v.id, 'CHECKED_IN');
        runGateVerification(buildPassPayload(v));
      });
      actions.appendChild(admitBtn);
    } else if (v.status === 'CHECKED_IN') {
      const outBtn = document.createElement('button');
      outBtn.type = 'button';
      outBtn.className = 'btn btn-primary';
      outBtn.textContent = 'Check Out Visitor';
      outBtn.addEventListener('click', () => {
        updateVisitorStatus(v.id, 'CHECKED_OUT');
        runGateVerification(buildPassPayload(v));
      });
      actions.appendChild(outBtn);
    }

    const badgeBtn = document.createElement('button');
    badgeBtn.type = 'button';
    badgeBtn.className = 'btn btn-secondary';
    badgeBtn.textContent = 'View Badge';
    badgeBtn.addEventListener('click', () => openPassModal(v.id));
    actions.appendChild(badgeBtn);

    bodyEl.append(banner, dl, actions);
  }

  async function startCamera() {
    const video = document.getElementById('scanner-video');
    const canvas = document.getElementById('scanner-canvas');
    const placeholder = document.getElementById('camera-placeholder');
    const overlay = document.getElementById('scanner-overlay');
    const statusText = document.getElementById('camera-status-text');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      statusText.textContent = 'Camera API unavailable in this browser context. Use "Upload QR Pass PNG" or Pass ID lookup.';
      return;
    }

    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }
      });
      video.srcObject = cameraStream;
      await video.play();
      placeholder.hidden = true;
      video.hidden = false;
      overlay.hidden = false;

      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const tick = () => {
        if (!cameraStream) return;
        if (video.readyState === video.HAVE_ENOUGH_DATA) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          if (typeof window.jsQR === 'function') {
            const code = window.jsQR(imageData.data, imageData.width, imageData.height, {
              inversionAttempts: 'dontInvert'
            });
            if (code && code.data) {
              stopCamera();
              showToast('QR code detected.');
              runGateVerification(code.data);
              return;
            }
          }
        }
        scanRafId = requestAnimationFrame(tick);
      };
      scanRafId = requestAnimationFrame(tick);
    } catch (err) {
      statusText.textContent = `Camera permission denied or unavailable (${err.name}). Upload a QR PNG or use Pass ID lookup.`;
    }
  }

  function stopCamera() {
    if (scanRafId) {
      cancelAnimationFrame(scanRafId);
      scanRafId = null;
    }
    if (cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      cameraStream = null;
    }
    const video = document.getElementById('scanner-video');
    const placeholder = document.getElementById('camera-placeholder');
    const overlay = document.getElementById('scanner-overlay');
    if (video) {
      video.srcObject = null;
      video.hidden = true;
    }
    if (overlay) overlay.hidden = true;
    if (placeholder) placeholder.hidden = false;
  }

  function decodeUploadedQrFile(file) {
    if (!file || typeof window.jsQR !== 'function') return;
    const img = new Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = window.jsQR(imageData.data, imageData.width, imageData.height);
      URL.revokeObjectURL(objUrl);
      if (decoded && decoded.data) {
        showToast('Decoded QR pass from uploaded image.');
        runGateVerification(decoded.data);
      } else {
        runGateVerification('');
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      showToast('Could not read uploaded image.');
    };
    img.src = objUrl;
  }

  // ==================== VIEW 4: FRONT DESK CONSOLE ====================
  function updateVisitorStatus(visitorId, nextStatus) {
    const idx = state.visitors.findIndex((v) => v.id === visitorId);
    if (idx === -1) return;
    const updated = { ...state.visitors[idx], status: nextStatus };
    const nowIso = new Date().toISOString();
    if (nextStatus === 'CHECKED_IN' && !updated.checkedInAt) {
      updated.checkedInAt = nowIso;
    }
    if (nextStatus === 'CHECKED_OUT') {
      updated.checkedOutAt = nowIso;
    }
    state.visitors[idx] = updated;
    saveState();
    renderAll();
    if (currentMobilePassId === visitorId) {
      showIssuedMobilePass(visitorId);
    }
    showToast(`Visitor ${updated.fullName} marked as ${statusMeta(nextStatus).label}.`);
  }

  function renderConsole() {
    const onsite = state.visitors.filter((v) => v.status === 'CHECKED_IN').length;
    const pending = state.visitors.filter((v) => v.status === 'PENDING').length;
    const prereg = state.visitors.filter((v) => v.status === 'PRE_REGISTERED').length;
    const out = state.visitors.filter((v) => v.status === 'CHECKED_OUT').length;

    document.getElementById('console-stat-onsite').textContent = onsite;
    document.getElementById('console-stat-pending').textContent = pending;
    document.getElementById('console-stat-prereg').textContent = prereg;
    document.getElementById('console-stat-out').textContent = out;
    document.getElementById('nav-onsite-badge').textContent = onsite;

    const tbody = document.getElementById('visitor-table-body');
    tbody.replaceChildren();

    const q = consoleQuery.trim().toLowerCase();
    const filtered = state.visitors.filter((v) => {
      if (consoleFilter !== 'ALL' && v.status !== consoleFilter) return false;
      if (!q) return true;
      return (
        v.id.toLowerCase().includes(q) ||
        v.fullName.toLowerCase().includes(q) ||
        v.company.toLowerCase().includes(q) ||
        v.host.toLowerCase().includes(q)
      );
    });

    if (filtered.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 6;
      td.style.textAlign = 'center';
      td.style.padding = '2rem';
      td.style.color = '#64748b';
      td.textContent = 'No visitors match the current filter.';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    filtered.forEach((v) => {
      const tr = document.createElement('tr');

      const tdId = document.createElement('td');
      const idSpan = document.createElement('span');
      idSpan.className = 'mono-label';
      idSpan.style.fontWeight = '700';
      idSpan.textContent = v.id;
      tdId.appendChild(idSpan);

      const tdVis = document.createElement('td');
      const vName = document.createElement('span');
      vName.className = 'cell-primary';
      vName.textContent = v.fullName;
      const vComp = document.createElement('span');
      vComp.className = 'cell-secondary';
      vComp.textContent = `${v.company} • ${v.email}`;
      tdVis.append(vName, vComp);

      const tdHost = document.createElement('td');
      const hName = document.createElement('span');
      hName.className = 'cell-primary';
      hName.textContent = v.host;
      const hPurp = document.createElement('span');
      hPurp.className = 'cell-secondary';
      hPurp.textContent = v.notes ? `${v.purpose} (${v.notes})` : v.purpose;
      tdHost.append(hName, hPurp);

      const tdStatus = document.createElement('td');
      const pill = document.createElement('span');
      const meta = statusMeta(v.status);
      pill.className = 'status-pill ' + meta.cls;
      pill.textContent = meta.label;
      tdStatus.appendChild(pill);

      const tdTime = document.createElement('td');
      const tIn = document.createElement('span');
      tIn.className = 'cell-primary';
      tIn.textContent = v.checkedInAt ? 'In: ' + formatTime(v.checkedInAt) : 'Reg: ' + formatTime(v.createdAt);
      const tOut = document.createElement('span');
      tOut.className = 'cell-secondary';
      tOut.textContent = v.checkedOutAt ? 'Out: ' + formatTime(v.checkedOutAt) : 'Exp: ' + formatTime(v.expiresAt);
      tdTime.append(tIn, tOut);

      const tdAct = document.createElement('td');
      const actWrap = document.createElement('div');
      actWrap.className = 'row-actions';

      const qrBtn = document.createElement('button');
      qrBtn.type = 'button';
      qrBtn.className = 'btn btn-secondary btn-xs';
      qrBtn.textContent = 'QR Pass';
      qrBtn.addEventListener('click', () => openPassModal(v.id));
      actWrap.appendChild(qrBtn);

      if (v.status === 'PENDING' || v.status === 'PRE_REGISTERED') {
        const approveBtn = document.createElement('button');
        approveBtn.type = 'button';
        approveBtn.className = 'btn btn-primary btn-xs';
        approveBtn.textContent = v.status === 'PENDING' ? 'Approve' : 'Check In';
        approveBtn.addEventListener('click', () => updateVisitorStatus(v.id, 'CHECKED_IN'));
        actWrap.appendChild(approveBtn);
      }

      if (v.status === 'CHECKED_IN') {
        const outBtn = document.createElement('button');
        outBtn.type = 'button';
        outBtn.className = 'btn btn-outline-danger btn-xs';
        outBtn.textContent = 'Check Out';
        outBtn.addEventListener('click', () => updateVisitorStatus(v.id, 'CHECKED_OUT'));
        actWrap.appendChild(outBtn);
      }

      tdAct.appendChild(actWrap);
      tr.append(tdId, tdVis, tdHost, tdStatus, tdTime, tdAct);
      tbody.appendChild(tr);
    });
  }

  function exportCsv() {
    const headers = ['Pass ID', 'Full Name', 'Email', 'Phone', 'Company', 'Purpose', 'Host', 'Status', 'Checked In', 'Checked Out'];
    const esc = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = state.visitors.map((v) =>
      [v.id, v.fullName, v.email, v.phone, v.company, v.purpose, v.host, v.status, v.checkedInAt || '', v.checkedOutAt || '']
        .map(esc)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `veropass-visitors-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Visitor log exported to CSV.');
  }

  // ==================== DIALOGS ====================
  function openPassModal(visitorId) {
    const v = state.visitors.find((item) => item.id === visitorId);
    const dialog = document.getElementById('pass-modal');
    const body = document.getElementById('pass-modal-content');
    if (!v || !dialog || !body) return;

    body.replaceChildren();
    const wrap = document.createElement('div');
    wrap.className = 'digital-pass';

    const head = document.createElement('div');
    head.className = 'pass-header';
    const info = document.createElement('div');
    const eyebrow = document.createElement('span');
    eyebrow.className = 'pass-eyebrow';
    eyebrow.textContent = 'VEROPASS DIGITAL ENTRY';
    const h2 = document.createElement('h2');
    h2.className = 'pass-visitor-name';
    h2.textContent = v.fullName;
    const comp = document.createElement('p');
    comp.className = 'pass-visitor-company';
    comp.textContent = v.company;
    info.append(eyebrow, h2, comp);

    const meta = statusMeta(v.status);
    const pill = document.createElement('span');
    pill.className = 'status-pill ' + meta.cls;
    pill.textContent = meta.label;
    head.append(info, pill);

    const qrWrap = document.createElement('div');
    qrWrap.className = 'pass-qr-wrap';
    const canvas = document.createElement('canvas');
    canvas.id = 'modal-qr-canvas';
    drawQrToCanvas(canvas, buildPassPayload(v), 200);
    const chip = document.createElement('div');
    chip.className = 'pass-id-chip mono-label';
    chip.textContent = v.id;
    qrWrap.append(canvas, chip);

    const dl = document.createElement('dl');
    dl.className = 'pass-meta-grid';
    [
      ['Host', v.host],
      ['Purpose', v.purpose],
      ['Check-In', formatTime(v.checkedInAt || v.createdAt)],
      ['Valid Until', formatTime(v.expiresAt)]
    ].forEach(([k, val]) => {
      const d = document.createElement('div');
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = val;
      d.append(dt, dd);
      dl.appendChild(d);
    });

    const actRow = document.createElement('div');
    actRow.className = 'pass-action-row';
    const dlBtn = document.createElement('button');
    dlBtn.type = 'button';
    dlBtn.className = 'btn btn-secondary';
    dlBtn.textContent = 'Download PNG';
    dlBtn.addEventListener('click', () => downloadPassPng('modal-qr-canvas', v.id));

    const printBtn = document.createElement('button');
    printBtn.type = 'button';
    printBtn.className = 'btn btn-primary';
    printBtn.textContent = 'Print Badge';
    printBtn.addEventListener('click', () => printVisitorBadge(v));
    actRow.append(dlBtn, printBtn);

    wrap.append(head, qrWrap, dl, actRow);
    body.appendChild(wrap);
    dialog.showModal();
  }

  function initDialogBehavior() {
    document.querySelectorAll('dialog.modal-dialog').forEach((dialog) => {
      dialog.addEventListener('close', () => {
        dialog.returnValue = '';
      });
    });

    document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dlg = document.getElementById(btn.dataset.closeDialog);
        if (dlg) dlg.close();
      });
    });

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e, dialog) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      document.querySelectorAll('dialog[closedby="any"]').forEach((dialog) => {
        let pressedOutside = false;
        dialog.addEventListener('pointerdown', (e) => {
          pressedOutside = outside(e, dialog);
        });
        dialog.addEventListener('pointerup', (e) => {
          if (pressedOutside && outside(e, dialog)) dialog.close();
        });
      });
    }
  }

  // ==================== MODERN FORM VALIDATION & ARIA SYNC ====================
  function initAccessibleValidation() {
    const linkError = (el, shown) => {
      const errorId = el.dataset.error;
      if (!errorId) return;
      const ids = (el.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter((id) => id && id !== errorId);
      if (shown) ids.push(errorId);
      if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
      else el.removeAttribute('aria-describedby');
    };

    const announcer = document.createElement('div');
    announcer.setAttribute('aria-live', 'polite');
    announcer.classList.add('visually-hidden');
    document.body.append(announcer);
    let announceTimer;
    let announcedField;

    const spokenText = (node) => {
      const copy = node.cloneNode(true);
      copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
      copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => n.replaceWith(`${n.getAttribute('aria-label')}: `));
      return copy.textContent.replace(/\s+/g, ' ').trim();
    };

    const announceError = (el) => {
      const error = document.getElementById(el.dataset.error);
      if (!error) return;
      const label = el.labels?.[0] ? `${spokenText(el.labels[0])}: ` : '';
      clearTimeout(announceTimer);
      announcer.textContent = '';
      announcedField = el;
      announceTimer = setTimeout(() => {
        announcer.textContent = label + spokenText(error);
      }, 450);
    };

    const supportsUserInvalid = CSS.supports('selector(:user-invalid)');
    const dirtyState = new WeakMap();
    const flagged = new WeakSet();
    const announced = new WeakSet();

    const isFieldUserInvalid = (el) => {
      if (supportsUserInvalid) return el.matches(':user-invalid');
      return el.classList.contains('user-invalid-fallback');
    };

    const syncAria = (el, announce = false) => {
      if (!el.matches?.('input, select, textarea')) return;
      const invalid = isFieldUserInvalid(el);
      if (invalid) {
        if (announce && !announced.has(el)) {
          announceError(el);
          announced.add(el);
        }
        el.setAttribute('aria-invalid', 'true');
        linkError(el, true);
        flagged.add(el);
      } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
        el.setAttribute('aria-invalid', 'false');
        linkError(el, false);
        flagged.delete(el);
        announced.delete(el);
        if (announcedField === el) {
          clearTimeout(announceTimer);
          announcer.textContent = '';
        }
      }
    };

    document.querySelectorAll('input, select, textarea').forEach((el) => syncAria(el));

    if (!supportsUserInvalid) {
      const updateFallback = (input) => {
        const valid = input.validity.valid;
        input.classList.toggle('user-invalid-fallback', !valid);
        input.classList.toggle('user-valid-fallback', valid);
      };
      document.addEventListener('blur', (e) => {
        const st = dirtyState.get(e.target) || { hasInteracted: false, hasBlurred: false };
        st.hasBlurred = true;
        dirtyState.set(e.target, st);
        if (st.hasInteracted && e.target.checkValidity) updateFallback(e.target);
      }, true);
      document.addEventListener('input', (e) => {
        const st = dirtyState.get(e.target) || { hasInteracted: false, hasBlurred: false };
        st.hasInteracted = true;
        dirtyState.set(e.target, st);
        if (st.hasBlurred && e.target.checkValidity) updateFallback(e.target);
      });
      document.addEventListener('invalid', (e) => {
        dirtyState.set(e.target, { hasInteracted: true, hasBlurred: true });
        updateFallback(e.target);
      }, true);
    }

    document.addEventListener('blur', (e) => syncAria(e.target, true), true);
    document.addEventListener('input', (e) => {
      if (e.target.hasAttribute('aria-invalid')) syncAria(e.target);
    });
    document.addEventListener('change', (e) => syncAria(e.target, true), true);
    document.addEventListener('invalid', (e) => {
      announced.add(e.target);
      syncAria(e.target);
    }, true);
    document.addEventListener('reset', (e) => {
      setTimeout(() => {
        [...e.target.elements].forEach((el) => {
          el.classList.remove('user-invalid-fallback', 'user-valid-fallback');
          dirtyState.delete(el);
          syncAria(el);
        });
      });
    }, true);
  }

  // ==================== EVENT BINDING ====================
  function bindEvents() {
    document.querySelectorAll('.nav-tab').forEach((tab) => {
      tab.addEventListener('click', () => setActiveView(tab.dataset.view));
    });

    document.querySelectorAll('[data-jump]').forEach((btn) => {
      btn.addEventListener('click', () => setActiveView(btn.dataset.jump));
    });

    document.getElementById('simulate-scan-btn').addEventListener('click', () => {
      resetMobileToForm();
      updateCheckInBanner(state.settings.kioskName, kioskToken);
      setActiveView('checkin');
      showToast('Simulated phone scan — opened mobile check-in portal.');
    });

    document.getElementById('rotate-token-btn').addEventListener('click', () => {
      kioskToken = generateKioskToken();
      countdownSec = TOKEN_INTERVAL_SEC;
      renderKiosk();
      showToast('Kiosk QR security token refreshed.');
    });

    document.getElementById('copy-kiosk-url-btn').addEventListener('click', async () => {
      const url = getKioskCheckInUrl();
      try {
        await navigator.clipboard.writeText(url);
        showToast('Check-in URL copied to clipboard.');
      } catch (_err) {
        showToast('URL: ' + url);
      }
    });

    document.getElementById('kiosk-to-scanner-btn').addEventListener('click', () => {
      setActiveView('scanner');
    });

    document.getElementById('rescan-kiosk-btn').addEventListener('click', () => {
      setActiveView('kiosk');
    });

    // Walk-in form submit
    const walkinForm = document.getElementById('walkin-form');
    walkinForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!walkinForm.checkValidity()) {
        const firstInvalid = walkinForm.querySelector(':invalid');
        if (firstInvalid) firstInvalid.focus();
        return;
      }

      const fd = new FormData(walkinForm);
      const now = Date.now();
      const status = state.settings.approvalMode === 'INSTANT' ? 'CHECKED_IN' : 'PENDING';
      const newVisitor = {
        id: generatePassId(),
        fullName: String(fd.get('fullName') || '').trim(),
        email: String(fd.get('email') || '').trim(),
        phone: String(fd.get('phone') || '').trim(),
        company: String(fd.get('company') || '').trim(),
        purpose: String(fd.get('purpose') || 'Meeting'),
        host: String(fd.get('host') || ''),
        notes: String(fd.get('notes') || '').trim(),
        status,
        kiosk: state.settings.kioskName,
        createdAt: new Date(now).toISOString(),
        checkedInAt: status === 'CHECKED_IN' ? new Date(now).toISOString() : null,
        checkedOutAt: null,
        expiresAt: new Date(now + 8 * 60 * 60 * 1000).toISOString()
      };

      state.visitors.unshift(newVisitor);
      saveState();
      renderAll();
      showIssuedMobilePass(newVisitor.id);
      showToast(
        status === 'CHECKED_IN'
          ? `Checked in! Digital pass ${newVisitor.id} issued.`
          : `Registered! Awaiting host approval (${newVisitor.id}).`
      );
    });

    document.getElementById('download-pass-btn').addEventListener('click', () => {
      downloadPassPng('mobile-pass-qr-canvas', currentMobilePassId);
    });

    document.getElementById('print-pass-btn').addEventListener('click', () => {
      const v = state.visitors.find((item) => item.id === currentMobilePassId);
      if (v) printVisitorBadge(v);
    });

    document.getElementById('pass-to-scanner-btn').addEventListener('click', () => {
      const v = state.visitors.find((item) => item.id === currentMobilePassId);
      setActiveView('scanner');
      if (v) runGateVerification(buildPassPayload(v));
    });

    document.getElementById('mobile-checkout-btn').addEventListener('click', () => {
      if (currentMobilePassId) {
        updateVisitorStatus(currentMobilePassId, 'CHECKED_OUT');
      }
    });

    document.getElementById('new-walkin-btn').addEventListener('click', () => {
      resetMobileToForm();
    });

    // Scanner actions
    document.getElementById('start-camera-btn').addEventListener('click', startCamera);
    document.getElementById('stop-camera-btn').addEventListener('click', stopCamera);
    document.getElementById('qr-file-input').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) decodeUploadedQrFile(file);
      e.target.value = '';
    });

    document.getElementById('manual-verify-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('manual-pass-input');
      runGateVerification(input.value);
    });

    // Console search & filters
    document.getElementById('visitor-search-form').addEventListener('submit', (e) => e.preventDefault());
    document.getElementById('visitor-search-input').addEventListener('input', (e) => {
      consoleQuery = e.target.value;
      renderConsole();
    });

    document.querySelectorAll('.filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        consoleFilter = pill.dataset.filter;
        document.querySelectorAll('.filter-pill').forEach((p) => {
          p.classList.toggle('is-active', p === pill);
        });
        renderConsole();
      });
    });

    document.getElementById('export-csv-btn').addEventListener('click', exportCsv);

    // Settings dialog
    document.getElementById('open-settings-btn').addEventListener('click', () => {
      document.getElementById('setting-kiosk-name').value = state.settings.kioskName;
      const modeRadio = document.querySelector(`input[name="approvalMode"][value="${state.settings.approvalMode}"]`);
      if (modeRadio) modeRadio.checked = true;
      document.getElementById('setting-auto-rotate').checked = !!state.settings.autoRotate;
      document.getElementById('settings-modal').showModal();
    });

    document.getElementById('settings-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      state.settings.kioskName = String(fd.get('kioskName') || '').trim() || 'Apex Tower — Main Lobby A';
      state.settings.approvalMode = String(fd.get('approvalMode') || 'INSTANT');
      state.settings.autoRotate = fd.get('autoRotate') === 'on';
      saveState();
      renderAll();
      document.getElementById('settings-modal').close();
      showToast('Kiosk settings updated.');
    });

    document.getElementById('reset-demo-btn').addEventListener('click', () => {
      state.visitors = getDefaultVisitors();
      saveState();
      renderAll();
      document.getElementById('settings-modal').close();
      showToast('Demo visitor directory restored.');
    });

    // Pre-registration dialog
    document.getElementById('open-prereg-btn').addEventListener('click', () => {
      document.getElementById('prereg-form').reset();
      document.getElementById('prereg-modal').showModal();
    });

    const preregForm = document.getElementById('prereg-form');
    preregForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!preregForm.checkValidity()) {
        const firstInvalid = preregForm.querySelector(':invalid');
        if (firstInvalid) firstInvalid.focus();
        return;
      }
      const fd = new FormData(preregForm);
      const now = Date.now();
      const guest = {
        id: generatePassId(),
        fullName: String(fd.get('fullName') || '').trim(),
        email: String(fd.get('email') || '').trim(),
        phone: '—',
        company: String(fd.get('company') || '').trim(),
        purpose: 'Meeting',
        host: String(fd.get('host') || ''),
        notes: 'Pre-registered invite',
        status: 'PRE_REGISTERED',
        kiosk: 'Pre-Registered',
        createdAt: new Date(now).toISOString(),
        checkedInAt: null,
        checkedOutAt: null,
        expiresAt: new Date(now + 12 * 60 * 60 * 1000).toISOString()
      };
      state.visitors.unshift(guest);
      saveState();
      renderAll();
      document.getElementById('prereg-modal').close();
      openPassModal(guest.id);
      showToast(`Pre-registration pass ${guest.id} issued.`);
    });
  }

  function renderAll() {
    renderKiosk();
    renderScannerChips();
    renderConsole();
  }

  function checkDeepLinkParams() {
    const params = new URLSearchParams(window.location.search);
    const viewParam = params.get('view');
    const kioskParam = params.get('kiosk');
    const tokenParam = params.get('token');

    if (viewParam === 'checkin') {
      updateCheckInBanner(kioskParam || state.settings.kioskName, tokenParam || kioskToken);
      setActiveView('checkin');
    } else if (viewParam === 'scanner' || viewParam === 'console' || viewParam === 'kiosk') {
      setActiveView(viewParam);
    }
  }

  function updateMobileClock() {
    const clock = document.getElementById('mobile-clock');
    if (clock) {
      clock.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
  }

  // ==================== INIT ====================
  document.addEventListener('DOMContentLoaded', () => {
    state = loadState();
    initDialogBehavior();
    initAccessibleValidation();
    bindEvents();
    renderAll();
    startKioskCountdown();
    updateMobileClock();
    setInterval(updateMobileClock, 30000);
    checkDeepLinkParams();
  });
})();
