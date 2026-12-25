(function () {
  "use strict";

  const cfg = window.QRC_CONFIG;
  let backendQrcReady = false;
  let backendNeedsUpgrade = false;

  // Pure-JS SHA-256 (hoạt động trên https://, http:// và file://)
  function sha256Hex(input) {
    const utf8 = unescape(encodeURIComponent(String(input || "")));
    const words = [];
    for (let i = 0; i < utf8.length; i++) {
      words[i >> 2] |= (utf8.charCodeAt(i) & 0xff) << (24 - (i % 4) * 8);
    }
    const bitLen = utf8.length * 8;
    words[bitLen >> 5] |= 0x80 << (24 - (bitLen % 32));
    words[(((bitLen + 64) >> 9) << 4) + 15] = bitLen;

    const H = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ];
    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    const w = new Array(64);
    const rr = (v, n) => (v >>> n) | (v << (32 - n));

    for (let i = 0; i < words.length; i += 16) {
      let [a, b, c, d, e, f, g, h] = H;
      for (let j = 0; j < 64; j++) {
        if (j < 16) {
          w[j] = words[i + j] || 0;
        } else {
          const s0 = rr(w[j - 15], 7) ^ rr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
          const s1 = rr(w[j - 2], 17) ^ rr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
          w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
        }
        const S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[j] + w[j]) | 0;
        const S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0;
        d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
  }

  function cleanUrlCandidate(raw) {
    const u = String(raw || "").trim();
    if (!u) return "";
    if (Array.isArray(cfg.LEGACY_APPS_SCRIPT_URLS) && cfg.LEGACY_APPS_SCRIPT_URLS.includes(u)) {
      return "";
    }
    return u;
  }

  function getAppsScriptUrl() {
    try {
      const own = cleanUrlCandidate(localStorage.getItem(cfg.STORAGE_KEYS.APPS_SCRIPT_URL));
      if (own) return own;
      const shared = cleanUrlCandidate(localStorage.getItem(cfg.STORAGE_KEYS.SHARED_APPS_SCRIPT_URL));
      if (shared) return shared;
    } catch {
      // ignore
    }
    return String(cfg.DEFAULT_APPS_SCRIPT_URL || "").trim();
  }

  function setAppsScriptUrl(url) {
    const clean = String(url || "").trim();
    try {
      if (clean) {
        localStorage.setItem(cfg.STORAGE_KEYS.APPS_SCRIPT_URL, clean);
        localStorage.setItem(cfg.STORAGE_KEYS.SHARED_APPS_SCRIPT_URL, clean);
      } else {
        localStorage.removeItem(cfg.STORAGE_KEYS.APPS_SCRIPT_URL);
      }
    } catch {
      // ignore
    }
  }

  function getSpreadsheetUrl() {
    try {
      const saved = (localStorage.getItem(cfg.STORAGE_KEYS.SPREADSHEET_URL) || "").trim();
      if (saved) return saved;
    } catch {
      // ignore
    }
    return String(cfg.SPREADSHEET_URL || "").trim();
  }

  function setSpreadsheetUrl(url) {
    const clean = String(url || "").trim();
    if (!clean) return;
    try {
      localStorage.setItem(cfg.STORAGE_KEYS.SPREADSHEET_URL, clean);
    } catch {
      // ignore
    }
  }

  function getAdminSession() {
    try {
      const raw = localStorage.getItem(cfg.STORAGE_KEYS.ADMIN_SESSION_KEY);
      if (raw) return JSON.parse(raw);
      const sessRaw = sessionStorage.getItem(cfg.STORAGE_KEYS.ADMIN_SESSION_KEY);
      if (sessRaw) return JSON.parse(sessRaw);
      const legacyPwd = (localStorage.getItem(cfg.STORAGE_KEYS.LEGACY_ADMIN_KEY) || "").trim();
      if (legacyPwd) {
        return { mode: "legacy", password: legacyPwd, verified: true };
      }
    } catch {
      // ignore
    }
    return null;
  }

  function setAdminSession(obj, remember = true) {
    try {
      if (obj) {
        const serialized = JSON.stringify(obj);
        sessionStorage.setItem(cfg.STORAGE_KEYS.ADMIN_SESSION_KEY, serialized);
        if (remember) {
          localStorage.setItem(cfg.STORAGE_KEYS.ADMIN_SESSION_KEY, serialized);
          if (obj.password) localStorage.setItem(cfg.STORAGE_KEYS.LEGACY_ADMIN_KEY, obj.password);
        } else {
          localStorage.removeItem(cfg.STORAGE_KEYS.ADMIN_SESSION_KEY);
          localStorage.removeItem(cfg.STORAGE_KEYS.LEGACY_ADMIN_KEY);
        }
      } else {
        localStorage.removeItem(cfg.STORAGE_KEYS.ADMIN_SESSION_KEY);
        sessionStorage.removeItem(cfg.STORAGE_KEYS.ADMIN_SESSION_KEY);
        localStorage.removeItem(cfg.STORAGE_KEYS.LEGACY_ADMIN_KEY);
      }
    } catch {
      // ignore
    }
  }

  function isAdminLoggedIn() {
    const sess = getAdminSession();
    return Boolean(sess && (sess.verified || sess.password));
  }

  function getAdminPassword() {
    const sess = getAdminSession();
    return sess && sess.password ? String(sess.password) : "";
  }

  function adminLogout() {
    setAdminSession(null, true);
  }

  function openDb() {
    return new Promise((resolve) => {
      if (!window.indexedDB) return resolve(null);
      const req = indexedDB.open(cfg.IDB.NAME, cfg.IDB.VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(cfg.IDB.STORE)) {
          db.createObjectStore(cfg.IDB.STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
  }

  async function readLocalSnapshot() {
    try {
      const db = await openDb();
      if (db) {
        const snap = await new Promise((resolve) => {
          const tx = db.transaction(cfg.IDB.STORE, "readonly");
          const req = tx.objectStore(cfg.IDB.STORE).get(cfg.IDB.KEY);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        });
        if (snap && Array.isArray(snap.records) && snap.records.length) {
          return snap;
        }
      }
    } catch {
      // ignore
    }
    try {
      const raw = localStorage.getItem(cfg.STORAGE_KEYS.SALES_LOCAL_CACHE);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.records) && parsed.records.length) return parsed;
      }
    } catch {
      // ignore
    }
    if (window.QRC_SEED_DATA && Array.isArray(window.QRC_SEED_DATA.records)) {
      return {
        source: "seed",
        sheetName: window.QRC_SEED_DATA.sheetName || "Minh Long - Du Lieu Bao Gia",
        records: window.QRC_SEED_DATA.records,
        targets: window.QRC_SEED_DATA.targets || cfg.DEFAULT_TARGETS
      };
    }
    return null;
  }

  async function writeLocalSnapshot(snapshot) {
    if (!snapshot || !Array.isArray(snapshot.records)) return;
    const payload = {
      sheetName: snapshot.sheetName || "Minh Long - Du Lieu Bao Gia",
      records: snapshot.records,
      targets: Array.isArray(snapshot.targets) && snapshot.targets.length ? snapshot.targets : cfg.DEFAULT_TARGETS,
      updatedAt: new Date().toISOString()
    };
    try {
      const db = await openDb();
      if (db) {
        await new Promise((resolve) => {
          const tx = db.transaction(cfg.IDB.STORE, "readwrite");
          tx.objectStore(cfg.IDB.STORE).put(payload, cfg.IDB.KEY);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        });
      }
    } catch {
      // ignore
    }
    try {
      localStorage.setItem(cfg.STORAGE_KEYS.SALES_LOCAL_CACHE, JSON.stringify(payload));
    } catch {
      // ignore quota limits
    }
  }

  async function fetchGetRaw(url, params) {
    const target = new URL(url);
    Object.entries(params || {}).forEach(([k, v]) => target.searchParams.set(k, v));
    const res = await fetch(target.toString(), { method: "GET", redirect: "follow" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  }

  async function fetchPostRaw(url, payload) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      redirect: "follow"
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  }

  async function pullRemoteData(customUrl) {
    const url = (customUrl || getAppsScriptUrl()).trim();
    if (!url) throw new Error("Chưa cấu hình URL Google Apps Script");
    const data = await fetchGetRaw(url, { action: "qrcBootstrap" });
    if (!data || !data.ok) {
      throw new Error((data && data.error) || "Apps Script trả về lỗi");
    }
    // Trường hợp Web App trên Google Sheet chưa cập nhật bản triển khai mới (rơi vào nhánh bootstrap mặc định)
    if (!data.qrcReady || !Array.isArray(data.records)) {
      backendQrcReady = false;
      backendNeedsUpgrade = true;
      return {
        ok: true,
        qrcReady: false,
        needsUpgrade: true,
        spreadsheetName: data.spreadsheetName || "Minh Long - Du Lieu Bao Gia"
      };
    }
    backendQrcReady = true;
    backendNeedsUpgrade = false;
    const snap = {
      sheetName: data.spreadsheetName || "Minh Long - Du Lieu Bao Gia",
      records: data.records,
      targets: Array.isArray(data.targets) && data.targets.length ? data.targets : cfg.DEFAULT_TARGETS
    };
    await writeLocalSnapshot(snap);
    return {
      ok: true,
      qrcReady: true,
      needsUpgrade: false,
      ...snap
    };
  }

  async function pingConnection(customUrl) {
    const url = (customUrl || getAppsScriptUrl()).trim();
    if (!url) throw new Error("Chưa nhập URL Google Apps Script");
    const data = await fetchGetRaw(url, { action: "qrcPing" });
    if (!data || !data.ok) {
      throw new Error((data && data.error) || "Không kết nối được Apps Script");
    }
    if (data.qrcReady) {
      backendQrcReady = true;
      backendNeedsUpgrade = false;
      return {
        ok: true,
        qrcReady: true,
        spreadsheetName: data.spreadsheetName,
        recordCount: data.recordCount || 0
      };
    }
    backendQrcReady = false;
    backendNeedsUpgrade = true;
    return {
      ok: true,
      qrcReady: false,
      needsUpgrade: true,
      spreadsheetName: data.spreadsheetName || "Minh Long - Du Lieu Bao Gia"
    };
  }

  async function verifyAdmin(password, remember = true) {
    const pwd = String(password || "").trim();
    if (!pwd) throw new Error("Vui lòng nhập mật khẩu Admin!");
    const pwdHash = sha256Hex(pwd);
    const url = getAppsScriptUrl();

    if (url) {
      try {
        const data = await fetchPostRaw(url, { action: "qrcAdminVerify", password: pwd });
        if (data && data.ok) {
          backendQrcReady = true;
          backendNeedsUpgrade = false;
          if (data.sheetUrl) setSpreadsheetUrl(data.sheetUrl);
          setAdminSession({ mode: "remote", password: pwd, verified: true }, remember);
          try {
            localStorage.setItem(cfg.STORAGE_KEYS.ADMIN_HASH_LOCAL, pwdHash);
          } catch {}
          return { ok: true, sheetUrl: data.sheetUrl || getSpreadsheetUrl(), qrcReady: true };
        }
        if (data && data.unauthorized) {
          return { ok: false, error: data.error || "Mật khẩu Admin không chính xác!" };
        }
        // Bản triển khai cũ trên Sheet chung chưa có action qrcAdminVerify -> gọi adminLogin có sẵn
        if (data && String(data.error || "").includes("Hành động không hợp lệ")) {
          backendQrcReady = false;
          backendNeedsUpgrade = true;
          const fallback = await fetchPostRaw(url, { action: "adminLogin", password: pwd });
          if (fallback && fallback.ok) {
            setAdminSession({ mode: "remote", password: pwd, verified: true }, remember);
            try {
              localStorage.setItem(cfg.STORAGE_KEYS.ADMIN_HASH_LOCAL, pwdHash);
            } catch {}
            return { ok: true, sheetUrl: getSpreadsheetUrl(), qrcReady: false, needsUpgrade: true };
          }
          return { ok: false, error: (fallback && fallback.error) || "Mật khẩu Admin không chính xác!" };
        }
      } catch {
        // Mất mạng tạm thời -> kiểm tra SHA-256 cục bộ
      }
    }

    const expectedHash = (localStorage.getItem(cfg.STORAGE_KEYS.ADMIN_HASH_LOCAL) || cfg.DEFAULT_ADMIN_HASH).trim();
    if (pwdHash === expectedHash) {
      setAdminSession({ mode: "local", password: pwd, verified: true }, remember);
      return { ok: true, sheetUrl: getSpreadsheetUrl(), mode: "local" };
    }
    return { ok: false, error: "Mật khẩu Admin không chính xác!" };
  }

  async function importPdfRecords(rows, mode) {
    const pwd = getAdminPassword();
    if (!pwd) throw new Error("Phiên Admin đã hết hạn. Vui lòng đăng nhập lại.");
    const url = getAppsScriptUrl();
    const res = await fetchPostRaw(url, {
      action: "qrcImportPdf",
      rows,
      mode: mode || "skip",
      password: pwd
    });
    if (!res || !res.ok) {
      const msg = (res && res.error) || "Lỗi ghi Google Sheet";
      if (msg.includes("Hành động không hợp lệ")) {
        backendNeedsUpgrade = true;
        const err = new Error("Cần cập nhật mã Code.gs mới cho Web App trên Google Sheet chung trước khi ghi PDF.");
        err.needsUpgrade = true;
        throw err;
      }
      throw new Error(msg);
    }
    if (res.data && Array.isArray(res.data.records)) {
      await writeLocalSnapshot({
        sheetName: res.data.sheetName || "Minh Long - Du Lieu Bao Gia",
        records: res.data.records,
        targets: res.data.targets
      });
    }
    return res;
  }

  async function toggleTinhDoanhSo(rowIndex, newVal) {
    const pwd = getAdminPassword();
    if (!pwd) throw new Error("Phiên Admin đã hết hạn. Vui lòng đăng nhập lại.");
    const url = getAppsScriptUrl();
    const res = await fetchPostRaw(url, {
      action: "qrcToggleTinhDs",
      rowIndex,
      newVal,
      password: pwd
    });
    if (!res || !res.ok) {
      const msg = (res && res.error) || "Lỗi cập nhật dòng trên Sheet";
      if (msg.includes("Hành động không hợp lệ")) {
        backendNeedsUpgrade = true;
        const err = new Error("Cần cập nhật mã Code.gs mới cho Web App trên Google Sheet chung để lưu thay đổi.");
        err.needsUpgrade = true;
        throw err;
      }
      throw new Error(msg);
    }
    return res;
  }

  async function syncSummaryManual() {
    const pwd = getAdminPassword();
    if (!pwd) throw new Error("Phiên Admin đã hết hạn. Vui lòng đăng nhập lại.");
    const url = getAppsScriptUrl();
    const res = await fetchPostRaw(url, {
      action: "qrcSyncSummary",
      password: pwd
    });
    if (!res || !res.ok) {
      const msg = (res && res.error) || "Lỗi đồng bộ TONG_HOP_2026";
      if (msg.includes("Hành động không hợp lệ")) {
        backendNeedsUpgrade = true;
        const err = new Error("Cần cập nhật mã Code.gs mới cho Web App trên Google Sheet chung để đồng bộ.");
        err.needsUpgrade = true;
        throw err;
      }
      throw new Error(msg);
    }
    if (Array.isArray(res.records)) {
      await writeLocalSnapshot({
        sheetName: res.spreadsheetName || "Minh Long - Du Lieu Bao Gia",
        records: res.records,
        targets: res.targets
      });
    }
    return res;
  }

  window.QrcSheetsSync = {
    getAppsScriptUrl,
    setAppsScriptUrl,
    getSpreadsheetUrl,
    setSpreadsheetUrl,
    isAdminLoggedIn,
    getAdminPassword,
    adminLogout,
    verifyAdmin,
    readLocalSnapshot,
    writeLocalSnapshot,
    pullRemoteData,
    pingConnection,
    importPdfRecords,
    toggleTinhDoanhSo,
    syncSummaryManual,
    isBackendReady: () => backendQrcReady,
    needsBackendUpgrade: () => backendNeedsUpgrade
  };
})();
