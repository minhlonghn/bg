const DEFAULT_TARGETS = window.QRC_CONFIG.DEFAULT_TARGETS;

const HN_HOAVAN_ALIAS = {
  trg: 'Trắng', ttrg: 'Trắng', vcv: 'Chỉ Vàng', vquynhat: 'Vinh Quy Nhạt',
  chimlac: 'Chim Lạc', chimlacvang: 'Chim Lạc vàng', tuquy: 'Tứ Quý',
  hhong: 'Hoa Hồng', ttue: 'Thiên Tuế', hongmai: 'Hồng Mai',
  pltho: 'Phước Lộc Thọ', thonda: 'Thôn Dã', senvang: 'Sen Vàng',
  senngoc: 'Sen Ngọc', lachong: 'Lạc Hồng', honviet: 'Hồn Việt',
  honvietvang: 'Hồn Việt vàng', diepluc: 'Diệp Lục', hoadao: 'Hoa Đào',
  hoamai: 'Hoa Mai', bongbay: 'Bóng bay', vanlang: 'Văn Lang',
  tulinh: 'Tứ Linh', annhien: 'An Nhiên', vuonnha: 'Vườn Nhà',
  cattuong: 'Cát Tường', loclac: 'Lộc Lạc', thachvan: 'Thạch Vân',
  huongsen: 'Hương Sen', menngocsuongmo: 'Men Ngọc Sương Mờ',
  cacomsuongmo: 'Cá Cơm Sương Mờ', 'hoam.man': 'Hoa May Mắn'
};

let allRecords = [];
let filteredRecords = [];
let targetsList = [...DEFAULT_TARGETS];
let existingPhieuSet = new Set();
let parsedPreviewRows = [];
let parsedFileReports = [];
let currentPage = 1;
let pageSize = 100;
let monthlyChartInstance = null;
let boChartInstance = null;
let pdfWorkerReadyPromise = null;
let appBootstrapped = false;
let isAdmin = false;

const PDFJS_CDN_BASE = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';

function initSuiteLinks() {
  const host = (window.location.hostname || '').toLowerCase();
  const isCustomOrPages = host === 'milo.ducanh.us' || host.endsWith('.github.io');
  const prefix = isCustomOrPages ? '/bg' : '..';
  const map = {
    navSuiteQuote: `${prefix}/index.html`,
    navSuiteStock: `${prefix}/ton-kho/index.html`,
    navSuiteLoan: `${prefix}/hang-muon/index.html`,
    navSuiteQuoteMob: `${prefix}/mobile.html?mobile=1`,
    navSuiteStockMob: `${prefix}/ton-kho/mobile.html?mobile=1`,
    navSuiteLoanMob: `${prefix}/hang-muon/mobile.html?mobile=1`
  };
  Object.entries(map).forEach(([id, href]) => {
    const el = document.getElementById(id);
    if (el) el.setAttribute('href', href);
  });
}

function setFlexVisible(id, show) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.toggle('hidden', !show);
  el.classList.toggle('flex', !!show);
}

function updateSyncStatusIndicator() {
  const dot = document.getElementById('syncStatusDot');
  const footerMeta = document.getElementById('footerSyncMeta');
  const ready = window.QrcSheetsSync.isBackendReady();
  const needsUpg = window.QrcSheetsSync.needsBackendUpgrade();

  if (dot) {
    dot.className = ready
      ? 'w-2 h-2 rounded-full bg-emerald-400'
      : (needsUpg ? 'w-2 h-2 rounded-full bg-amber-400' : 'w-2 h-2 rounded-full bg-sky-300');
  }
  if (footerMeta) {
    footerMeta.textContent = ready
      ? 'Đã đồng bộ trực tiếp Google Sheet chung: Minh Long - Du Lieu Bao Gia'
      : 'Google Sheet chung: Minh Long - Du Lieu Bao Gia';
  }
  setFlexVisible('gasUpgradeBanner', isAdmin && needsUpg);
}

function updateAdminUi() {
  setFlexVisible('btnUploadPdf', isAdmin);
  setFlexVisible('btnSyncSummary', isAdmin);
  setFlexVisible('sheetLinkBtn', isAdmin);
  setFlexVisible('btnSheetConfig', isAdmin);
  setFlexVisible('adminLoginBtn', !isAdmin);
  setFlexVisible('adminLogoutBtn', isAdmin);

  const deskNav = document.getElementById('adminSuiteNav');
  if (deskNav) {
    deskNav.className = isAdmin
      ? 'hidden lg:flex items-center gap-1 ml-2 pl-3 border-l border-white/15'
      : 'hidden';
  }
  const mobNav = document.getElementById('adminSuiteNavMobile');
  if (mobNav) {
    mobNav.className = isAdmin
      ? 'flex lg:hidden border-t border-white/10 px-4 py-1.5 overflow-x-auto custom-scroll items-center gap-1.5'
      : 'hidden';
  }

  const sheetBtn = document.getElementById('sheetLinkBtn');
  if (sheetBtn) {
    sheetBtn.href = isAdmin ? window.QrcSheetsSync.getSpreadsheetUrl() : '#';
  }

  updateSyncStatusIndicator();
  if (!isAdmin) {
    closeUploadModal();
    closeSheetConfigModal();
  }
  if (allRecords.length || filteredRecords.length) renderDetailTable();
}

function openIosIconModal() {
  setFlexVisible('iosIconModal', true);
}

