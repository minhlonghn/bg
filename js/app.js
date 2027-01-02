(function () {
  const cfg = window.APP_CONFIG;
  const tpl = window.QuotationTemplate;
  const api = window.SheetsAPI;

  const state = {
    products: [],
    productMap: new Map(),
    searchIndex: [],
    quotes: [],
    isAdmin: false,
    settings: Object.assign({}, cfg.DEFAULT_SETTINGS),
    syncMode: "local",
    quote: null,
    acMatches: [],
    acActiveIdx: -1,
    validityManuallyEdited: false,
    lastSavedSignature: null,
    previewTimer: null,
    uploadTargetIdx: -1
  };

  const $ = (id) => document.getElementById(id);

  function foldVi(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toLowerCase();
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isoToday() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function addDaysIso(iso, days) {
    if (!iso) return "";
    const parts = iso.split("-").map(Number);
    if (parts.length !== 3) return "";
    const dt = new Date(parts[0], parts[1] - 1, parts[2]);
    dt.setDate(dt.getDate() + (Number(days) || 30));
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const day = String(dt.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function newQuoteId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "bg_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
  }

  function loadSavedReps() {
    try {
      const raw = localStorage.getItem(cfg.STORAGE_KEYS.SAVED_REPS_LOCAL);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  function saveSavedReps(list) {
    try {
      localStorage.setItem(cfg.STORAGE_KEYS.SAVED_REPS_LOCAL, JSON.stringify(list || []));
    } catch {
      // ignore storage quota errors
    }
  }

  function loadActiveRep() {
    try {
      const raw = localStorage.getItem(cfg.STORAGE_KEYS.ACTIVE_REP_LOCAL);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      return obj && typeof obj === "object" ? obj : null;
    } catch {
      return null;
    }
  }

  function saveActiveRep(rep) {
    try {
      if (!rep || (!rep.ten && !rep.tel && !rep.email)) {
        localStorage.removeItem(cfg.STORAGE_KEYS.ACTIVE_REP_LOCAL);
        return;
      }
      localStorage.setItem(
        cfg.STORAGE_KEYS.ACTIVE_REP_LOCAL,
        JSON.stringify({
          id: rep.id || "",
          ten: String(rep.ten || "").trim(),
          tel: String(rep.tel || "").trim(),
          email: String(rep.email || "").trim()
        })
      );
    } catch {
      // ignore
    }
  }

  function findMatchingSavedRep(reps, rep) {
    const tenFold = foldVi(rep.ten || "").trim();
    const telNorm = String(rep.tel || "").trim();
    const emailNorm = String(rep.email || "").trim().toLowerCase();
    if (!tenFold) return null;

    return reps.find((r) => {
      const rTen = foldVi(r.ten || "").trim();
      const rTel = String(r.tel || "").trim();
      const rEmail = String(r.email || "").trim().toLowerCase();
      if (rTen !== tenFold) return false;
      if (telNorm && rTel && rTel === telNorm) return true;
      if (emailNorm && rEmail && rEmail === emailNorm) return true;
      return (!telNorm && !rTel) || (!emailNorm && !rEmail) || rTen === tenFold;
    }) || null;
  }

  function upsertSavedRep(rep) {
    const ten = String((rep && rep.ten) || "").trim();
    const tel = String((rep && rep.tel) || "").trim();
    const email = String((rep && rep.email) || "").trim();
    if (!ten) return null;

    const reps = loadSavedReps();
    const existing = findMatchingSavedRep(reps, { ten, tel, email });
    const nowIso = new Date().toISOString();
    let saved;

    if (existing) {
      existing.ten = ten;
      existing.tel = tel;
      existing.email = email;
      existing.updatedAt = nowIso;
      saved = existing;
    } else {
      saved = {
        id: "rep_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
        ten,
        tel,
        email,
        updatedAt: nowIso
      };
      reps.unshift(saved);
    }

    saveSavedReps(reps);
    saveActiveRep(saved);
    renderRepSelect();
    return saved;
  }

  function renderRepSelect() {
    const sel = $("fRepSelect");
    const delBtn = $("btnDeleteRepLocal");
    if (!sel) return;

    const reps = loadSavedReps();
    const currTen = foldVi($("fTenNvkd") ? $("fTenNvkd").value : "").trim();
    const currTel = ($("fTelNvkd") ? $("fTelNvkd").value : "").trim();
    const currEmail = ($("fEmailNvkd") ? $("fEmailNvkd").value : "").trim().toLowerCase();

    const matched = reps.find((r) => {
      return (
        foldVi(r.ten || "").trim() === currTen &&
        String(r.tel || "").trim() === currTel &&
        String(r.email || "").trim().toLowerCase() === currEmail
      );
    });

    sel.innerHTML =
      reps
        .map((r) => {
          const label = r.tel ? `${r.ten} · ${r.tel}` : r.ten;
          return `<option value="${escapeHtml(r.id)}">${escapeHtml(label)}</option>`;
        })
        .join("") + `<option value="__new__">+ Nhập NVKD mới</option>`;

    sel.value = matched ? matched.id : "__new__";
    if (delBtn) {
      delBtn.style.display = matched ? "inline-flex" : "none";
    }
  }

  function randInt(min, max) {
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    return Math.floor(Math.random() * (hi - lo + 1)) + lo;
  }

  function loadSoBgSeqMap() {
    try {
      const key = cfg.STORAGE_KEYS.SO_BG_SEQ_LOCAL || "ml_so_bg_seq_v1";
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveSoBgSeqMap(map) {
    try {
      const key = cfg.STORAGE_KEYS.SO_BG_SEQ_LOCAL || "ml_so_bg_seq_v1";
      const entries = Object.entries(map || {})
        .filter(([k, v]) => /^\d{8}$/.test(k) && Number(v) > 0)
        .sort((a, b) => b[0].localeCompare(a[0]))
        .slice(0, 30);
      localStorage.setItem(key, JSON.stringify(Object.fromEntries(entries)));
    } catch {
      // ignore storage errors
    }
  }

  function parseSoBgMatch(soBg) {
    const m = /^BG(\d{8})\/ML-(\d+)$/i.exec(String(soBg || "").trim());
    if (!m) return null;
    const seq = parseInt(m[2], 10);
    if (!Number.isFinite(seq) || seq < 0) return null;
    return { dateKey: m[1], seq };
  }

  function recordSoBgSequence(soBg) {
    const parsed = parseSoBgMatch(soBg);
    if (!parsed) return;
    const map = loadSoBgSeqMap();
    const prev = Number(map[parsed.dateKey]) || 0;
    if (parsed.seq > prev) {
      map[parsed.dateKey] = parsed.seq;
      saveSoBgSeqMap(map);
    }
  }

  function getMaxSeqForDate(cleanDate) {
    const map = loadSoBgSeqMap();
    let maxSeq = Number(map[cleanDate]) || 0;
    const inspect = (candidate) => {
      const parsed = parseSoBgMatch(candidate);
      if (parsed && parsed.dateKey === cleanDate && parsed.seq > maxSeq) {
        maxSeq = parsed.seq;
      }
    };
    (state.quotes || []).forEach((q) => {
      inspect(q && q.soBg);
      inspect(q && q.payload && q.payload.soBg);
    });
    if (state.quote && state.quote.soBg) {
      inspect(state.quote.soBg);
    }
    return maxSeq;
  }

  function defaultSoBg(isoDate) {
    const cleanDate = String(isoDate || isoToday()).replace(/-/g, "");
    const prevMax = getMaxSeqForDate(cleanDate);
    const step = prevMax === 0 ? randInt(2, 6) : randInt(2, 5);
    const nextSeq = prevMax + step;
    const soBg = `BG${cleanDate}/ML-${String(nextSeq).padStart(2, "0")}`;
    recordSoBgSequence(soBg);
    return soBg;
  }

  function getBankPresetForHeader(headerUnit) {
    const unitKey = String(headerUnit || "minhlong").trim().toLowerCase();
    const list = Array.isArray(cfg.BANK_PRESETS) ? cfg.BANK_PRESETS : [];
    return list.find((b) => b.key === unitKey) || list[0] || null;
  }

  function getEffectiveBankPreset(headerUnit, hideVat) {
    if (hideVat && cfg.HIDE_VAT_PERSONAL_BANK) {
      return cfg.HIDE_VAT_PERSONAL_BANK;
    }
    return getBankPresetForHeader(headerUnit);
  }

  function isCorporatePresetBankSo(tkSo) {
    const s = String(tkSo || "").trim();
    if (!s) return true;
    const list = Array.isArray(cfg.BANK_PRESETS) ? cfg.BANK_PRESETS : [];
    return list.some(
      (p) =>
        (p.accountNo && s.includes(String(p.accountNo))) ||
        (p.tkSo && s.toLowerCase() === String(p.tkSo).trim().toLowerCase())
    );
  }

  function isPersonalHideVatBank(tkTen, tkSo) {
    const p = cfg.HIDE_VAT_PERSONAL_BANK;
    if (!p) return false;
    const s = String(tkSo || "").trim();
    const t = String(tkTen || "").trim();
    if (!s && !t) return true;
    return (
      (p.accountNo && s.includes(String(p.accountNo))) ||
      (p.tkTen && t.toUpperCase() === String(p.tkTen).trim().toUpperCase())
    );
  }

  function createEmptyQuote(settings, quoteType = "standard", headerUnit = "minhlong") {
    const s = settings || state.settings;
    const isB2b = quoteType === "b2b";
    const unit = headerUnit || "minhlong";
    const b2bDef = cfg.B2B_DEFAULTS || {};
    const bankMatch = getBankPresetForHeader(unit);
    const today = isoToday();
    const ck = Number(s.chiet_khau_mac_dinh != null ? s.chiet_khau_mac_dinh : 10);
    const vat = Number(s.vat_percent != null ? s.vat_percent : 10);
    const validDays = Number(s.hieu_luc_ngay != null ? s.hieu_luc_ngay : 30);
    const rememberedRep = loadActiveRep();
    return {
      id: newQuoteId(),
      headerUnit: unit,
      quoteType: isB2b ? "b2b" : "standard",
      b2bOptionsMode: false,
      phiVanChuyen: 0,
      soBg: defaultSoBg(today),
      ngayBg: today,
      hieuLucDen: addDaysIso(today, validDays),
      hideVat: false,
      hideDiscount: false,
      hideRetailPrice: false,
      tenKhachHang: "",
      nguoiLienHe: "",
      diaChi: "",
      telKh: "",
      customerLegal: null,
      tenNvkd: (rememberedRep && rememberedRep.ten) || s.ten_nvkd || "",
      telNvkd: (rememberedRep && rememberedRep.tel) || s.tel_nvkd || "",
      emailNvkd: (rememberedRep && rememberedRep.email) || s.email_nvkd || "",
      chietKhauMacDinh: ck,
      vatPercent: vat,
      diaDanhKy: isB2b ? (b2bDef.dia_danh_ky || "Hà Nội") : (s.dia_danh_ky || "Hà Nội"),
      ghiChu: isB2b
        ? (b2bDef.ghi_chu || `- Báo giá trên đã bao gồm chi phí in ấn & VAT (${vat}%).`)
        : (s.ghi_chu || `Giá trên đã bao gồm VAT (${vat}%).`),
      ptttTitle: isB2b ? (b2bDef.pttt_title != null ? b2bDef.pttt_title : "") : (s.pttt_title || "Bằng tiền mặt hoặc chuyển khoản."),
      ptttLine1: isB2b ? (b2bDef.pttt_line1 || "") : (s.pttt_line1 || ""),
      ptttLine2: isB2b ? (b2bDef.pttt_line2 || "") : (s.pttt_line2 || ""),
      tkTen: (bankMatch && bankMatch.tkTen) || s.tk_ten || "",
      tkSo: (bankMatch && bankMatch.tkSo) || s.tk_so || "",
      diaDiemGiaoHang: isB2b ? "" : (s.dia_diem_giao_hang || ""),
      items: []
    };
  }

  function showToast(msg, type = "") {
    const el = $("toast");
    el.textContent = msg;
    el.className = "toast show" + (type ? " " + type : "");
    clearTimeout(el._timer);
    el._timer = setTimeout(() => {
      el.classList.remove("show");
    }, 3200);
  }

  function buildProductIndex(products) {
    state.products = products || [];
    state.productMap = new Map();
    state.searchIndex = [];
    for (const p of state.products) {
      const msp = String(p.msp || "").trim();
      if (!msp) continue;
      const normalized = {
        msp,
        ten: String(p.ten || ""),
        bo: String(p.bo || ""),
        hoaVan: String(p.hoaVan || ""),
        dvt: String(p.dvt || "Cái"),
        cl: String(p.cl || "L1"),
        gia: Number(p.gia) || 0
      };
      state.productMap.set(msp.toUpperCase(), normalized);
      state.searchIndex.push({
        item: normalized,
        mspUpper: msp.toUpperCase(),
        blob: foldVi(`${msp} ${normalized.ten} ${normalized.bo} ${normalized.hoaVan}`)
      });
    }
  }

  function findProductByCode(code) {
    const key = String(code || "").trim().toUpperCase();
    return key ? state.productMap.get(key) || null : null;
  }

  function getDmsxInfo(rawMsp, isExternal) {
    return window.DMSX_2026
      ? window.DMSX_2026.getInfo(rawMsp, { isExternal: Boolean(isExternal) })
      : { valid: false, inDmsx: false, compactLabel: "", shortLabel: "", fullLabel: "" };
  }

  function renderDmsxBadge(rawMsp, opts) {
    return window.DMSX_2026 ? window.DMSX_2026.renderBadgeHtml(rawMsp, opts || {}) : "";
  }

  function searchProducts(query, limit = 25) {
    const q = foldVi(query).trim();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    const exact = [];
    const prefix = [];
    const contains = [];
    const qUpper = String(query || "").trim().toUpperCase();

    for (const entry of state.searchIndex) {
      if (entry.mspUpper === qUpper) {
        exact.push(entry.item);
      } else if (entry.mspUpper.startsWith(qUpper)) {
        prefix.push(entry.item);
      } else if (tokens.every((t) => entry.blob.includes(t))) {
        contains.push(entry.item);
      }
      if (exact.length + prefix.length + contains.length >= limit * 3) break;
    }
    return exact.concat(prefix, contains).slice(0, limit);
  }

  function calcGiaBan(giaLe, ck) {
    const rate = Number(ck) || 0;
    return Math.round((Number(giaLe) || 0) * (1 - rate / 100));
  }

  function getDefaultB2bFeesFromInputs() {
    if (!state.quote || state.quote.quoteType !== "b2b") {
      return { giaIn: 0, giaHop: 0, giaTui: 0 };
    }
    return {
      giaIn: Math.max(0, Math.round(Number($("fQuickGiaIn") && $("fQuickGiaIn").value) || 0)),
      giaHop: Math.max(0, Math.round(Number($("fQuickGiaHop") && $("fQuickGiaHop").value) || 0)),
      giaTui: Math.max(0, Math.round(Number($("fQuickGiaTui") && $("fQuickGiaTui").value) || 0))
    };
  }

  function makeQuoteItem(product, sl, ck) {
    const discount = ck != null ? Number(ck) : Number(state.quote.chietKhauMacDinh || 0);
    const giaLe = Number(product.gia) || 0;
    const fees = getDefaultB2bFeesFromInputs();
    return {
      msp: product.msp,
      ten: product.ten,
      bo: product.bo,
      hoaVan: product.hoaVan,
      tenB2b: tpl.composeB2bProductName(product),
      dvt: product.dvt || "Cái",
      sl: sl != null ? Math.max(0, Number(sl) || 0) : 1,
      giaLe,
      ck: discount,
      giaBan: calcGiaBan(giaLe, discount),
      giaIn: fees.giaIn,
      giaHop: fees.giaHop,
      giaTui: fees.giaTui,
      customImage: "",
      hideImage: false,
      matched: true
    };
  }

  function compressImageFileToDataUri(file, maxSize = 560, quality = 0.88) {
    return new Promise((resolve, reject) => {
      const readRawFallback = () => {
        if (file.size > 2 * 1024 * 1024) {
          reject(new Error("Ảnh quá lớn (tối đa 2MB khi không thể nén tự động)"));
          return;
        }
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Không đọc được tệp ảnh"));
        reader.readAsDataURL(file);
      };

      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const srcW = img.naturalWidth || img.width || maxSize;
          const srcH = img.naturalHeight || img.height || maxSize;
          const scale = Math.min(1, maxSize / Math.max(srcW, srcH));
          const targetW = Math.max(1, Math.round(srcW * scale));
          const targetH = Math.max(1, Math.round(srcH * scale));
          const canvas = document.createElement("canvas");
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            URL.revokeObjectURL(objectUrl);
            readRawFallback();
            return;
          }
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const dataUri = canvas.toDataURL("image/jpeg", quality);
          URL.revokeObjectURL(objectUrl);
          resolve(dataUri);
        } catch {
          URL.revokeObjectURL(objectUrl);
          readRawFallback();
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        readRawFallback();
      };
      img.src = objectUrl;
    });
  }

  function syncQuoteTypeUi() {
    const q = state.quote || {};
    const isB2b = q.quoteType === "b2b";
    const currUnit = q.headerUnit || "minhlong";

    document.querySelectorAll("#headerUnitSwitch [data-header-unit]").forEach((btn) => {
      const active = btn.dataset.headerUnit === currUnit;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-checked", active ? "true" : "false");
    });

    document.querySelectorAll("#quoteTypeSwitch [data-quote-type]").forEach((btn) => {
      const active = btn.dataset.quoteType === (isB2b ? "b2b" : "standard");
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-checked", active ? "true" : "false");
    });

    const b2bBand = $("b2bControlsBand");
    if (b2bBand) b2bBand.style.display = isB2b ? "flex" : "none";

    const hideRetailWrap = $("wrapHideRetailPrice");
    if (hideRetailWrap) hideRetailWrap.style.display = "";

    const hideCkWrap = $("wrapHideDiscount");
    if (hideCkWrap) hideCkWrap.style.display = "";

    const editorTable = $("editorTable");
    if (editorTable) editorTable.classList.toggle("is-b2b", isB2b);

    const descProducts = $("descProducts");
    if (descProducts) {
      descProducts.textContent = isB2b
        ? "Chế độ B2B: Tự gộp tên sản phẩm, tải ảnh maket (MQT) có in ấn và cộng phí in, làm hộp, làm túi vào đơn giá."
        : "Tra mã MSP hoặc tên hàng từ danh mục Minh Long I, tự động điền quy cách và đơn giá.";
    }

    document.querySelectorAll("#b2bTotalModeSwitch [data-b2b-total-mode]").forEach((btn) => {
      const mode = q.b2bOptionsMode ? "options" : "sum";
      const active = btn.dataset.b2bTotalMode === mode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-checked", active ? "true" : "false");
    });

    const bankHint = document.querySelector(".bank-sync-hint");
    if (bankHint) {
      bankHint.textContent = q.hideVat
        ? "STK cá nhân (Gộp & ẩn VAT)"
        : "STK tự động theo Đơn vị";
    }

    const thead = $("itemsThead");
    if (thead) {
      const stdTotalLabel = q.hideVat ? "Thành tiền (+VAT)" : "Thành tiền";
      thead.innerHTML = isB2b
        ? `<tr>
            <th class="col-stt">STT</th>
            <th class="col-msp">Mã hàng</th>
            <th class="col-ten-b2b">Sản phẩm (hiển thị B2B)</th>
            <th class="col-img-b2b">Ảnh MQT (In ấn)</th>
            <th class="col-dvt">ĐVT</th>
            <th class="col-price text-right" title="Giá gốc chưa VAT trong danh mục (khi xuất B2B cột Giá bán lẻ sẽ tự nhân +VAT)">Giá gốc</th>
            <th class="col-ck text-right">% CK</th>
            <th class="col-price text-right">Giá bán</th>
            <th class="col-fee text-right">Phí in</th>
            <th class="col-fee text-right">Làm hộp</th>
            <th class="col-fee text-right">Làm túi</th>
            <th class="col-price text-right">Đơn giá</th>
            <th class="col-sl">SL</th>
            <th class="col-total text-right">Tổng cộng (+VAT)</th>
            <th class="col-actions">Thao tác</th>
          </tr>`
        : `<tr>
            <th class="col-stt">STT</th>
            <th class="col-msp">Mã hàng</th>
            <th class="col-ten">Tên hàng</th>
            <th class="col-bo">Bộ</th>
            <th class="col-hoavan">Hoa văn</th>
            <th class="col-dvt">ĐVT</th>
            <th class="col-sl">SL</th>
            <th class="col-img">Hình ảnh</th>
            <th class="col-price text-right">Giá lẻ (-VAT)</th>
            <th class="col-ck text-right">CK %</th>
            <th class="col-price text-right">${q.hideVat ? "Giá bán (gốc -VAT)" : "Giá bán (-VAT)"}</th>
            <th class="col-total text-right">${stdTotalLabel}</th>
            <th class="col-actions">Thao tác</th>
          </tr>`;
    }
  }

  function switchQuoteType(nextType) {
    readFormIntoQuote();
    const q = state.quote;
    const target = nextType === "b2b" ? "b2b" : "standard";
    if ((q.quoteType || "standard") === target) return;

    const s = state.settings || cfg.DEFAULT_SETTINGS;
    const b2bDef = cfg.B2B_DEFAULTS || {};
    const stdGhiChu = (s.ghi_chu || `Giá trên đã bao gồm VAT (${q.vatPercent || 10}%).`).trim();
    const b2bGhiChu = (b2bDef.ghi_chu || "").trim();

    q.quoteType = target;

    if (target === "b2b") {
      if (!q.soBg || /^\d{2}\/\d{2}\/\d{4}$/.test(q.soBg.trim())) {
        q.soBg = defaultSoBg(q.ngayBg);
      }
      if (!q.ghiChu || q.ghiChu.trim() === stdGhiChu || /^Giá trên đã bao gồm VAT \(\d+%\)\.?$/i.test(q.ghiChu.trim())) {
        q.ghiChu = b2bGhiChu;
      }
      if (
        q.ptttLine1 === (s.pttt_line1 || "").trim() &&
        q.ptttLine2 === (s.pttt_line2 || "").trim()
      ) {
        q.ptttTitle = b2bDef.pttt_title != null ? b2bDef.pttt_title : "";
        q.ptttLine1 = b2bDef.pttt_line1 || "";
        q.ptttLine2 = b2bDef.pttt_line2 || "";
      }
      if (q.diaDanhKy === "Tp.Hà Nội") {
        q.diaDanhKy = b2bDef.dia_danh_ky || "Hà Nội";
      }
      if (!q.tkTen && !q.tkSo) {
        const bankMatch = getEffectiveBankPreset(q.headerUnit, q.hideVat);
        if (bankMatch) {
          q.tkTen = bankMatch.tkTen || "";
          q.tkSo = bankMatch.tkSo || "";
        }
      }
      if (q.diaDiemGiaoHang === (s.dia_diem_giao_hang || "").trim()) {
        q.diaDiemGiaoHang = "";
      }
      (q.items || []).forEach((it) => {
        if (!it.tenB2b) it.tenB2b = tpl.composeB2bProductName(it);
        if (it.giaIn == null) it.giaIn = 0;
        if (it.giaHop == null) it.giaHop = 0;
        if (it.giaTui == null) it.giaTui = 0;
      });
    } else {
      if (!q.soBg || /^\d{2}\/\d{2}\/\d{4}$/.test(q.soBg.trim())) {
        q.soBg = defaultSoBg(q.ngayBg);
      }
      if (!q.ghiChu || q.ghiChu.trim() === b2bGhiChu) {
        q.ghiChu = stdGhiChu;
      }
      if (q.ptttLine1 === (b2bDef.pttt_line1 || "").trim() && q.ptttLine2 === (b2bDef.pttt_line2 || "").trim()) {
        q.ptttTitle = s.pttt_title || "Bằng tiền mặt hoặc chuyển khoản.";
        q.ptttLine1 = s.pttt_line1 || "";
        q.ptttLine2 = s.pttt_line2 || "";
      }
      if (!q.tkTen && !q.tkSo) {
        const bankMatch = getEffectiveBankPreset(q.headerUnit, q.hideVat);
        q.tkTen = (bankMatch && bankMatch.tkTen) || s.tk_ten || "";
        q.tkSo = (bankMatch && bankMatch.tkSo) || s.tk_so || "";
      }
      if (!q.diaDiemGiaoHang) {
        q.diaDiemGiaoHang = s.dia_diem_giao_hang || "";
      }
    }

    fillFormFromQuote();
    renderItemsTable();
    showToast(target === "b2b" ? "Đã chuyển sang mẫu Báo giá B2B" : "Đã chuyển sang mẫu Báo giá thường");
  }

  function switchHeaderUnit(nextUnit) {
    readFormIntoQuote();
    const q = state.quote;
    const target = String(nextUnit || "minhlong").trim();
    if ((q.headerUnit || "minhlong") === target) return;

    const nextBank = getEffectiveBankPreset(target, q.hideVat);
    q.headerUnit = target;
    if (nextBank) {
      q.tkTen = nextBank.tkTen;
      q.tkSo = nextBank.tkSo;
    }

    fillFormFromQuote();
    renderTotalsAndPreview(true);
    const preset = (cfg.HEADER_PRESETS || []).find((h) => h.key === target);
    showToast(
      q.hideVat
        ? `Đã chuyển Header sang "${preset ? preset.label : target}" (giữ STK cá nhân vì đang Gộp & ẩn VAT)`
        : `Đã chuyển Header sang "${preset ? preset.label : target}" & cập nhật STK`
    );
  }

  function syncCustomerContractInfoBadge() {
    const btn = $("btnQuoteCustomerContractInfo");
    const badge = $("badgeQuoteContractInfo");
    if (!btn || !badge || !state.quote) return;

    const legal = state.quote.customerLegal && typeof state.quote.customerLegal === "object"
      ? state.quote.customerLegal
      : null;
    const saved =
      window.ContractHandoverManager && typeof window.ContractHandoverManager.loadSavedCustomerProfile === "function"
        ? window.ContractHandoverManager.loadSavedCustomerProfile(
            (legal && legal.companyName) || state.quote.tenKhachHang
          )
        : null;
    const info = legal || saved || {};
    const hasLegal = Boolean(
      String(info.mst || "").trim() ||
      String(info.address || "").trim() ||
      String(info.rep || "").trim() ||
      String(info.bank || "").trim()
    );

    btn.classList.toggle("has-info", hasLegal);
    if (hasLegal) {
      badge.hidden = false;
      badge.textContent = info.mst ? `MST: ${info.mst}` : "Đã có";
    } else {
      badge.hidden = true;
      badge.textContent = "";
    }
  }

  function fillFormFromQuote() {
    const q = state.quote;
    if (!q.quoteType) q.quoteType = "standard";
    if (!q.headerUnit) q.headerUnit = "minhlong";
    $("fSoBg").value = q.soBg || "";
    $("fNgayBg").value = q.ngayBg || "";
    $("fHieuLucDen").value = q.hieuLucDen || "";
    $("fVatPercent").value = q.vatPercent != null ? q.vatPercent : 10;
    if ($("fHideVat")) $("fHideVat").checked = Boolean(q.hideVat);
    if ($("fHideVatQuick")) $("fHideVatQuick").checked = Boolean(q.hideVat);
    if ($("fHideDiscount")) $("fHideDiscount").checked = Boolean(q.hideDiscount);
    if ($("fHideRetailPrice")) $("fHideRetailPrice").checked = Boolean(q.hideRetailPrice);
    if ($("fPhiVanChuyen")) $("fPhiVanChuyen").value = Number(q.phiVanChuyen) || 0;
    $("fTenKhachHang").value = q.tenKhachHang || "";
    $("fNguoiLienHe").value = q.nguoiLienHe || "";
    $("fTelKh").value = q.telKh || "";
    $("fDiaChi").value = q.diaChi || "";
    $("fTenNvkd").value = q.tenNvkd || "";
    $("fTelNvkd").value = q.telNvkd || "";
    $("fEmailNvkd").value = q.emailNvkd || "";
    $("fGlobalDiscount").value = q.chietKhauMacDinh != null ? q.chietKhauMacDinh : 10;
    $("quickDiscount").value = q.chietKhauMacDinh != null ? q.chietKhauMacDinh : 10;
    $("fDiaDanhKy").value = q.diaDanhKy || "";
    $("fGhiChu").value = q.ghiChu || "";
    $("fDiaDiemGiaoHang").value = q.diaDiemGiaoHang || "";
    $("fPtttTitle").value = q.ptttTitle || "";
    $("fPtttLine1").value = q.ptttLine1 || "";
    $("fPtttLine2").value = q.ptttLine2 || "";
    $("fTkTen").value = q.tkTen || "";
    $("fTkSo").value = q.tkSo || "";
    syncQuoteTypeUi();
    syncPresetHighlights();
    renderRepSelect();
    syncCustomerContractInfoBadge();
    clearCustomerValidationErrors();
  }

  const CUSTOMER_FIELD_RULES = [
    {
      key: "tenKhachHang",
      inputId: "fTenKhachHang",
      errId: "errTenKhachHang",
      validate(val) {
        return String(val || "").trim() ? "" : "Vui lòng nhập tên khách hàng / công ty";
      }
    },
    {
      key: "nguoiLienHe",
      inputId: "fNguoiLienHe",
      errId: "errNguoiLienHe",
      validate(val) {
        return String(val || "").trim() ? "" : "Vui lòng nhập tên người liên hệ";
      }
    },
    {
      key: "telKh",
      inputId: "fTelKh",
      errId: "errTelKh",
      validate(val) {
        const raw = String(val || "").trim();
        if (!raw) return "Vui lòng nhập số điện thoại khách hàng (10 hoặc 11 số)";
        const clean = raw.replace(/[\s.\-]+/g, "");
        if (!/^\d{10,11}$/.test(clean)) return "Số điện thoại phải gồm 10 số (di động) hoặc 11 số (máy bàn)";
        return "";
      }
    },
    {
      key: "diaChi",
      inputId: "fDiaChi",
      errId: "errDiaChi",
      validate(val) {
        return String(val || "").trim() ? "" : "Vui lòng nhập địa chỉ khách hàng";
      }
    }
  ];

  function setCustomerFieldError(rule, errMsg) {
    const inputEl = $(rule.inputId);
    const errEl = $(rule.errId);
    if (inputEl) {
      inputEl.classList.toggle("is-invalid", Boolean(errMsg));
      if (errMsg) inputEl.setAttribute("aria-invalid", "true");
      else inputEl.removeAttribute("aria-invalid");
    }
    if (errEl) {
      errEl.textContent = errMsg || "";
    }
  }

  function clearCustomerValidationErrors() {
    CUSTOMER_FIELD_RULES.forEach((rule) => setCustomerFieldError(rule, ""));
  }

  function validateCustomerForExport(quoteOverride) {
    if (quoteOverride) {
      const hasMissing = CUSTOMER_FIELD_RULES.some((rule) => Boolean(rule.validate(quoteOverride[rule.key])));
      if (!hasMissing) {
        quoteOverride.telKh = String(quoteOverride.telKh || "").replace(/[\s.\-]+/g, "");
        return true;
      }
      state.quote = JSON.parse(JSON.stringify(quoteOverride));
      state.lastSavedSignature = buildSignature(quoteOverride);
      fillFormFromQuote();
      renderItemsTable();
      const editorBtn = document.querySelector('.tab-btn[data-tab="editor"]');
      if (editorBtn && !editorBtn.classList.contains("active")) editorBtn.click();
      validateCustomerForExport(null);
      showToast("Báo giá chưa đủ thông tin khách (SĐT 10–11 số). Vui lòng bổ sung trước khi xuất.", "error");
      return false;
    }

    readFormIntoQuote();
    let firstInvalidInput = null;
    let firstErrorMsg = "";

    CUSTOMER_FIELD_RULES.forEach((rule) => {
      const errMsg = rule.validate(state.quote[rule.key]);
      setCustomerFieldError(rule, errMsg);
      if (!errMsg && rule.key === "telKh") {
        const cleanTel = String(state.quote.telKh || "").replace(/[\s.\-]+/g, "");
        state.quote.telKh = cleanTel;
        if ($("fTelKh")) $("fTelKh").value = cleanTel;
      }
      if (errMsg && !firstInvalidInput) {
        firstInvalidInput = $(rule.inputId);
        firstErrorMsg = errMsg;
      }
    });

    if (firstInvalidInput) {
      const editorBtn = document.querySelector('.tab-btn[data-tab="editor"]');
      if (editorBtn && !editorBtn.classList.contains("active")) {
        editorBtn.click();
      }
      firstInvalidInput.scrollIntoView({ behavior: "smooth", block: "center" });
      firstInvalidInput.focus({ preventScroll: true });
      showToast(firstErrorMsg, "error");
      return false;
    }
    return true;
  }

  function syncPresetHighlights() {
    const line1 = ($("fPtttLine1").value || "").trim();
    const line2 = ($("fPtttLine2").value || "").trim();
    const ptttList = Array.isArray(cfg.PAYMENT_PRESETS) ? cfg.PAYMENT_PRESETS : [];
    document.querySelectorAll("[data-pttt-preset]").forEach((btn) => {
      const key = btn.dataset.ptttPreset;
      const preset = ptttList.find((p) => p.key === key);
      const isMatch = Boolean(
        preset &&
        preset.line1.trim() === line1 &&
        (preset.line2 || "").trim() === line2
      );
      btn.classList.toggle("active", isMatch);
    });
  }

  function readFormIntoQuote() {
    const q = state.quote;
    q.soBg = $("fSoBg").value.trim();
    q.ngayBg = $("fNgayBg").value;
    q.hieuLucDen = $("fHieuLucDen").value;
    q.vatPercent = Number($("fVatPercent").value) || 0;
    q.hideVat = Boolean(
      ($("fHideVat") && $("fHideVat").checked) ||
      ($("fHideVatQuick") && $("fHideVatQuick").checked)
    );
    q.hideDiscount = Boolean($("fHideDiscount") && $("fHideDiscount").checked);
    q.hideRetailPrice = Boolean($("fHideRetailPrice") && $("fHideRetailPrice").checked);
    if ($("fPhiVanChuyen")) {
      q.phiVanChuyen = Math.max(0, Math.round(Number($("fPhiVanChuyen").value) || 0));
    }
    q.tenKhachHang = $("fTenKhachHang").value.trim();
    q.nguoiLienHe = $("fNguoiLienHe").value.trim();
    q.telKh = $("fTelKh").value.trim();
    q.diaChi = $("fDiaChi").value.trim();
    q.tenNvkd = $("fTenNvkd").value.trim();
    q.telNvkd = $("fTelNvkd").value.trim();
    q.emailNvkd = $("fEmailNvkd").value.trim();
    q.chietKhauMacDinh = Number($("fGlobalDiscount").value) || 0;
    q.diaDanhKy = $("fDiaDanhKy").value.trim();
    q.ghiChu = $("fGhiChu").value.trim();
    q.diaDiemGiaoHang = $("fDiaDiemGiaoHang").value.trim();
    q.ptttTitle = $("fPtttTitle").value.trim();
    q.ptttLine1 = $("fPtttLine1").value.trim();
    q.ptttLine2 = $("fPtttLine2").value.trim();
    q.tkTen = $("fTkTen").value.trim();
    q.tkSo = $("fTkSo").value.trim();
  }

  function saveDraftLocal() {
    try {
      localStorage.setItem(cfg.STORAGE_KEYS.DRAFT_QUOTE, JSON.stringify(state.quote));
    } catch {
      // ignore
    }
  }

  function syncCompactSummaries() {
    const q = state.quote || {};
    const metaEl = $("metaSummaryText");
    if (metaEl) {
      const dmy = q.ngayBg ? tpl.formatDmy(q.ngayBg) : "--/--/----";
      const repPart = q.tenNvkd ? `NV: ${q.tenNvkd}` : "Chưa điền NVKD";
      metaEl.textContent = `${q.soBg || "--"} · ${dmy} · ${repPart}`;
    }
    const items = Array.isArray(q.items) ? q.items : [];
    const cntEl = $("productCountBadge");
    if (cntEl) {
      cntEl.textContent = `${items.length} dòng`;
    }
    const dmsxSumEl = $("dmsxQuoteSummaryBadge");
    if (dmsxSumEl) {
      let mlCount = 0;
      let outCount = 0;
      items.forEach((it) => {
        const info = getDmsxInfo(it && it.msp, it && it.isExternal);
        if (info.valid) {
          mlCount++;
          if (!info.inDmsx) outCount++;
        }
      });
      if (mlCount === 0) {
        dmsxSumEl.hidden = true;
        dmsxSumEl.textContent = "";
      } else if (outCount > 0) {
        dmsxSumEl.hidden = false;
        dmsxSumEl.className = "dmsx-quote-summary is-warn input-tabular";
        dmsxSumEl.textContent = `Lưu ý: ${outCount}/${mlCount} mã ngoài DMSX 2026 (Không SX nữa)`;
        dmsxSumEl.title = "Các mã ngoài DMSX 2026 chỉ bán tồn hiện có, không nhận đặt sản xuất tiếp";
      } else {
        dmsxSumEl.hidden = false;
        dmsxSumEl.className = "dmsx-quote-summary is-ok input-tabular";
        dmsxSumEl.textContent = `DMSX 2026: ${mlCount}/${mlCount} mã nhận đặt SX`;
        dmsxSumEl.title = "Tất cả mã Minh Long trong báo giá đều thuộc DMSX 2026 (nhận đặt sản xuất tiếp)";
      }
    }
  }

  function renderTotalsAndPreview(immediate = false) {
    syncCompactSummaries();
    const isB2b = state.quote.quoteType === "b2b";
    const totals = tpl.computeTotals(state.quote.items, state.quote.vatPercent, state.quote);
    state.quote.tongSl = totals.totalQty;
    state.quote.tongTruocVat = totals.subtotal;
    state.quote.tienVat = totals.vatAmount;
    state.quote.tongThanhToan = totals.grandTotal;

    $("statTotalQty").textContent = tpl.fmtInt(totals.totalQty);
    $("statSubtotal").textContent = tpl.fmtMoney(totals.subtotal);
    if ($("statVatTitle")) {
      $("statVatTitle").innerHTML = state.quote.hideVat
        ? `VAT gộp giá (<span id="statVatLabel">${totals.vatRate}</span>%)`
        : `VAT (<span id="statVatLabel">${totals.vatRate}</span>%)`;
    } else if ($("statVatLabel")) {
      $("statVatLabel").textContent = totals.vatRate;
    }
    $("statVat").textContent = tpl.fmtMoney(totals.vatAmount);
    $("statGrandTotal").textContent = tpl.fmtMoney(totals.grandTotal);
    if ($("statHideVatBadge")) {
      $("statHideVatBadge").style.display = state.quote.hideVat ? "inline-flex" : "none";
    }

    const shipItem = $("statShippingItem");
    if (shipItem) {
      shipItem.style.display = isB2b && totals.shippingFee > 0 ? "" : "none";
      if ($("statShipping")) $("statShipping").textContent = tpl.fmtMoney(totals.shippingFee);
    }

    const optNote = $("statB2bOptionsNote");
    if (optNote) {
      optNote.style.display = isB2b && state.quote.b2bOptionsMode ? "inline-flex" : "none";
    }

    saveDraftLocal();

    const updateFrames = () => {
      if (!state.isAdmin) return;
      const sideOn = Boolean($("chkSidePreview") && $("chkSidePreview").checked);
      const fullOn = Boolean($("tab-preview") && $("tab-preview").classList.contains("active"));
      if (!sideOn && !fullOn) return;
      const html = tpl.buildQuotationHTML(state.quote, state.settings);
      if (sideOn && $("sidePreviewFrame")) {
        $("sidePreviewFrame").srcdoc = html;
      }
      if (fullOn && $("fullPreviewFrame")) {
        $("fullPreviewFrame").srcdoc = html;
      }
    };

    clearTimeout(state.previewTimer);
    if (immediate) updateFrames();
    else state.previewTimer = setTimeout(updateFrames, 150);
  }

  function renderItemsTable() {
    syncQuoteTypeUi();
    const tbody = $("itemsTbody");
    const items = state.quote.items;
    const isB2b = state.quote.quoteType === "b2b";
    const vatRate = Number(state.quote.vatPercent != null ? state.quote.vatPercent : 10);
    const imgTpl = state.settings.image_url_template || cfg.IMAGE_URL_TEMPLATE;
    const colSpanEmpty = isB2b ? 15 : 13;

    if (!items.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="${colSpanEmpty}" class="empty-state-cell">
            Chưa có sản phẩm nào. Hãy nhập mã sản phẩm (vd: <code>01503801403</code>) ở ô phía trên, bấm <b>Nhập nhanh nhiều mã…</b> hoặc bấm <b>+ Thêm SP ngoài ML</b> để nhập hàng ngoài.
          </td>
        </tr>`;
      renderTotalsAndPreview();
      return;
    }

    tbody.innerHTML = items
      .map((item, idx) => {
        const isExt = Boolean(item.isExternal);
        const hasCustom = Boolean(item.customImage);
        const isHidden = Boolean(item.hideImage);
        const imgUrl = isHidden
          ? ""
          : (hasCustom ? item.customImage : (!isExt && item.msp ? tpl.getImageUrl(item.msp, imgTpl) : ""));
        const unknownClass = !isExt && item.msp && item.matched === false ? " msp-unknown" : "";
        const extRowClass = isExt ? ' class="row-external"' : "";
        const extBadgeHtml = isExt ? '<br><span class="ext-row-badge" title="Sản phẩm ngoài danh mục Minh Long">Ngoài ML</span>' : "";
        const dmsxRowHtml = renderDmsxBadge(item.msp, { compact: true, isExternal: isExt });
        const thumbClasses = [
          "thumb-box",
          hasCustom ? "has-custom" : "",
          !imgUrl ? "is-missing" : ""
        ]
          .filter(Boolean)
          .join(" ");

        if (isB2b) {
          const b2bTitle = item.tenB2b != null && item.tenB2b !== ""
            ? item.tenB2b
            : tpl.composeB2bProductName(item);
          const giaIn = Math.max(0, Math.round(Number(item.giaIn) || 0));
          const giaHop = Math.max(0, Math.round(Number(item.giaHop) || 0));
          const giaTui = Math.max(0, Math.round(Number(item.giaTui) || 0));
          const donGiaB2b = (Number(item.giaBan) || 0) + giaIn + giaHop + giaTui;
          const thanhTienB2b = Math.round((Number(item.sl) || 0) * donGiaB2b);
          const tongCongB2b = Math.round(thanhTienB2b * (1 + vatRate / 100));
          const ctaClass = !hasCustom ? " is-missing-cta" : "";
          const uploadLbl = hasCustom ? (isExt ? "Đổi ảnh" : "Đổi MQT") : (isExt ? "Tải ảnh" : "Tải MQT");

          return `
          <tr data-idx="${idx}"${extRowClass}>
            <td class="cell-stt">${idx + 1}${extBadgeHtml}</td>
            <td>
              <input type="text" class="cell-input${unknownClass}" data-field="msp" value="${escapeHtml(item.msp)}" placeholder="${isExt ? "Mã (tùy chọn)" : "Mã SP"}" title="${isExt ? "Mã SP tự đặt (tùy chọn) hoặc nhập mã Minh Long + Enter để tra" : "Nhập mã SP rồi Enter để tự điền"}">
              <div class="dmsx-row-note" data-dmsx-note>${dmsxRowHtml}</div>
            </td>
            <td>
              <input type="text" class="cell-input" data-field="tenB2b" value="${escapeHtml(b2bTitle)}" placeholder="${isExt ? "Nhập tên SP ngoài Minh Long..." : "VD: Bộ trà 0.5 L - Camellia - Chỉ vàng"}">
            </td>
            <td>
              <div class="thumb-cell">
                <button type="button" class="${thumbClasses}" data-action="upload-img" title="${hasCustom ? "Ảnh đã tải lên, bấm để thay ảnh khác" : (isExt ? "Bấm để tải ảnh sản phẩm từ máy" : "Bấm để tải ảnh maket (MQT) có in ấn")}" aria-label="Tải ảnh dòng ${idx + 1}">
                  ${
                    imgUrl
                      ? `<img src="${escapeHtml(imgUrl)}" referrerpolicy="no-referrer" alt="${escapeHtml(b2bTitle || item.msp || "Ảnh SP")}" data-thumb-img>`
                      : `<span class="thumb-empty">${isExt ? "Chưa có ảnh" : "Chưa có MQT"}</span>`
                  }
                </button>
                <div class="thumb-controls">
                  <button type="button" class="thumb-btn${ctaClass}" data-action="upload-img" title="Tải ảnh maket (MQT) có in ấn từ máy">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                      <polyline points="17 8 12 3 7 8"></polyline>
                      <line x1="12" y1="3" x2="12" y2="15"></line>
                    </svg>
                    <span>${uploadLbl}</span>
                  </button>
                  ${
                    hasCustom
                      ? `<button type="button" class="thumb-reset-btn" data-action="reset-img" title="Gỡ ảnh maket đã tải lên" aria-label="Gỡ ảnh maket">
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                        </button>`
                      : (imgUrl
                        ? `<button type="button" class="thumb-reset-btn" data-action="hide-img" title="Ẩn ảnh sứ trắng mặc định (để trống chờ MQT)" aria-label="Ẩn ảnh mặc định">
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                          </button>`
                        : "")
                  }
                </div>
              </div>
            </td>
            <td>
              <input type="text" class="cell-input center" data-field="dvt" value="${escapeHtml(item.dvt)}">
            </td>
            <td>
              <input type="number" class="cell-input num" data-field="giaLe" min="0" step="1000" value="${item.giaLe}">
            </td>
            <td>
              <input type="number" class="cell-input num" data-field="ck" min="0" max="100" step="0.5" value="${item.ck}">
            </td>
            <td>
              <input type="number" class="cell-input num" data-field="giaBan" min="0" step="1000" value="${item.giaBan}">
            </td>
            <td>
              <input type="number" class="cell-input num" data-field="giaIn" min="0" step="1000" value="${giaIn}" placeholder="0">
            </td>
            <td>
              <input type="number" class="cell-input num" data-field="giaHop" min="0" step="1000" value="${giaHop}" placeholder="0">
            </td>
            <td>
              <input type="number" class="cell-input num" data-field="giaTui" min="0" step="1000" value="${giaTui}" placeholder="0">
            </td>
            <td class="b2b-unit-cell">
              ${donGiaB2b === 0 ? "-" : tpl.fmtMoney(donGiaB2b)}
            </td>
            <td>
              <input type="number" class="cell-input center" data-field="sl" min="0" step="1" value="${item.sl}">
            </td>
            <td class="line-total-cell">
              ${item.sl === 0 || tongCongB2b === 0 ? "-" : tpl.fmtMoney(tongCongB2b)}
            </td>
            <td class="cell-actions">
              <div class="row-actions-group">
                <button type="button" class="btn btn-secondary btn-icon" data-action="up" title="Di chuyển lên" aria-label="Di chuyển lên">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"></polyline></svg>
                </button>
                <button type="button" class="btn btn-secondary btn-icon" data-action="down" title="Di chuyển xuống" aria-label="Di chuyển xuống">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>
                </button>
                <button type="button" class="btn btn-danger-soft btn-icon" data-action="del" title="Xóa dòng" aria-label="Xóa dòng">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                </button>
              </div>
            </td>
          </tr>`;
        }

        const hideVat = Boolean(state.quote.hideVat);
        const vatFactor = 1 + vatRate / 100;
        const giaLeNum = Math.max(0, Number(item.giaLe) || 0);
        const giaBanNum = Math.max(0, Number(item.giaBan) || 0);
        const ckNum = Number(item.ck) || 0;
        const giaLeCoVat = Math.round(giaLeNum * vatFactor);
        const giaBanCoVat = giaLeNum > 0 && giaBanNum === Math.round(giaLeNum * (1 - ckNum / 100))
          ? Math.round(giaLeCoVat * (1 - ckNum / 100))
          : Math.round(giaBanNum * vatFactor);
        const effectiveStdUnit = hideVat ? giaBanCoVat : giaBanNum;
        const lineTotal = Math.round((Number(item.sl) || 0) * effectiveStdUnit);
        const vatUnitPreviewHtml = hideVat
          ? `<div class="cell-vat-preview" data-vat-unit-preview>${giaBanCoVat > 0 ? `Xuất: ${tpl.fmtMoney(giaBanCoVat)}` : ""}</div>`
          : "";
        return `
        <tr data-idx="${idx}"${extRowClass}>
          <td class="cell-stt">${idx + 1}${extBadgeHtml}</td>
          <td>
            <input type="text" class="cell-input${unknownClass}" data-field="msp" value="${escapeHtml(item.msp)}" placeholder="${isExt ? "Mã (tùy chọn)" : "Mã SP"}" title="${isExt ? "Mã SP tự đặt (tùy chọn) hoặc nhập mã Minh Long + Enter để tra" : "Nhập mã SP rồi Enter để tự điền"}">
            <div class="dmsx-row-note" data-dmsx-note>${dmsxRowHtml}</div>
          </td>
          <td>
            <input type="text" class="cell-input" data-field="ten" value="${escapeHtml(item.ten)}" placeholder="${isExt ? "Nhập tên SP ngoài Minh Long..." : "Tên hàng"}">
          </td>
          <td>
            <input type="text" class="cell-input center" data-field="bo" value="${escapeHtml(item.bo)}">
          </td>
          <td>
            <input type="text" class="cell-input center" data-field="hoaVan" value="${escapeHtml(item.hoaVan)}">
          </td>
          <td>
            <input type="text" class="cell-input center" data-field="dvt" value="${escapeHtml(item.dvt)}">
          </td>
          <td>
            <input type="number" class="cell-input center" data-field="sl" min="0" step="1" value="${item.sl}">
          </td>
          <td>
            <div class="thumb-cell">
              <button type="button" class="${thumbClasses}" data-action="upload-img" title="${hasCustom ? "Ảnh tự tải lên, bấm để thay ảnh khác" : "Bấm để tải hoặc thay ảnh sản phẩm"}" aria-label="Tải hoặc thay ảnh sản phẩm dòng ${idx + 1}">
                ${
                  imgUrl
                    ? `<img src="${escapeHtml(imgUrl)}" referrerpolicy="no-referrer" alt="${escapeHtml(item.msp || item.ten || "Ảnh SP")}" data-thumb-img>`
                    : `<span class="thumb-empty">Chưa có ảnh</span>`
                }
              </button>
              <div class="thumb-controls">
                <button type="button" class="thumb-btn${!imgUrl ? " is-missing-cta" : ""}" data-action="upload-img" title="Tải ảnh thay thế từ máy">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                    <polyline points="17 8 12 3 7 8"></polyline>
                    <line x1="12" y1="3" x2="12" y2="15"></line>
                  </svg>
                  <span>${imgUrl ? "Đổi ảnh" : "Tải ảnh"}</span>
                </button>
                ${
                  hasCustom
                    ? `<button type="button" class="thumb-reset-btn" data-action="reset-img" title="Khôi phục ảnh mặc định từ link" aria-label="Khôi phục ảnh mặc định">
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                      </button>`
                    : ""
                }
              </div>
            </div>
          </td>
          <td>
            <input type="number" class="cell-input num" data-field="giaLe" min="0" step="100" value="${item.giaLe}">
          </td>
          <td>
            <input type="number" class="cell-input num" data-field="ck" min="0" max="100" step="0.5" value="${item.ck}">
          </td>
          <td>
            <input type="number" class="cell-input num" data-field="giaBan" min="0" step="100" value="${item.giaBan}">
            ${vatUnitPreviewHtml}
          </td>
          <td class="line-total-cell">
            ${item.sl === 0 || lineTotal === 0 ? "-" : tpl.fmtMoney(lineTotal)}
          </td>
          <td class="cell-actions">
            <div class="row-actions-group">
              <button type="button" class="btn btn-secondary btn-icon" data-action="up" title="Di chuyển lên" aria-label="Di chuyển lên">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"></polyline></svg>
              </button>
              <button type="button" class="btn btn-secondary btn-icon" data-action="down" title="Di chuyển xuống" aria-label="Di chuyển xuống">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>
              </button>
              <button type="button" class="btn btn-danger-soft btn-icon" data-action="del" title="Xóa dòng" aria-label="Xóa dòng">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
              </button>
            </div>
          </td>
        </tr>`;
      })
      .join("");

    renderTotalsAndPreview();
  }

  function applyProductToRow(idx, mspValue) {
    const item = state.quote.items[idx];
    if (!item) return;
    const code = String(mspValue || "").trim();
    item.msp = code;
    const found = findProductByCode(code);
    if (found) {
      item.msp = found.msp;
      item.ten = found.ten;
      item.bo = found.bo;
      item.hoaVan = found.hoaVan;
      item.tenB2b = tpl.composeB2bProductName(found);
      item.dvt = found.dvt || "Cái";
      item.giaLe = found.gia;
      item.giaBan = calcGiaBan(found.gia, item.ck);
      item.customImage = "";
      item.hideImage = false;
      item.isExternal = false;
      item.matched = true;
      renderItemsTable();
      showToast(`Đã tự động điền thông số mã ${found.msp}`, "success");
    } else if (item.isExternal) {
      item.matched = true;
      renderTotalsAndPreview();
    } else {
      item.matched = false;
      renderItemsTable();
      if (code) showToast(`Không tìm thấy mã "${code}" trong danh mục, bạn có thể tự nhập tay`, "error");
    }
  }

  function renderAutocomplete(query) {
    const box = $("quickAutocomplete");
    const matchedBar = $("matchedPreview");
    const exact = findProductByCode(query);

    if (exact) {
      const imgUrl = tpl.getImageUrl(exact.msp, state.settings.image_url_template);
      const exactDmsx = renderDmsxBadge(exact.msp, { compact: false });
      $("matchedPreviewImg").src = imgUrl;
      $("matchedPreviewImg").style.display = "block";
      $("matchedPreviewText").innerHTML = `<b>${escapeHtml(exact.msp)}</b> · ${escapeHtml(exact.ten)} (${escapeHtml(exact.bo)} / ${escapeHtml(exact.hoaVan)}) • Giá lẻ: <b>${tpl.fmtMoney(exact.gia)}</b> đ${exactDmsx}`;
      matchedBar.classList.add("visible");
    } else {
      matchedBar.classList.remove("visible");
    }

    const matches = searchProducts(query, 20);
    state.acMatches = matches;
    state.acActiveIdx = matches.length ? 0 : -1;

    const quickSearchEl = $("quickSearch");
    if (!query.trim() || !matches.length) {
      box.classList.remove("open");
      box.innerHTML = "";
      if (quickSearchEl) quickSearchEl.setAttribute("aria-expanded", "false");
      return;
    }

    const imgTpl = state.settings.image_url_template || cfg.IMAGE_URL_TEMPLATE;
    box.innerHTML = matches
      .map((p, i) => {
        const imgUrl = tpl.getImageUrl(p.msp, imgTpl);
        const acDmsx = renderDmsxBadge(p.msp, { compact: false });
        return `
        <div class="ac-item${i === 0 ? " active" : ""}" role="option" aria-selected="${i === 0 ? "true" : "false"}" data-ac-idx="${i}">
          <img class="ac-thumb" src="${escapeHtml(imgUrl)}" referrerpolicy="no-referrer" alt="" onerror="this.style.visibility='hidden'">
          <div>
            <div class="ac-title"><span class="ac-code">${escapeHtml(p.msp)}</span> · ${escapeHtml(p.ten)}${acDmsx}</div>
            <div class="ac-meta">Bộ: ${escapeHtml(p.bo || "-")} • Hoa văn: ${escapeHtml(p.hoaVan || "-")} • ĐVT: ${escapeHtml(p.dvt)}</div>
          </div>
          <div class="ac-price">${tpl.fmtMoney(p.gia)}</div>
        </div>`;
      })
      .join("");
    box.classList.add("open");
    if (quickSearchEl) quickSearchEl.setAttribute("aria-expanded", "true");
  }

  function addProductFromQuickBar(product) {
    const qty = Math.max(0, Number($("quickQty").value) || 0);
    const ck = Number($("quickDiscount").value);
    const discount = Number.isNaN(ck) ? Number(state.quote.chietKhauMacDinh || 0) : ck;

    if (product) {
      state.quote.items.push(makeQuoteItem(product, qty, discount));
    } else {
      const rawCode = $("quickSearch").value.trim();
      if (!rawCode) {
        showToast("Vui lòng nhập mã sản phẩm hoặc chọn từ danh sách", "error");
        return;
      }
      const exact = findProductByCode(rawCode);
      if (exact) {
        state.quote.items.push(makeQuoteItem(exact, qty, discount));
      } else if (state.acMatches.length === 1) {
        state.quote.items.push(makeQuoteItem(state.acMatches[0], qty, discount));
      } else {
        const fees = getDefaultB2bFeesFromInputs();
        state.quote.items.push({
          msp: rawCode,
          ten: "",
          bo: "",
          hoaVan: "",
          tenB2b: "",
          dvt: "Cái",
          sl: qty,
          giaLe: 0,
          ck: discount,
          giaBan: 0,
          giaIn: fees.giaIn,
          giaHop: fees.giaHop,
          giaTui: fees.giaTui,
          customImage: "",
          hideImage: false,
          matched: false
        });
        showToast(`Mã "${rawCode}" chưa có trong danh mục, đã thêm dòng để nhập tay`);
      }
    }

    $("quickSearch").value = "";
    $("quickSearch").setAttribute("aria-expanded", "false");
    $("quickAutocomplete").classList.remove("open");
    $("matchedPreview").classList.remove("visible");
    state.acMatches = [];
    state.acActiveIdx = -1;
    renderItemsTable();
    $("quickSearch").focus();
  }

  function buildQuoteBaseName(q) {
    const datePart = (q.ngayBg || isoToday()).replace(/-/g, "").slice(2); // YYMMDD
    const rawCustomer = (q.tenKhachHang || q.nguoiLienHe || "KHACH_HANG")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32);
    const prefix = q.quoteType === "b2b" ? "BAO_GIA_B2B" : "BAO_GIA";
    return `${datePart}_${prefix}_${rawCustomer || "MINHLONG"}`;
  }

  function computeQuoteFingerprint(q) {
    if (!q) return "";
    return JSON.stringify({
      headerUnit: String(q.headerUnit || "minhlong"),
      quoteType: q.quoteType === "b2b" ? "b2b" : "standard",
      b2bOptionsMode: Boolean(q.b2bOptionsMode),
      phiVanChuyen: Number(q.phiVanChuyen || 0),
      soBg: String(q.soBg || "").trim(),
      ngayBg: String(q.ngayBg || ""),
      hieuLucDen: String(q.hieuLucDen || ""),
      vatPercent: Number(q.vatPercent != null ? q.vatPercent : 10),
      hideVat: Boolean(q.hideVat),
      hideDiscount: Boolean(q.hideDiscount),
      hideRetailPrice: Boolean(q.hideRetailPrice),
      tenKhachHang: String(q.tenKhachHang || "").trim(),
      nguoiLienHe: String(q.nguoiLienHe || "").trim(),
      telKh: String(q.telKh || "").trim(),
      diaChi: String(q.diaChi || "").trim(),
      customerLegal: q.customerLegal || null,
      tenNvkd: String(q.tenNvkd || "").trim(),
      telNvkd: String(q.telNvkd || "").trim(),
      emailNvkd: String(q.emailNvkd || "").trim(),
      chietKhauMacDinh: Number(q.chietKhauMacDinh || 0),
      diaDanhKy: String(q.diaDanhKy || "").trim(),
      ghiChu: String(q.ghiChu || "").trim(),
      diaDiemGiaoHang: String(q.diaDiemGiaoHang || "").trim(),
      ptttTitle: String(q.ptttTitle || "").trim(),
      ptttLine1: String(q.ptttLine1 || "").trim(),
      ptttLine2: String(q.ptttLine2 || "").trim(),
      tkTen: String(q.tkTen || "").trim(),
      tkSo: String(q.tkSo || "").trim(),
      items: (Array.isArray(q.items) ? q.items : []).map((it) => ({
        msp: String(it.msp || "").trim(),
        ten: String(it.ten || "").trim(),
        bo: String(it.bo || "").trim(),
        hoaVan: String(it.hoaVan || "").trim(),
        tenB2b: String(it.tenB2b || "").trim(),
        dvt: String(it.dvt || "").trim(),
        sl: Number(it.sl || 0),
        giaLe: Number(it.giaLe || 0),
        ck: Number(it.ck || 0),
        giaBan: Number(it.giaBan || 0),
        giaIn: Number(it.giaIn || 0),
        giaHop: Number(it.giaHop || 0),
        giaTui: Number(it.giaTui || 0),
        customImage: String(it.customImage || ""),
        hideImage: Boolean(it.hideImage),
        isExternal: Boolean(it.isExternal)
      }))
    });
  }

  function buildSignature(q) {
    return {
      id: q.id,
      fingerprint: computeQuoteFingerprint(q)
    };
  }

  function prepareQuoteVersionForSave() {
    const currFp = computeQuoteFingerprint(state.quote);
    const prevSig = state.lastSavedSignature;
    const existingSaved = state.quotes.find((x) => x.id === state.quote.id);
    const prevFp =
      prevSig && prevSig.id === state.quote.id
        ? prevSig.fingerprint
        : existingSaved
          ? computeQuoteFingerprint(existingSaved.payload || existingSaved)
          : null;

    if (prevFp !== null) {
      if (currFp === prevFp) {
        return { shouldSave: false, unchanged: true, branchedNew: false };
      }
      // Báo giá cũ đã được chỉnh sửa -> cấp ID mới để lưu thêm 1 bản mới, giữ nguyên bản cũ
      state.quote.id = newQuoteId();
      return { shouldSave: true, unchanged: false, branchedNew: true };
    }
    return { shouldSave: true, unchanged: false, branchedNew: false };
  }

  async function autoSaveCurrentQuote(quoteOverride) {
    if (quoteOverride) return { skipped: true };
    if (!state.quote || !Array.isArray(state.quote.items) || !state.quote.items.length) {
      return { skipped: true };
    }

    const totals = tpl.computeTotals(state.quote.items, state.quote.vatPercent, state.quote);
    state.quote.tongSl = totals.totalQty;
    state.quote.tongTruocVat = totals.subtotal;
    state.quote.tienVat = totals.vatAmount;
    state.quote.tongThanhToan = totals.grandTotal;

    const versionCheck = prepareQuoteVersionForSave();
    saveDraftLocal();
    recordSoBgSequence(state.quote.soBg);

    if (state.quote.tenNvkd && String(state.quote.tenNvkd).trim()) {
      upsertSavedRep({
        ten: state.quote.tenNvkd,
        tel: state.quote.telNvkd,
        email: state.quote.emailNvkd
      });
    }

    if (!versionCheck.shouldSave) {
      return { skipped: true, unchanged: true };
    }

    try {
      const res = await api.saveQuote(state.quote);
      state.lastSavedSignature = buildSignature(state.quote);
      if (res && Array.isArray(res.quotes)) {
        state.quotes = res.quotes;
        renderHistoryTable();
      }
      return {
        saved: true,
        synced: Boolean(res && res.synced),
        branchedNew: Boolean(versionCheck.branchedNew || (res && res.createdNew))
      };
    } catch (err) {
      return { saved: false, error: err && err.message ? err.message : String(err) };
    }
  }

  function formatAutoSaveSuffix(saveRes) {
    if (!saveRes || saveRes.skipped) return "";
    if (saveRes.saved) {
      if (saveRes.branchedNew) {
        return saveRes.synced ? " & đã lưu thêm bản mới lên Google Sheets" : " & đã lưu thêm bản mới vào lịch sử";
      }
      return saveRes.synced ? " & đã tự lưu lên Google Sheets" : " & đã tự lưu vào lịch sử";
    }
    return ` (chưa lưu được: ${saveRes.error || "lỗi kết nối"})`;
  }

  async function exportHtmlFile(quoteOverride) {
    if (!validateCustomerForExport(quoteOverride)) return;
    const q = quoteOverride || state.quote;
    const savePromise = autoSaveCurrentQuote(quoteOverride);
    const html = tpl.buildQuotationHTML(q, state.settings);
    const filename = `${buildQuoteBaseName(q)}.html`;

    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    const saveRes = await savePromise;
    const isErr = saveRes && saveRes.saved === false;
    showToast(`Đã xuất file ${filename}${formatAutoSaveSuffix(saveRes)}`, isErr ? "error" : "success");
  }

  async function exportExcelFile(quoteOverride, triggerBtn) {
    if (!state.isAdmin) {
      showToast("Chỉ Admin mới có quyền xuất file Excel", "error");
      return;
    }
    if (!window.ExcelExporter) {
      showToast("Trình xuất Excel chưa sẵn sàng", "error");
      return;
    }
    if (!validateCustomerForExport(quoteOverride)) return;
    const q = quoteOverride || state.quote;
    const savePromise = autoSaveCurrentQuote(quoteOverride);

    const originalHtml = triggerBtn ? triggerBtn.innerHTML : "";
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = "Đang tạo Excel...";
    }
    try {
      const [res, saveRes] = await Promise.all([
        window.ExcelExporter.exportExcelFile(q, state.settings),
        savePromise
      ]);
      const saveSuffix = formatAutoSaveSuffix(saveRes);
      const isErr = saveRes && saveRes.saved === false;
      if (res.totalImages > 0 && res.embeddedImages === 0) {
        showToast(`Đã xuất ${res.filename}${saveSuffix} (ảnh dạng link Xem ảnh)`, isErr ? "error" : "success");
      } else {
        showToast(`Đã xuất file ${res.filename}${saveSuffix}`, isErr ? "error" : "success");
      }
    } catch (err) {
      showToast("Lỗi xuất file Excel: " + err.message, "error");
    } finally {
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.innerHTML = originalHtml;
      }
    }
  }

  function printQuotePdf(quoteOverride) {
    if (!validateCustomerForExport(quoteOverride)) return;
    const q = quoteOverride || state.quote;
    if (!quoteOverride) {
      renderTotalsAndPreview(true);
    }
    const savePromise = autoSaveCurrentQuote(quoteOverride);

    const html = tpl.buildQuotationHTML(q, state.settings);
    const baseName = buildQuoteBaseName(q);

    let printFrame = document.getElementById("hiddenPrintFrame");
    if (!printFrame) {
      printFrame = document.createElement("iframe");
      printFrame.id = "hiddenPrintFrame";
      printFrame.title = "In báo giá PDF";
      printFrame.style.cssText =
        "position:fixed;right:0;bottom:0;width:210mm;height:297mm;opacity:0;pointer-events:none;border:0;z-index:-1;";
      document.body.appendChild(printFrame);
    }

    let printed = false;
    const triggerPrint = async () => {
      if (printed) return;
      printed = true;
      await Promise.race([
        savePromise,
        new Promise((resolve) => setTimeout(resolve, 1800))
      ]);
      const prevTitle = document.title;
      document.title = baseName;
      const restoreTitle = () => {
        document.title = prevTitle;
      };
      try {
        const win = printFrame.contentWindow;
        win.focus();
        win.addEventListener("afterprint", restoreTitle, { once: true });
        win.print();
        setTimeout(restoreTitle, 2000);
      } catch {
        restoreTitle();
        showToast(
          state.isAdmin
            ? "Hãy chuyển sang tab 'Xem trước A4' và nhấn Ctrl+P"
            : "Trình duyệt đang chặn hộp thoại in PDF, vui lòng thử lại",
          "error"
        );
      }
    };

    savePromise.then((saveRes) => {
      if (!saveRes || saveRes.skipped) return;
      if (saveRes.saved) {
        showToast(
          saveRes.branchedNew
            ? (saveRes.synced ? "Đã tự lưu thành 1 bản báo giá mới trên Google Sheets!" : "Đã tự lưu thành 1 bản báo giá mới vào lịch sử!")
            : (saveRes.synced ? "Đã tự lưu báo giá lên Google Sheets!" : "Đã tự lưu báo giá vào lịch sử!"),
          "success"
        );
      } else {
        showToast(`Chưa tự lưu được báo giá: ${saveRes.error || "lỗi kết nối"}`, "error");
      }
    });

    printFrame.onload = () => {
      try {
        const doc = printFrame.contentDocument;
        if (doc) doc.title = baseName;
        const imgs = doc ? Array.from(doc.images || []) : [];
        const pending = imgs.filter((img) => !img.complete);
        if (!pending.length) {
          setTimeout(triggerPrint, 80);
          return;
        }
        let settled = 0;
        const checkDone = () => {
          settled++;
          if (settled >= pending.length) {
            setTimeout(triggerPrint, 80);
          }
        };
        pending.forEach((img) => {
          img.addEventListener("load", checkDone, { once: true });
          img.addEventListener("error", checkDone, { once: true });
        });
        setTimeout(triggerPrint, 2500);
      } catch {
        triggerPrint();
      }
    };

    printFrame.srcdoc = html;
  }

  function syncAdminUi() {
    const topControls = $("adminTopControls");
    const toggleBtn = $("btnAdminToggle");
    const sysTrigger = $("sysMenuTrigger");
    const sysLabel = $("sysMenuLabel");
    const navLoanBtn = $("btnNavLoanManager");
    const navQrcBtn = $("btnNavQrcSales");
    const saveQuoteBtn = $("btnSaveQuote");
    const excelBtn2 = $("btnExportExcel2");
    const excelBtn3 = $("btnExportExcel3");
    const changePwdBtn = $("btnOpenChangePwd");
    const logoutBtn = $("btnAdminLogout");
    const historySubtitle = $("historySubtitle");
    const tabBtnPreview = $("tabBtnPreview");
    const wrapSidePreview = $("wrapSidePreview");

    if (tabBtnPreview) {
      tabBtnPreview.style.display = state.isAdmin ? "" : "none";
    }
    if (wrapSidePreview) {
      wrapSidePreview.style.display = state.isAdmin ? "" : "none";
    }
    if (!state.isAdmin) {
      if ($("chkSidePreview") && $("chkSidePreview").checked) {
        $("chkSidePreview").checked = false;
      }
      if ($("editorSplitLayout")) {
        $("editorSplitLayout").classList.remove("with-side-preview");
      }
      if ($("sidePreviewCard")) {
        $("sidePreviewCard").style.display = "none";
      }
      if ($("sidePreviewFrame")) {
        $("sidePreviewFrame").srcdoc = "";
      }
      if ($("fullPreviewFrame")) {
        $("fullPreviewFrame").srcdoc = "";
      }
      if ($("tab-preview") && $("tab-preview").classList.contains("active")) {
        document.querySelectorAll(".tab-btn[data-tab]").forEach((b) => {
          const isEd = b.dataset.tab === "editor";
          b.classList.toggle("active", isEd);
          b.setAttribute("aria-selected", isEd ? "true" : "false");
        });
        document.querySelectorAll(".tab-panel").forEach((p) => {
          p.classList.toggle("active", p.id === "tab-editor");
        });
      }
    }

    if (topControls) {
      topControls.style.display = state.isAdmin ? "flex" : "none";
    }
    if (navLoanBtn) {
      navLoanBtn.style.display = state.isAdmin ? "" : "none";
    }
    if (navQrcBtn) {
      navQrcBtn.style.display = state.isAdmin ? "" : "none";
    }
    if (saveQuoteBtn) {
      saveQuoteBtn.style.display = state.isAdmin ? "" : "none";
    }
    if (excelBtn2) {
      excelBtn2.style.display = state.isAdmin ? "" : "none";
    }
    if (excelBtn3) {
      excelBtn3.style.display = state.isAdmin ? "" : "none";
    }
    if (changePwdBtn) {
      changePwdBtn.style.display = state.isAdmin ? "" : "none";
    }
    if (logoutBtn) {
      logoutBtn.style.display = state.isAdmin ? "" : "none";
    }
    if (sysLabel) {
      sysLabel.textContent = state.isAdmin ? "Admin · Hệ thống" : "Hệ thống";
    }
    if (sysTrigger) {
      sysTrigger.classList.toggle("btn-admin-active", Boolean(state.isAdmin));
    }
    if (historySubtitle) {
      historySubtitle.textContent = state.isAdmin
        ? "Chế độ Admin: Hiển thị toàn bộ lịch sử báo giá, bao gồm các báo giá riêng."
        : "Tra cứu, mở sửa, nhân bản hoặc xuất lại các báo giá đã tạo.";
    }
    if (toggleBtn) {
      if (state.isAdmin) {
        toggleBtn.innerHTML =
          `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 9.9-1"></path></svg><span>Thoát chế độ Admin</span>`;
        toggleBtn.title = "Nhấn để đăng xuất chế độ Admin";
        toggleBtn.classList.add("is-danger");
      } else {
        toggleBtn.innerHTML =
          `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg><span>Đăng nhập Admin</span>`;
        toggleBtn.title = "Đăng nhập Quản trị (Admin)";
        toggleBtn.classList.remove("is-danger");
      }
    }
  }

  function openAdminLoginModal() {
    const modal = $("adminLoginModal");
    if (!modal) return;
    $("fAdminModalPassword").value = "";
    $("adminModalError").style.display = "none";
    modal.classList.add("open");
    setTimeout(() => $("fAdminModalPassword").focus(), 50);
  }

  function doAdminLogout() {
    api.adminLogout();
    state.isAdmin = false;
    state.quotes = api.filterPublicQuotes(state.quotes);
    renderHistoryTable();
    showToast("Đã thoát chế độ Admin");
  }

  function renderHistoryTable() {
    syncAdminUi();
    const badge = $("historyTabBadge");
    const tbody = $("historyTbody");
    if (!tbody) return;

    const visibleQuotes = state.isAdmin ? state.quotes : api.filterPublicQuotes(state.quotes);
    if (badge) {
      badge.textContent = visibleQuotes.length ? `(${visibleQuotes.length})` : "";
    }

    const q = foldVi($("historySearch") ? $("historySearch").value : "").trim();
    const list = visibleQuotes.filter((item) => {
      if (!q) return true;
      return foldVi(`${item.soBg} ${item.tenKhachHang} ${item.nguoiLienHe} ${item.tenNvkd}`).includes(q);
    });

    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="empty-state-cell">Chưa có báo giá nào phù hợp để hiển thị.</td></tr>`;
      return;
    }

    tbody.innerHTML = list
      .map((item) => {
        const isPrivate = state.isAdmin && api.isRestrictedQuote(item);
        const privateNote = isPrivate ? `<span class="private-row-note">(Ẩn với NV)</span>` : "";
        const isItemB2b = (item.payload && item.payload.quoteType === "b2b") || item.quoteType === "b2b";
        const typeBadge = isItemB2b ? `<span class="quote-type-badge">B2B</span>` : "";
        const hoSum =
          state.isAdmin &&
          window.ContractHandoverManager &&
          typeof window.ContractHandoverManager.getQuoteHandoverSummary === "function"
            ? window.ContractHandoverManager.getQuoteHandoverSummary(item)
            : null;
        const hoBadge = hoSum
          ? `<span class="ho-history-pill ${hoSum.isComplete ? "is-done" : "is-partial"}" title="Đã lưu ${hoSum.batchCount} đợt bàn giao (${tpl.fmtInt(hoSum.deliveredQty)}/${tpl.fmtInt(hoSum.totalQuoteQty)} SP)">${hoSum.isComplete ? "Đã giao đủ" : `Giao ${tpl.fmtInt(hoSum.deliveredQty)}/${tpl.fmtInt(hoSum.totalQuoteQty)}`}</span>`
          : "";
        const adminActions = state.isAdmin
          ? `<button type="button" class="btn btn-secondary btn-doc-action btn-sm" data-hact="contract" title="Tạo Hợp đồng theo mẫu công ty (Mai Ngọc Anh / QRC / Minh Long I)">Tạo HĐ</button>
             <button type="button" class="btn btn-secondary btn-doc-action btn-sm" data-hact="handover" title="Tạo Biên bản bàn giao hàng hóa (chọn SL giao từng đợt hoặc giao cả)">Tạo BBBG</button>
             <button type="button" class="btn btn-secondary btn-excel btn-sm" data-hact="excel">Excel</button>
             <button type="button" class="btn btn-danger-soft btn-sm" data-hact="del">Xóa</button>`
          : "";
        return `
      <tr data-qid="${escapeHtml(item.id)}">
        <td><b>${escapeHtml(item.soBg)}</b>${typeBadge}</td>
        <td>${escapeHtml(tpl.formatDmy(item.ngayBg))}</td>
        <td>${escapeHtml(item.tenKhachHang || "-")}</td>
        <td>${escapeHtml(item.nguoiLienHe || "-")}</td>
        <td>${escapeHtml(item.tenNvkd || "-")}${privateNote}</td>
        <td class="cell-num">${tpl.fmtInt(item.tongSl)}${hoBadge}</td>
        <td class="cell-total">${tpl.fmtMoney(item.tongThanhToan)}</td>
        <td class="cell-actions">
          <div class="row-actions-group history-actions-group">
            <button type="button" class="btn btn-secondary btn-sm" data-hact="load">Mở sửa</button>
            <button type="button" class="btn btn-secondary btn-sm" data-hact="dup">Nhân bản</button>
            <button type="button" class="btn btn-primary btn-pdf btn-sm" data-hact="pdf">Xuất PDF</button>
            ${adminActions}
          </div>
        </td>
      </tr>`;
      })
      .join("");
  }

  function updateStatusPill(mode, msg) {
    state.syncMode = mode;
    const isOk = mode === "google-sheets";
    const pill = $("syncStatusPill");
    if (pill) {
      pill.textContent = msg;
      pill.className = "status-pill " + (isOk ? "connected" : "offline");
    }
    const dot = $("sysSyncDot");
    if (dot) {
      dot.className = "wb-sync-dot " + (isOk ? "connected" : "offline");
    }
  }

  async function loadInitialData() {
    if (!state.quote) {
      state.quote = createEmptyQuote(state.settings);
      fillFormFromQuote();
      renderItemsTable();
    }
    state.isAdmin = api.isAdminLoggedIn();
    syncAdminUi();
    updateStatusPill("local", "Đang tải dữ liệu...");
    try {
      const res = await api.bootstrap();
      buildProductIndex(res.products);
      state.settings = res.settings;
      if (state.settings && /^tp\.?\s*hà nội$/i.test(String(state.settings.dia_danh_ky || "").trim())) {
        state.settings.dia_danh_ky = "Hà Nội";
      }
      state.quotes = Array.isArray(res.quotes) ? res.quotes : [];
      state.isAdmin = api.isAdminLoggedIn();
      updateStatusPill(res.mode, res.message);

      if (api.isAdminLoggedIn()) {
        try {
          state.quotes = await api.fetchAdminQuotes();
          state.isAdmin = true;
        } catch (err) {
          if (err && err.unauthorized) {
            api.adminLogout();
            state.isAdmin = false;
            state.quotes = Array.isArray(res.quotes) ? res.quotes : [];
          } else {
            state.isAdmin = true;
          }
        }
      }

      // Restore draft or create new quote
      let draft = null;
      try {
        const raw = localStorage.getItem(cfg.STORAGE_KEYS.DRAFT_QUOTE);
        if (raw) draft = JSON.parse(raw);
      } catch {
        draft = null;
      }
      state.quote = draft && Array.isArray(draft.items) ? draft : createEmptyQuote(state.settings);
      if (state.quote && /^tp\.?\s*hà nội$/i.test(String(state.quote.diaDanhKy || "").trim())) {
        state.quote.diaDanhKy = "Hà Nội";
      }
      if (state.quote) {
        const emptyBank = !String(state.quote.tkTen || "").trim() && !String(state.quote.tkSo || "").trim();
        const needsPersonalSync = state.quote.hideVat && isCorporatePresetBankSo(state.quote.tkSo);
        if (emptyBank || needsPersonalSync) {
          const draftBank = getEffectiveBankPreset(state.quote.headerUnit, state.quote.hideVat);
          if (draftBank) {
            state.quote.tkTen = draftBank.tkTen || "";
            state.quote.tkSo = draftBank.tkSo || "";
          }
        }
      }
      const matchedExisting = state.quotes.find((x) => x.id === state.quote.id);
      if (matchedExisting) {
        state.lastSavedSignature = buildSignature(matchedExisting.payload || matchedExisting);
      } else if (state.quote && (!state.quote.soBg || /^\d{2}\/\d{2}\/\d{4}$/.test(String(state.quote.soBg).trim()))) {
        state.quote.soBg = defaultSoBg(state.quote.ngayBg);
      }
      if (state.quote && state.quote.soBg) {
        recordSoBgSequence(state.quote.soBg);
      }
      const rememberedRep = loadActiveRep();
      if (!state.quote.tenNvkd && rememberedRep && rememberedRep.ten) {
        state.quote.tenNvkd = rememberedRep.ten;
        state.quote.telNvkd = rememberedRep.tel || "";
        state.quote.emailNvkd = rememberedRep.email || "";
      } else if (state.quote.tenNvkd && !rememberedRep) {
        saveActiveRep({
          ten: state.quote.tenNvkd,
          tel: state.quote.telNvkd,
          email: state.quote.emailNvkd
        });
      }

      fillFormFromQuote();
      renderItemsTable();
      renderHistoryTable();
    } catch (err) {
      if (!state.quote) {
        state.quote = createEmptyQuote(state.settings);
        fillFormFromQuote();
        renderItemsTable();
      }
      updateStatusPill("offline-fallback", "Lỗi tải dữ liệu: " + err.message);
      showToast("Không tải được danh mục sản phẩm: " + err.message, "error");
    }
  }

  async function initConfigModal() {
    $("sheetLink").href = cfg.SPREADSHEET_URL;
    $("sheetLink").textContent = cfg.SPREADSHEET_URL;
    $("fAppsScriptUrl").value = api.getAppsScriptUrl();
    if (!$("gasCodePreview").value) {
      if (window.GAS_SOURCE_CODE) {
        $("gasCodePreview").value = window.GAS_SOURCE_CODE;
      } else {
        try {
          const resp = await fetch("./apps-script/Code.gs");
          if (resp.ok) $("gasCodePreview").value = await resp.text();
        } catch {
          $("gasCodePreview").value = "// Xem mã nguồn tại file apps-script/Code.gs trong thư mục dự án.";
        }
      }
    }
  }

  function bindEvents() {
    // Tabs (strictly top navigation tabs with data-tab)
    document.querySelectorAll(".tab-btn[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.tab;
        if (!tab || !$(`tab-${tab}`)) return;
        if (tab === "preview" && !state.isAdmin) {
          showToast("Chức năng Xem trước báo giá chỉ dành cho Admin", "error");
          return;
        }
        document.querySelectorAll(".tab-btn[data-tab]").forEach((b) => {
          b.classList.remove("active");
          b.setAttribute("aria-selected", "false");
        });
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        btn.setAttribute("aria-selected", "true");
        $(`tab-${tab}`).classList.add("active");
        if (tab === "preview") {
          readFormIntoQuote();
          renderTotalsAndPreview(true);
        } else if (tab === "history") {
          renderHistoryTable();
        }
      });
    });

    // Side preview toggle (Admin only)
    $("chkSidePreview").addEventListener("change", (e) => {
      if (!state.isAdmin) {
        e.target.checked = false;
        $("editorSplitLayout").classList.remove("with-side-preview");
        $("sidePreviewCard").style.display = "none";
        showToast("Chức năng Xem trước báo giá chỉ dành cho Admin", "error");
        return;
      }
      const on = e.target.checked;
      $("editorSplitLayout").classList.toggle("with-side-preview", on);
      $("sidePreviewCard").style.display = on ? "block" : "none";
      if (on) renderTotalsAndPreview(true);
    });

    $("btnRefreshPreview").addEventListener("click", () => renderTotalsAndPreview(true));

    // Form inputs live binding
    const formIds = [
      "fSoBg", "fNgayBg", "fHieuLucDen", "fVatPercent", "fPhiVanChuyen",
      "fTenKhachHang", "fNguoiLienHe", "fTelKh", "fDiaChi",
      "fTenNvkd", "fTelNvkd", "fEmailNvkd", "fGlobalDiscount", "fDiaDanhKy",
      "fGhiChu", "fDiaDiemGiaoHang", "fPtttTitle", "fPtttLine1", "fPtttLine2", "fTkTen", "fTkSo"
    ];

    formIds.forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener("input", () => {
        if (id === "fHieuLucDen") state.validityManuallyEdited = true;
        if (id === "fNgayBg") {
          if (!state.validityManuallyEdited) {
            const validDays = Number(state.settings.hieu_luc_ngay || 30);
            $("fHieuLucDen").value = addDaysIso($("fNgayBg").value, validDays);
          }
          const parsedSo = parseSoBgMatch($("fSoBg").value.trim());
          const targetDateKey = String($("fNgayBg").value || "").replace(/-/g, "");
          if (parsedSo && targetDateKey && parsedSo.dateKey !== targetDateKey) {
            $("fSoBg").value = defaultSoBg($("fNgayBg").value);
          }
        }
        if (id === "fGlobalDiscount") {
          $("quickDiscount").value = $("fGlobalDiscount").value;
        }
        if (id === "fVatPercent") {
          const v = $("fVatPercent").value || "10";
          if (/^Giá trên đã bao gồm VAT \(\d+%\)\.?$/i.test($("fGhiChu").value.trim())) {
            $("fGhiChu").value = `Giá trên đã bao gồm VAT (${v}%).`;
          } else if (/VAT\s*\(\d+%\)/i.test($("fGhiChu").value)) {
            $("fGhiChu").value = $("fGhiChu").value.replace(/VAT\s*\(\d+%\)/gi, `VAT (${v}%)`);
          }
        }
        readFormIntoQuote();
        if (id === "fVatPercent" && (state.quote.quoteType === "b2b" || state.quote.hideVat)) {
          renderItemsTable();
          return;
        }
        const custRule = CUSTOMER_FIELD_RULES.find((r) => r.inputId === id);
        if (custRule && el.classList.contains("is-invalid")) {
          setCustomerFieldError(custRule, custRule.validate(state.quote[custRule.key]));
        }
        if (["fTenNvkd", "fTelNvkd", "fEmailNvkd"].includes(id)) {
          saveActiveRep({
            ten: state.quote.tenNvkd,
            tel: state.quote.telNvkd,
            email: state.quote.emailNvkd
          });
          renderRepSelect();
        }
        if (["fPtttTitle", "fPtttLine1", "fPtttLine2", "fTkTen", "fTkSo"].includes(id)) {
          syncPresetHighlights();
        }
        if (id === "fTenKhachHang") {
          syncCustomerContractInfoBadge();
        }
        renderTotalsAndPreview();
      });
    });

    const btnQuoteContractInfo = $("btnQuoteCustomerContractInfo");
    if (btnQuoteContractInfo) {
      btnQuoteContractInfo.addEventListener("click", () => {
        readFormIntoQuote();
        if (
          !window.ContractHandoverManager ||
          typeof window.ContractHandoverManager.openCompanyIntakeForQuote !== "function"
        ) {
          showToast("Chưa tải xong module thông tin hợp đồng", "error");
          return;
        }
        window.ContractHandoverManager.openCompanyIntakeForQuote(
          state.quote,
          (savedRec, pickedProfile) => {
            if (!state.quote) return;
            state.quote.customerLegal = {
              id: savedRec.id || "",
              companyName: savedRec.companyName || "",
              mst: savedRec.mst || "",
              phone: savedRec.phone || "",
              address: savedRec.address || "",
              rep: savedRec.rep || "",
              position: savedRec.position || "Giám Đốc",
              authDoc: savedRec.authDoc || "",
              bank: savedRec.bank || ""
            };
            if (!String(state.quote.tenKhachHang || "").trim() && savedRec.companyName) {
              state.quote.tenKhachHang = savedRec.companyName;
              if ($("fTenKhachHang")) $("fTenKhachHang").value = savedRec.companyName;
            }
            if (pickedProfile) {
              if (!String(state.quote.nguoiLienHe || "").trim() && pickedProfile.contactName) {
                state.quote.nguoiLienHe = pickedProfile.contactName;
                if ($("fNguoiLienHe")) $("fNguoiLienHe").value = pickedProfile.contactName;
              }
              if (!String(state.quote.telKh || "").trim() && pickedProfile.contactPhone) {
                state.quote.telKh = pickedProfile.contactPhone;
                if ($("fTelKh")) $("fTelKh").value = pickedProfile.contactPhone;
              }
              if (!String(state.quote.diaChi || "").trim() && pickedProfile.deliveryAddress) {
                state.quote.diaChi = pickedProfile.deliveryAddress;
                if ($("fDiaChi")) $("fDiaChi").value = pickedProfile.deliveryAddress;
              }
            }
            saveDraftLocal();
            syncCustomerContractInfoBadge();
            renderTotalsAndPreview(true);
          }
        );
      });
    }

    const headerUnitSwitchEl = $("headerUnitSwitch");
    if (headerUnitSwitchEl) {
      headerUnitSwitchEl.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-header-unit]");
        if (!btn) return;
        switchHeaderUnit(btn.dataset.headerUnit);
      });
    }

    const quoteTypeSwitchEl = $("quoteTypeSwitch");
    if (quoteTypeSwitchEl) {
      quoteTypeSwitchEl.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-quote-type]");
        if (!btn) return;
        switchQuoteType(btn.dataset.quoteType);
      });
    }

    const b2bModeSwitchEl = $("b2bTotalModeSwitch");
    if (b2bModeSwitchEl) {
      b2bModeSwitchEl.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-b2b-total-mode]");
        if (!btn) return;
        state.quote.b2bOptionsMode = btn.dataset.b2bTotalMode === "options";
        syncQuoteTypeUi();
        renderTotalsAndPreview(true);
      });
    }

    const btnApplyAllB2bFees = $("btnApplyAllB2bFees");
    if (btnApplyAllB2bFees) {
      btnApplyAllB2bFees.addEventListener("click", () => {
        const fees = getDefaultB2bFeesFromInputs();
        state.quote.items.forEach((it) => {
          it.giaIn = fees.giaIn;
          it.giaHop = fees.giaHop;
          it.giaTui = fees.giaTui;
        });
        renderItemsTable();
        showToast("Đã áp dụng phí in, làm hộp, làm túi cho toàn bộ sản phẩm B2B", "success");
      });
    }

    if ($("fTelKh")) {
      $("fTelKh").addEventListener("blur", () => {
        const raw = $("fTelKh").value.trim();
        if (!raw) return;
        const telRule = CUSTOMER_FIELD_RULES.find((r) => r.key === "telKh");
        if (!telRule) return;
        const err = telRule.validate(raw);
        setCustomerFieldError(telRule, err);
        if (!err) {
          const clean = raw.replace(/[\s.\-]+/g, "");
          $("fTelKh").value = clean;
          state.quote.telKh = clean;
          saveDraftLocal();
        }
      });
    }

    const handleHideVatToggle = (checked) => {
      if ($("fHideVat")) $("fHideVat").checked = checked;
      if ($("fHideVatQuick")) $("fHideVatQuick").checked = checked;
      if ($("fGhiChu")) {
        const curNote = $("fGhiChu").value.trim();
        const vatPct = $("fVatPercent") ? ($("fVatPercent").value || "10") : "10";
        if (checked && /^Giá trên đã bao gồm VAT\s*\(\d+(?:[.,]\d+)?%\)\.?$/i.test(curNote)) {
          $("fGhiChu").value = "";
        } else if (!checked && !curNote && state.quote.quoteType !== "b2b") {
          $("fGhiChu").value = `Giá trên đã bao gồm VAT (${vatPct}%).`;
        }
      }
      if ($("fTkTen") && $("fTkSo")) {
        if (checked && cfg.HIDE_VAT_PERSONAL_BANK) {
          $("fTkTen").value = cfg.HIDE_VAT_PERSONAL_BANK.tkTen;
          $("fTkSo").value = cfg.HIDE_VAT_PERSONAL_BANK.tkSo;
        } else if (!checked && isPersonalHideVatBank($("fTkTen").value, $("fTkSo").value)) {
          const unitBank = getBankPresetForHeader(state.quote.headerUnit);
          if (unitBank) {
            $("fTkTen").value = unitBank.tkTen;
            $("fTkSo").value = unitBank.tkSo;
          }
        }
      }
      readFormIntoQuote();
      syncQuoteTypeUi();
      renderItemsTable();
      renderTotalsAndPreview(true);
      showToast(
        checked
          ? `Đã bật Gộp & ẩn VAT (${state.quote.vatPercent}%) — chuyển STK sang NGUYEN DUC ANH (VPBank 10082008)`
          : "Đã tắt Gộp & ẩn VAT — khôi phục STK đơn vị & dòng thuế VAT",
        "success"
      );
    };

    if ($("fHideVat")) {
      $("fHideVat").addEventListener("change", (e) => handleHideVatToggle(Boolean(e.target.checked)));
    }
    if ($("fHideVatQuick")) {
      $("fHideVatQuick").addEventListener("change", (e) => handleHideVatToggle(Boolean(e.target.checked)));
    }

    if ($("fHideDiscount")) {
      $("fHideDiscount").addEventListener("change", () => {
        readFormIntoQuote();
        renderTotalsAndPreview(true);
      });
    }

    if ($("fHideRetailPrice")) {
      $("fHideRetailPrice").addEventListener("change", () => {
        readFormIntoQuote();
        renderTotalsAndPreview(true);
      });
    }

    const repSelectEl = $("fRepSelect");
    if (repSelectEl) {
      repSelectEl.addEventListener("change", () => {
        const val = repSelectEl.value;
        if (val === "__new__") {
          $("fTenNvkd").value = "";
          $("fTelNvkd").value = "";
          $("fEmailNvkd").value = "";
          saveActiveRep(null);
          readFormIntoQuote();
          renderRepSelect();
          renderTotalsAndPreview(true);
          $("fTenNvkd").focus();
          return;
        }
        const rep = loadSavedReps().find((r) => r.id === val);
        if (!rep) return;
        $("fTenNvkd").value = rep.ten || "";
        $("fTelNvkd").value = rep.tel || "";
        $("fEmailNvkd").value = rep.email || "";
        saveActiveRep(rep);
        readFormIntoQuote();
        renderRepSelect();
        renderTotalsAndPreview(true);
      });
    }

    const ptttGroup = $("ptttPresetGroup");
    if (ptttGroup) {
      ptttGroup.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-pttt-preset]");
        if (!btn) return;
        const preset = (cfg.PAYMENT_PRESETS || []).find((p) => p.key === btn.dataset.ptttPreset);
        if (!preset) return;
        $("fPtttTitle").value = preset.title;
        $("fPtttLine1").value = preset.line1;
        $("fPtttLine2").value = preset.line2 || "";
        readFormIntoQuote();
        syncPresetHighlights();
        renderTotalsAndPreview(true);
      });
    }

    $("btnApplyAllDiscount").addEventListener("click", () => {
      const ck = Number($("fGlobalDiscount").value) || 0;
      state.quote.chietKhauMacDinh = ck;
      let appliedCount = 0;
      state.quote.items.forEach((it) => {
        if (Number(it.giaLe) > 0) {
          it.ck = ck;
          it.giaBan = calcGiaBan(it.giaLe, ck);
          appliedCount++;
        }
      });
      renderItemsTable();
      showToast(`Đã áp dụng chiết khấu ${ck}% cho ${appliedCount} dòng có giá lẻ`, "success");
    });

    // Quick add autocomplete
    const quickInput = $("quickSearch");
    quickInput.addEventListener("input", () => renderAutocomplete(quickInput.value));
    quickInput.addEventListener("focus", () => {
      if (quickInput.value.trim()) renderAutocomplete(quickInput.value);
    });
    quickInput.addEventListener("keydown", (e) => {
      const box = $("quickAutocomplete");
      const isOpen = box.classList.contains("open");
      if (e.key === "ArrowDown" && isOpen) {
        e.preventDefault();
        state.acActiveIdx = Math.min(state.acMatches.length - 1, state.acActiveIdx + 1);
      } else if (e.key === "ArrowUp" && isOpen) {
        e.preventDefault();
        state.acActiveIdx = Math.max(0, state.acActiveIdx - 1);
      } else if (e.key === "Escape") {
        box.classList.remove("open");
        quickInput.setAttribute("aria-expanded", "false");
        return;
      } else if (e.key === "Enter") {
        e.preventDefault();
        const exact = findProductByCode(quickInput.value);
        if (exact) {
          addProductFromQuickBar(exact);
        } else if (isOpen && state.acActiveIdx >= 0 && state.acMatches[state.acActiveIdx]) {
          addProductFromQuickBar(state.acMatches[state.acActiveIdx]);
        } else {
          addProductFromQuickBar(null);
        }
        return;
      } else {
        return;
      }

      box.querySelectorAll(".ac-item").forEach((el, idx) => {
        const isCurrent = idx === state.acActiveIdx;
        el.classList.toggle("active", isCurrent);
        el.setAttribute("aria-selected", isCurrent ? "true" : "false");
        if (isCurrent) el.scrollIntoView({ block: "nearest" });
      });
    });

    $("quickAutocomplete").addEventListener("click", (e) => {
      const itemEl = e.target.closest(".ac-item");
      if (!itemEl) return;
      const idx = Number(itemEl.dataset.acIdx);
      if (state.acMatches[idx]) addProductFromQuickBar(state.acMatches[idx]);
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest(".autocomplete-wrap")) {
        $("quickAutocomplete").classList.remove("open");
        $("quickSearch").setAttribute("aria-expanded", "false");
      }
    });

    $("btnQuickAdd").addEventListener("click", () => addProductFromQuickBar(null));

    const addExternalProductRow = () => {
      state.quote.items.push({
        msp: "",
        ten: "",
        bo: "",
        hoaVan: "",
        tenB2b: "",
        dvt: "Cái",
        sl: 1,
        giaLe: 0,
        ck: 0,
        giaBan: 0,
        giaIn: 0,
        giaHop: 0,
        giaTui: 0,
        customImage: "",
        hideImage: false,
        isExternal: true,
        matched: true
      });
      renderItemsTable();
      const newIdx = state.quote.items.length - 1;
      const newRow = document.querySelector(`#itemsTbody tr[data-idx="${newIdx}"]`);
      if (newRow) {
        newRow.scrollIntoView({ behavior: "smooth", block: "nearest" });
        const nameField = newRow.querySelector(
          state.quote.quoteType === "b2b" ? '[data-field="tenB2b"]' : '[data-field="ten"]'
        );
        if (nameField) nameField.focus();
      }
    };

    $("btnAddBlankRow").addEventListener("click", addExternalProductRow);
    const btnAddExtBottom = $("btnAddExternalRowBottom");
    if (btnAddExtBottom) {
      btnAddExtBottom.addEventListener("click", addExternalProductRow);
    }

    $("btnClearItems").addEventListener("click", () => {
      if (!state.quote.items.length) return;
      if (confirm("Xóa toàn bộ danh sách sản phẩm trong báo giá hiện tại?")) {
        state.quote.items = [];
        renderItemsTable();
      }
    });

    // Table row editing & actions
    const tbody = $("itemsTbody");
    tbody.addEventListener("input", (e) => {
      const tr = e.target.closest("tr[data-idx]");
      if (!tr) return;
      const idx = Number(tr.dataset.idx);
      const field = e.target.dataset.field;
      const item = state.quote.items[idx];
      if (!item || !field) return;

      if (field === "sl") {
        item.sl = Math.max(0, Number(e.target.value) || 0);
      } else if (field === "giaLe") {
        item.giaLe = Math.max(0, Number(e.target.value) || 0);
        item.giaBan = calcGiaBan(item.giaLe, item.ck);
        tr.querySelector('[data-field="giaBan"]').value = item.giaBan;
      } else if (field === "ck") {
        item.ck = Number(e.target.value) || 0;
        item.giaBan = calcGiaBan(item.giaLe, item.ck);
        tr.querySelector('[data-field="giaBan"]').value = item.giaBan;
      } else if (field === "giaBan") {
        item.giaBan = Math.max(0, Number(e.target.value) || 0);
        if (item.giaLe > 0) {
          item.ck = Number(((1 - item.giaBan / item.giaLe) * 100).toFixed(2));
          tr.querySelector('[data-field="ck"]').value = item.ck;
        }
      } else if (field === "giaIn" || field === "giaHop" || field === "giaTui") {
        item[field] = Math.max(0, Math.round(Number(e.target.value) || 0));
      } else if (field === "tenB2b") {
        item.tenB2b = e.target.value;
        if (item.isExternal || !String(item.ten || "").trim()) {
          item.ten = e.target.value;
        }
      } else if (field === "ten" || field === "bo" || field === "hoaVan") {
        item[field] = e.target.value;
        item.tenB2b = tpl.composeB2bProductName(Object.assign({}, item, { tenB2b: "" }));
      } else {
        item[field] = e.target.value;
        if (field === "msp") {
          const noteEl = tr.querySelector("[data-dmsx-note]");
          if (noteEl) {
            noteEl.innerHTML = renderDmsxBadge(item.msp, { compact: true, isExternal: Boolean(item.isExternal) });
          }
        }
      }

      if (state.quote.quoteType === "b2b") {
        const donGiaB2b =
          (Number(item.giaBan) || 0) +
          Math.max(0, Math.round(Number(item.giaIn) || 0)) +
          Math.max(0, Math.round(Number(item.giaHop) || 0)) +
          Math.max(0, Math.round(Number(item.giaTui) || 0));
        const vatRate = Number(state.quote.vatPercent != null ? state.quote.vatPercent : 10);
        const thanhTienB2b = Math.round((Number(item.sl) || 0) * donGiaB2b);
        const tongCongB2b = Math.round(thanhTienB2b * (1 + vatRate / 100));
        const unitCell = tr.querySelector(".b2b-unit-cell");
        if (unitCell) unitCell.textContent = donGiaB2b === 0 ? "-" : tpl.fmtMoney(donGiaB2b);
        tr.querySelector(".line-total-cell").textContent =
          item.sl === 0 || tongCongB2b === 0 ? "-" : tpl.fmtMoney(tongCongB2b);
      } else {
        const vatRate = Number(state.quote.vatPercent != null ? state.quote.vatPercent : 10);
        const vatFactor = 1 + vatRate / 100;
        const giaLeNum = Math.max(0, Number(item.giaLe) || 0);
        const giaBanNum = Math.max(0, Number(item.giaBan) || 0);
        const ckNum = Number(item.ck) || 0;
        const giaLeCoVat = Math.round(giaLeNum * vatFactor);
        const giaBanCoVat = giaLeNum > 0 && giaBanNum === Math.round(giaLeNum * (1 - ckNum / 100))
          ? Math.round(giaLeCoVat * (1 - ckNum / 100))
          : Math.round(giaBanNum * vatFactor);
        const effectiveUnit = state.quote.hideVat ? giaBanCoVat : giaBanNum;
        const lineTotal = Math.round((Number(item.sl) || 0) * effectiveUnit);
        const vatPrevEl = tr.querySelector("[data-vat-unit-preview]");
        if (vatPrevEl) {
          vatPrevEl.textContent = giaBanCoVat > 0 ? `Xuất: ${tpl.fmtMoney(giaBanCoVat)}` : "";
        }
        tr.querySelector(".line-total-cell").textContent =
          item.sl === 0 || lineTotal === 0 ? "-" : tpl.fmtMoney(lineTotal);
      }
      renderTotalsAndPreview();
    });

    tbody.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target.dataset.field === "msp") {
        e.preventDefault();
        const tr = e.target.closest("tr[data-idx]");
        if (tr) applyProductToRow(Number(tr.dataset.idx), e.target.value);
      }
    });

    tbody.addEventListener("change", (e) => {
      if (e.target.dataset.field === "msp") {
        const tr = e.target.closest("tr[data-idx]");
        if (tr) applyProductToRow(Number(tr.dataset.idx), e.target.value);
      }
    });

    // Handle broken remote product images cleanly
    tbody.addEventListener(
      "error",
      (e) => {
        const img = e.target;
        if (!img || !img.matches || !img.matches("img[data-thumb-img]")) return;
        const thumbBox = img.closest(".thumb-box");
        const thumbCell = img.closest(".thumb-cell");
        if (thumbBox) {
          thumbBox.classList.add("is-missing");
          img.outerHTML = `<span class="thumb-empty">Lỗi ảnh</span>`;
        }
        if (thumbCell) {
          const uploadBtn = thumbCell.querySelector('.thumb-btn[data-action="upload-img"]');
          if (uploadBtn) {
            uploadBtn.classList.add("is-missing-cta");
            const lbl = uploadBtn.querySelector("span");
            if (lbl) lbl.textContent = "Tải ảnh";
          }
        }
      },
      true
    );

    tbody.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const tr = btn.closest("tr[data-idx]");
      if (!tr) return;
      const idx = Number(tr.dataset.idx);
      const act = btn.dataset.action;

      if (act === "upload-img") {
        const fileInput = $("rowImageFileInput");
        if (!fileInput) return;
        state.uploadTargetIdx = idx;
        fileInput.value = "";
        fileInput.click();
      } else if (act === "reset-img") {
        if (state.quote.items[idx]) {
          state.quote.items[idx].customImage = "";
          state.quote.items[idx].hideImage = false;
          renderItemsTable();
          showToast("Đã khôi phục ảnh mặc định theo mã sản phẩm");
        }
      } else if (act === "hide-img") {
        if (state.quote.items[idx]) {
          state.quote.items[idx].customImage = "";
          state.quote.items[idx].hideImage = true;
          renderItemsTable();
          showToast("Đã ẩn ảnh mặc định (có thể bấm Tải MQT để tải ảnh maket in ấn)");
        }
      } else if (act === "del") {
        state.quote.items.splice(idx, 1);
        renderItemsTable();
      } else if (act === "up" && idx > 0) {
        const tmp = state.quote.items[idx - 1];
        state.quote.items[idx - 1] = state.quote.items[idx];
        state.quote.items[idx] = tmp;
        renderItemsTable();
      } else if (act === "down" && idx < state.quote.items.length - 1) {
        const tmp = state.quote.items[idx + 1];
        state.quote.items[idx + 1] = state.quote.items[idx];
        state.quote.items[idx] = tmp;
        renderItemsTable();
      }
    });

    const rowImgInput = $("rowImageFileInput");
    if (rowImgInput) {
      rowImgInput.addEventListener("change", async (e) => {
        const file = e.target.files && e.target.files[0];
        const targetIdx = state.uploadTargetIdx;
        state.uploadTargetIdx = -1;
        e.target.value = "";
        if (!file || targetIdx < 0 || !state.quote.items[targetIdx]) return;
        if (file.type && !file.type.startsWith("image/")) {
          showToast("Vui lòng chọn tệp hình ảnh (PNG, JPG, WebP...)", "error");
          return;
        }
        try {
          const dataUri = await compressImageFileToDataUri(file);
          state.quote.items[targetIdx].customImage = dataUri;
          state.quote.items[targetIdx].hideImage = false;
          renderItemsTable();
          showToast(
            state.quote.quoteType === "b2b" ? "Đã tải lên ảnh maket (MQT) sản phẩm" : "Đã cập nhật ảnh sản phẩm",
            "success"
          );
        } catch (err) {
          showToast("Không thể tải ảnh: " + (err && err.message ? err.message : "lỗi tệp"), "error");
        }
      });
    }

    // Export, Print, Save, New
    $("btnExportHtml").addEventListener("click", () => exportHtmlFile());
    $("btnExportHtml2").addEventListener("click", () => exportHtmlFile());
    $("btnExportHtml3").addEventListener("click", () => exportHtmlFile());
    $("btnExportExcel").addEventListener("click", (e) => exportExcelFile(null, e.currentTarget));
    $("btnExportExcel2").addEventListener("click", (e) => exportExcelFile(null, e.currentTarget));
    $("btnExportExcel3").addEventListener("click", (e) => exportExcelFile(null, e.currentTarget));
    $("btnPrintPdf").addEventListener("click", () => printQuotePdf());
    $("btnExportPdf2").addEventListener("click", () => printQuotePdf());
    $("btnPrintPdf2").addEventListener("click", () => printQuotePdf());

    $("btnNewQuote").addEventListener("click", () => {
      const currentType = state.quote && state.quote.quoteType === "b2b" ? "b2b" : "standard";
      const currentUnit = (state.quote && state.quote.headerUnit) || "minhlong";
      state.validityManuallyEdited = false;
      state.lastSavedSignature = null;
      state.quote = createEmptyQuote(state.settings, currentType, currentUnit);
      fillFormFromQuote();
      renderItemsTable();
      showToast(currentType === "b2b" ? "Đã tạo form báo giá B2B mới" : "Đã tạo form báo giá mới");
    });

    $("btnSaveQuote").addEventListener("click", async () => {
      readFormIntoQuote();
      renderTotalsAndPreview(true);
      const versionCheck = prepareQuoteVersionForSave();
      if (!versionCheck.shouldSave) {
        showToast("Báo giá chưa có thay đổi so với bản đã lưu");
        return;
      }
      saveDraftLocal();
      recordSoBgSequence(state.quote.soBg);
      const btn = $("btnSaveQuote");
      btn.disabled = true;
      try {
        const res = await api.saveQuote(state.quote);
        state.lastSavedSignature = buildSignature(state.quote);
        if (res && Array.isArray(res.quotes)) {
          state.quotes = res.quotes;
          renderHistoryTable();
        }
        const isBranched = Boolean(versionCheck.branchedNew || (res && res.createdNew));
        showToast(
          res.synced
            ? (isBranched ? "Đã lưu thành 1 bản báo giá mới trên Google Sheets!" : "Đã lưu báo giá lên Google Sheets!")
            : (isBranched ? "Đã lưu thành 1 bản báo giá mới trong lịch sử!" : "Đã lưu báo giá thành công!"),
          "success"
        );
      } catch (err) {
        showToast("Lỗi lưu Google Sheets: " + err.message, "error");
      } finally {
        btn.disabled = false;
      }
    });

    const btnSaveRepLocal = $("btnSaveRepLocal");
    if (btnSaveRepLocal) {
      btnSaveRepLocal.addEventListener("click", () => {
        readFormIntoQuote();
        if (!state.quote.tenNvkd) {
          showToast("Vui lòng nhập Tên NVKD trước khi lưu", "error");
          $("fTenNvkd").focus();
          return;
        }
        const saved = upsertSavedRep({
          ten: state.quote.tenNvkd,
          tel: state.quote.telNvkd,
          email: state.quote.emailNvkd
        });
        if (saved) {
          showToast(`Đã lưu & ghi nhớ NVKD "${saved.ten}" trên máy này`, "success");
        }
      });
    }

    const btnDeleteRepLocal = $("btnDeleteRepLocal");
    if (btnDeleteRepLocal) {
      btnDeleteRepLocal.addEventListener("click", () => {
        const sel = $("fRepSelect");
        if (!sel || sel.value === "__new__") return;
        const reps = loadSavedReps();
        const target = reps.find((r) => r.id === sel.value);
        if (!target) return;
        const remaining = reps.filter((r) => r.id !== target.id);
        saveSavedReps(remaining);
        const active = loadActiveRep();
        if (active && active.id === target.id) {
          saveActiveRep(null);
        }
        renderRepSelect();
        showToast(`Đã xóa NVKD "${target.ten}" khỏi máy này`);
      });
    }

    // Modals: close button, backdrop click, and Escape key
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $(btn.dataset.closeModal).classList.remove("open");
      });
    });

    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) {
          backdrop.classList.remove("open");
        }
      });
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        document.querySelectorAll(".modal-backdrop.open").forEach((modal) => {
          modal.classList.remove("open");
        });
      }
    });

    $("btnOpenBulk").addEventListener("click", () => {
      $("bulkModal").classList.add("open");
      $("bulkTextarea").focus();
    });

    $("btnProcessBulk").addEventListener("click", () => {
      const raw = $("bulkTextarea").value;
      const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (!lines.length) {
        showToast("Chưa có dòng nào để thêm", "error");
        return;
      }
      let added = 0;
      const missing = [];
      const ck = Number(state.quote.chietKhauMacDinh || 0);

      for (const line of lines) {
        const parts = line.split(/[\t,; ]+/).filter(Boolean);
        const msp = parts[0];
        const qty = parts[1] != null && !Number.isNaN(Number(parts[1])) ? Number(parts[1]) : 1;
        const found = findProductByCode(msp);
        if (found) {
          state.quote.items.push(makeQuoteItem(found, qty, ck));
          added++;
        } else {
          const fees = getDefaultB2bFeesFromInputs();
          missing.push(msp);
          state.quote.items.push({
            msp,
            ten: "",
            bo: "",
            hoaVan: "",
            tenB2b: "",
            dvt: "Cái",
            sl: qty,
            giaLe: 0,
            ck,
            giaBan: 0,
            giaIn: fees.giaIn,
            giaHop: fees.giaHop,
            giaTui: fees.giaTui,
            customImage: "",
            hideImage: false,
            matched: false
          });
        }
      }

      $("bulkModal").classList.remove("open");
      $("bulkTextarea").value = "";
      renderItemsTable();
      if (missing.length) {
        showToast(`Đã thêm ${added} mã khớp; ${missing.length} mã chưa thấy: ${missing.slice(0, 3).join(", ")}`, "error");
      } else {
        showToast(`Đã thêm ${added} sản phẩm vào báo giá`, "success");
      }
    });

    $("btnOpenConfig").addEventListener("click", async () => {
      await initConfigModal();
      $("configModal").classList.add("open");
    });

    $("btnSyncNow").addEventListener("click", loadInitialData);

    $("btnTestScript").addEventListener("click", async () => {
      const url = $("fAppsScriptUrl").value.trim();
      const resultEl = $("scriptTestResult");
      resultEl.classList.remove("is-success", "is-error");
      resultEl.textContent = "Đang kiểm tra kết nối...";
      try {
        const res = await api.testConnection(url);
        resultEl.textContent = `Kết nối thành công! Sheet "${res.spreadsheetName}" (${res.productCount} sản phẩm).`;
        resultEl.classList.add("is-success");
      } catch (err) {
        resultEl.textContent = `Lỗi kết nối: ${err.message}`;
        resultEl.classList.add("is-error");
      }
    });

    $("btnSaveScriptUrl").addEventListener("click", async () => {
      api.setAppsScriptUrl($("fAppsScriptUrl").value.trim());
      $("configModal").classList.remove("open");
      await loadInitialData();
      showToast("Đã cập nhật URL Apps Script", "success");
    });

    $("btnCopyGasCode").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText($("gasCodePreview").value);
        showToast("Đã sao chép mã Code.gs", "success");
      } catch {
        $("gasCodePreview").select();
        document.execCommand("copy");
        showToast("Đã sao chép mã Code.gs", "success");
      }
    });

    // Topbar Admin Toggle & Modal Login
    $("btnAdminToggle").addEventListener("click", () => {
      if (state.isAdmin) {
        doAdminLogout();
      } else {
        openAdminLoginModal();
      }
    });

    $("adminModalForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const pwdInput = $("fAdminModalPassword");
      const errEl = $("adminModalError");
      const btn = $("btnAdminModalSubmit");
      errEl.style.display = "none";
      btn.disabled = true;
      btn.textContent = "Đang kiểm tra...";
      try {
        const res = await api.adminLogin(pwdInput.value);
        state.isAdmin = true;
        state.quotes = res.quotes || [];
        pwdInput.value = "";
        $("adminLoginModal").classList.remove("open");
        syncAdminUi();
        renderHistoryTable();
        renderTotalsAndPreview(true);
        showToast(`Đã mở quyền Admin (${state.quotes.length} báo giá đã lưu)`, "success");
      } catch (err) {
        state.isAdmin = false;
        errEl.textContent = err.message || "Mật khẩu Admin không đúng";
        errEl.style.display = "block";
      } finally {
        btn.disabled = false;
        btn.textContent = "Đăng nhập";
      }
    });

    $("btnAdminLogout").addEventListener("click", doAdminLogout);

    $("btnRefreshQuotes").addEventListener("click", async () => {
      const btn = $("btnRefreshQuotes");
      btn.disabled = true;
      try {
        state.quotes = state.isAdmin
          ? await api.fetchAdminQuotes()
          : await api.fetchPublicQuotes();
        renderHistoryTable();
        showToast("Đã tải lại danh sách báo giá", "success");
      } catch (err) {
        if (state.isAdmin && err && err.unauthorized) {
          api.adminLogout();
          state.isAdmin = false;
          syncAdminUi();
          state.quotes = await api.fetchPublicQuotes();
          renderHistoryTable();
        }
        showToast(err.message, "error");
      } finally {
        btn.disabled = false;
      }
    });

    $("btnOpenChangePwd").addEventListener("click", () => {
      $("fCurrAdminPwd").value = "";
      $("fNewAdminPwd").value = "";
      $("fConfirmAdminPwd").value = "";
      $("changePwdError").style.display = "none";
      $("changePwdModal").classList.add("open");
      $("fCurrAdminPwd").focus();
    });

    $("changePwdForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const curr = $("fCurrAdminPwd").value;
      const next = $("fNewAdminPwd").value.trim();
      const confirmPwd = $("fConfirmAdminPwd").value.trim();
      const errEl = $("changePwdError");
      const btn = $("btnSaveAdminPwd");

      errEl.style.display = "none";
      if (next.length < 4) {
        errEl.textContent = "Mật khẩu mới phải có ít nhất 4 ký tự";
        errEl.style.display = "block";
        return;
      }
      if (next !== confirmPwd) {
        errEl.textContent = "Mật khẩu nhập lại không khớp";
        errEl.style.display = "block";
        return;
      }

      btn.disabled = true;
      try {
        await api.changeAdminPassword(curr, next);
        $("changePwdModal").classList.remove("open");
        showToast("Đã đổi mật khẩu Admin thành công!", "success");
      } catch (err) {
        errEl.textContent = err.message || "Không thể đổi mật khẩu";
        errEl.style.display = "block";
      } finally {
        btn.disabled = false;
      }
    });

    // History search & actions
    $("historySearch").addEventListener("input", renderHistoryTable);

    // Workbench Collapsible Drawers & Popover Outside-Click Dismiss
    const wireDrawerToggle = (btnId, drawerId) => {
      const btn = $(btnId);
      const drawer = $(drawerId);
      if (!btn || !drawer) return;
      btn.addEventListener("click", () => {
        const nextOpen = drawer.hidden;
        drawer.hidden = !nextOpen;
        btn.setAttribute("aria-expanded", String(nextOpen));
        btn.classList.toggle("is-open", nextOpen);
      });
    };
    wireDrawerToggle("btnToggleMetaDrawer", "metaNvkdDrawer");
    wireDrawerToggle("btnToggleTermsDrawer", "termsDrawer");

    document.addEventListener("click", (e) => {
      document.querySelectorAll("details.wb-popover[open]").forEach((pop) => {
        if (!pop.contains(e.target) || e.target.closest(".wb-menu-item")) {
          pop.removeAttribute("open");
        }
      });
    });

    // Global keyboard shortcut: `/` or `Ctrl+K` / `Cmd+K` focuses product quickSearch (or historySearch on History tab)
    document.addEventListener("keydown", (e) => {
      if (document.querySelector(".modal-backdrop.open")) return;
      const isCmdK = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k";
      const tag = (e.target && e.target.tagName) || "";
      const isEditable =
        tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable);
      const isSlash = !isEditable && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === "/";

      if (!isCmdK && !isSlash) return;
      e.preventDefault();

      const focusCleanly = (inputEl) => {
        if (!inputEl) return;
        if (isSlash) {
          const ac = new AbortController();
          inputEl.addEventListener(
            "beforeinput",
            (ev) => {
              if (ev.data === "/") ev.preventDefault();
            },
            { signal: ac.signal }
          );
          setTimeout(() => ac.abort(), 80);
        }
        inputEl.focus();
        inputEl.select();
      };

      const histTabActive = $("tab-history") && $("tab-history").classList.contains("active");
      if (histTabActive && $("historySearch")) {
        focusCleanly($("historySearch"));
        return;
      }
      const editorBtn = $("tabBtnEditor");
      if (editorBtn && !editorBtn.classList.contains("active")) {
        editorBtn.click();
      }
      focusCleanly($("quickSearch"));
    });
    $("historyTbody").addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-hact]");
      if (!btn) return;
      const tr = btn.closest("tr[data-qid]");
      if (!tr) return;
      const id = tr.dataset.qid;
      const visibleQuotes = state.isAdmin ? state.quotes : api.filterPublicQuotes(state.quotes);
      const record = visibleQuotes.find((q) => q.id === id);
      if (!record) return;
      const act = btn.dataset.hact;

      if ((act === "excel" || act === "del" || act === "contract" || act === "handover") && !state.isAdmin) {
        showToast("Chức năng này chỉ dành cho Admin", "error");
        return;
      }

      if (act === "load") {
        state.quote = JSON.parse(JSON.stringify(record.payload || record));
        state.lastSavedSignature = buildSignature(state.quote);
        fillFormFromQuote();
        renderItemsTable();
        document.querySelector('.tab-btn[data-tab="editor"]').click();
        showToast(`Đã mở báo giá ${record.soBg} (khi chỉnh sửa sẽ lưu thành bản mới)`);
      } else if (act === "dup") {
        const copy = JSON.parse(JSON.stringify(record.payload || record));
        copy.id = newQuoteId();
        copy.ngayBg = isoToday();
        copy.soBg = defaultSoBg(copy.ngayBg);
        copy.hieuLucDen = addDaysIso(copy.ngayBg, Number(state.settings.hieu_luc_ngay || 30));
        state.quote = copy;
        state.lastSavedSignature = null;
        fillFormFromQuote();
        renderItemsTable();
        document.querySelector('.tab-btn[data-tab="editor"]').click();
        showToast("Đã nhân bản sang báo giá mới", "success");
      } else if (act === "pdf") {
        printQuotePdf(record.payload || record);
      } else if (act === "contract") {
        if (window.ContractHandoverManager) {
          window.ContractHandoverManager.openContractModal(record);
        }
      } else if (act === "handover") {
        if (window.ContractHandoverManager) {
          window.ContractHandoverManager.openHandoverModal(record);
        }
      } else if (act === "html") {
        exportHtmlFile(record.payload || record);
      } else if (act === "excel") {
        exportExcelFile(record.payload || record, btn);
      } else if (act === "del") {
        if (!confirm(`Xóa báo giá "${record.soBg} - ${record.tenKhachHang}"?`)) return;
        try {
          const res = await api.deleteQuote(id);
          state.quotes = res.quotes;
          renderHistoryTable();
          showToast("Đã xóa báo giá", "success");
        } catch (err) {
          showToast("Lỗi xóa trên Google Sheets: " + err.message, "error");
        }
      }
    });
  }

  window.getCurrentQuoteForStockCheck = () => state.quote;
  window.onHandoverBatchesUpdated = () => renderHistoryTable();

  document.addEventListener("DOMContentLoaded", () => {
    bindEvents();
    loadInitialData();
  });
})();
