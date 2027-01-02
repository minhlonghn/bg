(function () {
  "use strict";

  const params = new URLSearchParams(window.location.search);
  try {
    sessionStorage.removeItem("ml_prefer_desktop");
  } catch {
    // ignore
  }

  const cfg = window.APP_CONFIG;
  const tpl = window.QuotationTemplate;
  const api = window.SheetsAPI;
  const vqr = window.VietQR;
  const xlsxExp = window.ExcelExporter;
  const chm = window.ContractHandoverManager;

  const FALLBACK_SVG_LIGHT =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="none"><circle cx="24" cy="24" r="24" fill="#ECECEF"/><path d="M15 21h18v3.5a9 9 0 0 1-18 0V21Z" stroke="#66656B" stroke-width="1.9"/><path d="M33 22h2a2.2 2.2 0 0 1 0 4.4H32.6" stroke="#66656B" stroke-width="1.9"/><path d="M17 32.5h14" stroke="#66656B" stroke-width="1.9" stroke-linecap="round"/></svg>'
    );

  const state = {
    activeTab: params.get("tab") || "quote",
    products: [],
    productMap: new Map(),
    searchIndex: [],
    quotes: [],
    isAdmin: false,
    historySyncedOnce: false,
    settings: Object.assign({}, cfg.DEFAULT_SETTINGS),
    quote: null,
    boFilter: "",
    editingIdx: -1,
    isCreatingExternal: false,
    editingCustomImage: "",
    activeDocQuote: null,
    activeDocQuoteId: "",
    mobileContractData: null,
    mobileHandoverData: null,
    mobileHoDeliveryEdited: false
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
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function addDaysIso(iso, days) {
    const parts = String(iso || "").split("-").map(Number);
    if (parts.length !== 3) return "";
    const dt = new Date(parts[0], parts[1] - 1, parts[2]);
    dt.setDate(dt.getDate() + (Number(days) || 30));
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  }

  function showToast(msg) {
    const el = $("mToast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 2700);
  }

  function compressImageFileToDataUri(file, maxSize = 540, quality = 0.86) {
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const srcW = img.naturalWidth || img.width || maxSize;
          const srcH = img.naturalHeight || img.height || maxSize;
          const scale = Math.min(1, maxSize / Math.max(srcW, srcH));
          const w = Math.max(1, Math.round(srcW * scale));
          const h = Math.max(1, Math.round(srcH * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(objectUrl);
          resolve(canvas.toDataURL("image/jpeg", quality));
        } catch (err) {
          URL.revokeObjectURL(objectUrl);
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("Không đọc được tệp ảnh"));
      };
      img.src = objectUrl;
    });
  }

  function buildProductIndex(products) {
    state.products = Array.isArray(products) ? products : [];
    state.productMap = new Map();
    state.searchIndex = [];
    for (const p of state.products) {
      const msp = String(p.msp || "").trim();
      if (!msp) continue;
      const item = {
        msp,
        ten: String(p.ten || ""),
        bo: String(p.bo || ""),
        hoaVan: String(p.hoaVan || ""),
        dvt: String(p.dvt || "Cái"),
        cl: String(p.cl || "L1"),
        gia: Number(p.gia) || 0
      };
      state.productMap.set(msp.toUpperCase(), item);
      state.searchIndex.push({
        item,
        mspUpper: msp.toUpperCase(),
        boUpper: item.bo.toUpperCase(),
        blob: foldVi(`${msp} ${item.ten} ${item.bo} ${item.hoaVan}`)
      });
    }
  }

  function getUnitLabel(key) {
    const preset = (cfg.HEADER_PRESETS || []).find((h) => h.key === key);
    return preset ? preset.label : "Minh Long I";
  }

  function getBankPreset(unit) {
    const list = cfg.BANK_PRESETS || [];
    return list.find((b) => b.key === unit) || list[0] || null;
  }

  function getEffectiveBankPreset(unit, hideVat) {
    if (hideVat && cfg.HIDE_VAT_PERSONAL_BANK) {
      return cfg.HIDE_VAT_PERSONAL_BANK;
    }
    return getBankPreset(unit);
  }

  function isCorporatePresetBankSo(tkSo) {
    const s = String(tkSo || "").trim();
    if (!s) return true;
    const list = cfg.BANK_PRESETS || [];
    return list.some(
      (p) =>
        (p.accountNo && s.includes(String(p.accountNo))) ||
        (p.tkSo && s.toLowerCase() === String(p.tkSo).trim().toLowerCase())
    );
  }

  function calcGiaBan(giaLe, ck) {
    return Math.round((Number(giaLe) || 0) * (1 - (Number(ck) || 0) / 100));
  }

  function nextSoBgForToday(today) {
    const cleanDate = String(today || isoToday()).replace(/-/g, "");
    try {
      const key = cfg.STORAGE_KEYS.SO_BG_SEQ_LOCAL || "ml_so_bg_seq_v1";
      const map = JSON.parse(localStorage.getItem(key) || "{}");
      const prev = Number(map[cleanDate]) || 0;
      const seq = prev + (prev === 0 ? 3 : 2);
      map[cleanDate] = seq;
      localStorage.setItem(key, JSON.stringify(map));
      return `BG${cleanDate}/ML-${String(seq).padStart(2, "0")}`;
    } catch {
      return `BG${cleanDate}/ML-01`;
    }
  }

  function makeQuoteItem(product, sl, ck) {
    const discount = ck != null ? Number(ck) : Number((state.quote && state.quote.chietKhauMacDinh) || 10);
    const giaLe = Number(product.gia) || 0;
    return {
      msp: product.msp,
      ten: product.ten,
      bo: product.bo,
      hoaVan: product.hoaVan,
      tenB2b: tpl.composeB2bProductName(product),
      dvt: product.dvt || "Cái",
      sl: sl != null ? Math.max(1, Number(sl) || 1) : 1,
      giaLe,
      ck: discount,
      giaBan: calcGiaBan(giaLe, discount),
      giaIn: 0,
      giaHop: 0,
      giaTui: 0,
      customImage: "",
      hideImage: false,
      isExternal: false,
      matched: true
    };
  }

  function createEmptyQuote(unit = "minhlong", quoteType = "standard") {
    const s = state.settings || cfg.DEFAULT_SETTINGS;
    const today = isoToday();
    const bank = getBankPreset(unit);
    let activeRep = null;
    try {
      activeRep = JSON.parse(localStorage.getItem(cfg.STORAGE_KEYS.ACTIVE_REP_LOCAL) || "null");
    } catch {
      activeRep = null;
    }
    return {
      id: "bg_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
      headerUnit: unit,
      quoteType,
      b2bOptionsMode: false,
      phiVanChuyen: 0,
      soBg: nextSoBgForToday(today),
      ngayBg: today,
      hieuLucDen: addDaysIso(today, Number(s.hieu_luc_ngay) || 30),
      hideVat: false,
      hideDiscount: false,
      hideRetailPrice: false,
      tenKhachHang: "",
      nguoiLienHe: "",
      diaChi: "",
      telKh: "",
      tenNvkd: (activeRep && activeRep.ten) || s.ten_nvkd || "",
      telNvkd: (activeRep && activeRep.tel) || s.tel_nvkd || "",
      emailNvkd: (activeRep && activeRep.email) || s.email_nvkd || "",
      chietKhauMacDinh: Number(s.chiet_khau_mac_dinh != null ? s.chiet_khau_mac_dinh : 10),
      vatPercent: Number(s.vat_percent != null ? s.vat_percent : 10),
      diaDanhKy: s.dia_danh_ky || "Hà Nội",
      ghiChu: s.ghi_chu || `Giá trên đã bao gồm VAT (${Number(s.vat_percent != null ? s.vat_percent : 10)}%).`,
      ptttTitle: s.pttt_title || "Bằng tiền mặt hoặc chuyển khoản.",
      ptttLine1: s.pttt_line1 || "Thanh toán 100% giá trị đơn hàng trước khi nhận hàng.",
      ptttLine2: s.pttt_line2 || "",
      tkTen: (bank && bank.tkTen) || s.tk_ten || "",
      tkSo: (bank && bank.tkSo) || s.tk_so || "",
      diaDiemGiaoHang: s.dia_diem_giao_hang || "",
      items: []
    };
  }

  function persistDraft() {
    if (!state.quote) return;
    const totals = tpl.computeTotals(state.quote.items, state.quote.vatPercent, state.quote);
    state.quote.tongSl = totals.totalQty;
    state.quote.tongTruocVat = totals.subtotal;
    state.quote.tienVat = totals.vatAmount;
    state.quote.tongThanhToan = totals.grandTotal;

    try {
      localStorage.setItem(cfg.STORAGE_KEYS.DRAFT_QUOTE, JSON.stringify(state.quote));
    } catch {
      // ignore
    }
  }

  function formatMillionShort(vnd) {
    const val = Number(vnd) || 0;
    if (val === 0) return "0";
    if (val >= 1000000) return (val / 1000000).toFixed(2);
    return (val / 1000).toFixed(0) + "k";
  }

  function getItemThumbSrc(item) {
    if (item && item.customImage) return item.customImage;
    if (item && !item.isExternal && item.msp) {
      return tpl.getImageUrl(item.msp, state.settings.image_url_template);
    }
    return FALLBACK_SVG_LIGHT;
  }

  function getDmsxInfo(rawMsp, isExternal) {
    return window.DMSX_2026
      ? window.DMSX_2026.getInfo(rawMsp, { isExternal: Boolean(isExternal) })
      : { valid: false, inDmsx: false, compactLabel: "", shortLabel: "", fullLabel: "" };
  }

  function renderDmsxBadge(rawMsp, compact, isExternal) {
    return window.DMSX_2026
      ? window.DMSX_2026.renderBadgeHtml(rawMsp, { compact: Boolean(compact), isExternal: Boolean(isExternal) })
      : "";
  }

  function syncAdminUiState() {
    state.isAdmin = Boolean(api && api.isAdminLoggedIn());
    const pill = $("btnAdminPill");
    if (pill) {
      pill.textContent = state.isAdmin ? "Admin ✓" : "Admin";
      pill.classList.toggle("is-admin-on", state.isAdmin);
    }
    const navQrcMob = $("btnMNavQrcSales");
    if (navQrcMob) {
      navQrcMob.style.display = state.isAdmin ? "" : "none";
    }
    const loginPanel = $("adminLoginPanel");
    const loggedPanel = $("adminLoggedPanel");
    if (loginPanel && loggedPanel) {
      loginPanel.style.display = state.isAdmin ? "none" : "block";
      loggedPanel.style.display = state.isAdmin ? "block" : "none";
    }
    const banner = $("historyAdminBanner");
    if (banner) {
      banner.style.display = state.isAdmin ? "none" : "block";
    }
    const countTxt = $("adminQuoteCountText");
    if (countTxt) {
      countTxt.textContent = String((state.quotes || []).length);
    }
    const navBtnPreview = $("navBtnPreview");
    if (navBtnPreview) {
      navBtnPreview.style.display = state.isAdmin ? "" : "none";
    }
    const navInner = $("mobileBottomNavInner");
    if (navInner) {
      navInner.classList.toggle("is-public-nav", !state.isAdmin);
    }
    const ctaLabel = $("btnGoPreviewCtaLabel");
    if (ctaLabel) {
      ctaLabel.textContent = state.isAdmin ? "Xem & Xuất Báo Giá" : "Xuất Báo Giá PDF";
    }
    const a4Bar = $("mobileA4SectionBar");
    const a4Viewport = $("mobileA4Viewport");
    if (a4Bar) a4Bar.style.display = state.isAdmin ? "" : "none";
    if (a4Viewport) a4Viewport.style.display = state.isAdmin ? "" : "none";
    if (!state.isAdmin) {
      if ($("mobileA4Frame")) $("mobileA4Frame").srcdoc = "";
      if (state.activeTab === "preview") {
        state.activeTab = "quote";
        document.querySelectorAll(".m-view").forEach((v) => {
          v.classList.toggle("active", v.id === "view-quote");
        });
        document.querySelectorAll(".m-tab-btn").forEach((b) => {
          b.classList.toggle("active", b.getAttribute("data-nav") === "quote");
        });
      }
    }
  }

  function updateHistoryBadges(sourceNote) {
    const count = (state.quotes || []).length;
    const badge = $("navHistoryBadge");
    if (badge) {
      badge.style.display = count > 0 ? "inline-flex" : "none";
      badge.textContent = count > 99 ? "99+" : String(count);
    }
    const meta = $("historySyncMeta");
    if (meta) {
      const roleTxt = state.isAdmin ? "Admin · Đầy đủ" : "Công khai";
      meta.textContent = sourceNote || `${count} báo giá (${roleTxt})`;
    }
    const adminCnt = $("adminQuoteCountText");
    if (adminCnt) adminCnt.textContent = String(count);
  }

  async function syncHistoryQuotes(showFeedback = false) {
    if (!api) return;
    syncAdminUiState();
    if (showFeedback) {
      updateHistoryBadges("Đang đồng bộ từ Google Sheets...");
      showToast("Đang đồng bộ lịch sử báo giá...");
    }

    try {
      let fetched = [];
      if (api.isAdminLoggedIn()) {
        try {
          fetched = await api.fetchAdminQuotes();
          state.isAdmin = true;
        } catch (adminErr) {
          if (adminErr && adminErr.unauthorized) {
            api.adminLogout();
            state.isAdmin = false;
            syncAdminUiState();
            fetched = await api.fetchPublicQuotes();
            if (showFeedback) showToast("Phiên Admin hết hạn, vui lòng đăng nhập lại");
          } else {
            throw adminErr;
          }
        }
      } else {
        fetched = await api.fetchPublicQuotes();
      }

      if (Array.isArray(fetched)) {
        state.quotes = fetched;
        state.historySyncedOnce = true;
      }
      syncAdminUiState();
      updateHistoryBadges();
      if (state.activeTab === "history") renderHistoryView();
      if (showFeedback) {
        showToast(`Đã đồng bộ ${state.quotes.length} báo giá`);
      }
    } catch (err) {
      updateHistoryBadges(`Ngoại tuyến · ${state.quotes.length} báo giá lưu máy`);
      if (state.activeTab === "history") renderHistoryView();
      if (showFeedback) {
        showToast("Lỗi kết nối Google Sheets: " + (err.message || "Ngoại tuyến"));
      }
    }
  }

  function updateHeaderChrome() {
    const q = state.quote;
    if (!q) return;
    const unitName = getUnitLabel(q.headerUnit);
    const typeLabel = q.quoteType === "b2b" ? "B2B In ấn" : "Thường";
    const tabTitles = {
      quote: unitName,
      catalog: `Danh mục · ${unitName}`,
      preview: `Bản in A4 · ${unitName}`,
      history: `Lịch sử · ${unitName}`
    };
    const titleEl = $("headerMainTitle");
    if (titleEl) {
      titleEl.textContent = tabTitles[state.activeTab] || unitName;
    }
    const subEl = $("subStatusText");
    if (subEl) {
      subEl.textContent = `${unitName} · ${typeLabel} · ${tpl.fmtInt(state.products.length)} mã`;
    }
  }

  /* ------------------------------------------------------------------------
     CHAMPAGNE TRACE LIGHT SVG (#A88A4E trace + soft haze + 1 ringed dot)
     ------------------------------------------------------------------------ */
  function renderChampagneTraceSvg(totals) {
    const stage = $("ctTraceStage");
    if (!stage) return;

    const rows = totals.rows || [];
    if (!rows.length) {
      stage.innerHTML = `
        <svg class="ct-trace-svg" viewBox="0 0 370 108" preserveAspectRatio="none">
          <line x1="0" y1="84" x2="370" y2="84" stroke="rgba(0,0,0,0.14)" stroke-width="1" stroke-dasharray="4 4"/>
          <text x="185" y="50" text-anchor="middle" fill="#8A8990" font-size="12.5">Phiếu trống — chọn thêm mã Minh Long hoặc SP ngoài ML</text>
        </svg>`;
      stage.style.height = "108px";
      return;
    }

    stage.style.height = "148px";
    const cumulative = [0];
    let running = 0;
    for (const r of rows) {
      running += Number(totals.hideVat ? r.thanhTienDisplay : r.thanhTien) || 0;
      cumulative.push(running);
    }
    if (!totals.hideVat && (totals.vatAmount || 0) > 0) {
      cumulative.push(totals.grandTotal);
    }

    const maxVal = Math.max(1, cumulative[cumulative.length - 1]);
    const w = 370;
    const h = 146;
    const padL = 6;
    const padR = 14;
    const topY = 20;
    const botY = 122;
    const spanX = w - padL - padR;
    const spanY = botY - topY;

    const pts = cumulative.map((v, idx) => {
      const x = padL + (idx / Math.max(1, cumulative.length - 1)) * spanX;
      const y = botY - (v / maxVal) * spanY;
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), v };
    });

    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 1];
      const p1 = pts[i];
      const midX = ((p0.x + p1.x) / 2).toFixed(1);
      d += ` C ${midX} ${p0.y}, ${midX} ${p1.y}, ${p1.x} ${p1.y}`;
    }

    const last = pts[pts.length - 1];
    const areaD = `${d} L ${last.x} ${botY} L ${pts[0].x} ${botY} Z`;

    const gridLevels = [1, 0.5];
    const gridHtml = gridLevels
      .map((ratio) => {
        const gy = (botY - ratio * spanY).toFixed(1);
        const gLabel = formatMillionShort(maxVal * ratio) + (maxVal * ratio >= 1000000 ? " tr" : "");
        return `
          <line x1="0" y1="${gy}" x2="${w}" y2="${gy}" stroke="rgba(0,0,0,0.06)" stroke-width="1"/>
          <text x="2" y="${Number(gy) - 4}" fill="#8A8990" font-size="10.5">${gLabel}</text>`;
      })
      .join("");

    const tickLabels = rows.slice(0, 4).map((r, i) => {
      const x = padL + ((i + 1) / Math.max(1, cumulative.length - 1)) * spanX;
      return `<text x="${x.toFixed(1)}" y="140" text-anchor="middle" fill="#8A8990" font-size="10">#${i + 1}</text>`;
    });

    stage.innerHTML = `
      <svg class="ct-trace-svg" viewBox="0 0 ${w} ${h}">
        <defs>
          <linearGradient id="ctHazeLight" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#1d4ed8" stop-opacity="0.16"/>
            <stop offset="100%" stop-color="#1d4ed8" stop-opacity="0"/>
          </linearGradient>
          <filter id="ctGlowLight" x="-10%" y="-20%" width="125%" height="150%">
            <feGaussianBlur stdDeviation="3.5" result="blur"/>
          </filter>
        </defs>
        ${gridHtml}
        <line x1="0" y1="${botY}" x2="${w}" y2="${botY}" stroke="rgba(15,23,42,0.08)" stroke-width="1"/>
        <path d="${areaD}" fill="url(#ctHazeLight)"/>
        <path d="${d}" fill="none" stroke="#1d4ed8" stroke-opacity="0.25" stroke-width="3" filter="url(#ctGlowLight)"/>
        <path d="${d}" fill="none" stroke="#132d59" stroke-width="1.8" stroke-linecap="round"/>
        <circle cx="${last.x}" cy="${last.y}" r="8.5" fill="#1d4ed8" fill-opacity="0.18"/>
        <circle cx="${last.x}" cy="${last.y}" r="4.5" fill="#132d59" stroke="#f5f7fb" stroke-width="2"/>
        ${tickLabels.join("")}
        ${totals.hideVat ? "" : `<text x="${last.x}" y="140" text-anchor="end" fill="#66656B" font-size="10">+VAT</text>`}
      </svg>`;
  }

  /* ------------------------------------------------------------------------
     RENDER QUOTE VIEW
     ------------------------------------------------------------------------ */
  function renderQuoteView() {
    const q = state.quote;
    if (!q) return;

    const totals = tpl.computeTotals(q.items, q.vatPercent, q);
    updateHeaderChrome();

    const badge = $("navCartBadge");
    if (badge) {
      if (q.items.length > 0) {
        badge.style.display = "inline-flex";
        badge.textContent = q.items.length;
      } else {
        badge.style.display = "none";
      }
    }

    let retailGross = 0;
    for (const item of q.items) {
      retailGross += (Number(item.giaLe) || 0) * (Number(item.sl) || 0);
    }
    const totalDiscountSaved = Math.max(0, retailGross - totals.itemsSubtotal);
    const avgDiscountPct = retailGross > 0 ? ((totalDiscountSaved / retailGross) * 100).toFixed(1) : "0.0";

    const hideVat = Boolean(q.hideVat);
    $("ctSoBgLabel").textContent = `Tổng thanh toán · ${q.soBg}`;
    $("ctGrandTotal").textContent = tpl.fmtMoney(totals.grandTotal);
    $("ctTypeCapsuleText").textContent = hideVat
      ? `${q.quoteType === "b2b" ? "B2B" : "Thường"} · CK ${q.chietKhauMacDinh}% · Gộp VAT ${q.vatPercent}%`
      : `${q.quoteType === "b2b" ? "B2B" : "Thường"} · CK ${q.chietKhauMacDinh}% · VAT ${q.vatPercent}%`;
    if ($("btnCtHideVat")) {
      $("btnCtHideVat").classList.toggle("is-active", hideVat);
      $("btnCtHideVat").setAttribute("aria-pressed", hideVat ? "true" : "false");
    }
    $("ctSavingsVal").textContent = `−${tpl.fmtMoney(totalDiscountSaved)} ₫`;
    $("ctSavingsPct").textContent = `−${avgDiscountPct}%`;

    $("ctTotalQty").textContent = tpl.fmtInt(totals.totalQty);
    $("ctSubtotalShort").textContent = totals.subtotal > 0 ? (totals.subtotal / 1000000).toFixed(2) : "0";
    if ($("ctVatTileLbl")) {
      $("ctVatTileLbl").textContent = hideVat ? `VAT gộp (${totals.vatRate}%)` : "Thuế VAT";
    }
    $("ctVatShort").textContent = totals.vatAmount > 0 ? (totals.vatAmount / 1000000).toFixed(2) : "0";

    const subRatio = totals.grandTotal > 0 ? Math.round((totals.subtotal / totals.grandTotal) * 100) : 0;
    const vatRatio = totals.grandTotal > 0 ? Math.max(6, Math.round((totals.vatAmount / totals.grandTotal) * 100)) : 0;
    $("ctMeterQty").style.width = `${Math.min(100, totals.totalQty * 3)}%`;
    $("ctMeterSub").style.width = `${subRatio}%`;
    $("ctMeterVat").style.width = `${vatRatio}%`;

    renderChampagneTraceSvg(totals);

    const itemsPanel = $("quoteItemsPanel");
    if (!totals.rows.length) {
      itemsPanel.innerHTML = `
        <div class="empty-block">
          <div>Phiếu báo giá đang trống. Chọn cách thêm sản phẩm:</div>
          <div class="empty-quick-actions">
            <button type="button" class="m-section-action" data-goto-catalog="1">+ Tra mã Minh Long</button>
            <button type="button" class="m-section-action" data-open-external="1">+ SP ngoài Minh Long</button>
            <button type="button" class="m-section-action" data-open-bulk="1">Dán danh sách MSP</button>
          </div>
        </div>`;
    } else {
      itemsPanel.innerHTML = totals.rows
        .map((r, idx) => {
          const rawItem = q.items[idx] || r;
          const isExt = Boolean(rawItem.isExternal);
          const imgUrl = getItemThumbSrc(rawItem);
          const ckLabel = r.ck > 0 ? `−${r.ck}%` : "0% CK";
          const dispLineTotal = hideVat ? r.thanhTienDisplay : r.thanhTien;
          const unitPrice = hideVat
            ? (r.effectiveUnitDisplay || Math.round((Number(dispLineTotal) || 0) / Math.max(1, Number(r.sl) || 1)))
            : (r.giaBan || Math.round((Number(r.thanhTien) || 0) / Math.max(1, Number(r.sl) || 1)));
          const extTag = isExt ? `<span class="ext-pill-tag">Ngoài ML</span>` : "";
          const codePart = r.msp ? escapeHtml(r.msp) + " · " : "";
          const vatTag = hideVat ? " (gộp VAT)" : "";
          const dmsxBadge = renderDmsxBadge(r.msp, false, isExt);
          return `
            <div class="item-row">
              <div class="item-row-top" data-edit-idx="${idx}" style="cursor:pointer;">
                <img class="prod-thumb" src="${escapeHtml(imgUrl)}" alt="" loading="lazy" onerror="this.onerror=null;this.src='${FALLBACK_SVG_LIGHT}';">
                <div class="row-main">
                  <div class="row-name">${escapeHtml(r.displayName || r.ten || "Sản phẩm ngoài ML")}${extTag}</div>
                  <div class="row-sub tabular">${codePart}ĐG ${tpl.fmtMoney(unitPrice)} ₫${vatTag}</div>
                  ${dmsxBadge ? `<div class="m-dmsx-line">${dmsxBadge}</div>` : ""}
                </div>
                <span class="item-rank tabular">#${idx + 1}</span>
              </div>
              <div class="item-row-controls">
                <div class="price-breakdown tabular">
                  <span class="line-total-num">${tpl.fmtMoney(dispLineTotal)} ₫</span>
                  <button type="button" class="discount-chip-btn tabular" data-edit-idx="${idx}" title="Chỉnh chi tiết dòng hàng">${ckLabel}</button>
                </div>
                <div class="qty-stepper tabular">
                  <button type="button" class="qty-btn" data-step-idx="${idx}" data-delta="-1" aria-label="Giảm số lượng">−</button>
                  <input type="number" min="1" step="1" inputmode="numeric" class="qty-val-input tabular" data-qty-input-idx="${idx}" value="${r.sl}" aria-label="Số lượng">
                  <button type="button" class="qty-btn" data-step-idx="${idx}" data-delta="1" aria-label="Tăng số lượng">+</button>
                </div>
              </div>
            </div>`;
        })
        .join("");
    }

    if (document.activeElement !== $("mTenKh")) $("mTenKh").value = q.tenKhachHang || "";
    if (document.activeElement !== $("mNguoiLh")) $("mNguoiLh").value = q.nguoiLienHe || "";
    if (document.activeElement !== $("mTelKh")) $("mTelKh").value = q.telKh || "";
    if (document.activeElement !== $("mDiaChi")) $("mDiaChi").value = q.diaChi || "";
    if (document.activeElement !== $("mTenNvkd")) $("mTenNvkd").value = q.tenNvkd || "";
    if (document.activeElement !== $("mTelNvkd")) $("mTelNvkd").value = q.telNvkd || "";

    $("mSelUnit").value = q.headerUnit || "minhlong";
    $("mSelQuoteType").value = q.quoteType || "standard";
    $("mSoBg").value = q.soBg || "";
    $("mDefaultCk").value = q.chietKhauMacDinh != null ? q.chietKhauMacDinh : 10;
    $("mVatPct").value = q.vatPercent != null ? q.vatPercent : 10;
    if ($("mHideVat")) $("mHideVat").checked = Boolean(q.hideVat);
    if ($("mHideRetailPrice")) $("mHideRetailPrice").checked = Boolean(q.hideRetailPrice);
    if ($("mHideDiscount")) $("mHideDiscount").checked = Boolean(q.hideDiscount);
    $("mShipFee").value = q.phiVanChuyen || 0;

    renderPaymentChips();
  }

  function renderPaymentChips() {
    const row = $("paymentChipsRow");
    if (!row || !state.quote) return;
    const presets = cfg.PAYMENT_PRESETS || [];
    row.innerHTML = presets
      .map((p) => {
        const isActive = state.quote.ptttLine1 === p.line1 && state.quote.ptttLine2 === p.line2;
        return `<button type="button" class="preset-chip ${isActive ? "active" : ""}" data-pay-preset="${escapeHtml(p.key)}">TT ${escapeHtml(p.label)}</button>`;
      })
      .join("");
  }

  function openExternalCreateSheet() {
    state.isCreatingExternal = true;
    state.editingIdx = -1;
    state.editingCustomImage = "";

    $("itemEditSheetTitle").textContent = "Thêm sản phẩm ngoài Minh Long";
    if ($("itemEditDmsxNote")) {
      $("itemEditDmsxNote").style.display = "none";
      $("itemEditDmsxNote").innerHTML = "";
    }
    $("mExtFieldsWrap").style.display = "block";
    $("mEditImgPreview").src = FALLBACK_SVG_LIGHT;
    $("btnClearEditImg").style.display = "none";

    $("mEditTen").value = "";
    $("mEditMsp").value = "";
    $("mEditBo").value = "";
    $("mEditDvt").value = "Cái";
    $("mEditGiaLe").value = "";
    $("mEditSl").value = 1;
    $("mEditCk").value = 0;
    $("mEditGiaIn").value = 0;
    $("mEditGiaHop").value = 0;
    $("btnDeleteEditItem").style.display = "none";

    openSheet("itemEditSheetBackdrop");
    setTimeout(() => $("mEditTen").focus(), 120);
  }

  function openExistingItemEditSheet(idx) {
    const item = state.quote && state.quote.items[idx];
    if (!item) return;

    state.isCreatingExternal = false;
    state.editingIdx = idx;
    state.editingCustomImage = item.customImage || "";

    const isExt = Boolean(item.isExternal);
    $("itemEditSheetTitle").textContent = isExt
      ? "Sửa sản phẩm ngoài Minh Long"
      : `${item.ten} (${item.msp})`;
    if ($("itemEditDmsxNote")) {
      const editDmsx = renderDmsxBadge(item.msp, false, isExt);
      $("itemEditDmsxNote").style.display = editDmsx ? "flex" : "none";
      $("itemEditDmsxNote").innerHTML = editDmsx;
    }

    $("mExtFieldsWrap").style.display = isExt ? "block" : "none";
    $("mEditImgPreview").src = getItemThumbSrc(item);
    $("btnClearEditImg").style.display = item.customImage ? "inline-flex" : "none";

    if (isExt) {
      $("mEditTen").value = item.ten || item.tenB2b || "";
      $("mEditMsp").value = item.msp || "";
      $("mEditBo").value = item.bo || "";
      $("mEditDvt").value = item.dvt || "Cái";
      $("mEditGiaLe").value = item.giaLe || 0;
    }

    $("mEditSl").value = item.sl || 1;
    $("mEditCk").value = item.ck != null ? item.ck : 0;
    $("mEditGiaIn").value = item.giaIn || 0;
    $("mEditGiaHop").value = item.giaHop || 0;
    $("btnDeleteEditItem").style.display = "inline-flex";

    openSheet("itemEditSheetBackdrop");
  }

  /* ------------------------------------------------------------------------
     RENDER CATALOG VIEW
     ------------------------------------------------------------------------ */
  function renderCatalogResults() {
    const query = ($("mCatalogSearch").value || "").trim();
    $("btnClearSearch").style.display = query ? "inline-block" : "none";

    const qFold = foldVi(query);
    const tokens = qFold.split(/\s+/).filter(Boolean);
    const qUpper = query.toUpperCase();
    const boFilter = state.boFilter.toUpperCase();

    const matches = [];
    for (const entry of state.searchIndex) {
      if (boFilter === "__DMSX_IN__") {
        if (!getDmsxInfo(entry.item.msp, false).inDmsx) continue;
      } else if (boFilter === "__DMSX_OUT__") {
        if (getDmsxInfo(entry.item.msp, false).inDmsx) continue;
      } else if (boFilter && !entry.boUpper.includes(boFilter)) {
        continue;
      }
      if (!tokens.length) {
        matches.push(entry.item);
      } else if (entry.mspUpper === qUpper || entry.mspUpper.startsWith(qUpper) || tokens.every((t) => entry.blob.includes(t))) {
        matches.push(entry.item);
      }
      if (matches.length >= 35) break;
    }

    const cartMap = new Map();
    if (state.quote && Array.isArray(state.quote.items)) {
      for (const it of state.quote.items) {
        if (!it.isExternal && it.msp) {
          cartMap.set(String(it.msp).toUpperCase(), it.sl);
        }
      }
    }

    const panel = $("catalogResultsPanel");
    if (!matches.length) {
      panel.innerHTML = `
        <div class="empty-block">
          <div>Không tìm thấy mã Minh Long khớp từ khóa.</div>
          <div class="empty-quick-actions">
            <button type="button" class="m-section-action" data-open-external="1">+ Nhập làm SP ngoài Minh Long</button>
          </div>
        </div>`;
      return;
    }

    panel.innerHTML = matches
      .map((p) => {
        const imgUrl = tpl.getImageUrl(p.msp, state.settings.image_url_template);
        const inCartQty = cartMap.get(p.msp.toUpperCase()) || 0;
        const btnLabel = inCartQty > 0 ? `Đã chọn (${inCartQty})` : "+ Thêm";
        const catDmsx = renderDmsxBadge(p.msp, false, false);
        return `
          <div class="item-row">
            <div class="item-row-top">
              <img class="prod-thumb" src="${escapeHtml(imgUrl)}" alt="" loading="lazy" onerror="this.onerror=null;this.src='${FALLBACK_SVG_LIGHT}';">
              <div class="row-main">
                <div class="row-name">${escapeHtml(p.ten)}</div>
                <div class="row-sub tabular">${escapeHtml(p.msp)}${p.bo ? " · " + escapeHtml(p.bo) : ""}</div>
                ${catDmsx ? `<div class="m-dmsx-line">${catDmsx}</div>` : ""}
                <div class="row-sub tabular" style="color:var(--ink-primary); font-weight:500; margin-top:3px;">${tpl.fmtMoney(p.gia)} ₫ / ${escapeHtml(p.dvt)}</div>
              </div>
              <button type="button" class="catalog-add-btn tabular ${inCartQty > 0 ? "in-cart" : ""}" data-add-msp="${escapeHtml(p.msp)}">${btnLabel}</button>
            </div>
          </div>`;
      })
      .join("");
  }

  /* ------------------------------------------------------------------------
     RENDER PREVIEW A4 & VIETQR VIEW
     ------------------------------------------------------------------------ */
  function renderPreviewView() {
    if (!state.quote || !state.isAdmin) return;
    const html = tpl.buildQuotationHTML(state.quote, state.settings);
    const frame = $("mobileA4Frame");
    if (frame) {
      frame.srcdoc = html;
      const box = frame.parentElement;
      if (box && box.clientWidth > 100) {
        const scale = Number((box.clientWidth / 940).toFixed(3));
        frame.style.transform = `scale(${scale})`;
        box.style.height = `${Math.round(1320 * scale)}px`;
      }
    }

    const totals = tpl.computeTotals(state.quote.items, state.quote.vatPercent, state.quote);
    const qrPanel = $("vietQrCard");
    if (!qrPanel || !vqr) return;

    const effBankDisplay = typeof tpl.resolveEffectiveBankDisplay === "function"
      ? tpl.resolveEffectiveBankDisplay(state.quote, state.settings)
      : { tkTen: state.quote.tkTen, tkSo: state.quote.tkSo };
    const bank = vqr.resolveBankInfo(state.quote.headerUnit, effBankDisplay.tkTen, effBankDisplay.tkSo);
    if (!bank || !bank.bankBin || !bank.accountNo) {
      qrPanel.style.display = "none";
      return;
    }
    const memo = vqr.buildTransferMemo(state.quote, 100);
    const payload = vqr.buildVietQrPayload({
      bankBin: bank.bankBin,
      accountNo: bank.accountNo,
      amount: totals.grandTotal,
      addInfo: memo
    });
    const qrUri = vqr.renderQrSvgDataUri(payload);
    if (!qrUri) {
      qrPanel.style.display = "none";
      return;
    }
    qrPanel.style.display = "flex";
    qrPanel.innerHTML = `
      <img class="vietqr-img" src="${qrUri}" alt="Mã thanh toán VietQR">
      <div class="row-main">
        <div class="row-name">${escapeHtml(bank.bankShortName)} · ${escapeHtml(bank.accountNo)}</div>
        <div class="row-sub">${escapeHtml(effBankDisplay.tkTen)}</div>
        <div class="row-sub tabular" style="color:var(--ink-primary); font-weight:500; margin-top:4px;">${tpl.fmtMoney(totals.grandTotal)} ₫ · ${escapeHtml(memo)}</div>
      </div>`;
  }

  /* ------------------------------------------------------------------------
     RENDER HISTORY VIEW
     ------------------------------------------------------------------------ */
  function renderHistoryView() {
    syncAdminUiState();
    const panel = $("historyListPanel");
    if (!panel) return;
    const qFilter = foldVi($("mHistorySearch").value || "").trim();
    const visibleList = state.isAdmin ? state.quotes || [] : api.filterPublicQuotes(state.quotes || []);

    const list = visibleList.filter((item) => {
      if (!qFilter) return true;
      const p = item.payload || {};
      const blob = foldVi(`${item.soBg || p.soBg || ""} ${item.tenKhachHang || p.tenKhachHang || ""} ${item.tenNvkd || p.tenNvkd || ""}`);
      return blob.includes(qFilter);
    });

    if (!list.length) {
      panel.innerHTML = `
        <div class="empty-block">
          <div>${state.isAdmin ? "Chưa có báo giá nào khớp điều kiện lọc." : "Chưa có báo giá công khai. Nếu báo giá thuộc tài khoản Admin, hãy bấm Mở Admin ở trên để đồng bộ."}</div>
        </div>`;
      return;
    }

    panel.innerHTML = list
      .slice(0, 60)
      .map((item) => {
        const p = item.payload || {};
        const total = Number(item.tongThanhToan != null ? item.tongThanhToan : p.tongThanhToan || 0);
        const kh = item.tenKhachHang || p.tenKhachHang || "Khách lẻ";
        const soBg = item.soBg || p.soBg || "--";
        const dateStr = tpl.formatDmy(item.ngayBg || p.ngayBg || "");
        const nvkd = item.tenNvkd || p.tenNvkd || "";
        const itemCount = Array.isArray(p.items) ? p.items.length : Number(item.tongSl) || 0;
        const adminActionsHtml = state.isAdmin
          ? `<div style="display:flex; gap:5px; justify-content:flex-end; flex-wrap:wrap; margin-top:6px;">
              <button type="button" class="m-section-action" data-m-contract-id="${escapeHtml(item.id)}" style="height:26px; min-height:26px; padding:0 8px; font-size:11.5px; color:var(--accent-trace-ink);">Tạo HĐ</button>
              <button type="button" class="m-section-action" data-m-handover-id="${escapeHtml(item.id)}" style="height:26px; min-height:26px; padding:0 8px; font-size:11.5px;">BBGH</button>
              <button type="button" class="m-section-action" data-del-quote-id="${escapeHtml(item.id)}" style="height:26px; min-height:26px; padding:0 8px; font-size:11.5px; color:var(--status-warn);">Xóa</button>
            </div>`
          : "";
        return `
          <div class="item-row" data-load-quote-id="${escapeHtml(item.id)}" style="cursor:pointer;">
            <div class="item-row-top">
              <div class="row-main">
                <div class="row-name">${escapeHtml(kh)}</div>
                <div class="row-sub tabular">${escapeHtml(soBg)} · ${escapeHtml(dateStr)}${itemCount ? " · " + itemCount + " dòng" : ""}</div>
                ${nvkd ? `<div class="row-sub" style="margin-top:2px;">NV: ${escapeHtml(nvkd)}</div>` : ""}
              </div>
              <div class="row-right tabular">
                <div class="line-total-num" style="font-size:17px;">${tpl.fmtMoney(total)} ₫</div>
                ${adminActionsHtml || '<div class="row-sub">Chạm để mở</div>'}
              </div>
            </div>
          </div>`;
      })
      .join("");
  }

  function switchTab(tabName) {
    if (tabName === "preview" && !state.isAdmin) {
      showToast("Chức năng Xem trước báo giá chỉ dành cho Admin");
      return;
    }
    state.activeTab = tabName;
    document.querySelectorAll(".m-view").forEach((v) => {
      v.classList.toggle("active", v.id === `view-${tabName}`);
    });
    document.querySelectorAll(".m-tab-btn").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-nav") === tabName);
    });
    updateHeaderChrome();

    if (tabName === "catalog") renderCatalogResults();
    if (tabName === "preview") renderPreviewView();
    if (tabName === "history") {
      renderHistoryView();
      if (!state.historySyncedOnce) {
        syncHistoryQuotes(false);
      }
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openSheet(id) {
    const el = $(id);
    if (el) el.classList.add("open");
  }

  function closeSheet(id) {
    const el = $(id);
    if (el) el.classList.remove("open");
  }

  function sanitizeDocFileName(str) {
    return String(str || "TaiLieu")
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, "_")
      .slice(0, 90);
  }

  function previewOrPrintLegalHtml(html, baseFileName) {
    const win = window.open("", "_blank");
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      try {
        win.document.title = baseFileName;
      } catch {
        // ignore
      }
      setTimeout(() => {
        try {
          win.focus();
          win.print();
        } catch {
          // ignore
        }
      }, 450);
      return;
    }
    if (chm && typeof chm.printLegalDocumentPdf === "function") {
      chm.printLegalDocumentPdf(html, baseFileName);
    }
  }

  function openMobileContractSheet(qId) {
    if (!chm) {
      showToast("Chưa tải được mô-đun Hợp đồng");
      return;
    }
    const chosen = (state.quotes || []).find((x) => String(x.id) === String(qId));
    if (!chosen) return;
    const q = JSON.parse(JSON.stringify(chosen.payload && typeof chosen.payload === "object" ? chosen.payload : chosen));
    const resolvedId = String(chosen.id || q.id || q.soBg || "");

    state.activeDocQuote = q;
    state.activeDocQuoteId = resolvedId;
    const d = chm.createDefaultContractData(q, resolvedId);
    state.mobileContractData = d;

    const contactText = [q.nguoiLienHe, q.telKh ? `(${q.telKh})` : ""].filter(Boolean).join(" ") || "Chưa ghi";
    const refEl = $("mContractQuoteRef");
    if (refEl) {
      refEl.textContent = `BG ${q.soBg || "--"} · Người liên hệ: ${contactText}${q.diaChi ? " · ĐC BG: " + q.diaChi : ""}`;
    }

    const savedList = typeof chm.listSavedCustomerProfiles === "function" ? chm.listSavedCustomerProfiles() : [];
    const savedWrap = $("mWrapSavedCompanies");
    const savedSel = $("mContractSavedSelect");
    if (savedWrap && savedSel) {
      if (savedList.length) {
        savedWrap.style.display = "block";
        savedSel.innerHTML =
          `<option value="">-- Chọn công ty đã lưu (${savedList.length}) --</option>` +
          savedList
            .map(
              (p, idx) =>
                `<option value="${idx}">${escapeHtml(p.companyName)}${p.mst ? " · MST " + escapeHtml(p.mst) : ""}</option>`
            )
            .join("");
        savedSel._profiles = savedList;
      } else {
        savedWrap.style.display = "none";
        savedSel.innerHTML = "";
        savedSel._profiles = [];
      }
    }

    $("mCtCompanyKey").value = d.companyKey || "maingocanh";
    $("mCtBuyerName").value = d.buyerName || "";
    $("mCtBuyerMst").value = d.buyerMst || "";
    $("mCtBuyerPhone").value = d.buyerPhone || "";
    $("mCtBuyerAddr").value = d.buyerAddress || "";
    $("mCtBuyerRep").value = d.buyerRep || "";
    $("mCtBuyerPos").value = d.buyerPosition || "Giám Đốc";
    if ($("mCtBuyerAuthDoc")) $("mCtBuyerAuthDoc").value = d.buyerAuthDoc || "";
    $("mCtBuyerBank").value = d.buyerBank || "";

    let payKey = "50-50";
    if (d.paymentMode === "100-after") payKey = "100-after";
    else if (d.paymentMode === "100-before") payKey = "100-before";
    else if (Number(d.pct1) === 30) payKey = "30-70";
    else if (Number(d.pct1) === 70) payKey = "70-30";
    $("mCtPayPreset").value = payKey;

    openSheet("mContractSheetBackdrop");
    setTimeout(() => {
      if (!$("mCtBuyerMst").value) $("mCtBuyerMst").focus();
      else if (!$("mCtBuyerRep").value) $("mCtBuyerRep").focus();
    }, 150);
  }

  function collectMobileContractForm() {
    const d = state.mobileContractData;
    const q = state.activeDocQuote;
    if (!d || !q || !chm) return null;

    const companyName = ($("mCtBuyerName").value || "").trim();
    const mst = ($("mCtBuyerMst").value || "").trim();
    const addr = ($("mCtBuyerAddr").value || "").trim();
    const rep = ($("mCtBuyerRep").value || "").trim();

    if (!companyName) {
      showToast("Vui lòng nhập Tên công ty ĐKKD");
      $("mCtBuyerName").focus();
      return null;
    }
    if (!mst) {
      showToast("Vui lòng nhập Mã số thuế công ty");
      $("mCtBuyerMst").focus();
      return null;
    }
    if (!addr) {
      showToast("Vui lòng nhập Địa chỉ trụ sở ĐKKD");
      $("mCtBuyerAddr").focus();
      return null;
    }
    if (!rep) {
      showToast("Vui lòng nhập Người đại diện pháp luật");
      $("mCtBuyerRep").focus();
      return null;
    }

    d.buyerName = companyName;
    d.buyerMst = mst;
    d.buyerPhone = ($("mCtBuyerPhone").value || "").trim();
    d.buyerAddress = addr;
    d.buyerRep = rep;
    d.buyerPosition = ($("mCtBuyerPos").value || "").trim() || "Giám Đốc";
    d.buyerAuthDoc = $("mCtBuyerAuthDoc") ? ($("mCtBuyerAuthDoc").value || "").trim() : "";
    d.buyerBank = ($("mCtBuyerBank").value || "").trim();

    const payVal = $("mCtPayPreset").value;
    if (payVal === "100-after") {
      d.paymentMode = "100-after";
      d.pct1 = 100;
    } else if (payVal === "100-before") {
      d.paymentMode = "100-before";
      d.pct1 = 100;
    } else if (payVal === "30-70") {
      d.paymentMode = "split";
      d.pct1 = 30;
    } else if (payVal === "70-30") {
      d.paymentMode = "split";
      d.pct1 = 70;
    } else {
      d.paymentMode = "split";
      d.pct1 = 50;
    }

    chm.applyCompanyOption(d, q, $("mCtCompanyKey").value || "maingocanh");

    const profilePayload = {
      companyName: d.buyerName,
      mst: d.buyerMst,
      address: d.buyerAddress,
      phone: d.buyerPhone,
      bank: d.buyerBank,
      rep: d.buyerRep,
      position: d.buyerPosition,
      authDoc: d.buyerAuthDoc || ""
    };
    chm.saveCustomerProfile(d.buyerName, profilePayload);
    if (q.tenKhachHang && q.tenKhachHang !== d.buyerName) {
      chm.saveCustomerProfile(q.tenKhachHang, profilePayload);
    }
    chm.saveContractDraftForQuote(state.activeDocQuoteId, d);
    return d;
  }

  function openMobileHandoverSheet(qId) {
    if (!chm) {
      showToast("Chưa tải được mô-đun BBGH");
      return;
    }
    const chosen = (state.quotes || []).find((x) => String(x.id) === String(qId));
    if (!chosen) return;
    const q = JSON.parse(JSON.stringify(chosen.payload && typeof chosen.payload === "object" ? chosen.payload : chosen));
    const resolvedId = String(chosen.id || q.id || q.soBg || "");

    state.activeDocQuote = q;
    state.activeDocQuoteId = resolvedId;
    const ho = chm.createFreshHandoverData(q, resolvedId);
    state.mobileHandoverData = ho;
    state.mobileHoDeliveryEdited = Boolean(
      ho.deliveryAddress && ho.buyerAddress && ho.deliveryAddress.trim() !== ho.buyerAddress.trim()
    );

    $("mHoCompanyKey").value = ho.companyKey || "maingocanh";
    $("mHoDate").value = ho.handoverDate || isoToday();
    $("mHoBuyerName").value = ho.buyerName || "";
    $("mHoBuyerMst").value = ho.buyerMst || "";
    $("mHoBuyerAddr").value = ho.buyerAddress || "";
    $("mHoDeliveryAddr").value = ho.deliveryAddress || ho.buyerAddress || "";
    $("mHoReceiver").value = ho.receiverPerson || "";
    $("mHoReceiverPhone").value = ho.receiverPhone || "";

    openSheet("mHandoverSheetBackdrop");
  }

  function collectMobileHandoverForm() {
    const ho = state.mobileHandoverData;
    if (!ho || !chm) return null;
    chm.applyHandoverCompanyOption(ho, $("mHoCompanyKey").value || "maingocanh");
    ho.handoverDate = $("mHoDate").value || isoToday();
    ho.buyerName = ($("mHoBuyerName").value || "").trim();
    ho.buyerMst = ($("mHoBuyerMst").value || "").trim();
    ho.buyerAddress = ($("mHoBuyerAddr").value || "").trim();
    ho.deliveryAddress = ($("mHoDeliveryAddr").value || "").trim() || ho.buyerAddress;
    ho.receiverPerson = ($("mHoReceiver").value || "").trim();
    ho.receiverPhone = ($("mHoReceiverPhone").value || "").trim();
    return ho;
  }

  async function autoSaveBeforeExport() {
    if (!state.quote || !state.quote.items.length || !api) return;
    persistDraft();
    try {
      const res = await api.saveQuote(state.quote);
      if (res && Array.isArray(res.quotes)) {
        state.quotes = res.quotes;
        updateHistoryBadges();
      }
    } catch {
      // Keep local draft safely
    }
  }

  /* ------------------------------------------------------------------------
     EVENT WIRING
     ------------------------------------------------------------------------ */
  function bindEvents() {
    document.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.getAttribute("data-nav")));
    });

    $("btnQuickSearch").addEventListener("click", () => {
      switchTab("catalog");
      setTimeout(() => $("mCatalogSearch").focus(), 120);
    });

    $("btnAddMoreProducts").addEventListener("click", () => {
      switchTab("catalog");
      setTimeout(() => $("mCatalogSearch").focus(), 120);
    });

    $("btnNewMobileQuote").addEventListener("click", () => {
      state.quote = createEmptyQuote(state.quote ? state.quote.headerUnit : "minhlong", state.quote ? state.quote.quoteType : "standard");
      persistDraft();
      renderQuoteView();
      switchTab("quote");
      showToast("Đã tạo phiếu báo giá trống mới");
    });

    // Admin Sheet open/login/logout
    const openAdminModal = () => {
      syncAdminUiState();
      openSheet("adminSheetBackdrop");
      if (!state.isAdmin) {
        setTimeout(() => $("mQuoteAdminPwd").focus(), 120);
      }
    };
    $("btnAdminPill").addEventListener("click", openAdminModal);
    $("btnHistoryOpenAdmin").addEventListener("click", openAdminModal);

    $("mQuoteAdminForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const pwd = ($("mQuoteAdminPwd").value || "").trim();
      if (!pwd) {
        showToast("Vui lòng nhập mật khẩu Admin");
        return;
      }
      const btn = $("btnQuoteAdminLogin");
      btn.disabled = true;
      try {
        const res = await api.adminLogin(pwd);
        $("mQuoteAdminPwd").value = "";
        state.isAdmin = true;
        if (res && Array.isArray(res.quotes) && res.quotes.length) {
          state.quotes = res.quotes;
        } else {
          state.quotes = await api.fetchAdminQuotes();
        }
        state.historySyncedOnce = true;
        syncAdminUiState();
        updateHistoryBadges();
        renderHistoryView();
        closeSheet("adminSheetBackdrop");
        showToast(`Đã mở Admin & đồng bộ ${state.quotes.length} báo giá`);
      } catch (err) {
        showToast(err.message || "Mật khẩu Admin không đúng");
      } finally {
        btn.disabled = false;
      }
    });

    $("btnQuoteAdminLogout").addEventListener("click", async () => {
      api.adminLogout();
      state.isAdmin = false;
      state.quotes = api.filterPublicQuotes(state.quotes || []);
      syncAdminUiState();
      updateHistoryBadges();
      renderHistoryView();
      closeSheet("adminSheetBackdrop");
      showToast("Đã thoát chế độ Admin");
    });

    ["btnUnitPicker", "btnCtQuoteMeta", "btnCtConfigCapsule"].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener("click", () => openSheet("configSheetBackdrop"));
    });

    document.querySelectorAll("[data-close-sheet]").forEach((btn) => {
      btn.addEventListener("click", () => closeSheet(btn.getAttribute("data-close-sheet")));
    });
    document.querySelectorAll(".m-sheet-backdrop").forEach((bd) => {
      bd.addEventListener("click", (e) => {
        if (e.target === bd) bd.classList.remove("open");
      });
    });

    // Image picker inside Item Edit / External Item sheet
    $("btnPickEditImg").addEventListener("click", () => $("mEditImgFileInput").click());
    $("mEditImgFileInput").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const uri = await compressImageFileToDataUri(file);
        state.editingCustomImage = uri;
        $("mEditImgPreview").src = uri;
        $("btnClearEditImg").style.display = "inline-flex";
      } catch (err) {
        showToast(err.message || "Không tải được ảnh");
      } finally {
        e.target.value = "";
      }
    });
    $("btnClearEditImg").addEventListener("click", () => {
      state.editingCustomImage = "";
      const existing = !state.isCreatingExternal && state.quote ? state.quote.items[state.editingIdx] : null;
      const previewItem = existing ? Object.assign({}, existing, { customImage: "" }) : null;
      $("mEditImgPreview").src = previewItem ? getItemThumbSrc(previewItem) : FALLBACK_SVG_LIGHT;
      $("btnClearEditImg").style.display = "none";
    });

    // Direct inline quantity typing in stepper
    document.addEventListener("change", (e) => {
      const qtyInput = e.target.closest("[data-qty-input-idx]");
      if (qtyInput) {
        const idx = Number(qtyInput.getAttribute("data-qty-input-idx"));
        const item = state.quote && state.quote.items[idx];
        if (!item) return;
        item.sl = Math.max(1, Math.round(Number(qtyInput.value) || 1));
        persistDraft();
        renderQuoteView();
      }
    });

    // Delegated clicks
    document.addEventListener("click", async (e) => {
      if (e.target.closest("[data-qty-input-idx]")) {
        e.stopPropagation();
        return;
      }

      if (e.target.closest("[data-open-external]")) {
        openExternalCreateSheet();
        return;
      }

      if (e.target.closest("[data-open-bulk]")) {
        openSheet("bulkSheetBackdrop");
        return;
      }

      if (e.target.closest("[data-goto-catalog]")) {
        switchTab("catalog");
        setTimeout(() => $("mCatalogSearch").focus(), 120);
        return;
      }

      const mContractBtn = e.target.closest("[data-m-contract-id]");
      if (mContractBtn) {
        e.stopPropagation();
        openMobileContractSheet(mContractBtn.getAttribute("data-m-contract-id"));
        return;
      }

      const mHandoverBtn = e.target.closest("[data-m-handover-id]");
      if (mHandoverBtn) {
        e.stopPropagation();
        openMobileHandoverSheet(mHandoverBtn.getAttribute("data-m-handover-id"));
        return;
      }

      const delQuoteBtn = e.target.closest("[data-del-quote-id]");
      if (delQuoteBtn) {
        e.stopPropagation();
        const qId = delQuoteBtn.getAttribute("data-del-quote-id");
        if (!qId || !confirm("Xóa báo giá này khỏi lịch sử Google Sheets?")) return;
        try {
          const res = await api.deleteQuote(qId);
          if (res && Array.isArray(res.quotes)) state.quotes = res.quotes;
          updateHistoryBadges();
          renderHistoryView();
          showToast("Đã xóa báo giá");
        } catch (err) {
          showToast(err.message || "Không xóa được báo giá");
        }
        return;
      }

      const stepBtn = e.target.closest("[data-step-idx]");
      if (stepBtn) {
        e.stopPropagation();
        const idx = Number(stepBtn.getAttribute("data-step-idx"));
        const delta = Number(stepBtn.getAttribute("data-delta"));
        const item = state.quote.items[idx];
        if (!item) return;
        const nextSl = (Number(item.sl) || 1) + delta;
        if (nextSl <= 0) {
          state.quote.items.splice(idx, 1);
          showToast(`Đã xóa ${item.msp || item.ten || "dòng hàng"}`);
        } else {
          item.sl = nextSl;
        }
        persistDraft();
        renderQuoteView();
        return;
      }

      const editTrigger = e.target.closest("[data-edit-idx]");
      if (editTrigger) {
        openExistingItemEditSheet(Number(editTrigger.getAttribute("data-edit-idx")));
        return;
      }

      const addBtn = e.target.closest("[data-add-msp]");
      if (addBtn) {
        const msp = addBtn.getAttribute("data-add-msp").toUpperCase();
        const prod = state.productMap.get(msp);
        if (!prod) return;
        const existing = state.quote.items.find((it) => !it.isExternal && String(it.msp).toUpperCase() === msp);
        if (existing) {
          existing.sl = (Number(existing.sl) || 0) + 1;
        } else {
          state.quote.items.push(makeQuoteItem(prod, 1));
        }
        persistDraft();
        renderQuoteView();
        renderCatalogResults();
        showToast(`Đã thêm ${prod.ten}`);
        return;
      }

      const payBtn = e.target.closest("[data-pay-preset]");
      if (payBtn) {
        const key = payBtn.getAttribute("data-pay-preset");
        const preset = (cfg.PAYMENT_PRESETS || []).find((p) => p.key === key);
        if (preset) {
          state.quote.ptttTitle = preset.title;
          state.quote.ptttLine1 = preset.line1;
          state.quote.ptttLine2 = preset.line2;
          persistDraft();
          renderPaymentChips();
          showToast(`Đã chọn thanh toán ${preset.label}`);
        }
        return;
      }

      const histRow = e.target.closest("[data-load-quote-id]");
      if (histRow) {
        const qId = histRow.getAttribute("data-load-quote-id");
        const chosen = (state.quotes || []).find((x) => String(x.id) === String(qId));
        if (chosen) {
          const payload = chosen.payload && typeof chosen.payload === "object" ? chosen.payload : chosen;
          state.quote = Object.assign(createEmptyQuote(), JSON.parse(JSON.stringify(payload)));
          persistDraft();
          renderQuoteView();
          switchTab("quote");
          showToast(`Đã nạp báo giá ${state.quote.soBg}`);
        }
      }
    });

    $("btnSaveEditItem").addEventListener("click", () => {
      const sl = Math.max(1, Number($("mEditSl").value) || 1);
      const ck = Math.min(100, Math.max(0, Number($("mEditCk").value) || 0));
      const giaIn = Math.max(0, Number($("mEditGiaIn").value) || 0);
      const giaHop = Math.max(0, Number($("mEditGiaHop").value) || 0);

      if (state.isCreatingExternal) {
        const ten = ($("mEditTen").value || "").trim();
        if (!ten) {
          showToast("Vui lòng nhập tên sản phẩm ngoài Minh Long");
          $("mEditTen").focus();
          return;
        }
        const giaLe = Math.max(0, Number($("mEditGiaLe").value) || 0);
        const msp = ($("mEditMsp").value || "").trim();
        const bo = ($("mEditBo").value || "").trim();
        const dvt = ($("mEditDvt").value || "").trim() || "Cái";

        state.quote.items.push({
          msp,
          ten,
          bo,
          hoaVan: "",
          tenB2b: ten,
          dvt,
          sl,
          giaLe,
          ck,
          giaBan: calcGiaBan(giaLe, ck),
          giaIn,
          giaHop,
          giaTui: 0,
          customImage: state.editingCustomImage || "",
          hideImage: false,
          isExternal: true,
          matched: true
        });
        if (giaIn > 0 || giaHop > 0) state.quote.quoteType = "b2b";
        closeSheet("itemEditSheetBackdrop");
        persistDraft();
        renderQuoteView();
        switchTab("quote");
        showToast(`Đã thêm SP ngoài ML: ${ten}`);
        return;
      }

      const item = state.quote.items[state.editingIdx];
      if (!item) return;

      if (item.isExternal) {
        const ten = ($("mEditTen").value || "").trim();
        if (!ten) {
          showToast("Vui lòng nhập tên sản phẩm");
          $("mEditTen").focus();
          return;
        }
        item.ten = ten;
        item.tenB2b = ten;
        item.msp = ($("mEditMsp").value || "").trim();
        item.bo = ($("mEditBo").value || "").trim();
        item.dvt = ($("mEditDvt").value || "").trim() || "Cái";
        item.giaLe = Math.max(0, Number($("mEditGiaLe").value) || 0);
      }

      item.sl = sl;
      item.ck = ck;
      item.giaBan = calcGiaBan(item.giaLe, item.ck);
      item.giaIn = giaIn;
      item.giaHop = giaHop;
      item.customImage = state.editingCustomImage || "";

      if (giaIn > 0 || giaHop > 0) state.quote.quoteType = "b2b";
      closeSheet("itemEditSheetBackdrop");
      persistDraft();
      renderQuoteView();
    });

    $("btnDeleteEditItem").addEventListener("click", () => {
      if (!state.isCreatingExternal && state.editingIdx >= 0 && state.quote.items[state.editingIdx]) {
        const removed = state.quote.items.splice(state.editingIdx, 1)[0];
        closeSheet("itemEditSheetBackdrop");
        persistDraft();
        renderQuoteView();
        showToast(`Đã xóa ${removed.msp || removed.ten || "dòng hàng"}`);
      }
    });

    $("btnConfirmBulkAdd").addEventListener("click", () => {
      const raw = ($("mBulkInput").value || "").trim();
      if (!raw) return;
      const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      let addedCount = 0;
      for (const line of lines) {
        const parts = line.split(/[\s,;|\t]+/).filter(Boolean);
        if (!parts.length) continue;
        const code = parts[0].toUpperCase();
        const qty = parts.length > 1 ? Math.max(1, Number(parts[1]) || 1) : 1;
        const prod = state.productMap.get(code);
        if (prod) {
          const ex = state.quote.items.find((it) => !it.isExternal && String(it.msp).toUpperCase() === code);
          if (ex) ex.sl = (Number(ex.sl) || 0) + qty;
          else state.quote.items.push(makeQuoteItem(prod, qty));
          addedCount++;
        }
      }
      $("mBulkInput").value = "";
      closeSheet("bulkSheetBackdrop");
      persistDraft();
      renderQuoteView();
      switchTab("quote");
      showToast(addedCount > 0 ? `Đã thêm ${addedCount} mã sản phẩm` : "Không tìm thấy mã hợp lệ");
    });

    $("btnApplyGlobalCk").addEventListener("click", () => {
      const ck = Number(state.quote.chietKhauMacDinh) || 0;
      state.quote.items.forEach((it) => {
        it.ck = ck;
        it.giaBan = calcGiaBan(it.giaLe, ck);
      });
      persistDraft();
      renderQuoteView();
      showToast(`Đã áp chiết khấu ${ck}% cho toàn bộ dòng`);
    });

    const fieldMap = [
      ["mTenKh", "tenKhachHang"],
      ["mNguoiLh", "nguoiLienHe"],
      ["mTelKh", "telKh"],
      ["mDiaChi", "diaChi"],
      ["mTenNvkd", "tenNvkd"],
      ["mTelNvkd", "telNvkd"]
    ];
    fieldMap.forEach(([id, prop]) => {
      $(id).addEventListener("input", (e) => {
        state.quote[prop] = e.target.value;
        persistDraft();
      });
    });

    $("mSelUnit").addEventListener("change", (e) => {
      const unit = e.target.value;
      state.quote.headerUnit = unit;
      const bank = getEffectiveBankPreset(unit, state.quote.hideVat);
      if (bank) {
        state.quote.tkTen = bank.tkTen;
        state.quote.tkSo = bank.tkSo;
      }
      persistDraft();
      renderQuoteView();
      if (state.activeTab === "preview") renderPreviewView();
    });

    $("mSelQuoteType").addEventListener("change", (e) => {
      state.quote.quoteType = e.target.value;
      persistDraft();
      renderQuoteView();
    });

    $("mSoBg").addEventListener("input", (e) => {
      state.quote.soBg = e.target.value.trim();
      persistDraft();
      renderQuoteView();
    });

    $("mDefaultCk").addEventListener("input", (e) => {
      state.quote.chietKhauMacDinh = Math.min(100, Math.max(0, Number(e.target.value) || 0));
      persistDraft();
      renderQuoteView();
    });

    $("mVatPct").addEventListener("input", (e) => {
      const nextVat = Math.min(100, Math.max(0, Number(e.target.value) || 0));
      state.quote.vatPercent = nextVat;
      if (typeof state.quote.ghiChu === "string" && /VAT\s*\(\d+%\)/i.test(state.quote.ghiChu)) {
        state.quote.ghiChu = state.quote.ghiChu.replace(/VAT\s*\(\d+%\)/gi, `VAT (${nextVat}%)`);
      }
      persistDraft();
      renderQuoteView();
    });

    const applyMobileHideVat = (checked) => {
      state.quote.hideVat = Boolean(checked);
      const curNote = String(state.quote.ghiChu || "").trim();
      if (state.quote.hideVat && /^Giá trên đã bao gồm VAT\s*\(\d+(?:[.,]\d+)?%\)\.?$/i.test(curNote)) {
        state.quote.ghiChu = "";
      } else if (!state.quote.hideVat && !curNote && state.quote.quoteType !== "b2b") {
        state.quote.ghiChu = `Giá trên đã bao gồm VAT (${state.quote.vatPercent || 10}%).`;
      }
      const nextBank = getEffectiveBankPreset(state.quote.headerUnit, state.quote.hideVat);
      if (nextBank) {
        state.quote.tkTen = nextBank.tkTen;
        state.quote.tkSo = nextBank.tkSo;
      }
      persistDraft();
      renderQuoteView();
      if (state.activeTab === "preview") renderPreviewView();
      showToast(
        state.quote.hideVat
          ? `Đã bật Gộp & ẩn VAT — STK: NGUYEN DUC ANH (VPBank 10082008)`
          : "Đã tắt Gộp & ẩn VAT — khôi phục STK đơn vị"
      );
    };

    if ($("btnCtHideVat")) {
      $("btnCtHideVat").addEventListener("click", () => applyMobileHideVat(!state.quote.hideVat));
    }
    if ($("mHideVat")) {
      $("mHideVat").addEventListener("change", (e) => applyMobileHideVat(e.target.checked));
    }
    if ($("mHideRetailPrice")) {
      $("mHideRetailPrice").addEventListener("change", (e) => {
        state.quote.hideRetailPrice = Boolean(e.target.checked);
        persistDraft();
        if (state.activeTab === "preview") renderPreviewView();
      });
    }
    if ($("mHideDiscount")) {
      $("mHideDiscount").addEventListener("change", (e) => {
        state.quote.hideDiscount = Boolean(e.target.checked);
        persistDraft();
        if (state.activeTab === "preview") renderPreviewView();
      });
    }

    $("mShipFee").addEventListener("input", (e) => {
      state.quote.phiVanChuyen = Math.max(0, Number(e.target.value) || 0);
      persistDraft();
      renderQuoteView();
    });

    $("mCatalogSearch").addEventListener("input", () => renderCatalogResults());
    $("btnClearSearch").addEventListener("click", () => {
      $("mCatalogSearch").value = "";
      renderCatalogResults();
    });

    document.querySelectorAll("[data-bo-filter]").forEach((chip) => {
      chip.addEventListener("click", () => {
        state.boFilter = chip.getAttribute("data-bo-filter") || "";
        document.querySelectorAll("[data-bo-filter]").forEach((c) => c.classList.toggle("active", c === chip));
        renderCatalogResults();
      });
    });

    $("mHistorySearch").addEventListener("input", () => renderHistoryView());
    $("btnRefreshHistory").addEventListener("click", () => syncHistoryQuotes(true));

    const validateMobileCustomerForPdf = () => {
      const q = state.quote || {};
      if (!Array.isArray(q.items) || !q.items.length) {
        showToast("Vui lòng thêm ít nhất 1 sản phẩm vào báo giá");
        return false;
      }
      if (!String(q.tenKhachHang || "").trim()) {
        showToast("Vui lòng nhập tên khách hàng / công ty");
        if ($("mTenKh")) $("mTenKh").focus();
        return false;
      }
      if (!String(q.nguoiLienHe || "").trim()) {
        showToast("Vui lòng nhập tên người liên hệ");
        if ($("mNguoiLh")) $("mNguoiLh").focus();
        return false;
      }
      const cleanTel = String(q.telKh || "").trim().replace(/[\s.\-]+/g, "");
      if (!/^\d{10,11}$/.test(cleanTel)) {
        showToast("Vui lòng nhập SĐT khách hàng hợp lệ (10–11 số)");
        if ($("mTelKh")) $("mTelKh").focus();
        return false;
      }
      q.telKh = cleanTel;
      if ($("mTelKh")) $("mTelKh").value = cleanTel;
      if (!String(q.diaChi || "").trim()) {
        showToast("Vui lòng nhập địa chỉ khách hàng");
        if ($("mDiaChi")) $("mDiaChi").focus();
        return false;
      }
      return true;
    };

    const printQuotePdfDirectMobile = () => {
      if (!validateMobileCustomerForPdf()) return;
      autoSaveBeforeExport();
      const html = tpl.buildQuotationHTML(state.quote, state.settings);
      let printFrame = document.getElementById("mobileHiddenPrintFrame");
      if (!printFrame) {
        printFrame = document.createElement("iframe");
        printFrame.id = "mobileHiddenPrintFrame";
        printFrame.title = "In báo giá PDF";
        printFrame.style.cssText =
          "position:fixed;right:0;bottom:0;width:210mm;height:297mm;opacity:0;pointer-events:none;border:0;z-index:-1;";
        document.body.appendChild(printFrame);
      }
      let printed = false;
      const doPrint = () => {
        if (printed) return;
        printed = true;
        try {
          printFrame.contentWindow.focus();
          printFrame.contentWindow.print();
        } catch {
          showToast("Không mở được hộp thoại in PDF trên trình duyệt này");
        }
      };
      printFrame.onload = () => {
        try {
          const doc = printFrame.contentDocument;
          const imgs = doc ? Array.from(doc.images || []) : [];
          const pending = imgs.filter((img) => !img.complete);
          if (!pending.length) {
            setTimeout(doPrint, 100);
            return;
          }
          let done = 0;
          const onImg = () => {
            done++;
            if (done >= pending.length) setTimeout(doPrint, 100);
          };
          pending.forEach((img) => {
            img.addEventListener("load", onImg, { once: true });
            img.addEventListener("error", onImg, { once: true });
          });
          setTimeout(doPrint, 2200);
        } catch {
          doPrint();
        }
      };
      printFrame.srcdoc = html;
    };

    $("btnGoPreviewCta").addEventListener("click", () => {
      if (state.isAdmin) {
        switchTab("preview");
      } else {
        printQuotePdfDirectMobile();
      }
    });

    const handleSaveCloud = async () => {
      if (!state.quote.items.length) {
        showToast("Vui lòng thêm ít nhất 1 sản phẩm");
        return;
      }
      persistDraft();
      showToast("Đang lưu lên Google Sheets...");
      try {
        const res = await api.saveQuote(state.quote);
        if (res && Array.isArray(res.quotes)) state.quotes = res.quotes;
        updateHistoryBadges();
        showToast(res && res.synced ? "Đã lưu đồng bộ lên Google Sheets" : "Đã lưu vào lịch sử máy");
      } catch {
        showToast("Đã lưu bản nháp trên thiết bị");
      }
    };
    $("btnQuickSaveCloud").addEventListener("click", handleSaveCloud);
    $("btnSaveSheetsMobile").addEventListener("click", handleSaveCloud);

    const openPrintableA4 = async (autoPrint) => {
      if (!state.isAdmin) {
        printQuotePdfDirectMobile();
        return;
      }
      autoSaveBeforeExport();
      const html = tpl.buildQuotationHTML(state.quote, state.settings);
      const win = window.open("", "_blank");
      if (!win) {
        showToast("Hãy cho phép mở tab mới để in PDF");
        return;
      }
      win.document.open();
      win.document.write(html);
      win.document.close();
      if (autoPrint) {
        setTimeout(() => {
          win.focus();
          win.print();
        }, 450);
      }
    };
    $("btnExportPdfMobile").addEventListener("click", () => openPrintableA4(true));
    $("btnOpenFullA4Tab").addEventListener("click", () => openPrintableA4(false));

    $("btnExportExcelMobile").addEventListener("click", async () => {
      if (!xlsxExp) return;
      autoSaveBeforeExport();
      showToast("Đang tạo file Excel kèm ảnh...");
      try {
        const res = await xlsxExp.exportExcelFile(state.quote, state.settings);
        showToast(`Đã tải ${res.filename}`);
      } catch (err) {
        showToast("Không xuất được Excel: " + (err.message || err));
      }
    });

    $("btnCopyZaloMobile").addEventListener("click", async () => {
      autoSaveBeforeExport();
      const q = state.quote;
      const totals = tpl.computeTotals(q.items, q.vatPercent, q);
      const hideVat = Boolean(totals.hideVat);
      const itemLines = totals.rows.map((r, i) => {
        const uPrice = hideVat ? r.effectiveUnitDisplay : r.giaBan;
        const lTotal = hideVat ? r.thanhTienDisplay : r.thanhTien;
        return `${i + 1}. ${r.displayName || r.ten}${r.msp ? " (" + r.msp + ")" : ""}: ${r.sl} ${r.dvt} × ${tpl.fmtMoney(uPrice)} = ${tpl.fmtMoney(lTotal)} ₫`;
      });
      const summaryLines = hideVat
        ? [`TỔNG THANH TOÁN: ${tpl.fmtMoney(totals.grandTotal)} ₫`]
        : [
            `Trước VAT: ${tpl.fmtMoney(totals.subtotal)} ₫`,
            `VAT (${totals.vatRate}%): ${tpl.fmtMoney(totals.vatAmount)} ₫`,
            `TỔNG THANH TOÁN: ${tpl.fmtMoney(totals.grandTotal)} ₫`
          ];
      const lines = [
        `BÁO GIÁ ${getUnitLabel(q.headerUnit).toUpperCase()} (${q.soBg})`,
        q.tenKhachHang ? `Kính gửi: ${q.tenKhachHang}` : "",
        "------------------------",
        ...itemLines,
        "------------------------",
        ...summaryLines
      ].filter(Boolean);
      try {
        await navigator.clipboard.writeText(lines.join("\n"));
        showToast("Đã sao chép tóm tắt báo giá gửi Zalo");
      } catch {
        showToast("Không thể truy cập clipboard");
      }
    });

    // Mobile Contract (Form thông tin pháp lý Công ty Bên A) & BBGH events
    const savedSelect = $("mContractSavedSelect");
    if (savedSelect) {
      savedSelect.addEventListener("change", () => {
        const list = savedSelect._profiles || [];
        const p = list[Number(savedSelect.value)];
        if (!p) return;
        $("mCtBuyerName").value = p.companyName || "";
        $("mCtBuyerMst").value = p.mst || "";
        $("mCtBuyerPhone").value = p.phone || "";
        $("mCtBuyerAddr").value = p.address || "";
        $("mCtBuyerRep").value = p.rep || "";
        $("mCtBuyerPos").value = p.position || "Giám Đốc";
        if ($("mCtBuyerAuthDoc")) $("mCtBuyerAuthDoc").value = p.authDoc || "";
        $("mCtBuyerBank").value = p.bank || "";
        showToast(`Đã điền pháp lý: ${p.companyName}`);
      });
    }

    const btnMCopyAddr = $("btnMCopyQuoteAddr");
    if (btnMCopyAddr) {
      btnMCopyAddr.addEventListener("click", () => {
        const q = state.activeDocQuote;
        if (q && q.diaChi) {
          $("mCtBuyerAddr").value = q.diaChi;
          showToast("Đã lấy địa chỉ từ báo giá");
        } else {
          showToast("Báo giá này chưa ghi địa chỉ");
        }
      });
    }

    const btnMCtWord = $("btnMCtWord");
    if (btnMCtWord) {
      btnMCtWord.addEventListener("click", () => {
        const d = collectMobileContractForm();
        if (!d) return;
        const html = chm.buildContractHTML(d, state.activeDocQuote);
        const fname = sanitizeDocFileName(`HopDong_${d.contractNo || state.activeDocQuote.soBg}_${d.buyerName}`);
        chm.downloadWordDoc(html, fname);
        showToast(`Đã tải ${fname}.doc`);
      });
    }

    const btnMCtPdf = $("btnMCtPdf");
    if (btnMCtPdf) {
      btnMCtPdf.addEventListener("click", () => {
        const d = collectMobileContractForm();
        if (!d) return;
        const html = chm.buildContractHTML(d, state.activeDocQuote);
        const fname = sanitizeDocFileName(`HopDong_${d.contractNo || state.activeDocQuote.soBg}_${d.buyerName}`);
        previewOrPrintLegalHtml(html, fname);
      });
    }

    const mHoBuyerAddr = $("mHoBuyerAddr");
    const mHoDeliveryAddr = $("mHoDeliveryAddr");
    if (mHoBuyerAddr && mHoDeliveryAddr) {
      mHoBuyerAddr.addEventListener("input", () => {
        if (!state.mobileHoDeliveryEdited) {
          mHoDeliveryAddr.value = mHoBuyerAddr.value;
        }
      });
      mHoDeliveryAddr.addEventListener("input", () => {
        state.mobileHoDeliveryEdited = mHoDeliveryAddr.value.trim() !== mHoBuyerAddr.value.trim();
      });
    }

    const btnMHoExcel = $("btnMHoExcel");
    if (btnMHoExcel) {
      btnMHoExcel.addEventListener("click", async () => {
        const ho = collectMobileHandoverForm();
        if (!ho) return;
        const fname = sanitizeDocFileName(`BBGH_${(state.activeDocQuote && state.activeDocQuote.soBg) || ""}_${ho.buyerName}`);
        await chm.downloadHandoverExcel(ho, fname);
        showToast(`Đã tải ${fname}.xlsx`);
      });
    }

    const btnMHoWord = $("btnMHoWord");
    if (btnMHoWord) {
      btnMHoWord.addEventListener("click", () => {
        const ho = collectMobileHandoverForm();
        if (!ho) return;
        const html = chm.buildHandoverHTML(ho);
        const fname = sanitizeDocFileName(`BBGH_${(state.activeDocQuote && state.activeDocQuote.soBg) || ""}_${ho.buyerName}`);
        chm.downloadWordDoc(html, fname);
        showToast(`Đã tải ${fname}.doc`);
      });
    }

    const btnMHoPdf = $("btnMHoPdf");
    if (btnMHoPdf) {
      btnMHoPdf.addEventListener("click", () => {
        const ho = collectMobileHandoverForm();
        if (!ho) return;
        const html = chm.buildHandoverHTML(ho);
        const fname = sanitizeDocFileName(`BBGH_${(state.activeDocQuote && state.activeDocQuote.soBg) || ""}_${ho.buyerName}`);
        previewOrPrintLegalHtml(html, fname);
      });
    }
  }

  async function init() {
    buildProductIndex(window.FALLBACK_PRODUCTS || []);

    // Always start clean & empty on a new session; preserve active draft during cross-module navigation
    let initialQuote = null;
    if (sessionStorage.getItem("ml_mobile_session_active") === "1") {
      try {
        const raw = localStorage.getItem(cfg.STORAGE_KEYS.DRAFT_QUOTE);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.tenKhachHang !== "Công ty TNHH Thương Mại HALORA") {
            initialQuote = parsed;
          }
        }
      } catch {
        initialQuote = null;
      }
    }
    sessionStorage.setItem("ml_mobile_session_active", "1");
    state.quote = initialQuote || createEmptyQuote();
    if (state.quote && state.quote.hideVat && isCorporatePresetBankSo(state.quote.tkSo)) {
      const pBank = getEffectiveBankPreset(state.quote.headerUnit, true);
      if (pBank) {
        state.quote.tkTen = pBank.tkTen;
        state.quote.tkSo = pBank.tkSo;
      }
    }

    // Load cached history immediately
    try {
      const rawQuotes = localStorage.getItem(cfg.STORAGE_KEYS.QUOTES_CACHE);
      if (rawQuotes) state.quotes = JSON.parse(rawQuotes) || [];
    } catch {
      state.quotes = [];
    }

    syncAdminUiState();
    updateHistoryBadges();
    bindEvents();
    renderQuoteView();
    if (state.activeTab !== "quote") switchTab(state.activeTab);

    // Fast lightweight history sync right away (handles both Admin & Public quotes!)
    syncHistoryQuotes(false);

    // Full catalog & settings sync in background
    if (api && typeof api.bootstrap === "function") {
      try {
        const boot = await api.bootstrap();
        if (boot) {
          if (Array.isArray(boot.products) && boot.products.length > 100) {
            buildProductIndex(boot.products);
          }
          if (boot.settings) {
            state.settings = Object.assign({}, cfg.DEFAULT_SETTINGS, boot.settings);
          }
          if (!state.isAdmin && Array.isArray(boot.quotes) && boot.quotes.length >= state.quotes.length) {
            state.quotes = boot.quotes;
            updateHistoryBadges();
          }
          renderQuoteView();
          if (state.activeTab === "history") renderHistoryView();
        }
      } catch {
        // Fallback already active
      }
    }
  }

  init();
})();
