(function () {
  const cfg = window.APP_CONFIG;

  function readStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeStorage(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // Ignore storage quota errors
    }
  }

  function removeStorage(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }

  function foldVi(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function isRestrictedQuote(q) {
    if (!q) return false;
    const p = q.payload || {};
    const fields = [q.tenNvkd, p.tenNvkd, q.tenKhachHang, p.tenKhachHang, q.nguoiLienHe, p.nguoiLienHe];
    return fields.some((val) => foldVi(val).includes("nguyen duc anh"));
  }

  function filterPublicQuotes(quotes) {
    return (Array.isArray(quotes) ? quotes : []).filter((q) => !isRestrictedQuote(q));
  }

  // Pure-JS SHA-256 (works on http://, https://, and file:// without WebCrypto restriction)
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

  function getAdminSession() {
    try {
      const raw = localStorage.getItem(cfg.STORAGE_KEYS.ADMIN_SESSION_KEY);
      if (raw) return JSON.parse(raw);
      const legacy = sessionStorage.getItem(cfg.STORAGE_KEYS.ADMIN_SESSION_KEY);
      if (legacy) {
        localStorage.setItem(cfg.STORAGE_KEYS.ADMIN_SESSION_KEY, legacy);
        return JSON.parse(legacy);
      }
      return null;
    } catch {
      return null;
    }
  }

  function setAdminSession(obj) {
    try {
      if (obj) {
        const serialized = JSON.stringify(obj);
        localStorage.setItem(cfg.STORAGE_KEYS.ADMIN_SESSION_KEY, serialized);
        sessionStorage.setItem(cfg.STORAGE_KEYS.ADMIN_SESSION_KEY, serialized);
      } else {
        localStorage.removeItem(cfg.STORAGE_KEYS.ADMIN_SESSION_KEY);
        sessionStorage.removeItem(cfg.STORAGE_KEYS.ADMIN_SESSION_KEY);
      }
    } catch {
      // ignore
    }
  }

  function isAdminLoggedIn() {
    const sess = getAdminSession();
    return Boolean(sess && (sess.verified || sess.password));
  }

  function getAdminSessionPassword() {
    const sess = getAdminSession();
    return sess && sess.password ? sess.password : "";
  }

  function adminLogout() {
    setAdminSession(null);
  }

  function getAppsScriptUrl() {
    const saved = (localStorage.getItem(cfg.STORAGE_KEYS.APPS_SCRIPT_URL) || "").trim();
    if (saved && Array.isArray(cfg.LEGACY_APPS_SCRIPT_URLS) && cfg.LEGACY_APPS_SCRIPT_URLS.includes(saved)) {
      removeStorage(cfg.STORAGE_KEYS.APPS_SCRIPT_URL);
      return (cfg.DEFAULT_APPS_SCRIPT_URL || "").trim();
    }
    return (saved || cfg.DEFAULT_APPS_SCRIPT_URL || "").trim();
  }

  function setAppsScriptUrl(url) {
    localStorage.setItem(cfg.STORAGE_KEYS.APPS_SCRIPT_URL, (url || "").trim());
  }

  async function loadFallbackProducts() {
    if (Array.isArray(window.FALLBACK_PRODUCTS) && window.FALLBACK_PRODUCTS.length) {
      return window.FALLBACK_PRODUCTS;
    }
    const res = await fetch("./data/products.json", { cache: "no-cache" });
    if (!res.ok) throw new Error("Không tải được data/products.json");
    return await res.json();
  }

  async function fetchAppsScriptOnce(url, params) {
    const target = new URL(url);
    Object.entries(params || {}).forEach(([k, v]) => target.searchParams.set(k, v));
    const res = await fetch(target.toString(), { method: "GET", redirect: "follow" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data.ok) {
      const err = new Error(data.error || "Apps Script trả về lỗi");
      err.unauthorized = Boolean(data.unauthorized);
      throw err;
    }
    return data;
  }

  async function fetchAppsScript(url, params) {
    try {
      return await fetchAppsScriptOnce(url, params);
    } catch (err) {
      const backup = (cfg.BACKUP_APPS_SCRIPT_URL || "").trim();
      if (backup && backup !== url && url === (cfg.DEFAULT_APPS_SCRIPT_URL || "").trim()) {
        return await fetchAppsScriptOnce(backup, params);
      }
      throw err;
    }
  }

  async function postAppsScriptOnce(url, payload) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      redirect: "follow"
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data.ok) {
      const err = new Error(data.error || "Apps Script trả về lỗi");
      err.unauthorized = Boolean(data.unauthorized);
      throw err;
    }
    return data;
  }

  async function postAppsScript(url, payload) {
    try {
      return await postAppsScriptOnce(url, payload);
    } catch (err) {
      const backup = (cfg.BACKUP_APPS_SCRIPT_URL || "").trim();
      if (backup && backup !== url && url === (cfg.DEFAULT_APPS_SCRIPT_URL || "").trim()) {
        return await postAppsScriptOnce(backup, payload);
      }
      throw err;
    }
  }

  function normalizeCustomerKey(str) {
    return foldVi(str).replace(/[^a-z0-9]/g, "");
  }

  function mergeNonEmptyField(incoming, existing) {
    const val = incoming != null ? String(incoming).trim() : "";
    return val || String(existing != null ? existing : "").trim();
  }

  function mergeCustomersIntoLocalCache(list) {
    const storageKey = (cfg.STORAGE_KEYS && cfg.STORAGE_KEYS.CUSTOMER_PROFILES_LOCAL) || "ml_customer_profiles_v1";
    const map = readStorage(storageKey, {}) || {};
    (Array.isArray(list) ? list : []).forEach((item) => {
      if (!item || typeof item !== "object") return;
      const companyName = String(item.companyName || item.quoteName || "").trim();
      const quoteName = String(item.quoteName || item.companyName || "").trim();
      if (!companyName && !quoteName) return;
      const k1 = normalizeCustomerKey(companyName);
      const k2 = normalizeCustomerKey(quoteName);
      const prev = (k1 && map[k1]) || (k2 && map[k2]) || {};
      const merged = {
        id: mergeNonEmptyField(item.id, prev.id),
        companyName: mergeNonEmptyField(companyName, prev.companyName),
        quoteName: mergeNonEmptyField(quoteName, prev.quoteName),
        mst: mergeNonEmptyField(item.mst, prev.mst),
        address: mergeNonEmptyField(item.address, prev.address),
        phone: mergeNonEmptyField(item.phone, prev.phone),
        rep: mergeNonEmptyField(item.rep, prev.rep),
        position: mergeNonEmptyField(item.position, prev.position),
        authDoc: item.authDoc != null ? String(item.authDoc).trim() : String(prev.authDoc || "").trim(),
        bank: mergeNonEmptyField(item.bank, prev.bank),
        contactName: mergeNonEmptyField(item.contactName, prev.contactName),
        contactPhone: mergeNonEmptyField(item.contactPhone, prev.contactPhone),
        deliveryAddress: mergeNonEmptyField(item.deliveryAddress, prev.deliveryAddress),
        nvkd: mergeNonEmptyField(item.nvkd, prev.nvkd),
        lastQuoteNo: mergeNonEmptyField(item.lastQuoteNo, prev.lastQuoteNo),
        updatedAt: item.updatedAt || prev.updatedAt || new Date().toISOString()
      };
      if (k1) map[k1] = merged;
      if (k2) map[k2] = merged;
    });
    writeStorage(storageKey, map);
    return map;
  }

  function buildCustomerRecordFromQuote(quoteObj) {
    if (!quoteObj || typeof quoteObj !== "object") return null;
    const legal = quoteObj.customerLegal && typeof quoteObj.customerLegal === "object" ? quoteObj.customerLegal : {};
    const quoteName = String(quoteObj.tenKhachHang || "").trim();
    const companyName = String(legal.companyName || quoteName || "").trim();
    if (!companyName && !quoteName) return null;
    return {
      id: legal.id || "",
      companyName,
      quoteName: quoteName || companyName,
      mst: legal.mst || "",
      address: legal.address || "",
      phone: legal.phone || "",
      rep: legal.rep || "",
      position: legal.position || "",
      authDoc: legal.authDoc || "",
      bank: legal.bank || "",
      contactName: String(quoteObj.nguoiLienHe || "").trim(),
      contactPhone: String(quoteObj.telKh || "").trim(),
      deliveryAddress: String(quoteObj.diaChi || "").trim(),
      nvkd: String(quoteObj.tenNvkd || "").trim(),
      lastQuoteNo: String(quoteObj.soBg || "").trim(),
      updatedAt: new Date().toISOString()
    };
  }

  async function fetchCustomers() {
    const scriptUrl = getAppsScriptUrl();
    if (scriptUrl) {
      try {
        const res = await fetchAppsScript(scriptUrl, { action: "customers" });
        if (Array.isArray(res.customers)) {
          mergeCustomersIntoLocalCache(res.customers);
          return res.customers;
        }
      } catch {
        // Ignore if remote Apps Script has not published the new version yet
      }
    }
    return [];
  }

  async function saveCustomer(customerObj) {
    if (!customerObj || typeof customerObj !== "object") {
      return { synced: false, error: "Thiếu dữ liệu khách hàng" };
    }
    mergeCustomersIntoLocalCache([customerObj]);
    const scriptUrl = getAppsScriptUrl();
    if (!scriptUrl) {
      return { synced: false, customer: customerObj };
    }
    try {
      const res = await postAppsScript(scriptUrl, { action: "saveCustomer", customer: customerObj });
      if (Array.isArray(res.customers)) {
        mergeCustomersIntoLocalCache(res.customers);
      } else if (res.customer) {
        mergeCustomersIntoLocalCache([res.customer]);
      }
      return {
        synced: true,
        customer: res.customer || customerObj,
        customers: Array.isArray(res.customers) ? res.customers : null
      };
    } catch (err) {
      return {
        synced: false,
        error: err && err.message ? err.message : String(err),
        customer: customerObj
      };
    }
  }

  async function bootstrap() {
    const scriptUrl = getAppsScriptUrl();
    const cachedSettings = Object.assign(
      {},
      cfg.DEFAULT_SETTINGS,
      readStorage(cfg.STORAGE_KEYS.SETTINGS_CACHE, {})
    );

    if (scriptUrl) {
      try {
        const remote = await fetchAppsScript(scriptUrl, { action: "bootstrap" });
        const products = Array.isArray(remote.products) && remote.products.length
          ? remote.products
          : await loadFallbackProducts();
        const settings = Object.assign({}, cfg.DEFAULT_SETTINGS, remote.settings || {});
        delete settings.admin_password;

        writeStorage(cfg.STORAGE_KEYS.SETTINGS_CACHE, settings);

        let quotes = [];
        if (Array.isArray(remote.quotes)) {
          quotes = filterPublicQuotes(remote.quotes);
          writeStorage(cfg.STORAGE_KEYS.QUOTES_CACHE, quotes);
        } else {
          quotes = await fetchPublicQuotes();
        }

        if (Array.isArray(remote.customers)) {
          mergeCustomersIntoLocalCache(remote.customers);
        }

        return {
          mode: "google-sheets",
          products,
          settings,
          quotes,
          customers: Array.isArray(remote.customers) ? remote.customers : [],
          message: `Đã đồng bộ Google Sheets (${products.length.toLocaleString("en-US")} sản phẩm)`
        };
      } catch (err) {
        const products = await loadFallbackProducts();
        return {
          mode: "offline-fallback",
          error: err.message,
          products,
          settings: cachedSettings,
          quotes: filterPublicQuotes(readStorage(cfg.STORAGE_KEYS.QUOTES_CACHE, [])),
          message: `Lỗi kết nối Apps Script (${err.message}). Đang dùng dữ liệu dự phòng.`
        };
      }
    }

    const products = await loadFallbackProducts();
    return {
      mode: "local",
      products,
      settings: cachedSettings,
      quotes: filterPublicQuotes(readStorage(cfg.STORAGE_KEYS.QUOTES_CACHE, [])),
      message: `Chế độ cục bộ (${products.length.toLocaleString("en-US")} sản phẩm)`
    };
  }

  async function testConnection(url) {
    const clean = (url || "").trim();
    if (!clean) throw new Error("Vui lòng nhập URL Web App của Google Apps Script");
    return await fetchAppsScript(clean, { action: "ping" });
  }

  async function adminLogin(password) {
    const pwd = String(password || "");
    if (!pwd) throw new Error("Vui lòng nhập mật khẩu Admin");

    const scriptUrl = getAppsScriptUrl();
    if (scriptUrl) {
      const res = await postAppsScript(scriptUrl, { action: "adminLogin", password: pwd });
      setAdminSession({ mode: "remote", password: pwd, verified: true });
      return { ok: true, quotes: Array.isArray(res.quotes) ? res.quotes : [] };
    }

    const expectedHash = localStorage.getItem(cfg.STORAGE_KEYS.ADMIN_HASH_LOCAL) || cfg.DEFAULT_ADMIN_HASH;
    if (sha256Hex(pwd) !== expectedHash) {
      throw new Error("Mật khẩu Admin không đúng");
    }
    setAdminSession({ mode: "local", verified: true });
    return { ok: true, quotes: readStorage(cfg.STORAGE_KEYS.QUOTES_CACHE, []) };
  }

  async function fetchPublicQuotes() {
    const scriptUrl = getAppsScriptUrl();
    if (scriptUrl) {
      try {
        const res = await fetchAppsScript(scriptUrl, { action: "quotes" });
        if (Array.isArray(res.quotes)) {
          const clean = filterPublicQuotes(res.quotes);
          writeStorage(cfg.STORAGE_KEYS.QUOTES_CACHE, clean);
          return clean;
        }
      } catch {
        // Fallback to local cache if remote Apps Script has not been redeployed yet
      }
    }
    return filterPublicQuotes(readStorage(cfg.STORAGE_KEYS.QUOTES_CACHE, []));
  }

  async function fetchAdminQuotes() {
    const sess = getAdminSession();
    if (!sess) throw new Error("Chưa đăng nhập Admin");

    const scriptUrl = getAppsScriptUrl();
    if (scriptUrl) {
      if (!sess.password) {
        adminLogout();
        throw new Error("Phiên Admin hết hạn, vui lòng đăng nhập lại");
      }
      const res = await postAppsScript(scriptUrl, { action: "getQuotes", password: sess.password });
      return Array.isArray(res.quotes) ? res.quotes : [];
    }
    return readStorage(cfg.STORAGE_KEYS.QUOTES_CACHE, []);
  }

  function normalizeQuotePayload(q) {
    if (!q || typeof q !== "object") return "";
    const copy = JSON.parse(JSON.stringify(q));
    delete copy.id;
    delete copy.updatedAt;
    return JSON.stringify(copy);
  }

  function mintId() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
    return "bg_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
  }

  async function saveQuote(quoteObj) {
    const custFromQuote = buildCustomerRecordFromQuote(quoteObj);
    if (custFromQuote) {
      mergeCustomersIntoLocalCache([custFromQuote]);
    }
    const localQuotes = readStorage(cfg.STORAGE_KEYS.QUOTES_CACHE, []);
    const existingIdx = localQuotes.findIndex((q) => q.id === quoteObj.id);
    let createdNew = false;

    if (existingIdx >= 0) {
      const oldPayload = localQuotes[existingIdx].payload || localQuotes[existingIdx];
      const unchanged = normalizeQuotePayload(oldPayload) === normalizeQuotePayload(quoteObj);
      if (!unchanged) {
        // Không bao giờ ghi đè bản cũ khi đã chỉnh sửa: cấp ID mới để lưu thành bản mới
        quoteObj.id = mintId();
        createdNew = true;
      }
    }

    const nowIso = new Date().toISOString();
    const buildRecord = (idVal) => ({
      id: idVal,
      soBg: quoteObj.soBg,
      ngayBg: quoteObj.ngayBg,
      tenKhachHang: quoteObj.tenKhachHang,
      nguoiLienHe: quoteObj.nguoiLienHe,
      diaChi: quoteObj.diaChi,
      telKh: quoteObj.telKh,
      tenNvkd: quoteObj.tenNvkd,
      telNvkd: quoteObj.telNvkd,
      emailNvkd: quoteObj.emailNvkd,
      chietKhauMacDinh: quoteObj.chietKhauMacDinh,
      vatPercent: quoteObj.vatPercent,
      tongSl: quoteObj.tongSl,
      tongTruocVat: quoteObj.tongTruocVat,
      tienVat: quoteObj.tienVat,
      tongThanhToan: quoteObj.tongThanhToan,
      payload: JSON.parse(JSON.stringify(quoteObj)),
      updatedAt: nowIso
    });

    const scriptUrl = getAppsScriptUrl();
    if (scriptUrl) {
      const remoteRes = await postAppsScript(scriptUrl, { action: "saveQuote", quote: quoteObj });
      if (remoteRes && remoteRes.id && remoteRes.id !== quoteObj.id) {
        quoteObj.id = remoteRes.id;
        createdNew = true;
      } else if (remoteRes && remoteRes.createdNew) {
        createdNew = true;
      }
      const rec = buildRecord(quoteObj.id);
      const afterIdx = localQuotes.findIndex((q) => q.id === rec.id);
      if (afterIdx < 0) {
        localQuotes.unshift(rec);
        writeStorage(cfg.STORAGE_KEYS.QUOTES_CACHE, localQuotes);
      }
      if (isAdminLoggedIn()) {
        const quotes = await fetchAdminQuotes();
        return { synced: true, quotes, id: quoteObj.id, createdNew };
      }
      const quotes = await fetchPublicQuotes();
      return { synced: true, quotes, id: quoteObj.id, createdNew };
    }

    const rec = buildRecord(quoteObj.id);
    const idx = localQuotes.findIndex((q) => q.id === rec.id);
    if (idx < 0) {
      localQuotes.unshift(rec);
      writeStorage(cfg.STORAGE_KEYS.QUOTES_CACHE, localQuotes);
    }
    return {
      synced: false,
      quotes: isAdminLoggedIn() ? localQuotes : filterPublicQuotes(localQuotes),
      id: quoteObj.id,
      createdNew
    };
  }

  async function deleteQuote(id) {
    if (!isAdminLoggedIn()) {
      throw new Error("Chỉ Admin mới có quyền xóa báo giá");
    }
    const scriptUrl = getAppsScriptUrl();
    if (scriptUrl) {
      await postAppsScript(scriptUrl, {
        action: "deleteQuote",
        id,
        password: getAdminSessionPassword()
      });
      const updatedLocal = readStorage(cfg.STORAGE_KEYS.QUOTES_CACHE, []).filter((q) => q.id !== id);
      writeStorage(cfg.STORAGE_KEYS.QUOTES_CACHE, updatedLocal);
      const quotes = await fetchAdminQuotes();
      return { synced: true, quotes };
    }

    const quotes = readStorage(cfg.STORAGE_KEYS.QUOTES_CACHE, []).filter((q) => q.id !== id);
    writeStorage(cfg.STORAGE_KEYS.QUOTES_CACHE, quotes);
    return { synced: false, quotes };
  }

  async function changeAdminPassword(currentPassword, newPassword) {
    const curr = String(currentPassword || "");
    const next = String(newPassword || "").trim();
    if (!curr) throw new Error("Vui lòng nhập mật khẩu hiện tại");
    if (next.length < 4) throw new Error("Mật khẩu mới phải có ít nhất 4 ký tự");

    const scriptUrl = getAppsScriptUrl();
    if (scriptUrl) {
      await postAppsScript(scriptUrl, {
        action: "changeAdminPassword",
        password: curr,
        newPassword: next
      });
      setAdminSession({ mode: "remote", password: next, verified: true });
    } else {
      const expectedHash = localStorage.getItem(cfg.STORAGE_KEYS.ADMIN_HASH_LOCAL) || cfg.DEFAULT_ADMIN_HASH;
      if (sha256Hex(curr) !== expectedHash) {
        throw new Error("Mật khẩu hiện tại không đúng");
      }
      setAdminSession({ mode: "local", verified: true });
    }
    localStorage.setItem(cfg.STORAGE_KEYS.ADMIN_HASH_LOCAL, sha256Hex(next));
    return { ok: true };
  }

  async function saveSettings(settings) {
    const merged = Object.assign({}, cfg.DEFAULT_SETTINGS, settings);
    delete merged.admin_password;
    writeStorage(cfg.STORAGE_KEYS.SETTINGS_CACHE, merged);

    const scriptUrl = getAppsScriptUrl();
    if (!scriptUrl) return { synced: false, settings: merged };
    await postAppsScript(scriptUrl, { action: "saveSettings", settings: merged });
    return { synced: true, settings: merged };
  }

  window.SheetsAPI = {
    getAppsScriptUrl,
    setAppsScriptUrl,
    bootstrap,
    testConnection,
    isAdminLoggedIn,
    adminLogin,
    adminLogout,
    fetchPublicQuotes,
    fetchAdminQuotes,
    isRestrictedQuote,
    filterPublicQuotes,
    changeAdminPassword,
    saveQuote,
    deleteQuote,
    saveSettings,
    fetchCustomers,
    saveCustomer,
    mergeCustomersIntoLocalCache
  };
})();