function closeIosIconModal() {
  setFlexVisible('iosIconModal', false);
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function downloadIosWebAppProfile() {
  try {
    let rawB64 = '';
    try {
      const resp = await fetch('./apple-touch-icon.png?v=20261225a');
      if (resp.ok) {
        rawB64 = arrayBufferToBase64(await resp.arrayBuffer());
      }
    } catch {}

    const targetUrl = window.QRC_CONFIG.WEB_APP_PUBLIC_URL || window.location.href.split('#')[0];
    const plistXml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0">',
      '<dict>',
      '  <key>PayloadContent</key>',
      '  <array>',
      '    <dict>',
      '      <key>FullScreen</key><true/>',
      ...(rawB64 ? ['      <key>Icon</key><data>' + rawB64 + '</data>'] : []),
      '      <key>IgnoreManifestScope</key><true/>',
      '      <key>IsRemovable</key><true/>',
      '      <key>Label</key><string>Doanh Số QRC</string>',
      '      <key>PayloadDescription</key><string>Ứng dụng Quản Lý Doanh Số NPP QRC - Minh Long I</string>',
      '      <key>PayloadDisplayName</key><string>Doanh Số QRC - Minh Long I</string>',
      '      <key>PayloadIdentifier</key><string>vn.minhlong.qrc.sales.webclip</string>',
      '      <key>PayloadType</key><string>com.apple.webClip.managed</string>',
      '      <key>PayloadUUID</key><string>8F3A9B21-4E7C-4D19-9A62-1C5B8E702026</string>',
      '      <key>PayloadVersion</key><integer>1</integer>',
      '      <key>Precomposed</key><true/>',
      '      <key>URL</key><string>' + targetUrl + '</string>',
      '    </dict>',
      '  </array>',
      '  <key>PayloadDescription</key><string>Cài đặt WebApp Full-Screen Doanh Số QRC - Minh Long I ra Màn hình chính iPhone</string>',
      '  <key>PayloadDisplayName</key><string>WebApp Doanh Số QRC - Minh Long I</string>',
      '  <key>PayloadIdentifier</key><string>vn.minhlong.qrc.sales.profile</string>',
      '  <key>PayloadOrganization</key><string>NPP QRC - Minh Long I</string>',
      '  <key>PayloadRemovalDisallowed</key><false/>',
      '  <key>PayloadType</key><string>Configuration</string>',
      '  <key>PayloadUUID</key><string>2D91C4B8-7A15-4E88-B204-9F1E6A302026</string>',
      '  <key>PayloadVersion</key><integer>1</integer>',
      '</dict>',
      '</plist>'
    ].join('\n');

    const blob = new Blob([plistXml], { type: 'application/x-apple-aspen-config;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'DoanhSo_QRC_App.mobileconfig';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast('Đã tải bộ cài! Mở ứng dụng Tệp (Files) → chạm vào DoanhSo_QRC_App → vào Cài đặt bấm Cài đặt.');
  } catch (err) {
    showToast('Lỗi tạo bộ cài iOS: ' + (err.message || err), 'error');
  }
}

function openSheetConfigModal() {
  if (!isAdmin) return openAdminModal();
  const inp = document.getElementById('gasUrlInput');
  if (inp) inp.value = window.QrcSheetsSync.getAppsScriptUrl();
  const link = document.getElementById('modalOpenSheetLink');
  if (link) link.href = window.QrcSheetsSync.getSpreadsheetUrl();
  const resBox = document.getElementById('gasPingResultBox');
  if (resBox) resBox.classList.add('hidden');
  setFlexVisible('sheetConfigModal', true);
}

function closeSheetConfigModal() {
  setFlexVisible('sheetConfigModal', false);
}

function copyUnifiedGasCode() {
  const src = window.GAS_SOURCE_CODE || '';
  if (!src) return showToast('Không tìm thấy mã nguồn Code.gs!', 'error');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(src).then(() => {
      showToast('Đã sao chép toàn bộ mã Code.gs hợp nhất (12 tab) vào bộ nhớ tạm!');
    });
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = src;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
  showToast('Đã sao chép toàn bộ mã Code.gs hợp nhất vào bộ nhớ tạm!');
}

async function testSheetConnection() {
  const url = (document.getElementById('gasUrlInput')?.value || '').trim();
  const box = document.getElementById('gasPingResultBox');
  if (!box) return;
  box.classList.remove('hidden');
  box.className = 'rounded-xl px-3.5 py-2.5 text-xs font-medium border bg-slate-50 border-slate-200 text-slate-700';
  box.textContent = 'Đang kiểm tra kết nối tới Google Apps Script...';
  try {
    const res = await window.QrcSheetsSync.pingConnection(url);
    updateSyncStatusIndicator();
    if (res.qrcReady) {
      box.className = 'rounded-xl px-3.5 py-2.5 text-xs font-medium border bg-emerald-50 border-emerald-200 text-emerald-800';
      box.textContent = `Kết nối thành công tới "${res.spreadsheetName}" — Đã nhận diện ${fmtNum(res.recordCount)} dòng trên tab DATA_XUAT!`;
    } else {
      box.className = 'rounded-xl px-3.5 py-2.5 text-xs font-medium border bg-amber-50 border-amber-300 text-amber-900';
      box.textContent = `Đã kết nối "${res.spreadsheetName}", nhưng bản Triển khai Apps Script chưa cập nhật mã Code.gs mới. Hãy sao chép mã Code.gs ở dưới và bấm Triển khai phiên bản mới.`;
    }
  } catch (err) {
    box.className = 'rounded-xl px-3.5 py-2.5 text-xs font-medium border bg-rose-50 border-rose-200 text-rose-700';
    box.textContent = 'Lỗi kết nối: ' + (err.message || err);
  }
}

async function saveSheetConfig() {
  const url = (document.getElementById('gasUrlInput')?.value || '').trim();
  window.QrcSheetsSync.setAppsScriptUrl(url);
  closeSheetConfigModal();
  showLoading('Đang đồng bộ từ Google Sheet chung...');
  try {
    const remote = await window.QrcSheetsSync.pullRemoteData();
    if (remote.qrcReady && Array.isArray(remote.records)) {
      hydrateState(remote);
      showToast(`Đã đồng bộ trực tiếp ${fmtNum(remote.records.length)} dòng từ Google Sheet chung!`);
    } else {
      showToast('Đã lưu URL! Hãy cập nhật bản Triển khai Code.gs trên Sheet để bật ghi hai chiều.', 'info');
    }
  } catch (err) {
    showToast('Lỗi đồng bộ Sheet: ' + (err.message || err), 'error');
  } finally {
    updateSyncStatusIndicator();
    hideLoading();
  }
}

function openAdminModal() {
  const errEl = document.getElementById('adminErrorMsg');
  errEl.classList.add('hidden');
  errEl.textContent = '';
  const inp = document.getElementById('adminPwdInput');
  inp.value = '';
  inp.type = 'password';
  document.getElementById('adminPwdEyeIcon').className = 'fa-solid fa-eye';
  setFlexVisible('adminModal', true);
  setTimeout(() => inp.focus(), 50);
}

function closeAdminModal() {
  setFlexVisible('adminModal', false);
}

function toggleAdminPwdVisibility() {
  const inp = document.getElementById('adminPwdInput');
  const icon = document.getElementById('adminPwdEyeIcon');
  if (inp.type === 'password') {
    inp.type = 'text';
    icon.className = 'fa-solid fa-eye-slash';
  } else {
    inp.type = 'password';
    icon.className = 'fa-solid fa-eye';
  }
  inp.focus();
}

async function submitAdminLogin() {
  const pwd = document.getElementById('adminPwdInput').value.trim();
  const remember = document.getElementById('adminRememberChk').checked;
  const errEl = document.getElementById('adminErrorMsg');
  const btn = document.getElementById('adminSubmitBtn');
  if (!pwd) {
    errEl.textContent = 'Vui lòng nhập mật khẩu Admin!';
    errEl.classList.remove('hidden');
    return;
  }

  btn.disabled = true;
  errEl.classList.add('hidden');
  try {
    const res = await window.QrcSheetsSync.verifyAdmin(pwd, remember);
    btn.disabled = false;
    if (res && res.ok) {
      isAdmin = true;
      updateAdminUi();
      closeAdminModal();
      showToast('Đã mở khoá quyền Quản trị (Admin)!');
    } else {
      errEl.textContent = (res && res.error) || 'Mật khẩu Admin không chính xác!';
      errEl.classList.remove('hidden');
      document.getElementById('adminPwdInput').select();
    }
  } catch (err) {
    btn.disabled = false;
    errEl.textContent = 'Lỗi kiểm tra mật khẩu: ' + (err.message || err);
    errEl.classList.remove('hidden');
  }
}

function logoutAdmin() {
  isAdmin = false;
  window.QrcSheetsSync.adminLogout();
  updateAdminUi();
  showToast('Đã khoá lại quyền Admin (Chế độ Nhân viên chỉ xem).', 'info');
}

async function tryRestoreAdminSession() {
  if (!window.QrcSheetsSync.isAdminLoggedIn()) return;
  const savedPwd = window.QrcSheetsSync.getAdminPassword();
  isAdmin = true;
  updateAdminUi();
  if (savedPwd) {
    const res = await window.QrcSheetsSync.verifyAdmin(savedPwd, true);
    if (!res || !res.ok) {
      isAdmin = false;
      window.QrcSheetsSync.adminLogout();
    }
    updateAdminUi();
  }
}

// Vá trực tiếp bộ giải mã CMap của PDF.js trên Main Thread
async function ensurePatchedPdfWorker() {
  if (window.pdfjsWorker && window.__mlPatchedWorker) return;
  if (pdfWorkerReadyPromise) return pdfWorkerReadyPromise;
  pdfWorkerReadyPromise = (async () => {
    if (window.pdfjsWorker && window.__mlPatchedWorker) return;
    const workerUrls = [
      PDFJS_CDN_BASE + 'pdf.worker.js',
      PDFJS_CDN_BASE + 'pdf.worker.min.js'
    ];
    for (const url of workerUrls) {
      try {
        const resp = await fetch(url);
        if (!resp.ok) continue;
        const src = await resp.text();
        const patched = src.replace(
          /addCodespaceRange\s*\(\s*([a-zA-Z0-9_$]+)\s*,\s*([a-zA-Z0-9_$]+)\s*,\s*([a-zA-Z0-9_$]+)\s*\)\s*\{/g,
          'addCodespaceRange($1,$2,$3){if($1===1){$2=0;$3=255;}'
        );
        if (patched !== src) {
          const scriptEl = document.createElement('script');
          scriptEl.textContent = patched;
          document.head.appendChild(scriptEl);
          window.__mlPatchedWorker = true;
          pdfjsLib.GlobalWorkerOptions.workerSrc = '';
          return;
        }
      } catch (e) {
        console.warn('Worker fetch fallback:', e);
      }
    }
    pdfWorkerReadyPromise = null;
    pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_CDN_BASE + 'pdf.worker.min.js';
  })();
  return pdfWorkerReadyPromise;
}

async function bootstrapApp() {
  if (appBootstrapped) return;
  appBootstrapped = true;
  initSuiteLinks();

  if (window.navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)) {
    setFlexVisible('iosInstallBtn', false);
  }
  try {
    setupDragAndDrop();
  } catch (e) {
    console.warn('DragDrop init warn:', e);
  }

  updateAdminUi();
  tryRestoreAdminSession();
  ensurePatchedPdfWorker();
  await loadInitialData();
}

function showLoading(title, sub = 'Vui lòng đợi trong giây lát') {
  document.getElementById('loadingText').textContent = title;
  document.getElementById('loadingSubText').textContent = sub;
  document.getElementById('loadingOverlay').classList.remove('hidden');
  document.getElementById('loadingOverlay').classList.add('flex');
}

function hideLoading() {
  document.getElementById('loadingOverlay').classList.add('hidden');
  document.getElementById('loadingOverlay').classList.remove('flex');
}

function showToast(msg, type = 'success') {
  const box = document.getElementById('toastBox');
  const colors = { success: 'bg-emerald-700 text-white', error: 'bg-rose-700 text-white', info: 'bg-[#0e2244] text-white' };
  const el = document.createElement('div');
  el.className = `${colors[type] || colors.info} px-4 py-3 rounded-xl shadow-lg text-[13px] font-medium flex items-center gap-2 ui-trans`;
  el.innerHTML = `<i class="fa-solid ${type === 'error' ? 'fa-circle-exclamation' : 'fa-circle-check'}"></i><span>${escapeHtml(msg)}</span>`;
  box.appendChild(el);
  setTimeout(() => el.remove(), 4800);
}

async function loadInitialData() {
  // 1. Nạp tức thì từ IndexedDB / Seed Snapshot (<30ms, không cần vòng quay chờ)
  const localSnap = await window.QrcSheetsSync.readLocalSnapshot();
  if (localSnap && Array.isArray(localSnap.records) && localSnap.records.length) {
    hydrateState(localSnap);
  } else {
    showLoading('Đang kết nối Google Sheet chung...');
  }

  // 2. Đồng bộ ngầm từ Google Sheet chung (Minh Long - Du Lieu Bao Gia)
  try {
    const remote = await window.QrcSheetsSync.pullRemoteData();
    if (remote && remote.qrcReady && Array.isArray(remote.records)) {
      hydrateState(remote);
    }
  } catch (err) {
    if (!allRecords.length) {
      showToast('Không tải được dữ liệu từ Google Sheet: ' + (err.message || err), 'error');
    }
  } finally {
    updateSyncStatusIndicator();
    hideLoading();
  }
}

function hydrateState(res) {
  if (!res) return;
  allRecords = Array.isArray(res.records) ? res.records : [];
  if (Array.isArray(res.targets) && res.targets.length === 12) targetsList = res.targets;
  if (res.sheetUrl && isAdmin) document.getElementById('sheetLinkBtn').href = res.sheetUrl;
  existingPhieuSet = new Set(allRecords.map(r => String(r.phieuXuat || '').trim().toUpperCase()).filter(Boolean));
  populateMonthDropdown();
  populateBoDropdown();
  applyFilters();
}

function escapeHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function escapeAttr(str) {
  return String(str ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

function normKey(str) {
  return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, '');
}

function fmtVnd(num) {
  return Math.round(Number(num) || 0).toLocaleString('vi-VN') + ' ₫';
}

function fmtNum(num, decimals = 0) {
  return (Number(num) || 0).toLocaleString('vi-VN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function extractYearMonth(rec) {
  if (rec.isoDate && /^\d{4}-\d{2}-\d{2}$/.test(rec.isoDate)) {
    const p = rec.isoDate.split('-');
    return { y: Number(p[0]), m: Number(p[1]), iso: rec.isoDate };
  }
  const m = String(rec.ngay || '').match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) {
    return { y: Number(m[3]), m: Number(m[2]), iso: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` };
  }
  return { y: 0, m: 0, iso: '' };
}

function getQuarterByMonthYear(m, y) {
  if (y === 2026 && m >= 4 && m <= 6) return 'Quý 1';
  if (y === 2026 && m >= 7 && m <= 9) return 'Quý 2';
  if (y === 2026 && m >= 10 && m <= 12) return 'Quý 3';
  if (y === 2027 && m >= 1 && m <= 3) return 'Quý 4';
  return '';
}

function populateMonthDropdown() {
  const sel = document.getElementById('fThang');
  const cur = sel.value;
  sel.innerHTML = '<option value="ALL">Tất cả tháng</option>';
  targetsList.forEach(t => {
    sel.innerHTML += `<option value="${t.nam}-${t.thang}">Tháng ${String(t.thang).padStart(2, '0')}/${t.nam} (${t.quy})</option>`;
  });
  if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
}

function populateBoDropdown() {
  const sel = document.getElementById('fBo');
  const cur = sel.value;
  const sorted = [...new Set(allRecords.map(r => String(r.bo || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
  sel.innerHTML = '<option value="ALL">Tất cả bộ SP</option>';
  sorted.forEach(b => { sel.innerHTML += `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`; });
  if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
}

function selectQuarterSegment(val) {
  const quyEl = document.getElementById('fQuy');
  quyEl.value = val;
  if (val !== 'ALL') {
    document.getElementById('fThang').value = 'ALL';
  }
  applyFilters();
}

function selectKhoSegment(val) {
  document.getElementById('fKho').value = val;
  applyFilters();
}

function syncFilterSegments() {
  const thangVal = document.getElementById('fThang').value;
  const quyEl = document.getElementById('fQuy');
  if (thangVal !== 'ALL' && quyEl.value !== 'ALL') {
    quyEl.value = 'ALL';
  }
  const activeQuy = thangVal !== 'ALL' ? '' : quyEl.value;
  document.querySelectorAll('#quySegGroup [data-quy]').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-quy') === activeQuy);
  });
  const thangSelect = document.getElementById('fThang');
  if (thangSelect) {
    thangSelect.className = thangVal !== 'ALL'
      ? 'rounded-lg border border-[#132d59] bg-blue-50/70 px-3 py-1.5 text-[13px] font-semibold text-[#132d59] focus:ring-2 focus:ring-[#1d4ed8] focus:outline-none ui-trans'
      : 'rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[13px] font-medium text-slate-700 focus:ring-2 focus:ring-[#1d4ed8] focus:outline-none ui-trans';
  }
  const activeKho = document.getElementById('fKho').value;
  document.querySelectorAll('#khoSegGroup [data-kho]').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-kho') === activeKho);
  });
}

function onQuarterChange() {
  if (document.getElementById('fQuy').value !== 'ALL') document.getElementById('fThang').value = 'ALL';
  applyFilters();
}

function resetFilters() {
  document.getElementById('fQuy').value = 'ALL';
  document.getElementById('fThang').value = 'ALL';
  document.getElementById('fFromDate').value = '';
  document.getElementById('fToDate').value = '';
  document.getElementById('fKho').value = 'ALL';
  document.getElementById('fBo').value = 'ALL';
  document.getElementById('fTinhDs').value = 'ALL';
  document.getElementById('fSearch').value = '';
  applyFilters();
}

function applyFilters() {
  syncFilterSegments();
  const quy = document.getElementById('fQuy').value;
  const thangKey = document.getElementById('fThang').value;
  const fromDate = document.getElementById('fFromDate').value;
  const toDate = document.getElementById('fToDate').value;
  const kho = document.getElementById('fKho').value;
  const bo = document.getElementById('fBo').value;
  const tinhDs = document.getElementById('fTinhDs').value;
  const q = document.getElementById('fSearch').value.trim().toLowerCase();

  filteredRecords = allRecords.filter(r => {
    const ym = extractYearMonth(r);
    if (thangKey !== 'ALL' && `${ym.y}-${ym.m}` !== thangKey) return false;
    if (quy !== 'ALL' && getQuarterByMonthYear(ym.m, ym.y) !== quy) return false;
    if (fromDate && ym.iso && ym.iso < fromDate) return false;
    if (toDate && ym.iso && ym.iso > toDate) return false;
    if (kho !== 'ALL' && String(r.kho || '').toUpperCase() !== kho) return false;
    if (bo !== 'ALL' && String(r.bo || '').trim() !== bo) return false;
    if (tinhDs !== 'ALL' && r.tinhDs !== tinhDs) return false;
    if (q) {
      const hay = `${r.phieuXuat || ''} ${r.donHang || ''} ${r.maSp || ''} ${r.tenSp || ''} ${r.bo || ''} ${r.hoaVan || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filteredRecords.sort((a, b) => {
    const da = extractYearMonth(a).iso;
    const db = extractYearMonth(b).iso;
    if (da !== db) return db.localeCompare(da);
    return (b.rowIndex || 0) - (a.rowIndex || 0);
  });

  currentPage = 1;
  document.getElementById('filterStatusBadge').textContent = `Đang hiển thị: ${fmtNum(filteredRecords.length)} / ${fmtNum(allRecords.length)} dòng`;
  document.getElementById('detailCountLabel').textContent = fmtNum(filteredRecords.length);
  renderKpis();
  renderChartsAndMatrix();
  renderTopProductsTable();
  renderDetailTable();
}

function computeSelectedTarget() {
  const thangKey = document.getElementById('fThang').value;
  const quy = document.getElementById('fQuy').value;
  if (thangKey !== 'ALL') {
    const found = targetsList.find(t => `${t.nam}-${t.thang}` === thangKey);
    return found ? Number(found.target) || 0 : 0;
  }
  if (quy !== 'ALL') return targetsList.filter(t => t.quy === quy).reduce((s, t) => s + (Number(t.target) || 0), 0);
  return targetsList.reduce((s, t) => s + (Number(t.target) || 0), 0);
}

function getCurrentVietnamMonthInfo() {
  const isoToday = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
  const parts = isoToday.split('-');
  let y = Number(parts[0]);
  let m = Number(parts[1]);
  let d = Number(parts[2]);

  let targetEntry = targetsList.find(t => t.nam === y && t.thang === m);
  let isFallback = false;
  if (!targetEntry && targetsList.length > 0) {
    targetEntry = targetsList[targetsList.length - 1];
    y = targetEntry.nam;
    m = targetEntry.thang;
    isFallback = true;
  }

  const daysInMonth = new Date(y, m, 0).getDate();
  const daysLeftInclToday = isFallback ? 0 : Math.max(1, daysInMonth - d + 1);
  const daysAfterToday = isFallback ? 0 : Math.max(0, daysInMonth - d);
  const pad2 = n => String(n).padStart(2, '0');

  return {
    key: `${y}-${m}`,
    year: y,
    month: m,
    day: d,
    daysInMonth,
    daysLeftInclToday,
    daysAfterToday,
    isFallback,
    todayStr: `${pad2(d)}/${pad2(m)}/${y}`,
    monthLabel: `Tháng ${pad2(m)}/${y}`,
    quy: targetEntry ? targetEntry.quy : getQuarterByMonthYear(m, y),
    target: targetEntry ? (Number(targetEntry.target) || 0) : 0
  };
}

function toggleCurrentMonthFilter() {
  const info = getCurrentVietnamMonthInfo();
  const selThang = document.getElementById('fThang');
  if (selThang.value === info.key) {
    document.getElementById('fQuy').value = 'ALL';
    selThang.value = 'ALL';
  } else {
    document.getElementById('fQuy').value = 'ALL';
    if ([...selThang.options].some(o => o.value === info.key)) {
      selThang.value = info.key;
    }
  }
  applyFilters();
}

function renderCurrentMonthSpotlight() {
  const info = getCurrentVietnamMonthInfo();
  let cmAct = 0, cmHN = 0, cmNM = 0, cmExcl = 0, cmSl = 0;
  const cmPhieu = new Set();

  allRecords.forEach(r => {
    const ym = extractYearMonth(r);
    if (ym.y !== info.year || ym.m !== info.month) return;
    const val = Number(r.tongVat) || 0;
    if (r.tinhDs === 'CÓ') {
      cmAct += val;
      cmSl += Number(r.soLuong) || 0;
      if (r.phieuXuat) cmPhieu.add(String(r.phieuXuat).trim().toUpperCase());
      if (String(r.kho || '').toUpperCase() === 'HN') cmHN += val;
      else cmNM += val;
    } else {
      cmExcl += val;
    }
  });

  const tgt = info.target;
  const rate = tgt > 0 ? (cmAct / tgt) * 100 : 0;
  const lack80 = Math.max(0, tgt * 0.8 - cmAct);
  const lack100 = Math.max(0, tgt - cmAct);

  document.getElementById('cmTitleBadge').textContent =
    `Tiêu điểm ${info.monthLabel}${info.quy ? ' · ' + info.quy : ''}`;
  document.getElementById('cmDayProgressText').textContent = info.isFallback
    ? 'Kỳ đối chiếu gần nhất của niên độ'
    : `Hôm nay ${info.todayStr} · Ngày ${info.day}/${info.daysInMonth} (còn ${info.daysLeftInclToday} ngày tính cả hôm nay)`;

  const isFilteredThisMonth = document.getElementById('fThang').value === info.key;
  const filterBtn = document.getElementById('cmQuickFilterBtn');
  const filterLbl = document.getElementById('cmQuickFilterLabel');
  if (isFilteredThisMonth) {
    filterBtn.className = 'px-3.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 border border-amber-300 text-[13px] font-semibold flex items-center gap-1.5 shadow-xs ui-trans';
    filterLbl.textContent = `Đang lọc ${info.monthLabel} · Xem cả năm`;
  } else {
    filterBtn.className = 'px-3.5 py-1.5 rounded-lg bg-white/12 hover:bg-white/22 text-white border border-white/20 text-[13px] font-semibold flex items-center gap-1.5 ui-trans';
    filterLbl.textContent = `Lọc chi tiết ${info.monthLabel}`;
  }

  document.getElementById('cmActual').textContent = fmtVnd(cmAct);
  document.getElementById('cmPhieuCount').textContent = fmtNum(cmPhieu.size);
  document.getElementById('cmSlCount').textContent = fmtNum(cmSl);
  document.getElementById('cmTarget').textContent = fmtVnd(tgt);
  document.getElementById('cmRateBadge').textContent = fmtNum(rate, 1) + '%';
  document.getElementById('cmRateBadge').className = `text-[13px] font-bold px-2.5 py-0.5 rounded-full ${
    rate >= 100 ? 'bg-emerald-400/25 text-emerald-200 border border-emerald-300/35' : rate >= 80 ? 'bg-amber-400/25 text-amber-200 border border-amber-300/35' : 'bg-white/15 text-white'
  }`;

  const cmBar = document.getElementById('cmProgressBar');
  cmBar.style.width = Math.min(100, Math.max(0, rate)) + '%';
  cmBar.className = `h-full rounded-full bar-trans ${
    rate >= 100 ? 'bg-emerald-400' : rate >= 80 ? 'bg-amber-400' : 'bg-sky-400'
  }`;

  document.getElementById('cmLack80').textContent = lack80 > 0 ? fmtVnd(lack80) : 'Đã vượt mốc 80%';
  document.getElementById('cmLack100').textContent = lack100 > 0 ? fmtVnd(lack100) : 'Đã hoàn thành 100%';
  document.getElementById('cmHN').textContent = fmtVnd(cmHN);
  document.getElementById('cmHNPct').textContent = `(${fmtNum(cmAct > 0 ? (cmHN / cmAct) * 100 : 0, 1)}%)`;
  document.getElementById('cmNM').textContent = fmtVnd(cmNM);
  document.getElementById('cmNMPct').textContent = `(${fmtNum(cmAct > 0 ? (cmNM / cmAct) * 100 : 0, 1)}%)`;
  document.getElementById('cmExcluded').textContent = fmtVnd(cmExcl);

  const daysDiv = Math.max(1, info.daysLeftInclToday);
  document.getElementById('cmDaily80').textContent = lack80 > 0
    ? (fmtVnd(lack80 / daysDiv) + '/ngày')
    : 'Đã đạt mốc 80%';
  document.getElementById('cmDaily100').textContent = lack100 > 0
    ? (fmtVnd(lack100 / daysDiv) + '/ngày')
    : 'Đã đạt 100% mục tiêu';
  document.getElementById('cmStatusHint').textContent = rate >= 100
    ? `Đã vượt mục tiêu tháng ${fmtVnd(cmAct - tgt)}`
    : `Chia đều cho ${daysDiv} ngày còn lại trong ${info.monthLabel}`;
}

function renderKpis() {
  renderCurrentMonthSpotlight();
  let actualSum = 0, hnSum = 0, nmSum = 0, excludedSum = 0, slSum = 0, excludedCount = 0;
  const phieuSet = new Set();

  filteredRecords.forEach(r => {
    const val = Number(r.tongVat) || 0;
    if (r.tinhDs === 'CÓ') {
      actualSum += val;
      slSum += Number(r.soLuong) || 0;
      if (r.phieuXuat) phieuSet.add(r.phieuXuat);
      if (String(r.kho || '').toUpperCase() === 'HN') hnSum += val;
      else nmSum += val;
    } else {
      excludedSum += val;
      excludedCount++;
    }
  });

  const thangVal = document.getElementById('fThang').value;
  const quyVal = document.getElementById('fQuy').value;
  let scopeSuffix = 'luỹ kế cả năm';
  if (thangVal !== 'ALL') {
    const p = thangVal.split('-');
    scopeSuffix = `Tháng ${String(p[1]).padStart(2, '0')}/${p[0]}`;
  } else if (quyVal !== 'ALL') {
    scopeSuffix = quyVal;
  }
  document.getElementById('kpiPeriodLabel').textContent = `Doanh số ${scopeSuffix} (gồm VAT)`;
  document.getElementById('kpiTargetPeriodLabel').textContent = `Mục tiêu ${scopeSuffix}`;

  const targetVal = computeSelectedTarget();
  const rate = targetVal > 0 ? (actualSum / targetVal) * 100 : 0;
  const lack80 = Math.max(0, targetVal * 0.8 - actualSum);
  const lack100 = Math.max(0, targetVal - actualSum);

  document.getElementById('kpiActual').textContent = fmtVnd(actualSum);
  document.getElementById('kpiPhieuCount').textContent = fmtNum(phieuSet.size);
  document.getElementById('kpiSlCount').textContent = fmtNum(slSum);
  document.getElementById('kpiTarget').textContent = fmtVnd(targetVal);
  document.getElementById('kpiRateBadge').textContent = fmtNum(rate, 1) + '%';
  document.getElementById('kpiRateBadge').className = `text-[13px] font-bold px-2.5 py-0.5 rounded-full ${
    rate >= 100 ? 'bg-emerald-50 text-emerald-700' : rate >= 80 ? 'bg-amber-50 text-amber-700' : 'bg-blue-50 text-[#132d59]'
  }`;

  const bar = document.getElementById('kpiProgressBar');
  bar.style.width = Math.min(100, Math.max(0, rate)) + '%';
  bar.className = `h-full rounded-full bar-trans ${
    rate >= 100 ? 'bg-emerald-600' : rate >= 80 ? 'bg-amber-500' : 'bg-[#132d59]'
  }`;

  document.getElementById('kpiLack80').textContent = lack80 > 0 ? fmtVnd(lack80) : 'Đã vượt mốc 80%';
  document.getElementById('kpiLack100').textContent = lack100 > 0 ? fmtVnd(lack100) : 'Đã hoàn thành 100%';
  document.getElementById('kpiHN').textContent = fmtVnd(hnSum);
  document.getElementById('kpiHNPct').textContent = `(${fmtNum(actualSum > 0 ? (hnSum / actualSum) * 100 : 0, 1)}%)`;
  document.getElementById('kpiNM').textContent = fmtVnd(nmSum);
  document.getElementById('kpiNMPct').textContent = `(${fmtNum(actualSum > 0 ? (nmSum / actualSum) * 100 : 0, 1)}%)`;
  document.getElementById('kpiExcluded').textContent = fmtVnd(excludedSum);
  document.getElementById('kpiExcludedCount').textContent = `${fmtNum(excludedCount)} dòng`;
}

function renderChartsAndMatrix() {
  const mapHN = {}, mapNM = {};
  targetsList.forEach(t => { mapHN[`${t.nam}-${t.thang}`] = 0; mapNM[`${t.nam}-${t.thang}`] = 0; });

  allRecords.forEach(r => {
    if (r.tinhDs !== 'CÓ') return;
    const ym = extractYearMonth(r);
    const k = `${ym.y}-${ym.m}`;
    if (k in mapHN) {
      if (String(r.kho || '').toUpperCase() === 'HN') mapHN[k] += Number(r.tongVat) || 0;
      else mapNM[k] += Number(r.tongVat) || 0;
    }
  });

  renderMatrixTable(mapHN, mapNM);
  if (typeof Chart === 'undefined') return;
  Chart.defaults.font.family = "'Be Vietnam Pro', system-ui, sans-serif";
  Chart.defaults.color = '#475569';

  const ctx1 = document.getElementById('monthlyChart').getContext('2d');
  if (monthlyChartInstance) monthlyChartInstance.destroy();
  monthlyChartInstance = new Chart(ctx1, {
    type: 'bar',
    data: {
      labels: targetsList.map(t => `T${t.thang}/${String(t.nam).slice(-2)}`),
      datasets: [
        {
          type: 'line',
          label: 'Mục tiêu (Triệu)',
          data: targetsList.map(t => Math.round((Number(t.target) || 0) / 1e6)),
          borderColor: '#d97706',
          backgroundColor: '#d97706',
          pointBackgroundColor: '#d97706',
          pointBorderColor: '#ffffff',
          pointBorderWidth: 1.5,
          borderWidth: 2,
          borderDash: [5, 4],
          tension: 0.25,
          pointRadius: 3.5,
          stack: 'targetLine',
          order: 1
        },
        {
          type: 'line',
          label: 'Tổng thực hiện (Triệu)',
          data: targetsList.map(t => {
            const k = `${t.nam}-${t.thang}`;
            return Math.round(((mapHN[k] || 0) + (mapNM[k] || 0)) / 1e6);
          }),
          borderColor: '#059669',
          backgroundColor: '#059669',
          pointBackgroundColor: '#059669',
          pointBorderColor: '#ffffff',
          pointBorderWidth: 1.5,
          borderWidth: 2.5,
          tension: 0.25,
          pointRadius: 4,
          stack: 'actualLine',
          order: 0
        },
        {
          label: 'Kho Hà Nội (HN)',
          data: targetsList.map(t => Math.round((mapHN[`${t.nam}-${t.thang}`] || 0) / 1e6)),
          backgroundColor: '#38bdf8',
          stack: 'actual',
          borderRadius: 4,
          maxBarThickness: 34,
          order: 2
        },
        {
          label: 'Kho Nhà máy (NM)',
          data: targetsList.map(t => Math.round((mapNM[`${t.nam}-${t.thang}`] || 0) / 1e6)),
          backgroundColor: '#132d59',
          stack: 'actual',
          borderRadius: 4,
          maxBarThickness: 34,
          order: 2
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 11, boxHeight: 11, padding: 14, font: { size: 12, weight: '500' } } }
      },
      scales: {
        x: { stacked: true, grid: { display: false }, ticks: { font: { size: 12 } } },
        y: { stacked: true, beginAtZero: true, border: { display: false }, grid: { color: '#f1f5f9' }, ticks: { font: { size: 12 } } }
      }
    }
  });

  const boSums = {};
  filteredRecords.forEach(r => {
    if (r.tinhDs !== 'CÓ') return;
    const b = String(r.bo || 'Khác').trim() || 'Khác';
    boSums[b] = (boSums[b] || 0) + (Number(r.tongVat) || 0);
  });
  const topBo = Object.entries(boSums).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const cobaltScale = ['#0e2244', '#132d59', '#1a3d78', '#1e40af', '#2563eb', '#3b82f6', '#60a5fa', '#93c5fd'];

  const ctx2 = document.getElementById('boChart').getContext('2d');
  if (boChartInstance) boChartInstance.destroy();
  boChartInstance = new Chart(ctx2, {
    type: 'bar',
    data: {
      labels: topBo.map(x => x[0]),
      datasets: [{
        label: 'Doanh số (Triệu VNĐ)',
        data: topBo.map(x => Math.round(x[1] / 1e6)),
        backgroundColor: topBo.map((_, idx) => cobaltScale[idx] || '#93c5fd'),
        borderRadius: 5,
        barThickness: 20
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { beginAtZero: true, border: { display: false }, grid: { color: '#f1f5f9' }, ticks: { font: { size: 12 } } },
        y: { grid: { display: false }, ticks: { font: { size: 12, weight: '500' }, color: '#1e293b' } }
      }
    }
  });
}

function renderMatrixTable(mapHN, mapNM) {
  const curInfo = getCurrentVietnamMonthInfo();
  let hHtml = '<tr><th class="py-3 px-4 text-left font-semibold sticky left-0 bg-[#0e2244] z-10">Chỉ tiêu theo tháng</th>';
  targetsList.forEach(t => {
    const isCur = t.nam === curInfo.year && t.thang === curInfo.month;
    hHtml += `<th class="py-3 px-2.5 text-right font-semibold ${isCur ? 'bg-[#1a3f7a] text-amber-200' : ''}" title="${isCur ? 'Tháng hiện tại' : ''}">T${t.thang}/${String(t.nam).slice(-2)}${isCur ? ' •' : ''}</th>`;
  });
  hHtml += '<th class="py-3 px-4 text-right font-semibold bg-[#132d59]">Tổng năm</th></tr>';
  document.getElementById('matrixThead').innerHTML = hHtml;

  let sumT = 0, sumAct = 0, sumHN = 0, sumNM = 0;
  const rT = [], rAct = [], rHN = [], rNM = [], rRate = [];

  targetsList.forEach(t => {
    const k = `${t.nam}-${t.thang}`;
    const tgt = Number(t.target) || 0;
    const hn = Math.round(mapHN[k] || 0);
    const nm = Math.round(mapNM[k] || 0);
    const act = hn + nm;
    rT.push(tgt); rAct.push(act); rHN.push(hn); rNM.push(nm); rRate.push(tgt > 0 ? (act / tgt) * 100 : 0);
    sumT += tgt; sumAct += act; sumHN += hn; sumNM += nm;
  });

  const buildRow = (label, arr, total, cls = '', stickyBg = 'bg-white') => {
    let s = `<tr class="${cls}"><td class="py-2.5 px-4 font-semibold sticky left-0 ${stickyBg}">${label}</td>`;
    arr.forEach((v, idx) => {
      const isCur = targetsList[idx] && targetsList[idx].nam === curInfo.year && targetsList[idx].thang === curInfo.month;
      s += `<td class="py-2.5 px-2.5 text-right ${isCur ? 'bg-blue-50/70 font-semibold' : ''}">${fmtNum(v)}</td>`;
    });
    return s + `<td class="py-2.5 px-4 text-right font-bold bg-slate-50/90">${fmtNum(total)}</td></tr>`;
  };

  let rateRow = `<tr class="bg-slate-50/80 font-semibold"><td class="py-2.5 px-4 text-[#132d59] sticky left-0 bg-slate-50">Tỷ lệ đạt (%)</td>`;
  rRate.forEach((v, idx) => {
    const isCur = targetsList[idx] && targetsList[idx].nam === curInfo.year && targetsList[idx].thang === curInfo.month;
    const c = v >= 100 ? 'text-emerald-700' : v >= 80 ? 'text-amber-700' : 'text-slate-600';
    rateRow += `<td class="py-2.5 px-2.5 text-right ${c} ${isCur ? 'bg-blue-100/60 font-bold' : ''}">${fmtNum(v, 1)}%</td>`;
  });
  rateRow += `<td class="py-2.5 px-4 text-right font-bold text-[#132d59] bg-blue-50/80">${fmtNum(sumT > 0 ? (sumAct / sumT) * 100 : 0, 1)}%</td></tr>`;

  document.getElementById('matrixTbody').innerHTML =
    buildRow('Mục tiêu (VNĐ)', rT, sumT, 'text-slate-600', 'bg-white') +
    buildRow('Thực hiện (HN + NM)', rAct, sumAct, 'font-bold text-slate-900 bg-blue-50/25', 'bg-[#f8fafd]') +
    buildRow('Kho Hà Nội (HN)', rHN, sumHN, 'text-sky-700', 'bg-white') +
    buildRow('Kho Nhà máy (NM)', rNM, sumNM, 'text-[#132d59]', 'bg-white') +
    rateRow;
}

function prettifyHoaVan(hv) {
  const s = String(hv || '').trim();
  if (!s) return '';
  const k = s.toLowerCase();
  return HN_HOAVAN_ALIAS[k] || s;
}

function scoreDisplayLabel(s) {
  if (!s) return 0;
  let sc = s.length;
  if (/[à-ỹÀ-Ỹ]/.test(s)) sc += 30;
  if (/\s/.test(s)) sc += 15;
  return sc;
}

function computeTopProducts() {
  const scope = document.getElementById('topProdScope')?.value || 'KPI';
  const sortMode = document.getElementById('topProdSort')?.value || 'vat_desc';
  const fTinhDs = document.getElementById('fTinhDs')?.value || 'ALL';

  const nmMeta = new Map();
  allRecords.forEach(r => {
    if (String(r.kho || '').toUpperCase() !== 'NM' || !r.maSp) return;
    const k = String(r.maSp).trim().toUpperCase();
    if (!nmMeta.has(k)) {
      nmMeta.set(k, { tenSp: r.tenSp || '', bo: r.bo || '', hoaVan: r.hoaVan || '' });
    }
  });

  const sourceRows = filteredRecords.filter(r => {
    if (fTinhDs === 'KHÔNG') return true;
    if (scope === 'KPI') return r.tinhDs === 'CÓ';
    return true;
  });

  const map = new Map();
  let grandVat = 0;
  let grandSl = 0;

  sourceRows.forEach(r => {
    const rawCode = String(r.maSp || '').trim();
    const key = rawCode ? rawCode.toUpperCase() : `${r.tenSp}|${r.bo}|${r.hoaVan}`.toUpperCase();
    const nmRef = rawCode ? nmMeta.get(key) : null;

    const candTen = (nmRef && scoreDisplayLabel(nmRef.tenSp) > scoreDisplayLabel(r.tenSp)) ? nmRef.tenSp : (r.tenSp || '');
    const candBo = (nmRef && nmRef.bo) ? nmRef.bo : (r.bo || '');
    const prettyHv = prettifyHoaVan(r.hoaVan);
    const candHv = (nmRef && scoreDisplayLabel(nmRef.hoaVan) >= scoreDisplayLabel(prettyHv)) ? nmRef.hoaVan : prettyHv;

    if (!map.has(key)) {
      map.set(key, {
        maSp: rawCode || '-',
        tenSp: candTen,
        bo: candBo,
        hoaVan: candHv,
        phieuSet: new Set(),
        slHN: 0,
        slNM: 0,
        totalSl: 0,
        totalVat: 0
      });
    }

    const item = map.get(key);
    if (scoreDisplayLabel(candTen) > scoreDisplayLabel(item.tenSp)) item.tenSp = candTen;
    if (scoreDisplayLabel(candBo) > scoreDisplayLabel(item.bo)) item.bo = candBo;
    if (scoreDisplayLabel(candHv) > scoreDisplayLabel(item.hoaVan)) item.hoaVan = candHv;

    const sl = Number(r.soLuong) || 0;
    const vat = Number(r.tongVat) || 0;
    if (r.phieuXuat) item.phieuSet.add(String(r.phieuXuat).trim().toUpperCase());
    if (String(r.kho || '').toUpperCase() === 'HN') item.slHN += sl;
    else item.slNM += sl;
    item.totalSl += sl;
    item.totalVat += vat;

    grandVat += vat;
    grandSl += sl;
  });

  const list = Array.from(map.values()).map(it => ({
    ...it,
    phieuCount: it.phieuSet.size,
    pctVat: grandVat > 0 ? (it.totalVat / grandVat) * 100 : 0
  }));

  list.sort((a, b) => {
    if (sortMode === 'sl_desc') return b.totalSl - a.totalSl || b.totalVat - a.totalVat;
    if (sortMode === 'phieu_desc') return b.phieuCount - a.phieuCount || b.totalVat - a.totalVat;
    return b.totalVat - a.totalVat || b.totalSl - a.totalSl;
  });

  return { list, grandVat, grandSl };
}

function renderTopProductsTable() {
  const { list, grandVat, grandSl } = computeTopProducts();
  document.getElementById('topProductsCountLabel').textContent = fmtNum(list.length);

  const banner = document.getElementById('topProductsSummaryBanner');
  banner.innerHTML =
    `Tổng hợp kỳ lọc: <strong class="text-blue-700">${fmtNum(list.length)} mã SP</strong> • ` +
    `Tổng SL bán: <strong class="text-slate-900">${fmtNum(grandSl)}</strong> • ` +
    `Tổng doanh số: <strong class="text-emerald-700">${fmtVnd(grandVat)}</strong>`;

  const tbody = document.getElementById('topProductsTableBody');
  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="11" class="py-10 text-center text-slate-400">Chưa có dữ liệu sản phẩm phù hợp bộ lọc hiện tại.</td></tr>';
    return;
  }

  const limitVal = document.getElementById('topProdLimit')?.value || '50';
  const shown = limitVal === 'ALL' ? list : list.slice(0, Number(limitVal) || 50);
  const maxVat = Math.max(...list.map(x => x.totalVat), 1);

  let html = shown.map((item, idx) => {
    const rank = idx + 1;
    let rankBadge = `<span class="text-slate-500 font-semibold">${rank}</span>`;
    if (rank === 1) rankBadge = '<span class="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-100 text-amber-700 font-bold text-xs">1</span>';
    else if (rank === 2) rankBadge = '<span class="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-200 text-slate-700 font-bold text-xs">2</span>';
    else if (rank === 3) rankBadge = '<span class="inline-flex items-center justify-center w-6 h-6 rounded-full bg-orange-100 text-orange-700 font-bold text-xs">3</span>';

    const barWidth = Math.max(2, Math.min(100, (item.totalVat / maxVat) * 100));

    return `
      <tr class="hover:bg-slate-50/80 ui-trans">
        <td class="py-2.5 px-3.5 text-center">${rankBadge}</td>
        <td class="py-2.5 px-3 whitespace-nowrap font-semibold tracking-tight text-[#132d59] hover:underline cursor-pointer num-tabular" title="Nhấn để xem chi tiết các phiếu xuất của mã ${escapeHtml(item.maSp)}" onclick="filterDetailByMaSp('${escapeAttr(item.maSp)}')">${escapeHtml(item.maSp)}</td>
        <td class="py-2.5 px-3 min-w-[200px] font-medium text-slate-800">${escapeHtml(item.tenSp)}</td>
        <td class="py-2.5 px-3 whitespace-nowrap text-slate-700 font-medium">${escapeHtml(item.bo || '-')}</td>
        <td class="py-2.5 px-3 whitespace-nowrap text-slate-600">${escapeHtml(item.hoaVan || '-')}</td>
        <td class="py-2.5 px-3 text-right text-slate-600">${fmtNum(item.phieuCount)}</td>
        <td class="py-2.5 px-3 text-right text-sky-700">${item.slHN ? fmtNum(item.slHN) : '-'}</td>
        <td class="py-2.5 px-3 text-right text-[#132d59]">${item.slNM ? fmtNum(item.slNM) : '-'}</td>
        <td class="py-2.5 px-3 text-right font-bold text-slate-900">${fmtNum(item.totalSl)}</td>
        <td class="py-2.5 px-3 text-right font-bold text-emerald-700">${fmtNum(item.totalVat, 0)}</td>
        <td class="py-2.5 px-3.5">
          <div class="flex items-center justify-end gap-2">
            <span class="text-[13px] font-semibold text-slate-600 w-12 text-right">${fmtNum(item.pctVat, 1)}%</span>
            <div class="w-16 bg-slate-100 h-1.5 rounded-full overflow-hidden">
              <div class="bg-[#132d59] h-full rounded-full" style="width:${barWidth.toFixed(1)}%"></div>
            </div>
          </div>
        </td>
      </tr>`;
  }).join('');

  if (list.length > shown.length) {
    html += `<tr class="bg-slate-50 text-slate-500 text-xs"><td colspan="11" class="py-2.5 px-3 text-center">Đang hiển thị Top ${fmtNum(shown.length)} / ${fmtNum(list.length)} mã SP. Chọn <strong>"Tất cả mã"</strong> ở trên để xem toàn bộ.</td></tr>`;
  }

  tbody.innerHTML = html;
}

function filterDetailByMaSp(maSp) {
  if (!maSp || maSp === '-') return;
  document.getElementById('fSearch').value = maSp;
  applyFilters();
  switchTab('detail');
}

function csvQuote(val, asFormula = false) {
  const escaped = String(val ?? '').split('"').join('""');
  return (asFormula ? '="' : '"') + escaped + '"';
}

function exportTopProductsCsv() {
  const { list } = computeTopProducts();
  if (!list.length) return showToast('Không có dữ liệu sản phẩm bán chạy để xuất CSV', 'error');
  const headers = ['Hạng', 'Mã SP', 'Tên sản phẩm', 'Bộ', 'Hoa văn', 'Số phiếu xuất', 'SL Kho HN', 'SL Kho NM', 'Tổng SL', 'Tổng Doanh Số gồm VAT', 'Tỷ trọng (%)'];
  const rows = list.map((it, idx) => [
    idx + 1,
    csvQuote(it.maSp, true),
    csvQuote(it.tenSp),
    csvQuote(it.bo),
    csvQuote(it.hoaVan),
    it.phieuCount,
    Math.round(it.slHN * 10) / 10,
    Math.round(it.slNM * 10) / 10,
    Math.round(it.totalSl * 10) / 10,
    Math.round(it.totalVat),
    it.pctVat.toFixed(2)
  ]);
  const blob = new Blob(['\uFEFF' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Top_SanPham_BanChay_QRC_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function switchTab(tab) {
  const tabs = [
    { key: 'matrix', contentId: 'tabContentMatrix', btnId: 'tabBtnMatrix' },
    { key: 'topProducts', contentId: 'tabContentTopProducts', btnId: 'tabBtnTopProducts' },
    { key: 'detail', contentId: 'tabContentDetail', btnId: 'tabBtnDetail' }
  ];
  tabs.forEach(t => {
    const active = t.key === tab;
    document.getElementById(t.contentId).classList.toggle('hidden', !active);
    document.getElementById(t.btnId).className = active
      ? 'px-4 py-2.5 text-[14px] font-semibold border-b-2 border-[#132d59] text-[#132d59] ui-trans'
      : 'px-4 py-2.5 text-[14px] font-medium border-b-2 border-transparent text-slate-600 hover:text-slate-900 ui-trans';
  });
}

function changePageSize() {
  pageSize = Number(document.getElementById('pageSizeSelect').value) || 100;
  currentPage = 1;
  renderDetailTable();
}

function changePage(delta) {
  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  currentPage = Math.min(totalPages, Math.max(1, currentPage + delta));
  renderDetailTable();
}

function filterByDonHang(dh) {
  if (!dh) return;
  document.getElementById('fSearch').value = dh;
  applyFilters();
}

function renderDetailTable() {
  const tbody = document.getElementById('detailTableBody');
  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  if (currentPage > totalPages) currentPage = totalPages;

  document.getElementById('pageInfoLabel').textContent = `Trang ${currentPage} / ${totalPages}`;
  document.getElementById('prevPageBtn').disabled = currentPage <= 1;
  document.getElementById('nextPageBtn').disabled = currentPage >= totalPages;

  if (!filteredRecords.length) {
    const emptyHint = isAdmin
      ? 'Chưa có dữ liệu phù hợp bộ lọc. Hãy nhấn <strong>"Nhập PDF"</strong> trên thanh tiêu đề để thêm dữ liệu.'
      : 'Không có dữ liệu phù hợp bộ lọc hiện tại.';
    tbody.innerHTML = `<tr><td colspan="13" class="py-10 text-center text-slate-400">${emptyHint}</td></tr>`;
    return;
  }

  const start = (currentPage - 1) * pageSize;
  tbody.innerHTML = filteredRecords.slice(start, start + pageSize).map(r => {
    const isCo = r.tinhDs === 'CÓ';
    const isGt = isGiaiTonCode(r.maSp);
    const khoLabel = String(r.kho || '').toUpperCase() === 'HN'
      ? '<span class="font-semibold text-sky-700">HN</span>'
      : '<span class="font-semibold text-[#132d59]">NM</span>';
    const pxCell = `<td class="py-2.5 px-3 whitespace-nowrap font-medium text-slate-800 num-tabular">${escapeHtml(r.phieuXuat)}</td>`;
    const dhVal = String(r.donHang || '').trim();
    const dhCell = dhVal
      ? `<td class="py-2.5 px-3 whitespace-nowrap text-[#132d59] font-medium cursor-pointer hover:underline num-tabular" title="Nhấn để lọc các phiếu thuộc đơn hàng ${escapeHtml(dhVal)}" onclick="filterByDonHang('${escapeAttr(dhVal)}')">${escapeHtml(dhVal)}</td>`
      : '<td class="py-2.5 px-3 whitespace-nowrap text-slate-400">-</td>';
    const tinhDsCell = isAdmin
      ? `<button onclick="handleToggleTinhDs(${r.rowIndex}, '${isCo ? 'KHÔNG' : 'CÓ'}')" class="px-2.5 py-0.5 rounded-full text-xs font-semibold ui-trans ${
          isCo ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200'
        }">${isCo ? 'Có' : 'Không'}</button>`
      : `<span class="inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold select-none ${
          isCo ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
        }">${isCo ? 'Có' : 'Không'}</span>`;
    return `
      <tr class="hover:bg-slate-50/80 ui-trans ${isCo ? '' : 'opacity-65 bg-slate-50/40'}">
        <td class="py-2.5 px-3.5 whitespace-nowrap text-slate-600 num-tabular">${escapeHtml(r.ngay)}</td>
        ${pxCell}
        ${dhCell}
        <td class="py-2.5 px-3 whitespace-nowrap">${khoLabel}</td>
        <td class="py-2.5 px-3 whitespace-nowrap font-semibold tracking-tight num-tabular ${isGt ? 'text-amber-700' : 'text-slate-700'}" title="${isGt ? 'Hàng giải tồn (Mã GT) không tính doanh số' : ''}">${escapeHtml(r.maSp)}</td>
        <td class="py-2.5 px-3 min-w-[200px] font-medium text-slate-800">${escapeHtml(r.tenSp)}</td>
        <td class="py-2.5 px-3 whitespace-nowrap text-slate-600">${escapeHtml(r.bo)}</td>
        <td class="py-2.5 px-3 whitespace-nowrap text-slate-600">${escapeHtml(r.hoaVan)}</td>
        <td class="py-2.5 px-3 text-right font-medium">${fmtNum(r.soLuong)}</td>
        <td class="py-2.5 px-3 text-right text-slate-600">${fmtNum(r.donGia)}</td>
        <td class="py-2.5 px-3 text-right ${Number(r.chietKhau) < 25 ? 'text-amber-700 font-semibold' : 'text-slate-600'}">${fmtNum(r.chietKhau, 2)}%</td>
        <td class="py-2.5 px-3 text-right font-semibold text-slate-900">${fmtNum(r.tongVat, 0)}</td>
        <td class="py-2.5 px-3.5 text-center">${tinhDsCell}</td>
      </tr>`;
  }).join('');
}

async function handleToggleTinhDs(rowIndex, nextVal) {
  if (!isAdmin) return openAdminModal();
  const targetRec = allRecords.find(r => r.rowIndex === rowIndex);
  if (!targetRec) return;
  const prevVal = targetRec.tinhDs;
  targetRec.tinhDs = nextVal;
  renderKpis(); renderChartsAndMatrix(); renderTopProductsTable(); renderDetailTable();

  try {
    await window.QrcSheetsSync.toggleTinhDoanhSo(rowIndex, nextVal);
    await window.QrcSheetsSync.writeLocalSnapshot({ records: allRecords, targets: targetsList });
    showToast(`Đã đổi dòng #${rowIndex} sang "${nextVal}" trên Google Sheet chung!`);
  } catch (err) {
    targetRec.tinhDs = prevVal;
    renderKpis(); renderChartsAndMatrix(); renderTopProductsTable(); renderDetailTable();
    updateSyncStatusIndicator();
    showToast(err.message || String(err), 'error');
    if (err && err.needsUpgrade) openSheetConfigModal();
  }
}

async function handleSyncSummary() {
  if (!isAdmin) return openAdminModal();
  showLoading('Đang đồng bộ bảng TONG_HOP_2026 trên Google Sheet chung...');
  try {
    const res = await window.QrcSheetsSync.syncSummaryManual();
    hydrateState(res);
    updateSyncStatusIndicator();
    showToast('Đã đồng bộ dữ liệu & bảng TONG_HOP_2026 thành công!');
  } catch (err) {
    updateSyncStatusIndicator();
    showToast(err.message || String(err), 'error');
    if (err && err.needsUpgrade) openSheetConfigModal();
  } finally {
    hideLoading();
  }
}

function exportFilteredCsv() {
  if (!filteredRecords.length) return showToast('Không có dữ liệu để xuất CSV', 'error');
  const headers = ['Ngày', 'Phiếu xuất', 'Đơn hàng', 'Mã SP', 'Tên sản phẩm', 'Bộ', 'Hoa văn', 'Số lượng', 'Đơn giá', 'Chiết khấu (%)', 'Tổng giá gồm VAT', 'Kho lấy', 'Có tính vào doanh số ko'];
  const rows = filteredRecords.map(r => [
    csvQuote(r.ngay),
    csvQuote(r.phieuXuat),
    csvQuote(r.donHang),
    csvQuote(r.maSp, true),
    csvQuote(r.tenSp),
    csvQuote(r.bo),
    csvQuote(r.hoaVan),
    Number(r.soLuong) || 0,
    Number(r.donGia) || 0,
    Number(r.chietKhau) || 0,
    Math.round((Number(r.tongVat) || 0) * 10) / 10,
    csvQuote(r.kho),
    csvQuote(r.tinhDs)
  ]);
  const blob = new Blob(['\uFEFF' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `DoanhSo_QRC_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// =========================================================================
// BỘ ĐỌC PDF MINH LONG I (ĐÃ VÁ FONT CMAP + HỖ TRỢ ĐA ĐỊNH DẠNG PHIẾU)
// =========================================================================
function openUploadModal() {
  if (!isAdmin) return openAdminModal();
  document.getElementById('uploadModal').classList.remove('hidden');
  document.getElementById('uploadModal').classList.add('flex');
}

function closeUploadModal() {
  document.getElementById('uploadModal').classList.add('hidden');
  document.getElementById('uploadModal').classList.remove('flex');
}

function setupDragAndDrop() {
  const dz = document.getElementById('dropZone');
  ['dragenter', 'dragover'].forEach(evt => dz.addEventListener(evt, e => { e.preventDefault(); e.stopPropagation(); dz.classList.add('drop-active'); }));
  ['dragleave', 'drop'].forEach(evt => dz.addEventListener(evt, e => { e.preventDefault(); e.stopPropagation(); dz.classList.remove('drop-active'); }));
  dz.addEventListener('drop', e => { if (e.dataTransfer.files && e.dataTransfer.files.length) handlePdfFiles(e.dataTransfer.files); });
}

function clearPreviewData() {
  parsedPreviewRows = [];
  parsedFileReports = [];
  document.getElementById('pdfInput').value = '';
  document.getElementById('pdfParseStatus').classList.add('hidden');
  document.getElementById('pdfFileReportBox').classList.add('hidden');
  document.getElementById('pdfDiagnosticBox').classList.add('hidden');
  document.getElementById('previewContainer').classList.add('hidden');
  document.getElementById('savePdfBtn').disabled = true;
}

async function handlePdfFiles(fileList) {
  const files = Array.from(fileList).filter(f => f.name.toLowerCase().endsWith('.pdf'));
  if (!files.length) return showToast('Vui lòng chọn tệp có định dạng .pdf', 'error');

  document.getElementById('pdfDiagnosticBox').classList.add('hidden');
  showLoading('Đang giải mã font & phân tích tệp PDF...', `0 / ${files.length} tệp`);

  try {
    await ensurePatchedPdfWorker();
    const newlyParsed = [];
    const diags = [];
    const seenPreviewPhieu = new Set(
      parsedPreviewRows.map(r => String(r.phieuXuat || '').trim().toUpperCase()).filter(Boolean)
    );

    for (let i = 0; i < files.length; i++) {
      document.getElementById('loadingSubText').textContent = `Đang đọc: ${files[i].name} (${i + 1}/${files.length})`;
      const res = await parseSingleMinhLongPdf(files[i]);
      if (!res.rows.length) {
        diags.push({ name: files[i].name, count: res.totalTokens, sample: res.sampleLines });
        continue;
      }

      const fileKeptRows = res.rows.filter(r => {
        const px = String(r.phieuXuat || '').trim().toUpperCase();
        return !px || !seenPreviewPhieu.has(px);
      });
      fileKeptRows.forEach(r => {
        const px = String(r.phieuXuat || '').trim().toUpperCase();
        if (px) seenPreviewPhieu.add(px);
      });
      newlyParsed.push(...fileKeptRows);

      const pxSet = new Set(res.rows.map(r => r.phieuXuat).filter(Boolean));
      const dhSet = new Set(res.rows.map(r => r.donHang).filter(Boolean));
      const sumFileVat = res.rows.reduce((s, r) => s + (Number(r.tongVat) || 0), 0);
      parsedFileReports.push({
        name: files[i].name,
        pages: res.numPages || 0,
        formLabel: res.formLabel || 'Phiếu xuất / HĐ',
        kho: res.rows[0]?.kho || '',
        rowCount: res.rows.length,
        addedPreviewCount: fileKeptRows.length,
        phieuCount: pxSet.size,
        dhCount: dhSet.size,
        totalVat: sumFileVat
      });
    }

    parsedPreviewRows.push(...newlyParsed);
    renderFileReports();
    reapplyAutoRuleOnPreview();
    hideLoading();

    if (diags.length) {
      const box = document.getElementById('pdfDiagnosticBox');
      box.classList.remove('hidden');
      box.innerHTML = diags.map(d => d.count < 8
        ? `<div><strong>${escapeHtml(d.name)}:</strong> File PDF là ảnh scan (không có lớp chữ gốc) nên không thể tách tự động. Hãy dùng file PDF xuất trực tiếp từ phần mềm.</div>`
        : `<div><strong>${escapeHtml(d.name)}:</strong> Chưa khớp cấu trúc cột. Dữ liệu đọc được ở đầu trang:<code class="block mt-1 p-2 bg-white rounded border border-amber-200 text-[11px] text-slate-700 whitespace-pre-wrap">${escapeHtml(d.sample.join('\n'))}</code></div>`
      ).join('<hr class="border-amber-200 my-2"/>');
    }

    if (!newlyParsed.length && !parsedPreviewRows.length) {
      showToast('Không trích xuất được dòng hàng nào (Xem chi tiết ở khung màu vàng)', 'error');
    } else if (!newlyParsed.length) {
      showToast('Các phiếu trong tệp vừa chọn đã có sẵn trong danh sách chờ!', 'info');
    } else {
      showToast(`Đã đọc thành công ${fmtNum(newlyParsed.length)} dòng sản phẩm!`);
    }
  } catch (err) {
    console.error(err);
    hideLoading();
    showToast('Lỗi đọc PDF: ' + (err.message || err), 'error');
  }
}

function renderFileReports() {
  const box = document.getElementById('pdfFileReportBox');
  if (!parsedFileReports.length) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  box.classList.remove('hidden');
  box.innerHTML = `<div class="font-bold text-slate-700 uppercase tracking-wider mb-1">Kết quả nhận diện từng tệp (${parsedFileReports.length} tệp):</div>` +
    parsedFileReports.map(f => {
      const badgeCls = f.kho === 'HN' ? 'bg-sky-100 text-sky-800' : 'bg-indigo-100 text-indigo-800';
      return `<div class="flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-slate-200">
        <div class="flex items-center gap-2">
          <i class="fa-solid fa-circle-check text-emerald-600"></i>
          <strong class="text-slate-800">${escapeHtml(f.name)}</strong>
          <span class="px-2 py-0.5 rounded font-semibold text-[11px] ${badgeCls}">${escapeHtml(f.formLabel)}</span>
        </div>
        <div class="text-slate-600">
          <span>${fmtNum(f.pages)} trang</span> •
          <strong>${fmtNum(f.phieuCount)} phiếu</strong> •
          ${f.dhCount ? `<strong>${fmtNum(f.dhCount)} đơn hàng</strong> • ` : ''}
          <strong>${fmtNum(f.rowCount)} dòng SP</strong> •
          Tổng gồm VAT: <strong class="text-slate-900">${fmtVnd(f.totalVat)}</strong>
        </div>
      </div>`;
    }).join('');
}

async function extractStreamTokens(page) {
  const content = await page.getTextContent({ disableCombineTextItems: true });
  const raw = [];
  let pendingSpace = false;
  let lastSpaceEndX = 0;
  let lastSpaceY = 0;

  for (const it of content.items) {
    if (!it.str) continue;
    const cleanStr = it.str.replace(/\x00/g, '');
    if (!cleanStr) continue;

    const tr = it.transform || [1, 0, 0, 1, 0, 0];
    const x = tr[4];
    const y = tr[5];
    const fs = Math.hypot(tr[0], tr[1]) || Math.abs(tr[3]) || 8.0;
    const w = it.width || 0;

    if (cleanStr.trim() === '') {
      if (w > 0 && w <= fs * 0.75 && raw.length > 0) {
        const prev = raw[raw.length - 1];
        const crossesCodeName = prev.endX <= 120.5 && x + w >= 119.5;
        const crossesHnBoHv = prev.x >= 242 && prev.x < 270 && Math.abs(x + w - 282.4) < 1.2;
        if (!crossesCodeName && !crossesHnBoHv && Math.abs(y - prev.y) < 2.2 && x >= prev.endX - 1.5 && x - prev.endX < 2.5) {
          pendingSpace = true;
          lastSpaceEndX = x + w;
          lastSpaceY = y;
          continue;
        }
      }
      pendingSpace = false;
      continue;
    }

    const estW = w > 0 ? w : (cleanStr.length * fs * 0.48);
    const prev = raw.length ? raw[raw.length - 1] : null;
    const prevTrim = prev ? prev.str.trim() : '';
    const curTrim = cleanStr.trim();
    const isBothNumeric = prevTrim && curTrim && /^[\d.,%\-]+$/.test(prevTrim) && /^[\d.,%\-]+$/.test(curTrim);

    const crossesColBorder =
      (prev && prev.endX <= 120.5 && x >= 119.5) ||
      (prev && prev.x >= 242 && prev.x < 270 && Math.abs(x - 282.4) < 1.2);

    if (!crossesColBorder && prev && pendingSpace && Math.abs(y - lastSpaceY) < 2.2 && Math.abs(x - lastSpaceEndX) < 2.2 && !isBothNumeric) {
      prev.str += ' ' + cleanStr;
      prev.endX = Math.max(prev.endX, x + estW);
    } else if (
      !crossesColBorder &&
      prev &&
      !pendingSpace &&
      Math.abs(y - prev.y) < 2.2 &&
      x >= prev.endX - 1.8 &&
      x - prev.endX < (isBothNumeric ? 0.8 : 2.2)
    ) {
      const gap = x - prev.endX;
      if (gap > 1.5 && !prev.str.endsWith(' ') && !cleanStr.startsWith(' ')) prev.str += ' ';
      prev.str += cleanStr;
      prev.endX = Math.max(prev.endX, x + estW);
    } else {
      raw.push({ x, y, endX: x + estW, str: cleanStr });
    }
    pendingSpace = false;
  }

  return raw
    .map(t => ({
      x: Math.round(t.x * 10) / 10,
      y: Math.round(t.y * 10) / 10,
      endX: Math.round(t.endX * 10) / 10,
      cx: Math.round(((t.x + t.endX) / 2) * 10) / 10,
      str: t.str.replace(/\s+/g, ' ').trim()
    }))
    .filter(t => t.str.length > 0);
}

function groupTokensIntoRows(tokens, yTolerance = 3.0) {
  const sorted = [...tokens].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const tok of sorted) {
    let matched = null;
    for (let i = rows.length - 1; i >= Math.max(0, rows.length - 5); i--) {
      if (Math.abs(tok.y - rows[i].y) <= yTolerance) { matched = rows[i]; break; }
    }
    if (matched) matched.tokens.push(tok);
    else rows.push({ y: tok.y, tokens: [tok] });
  }
  rows.forEach(r => r.tokens.sort((a, b) => a.x - b.x));
  return rows;
}

function parseSmartNum(str, preferStyle = 'auto') {
  if (!str) return 0;
  let s = String(str).replace(/%/g, '').replace(/[^\d.,\-]/g, '').trim();
  if (!s) return 0;
  if (preferStyle === 'vn') {
    s = s.replace(/\./g, '').replace(/,/g, '.');
  } else if (preferStyle === 'en') {
    s = s.replace(/,/g, '');
    const pts = s.split('.');
    if (pts.length > 2) { const dec = pts.pop(); s = pts.join('') + '.' + dec; }
  } else {
    if (s.includes('.') && s.includes(',')) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(/,/g, '.');
      else s = s.replace(/,/g, '');
    } else if (s.includes(',')) {
      const parts = s.split(',');
      if (parts.length === 2 && parts[1].length <= 2) s = s.replace(',', '.');
      else s = s.replace(/,/g, '');
    } else if (s.includes('.')) {
      const parts = s.split('.');
      if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) s = s.replace(/\./g, '');
    }
  }
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}

const KNOWN_BO_PREFIX_RE = /^(MISC-ASSORTMENT(?:\s+(?:IFP|LYS))?|HEALTHY\s*COOK|MAUDON\s*IFP|MAU\s*DON|TIMELESS\s*IFP|TIMELESSIFP|TIMELESS|TULIP\s*TRG|TULIP\s*NGA|DAI\s*CAC|SEN\s*IFP|ANH\s*VU|VUONG\s*T|DUONGSINH|GASTROLINE|BINHHOA|GOURMET|HCUNG|CAME|SAGO|ANNA|MILO|JAS|SEN|Daisy)(?=\s|$|[A-ZĐÁÀẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬÉÈẺẼẸÊẾỀỂỄỆÍÌỈĨỊÓÒỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÚÙỦŨỤƯỨỪỬỮỰÝỲỶỸỴ])/i;

function normalizeBoName(bo) {
  const s = String(bo || '').trim().replace(/\s+/g, ' ');
  if (/EALTHY\s*COC|^HEALTHY?$/i.test(s)) return 'HEALTHY COOK';
  if (/^C-ASSORTM|^ASSORTMEN/i.test(s)) return 'MISC-ASSORTMENT';
  if (/^TIMELESS\s*IFP$/i.test(s)) return 'TIMELESS IFP';
  return s;
}

function cleanBoAndHoaVan(tenSp, bo, hoaVan) {
  let t = String(tenSp || '').trim();
  let b = normalizeBoName(bo);
  let h = String(hoaVan || '').trim();

  if (!b) {
    const tailBo = t.match(/^(.*?\S)\s*(MISC-ASSORTMENT(?:\s+(?:IFP|LYS))?|HEALTHY\s*COOK|DUONGSINH|GASTROLINE|TIMELESS(?:IFP)?)$/i);
    if (tailBo) {
      t = tailBo[1].trim();
      b = normalizeBoName(tailBo[2]);
    }
  }

  if (!b && h) {
    const m = h.match(KNOWN_BO_PREFIX_RE);
    if (m) {
      const rest = h.slice(m[0].length).trim();
      if (rest) {
        b = normalizeBoName(m[1]);
        h = rest;
      }
    }
  }

  if (b && !h) {
    const m = b.match(KNOWN_BO_PREFIX_RE);
    if (m && m[0].length < b.length) {
      const rest = b.slice(m[0].length).trim();
      if (rest && !/^(IFP|LYS|COOK|TRG|NGA|CAC|DON|T|VU)$/i.test(rest)) {
        b = normalizeBoName(m[1]);
        h = rest;
      }
    }
  }

  return { tenSp: t, bo: b, hoaVan: h };
}

async function parseSingleMinhLongPdf(file) {
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({
    data: new Uint8Array(buf),
    disableWorker: !!window.__mlPatchedWorker,
    cMapUrl: PDFJS_CDN_BASE + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: PDFJS_CDN_BASE + 'standard_fonts/'
  }).promise;
  if (!pdf.numPages) return { rows: [], totalTokens: 0, sampleLines: [], numPages: 0, formLabel: '' };

  const allPageTokens = [];
  let totalTokens = 0;
  for (let p = 1; p <= pdf.numPages; p++) {
    const toks = await extractStreamTokens(await pdf.getPage(p));
    totalTokens += toks.length;
    allPageTokens.push(toks);
  }

  const p1Rows = groupTokensIntoRows(allPageTokens[0], 3.0);
  const sampleLines = p1Rows.slice(0, 8).map(r => r.tokens.map(t => t.str).join(' | '));

  const nmPages = [];
  const hnPages = [];
  let lastDetectedForm = '';

  for (const pageToks of allPageTokens) {
    const pNorm = normKey(pageToks.map(t => t.str).join(' '));
    if (pNorm.includes('thongkephieugiaohang') || (pNorm.includes('slgiao') && pNorm.includes('tgban'))) {
      nmPages.push(pageToks);
      lastDetectedForm = 'NM';
    } else if (pNorm.includes('thongkehoadon') || (pNorm.includes('dgban') && pNorm.includes('thanhtien'))) {
      hnPages.push(pageToks);
      lastDetectedForm = 'HN';
    } else if (lastDetectedForm === 'NM') {
      nmPages.push(pageToks);
    } else if (lastDetectedForm === 'HN') {
      hnPages.push(pageToks);
    }
  }

  let rows = [];
  let formLabel = '';

  if (nmPages.length && hnPages.length) {
    rows = [...parseHnPdfTokens(hnPages), ...parseNmPdfTokens(nmPages)];
    formLabel = 'Gộp Kho HN + NM';
  } else if (nmPages.length) {
    rows = parseNmPdfTokens(nmPages);
    formLabel = 'Kho NM • Thống kê Phiếu giao hàng';
  } else if (hnPages.length) {
    rows = parseHnPdfTokens(hnPages);
    formLabel = 'Kho HN • Thống kê Hoá đơn';
  }

  if (!rows.length && totalTokens >= 8) {
    rows = parseFlexibleSlipTokens(allPageTokens);
    if (rows.length) {
      formLabel = rows[0].kho === 'NM' ? 'Kho NM • Phiếu xuất lẻ' : 'Kho HN • Phiếu / HĐ lẻ';
    }
  }

  return { rows, totalTokens, sampleLines, numPages: pdf.numPages, formLabel };
}

function parseHnPdfTokens(allPageTokens) {
  const results = [];
  const state = { ngay: '', soHd: '', phieuXuat: '', chietKhau: 0, vat: 8, started: false };

  for (const tokens of allPageTokens) {
    const rows = groupTokensIntoRows(tokens, 3.0);
    for (const row of rows) {
      const rowText = row.tokens.map(t => t.str).join(' ');
      const nk = normKey(rowText);
      const hdMatch = rowText.match(/\b([A-Z]{2}\d{6}\/\d+HD)\b/i);

      if (!state.started) {
        if (hdMatch || nk.includes('sohd:') || (nk.includes('masanpham') && nk.includes('tensanpham'))) {
          state.started = true;
          if (nk.includes('masanpham')) continue;
        } else {
          continue;
        }
      }

      if (
        nk.includes('thongkehoadon') || nk.includes('masanpham') ||
        nk.includes('chinhanhcongty') || nk.includes('masothue') ||
        nk.includes('lapbieu') || nk.includes('nguoiduyet') || nk.includes('trang:')
      ) {
        continue;
      }

      if (hdMatch || nk.includes('sohd:')) {
        if (hdMatch) {
          state.soHd = hdMatch[1].toUpperCase();
          state.phieuXuat = state.soHd;
          state.chietKhau = 0;
          state.vat = 8;
        }
      }

      const dMatch = rowText.match(/(\d{2}\/\d{2}\/\d{4})/);
      if (nk.includes('ngayct') && dMatch) state.ngay = dMatch[1];

      if (nk.includes('ck:') && !nk.includes('tsauck')) {
        const ckRegex = rowText.match(/CK\s*:\s*([\d.,]+)\s*%/i);
        if (ckRegex) {
          state.chietKhau = parseSmartNum(ckRegex[1], 'vn');
        } else {
          const pctTok = row.tokens.find(t => t.x >= 450 && t.str.includes('%'));
          if (pctTok) state.chietKhau = parseSmartNum(pctTok.str, 'vn');
        }
      }

      if (nk.includes('vat:')) {
        const vatRegex = rowText.match(/Vat\s*:\s*([\d.,]+)\s*%/i);
        if (vatRegex) {
          state.vat = parseSmartNum(vatRegex[1], 'vn');
        } else {
          const vatTok = row.tokens.find(t => t.x >= 450 && t.str.includes('%'));
          if (vatTok) state.vat = parseSmartNum(vatTok.str, 'vn');
        }
      }

      if (nk.includes('phieuxuat')) {
        const pxMatch = rowText.replace(/\s+/g, '').match(/([A-Z]{2}\d{4,}[\/A-Z0-9]*X)\/?/i);
        if (pxMatch) {
          state.phieuXuat = pxMatch[1].toUpperCase();
        } else {
          const pxTok = row.tokens.find(t => t.x >= 90 && t.x < 265 && !normKey(t.str).includes('phieuxuat'));
          if (pxTok) state.phieuXuat = pxTok.str.replace(/\/$/, '').trim();
        }
        continue;
      }

      if (
        nk.includes('sohd:') || nk.includes('ngayct:') || nk.includes('nvbanhang') ||
        nk.includes('nvxuathd') || nk.includes('thanhtien:') || nk.includes('tsauck') ||
        nk.includes('trigiaban') || nk.includes('congty:') || nk.includes('khachhang:') ||
        nk.includes('diachi:') || nk.includes('dtban:')
      ) {
        continue;
      }

      const maTokens = row.tokens.filter(t => t.x >= 38 && t.x < 118);
      const tenTokens = row.tokens.filter(t => t.x >= 118 && t.x < 242);
      if (!maTokens.length) continue;

      let maSp = maTokens.map(t => t.str).join(' ').replace(/\s+L\d$/i, '').trim();
      let tenSp = tenTokens.map(t => t.str).join(' ').trim();
      const overflowMatch = maSp.match(/^([A-Z0-9\-]{4,20}?)(?:\s+|(?=[A-ZĐ][a-zà-ỹ]))(.+)$/);
      if (overflowMatch && /\d/.test(overflowMatch[1])) {
        maSp = overflowMatch[1].trim();
        tenSp = (overflowMatch[2].trim() + (tenSp ? ' ' + tenSp : '')).trim();
      }
      if (!/^[A-Z0-9\-]{4,22}$/i.test(maSp) || !/\d/.test(maSp) || !tenSp) continue;

      const usedSet = new Set([...maTokens, ...tenTokens]);
      const restTokens = row.tokens.filter(t => !usedSet.has(t) && t.x >= 242);

      const rawBo = restTokens.filter(t => t.x >= 242 && t.x < 278).map(t => t.str).join(' ');
      const rawHv = restTokens.filter(t => t.x >= 278 && t.x < 322).map(t => t.str).join(' ').trim();
      const cleaned = cleanBoAndHoaVan(tenSp, rawBo, rawHv);
      tenSp = cleaned.tenSp;
      const bo = cleaned.bo;
      const hoaVan = cleaned.hoaVan;

      const rightNums = restTokens.filter(t => (t.endX || t.x) >= 395);
      let sl = 0, donGia = 0, thanhTien = 0;
      for (const t of rightNums) {
        const parts = t.str.trim().split(/\s+/);
        if (parts.length === 1) {
          const val = parseSmartNum(parts[0], 'vn');
          const ex = t.endX || t.x;
          if (ex <= 442) sl = val;
          else if (ex <= 515) donGia = val;
          else thanhTien = val;
        } else if (parts.length === 2) {
          const ex = t.endX || t.x;
          if (ex <= 515) { sl = parseSmartNum(parts[0], 'vn'); donGia = parseSmartNum(parts[1], 'vn'); }
          else { donGia = parseSmartNum(parts[0], 'vn'); thanhTien = parseSmartNum(parts[1], 'vn'); }
        } else if (parts.length >= 3) {
          sl = parseSmartNum(parts[parts.length - 3], 'vn');
          donGia = parseSmartNum(parts[parts.length - 2], 'vn');
          thanhTien = parseSmartNum(parts[parts.length - 1], 'vn');
        }
      }

      if (sl === 0 && donGia > 0 && thanhTien > 0) sl = Math.round(thanhTien / donGia);
      if (donGia === 0 && thanhTien === 0) continue;

      const base = thanhTien > 0 ? thanhTien : sl * donGia;
      const tongVat = Math.round(base * (1 - (state.chietKhau || 0) / 100) * (1 + (state.vat ?? 8) / 100) * 10) / 10;

      results.push({
        ngay: state.ngay,
        phieuXuat: state.phieuXuat || state.soHd,
        donHang: '',
        maSp,
        tenSp,
        bo,
        hoaVan,
        soLuong: sl,
        donGia,
        chietKhau: state.chietKhau || 0,
        tongVat,
        kho: 'HN',
        tinhDs: 'CÓ'
      });
    }
  }
  return results;
}

function parseNmPdfTokens(allPageTokens) {
  const results = [];
  const state = { ngay: '', soCt: '', phieuXuat: '', donHang: '', started: false };

  for (const tokens of allPageTokens) {
    const rows = groupTokensIntoRows(tokens, 3.0);
    for (const row of rows) {
      const rowText = row.tokens.map(t => t.str).join(' ');
      const nk = normKey(rowText);

      if (!state.started) {
        if (nk.includes('soct') || nk.includes('ngayct') || (nk.includes('mahang') && nk.includes('tenhang'))) {
          state.started = true;
          if (nk.includes('mahang')) continue;
        } else {
          continue;
        }
      }

      if (
        nk.includes('thongkephieugiaohang') || nk.includes('dailobinhduong') ||
        nk.includes('mahang') || nk.includes('mathang') ||
        nk.includes('ngayin:') || nk.includes('tongcong:') ||
        (nk.includes('slgiao') && nk.includes('tgban'))
      ) {
        continue;
      }

      if (nk.includes('soct') || nk.includes('ngayct')) {
        const dMatch = rowText.match(/(\d{2}\/\d{2}\/\d{4})/);
        if (dMatch) state.ngay = dMatch[1];

        state.donHang = '';
        const ctMatch = rowText.match(/\b([A-Z]{3,5}\d{2,4}\/[A-Z0-9]+)\b/i);
        if (ctMatch) {
          state.soCt = ctMatch[1].toUpperCase();
          state.phieuXuat = state.soCt;
        } else {
          const ctToks = row.tokens.filter(t => t.x >= 72 && t.x < 148).map(t => t.str).join('').trim();
          if (ctToks) { state.soCt = ctToks; state.phieuXuat = ctToks; }
        }

        const dhToks = row.tokens
          .filter(t => t.x >= 385 && t.x < 458 && !normKey(t.str).includes('donhang') && !normKey(t.str).includes('trigia'))
          .map(t => t.str.replace(/^:+/, '').trim())
          .join('');
        if (dhToks) {
          state.donHang = dhToks.toUpperCase();
        } else {
          const dhMatch = rowText.match(/(?:Đơn\s*hàng|Don\s*hang)\s*:\s*([A-Z0-9\/_-]+)/i);
          if (dhMatch && !/^tr[iị]/i.test(dhMatch[1])) {
            state.donHang = dhMatch[1].trim().toUpperCase();
          }
        }
        continue;
      }

      if (nk.includes('donhang:') && !nk.includes('trigia')) {
        const dhMatch = rowText.match(/(?:Đơn\s*hàng|Don\s*hang)\s*:\s*([A-Z0-9\/_-]+)/i);
        if (dhMatch) state.donHang = dhMatch[1].trim().toUpperCase();
        continue;
      }

      if (nk.includes('sopx')) {
        const pxMatch = rowText.match(/PX\s*:\s*([A-Z0-9\/_-]+(?:\s+1)?)/i);
        if (pxMatch) {
          state.phieuXuat = pxMatch[1].trim().replace(/\s+/g, '_');
        } else {
          const pxRaw = row.tokens
            .filter(t => t.x >= 380 && !normKey(t.str).includes('sopx'))
            .map(t => t.str)
            .join('')
            .replace(/^:+/, '')
            .trim();
          if (pxRaw) state.phieuXuat = pxRaw.replace(/\s+/g, '_');
        }
        continue;
      }

      const maTokens = row.tokens.filter(t => t.x >= 42 && t.x < 118);
      const tenTokens = row.tokens.filter(t => t.x >= 118 && t.x < 224);
      if (!maTokens.length) continue;

      let maSp = maTokens.map(t => t.str).join(' ').trim();
      let tenSp = tenTokens.map(t => t.str).join(' ').trim();

      const overflowMatch = maSp.match(/^([A-Z0-9\-'_]{4,22}?)(?:\s+|(?=[A-ZĐ][a-zà-ỹ]))(.+)$/);
      if (overflowMatch && /\d/.test(overflowMatch[1])) {
        maSp = overflowMatch[1].trim();
        tenSp = (overflowMatch[2].trim() + (tenSp ? ' ' + tenSp : '')).trim();
      }

      if (!/^[A-Z0-9\-'_]{4,24}$/i.test(maSp) || !/\d/.test(maSp) || !tenSp) continue;

      const usedSet = new Set([...maTokens, ...tenTokens]);
      const restTokens = row.tokens.filter(t => !usedSet.has(t) && t.x >= 220);

      const midTokens = restTokens.filter(t => (t.endX || t.x) < 395);
      const rawBo = midTokens.filter(t => t.cx >= 248 && t.cx < 304).map(t => t.str).join(' ');
      const rawHv = midTokens.filter(t => t.cx >= 304 && t.cx < 358).map(t => t.str).join(' ').trim();
      const cleaned = cleanBoAndHoaVan(tenSp, rawBo, rawHv);
      tenSp = cleaned.tenSp;
      const bo = cleaned.bo;
      const hoaVan = cleaned.hoaVan;

      const numTokens = restTokens.filter(t => (t.endX || t.x) >= 395);
      let sl = 0, chietKhau = 0, donGia = 0, tongVat = 0;
      for (const t of numTokens) {
        const parts = t.str.trim().split(/\s+/);
        if (parts.length === 1) {
          const val = parseSmartNum(parts[0], 'en');
          const ex = t.endX || t.x;
          if (ex <= 436) sl = val;
          else if (ex <= 474) chietKhau = val;
          else if (ex <= 520) donGia = val;
          else tongVat = val;
        } else if (parts.length === 4) {
          sl = parseSmartNum(parts[0], 'en');
          chietKhau = parseSmartNum(parts[1], 'en');
          donGia = parseSmartNum(parts[2], 'en');
          tongVat = parseSmartNum(parts[3], 'en');
        }
      }

      if (sl === 0 && tongVat === 0) continue;

      results.push({
        ngay: state.ngay,
        phieuXuat: state.phieuXuat || state.soCt,
        donHang: state.donHang || '',
        maSp,
        tenSp,
        bo,
        hoaVan,
        soLuong: sl,
        donGia,
        chietKhau: Math.round(chietKhau * 100) / 100,
        tongVat: Math.round(tongVat * 10) / 10,
        kho: 'NM',
        tinhDs: 'CÓ'
      });
    }
  }
  return results;
}

function parseFlexibleSlipTokens(allPageTokens) {
  const results = [];
  const fullText = allPageTokens.map(p => p.map(t => t.str).join(' ')).join('\n');
  const fullNorm = normKey(fullText);
  const kho = (
    fullNorm.includes('binhduong') || fullNorm.includes('cdlt') ||
    fullNorm.includes('pdlt') || fullNorm.includes('plnh') ||
    fullNorm.includes('plmg') || fullNorm.includes('phtk')
  ) ? 'NM' : 'HN';

  let globalNgay = '';
  const dm = fullText.match(/(\d{2}\/\d{2}\/\d{4})/);
  if (dm) {
    globalNgay = dm[1];
  } else {
    const vnDate = fullText.match(/Ngày\s*(\d{1,2})\s*tháng\s*(\d{1,2})\s*năm\s*(\d{4})/i);
    if (vnDate) globalNgay = `${vnDate[1].padStart(2, '0')}/${vnDate[2].padStart(2, '0')}/${vnDate[3]}`;
  }

  let globalPx = '';
  const pxPatterns = [
    /(?:Số\s*PX|Phiếu\s*xuất|Số\s*phiếu|Số\s*CT|Số\s*HĐ)\s*[:.]?\s*([A-Z0-9\/_-]{5,25})/i,
    /\b([A-Z]{2,4}\d{3,6}\/\d{4,6}[A-Z0-9_]*)\b/i,
    /\b(HN\d{6}\/\d+HD)\b/i
  ];
  for (const re of pxPatterns) {
    const m = fullText.match(re);
    if (m) { globalPx = m[1].trim(); break; }
  }

  let globalDonHang = '';
  if (kho === 'NM') {
    const dhM = fullText.match(/(?:Đơn\s*hàng|Don\s*hang|Số\s*ĐH)\s*[:.]?\s*([A-Z]{2,5}\d{2,6}\/[A-Z0-9_-]+)/i);
    if (dhM) globalDonHang = dhM[1].trim().toUpperCase();
  }

  let globalCk = 0, globalVat = 8;
  const ckM = fullText.match(/CK\s*:\s*([\d.,]+)\s*%/i);
  if (ckM) globalCk = parseSmartNum(ckM[1]);
  const vatM = fullText.match(/VAT\s*[:(]?\s*(\d{1,2})\s*%/i);
  if (vatM) globalVat = parseSmartNum(vatM[1]);

  let tableStarted = false;
  for (const tokens of allPageTokens) {
    const rows = groupTokensIntoRows(tokens, 3.2);
    for (const row of rows) {
      const nk = normKey(row.tokens.map(t => t.str).join(' '));
      if (!tableStarted) {
        if (nk.includes('mahang') || nk.includes('masanpham') || nk.includes('masp') || nk.includes('tenhang')) {
          tableStarted = true;
          continue;
        }
      }
      if (nk.includes('mahang') || nk.includes('masanpham') || nk.includes('tongcong') || nk.includes('thanhtien:')) continue;

      const codeIdx = row.tokens.findIndex(
        t => t.x >= 25 && t.x < 160 && /^[A-Z0-9\-]{5,22}$/i.test(t.str.replace(/\s+L\d$/i, '')) && /\d{3,}/.test(t.str)
      );
      if (codeIdx === -1) continue;

      const maSp = row.tokens[codeIdx].str.replace(/\s+L\d$/i, '').trim();
      const afterTokens = row.tokens.slice(codeIdx + 1);
      const numToks = [];
      const textToks = [];

      afterTokens.forEach(t => {
        if (/^[\d.,]+%?$/.test(t.str.replace(/\s+/g, '')) && /\d/.test(t.str)) {
          t.str.trim().split(/\s+/).forEach(part => numToks.push(parseSmartNum(part)));
        } else if (!/^(Cái|Bộ|Bô|Con|Chiếc|Hộp|L\d)$/i.test(t.str.trim())) {
          textToks.push(t.str.trim());
        }
      });

      if (!textToks.length || numToks.length < 2) continue;
      const cleaned = cleanBoAndHoaVan(textToks[0] || '', textToks[1] || '', textToks.slice(2).join(' '));
      const tenSp = cleaned.tenSp;
      const bo = cleaned.bo;
      const hoaVan = cleaned.hoaVan;

      let sl = 0, ck = globalCk, donGia = 0, tongVat = 0;
      if (numToks.length >= 4) {
        sl = numToks[0];
        if (numToks[1] <= 50 && numToks[2] > 1000) {
          ck = numToks[1]; donGia = numToks[2]; tongVat = numToks[numToks.length - 1];
        } else {
          donGia = numToks[1]; ck = numToks[2] <= 50 ? numToks[2] : globalCk;
          tongVat = Math.round(numToks[numToks.length - 1] * (1 - ck / 100) * (1 + globalVat / 100) * 10) / 10;
        }
      } else if (numToks.length === 3) {
        sl = numToks[0]; donGia = numToks[1];
        tongVat = Math.round(numToks[2] * (1 - ck / 100) * (1 + globalVat / 100) * 10) / 10;
      } else if (numToks.length === 2) {
        donGia = numToks[0]; sl = numToks[1] > 0 && donGia > 0 ? Math.round(numToks[1] / donGia) : 1;
        tongVat = Math.round(numToks[1] * (1 - ck / 100) * (1 + globalVat / 100) * 10) / 10;
      }

      if (sl <= 0 && tongVat <= 0) continue;

      results.push({
        ngay: globalNgay,
        phieuXuat: globalPx || 'PHIEU_MOI',
        donHang: kho === 'NM' ? globalDonHang : '',
        maSp,
        tenSp,
        bo,
        hoaVan,
        soLuong: sl,
        donGia,
        chietKhau: ck,
        tongVat,
        kho,
        tinhDs: 'CÓ'
      });
    }
  }
  return results;
}

function isGiaiTonCode(maSp) {
  return /^GT/i.test(String(maSp || '').replace(/^'+/, '').trim());
}

function reapplyAutoRuleOnPreview() {
  const autoExclude = document.getElementById('autoExcludeRule').checked;
  parsedPreviewRows.forEach(r => {
    if (r._manualOverride) return;
    const shouldExclude = Number(r.chietKhau) < 25 || /HEALTHY\s*COOK/i.test(r.bo) || isGiaiTonCode(r.maSp);
    r.tinhDs = (autoExclude && shouldExclude) ? 'KHÔNG' : 'CÓ';
  });
  renderPreviewTable();
}

function togglePreviewRowDs(idx) {
  if (!parsedPreviewRows[idx]) return;
  parsedPreviewRows[idx]._manualOverride = true;
  parsedPreviewRows[idx].tinhDs = parsedPreviewRows[idx].tinhDs === 'CÓ' ? 'KHÔNG' : 'CÓ';
  renderPreviewTable();
}

function renderPreviewTable() {
  const statusBox = document.getElementById('pdfParseStatus');
  const container = document.getElementById('previewContainer');
  const tbody = document.getElementById('previewTableBody');
  const saveBtn = document.getElementById('savePdfBtn');

  if (!parsedPreviewRows.length) {
    statusBox.classList.add('hidden');
    container.classList.add('hidden');
    saveBtn.disabled = true;
    return;
  }

  statusBox.classList.remove('hidden');
  container.classList.remove('hidden');
  saveBtn.disabled = false;

  const phieuAll = new Set();
  const phieuDup = new Set();
  let sumKpi = 0, sumExcl = 0, countHN = 0, countNM = 0;

  parsedPreviewRows.forEach(r => {
    const px = String(r.phieuXuat || '').trim().toUpperCase();
    if (px) {
      phieuAll.add(px);
      if (existingPhieuSet.has(px)) phieuDup.add(px);
    }
    if (r.kho === 'HN') countHN++;
    else countNM++;
    if (r.tinhDs === 'CÓ') sumKpi += Number(r.tongVat) || 0;
    else sumExcl += Number(r.tongVat) || 0;
  });

  document.getElementById('pdfSummaryStats').innerHTML =
    `Đã đọc: <strong>${fmtNum(parsedPreviewRows.length)} dòng</strong> (HN: <strong>${fmtNum(countHN)}</strong> • NM: <strong>${fmtNum(countNM)}</strong>) thuộc <strong>${fmtNum(phieuAll.size)} phiếu xuất</strong> • ` +
    `Trùng trên Sheet: <strong class="${phieuDup.size ? 'text-amber-700' : 'text-emerald-700'}">${fmtNum(phieuDup.size)} phiếu</strong> • ` +
    `DS tính KPI: <strong class="text-blue-800">${fmtVnd(sumKpi)}</strong>` +
    (sumExcl > 0 ? ` • Loại trừ: <strong class="text-amber-700">${fmtVnd(sumExcl)}</strong>` : '');

  const MAX_PREVIEW = 300;
  let html = parsedPreviewRows.slice(0, MAX_PREVIEW).map((r, idx) => {
    const isDup = existingPhieuSet.has(String(r.phieuXuat || '').trim().toUpperCase());
    const isCo = r.tinhDs === 'CÓ';
    const isGt = isGiaiTonCode(r.maSp);
    return `
      <tr class="hover:bg-slate-50 ${isCo ? '' : 'bg-amber-50/40 text-slate-500'}">
        <td class="py-2 px-2.5 text-slate-400">${idx + 1}</td>
        <td class="py-2 px-2.5">${escapeHtml(r.ngay)}</td>
        <td class="py-2 px-2.5 font-medium">${escapeHtml(r.phieuXuat)}</td>
        <td class="py-2 px-2.5 font-medium text-[#132d59] num-tabular">${escapeHtml(r.donHang || '-')}</td>
        <td class="py-2 px-2.5">
          ${isDup
            ? '<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">Đã có trên Sheet</span>'
            : '<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold">Phiếu mới</span>'}
        </td>
        <td class="py-2 px-2.5 font-bold ${r.kho === 'HN' ? 'text-sky-700' : 'text-[#132d59]'}">${escapeHtml(r.kho)}</td>
        <td class="py-2 px-2.5 font-semibold tracking-tight num-tabular ${isGt ? 'text-amber-700' : ''}" title="${isGt ? 'Hàng giải tồn (Mã GT)' : ''}">${escapeHtml(r.maSp)}</td>
        <td class="py-2 px-2.5">${escapeHtml(r.tenSp)}</td>
        <td class="py-2 px-2.5">${escapeHtml(r.bo)}</td>
        <td class="py-2 px-2.5">${escapeHtml(r.hoaVan)}</td>
        <td class="py-2 px-2.5 text-right font-medium">${fmtNum(r.soLuong)}</td>
        <td class="py-2 px-2.5 text-right">${fmtNum(r.donGia)}</td>
        <td class="py-2 px-2.5 text-right ${Number(r.chietKhau) < 25 ? 'text-amber-600 font-semibold' : ''}">${fmtNum(r.chietKhau, 2)}%</td>
        <td class="py-2 px-2.5 text-right font-semibold text-slate-900">${fmtNum(r.tongVat, 0)}</td>
        <td class="py-2 px-2.5 text-center">
          <button onclick="togglePreviewRowDs(${idx})" class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition ${
            isCo ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200' : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
          }">${isCo ? 'CÓ' : 'KHÔNG'}</button>
        </td>
      </tr>`;
  }).join('');

  if (parsedPreviewRows.length > MAX_PREVIEW) {
    html += `<tr class="bg-slate-50 text-slate-600 font-medium"><td colspan="15" class="py-2.5 px-3 text-center">... Đang ẩn bớt ${fmtNum(parsedPreviewRows.length - MAX_PREVIEW)} dòng để bảng mượt hơn (Khi bấm Lưu vẫn ghi đủ 100% ${fmtNum(parsedPreviewRows.length)} dòng).</td></tr>`;
  }
  tbody.innerHTML = html;
}

async function saveParsedRecordsToSheet() {
  if (!isAdmin) return openAdminModal();
  if (!parsedPreviewRows.length) return showToast('Chưa có dữ liệu PDF nào để lưu', 'error');
  const mode = document.getElementById('importModeSelect').value || 'skip';
  const cleanRows = parsedPreviewRows.map(r => ({
    ngay: r.ngay || '',
    phieuXuat: r.phieuXuat || '',
    donHang: r.donHang || '',
    maSp: r.maSp || '',
    tenSp: r.tenSp || '',
    bo: r.bo || '',
    hoaVan: r.hoaVan || '',
    soLuong: Number(r.soLuong) || 0,
    donGia: Number(r.donGia) || 0,
    chietKhau: Number(r.chietKhau) || 0,
    tongVat: Number(r.tongVat) || 0,
    kho: r.kho || 'HN',
    tinhDs: r.tinhDs === 'KHÔNG' ? 'KHÔNG' : 'CÓ',
    manualOverride: !!r._manualOverride
  }));

  showLoading(`Đang ghi ${fmtNum(cleanRows.length)} dòng vào Google Sheet chung...`, 'Đang cập nhật DATA_XUAT và TONG_HOP_2026');
  try {
    const res = await window.QrcSheetsSync.importPdfRecords(cleanRows, mode);
    hideLoading();
    clearPreviewData();
    closeUploadModal();
    if (res && res.data && Array.isArray(res.data.records)) {
      hydrateState(res.data);
    } else {
      await loadInitialData();
    }
    updateSyncStatusIndicator();

    const addedCount = res?.added ?? res?.addedRows;
    const skippedPhieu = res?.skippedPhieuCount ?? 0;
    const skippedRows = res?.skipped ?? 0;
    if (typeof addedCount === 'number') {
      const skipNote = skippedPhieu
        ? ` (bỏ qua ${fmtNum(skippedPhieu)} phiếu trùng / ${fmtNum(skippedRows)} dòng)`
        : (skippedRows ? ` (bỏ qua ${fmtNum(skippedRows)} dòng trùng)` : '');
      showToast(`Đã lưu ${fmtNum(addedCount)} dòng mới lên Google Sheet chung${skipNote}!`);
    } else {
      showToast('Đã lưu dữ liệu PDF và đồng bộ thành công!');
    }
  } catch (err) {
    hideLoading();
    updateSyncStatusIndicator();
    showToast(err.message || String(err), 'error');
    if (err && err.needsUpgrade) {
      closeUploadModal();
      openSheetConfigModal();
    }
  }
}

setTimeout(bootstrapApp, 0);
window.addEventListener('DOMContentLoaded', bootstrapApp);
window.addEventListener('load', bootstrapApp);
