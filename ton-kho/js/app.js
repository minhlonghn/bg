(function () {
  "use strict";

  const cfg = window.INVENTORY_CONFIG;
  const parser = window.InventoryXlsxParser;
  const sync = window.SheetsSync;
  const smartSearch = window.InventorySmartSearch;

  const PLACEHOLDER_SVG =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120" fill="none">' +
        '<rect width="120" height="120" fill="#F8FAFC"/>' +
        '<circle cx="60" cy="54" r="22" stroke="#CBD5E1" stroke-width="2"/>' +
        '<path d="M36 80C42 74 78 74 84 80" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round"/>' +
        "</svg>"
    );

  const state = {
    view: "combined", // "combined" | "hn" | "nm" | "batch"
    snapshot: null,
    pendingParsed: null,
    combinedItems: [],
    combinedMap: new Map(),
    zeroStrippedMap: new Map(),
    hnItems: [],
    nmItems: [],
    nmWarehouseCounts: new Map(),
    multiCodeActive: false,
    multiCodeOrderMap: new Map(),
    multiCodeRequested: [],
    filteredList: [],
    showAllList: false,
    page: 1,
    pageSize: cfg.PAGE_SIZE || 100,
    batchResults: [],
    batchHasCustomQty: false,
    isSyncing: false,
    priceMap: new Map(),
    priceZeroMap: new Map(),
    vatRate: 8,
    smart: {
      metric: "TT", // "TT" | "TA"
      scope: "HN", // "HN" | "NM" | "ALL"
      minQtyRaw: "",
      vatMode: "inc", // "inc" (+VAT) | "exc" (Chưa VAT)
      priceMinRaw: "",
      priceMaxRaw: ""
    }
  };

  const els = {};

  function cacheDom() {
    [
      "globalDropOverlay",
      "headerDateStamp",
      "btnOpenSheetsModal",
      "syncIndicatorDot",
      "syncStatusText",
      "btnToggleImporter",
      "pendingPushBanner",
      "pendingPushDesc",
      "btnQuickPushLocalToSheet",
      "importerSection",
      "btnCloseImporter",
      "dropZoneBox",
      "excelFileInput",
      "parsedPreviewPane",
      "importDateInput",
      "chkAutoPushSheets",
      "btnCommitImport",
      "syncProgressWrap",
      "syncProgressBar",
      "syncProgressLabel",
      "sheetReportBody",
      "summaryStrip",
      "metricDate",
      "metricFileMeta",
      "metricHnTt",
      "metricHnSub",
      "metricNmTt",
      "metricNmSub",
      "metricAvailableSkus",
      "metricTotalSkus",
      "ledgerSection",
      "searchInput",
      "btnToggleSmartFilter",
      "smartToggleLabel",
      "smartFilterTray",
      "smartMinQtyInput",
      "smartPriceMinInput",
      "smartPriceMaxInput",
      "btnResetSmartFilter",
      "smartActiveStrip",
      "btnToggleMultiCode",
      "multiCodeTray",
      "multiCodeInput",
      "multiCodeStatus",
      "multiCodeMissing",
      "btnCopyMultiForExcel",
      "btnSwitchToBatchTab",
      "btnClearMultiCode",
      "warehouseFilter",
      "stockStateFilter",
      "sortSelect",
      "btnCopyFilteredExcel",
      "btnExportCsv",
      "ledgerHeading",
      "resultCountText",
      "searchIdleState",
      "searchIdleTitle",
      "searchIdleHint",
      "btnShowAllStock",
      "ledgerTableWrap",
      "inventoryTableHead",
      "inventoryTableBody",
      "inventoryMobileCards",
      "paginationBar",
      "pageInfoText",
      "btnPrevPage",
      "btnNextPage",
      "batchSection",
      "batchTextarea",
      "btnRunBatchCheck",
      "btnClearBatch",
      "batchSummaryText",
      "btnCopyBatchStocksOnly",
      "btnCopyBatchFullExcel",
      "btnExportBatchCsv",
      "batchTableHead",
      "batchResultBody",
      "detailModal",
      "detailModalTitle",
      "detailModalSub",
      "detailProductImg",
      "detailSpecsGrid",
      "detailWarehousesBody",
      "sheetsModal",
      "gasUrlInput",
      "btnSaveAndTestGas",
      "btnPullRemoteNow",
      "btnPushCurrentNow",
      "openSpreadsheetLink",
      "gasTestMessage",
      "updateLogSection",
      "updateLogBody",
      "btnCopyGasSource",
      "gasSourceBox",
      "toast"
    ].forEach((id) => {
      els[id] = document.getElementById(id);
    });
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtNum(val) {
    const n = Number(val) || 0;
    return n.toLocaleString("vi-VN");
  }

  function fmtMoney(val) {
    const n = Math.round(Number(val) || 0);
    return n > 0 ? n.toLocaleString("en-US") : "-";
  }

  function initPriceCatalog() {
    state.priceMap = new Map();
    state.priceZeroMap = new Map();

    let vatRate = 8;
    try {
      const settingsRaw = localStorage.getItem("ml_settings_cache_v1");
      if (settingsRaw) {
        const s = JSON.parse(settingsRaw);
        const parsedVat = Number(s && s.vat_percent);
        if (!Number.isNaN(parsedVat) && parsedVat >= 0 && parsedVat <= 30) {
          vatRate = parsedVat;
        }
      }
    } catch {
      // keep default 8%
    }
    state.vatRate = vatRate;

    const indexList = (list) => {
      if (!Array.isArray(list)) return;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (!p || !p.msp) continue;
        const mspKey = String(p.msp).trim().toUpperCase();
        const gia = Number(p.gia) || 0;
        if (!mspKey || gia <= 0) continue;
        state.priceMap.set(mspKey, gia);
        const stripped = mspKey.replace(/^0+/, "");
        if (stripped && !state.priceZeroMap.has(stripped)) {
          state.priceZeroMap.set(stripped, gia);
        }
      }
    };

    indexList(window.FALLBACK_PRODUCTS);
    try {
      const cachedRaw = localStorage.getItem("ml_products_cache_v1");
      if (cachedRaw) indexList(JSON.parse(cachedRaw));
    } catch {
      // ignore
    }
  }

  function getProductPriceInfo(msp) {
    const raw = String(msp || "").trim().toUpperCase();
    let giaChuaVat = raw ? (state.priceMap.get(raw) || 0) : 0;
    if (!giaChuaVat && raw) {
      const stripped = raw.replace(/^0+/, "");
      if (stripped) giaChuaVat = state.priceZeroMap.get(stripped) || 0;
    }
    const vatRate = Number(state.vatRate != null ? state.vatRate : 8);
    const giaCoVat = giaChuaVat > 0 ? Math.round(giaChuaVat * (1 + vatRate / 100)) : 0;
    return { giaChuaVat, giaCoVat, vatRate };
  }

  function fmtIsoToVnDate(iso) {
    if (!iso) return "--/--/----";
    const s = String(iso).trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) return m[3] + "/" + m[2] + "/" + m[1];
    return s;
  }

  function fmtDateTimeShort(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return String(isoStr);
    const pad = (x) => String(x).padStart(2, "0");
    return (
      pad(d.getHours()) +
      ":" +
      pad(d.getMinutes()) +
      " " +
      pad(d.getDate()) +
      "/" +
      pad(d.getMonth() + 1) +
      "/" +
      d.getFullYear()
    );
  }

  function stockClass(val) {
    const n = Number(val) || 0;
    if (n > 0) return "stock-val stock-pos";
    if (n < 0) return "stock-val stock-neg";
    return "stock-val stock-zero";
  }

  let toastTimer = null;
  function showToast(msg) {
    if (!els.toast) return;
    els.toast.textContent = msg;
    els.toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, 3600);
  }

  function setSyncUiState(mode, label) {
    els.syncIndicatorDot.setAttribute("data-state", mode);
    els.syncStatusText.textContent = label;
  }

  function buildIndexes(snapshot) {
    state.combinedItems = [];
    state.combinedMap = new Map();
    state.zeroStrippedMap = new Map();
    state.hnItems = [];
    state.nmItems = [];
    state.nmWarehouseCounts = new Map();

    if (!snapshot) return;

    const hnRows = Array.isArray(snapshot.hnRows) ? snapshot.hnRows : [];
    const nmRows = Array.isArray(snapshot.nmRows) ? snapshot.nmRows : [];

    function getOrCreateCombined(msp, ten, bo, hoaVan, cl) {
      const key = msp.toUpperCase();
      let entry = state.combinedMap.get(key);
      if (!entry) {
        entry = {
          key,
          msp,
          ten: ten || "",
          bo: bo || "",
          hoaVan: hoaVan || "",
          dvt: "",
          cl: cl || "",
          dongSp: "",
          dhGiuTon: "",
          hnTT: 0,
          hnTA: 0,
          hasHnRow: false,
          nmTT: 0,
          nmTA: 0,
          nmByKho: new Map(),
          nmBreakdown: [],
          allWarehouses: [],
          totalTT: 0,
          totalTA: 0,
          searchKey: ""
        };
        state.combinedMap.set(key, entry);
      } else {
        if (!entry.ten && ten) entry.ten = ten;
        if (!entry.bo && bo) entry.bo = bo;
        if (!entry.hoaVan && hoaVan) entry.hoaVan = hoaVan;
        if (!entry.cl && cl) entry.cl = cl;
      }
      return entry;
    }

    for (let i = 0; i < hnRows.length; i++) {
      const r = hnRows[i];
      const msp = String(r[0] || "").trim();
      if (!msp) continue;
      const ten = String(r[1] || "").trim();
      const bo = String(r[2] || "").trim();
      const hoaVan = String(r[3] || "").trim();
      const kho = String(r[4] || "KHN").trim().toUpperCase();
      const cl = String(r[5] || "").trim();
      const dvt = String(r[6] || "").trim();
      const tt = Number(r[7]) || 0;
      const ta = Number(r[8]) || 0;
      const dongSp = String(r[9] || "").trim();
      const dhGiuTon = String(r[10] || "").trim();

      const item = {
        msp,
        key: msp.toUpperCase(),
        ten,
        bo,
        hoaVan,
        kho,
        cl,
        dvt,
        tt,
        ta,
        dongSp,
        dhGiuTon,
        searchKey: parser.foldVi(msp + " " + ten + " " + bo + " " + hoaVan + " " + dongSp)
      };
      state.hnItems.push(item);

      const comb = getOrCreateCombined(msp, ten, bo, hoaVan, cl);
      comb.hasHnRow = true;
      comb.hnTT += tt;
      comb.hnTA += ta;
      if (!comb.dvt && dvt) comb.dvt = dvt;
      if (!comb.dongSp && dongSp) comb.dongSp = dongSp;
      if (dhGiuTon) {
        comb.dhGiuTon = comb.dhGiuTon ? comb.dhGiuTon + "; " + dhGiuTon : dhGiuTon;
      }
      comb.allWarehouses.push({
        group: "Kho Hà Nội",
        kho: "KHN",
        cl: cl || "L1",
        tt,
        ta
      });
    }

    for (let i = 0; i < nmRows.length; i++) {
      const r = nmRows[i];
      const msp = String(r[0] || "").trim();
      if (!msp) continue;
      const ten = String(r[1] || "").trim();
      const bo = String(r[2] || "").trim();
      const hoaVan = String(r[3] || "").trim();
      const kho = String(r[4] || "").trim().toUpperCase();
      const cl = String(r[5] || "").trim();
      const tt = Number(r[6]) || 0;
      const ta = Number(r[7]) || 0;

      state.nmWarehouseCounts.set(kho, (state.nmWarehouseCounts.get(kho) || 0) + 1);

      const item = {
        msp,
        key: msp.toUpperCase(),
        ten,
        bo,
        hoaVan,
        kho,
        cl,
        tt,
        ta,
        searchKey: parser.foldVi(msp + " " + ten + " " + bo + " " + hoaVan + " " + kho)
      };
      state.nmItems.push(item);

      const comb = getOrCreateCombined(msp, ten, bo, hoaVan, cl);
      comb.nmTT += tt;
      comb.nmTA += ta;
      const prevWh = comb.nmByKho.get(kho);
      if (prevWh) {
        prevWh.tt += tt;
        prevWh.ta += ta;
      } else {
        comb.nmByKho.set(kho, { kho, cl: cl || "L1", tt, ta });
      }
      comb.allWarehouses.push({
        group: "Kho Nhà máy",
        kho,
        cl: cl || "L1",
        tt,
        ta
      });
    }

    state.combinedMap.forEach((comb) => {
      comb.totalTT = comb.hnTT + comb.nmTT;
      comb.totalTA = comb.hnTA + comb.nmTA;
      comb.nmBreakdown = Array.from(comb.nmByKho.values()).sort(
        (a, b) => b.tt - a.tt || b.ta - a.ta || a.kho.localeCompare(b.kho)
      );
      const whCodes = comb.nmBreakdown.map((w) => w.kho).join(" ");
      comb.searchKey = parser.foldVi(
        comb.msp + " " + comb.ten + " " + comb.bo + " " + comb.hoaVan + " " + comb.dongSp + " " + whCodes
      );
      state.combinedItems.push(comb);
      if (comb.key.startsWith("0")) {
        const stripped = comb.key.replace(/^0+/, "");
        if (stripped.length >= 4 && !state.zeroStrippedMap.has(stripped)) {
          state.zeroStrippedMap.set(stripped, comb.key);
        }
      }
    });

    if (els.multiCodeInput && els.multiCodeInput.value.trim()) {
      refreshMultiCodeStateFromTextarea();
    }
    if (els.batchTextarea && els.batchTextarea.value.trim()) {
      runBatchLookup();
    }
  }

  const HEADER_STOP_WORDS = new Set([
    "msp",
    "ma sp",
    "ma san pham",
    "masp",
    "ma hang",
    "mahang",
    "san pham",
    "sp",
    "ma",
    "code",
    "sku",
    "stt",
    "ten sp",
    "ten san pham",
    "ten hang",
    "so luong",
    "sl",
    "ton kho"
  ]);

  function isIgnoredHeaderToken(raw) {
    const f = parser.foldVi(raw);
    return !f || HEADER_STOP_WORDS.has(f);
  }

  function resolveMspKey(rawCode) {
    const clean = String(rawCode || "").trim().toUpperCase();
    if (!clean) return null;
    if (state.combinedMap.has(clean)) return clean;
    const stripped = clean.replace(/^0+/, "");
    if (stripped.length >= 4 && state.zeroStrippedMap.has(stripped)) {
      return state.zeroStrippedMap.get(stripped);
    }
    return null;
  }

  function getDmsxInfo(rawMsp) {
    return window.DMSX_2026 ? window.DMSX_2026.getInfo(rawMsp) : { valid: false, inDmsx: false, compactLabel: "", shortLabel: "", fullLabel: "", excelLabel: "" };
  }

  function renderDmsxBadge(rawMsp, compact) {
    return window.DMSX_2026 ? window.DMSX_2026.renderBadgeHtml(rawMsp, { compact: Boolean(compact) }) : "";
  }

  function looksLikeSkuToken(token) {
    const s = String(token || "").trim();
    if (s.length < 2 || s.length > 32) return false;
    if (isIgnoredHeaderToken(s)) return false;
    // Mã sản phẩm Minh Long chỉ gồm chữ không dấu, số và ký tự gạch/chấm, không có khoảng trắng
    return /^[A-Za-z0-9._/-]+$/.test(s) && /[A-Za-z0-9]/.test(s);
  }

  /**
   * Trích xuất danh sách mã SP khi người dùng copy 1 cột hoặc cả vùng bảng từ Excel
   */
  function extractCodesFromExcelText(rawText) {
    const lines = String(rawText || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const requested = [];
    const orderMap = new Map();
    const seenRawUpper = new Set();

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (isIgnoredHeaderToken(line)) continue;
      // Nếu dòng copy nhiều cột từ Excel (ngăn bởi Tab)
      if (line.indexOf("\t") !== -1) {
        const cells = line.split("\t").map((c) => c.trim()).filter(Boolean);
        if (!cells.length) continue;

        // Ưu tiên ô nào khớp trực tiếp với mã trong kho
        let matchedInRow = false;
        const rowCandidates = [];
        for (let c = 0; c < cells.length; c++) {
          const cell = cells[c];
          if (isIgnoredHeaderToken(cell)) continue;
          const resolved = resolveMspKey(cell);
          if (resolved) {
            matchedInRow = true;
            if (!orderMap.has(resolved)) {
              orderMap.set(resolved, orderMap.size);
            }
            if (!seenRawUpper.has(resolved)) {
              seenRawUpper.add(resolved);
              requested.push({ rawCode: cell, resolvedKey: resolved });
            }
          } else if (looksLikeSkuToken(cell)) {
            rowCandidates.push(cell);
          }
        }

        // Nếu không ô nào khớp kho (mã không tồn tại), chọn ô giống mã SP nhất (bỏ qua cột STT nhỏ ở cột 0 và cột SL cuối)
        if (!matchedInRow && rowCandidates.length) {
          let chosen = rowCandidates[0];
          if (rowCandidates.length >= 2 && /^\d{1,3}$/.test(rowCandidates[0])) {
            chosen = rowCandidates[1];
          }
          const up = chosen.toUpperCase();
          if (!seenRawUpper.has(up) && !/^\d{1,3}$/.test(up)) {
            seenRawUpper.add(up);
            requested.push({ rawCode: chosen, resolvedKey: null });
          }
        }
        continue;
      }

      // Dòng đơn hoặc nhiều mã cách nhau bởi dấu phẩy, chấm phẩy, khoảng trắng
      const segments = line.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
      for (let sg = 0; sg < segments.length; sg++) {
        if (isIgnoredHeaderToken(segments[sg])) continue;
        const tokens = segments[sg].split(/\s+/).map((t) => t.trim()).filter(Boolean);
        for (let t = 0; t < tokens.length; t++) {
          const tok = tokens[t];
          if (isIgnoredHeaderToken(tok)) continue;
          const resolved = resolveMspKey(tok);
          if (resolved) {
            if (!orderMap.has(resolved)) {
              orderMap.set(resolved, orderMap.size);
            }
            if (!seenRawUpper.has(resolved)) {
              seenRawUpper.add(resolved);
              requested.push({ rawCode: tok, resolvedKey: resolved });
            }
          } else if (looksLikeSkuToken(tok)) {
            const up = tok.toUpperCase();
            if (!seenRawUpper.has(up)) {
              seenRawUpper.add(up);
              requested.push({ rawCode: tok, resolvedKey: null });
            }
          }
        }
      }
    }

    return { requested, orderMap };
  }

  function refreshMultiCodeStateFromTextarea() {
    const raw = els.multiCodeInput.value || "";
    const pasteSortOpt = els.sortSelect.querySelector('option[value="PASTE_ORDER"]');

    if (!raw.trim()) {
      state.multiCodeActive = false;
      state.multiCodeOrderMap = new Map();
      state.multiCodeRequested = [];
      els.btnToggleMultiCode.classList.remove("is-active");
      els.btnToggleMultiCode.textContent = "Dán nhiều mã";
      els.multiCodeStatus.textContent = "Chưa có danh sách mã nào được dán.";
      els.multiCodeMissing.hidden = true;
      els.btnCopyMultiForExcel.disabled = true;
      els.btnSwitchToBatchTab.disabled = true;
      els.btnCopyFilteredExcel.hidden = true;
      if (pasteSortOpt) pasteSortOpt.hidden = true;
      if (els.sortSelect.value === "PASTE_ORDER") {
        els.sortSelect.value = "TA_DESC";
      }
      return;
    }

    const { requested, orderMap } = extractCodesFromExcelText(raw);
    state.multiCodeActive = requested.length > 0;
    state.multiCodeOrderMap = orderMap;
    state.multiCodeRequested = requested;

    const foundCount = requested.filter((r) => Boolean(r.resolvedKey)).length;
    const missingList = requested.filter((r) => !r.resolvedKey).map((r) => r.rawCode);

    els.btnToggleMultiCode.classList.toggle("is-active", state.multiCodeActive);
    els.btnToggleMultiCode.textContent = state.multiCodeActive
      ? "Đang lọc " + fmtNum(requested.length) + " mã"
      : "Dán nhiều mã";

    els.multiCodeStatus.textContent =
      "Đã nhận " +
      fmtNum(requested.length) +
      " mã từ Excel · Tìm thấy tồn kho: " +
      fmtNum(foundCount) +
      " mã" +
      (missingList.length ? " · Không có trong file tồn: " + fmtNum(missingList.length) + " mã" : "");

    if (missingList.length > 0) {
      const previewMissing = missingList.slice(0, 20).join(", ");
      els.multiCodeMissing.textContent =
        "Mã chưa có trong dữ liệu tồn kho: " +
        previewMissing +
        (missingList.length > 20 ? " (+" + (missingList.length - 20) + " mã khác)" : "");
      els.multiCodeMissing.hidden = false;
    } else {
      els.multiCodeMissing.hidden = true;
    }

    els.btnCopyMultiForExcel.disabled = !state.multiCodeActive;
    els.btnSwitchToBatchTab.disabled = !state.multiCodeActive;
    els.btnCopyFilteredExcel.hidden = !state.multiCodeActive;

    if (pasteSortOpt && state.multiCodeActive) {
      pasteSortOpt.hidden = false;
      els.sortSelect.value = "PASTE_ORDER";
    }
  }

  function formatWhEntryDisplay(w) {
    if (w.tt === w.ta) {
      return w.kho + ": " + fmtNum(w.tt);
    }
    return w.kho + ": " + fmtNum(w.tt) + " thực / " + fmtNum(w.ta) + " ảo";
  }

  function formatWhEntryPlain(w) {
    if (w.tt === w.ta) {
      return w.kho + ": " + w.tt;
    }
    return w.kho + ": " + w.tt + " thực (" + w.ta + " ảo)";
  }

  function evaluateFulfillment(found, reqQty) {
    const qty = Math.max(0, Number(reqQty) || 0);
    // Căn cứ 100% theo Tồn ảo (TA = Tồn thực - SL đơn đã giữ)
    const usableHnTA = Math.max(0, Number(found.hnTA) || 0);
    const usableNmTA = Math.max(0, Number(found.nmTA) || 0);

    if (usableHnTA >= qty) {
      return {
        bucket: "ok_hn",
        label: "Đủ tại HN",
        css: "status-cell status-ok"
      };
    }
    if (usableHnTA + usableNmTA >= qty) {
      const pull = qty - usableHnTA;
      return {
        bucket: "need_nm",
        label: "Điều thêm NM (" + fmtNum(pull) + ")",
        css: "status-cell status-warn"
      };
    }
    const missingVirtual = qty - (usableHnTA + usableNmTA);
    return {
      bucket: "short",
      label:
        usableHnTA + usableNmTA === 0
          ? "Hết tồn ảo (Thiếu " + fmtNum(missingVirtual) + ")"
          : "Thiếu " + fmtNum(missingVirtual) + " tồn ảo",
      css: "status-cell status-danger"
    };
  }

  function populateWarehouseFilterOptions() {
    const sel = els.warehouseFilter;
    const prevVal = sel.value;
    const sortedWarehouses = Array.from(state.nmWarehouseCounts.entries()).sort((a, b) => b[1] - a[1]);

    if (state.view === "hn") {
      sel.innerHTML = '<option value="ALL">Kho Hà Nội (KHN)</option>';
      sel.disabled = true;
      return;
    }

    sel.disabled = false;
    const opts = [];
    if (state.view === "combined") {
      opts.push('<option value="ALL">Tất cả kho (HN + Nhà máy)</option>');
      opts.push('<option value="HAS_HN_TT">Có tồn thực tại Kho Hà Nội</option>');
      opts.push('<option value="HAS_HN_TA">Có tồn ảo &gt; 0 tại Kho Hà Nội</option>');
      opts.push('<option value="HAS_NM_TT">Có tồn thực tại Kho Nhà máy</option>');
      opts.push('<option value="HAS_NM_TA">Có tồn ảo &gt; 0 tại Kho Nhà máy</option>');
      sortedWarehouses.forEach(([kho, count]) => {
        opts.push(
          '<option value="WH:' +
            escapeHtml(kho) +
            '">Có tại kho ' +
            escapeHtml(kho) +
            " (" +
            fmtNum(count) +
            ")</option>"
        );
      });
    } else if (state.view === "nm") {
      opts.push('<option value="ALL">Tất cả kho nhà máy (' + sortedWarehouses.length + ")</option>");
      sortedWarehouses.forEach(([kho, count]) => {
        opts.push(
          '<option value="' +
            escapeHtml(kho) +
            '">Kho ' +
            escapeHtml(kho) +
            " (" +
            fmtNum(count) +
            " dòng)</option>"
        );
      });
    }

    sel.innerHTML = opts.join("");
    if (Array.from(sel.options).some((o) => o.value === prevVal)) {
      sel.value = prevVal;
    }
  }

  function updateSummaryMetrics() {
    const snap = state.snapshot;
    if (!snap || (!state.hnItems.length && !state.nmItems.length)) {
      els.headerDateStamp.textContent = "Chưa nạp dữ liệu tồn kho";
      els.metricDate.textContent = "--/--/----";
      els.metricFileMeta.textContent = "Tải file .xlsx lên để bắt đầu";
      els.metricHnTt.textContent = "0";
      els.metricHnSub.textContent = "Tồn ảo (TA): 0 · 0 dòng";
      els.metricNmTt.textContent = "0";
      els.metricNmSub.textContent = "Tồn ảo (Cột H): 0 · 0 kho";
      els.metricAvailableSkus.textContent = "0";
      els.metricTotalSkus.textContent = "Còn tồn ảo > 0: 0 / 0 mã";
      els.btnCloseImporter.hidden = true;
      els.importerSection.hidden = false;
      return;
    }

    els.btnCloseImporter.hidden = false;
    const meta = snap.meta || {};
    const vnDate = fmtIsoToVnDate(meta.ngayTonKho);
    const updatedShort = fmtDateTimeShort(meta.capNhatLuc);

    els.headerDateStamp.textContent = "Ngày tồn: " + vnDate;
    els.metricDate.textContent = vnDate;
    els.metricFileMeta.textContent =
      (meta.tenFile ? "Nguồn: " + meta.tenFile : "Đã đồng bộ") +
      (updatedShort ? " · " + updatedShort : "");

    let hnTT = 0;
    let hnTA = 0;
    state.hnItems.forEach((it) => {
      hnTT += it.tt;
      hnTA += it.ta;
    });

    let nmTT = 0;
    let nmTA = 0;
    state.nmItems.forEach((it) => {
      nmTT += it.tt;
      nmTA += it.ta;
    });

    let realPosSkus = 0;
    let virtualPosSkus = 0;
    state.combinedItems.forEach((c) => {
      if (c.totalTT > 0) realPosSkus++;
      if (Math.max(0, c.hnTA) + Math.max(0, c.nmTA) > 0) virtualPosSkus++;
    });

    els.metricHnTt.textContent = fmtNum(hnTT);
    els.metricHnSub.textContent =
      "Tồn ảo (TA): " + fmtNum(hnTA) + " · " + fmtNum(state.hnItems.length) + " dòng";

    els.metricNmTt.textContent = fmtNum(nmTT);
    els.metricNmSub.textContent =
      "Tồn ảo (Cột H): " +
      fmtNum(nmTA) +
      " · " +
      fmtNum(state.nmWarehouseCounts.size) +
      " kho (" +
      fmtNum(state.nmItems.length) +
      " dòng)";

    els.metricAvailableSkus.textContent = fmtNum(realPosSkus);
    els.metricTotalSkus.textContent =
      "Tồn ảo > 0: " + fmtNum(virtualPosSkus) + " / " + fmtNum(state.combinedItems.length) + " mã";
  }

  function getItemEffectivePrice(msp) {
    const pInfo = getProductPriceInfo(msp);
    return state.smart.vatMode === "exc" ? pInfo.giaChuaVat : pInfo.giaCoVat;
  }

  function getUiStockRule() {
    const raw = String(state.smart.minQtyRaw == null ? "" : state.smart.minQtyRaw).trim();
    if (!raw) return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return null;
    return {
      scope: state.smart.scope || "HN",
      metric: state.smart.metric || "TT",
      op: ">=",
      qty: n,
      source: "ui"
    };
  }

  function syncSmartPresetHighlights(uiStockRule, uiPriceRule) {
    document.querySelectorAll("[data-smart-metric]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-smart-metric") === state.smart.metric);
    });
    document.querySelectorAll("[data-smart-scope]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-smart-scope") === state.smart.scope);
    });
    document.querySelectorAll("[data-smart-vat]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-smart-vat") === state.smart.vatMode);
    });
    document.querySelectorAll("[data-smart-qty]").forEach((chip) => {
      const q = Number(chip.getAttribute("data-smart-qty"));
      chip.classList.toggle("active", Boolean(uiStockRule && uiStockRule.qty === q));
    });
    document.querySelectorAll("[data-price-min]").forEach((chip) => {
      const cRule = smartSearch
        ? smartSearch.resolveUiPriceFilter(
            chip.getAttribute("data-price-min") || "",
            chip.getAttribute("data-price-max") || ""
          )
        : null;
      const isMatch = Boolean(
        uiPriceRule &&
          cRule &&
          !uiPriceRule.isApprox &&
          uiPriceRule.min === cRule.min &&
          uiPriceRule.max === cRule.max
      );
      chip.classList.toggle("active", isMatch);
    });

    const hasAnyUiSmart = Boolean(uiStockRule || uiPriceRule);
    if (els.btnResetSmartFilter) {
      els.btnResetSmartFilter.hidden = !hasAnyUiSmart;
    }
  }

  function renderSmartActiveStrip(uiStockRule, uiPriceRule, parsedQuery) {
    if (!els.smartActiveStrip) return;
    const vatLabel = state.smart.vatMode === "exc" ? "Chưa VAT" : "+VAT";
    const pills = [];

    if (uiStockRule) {
      pills.push({
        label: smartSearch.formatStockRuleLabel(uiStockRule),
        action: "clear-ui-stock",
        isNlp: false
      });
    }
    if (uiPriceRule) {
      pills.push({
        label: smartSearch.formatPriceRuleLabel(uiPriceRule, vatLabel),
        action: "clear-ui-price",
        isNlp: false
      });
    }
    if (parsedQuery && parsedQuery.hasSmartClauses) {
      parsedQuery.stockRules.forEach((r) => {
        pills.push({
          label: "Từ ô tìm: " + smartSearch.formatStockRuleLabel(r),
          action: "clear-search",
          isNlp: true
        });
      });
      if (parsedQuery.priceRule) {
        pills.push({
          label: "Từ ô tìm: " + smartSearch.formatPriceRuleLabel(parsedQuery.priceRule, vatLabel),
          action: "clear-search",
          isNlp: true
        });
      }
      if (parsedQuery.textQuery) {
        pills.push({
          label: 'Từ khóa: "' + parsedQuery.textQuery + '"',
          action: null,
          isNlp: true
        });
      }
    }

    const activeRuleCount =
      (uiStockRule ? 1 : 0) +
      (uiPriceRule ? 1 : 0) +
      (parsedQuery ? parsedQuery.stockRules.length + (parsedQuery.priceRule ? 1 : 0) : 0);

    if (els.smartToggleLabel) {
      els.smartToggleLabel.textContent =
        activeRuleCount > 0 ? "Tìm thông minh (" + activeRuleCount + ")" : "Tìm thông minh";
    }
    if (els.btnToggleSmartFilter) {
      els.btnToggleSmartFilter.classList.toggle(
        "is-active",
        !els.smartFilterTray.hidden || activeRuleCount > 0
      );
    }

    if (!pills.length) {
      els.smartActiveStrip.hidden = true;
      els.smartActiveStrip.innerHTML = "";
      return;
    }

    els.smartActiveStrip.hidden = false;
    els.smartActiveStrip.innerHTML =
      '<span class="smart-active-label">Đang lọc thông minh:</span>' +
      pills
        .map(
          (p) =>
            '<span class="smart-active-pill' +
            (p.isNlp ? " is-nlp" : "") +
            '">' +
            escapeHtml(p.label) +
            (p.action
              ? '<button type="button" class="smart-pill-remove" data-smart-clear="' +
                escapeHtml(p.action) +
                '" aria-label="Bỏ điều kiện">&times;</button>'
              : "") +
            "</span>"
        )
        .join("") +
      '<button type="button" class="smart-clear-all-link" data-smart-clear="clear-all">Xóa tất cả lọc</button>';
  }

  function applyFiltersAndRender(resetPage) {
    if (resetPage) state.page = 1;
    if (state.view === "batch") return;

    const rawSearch = els.searchInput.value || "";
    const parsedQuery = smartSearch
      ? smartSearch.parseSmartQuery(rawSearch, state.smart.metric)
      : { textQuery: rawSearch, stockRules: [], priceRule: null, hasSmartClauses: false };

    // Hỗ trợ gõ nhiều mã cách nhau bởi dấu phẩy hoặc chấm phẩy ngay trong ô tìm kiếm
    const orSearchGroups = (parsedQuery.textQuery || "")
      .split(/[,;]+/)
      .map((seg) => parser.foldVi(seg).split(" ").filter(Boolean))
      .filter((tokens) => tokens.length > 0);

    const uiStockRule = getUiStockRule();
    const uiPriceRule = smartSearch
      ? smartSearch.resolveUiPriceFilter(state.smart.priceMinRaw, state.smart.priceMaxRaw)
      : null;

    syncSmartPresetHighlights(uiStockRule, uiPriceRule);
    renderSmartActiveStrip(uiStockRule, uiPriceRule, parsedQuery);

    const whFilter = els.warehouseFilter.value;
    const stockState = els.stockStateFilter.value;
    const sortBy = els.sortSelect.value;

    let source = state.combinedItems;
    if (state.view === "hn") source = state.hnItems;
    else if (state.view === "nm") source = state.nmItems;

    const hasSmartOrDropdownFilter =
      Boolean(uiStockRule) ||
      Boolean(uiPriceRule) ||
      Boolean(parsedQuery.hasSmartClauses) ||
      whFilter !== "ALL" ||
      stockState !== "ALL";

    const isLookupActive =
      orSearchGroups.length > 0 ||
      hasSmartOrDropdownFilter ||
      state.multiCodeActive ||
      state.showAllList;

    if (!isLookupActive) {
      state.filteredList = [];
      const titles = {
        combined: "Danh mục tồn kho gộp theo mã sản phẩm (Kho Hà Nội + Kho Nhà máy)",
        hn: "Chi tiết tồn Kho Hà Nội (Cột H = Tồn thực · Cột I = Tồn ảo)",
        nm: "Chi tiết tồn Kho Nhà máy (Cột G = Tồn thực · Cột H = Tồn ảo)"
      };
      els.ledgerHeading.textContent = titles[state.view] || titles.combined;
      els.resultCountText.textContent = source.length
        ? "Nhập mã hoặc điều kiện lọc · " + fmtNum(source.length) + " mã"
        : "Chưa có dữ liệu tồn kho";
      els.ledgerTableWrap.hidden = true;
      if (els.inventoryMobileCards) els.inventoryMobileCards.hidden = true;
      els.paginationBar.hidden = true;
      if (els.btnCopyFilteredExcel) els.btnCopyFilteredExcel.hidden = true;
      if (els.searchIdleState) {
        els.searchIdleState.hidden = false;
        if (els.searchIdleTitle) {
          els.searchIdleTitle.textContent = source.length
            ? "Nhập mã, tên SP hoặc chọn điều kiện Tồn kho & Khoảng giá phía trên"
            : "Chưa có dữ liệu tồn kho trên máy";
        }
        if (els.searchIdleHint) {
          els.searchIdleHint.innerHTML = source.length
            ? 'Gõ trực tiếp câu tìm thông minh (VD: <code>bộ trà tồn ảo hn >= 50 giá khoảng 500k</code>) hoặc chọn mức tồn &amp; khoảng giá ở thanh <strong>Tìm thông minh</strong>.'
            : "Tải file Excel tồn kho hoặc kiểm tra kết nối Google Sheets ở nút <strong>Sheet Tồn kho</strong> phía trên.";
        }
        if (els.btnShowAllStock) {
          els.btnShowAllStock.hidden = source.length === 0;
          els.btnShowAllStock.textContent = "Xem toàn bộ danh sách (" + fmtNum(source.length) + " mã)";
        }
      }
      return;
    }

    if (els.searchIdleState) els.searchIdleState.hidden = true;
    els.ledgerTableWrap.hidden = false;
    if (els.inventoryMobileCards) els.inventoryMobileCards.hidden = false;

    const allStockRules = [];
    if (uiStockRule) allStockRules.push(uiStockRule);
    for (let r = 0; r < parsedQuery.stockRules.length; r++) {
      allStockRules.push(parsedQuery.stockRules[r]);
    }

    const allPriceRules = [];
    if (uiPriceRule) allPriceRules.push(uiPriceRule);
    if (parsedQuery.priceRule) allPriceRules.push(parsedQuery.priceRule);

    const out = [];
    for (let i = 0; i < source.length; i++) {
      const item = source[i];

      if (state.multiCodeActive) {
        if (!state.multiCodeOrderMap.has(item.key)) continue;
      }

      if (orSearchGroups.length > 0) {
        let anyGroupMatched = false;
        for (let g = 0; g < orSearchGroups.length; g++) {
          const tokens = orSearchGroups[g];
          let allTokensInGroup = true;
          // Nếu chỉ có 1 token và khớp mã bị mất số 0 đầu (VD: 30865000 -> 030865000)
          if (tokens.length === 1 && resolveMspKey(tokens[0]) === item.key) {
            anyGroupMatched = true;
            break;
          }
          for (let t = 0; t < tokens.length; t++) {
            if (item.searchKey.indexOf(tokens[t]) === -1) {
              allTokensInGroup = false;
              break;
            }
          }
          if (allTokensInGroup) {
            anyGroupMatched = true;
            break;
          }
        }
        if (!anyGroupMatched) continue;
      }

      if (allStockRules.length > 0 && smartSearch) {
        const comb = state.view === "combined" ? item : state.combinedMap.get(item.key);
        let stockMatched = true;
        for (let sr = 0; sr < allStockRules.length; sr++) {
          const rule = allStockRules[sr];
          const val = smartSearch.getStockValueForRule(comb, item, state.view, whFilter, rule);
          if (!smartSearch.matchesStockRule(val, rule)) {
            stockMatched = false;
            break;
          }
        }
        if (!stockMatched) continue;
      }

      if (allPriceRules.length > 0 && smartSearch) {
        const effPrice = getItemEffectivePrice(item.msp);
        let priceMatched = true;
        for (let pr = 0; pr < allPriceRules.length; pr++) {
          if (!smartSearch.matchesPriceRule(effPrice, allPriceRules[pr])) {
            priceMatched = false;
            break;
          }
        }
        if (!priceMatched) continue;
      }

      if (state.view === "combined") {
        if (whFilter === "HAS_HN_TT" && item.hnTT <= 0) continue;
        if (whFilter === "HAS_HN_TA" && item.hnTA <= 0) continue;
        if (whFilter === "HAS_NM_TT" && item.nmTT <= 0) continue;
        if (whFilter === "HAS_NM_TA" && item.nmTA <= 0) continue;
        if (whFilter.startsWith("WH:")) {
          const targetKho = whFilter.slice(3);
          if (!item.nmByKho.has(targetKho)) continue;
        }
      } else if (state.view === "nm") {
        if (whFilter !== "ALL" && item.kho !== whFilter) continue;
      }

      const itemTA = state.view === "combined" ? item.totalTA : item.ta;
      const itemTT = state.view === "combined" ? item.totalTT : item.tt;

      if (stockState === "DMSX_IN" && !getDmsxInfo(item.msp).inDmsx) continue;
      if (stockState === "DMSX_OUT" && getDmsxInfo(item.msp).inDmsx) continue;
      if (stockState === "TT_POS" && itemTT <= 0) continue;
      if (stockState === "TA_POS" && itemTA <= 0) continue;
      if (stockState === "TT_POS_TA_NONPOS" && !(itemTT > 0 && itemTA <= 0)) continue;
      if (stockState === "HOLDING" && itemTT === itemTA) continue;
      if (stockState === "OUT_TT" && itemTT > 0) continue;

      out.push(item);
    }

    out.sort((a, b) => {
      if (sortBy === "PASTE_ORDER" && state.multiCodeActive) {
        const idxA = state.multiCodeOrderMap.has(a.key) ? state.multiCodeOrderMap.get(a.key) : 999999;
        const idxB = state.multiCodeOrderMap.has(b.key) ? state.multiCodeOrderMap.get(b.key) : 999999;
        if (idxA !== idxB) return idxA - idxB;
      }
      if (sortBy === "MSP_ASC") return a.msp.localeCompare(b.msp, "vi");
      if (sortBy === "NAME_ASC") return (a.ten || "").localeCompare(b.ten || "", "vi");
      if (sortBy === "PRICE_ASC") {
        const pa = getItemEffectivePrice(a.msp);
        const pb = getItemEffectivePrice(b.msp);
        if (pa <= 0 && pb <= 0) return a.msp.localeCompare(b.msp, "vi");
        if (pa <= 0) return 1;
        if (pb <= 0) return -1;
        return pa - pb || a.msp.localeCompare(b.msp, "vi");
      }
      if (sortBy === "PRICE_DESC") {
        const pa = getItemEffectivePrice(a.msp);
        const pb = getItemEffectivePrice(b.msp);
        return pb - pa || a.msp.localeCompare(b.msp, "vi");
      }

      if (state.view === "combined") {
        if (sortBy === "HN_TT_DESC") return b.hnTT - a.hnTT || b.totalTT - a.totalTT;
        if (sortBy === "HN_TA_DESC") return b.hnTA - a.hnTA || b.totalTA - a.totalTA;
        if (sortBy === "NM_TT_DESC") return b.nmTT - a.nmTT || b.totalTT - a.totalTT;
        if (sortBy === "NM_TA_DESC") return b.nmTA - a.nmTA || b.totalTA - a.totalTA;
        if (sortBy === "TA_DESC") return b.totalTA - a.totalTA || b.totalTT - a.totalTT;
        return b.totalTT - a.totalTT || b.totalTA - a.totalTA;
      }
      if (sortBy === "HN_TA_DESC" || sortBy === "NM_TA_DESC" || sortBy === "TA_DESC") {
        return b.ta - a.ta || b.tt - a.tt;
      }
      return b.tt - a.tt || b.ta - a.ta;
    });

    state.filteredList = out;
    renderLedgerTable();
  }

  function renderLedgerTable() {
    const titles = {
      combined: "Danh mục tồn kho gộp theo mã sản phẩm (Kho Hà Nội + Kho Nhà máy)",
      hn: "Chi tiết tồn Kho Hà Nội (Cột H = Tồn thực · Cột I = Tồn ảo)",
      nm: "Chi tiết tồn Kho Nhà máy (Cột G = Tồn thực · Cột H = Tồn ảo)"
    };
    els.ledgerHeading.textContent = titles[state.view] || titles.combined;
    els.resultCountText.textContent = fmtNum(state.filteredList.length) + " kết quả";

    const priceHeaderLabel = state.smart.vatMode === "exc" ? "Giá (-VAT)" : "Giá (+VAT)";
    const priceBadgeSuffix = state.smart.vatMode === "exc" ? " đ (-VAT)" : " đ (+VAT)";

    if (state.view === "combined") {
      els.inventoryTableHead.innerHTML =
        "<tr>" +
        "<th>Mã sản phẩm</th>" +
        "<th>Tên sản phẩm</th>" +
        "<th>Bộ / Hoa văn</th>" +
        "<th>ĐVT</th>" +
        '<th class="num">' + priceHeaderLabel + "</th>" +
        '<th class="num">HN · Tồn thực</th>' +
        '<th class="num">HN · Tồn ảo</th>' +
        '<th class="num">NM · Tồn thực</th>' +
        '<th class="num">NM · Tồn ảo</th>' +
        "<th>Chi tiết kho Nhà máy (Thực / Ảo)</th>" +
        "</tr>";
    } else if (state.view === "hn") {
      els.inventoryTableHead.innerHTML =
        "<tr>" +
        "<th>Mã sản phẩm</th>" +
        "<th>Tên sản phẩm</th>" +
        "<th>Bộ / Hoa văn</th>" +
        "<th>Kho</th>" +
        "<th>CL</th>" +
        "<th>ĐVT</th>" +
        '<th class="num">' + priceHeaderLabel + "</th>" +
        '<th class="num">Tồn thực (TT)</th>' +
        '<th class="num">Tồn ảo (TA)</th>' +
        "<th>Dòng SP</th>" +
        "<th>ĐH giữ tồn</th>" +
        "</tr>";
    } else {
      els.inventoryTableHead.innerHTML =
        "<tr>" +
        "<th>Mã sản phẩm</th>" +
        "<th>Tên sản phẩm</th>" +
        "<th>Bộ / Hoa văn</th>" +
        "<th>Mã kho nhà máy</th>" +
        "<th>CL</th>" +
        '<th class="num">' + priceHeaderLabel + "</th>" +
        '<th class="num">Tồn thực (Cột G)</th>' +
        '<th class="num">Tồn ảo (Cột H)</th>' +
        '<th class="num">Lệch (TT - TA)</th>' +
        "</tr>";
    }

    const total = state.filteredList.length;
    if (total === 0) {
      const colSpan = state.view === "combined" ? 10 : state.view === "hn" ? 11 : 9;
      const emptyMsg = state.snapshot
        ? "Không có dòng tồn kho nào khớp với bộ lọc hiện tại."
        : "Chưa có dữ liệu tồn kho. Hãy kéo thả file Excel (.xlsx) vào khung phía trên.";
      els.inventoryTableBody.innerHTML =
        '<tr><td colspan="' + colSpan + '" class="empty-cell">' + escapeHtml(emptyMsg) + "</td></tr>";
      if (els.inventoryMobileCards) {
        els.inventoryMobileCards.innerHTML = '<div class="empty-cell">' + escapeHtml(emptyMsg) + "</div>";
      }
      els.paginationBar.hidden = true;
      return;
    }

    const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;
    const start = (state.page - 1) * state.pageSize;
    const slice = state.filteredList.slice(start, start + state.pageSize);

    const rowsHtml = new Array(slice.length);
    const cardsHtml = new Array(slice.length);
    for (let i = 0; i < slice.length; i++) {
      const it = slice[i];
      const boHv = [it.bo, it.hoaVan].filter(Boolean).join(" · ") || "-";
      const shownPrice = getItemEffectivePrice(it.msp);
      const priceStr = fmtMoney(shownPrice);
      const priceBadge = shownPrice > 0
        ? '<span class="stock-card-price">' + escapeHtml(priceStr) + priceBadgeSuffix + "</span>"
        : "";
      const dmsxBadgeCompact = renderDmsxBadge(it.msp, true);
      const dmsxCellHtml = dmsxBadgeCompact ? '<div class="dmsx-cell-wrap">' + dmsxBadgeCompact + "</div>" : "";
      const dmsxBadgeFull = renderDmsxBadge(it.msp, false);

      if (state.view === "combined") {
        const nmText = it.nmBreakdown.length
          ? it.nmBreakdown
              .map((w) => escapeHtml(formatWhEntryDisplay(w)))
              .join(" · ")
          : "-";

        rowsHtml[i] =
          '<tr data-msp-key="' +
          escapeHtml(it.key) +
          '">' +
          '<td class="msp-code">' +
          escapeHtml(it.msp) +
          dmsxCellHtml +
          "</td>" +
          '<td><span class="prod-name">' +
          escapeHtml(it.ten || "-") +
          "</span>" +
          (it.dhGiuTon
            ? '<span class="prod-sub">Giữ đơn HN: ' + escapeHtml(it.dhGiuTon) + "</span>"
            : "") +
          "</td>" +
          "<td>" +
          escapeHtml(boHv) +
          "</td>" +
          "<td>" +
          escapeHtml(it.dvt || "-") +
          "</td>" +
          '<td class="num price-cell">' +
          escapeHtml(priceStr) +
          "</td>" +
          '<td class="num"><span class="' +
          stockClass(it.hnTT) +
          '">' +
          fmtNum(it.hnTT) +
          "</span></td>" +
          '<td class="num"><span class="' +
          stockClass(it.hnTA) +
          '">' +
          fmtNum(it.hnTA) +
          "</span></td>" +
          '<td class="num"><span class="' +
          stockClass(it.nmTT) +
          '">' +
          fmtNum(it.nmTT) +
          "</span></td>" +
          '<td class="num"><span class="' +
          stockClass(it.nmTA) +
          '">' +
          fmtNum(it.nmTA) +
          "</span></td>" +
          '<td class="wh-breakdown">' +
          nmText +
          "</td>" +
          "</tr>";

        const attrChips = [];
        if (dmsxBadgeFull) attrChips.push(dmsxBadgeFull);
        if (it.bo) attrChips.push('<span class="stock-attr-chip">Bộ: ' + escapeHtml(it.bo) + "</span>");
        if (it.hoaVan) attrChips.push('<span class="stock-attr-chip">Hoa văn: ' + escapeHtml(it.hoaVan) + "</span>");
        if (it.dhGiuTon) attrChips.push('<span class="stock-attr-chip is-warn">Giữ đơn: ' + escapeHtml(it.dhGiuTon) + "</span>");
        const nmChips = it.nmBreakdown.length
          ? '<div class="stock-wh-chips">' +
            it.nmBreakdown.map((w) => '<span class="stock-wh-chip">' + escapeHtml(formatWhEntryDisplay(w)) + "</span>").join("") +
            "</div>"
          : "";

        cardsHtml[i] =
          '<div class="stock-card" data-msp-key="' + escapeHtml(it.key) + '">' +
          '<div class="stock-card-head">' +
          '<span class="stock-card-code">' + escapeHtml(it.msp) + "</span>" +
          '<span class="stock-card-head-right">' + priceBadge + '<span class="stock-dvt-pill">' + escapeHtml(it.dvt || "Cái") + "</span></span>" +
          "</div>" +
          '<div class="stock-card-title">' + escapeHtml(it.ten || "-") + "</div>" +
          (attrChips.length ? '<div class="stock-card-attrs">' + attrChips.join("") + "</div>" : "") +
          '<div class="stock-compare-grid">' +
          '<div class="stock-compare-box"><span class="stock-compare-label">Kho Hà Nội</span><div class="stock-compare-nums"><span class="stock-compare-tt ' + stockClass(it.hnTT) + '">' + fmtNum(it.hnTT) + '</span><span class="stock-compare-ta">Ảo: ' + fmtNum(it.hnTA) + "</span></div></div>" +
          '<div class="stock-compare-box"><span class="stock-compare-label">Kho Nhà máy</span><div class="stock-compare-nums"><span class="stock-compare-tt ' + stockClass(it.nmTT) + '">' + fmtNum(it.nmTT) + '</span><span class="stock-compare-ta">Ảo: ' + fmtNum(it.nmTA) + "</span></div></div>" +
          "</div>" +
          nmChips +
          "</div>";
      } else if (state.view === "hn") {
        rowsHtml[i] =
          '<tr data-msp-key="' +
          escapeHtml(it.key) +
          '">' +
          '<td class="msp-code">' +
          escapeHtml(it.msp) +
          dmsxCellHtml +
          "</td>" +
          '<td><span class="prod-name">' +
          escapeHtml(it.ten || "-") +
          "</span></td>" +
          "<td>" +
          escapeHtml(boHv) +
          "</td>" +
          "<td>" +
          escapeHtml(it.kho) +
          "</td>" +
          "<td>" +
          escapeHtml(it.cl || "-") +
          "</td>" +
          "<td>" +
          escapeHtml(it.dvt || "-") +
          "</td>" +
          '<td class="num price-cell">' +
          escapeHtml(priceStr) +
          "</td>" +
          '<td class="num"><span class="' +
          stockClass(it.tt) +
          '">' +
          fmtNum(it.tt) +
          "</span></td>" +
          '<td class="num"><span class="' +
          stockClass(it.ta) +
          '">' +
          fmtNum(it.ta) +
          "</span></td>" +
          "<td>" +
          escapeHtml(it.dongSp || "-") +
          "</td>" +
          "<td>" +
          escapeHtml(it.dhGiuTon || "-") +
          "</td>" +
          "</tr>";

        const hnChips = [];
        if (dmsxBadgeFull) hnChips.push(dmsxBadgeFull);
        hnChips.push('<span class="stock-attr-chip">Kho: ' + escapeHtml(it.kho || "KHN") + "</span>");
        if (it.bo) hnChips.push('<span class="stock-attr-chip">Bộ: ' + escapeHtml(it.bo) + "</span>");
        if (it.hoaVan) hnChips.push('<span class="stock-attr-chip">Hoa văn: ' + escapeHtml(it.hoaVan) + "</span>");
        if (it.dhGiuTon) hnChips.push('<span class="stock-attr-chip is-warn">Giữ đơn: ' + escapeHtml(it.dhGiuTon) + "</span>");

        cardsHtml[i] =
          '<div class="stock-card" data-msp-key="' + escapeHtml(it.key) + '">' +
          '<div class="stock-card-head">' +
          '<span class="stock-card-code">' + escapeHtml(it.msp) + "</span>" +
          '<span class="stock-card-head-right">' + priceBadge + '<span class="stock-dvt-pill">' + escapeHtml((it.cl || "L1") + " · " + (it.dvt || "Cái")) + "</span></span>" +
          "</div>" +
          '<div class="stock-card-title">' + escapeHtml(it.ten || "-") + "</div>" +
          '<div class="stock-card-attrs">' + hnChips.join("") + "</div>" +
          '<div class="stock-compare-grid">' +
          '<div class="stock-compare-box"><span class="stock-compare-label">Tồn thực (TT)</span><div class="stock-compare-nums"><span class="stock-compare-tt ' + stockClass(it.tt) + '">' + fmtNum(it.tt) + "</span></div></div>" +
          '<div class="stock-compare-box"><span class="stock-compare-label">Tồn ảo (TA)</span><div class="stock-compare-nums"><span class="stock-compare-tt ' + stockClass(it.ta) + '">' + fmtNum(it.ta) + "</span></div></div>" +
          "</div>" +
          "</div>";
      } else {
        const diff = it.tt - it.ta;
        rowsHtml[i] =
          '<tr data-msp-key="' +
          escapeHtml(it.key) +
          '">' +
          '<td class="msp-code">' +
          escapeHtml(it.msp) +
          dmsxCellHtml +
          "</td>" +
          '<td><span class="prod-name">' +
          escapeHtml(it.ten || "-") +
          "</span></td>" +
          "<td>" +
          escapeHtml(boHv) +
          "</td>" +
          "<td><strong>" +
          escapeHtml(it.kho) +
          "</strong></td>" +
          "<td>" +
          escapeHtml(it.cl || "-") +
          "</td>" +
          '<td class="num price-cell">' +
          escapeHtml(priceStr) +
          "</td>" +
          '<td class="num"><span class="' +
          stockClass(it.tt) +
          '">' +
          fmtNum(it.tt) +
          "</span></td>" +
          '<td class="num"><span class="' +
          stockClass(it.ta) +
          '">' +
          fmtNum(it.ta) +
          "</span></td>" +
          '<td class="num">' +
          (diff !== 0 ? fmtNum(diff) : "-") +
          "</td>" +
          "</tr>";

        const nmChips = [];
        if (dmsxBadgeFull) nmChips.push(dmsxBadgeFull);
        nmChips.push('<span class="stock-attr-chip">Kho: ' + escapeHtml(it.kho || "-") + "</span>");
        if (it.bo) nmChips.push('<span class="stock-attr-chip">Bộ: ' + escapeHtml(it.bo) + "</span>");
        if (it.hoaVan) nmChips.push('<span class="stock-attr-chip">Hoa văn: ' + escapeHtml(it.hoaVan) + "</span>");
        if (diff !== 0) nmChips.push('<span class="stock-attr-chip is-warn">Lệch: ' + fmtNum(diff) + "</span>");

        cardsHtml[i] =
          '<div class="stock-card" data-msp-key="' + escapeHtml(it.key) + '">' +
          '<div class="stock-card-head">' +
          '<span class="stock-card-code">' + escapeHtml(it.msp) + "</span>" +
          '<span class="stock-card-head-right">' + priceBadge + '<span class="stock-dvt-pill">' + escapeHtml(it.cl || "L1") + "</span></span>" +
          "</div>" +
          '<div class="stock-card-title">' + escapeHtml(it.ten || "-") + "</div>" +
          '<div class="stock-card-attrs">' + nmChips.join("") + "</div>" +
          '<div class="stock-compare-grid">' +
          '<div class="stock-compare-box"><span class="stock-compare-label">Tồn thực (Cột G)</span><div class="stock-compare-nums"><span class="stock-compare-tt ' + stockClass(it.tt) + '">' + fmtNum(it.tt) + "</span></div></div>" +
          '<div class="stock-compare-box"><span class="stock-compare-label">Tồn ảo (Cột H)</span><div class="stock-compare-nums"><span class="stock-compare-tt ' + stockClass(it.ta) + '">' + fmtNum(it.ta) + "</span></div></div>" +
          "</div>" +
          "</div>";
      }
    }

    els.inventoryTableBody.innerHTML = rowsHtml.join("");
    if (els.inventoryMobileCards) {
      els.inventoryMobileCards.innerHTML = cardsHtml.join("");
    }

    els.paginationBar.hidden = totalPages <= 1;
    els.pageInfoText.textContent =
      "Trang " +
      state.page +
      " / " +
      totalPages +
      " (Hiển thị " +
      fmtNum(start + 1) +
      " - " +
      fmtNum(Math.min(total, start + slice.length)) +
      " / " +
      fmtNum(total) +
      ")";
    els.btnPrevPage.disabled = state.page <= 1;
    els.btnNextPage.disabled = state.page >= totalPages;
  }

  function openProductDetailModal(mspKey) {
    const comb = state.combinedMap.get(mspKey);
    if (!comb) return;

    els.detailModalTitle.textContent = comb.msp + " · " + (comb.ten || "Sản phẩm Minh Long I");
    els.detailModalSub.textContent =
      "Tổng Tồn thực (TT): " +
      fmtNum(comb.totalTT) +
      " · Tổng Tồn ảo (TA): " +
      fmtNum(comb.totalTA);

    const imgUrl = cfg.IMAGE_URL_TEMPLATE.replace("{MSP}", encodeURIComponent(comb.msp));
    els.detailProductImg.src = PLACEHOLDER_SVG;
    els.detailProductImg.alt = comb.ten || comb.msp;
    const probeImg = new Image();
    probeImg.onload = () => {
      if (probeImg.naturalWidth > 0 && !els.detailModal.hidden) {
        els.detailProductImg.src = imgUrl;
      }
    };
    probeImg.src = imgUrl;

    const pInfo = getProductPriceInfo(comb.msp);
    const dmsxInfo = getDmsxInfo(comb.msp);
    const specs = [
      ["Mã sản phẩm", escapeHtml(comb.msp), true],
      [
        "Danh mục SX 2026",
        renderDmsxBadge(comb.msp, false) || escapeHtml(dmsxInfo.fullLabel || "-"),
        true
      ],
      ["Bộ sản phẩm", comb.bo || "-"],
      ["Hoa văn", comb.hoaVan || "-"],
      ["Đơn vị tính", comb.dvt || "-"],
      ["Chất lượng", comb.cl || "L1"],
      [
        "Giá bán lẻ (+VAT " + pInfo.vatRate + "%)",
        pInfo.giaCoVat > 0 ? fmtMoney(pInfo.giaCoVat) + " đ (chưa VAT: " + fmtMoney(pInfo.giaChuaVat) + " đ)" : "Chưa có trong bảng giá"
      ],
      ["Dòng SP / Giữ đơn", [comb.dongSp, comb.dhGiuTon].filter(Boolean).join(" · ") || "-"]
    ];
    els.detailSpecsGrid.innerHTML = specs
      .map(
        ([k, v, isRawHtml]) =>
          '<div class="spec-item"><span class="spec-key">' +
          escapeHtml(k) +
          '</span><span class="spec-val">' +
          (isRawHtml ? v : escapeHtml(v)) +
          "</span></div>"
      )
      .join("");

    const whRows = comb.allWarehouses.map((w) => {
      const hold = w.tt - w.ta;
      const whLabel = cfg.WAREHOUSE_LABELS[w.kho] || w.kho;
      return (
        "<tr>" +
        "<td>" +
        escapeHtml(w.group) +
        "</td>" +
        "<td><strong>" +
        escapeHtml(whLabel) +
        "</strong></td>" +
        "<td>" +
        escapeHtml(w.cl || "-") +
        "</td>" +
        '<td class="num">' +
        fmtNum(w.tt) +
        "</td>" +
        '<td class="num"><span class="' +
        stockClass(w.ta) +
        '">' +
        fmtNum(w.ta) +
        "</span></td>" +
        '<td class="num">' +
        (hold !== 0 ? fmtNum(hold) : "-") +
        "</td>" +
        "</tr>"
      );
    });

    els.detailWarehousesBody.innerHTML =
      whRows.join("") +
      "<tr>" +
      '<td colspan="3"><strong>Tổng cộng tất cả kho</strong></td>' +
      '<td class="num"><strong>' +
      fmtNum(comb.totalTT) +
      "</strong></td>" +
      '<td class="num"><strong class="' +
      stockClass(comb.totalTA) +
      '">' +
      fmtNum(comb.totalTA) +
      "</strong></td>" +
      '<td class="num"><strong>' +
      fmtNum(comb.totalTT - comb.totalTA) +
      "</strong></td>" +
      "</tr>";

    els.detailModal.hidden = false;
  }

  function renderParsedWorkbookReport(parsed) {
    state.pendingParsed = parsed;
    els.importDateInput.value = parsed.detectedDate;
    els.parsedPreviewPane.hidden = false;

    els.sheetReportBody.innerHTML = parsed.sheetReports
      .map((sr) => {
        let statusCls = "status-cell status-skip";
        if (sr.status === "imported_hn") statusCls = "status-cell status-ok";
        else if (sr.status === "imported_nm" || sr.status === "imported_mixed") statusCls = "status-cell status-warn";

        return (
          "<tr>" +
          "<td><strong>" +
          escapeHtml(sr.sheetName) +
          "</strong></td>" +
          '<td><span class="' +
          statusCls +
          '">' +
          escapeHtml(sr.targetLabel) +
          "</span></td>" +
          "<td>" +
          escapeHtml(sr.warehouses.length ? sr.warehouses.join(", ") : "-") +
          "</td>" +
          '<td class="num">' +
          fmtNum(sr.rowCount) +
          "</td>" +
          '<td class="num">' +
          (sr.status.startsWith("skipped") ? "-" : fmtNum(sr.sumTT)) +
          "</td>" +
          '<td class="num">' +
          (sr.status.startsWith("skipped") ? "-" : fmtNum(sr.sumTA)) +
          "</td>" +
          "</tr>"
        );
      })
      .join("");
  }

  async function handleExcelFileSelected(file) {
    if (!file) return;
    els.importerSection.hidden = false;
    try {
      const ab = await file.arrayBuffer();
      const parsed = await parser.parseInventoryWorkbook(ab, {
        fileName: file.name,
        lastModified: file.lastModified
      });
      renderParsedWorkbookReport(parsed);

      if (els.chkAutoPushSheets.checked) {
        await commitPendingImport();
      } else {
        showToast(
          "Đã đọc xong file " +
            file.name +
            " (" +
            fmtNum(parsed.hnRows.length + parsed.nmRows.length) +
            " dòng tồn). Kiểm tra ngày rồi bấm Áp dụng."
        );
      }
    } catch (err) {
      showToast("Lỗi đọc file Excel: " + (err && err.message ? err.message : String(err)));
    } finally {
      els.excelFileInput.value = "";
    }
  }

  async function commitPendingImport() {
    const parsed = state.pendingParsed;
    if (!parsed || state.isSyncing) return;

    const chosenDate = els.importDateInput.value || parsed.detectedDate;
    const nowIso = new Date().toISOString();

    const newMeta = {
      ngayTonKho: chosenDate,
      tenFile: parsed.fileName,
      capNhatLuc: nowIso,
      tongDongHN: parsed.summary.tongDongHN,
      tongTTHN: parsed.summary.tongTTHN,
      tongTAHN: parsed.summary.tongTAHN,
      tongDongNM: parsed.summary.tongDongNM,
      tongTTNM: parsed.summary.tongTTNM,
      tongTANM: parsed.summary.tongTANM,
      cacKhoNM: parsed.summary.cacKhoNM.join(", "),
      sheetBoQua: parsed.summary.sheetBoQua.join(", ")
    };

    const prevLogs = (state.snapshot && Array.isArray(state.snapshot.logs)) ? state.snapshot.logs : [];
    const draftSnapshot = {
      meta: newMeta,
      logs: [newMeta].concat(prevLogs).slice(0, 30),
      hnRows: parsed.hnRows,
      nmRows: parsed.nmRows
    };

    // Cập nhật ngay trên giao diện và bộ nhớ máy trước tiên
    state.snapshot = draftSnapshot;
    buildIndexes(draftSnapshot);
    updateSummaryMetrics();
    populateWarehouseFilterOptions();
    applyFiltersAndRender(true);
    await sync.writeLocalSnapshot(draftSnapshot);

    const hasGasUrl = Boolean(sync.getAppsScriptUrl());
    if (!hasGasUrl) {
      setSyncUiState("local", "Đã lưu trên máy");
      showToast("Đã cập nhật tồn kho ngày " + fmtIsoToVnDate(chosenDate) + " trên trình duyệt.");
      return;
    }

    await pushSnapshotWithProgress(draftSnapshot);
  }

  async function pushSnapshotWithProgress(snapshotToPush) {
    if (state.isSyncing) return;
    state.isSyncing = true;
    els.btnCommitImport.disabled = true;
    els.btnPushCurrentNow.disabled = true;
    els.syncProgressWrap.hidden = false;
    els.syncProgressBar.style.width = "8%";
    els.syncProgressLabel.textContent = "Đang kết nối Google Sheets...";
    setSyncUiState("syncing", "Đang đồng bộ...");

    try {
      const res = await sync.pushSnapshotToSheets(snapshotToPush, (step, total, msg) => {
        const pct = Math.min(100, Math.round((step / Math.max(1, total)) * 100));
        els.syncProgressBar.style.width = pct + "%";
        els.syncProgressLabel.textContent = msg;
      });
      state.snapshot = res.snapshot;
      renderUpdateLogs();
      if (res.syncedRemote && els.pendingPushBanner) {
        els.pendingPushBanner.hidden = true;
      }
      setSyncUiState("synced", "Đã đồng bộ Sheet");
      els.syncProgressLabel.textContent =
        "Đồng bộ hoàn tất ngày tồn " + fmtIsoToVnDate(snapshotToPush.meta.ngayTonKho) + " lên Google Sheets.";
      showToast("Đã ghi đè bản tồn kho ngày " + fmtIsoToVnDate(snapshotToPush.meta.ngayTonKho) + " lên Google Sheets.");
    } catch (err) {
      setSyncUiState("error", "Lỗi đồng bộ Sheet");
      els.syncProgressLabel.textContent = "Đã lưu trên máy, chưa đẩy được lên Google Sheets: " + err.message;
      showToast("Lỗi đẩy Google Sheets: " + err.message);
    } finally {
      state.isSyncing = false;
      els.btnCommitImport.disabled = false;
      els.btnPushCurrentNow.disabled = false;
    }
  }

  async function copyTextToClipboard(tsvText, successMessage) {
    try {
      await navigator.clipboard.writeText(tsvText);
      showToast(successMessage);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = tsvText;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast(successMessage);
    }
  }

  function sanitizeTsvCell(val) {
    return String(val == null ? "" : val).replace(/[\t\r\n]+/g, " ").trim();
  }

  function copyMultiFilteredToExcel() {
    if (!state.multiCodeRequested.length) {
      showToast("Chưa có danh sách mã để sao chép.");
      return;
    }
    const lines = [
      [
        "Mã Đã Dán",
        "Mã Khớp Kho",
        "Tên Sản Phẩm",
        "Danh Mục SX 2026",
        "ĐVT",
        "Giá (+VAT)",
        "HN Tồn Thực (TT)",
        "HN Tồn Ảo (TA)",
        "NM Tồn Thực (TT)",
        "NM Tồn Ảo (TA)",
        "Chi Tiết Kho NM (Thực / Ảo)",
        "Tổng Tồn Thực (TT)"
      ].join("\t")
    ];

    state.multiCodeRequested.forEach((req) => {
      const found = req.resolvedKey ? state.combinedMap.get(req.resolvedKey) : null;
      const targetMsp = found ? found.msp : req.rawCode;
      const pInfo = getProductPriceInfo(targetMsp);
      const dmsxLbl = getDmsxInfo(targetMsp).excelLabel;
      if (!found) {
        lines.push([sanitizeTsvCell(req.rawCode), "", "Không có trong tồn kho", sanitizeTsvCell(dmsxLbl), "", pInfo.giaCoVat || "", 0, 0, 0, 0, "", 0].join("\t"));
      } else {
        const nmDetail = found.nmBreakdown.map((w) => formatWhEntryPlain(w)).join(" | ");
        lines.push(
          [
            sanitizeTsvCell(req.rawCode),
            sanitizeTsvCell(found.msp),
            sanitizeTsvCell(found.ten),
            sanitizeTsvCell(dmsxLbl),
            sanitizeTsvCell(found.dvt),
            pInfo.giaCoVat || "",
            found.hnTT,
            found.hnTA,
            found.nmTT,
            found.nmTA,
            sanitizeTsvCell(nmDetail),
            found.totalTT
          ].join("\t")
        );
      }
    });

    copyTextToClipboard(
      lines.join("\r\n"),
      "Đã copy " + fmtNum(state.multiCodeRequested.length) + " dòng tồn kho (Thực & Ảo). Mở Excel và nhấn Ctrl+V để dán."
    );
  }

  function parseBatchLinesFromExcel(raw) {
    const rawLines = String(raw || "").split(/\r?\n/);
    const parsedRows = [];
    let anyCustomQty = false;

    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i].trim();
      if (!line) continue;

      let code = "";
      let reqQty = null;

      if (line.indexOf("\t") !== -1) {
        const cells = line.split("\t").map((c) => c.trim()).filter(Boolean);
        if (!cells.length) continue;
        // Bỏ qua dòng tiêu đề đầu tiên nếu người dùng copy cả header từ Excel
        if (i === 0 && cells.some((c) => isIgnoredHeaderToken(c)) && !cells.some((c) => Boolean(resolveMspKey(c)))) {
          continue;
        }

        // Tìm cột mã SP trong dòng nhiều cột
        let codeIdx = -1;
        for (let c = 0; c < cells.length; c++) {
          if (resolveMspKey(cells[c])) {
            codeIdx = c;
            break;
          }
        }
        if (codeIdx === -1) {
          for (let c = 0; c < cells.length; c++) {
            if (isIgnoredHeaderToken(cells[c])) continue;
            if (c === 0 && cells.length >= 2 && /^\d{1,3}$/.test(cells[0])) continue;
            if (looksLikeSkuToken(cells[c])) {
              codeIdx = c;
              break;
            }
          }
        }
        if (codeIdx === -1) continue;
        code = cells[codeIdx];

        // Kiểm tra cột cuối cùng có phải số lượng đặt hàng hay không (nếu khác cột mã SP)
        if (cells.length > codeIdx + 1) {
          const lastCell = cells[cells.length - 1].replace(/,/g, "");
          if (/^\d+(\.\d+)?$/.test(lastCell) && !resolveMspKey(lastCell)) {
            const q = Number(lastCell);
            if (Number.isFinite(q) && q > 0) {
              reqQty = q;
              anyCustomQty = true;
            }
          }
        }
      } else {
        // Dòng không chứa Tab: có thể là 1 mã đơn, nhiều mã cách bằng dấu phẩy, hoặc "Mã_SP Số_lượng"
        if (line.indexOf(",") !== -1 || line.indexOf(";") !== -1) {
          const multiTokens = line.split(/[,;]+/).map((t) => t.trim()).filter(Boolean);
          for (let m = 0; m < multiTokens.length; m++) {
            if (!isIgnoredHeaderToken(multiTokens[m])) {
              parsedRows.push({ code: multiTokens[m], reqQty: null });
            }
          }
          continue;
        }

        const parts = line.split(/\s+/).filter(Boolean);
        if (!parts.length) continue;
        if (i === 0 && isIgnoredHeaderToken(line) && !resolveMspKey(parts[0])) continue;

        code = parts[0];
        if (parts.length === 2) {
          const secondClean = parts[1].replace(/,/g, "");
          if (/^\d+(\.\d+)?$/.test(secondClean) && !resolveMspKey(secondClean)) {
            const q = Number(secondClean);
            if (Number.isFinite(q) && q > 0) {
              reqQty = q;
              anyCustomQty = true;
            }
          } else if (looksLikeSkuToken(parts[1])) {
            parsedRows.push({ code, reqQty: null });
            parsedRows.push({ code: parts[1], reqQty: null });
            continue;
          }
        } else if (parts.length > 2) {
          // Nhiều mã trên cùng 1 dòng cách bởi khoảng trắng
          const allLookLikeSkus = parts.every((p) => Boolean(resolveMspKey(p)) || looksLikeSkuToken(p));
          if (allLookLikeSkus) {
            parts.forEach((p) => {
              if (!isIgnoredHeaderToken(p)) parsedRows.push({ code: p, reqQty: null });
            });
            continue;
          }
        }
      }

      if (code && !isIgnoredHeaderToken(code)) {
        parsedRows.push({ code, reqQty });
      }
    }

    return { parsedRows, anyCustomQty };
  }

  function runBatchLookup() {
    const raw = els.batchTextarea.value || "";
    const { parsedRows, anyCustomQty } = parseBatchLinesFromExcel(raw);
    state.batchHasCustomQty = anyCustomQty;

    if (anyCustomQty) {
      els.batchTableHead.innerHTML =
        "<tr>" +
        "<th>#</th>" +
        "<th>Mã SP</th>" +
        "<th>Tên sản phẩm</th>" +
        '<th class="num">Giá (+VAT)</th>' +
        '<th class="num">SL cần</th>' +
        '<th class="num">HN · Thực / Ảo</th>' +
        '<th class="num">Nhà máy · Thực / Ảo</th>' +
        "<th>Chi tiết kho NM (Thực / Ảo)</th>" +
        "<th>Đáp ứng (theo Tồn ảo)</th>" +
        "</tr>";
    } else {
      els.batchTableHead.innerHTML =
        "<tr>" +
        "<th>#</th>" +
        "<th>Mã SP</th>" +
        "<th>Tên sản phẩm</th>" +
        '<th class="num">Giá (+VAT)</th>' +
        '<th class="num">HN · Thực / Ảo</th>' +
        '<th class="num">Nhà máy · Thực / Ảo</th>' +
        "<th>Chi tiết kho NM (Thực / Ảo)</th>" +
        '<th class="num">Tổng Thực / Ảo</th>' +
        "</tr>";
    }

    const colSpan = anyCustomQty ? 9 : 8;

    if (!parsedRows.length) {
      state.batchResults = [];
      els.batchSummaryText.textContent = "Dán danh sách mã bên trái để tra tồn hàng loạt";
      els.btnCopyBatchStocksOnly.hidden = true;
      els.btnCopyBatchFullExcel.hidden = true;
      els.btnExportBatchCsv.hidden = true;
      els.batchResultBody.innerHTML =
        '<tr><td colspan="' +
        colSpan +
        '" class="empty-cell">Chưa có danh sách mã. Hãy copy một cột mã sản phẩm từ Excel và dán vào ô bên trái.</td></tr>';
      return;
    }

    const results = [];
    let foundCount = 0;
    let hasStockCount = 0;
    let okHnCount = 0;
    let needNmCount = 0;
    let shortCount = 0;

    for (let i = 0; i < parsedRows.length; i++) {
      const rowInfo = parsedRows[i];
      const rawCode = rowInfo.code;
      const reqQty = rowInfo.reqQty != null ? rowInfo.reqQty : 1;
      const resolvedKey = resolveMspKey(rawCode);
      const found = resolvedKey ? state.combinedMap.get(resolvedKey) : null;
      const pInfo = getProductPriceInfo(found ? found.msp : rawCode);

      if (!found) {
        shortCount++;
        results.push({
          idx: i + 1,
          rawCode,
          msp: rawCode,
          key: null,
          ten: "Không tìm thấy trong file tồn kho",
          dvt: "",
          giaCoVat: pInfo.giaCoVat,
          reqQty: rowInfo.reqQty,
          hnTA: 0,
          hnTT: 0,
          nmTA: 0,
          nmTT: 0,
          totalTA: 0,
          nmText: "-",
          nmPlain: "",
          statusLabel: "Không có mã",
          statusClass: "status-cell status-danger"
        });
        continue;
      }

      foundCount++;
      if (found.totalTT > 0) hasStockCount++;

      const nmText = found.nmBreakdown.length
        ? found.nmBreakdown.map((w) => formatWhEntryDisplay(w)).join(" · ")
        : "-";
      const nmPlain = found.nmBreakdown.length
        ? found.nmBreakdown.map((w) => formatWhEntryPlain(w)).join(" | ")
        : "";

      const evalRes = evaluateFulfillment(found, reqQty);
      if (evalRes.bucket === "ok_hn") okHnCount++;
      else if (evalRes.bucket === "need_nm") needNmCount++;
      else shortCount++;

      results.push({
        idx: i + 1,
        rawCode,
        msp: found.msp,
        key: found.key,
        ten: found.ten || "-",
        dvt: found.dvt || "",
        giaCoVat: pInfo.giaCoVat,
        reqQty: rowInfo.reqQty,
        hnTA: found.hnTA,
        hnTT: found.hnTT,
        nmTA: found.nmTA,
        nmTT: found.nmTT,
        totalTT: found.totalTT,
        totalTA: found.totalTA,
        nmText,
        nmPlain,
        statusLabel: evalRes.label,
        statusClass: evalRes.css
      });
    }

    state.batchResults = results;
    const hasRes = results.length > 0;
    els.btnCopyBatchStocksOnly.hidden = !hasRes;
    els.btnCopyBatchFullExcel.hidden = !hasRes;
    els.btnExportBatchCsv.hidden = !hasRes;

    if (anyCustomQty) {
      els.batchSummaryText.textContent =
        "Đã tra " +
        fmtNum(results.length) +
        " dòng (căn cứ Tồn ảo) · Đủ tại HN: " +
        fmtNum(okHnCount) +
        " · Điều thêm NM: " +
        fmtNum(needNmCount) +
        " · Thiếu tồn ảo / Không có mã: " +
        fmtNum(shortCount);
    } else {
      els.batchSummaryText.textContent =
        "Đã tra " +
        fmtNum(results.length) +
        " dòng từ Excel · Tìm thấy mã: " +
        fmtNum(foundCount) +
        " · Còn tồn thực (TT > 0): " +
        fmtNum(hasStockCount) +
        (results.length - foundCount > 0 ? " · Không có mã: " + fmtNum(results.length - foundCount) : "");
    }

    els.batchResultBody.innerHTML = results
      .map((r) => {
        const codeNote =
          r.key && r.rawCode.toUpperCase() !== r.msp.toUpperCase()
            ? '<span class="prod-sub">Đã tự bù số 0 từ: ' + escapeHtml(r.rawCode) + "</span>"
            : "";
        const dmsxCell = renderDmsxBadge(r.msp, true);
        const dmsxWrap = dmsxCell ? '<div class="dmsx-cell-wrap">' + dmsxCell + "</div>" : "";

        if (anyCustomQty) {
          return (
            "<tr" +
            (r.key ? ' data-msp-key="' + escapeHtml(r.key) + '"' : "") +
            ">" +
            '<td class="num">' +
            r.idx +
            "</td>" +
            '<td class="msp-code">' +
            escapeHtml(r.msp) +
            codeNote +
            dmsxWrap +
            "</td>" +
            "<td>" +
            escapeHtml(r.ten) +
            "</td>" +
            '<td class="num price-cell">' +
            escapeHtml(fmtMoney(r.giaCoVat)) +
            "</td>" +
            '<td class="num">' +
            (r.reqQty != null ? fmtNum(r.reqQty) : "-") +
            "</td>" +
            '<td class="num"><span class="' +
            stockClass(r.hnTT) +
            '">' +
            fmtNum(r.hnTT) +
            '</span> / <span class="' +
            stockClass(r.hnTA) +
            '">' +
            fmtNum(r.hnTA) +
            "</span></td>" +
            '<td class="num"><span class="' +
            stockClass(r.nmTT) +
            '">' +
            fmtNum(r.nmTT) +
            '</span> / <span class="' +
            stockClass(r.nmTA) +
            '">' +
            fmtNum(r.nmTA) +
            "</span></td>" +
            '<td class="wh-breakdown">' +
            escapeHtml(r.nmText) +
            "</td>" +
            '<td><span class="' +
            r.statusClass +
            '">' +
            escapeHtml(r.statusLabel) +
            "</span></td>" +
            "</tr>"
          );
        }

        const totalTtVal = r.totalTT != null ? r.totalTT : 0;
        return (
          "<tr" +
          (r.key ? ' data-msp-key="' + escapeHtml(r.key) + '"' : "") +
          ">" +
          '<td class="num">' +
          r.idx +
          "</td>" +
          '<td class="msp-code">' +
          escapeHtml(r.msp) +
          codeNote +
          dmsxWrap +
          "</td>" +
          "<td>" +
          escapeHtml(r.ten) +
          (!r.key ? ' <span class="status-cell status-danger">Không có mã</span>' : "") +
          "</td>" +
          '<td class="num price-cell">' +
          escapeHtml(fmtMoney(r.giaCoVat)) +
          "</td>" +
          '<td class="num"><span class="' +
          stockClass(r.hnTT) +
          '">' +
          fmtNum(r.hnTT) +
          '</span> / <span class="' +
          stockClass(r.hnTA) +
          '">' +
          fmtNum(r.hnTA) +
          "</span></td>" +
          '<td class="num"><span class="' +
          stockClass(r.nmTT) +
          '">' +
          fmtNum(r.nmTT) +
          '</span> / <span class="' +
          stockClass(r.nmTA) +
          '">' +
          fmtNum(r.nmTA) +
          "</span></td>" +
          '<td class="wh-breakdown">' +
          escapeHtml(r.nmText) +
          "</td>" +
          '<td class="num"><span class="' +
          stockClass(totalTtVal) +
          '">' +
          fmtNum(totalTtVal) +
          '</span> / <span class="' +
          stockClass(r.totalTA) +
          '">' +
          fmtNum(r.totalTA) +
          "</span></td>" +
          "</tr>"
        );
      })
      .join("");
  }

  function copyBatchStocksOnlyToExcel() {
    if (!state.batchResults.length) return;
    // Copy 5 cột số liệu tồn (HN Thực | HN Ảo | NM Thực | NM Ảo | Chi tiết kho NM) khớp 1-1 cạnh cột Mã SP trong Excel
    const lines = state.batchResults.map((r) =>
      [r.hnTT, r.hnTA, r.nmTT, r.nmTA, sanitizeTsvCell(r.nmPlain)].join("\t")
    );
    copyTextToClipboard(
      lines.join("\r\n"),
      "Đã copy " +
        fmtNum(lines.length) +
        " dòng cột số tồn (HN Thực · HN Ảo · NM Thực · NM Ảo · Chi tiết kho NM). Dán thẳng cạnh cột Mã SP trong Excel!"
    );
  }

  function copyBatchFullTableToExcel() {
    if (!state.batchResults.length) return;
    const headers = state.batchHasCustomQty
      ? ["Mã Đã Dán", "Mã Chuẩn", "Tên Sản Phẩm", "Danh Mục SX 2026", "Giá (+VAT)", "SL Cần", "HN Tồn Thực", "HN Tồn Ảo", "NM Tồn Thực", "NM Tồn Ảo", "Chi Tiết Kho NM", "Tổng Tồn Thực", "Đáp Ứng"]
      : ["Mã Đã Dán", "Mã Chuẩn", "Tên Sản Phẩm", "Danh Mục SX 2026", "Giá (+VAT)", "HN Tồn Thực", "HN Tồn Ảo", "NM Tồn Thực", "NM Tồn Ảo", "Chi Tiết Kho NM", "Tổng Tồn Thực"];

    const lines = [headers.join("\t")];
    state.batchResults.forEach((r) => {
      const totTT = r.totalTT != null ? r.totalTT : 0;
      const dmsxLbl = getDmsxInfo(r.msp).excelLabel;
      if (state.batchHasCustomQty) {
        lines.push(
          [
            sanitizeTsvCell(r.rawCode),
            sanitizeTsvCell(r.key ? r.msp : ""),
            sanitizeTsvCell(r.ten),
            sanitizeTsvCell(dmsxLbl),
            r.giaCoVat || "",
            r.reqQty != null ? r.reqQty : "",
            r.hnTT,
            r.hnTA,
            r.nmTT,
            r.nmTA,
            sanitizeTsvCell(r.nmPlain),
            totTT,
            sanitizeTsvCell(r.statusLabel)
          ].join("\t")
        );
      } else {
        lines.push(
          [
            sanitizeTsvCell(r.rawCode),
            sanitizeTsvCell(r.key ? r.msp : ""),
            sanitizeTsvCell(r.ten),
            sanitizeTsvCell(dmsxLbl),
            r.giaCoVat || "",
            r.hnTT,
            r.hnTA,
            r.nmTT,
            r.nmTA,
            sanitizeTsvCell(r.nmPlain),
            totTT
          ].join("\t")
        );
      }
    });

    copyTextToClipboard(
      lines.join("\r\n"),
      "Đã copy bảng " + fmtNum(state.batchResults.length) + " dòng (Tồn thực & Tồn ảo). Mở Excel và nhấn Ctrl+V để dán!"
    );
  }

  function downloadCsvFile(filename, headers, rows) {
    const escCsv = (val) => {
      const s = String(val == null ? "" : val);
      if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
      return s;
    };
    const lines = [headers.map(escCsv).join(",")];
    for (let i = 0; i < rows.length; i++) {
      lines.push(rows[i].map(escCsv).join(","));
    }
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function exportCurrentFilteredCsv() {
    if (!state.filteredList.length) {
      showToast("Không có dữ liệu để xuất CSV.");
      return;
    }
    const dateTag = (state.snapshot && state.snapshot.meta && state.snapshot.meta.ngayTonKho) || "ton-kho";
    const csvPriceHeader = state.smart.vatMode === "exc" ? "Giá (-VAT)" : "Giá (+VAT)";

    if (state.view === "combined") {
      const headers = [
        "Mã Sản Phẩm",
        "Tên Sản Phẩm",
        "Danh Mục SX 2026",
        "Bộ",
        "Hoa Văn",
        "ĐVT",
        csvPriceHeader,
        "HN Tồn Thực (TT)",
        "HN Tồn Ảo (TA)",
        "NM Tồn Thực (TT)",
        "NM Tồn Ảo (TA)",
        "Chi Tiết Kho NM (Thực / Ảo)",
        "Tổng Tồn Thực (TT)"
      ];
      const rows = state.filteredList.map((it) => [
        it.msp,
        it.ten,
        getDmsxInfo(it.msp).excelLabel,
        it.bo,
        it.hoaVan,
        it.dvt,
        getItemEffectivePrice(it.msp) || "",
        it.hnTT,
        it.hnTA,
        it.nmTT,
        it.nmTA,
        it.nmBreakdown.map((w) => formatWhEntryPlain(w)).join(" | "),
        it.totalTT
      ]);
      downloadCsvFile("ton-kho-gop-" + dateTag + ".csv", headers, rows);
    } else if (state.view === "hn") {
      const headers = ["Mã Sản Phẩm", "Tên Sản Phẩm", "Danh Mục SX 2026", "Bộ", "Hoa Văn", "Kho", "CL", "ĐVT", csvPriceHeader, "Tồn Thực (TT)", "Tồn Ảo (TA)", "Dòng SP", "ĐH Giữ Tồn"];
      const rows = state.filteredList.map((it) => [
        it.msp,
        it.ten,
        getDmsxInfo(it.msp).excelLabel,
        it.bo,
        it.hoaVan,
        it.kho,
        it.cl,
        it.dvt,
        getItemEffectivePrice(it.msp) || "",
        it.tt,
        it.ta,
        it.dongSp,
        it.dhGiuTon
      ]);
      downloadCsvFile("ton-kho-ha-noi-" + dateTag + ".csv", headers, rows);
    } else {
      const headers = ["Mã Sản Phẩm", "Tên Sản Phẩm", "Danh Mục SX 2026", "Bộ", "Hoa Văn", "Kho Nhà Máy", "CL", csvPriceHeader, "Tồn Thực (Cột G)", "Tồn Ảo (Cột H)"];
      const rows = state.filteredList.map((it) => [
        it.msp,
        it.ten,
        getDmsxInfo(it.msp).excelLabel,
        it.bo,
        it.hoaVan,
        it.kho,
        it.cl,
        getItemEffectivePrice(it.msp) || "",
        it.tt,
        it.ta
      ]);
      downloadCsvFile("ton-kho-nha-may-" + dateTag + ".csv", headers, rows);
    }
  }

  function exportBatchResultsCsv() {
    if (!state.batchResults.length) return;
    const headers = state.batchHasCustomQty
      ? ["Mã Đã Dán", "Mã Chuẩn", "Tên Sản Phẩm", "Danh Mục SX 2026", "Giá (+VAT)", "SL Cần", "HN Tồn Thực", "HN Tồn Ảo", "NM Tồn Thực", "NM Tồn Ảo", "Chi Tiết Kho NM", "Tổng Tồn Thực", "Kết Luận"]
      : ["Mã Đã Dán", "Mã Chuẩn", "Tên Sản Phẩm", "Danh Mục SX 2026", "Giá (+VAT)", "HN Tồn Thực", "HN Tồn Ảo", "NM Tồn Thực", "NM Tồn Ảo", "Chi Tiết Kho NM", "Tổng Tồn Thực"];
    const rows = state.batchResults.map((r) => {
      const totTT = r.totalTT != null ? r.totalTT : 0;
      const dmsxLbl = getDmsxInfo(r.msp).excelLabel;
      return state.batchHasCustomQty
        ? [r.rawCode, r.key ? r.msp : "", r.ten, dmsxLbl, r.giaCoVat || "", r.reqQty != null ? r.reqQty : "", r.hnTT, r.hnTA, r.nmTT, r.nmTA, r.nmPlain, totTT, r.statusLabel]
        : [r.rawCode, r.key ? r.msp : "", r.ten, dmsxLbl, r.giaCoVat || "", r.hnTT, r.hnTA, r.nmTT, r.nmTT != null ? r.nmTA : 0, r.nmPlain, totTT];
    });
    downloadCsvFile("tra-nhanh-nhieu-ma-ton-kho.csv", headers, rows);
  }

  function renderUpdateLogs() {
    const logs = (state.snapshot && Array.isArray(state.snapshot.logs)) ? state.snapshot.logs : [];
    const sheetUrl = sync.getSpreadsheetUrl();
    if (sheetUrl) {
      els.openSpreadsheetLink.href = sheetUrl;
      els.openSpreadsheetLink.hidden = false;
    } else {
      els.openSpreadsheetLink.hidden = true;
    }

    if (!logs.length) {
      els.updateLogSection.hidden = true;
      return;
    }
    els.updateLogSection.hidden = false;
    els.updateLogBody.innerHTML = logs
      .slice(0, 12)
      .map(
        (l) =>
          "<tr>" +
          "<td><strong>" +
          escapeHtml(fmtIsoToVnDate(l.ngayTonKho)) +
          "</strong></td>" +
          "<td>" +
          escapeHtml(l.tenFile || "-") +
          "</td>" +
          '<td class="num">' +
          fmtNum(l.tongTTHN) +
          " / " +
          fmtNum(l.tongTAHN) +
          "</td>" +
          '<td class="num">' +
          fmtNum(l.tongTTNM) +
          " / " +
          fmtNum(l.tongTANM) +
          "</td>" +
          "<td>" +
          escapeHtml(fmtDateTimeShort(l.capNhatLuc)) +
          "</td>" +
          "</tr>"
      )
      .join("");
  }

  function switchView(newView) {
    state.view = newView;
    document.querySelectorAll(".seg-btn[data-view]").forEach((btn) => {
      const active = btn.getAttribute("data-view") === newView;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    if (newView === "batch") {
      els.ledgerSection.hidden = true;
      els.batchSection.hidden = false;
      return;
    }

    if (!String(state.smart.minQtyRaw || "").trim()) {
      if (newView === "hn") state.smart.scope = "HN";
      else if (newView === "nm") state.smart.scope = "NM";
    }

    els.batchSection.hidden = true;
    els.ledgerSection.hidden = false;
    populateWarehouseFilterOptions();
    applyFiltersAndRender(true);
  }

  function bindEvents() {
    // Chuyển tab chế độ xem
    document.querySelectorAll(".seg-btn[data-view]").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.getAttribute("data-view")));
    });

    // Bật / tắt khung tải file
    els.btnToggleImporter.addEventListener("click", () => {
      els.importerSection.hidden = !els.importerSection.hidden;
      if (!els.importerSection.hidden) {
        els.importerSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });

    els.btnCloseImporter.addEventListener("click", () => {
      els.importerSection.hidden = true;
    });

    // Chọn file Excel
    els.excelFileInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) handleExcelFileSelected(file);
    });

    els.chkAutoPushSheets.checked = sync.getAutoSyncPref();
    els.chkAutoPushSheets.addEventListener("change", () => {
      sync.setAutoSyncPref(els.chkAutoPushSheets.checked);
    });

    els.btnCommitImport.addEventListener("click", () => {
      commitPendingImport();
    });

    // Kéo thả file vào dropzone hoặc bất kỳ đâu trên màn hình
    let dragDepth = 0;
    window.addEventListener("dragenter", (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes("Files")) return;
      e.preventDefault();
      dragDepth++;
      els.globalDropOverlay.hidden = false;
    });

    window.addEventListener("dragover", (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes("Files")) return;
      e.preventDefault();
    });

    window.addEventListener("dragleave", (e) => {
      if (!e.dataTransfer) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        els.globalDropOverlay.hidden = true;
      }
    });

    window.addEventListener("drop", (e) => {
      dragDepth = 0;
      els.globalDropOverlay.hidden = true;
      if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
      e.preventDefault();
      const file = e.dataTransfer.files[0];
      handleExcelFileSelected(file);
    });

    // Tìm kiếm & bắt sự kiện dán hàng loạt mã từ Excel trực tiếp vào ô tìm kiếm
    let searchTimer = null;
    els.searchInput.addEventListener("input", () => {
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        if (!els.searchInput.value.trim() && !state.multiCodeActive) {
          state.showAllList = false;
        }
        applyFiltersAndRender(true);
      }, 90);
    });

    if (els.btnShowAllStock) {
      els.btnShowAllStock.addEventListener("click", () => {
        state.showAllList = true;
        applyFiltersAndRender(true);
      });
    }

    els.searchInput.addEventListener("paste", (e) => {
      const clipText = (e.clipboardData && e.clipboardData.getData("text")) || "";
      if (!clipText) return;
      const hasMultiLineOrTab = /[\r\n\t]/.test(clipText);
      if (!hasMultiLineOrTab) return;

      const preview = extractCodesFromExcelText(clipText);
      if (preview.requested.length >= 2 || (hasMultiLineOrTab && preview.requested.length >= 1 && clipText.trim().includes("\n"))) {
        e.preventDefault();
        els.searchInput.value = "";
        els.multiCodeTray.hidden = false;
        els.btnToggleMultiCode.setAttribute("aria-expanded", "true");
        els.multiCodeInput.value = clipText.trim();
        refreshMultiCodeStateFromTextarea();
        applyFiltersAndRender(true);
        showToast("Đã nhận " + fmtNum(preview.requested.length) + " mã dán từ Excel.");
      }
    });

    // Bật / tắt khay Tìm kiếm & Lọc thông minh
    if (els.btnToggleSmartFilter && els.smartFilterTray) {
      els.btnToggleSmartFilter.addEventListener("click", () => {
        const willShow = els.smartFilterTray.hidden;
        els.smartFilterTray.hidden = !willShow;
        els.btnToggleSmartFilter.setAttribute("aria-expanded", willShow ? "true" : "false");
        applyFiltersAndRender(false);
      });
    }

    document.querySelectorAll("[data-smart-metric]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.smart.metric = btn.getAttribute("data-smart-metric") || "TT";
        applyFiltersAndRender(true);
      });
    });

    document.querySelectorAll("[data-smart-scope]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.smart.scope = btn.getAttribute("data-smart-scope") || "HN";
        applyFiltersAndRender(true);
      });
    });

    document.querySelectorAll("[data-smart-vat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.smart.vatMode = btn.getAttribute("data-smart-vat") || "inc";
        applyFiltersAndRender(true);
      });
    });

    let smartInputTimer = null;
    function scheduleSmartRender() {
      if (smartInputTimer) clearTimeout(smartInputTimer);
      smartInputTimer = setTimeout(() => applyFiltersAndRender(true), 110);
    }

    if (els.smartMinQtyInput) {
      els.smartMinQtyInput.addEventListener("input", () => {
        state.smart.minQtyRaw = els.smartMinQtyInput.value;
        scheduleSmartRender();
      });
    }

    if (els.smartPriceMinInput) {
      if (smartSearch && smartSearch.attachPriceInputFormatter) {
        smartSearch.attachPriceInputFormatter(els.smartPriceMinInput, (val) => {
          state.smart.priceMinRaw = val;
          scheduleSmartRender();
        });
      } else {
        els.smartPriceMinInput.addEventListener("input", () => {
          state.smart.priceMinRaw = els.smartPriceMinInput.value;
          scheduleSmartRender();
        });
      }
    }

    if (els.smartPriceMaxInput) {
      if (smartSearch && smartSearch.attachPriceInputFormatter) {
        smartSearch.attachPriceInputFormatter(els.smartPriceMaxInput, (val) => {
          state.smart.priceMaxRaw = val;
          scheduleSmartRender();
        });
      } else {
        els.smartPriceMaxInput.addEventListener("input", () => {
          state.smart.priceMaxRaw = els.smartPriceMaxInput.value;
          scheduleSmartRender();
        });
      }
    }

    document.querySelectorAll("[data-smart-qty]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const val = chip.getAttribute("data-smart-qty") || "";
        const nextVal = String(state.smart.minQtyRaw).trim() === val ? "" : val;
        state.smart.minQtyRaw = nextVal;
        if (els.smartMinQtyInput) els.smartMinQtyInput.value = nextVal;
        applyFiltersAndRender(true);
      });
    });

    document.querySelectorAll("[data-price-min]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const rawChipMin = chip.getAttribute("data-price-min") || "";
        const rawChipMax = chip.getAttribute("data-price-max") || "";
        const chipRule = smartSearch ? smartSearch.resolveUiPriceFilter(rawChipMin, rawChipMax) : null;
        const curRule = smartSearch
          ? smartSearch.resolveUiPriceFilter(state.smart.priceMinRaw, state.smart.priceMaxRaw)
          : null;
        const isSame = Boolean(
          curRule &&
            chipRule &&
            !curRule.isApprox &&
            curRule.min === chipRule.min &&
            curRule.max === chipRule.max
        );
        const fmtChipMin = chipRule && chipRule.min != null ? smartSearch.fmtVnd(chipRule.min) : "";
        const fmtChipMax = chipRule && chipRule.max != null ? smartSearch.fmtVnd(chipRule.max) : "";
        state.smart.priceMinRaw = isSame ? "" : fmtChipMin;
        state.smart.priceMaxRaw = isSame ? "" : fmtChipMax;
        if (els.smartPriceMinInput) els.smartPriceMinInput.value = state.smart.priceMinRaw;
        if (els.smartPriceMaxInput) els.smartPriceMaxInput.value = state.smart.priceMaxRaw;
        applyFiltersAndRender(true);
      });
    });

    function clearUiSmartInputs(clearStock, clearPrice) {
      if (clearStock) {
        state.smart.minQtyRaw = "";
        if (els.smartMinQtyInput) els.smartMinQtyInput.value = "";
      }
      if (clearPrice) {
        state.smart.priceMinRaw = "";
        state.smart.priceMaxRaw = "";
        if (els.smartPriceMinInput) els.smartPriceMinInput.value = "";
        if (els.smartPriceMaxInput) els.smartPriceMaxInput.value = "";
      }
    }

    if (els.btnResetSmartFilter) {
      els.btnResetSmartFilter.addEventListener("click", () => {
        clearUiSmartInputs(true, true);
        applyFiltersAndRender(true);
      });
    }

    if (els.smartActiveStrip) {
      els.smartActiveStrip.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-smart-clear]");
        if (!btn) return;
        const action = btn.getAttribute("data-smart-clear");
        if (action === "clear-ui-stock") {
          clearUiSmartInputs(true, false);
        } else if (action === "clear-ui-price") {
          clearUiSmartInputs(false, true);
        } else if (action === "clear-search") {
          els.searchInput.value = "";
        } else if (action === "clear-all") {
          clearUiSmartInputs(true, true);
          els.searchInput.value = "";
          els.warehouseFilter.value = "ALL";
          els.stockStateFilter.value = "ALL";
        }
        applyFiltersAndRender(true);
      });
    }

    // Bật / tắt khay dán nhiều mã từ Excel
    els.btnToggleMultiCode.addEventListener("click", () => {
      const willShow = els.multiCodeTray.hidden;
      els.multiCodeTray.hidden = !willShow;
      els.btnToggleMultiCode.setAttribute("aria-expanded", willShow ? "true" : "false");
      if (willShow) {
        els.multiCodeInput.focus();
      }
    });

    let multiTimer = null;
    els.multiCodeInput.addEventListener("input", () => {
      if (multiTimer) clearTimeout(multiTimer);
      multiTimer = setTimeout(() => {
        refreshMultiCodeStateFromTextarea();
        applyFiltersAndRender(true);
      }, 70);
    });

    els.btnClearMultiCode.addEventListener("click", () => {
      if (multiTimer) clearTimeout(multiTimer);
      els.multiCodeInput.value = "";
      refreshMultiCodeStateFromTextarea();
      els.multiCodeTray.hidden = true;
      els.btnToggleMultiCode.setAttribute("aria-expanded", "false");
      applyFiltersAndRender(true);
    });

    els.btnCopyMultiForExcel.addEventListener("click", copyMultiFilteredToExcel);
    els.btnCopyFilteredExcel.addEventListener("click", copyMultiFilteredToExcel);

    els.btnSwitchToBatchTab.addEventListener("click", () => {
      els.batchTextarea.value = els.multiCodeInput.value;
      switchView("batch");
      runBatchLookup();
    });

    els.warehouseFilter.addEventListener("change", () => applyFiltersAndRender(true));
    els.stockStateFilter.addEventListener("change", () => applyFiltersAndRender(true));
    els.sortSelect.addEventListener("change", () => applyFiltersAndRender(true));
    els.btnExportCsv.addEventListener("click", exportCurrentFilteredCsv);

    // Phân trang
    els.btnPrevPage.addEventListener("click", () => {
      if (state.page > 1) {
        state.page--;
        renderLedgerTable();
      }
    });
    els.btnNextPage.addEventListener("click", () => {
      state.page++;
      renderLedgerTable();
    });

    // Mở chi tiết sản phẩm khi bấm vào dòng
    function handleRowClick(e) {
      const target = e.target.closest("[data-msp-key]");
      if (!target) return;
      openProductDetailModal(target.getAttribute("data-msp-key"));
    }
    els.inventoryTableBody.addEventListener("click", handleRowClick);
    if (els.inventoryMobileCards) {
      els.inventoryMobileCards.addEventListener("click", handleRowClick);
    }
    els.batchResultBody.addEventListener("click", handleRowClick);

    // Tra nhanh nhiều mã (tự động tra ngay khi dán từ Excel)
    let batchTimer = null;
    els.batchTextarea.addEventListener("input", () => {
      if (batchTimer) clearTimeout(batchTimer);
      batchTimer = setTimeout(runBatchLookup, 80);
    });
    els.btnRunBatchCheck.addEventListener("click", runBatchLookup);
    els.btnClearBatch.addEventListener("click", () => {
      els.batchTextarea.value = "";
      runBatchLookup();
    });
    els.btnCopyBatchStocksOnly.addEventListener("click", copyBatchStocksOnlyToExcel);
    els.btnCopyBatchFullExcel.addEventListener("click", copyBatchFullTableToExcel);
    els.btnExportBatchCsv.addEventListener("click", exportBatchResultsCsv);

    // Đóng modal
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-close-modal");
        if (els[id]) els[id].hidden = true;
      });
    });

    [els.detailModal, els.sheetsModal].forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) backdrop.hidden = true;
      });
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        els.detailModal.hidden = true;
        els.sheetsModal.hidden = true;
      }
    });

    // Modal Google Sheets
    els.btnOpenSheetsModal.addEventListener("click", () => {
      els.gasUrlInput.value = sync.getAppsScriptUrl();
      els.gasSourceBox.value = window.GAS_SOURCE_CODE || "";
      els.gasTestMessage.hidden = true;
      renderUpdateLogs();
      els.sheetsModal.hidden = false;
    });

    els.btnCopyGasSource.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(window.GAS_SOURCE_CODE || "");
        showToast("Đã sao chép mã Code.gs vào bộ nhớ tạm.");
      } catch {
        els.gasSourceBox.select();
        document.execCommand("copy");
        showToast("Đã sao chép mã Code.gs.");
      }
    });

    els.btnSaveAndTestGas.addEventListener("click", async () => {
      const url = els.gasUrlInput.value.trim();
      sync.setAppsScriptUrl(url);
      els.gasTestMessage.hidden = false;
      if (!url) {
        setSyncUiState("local", "Google Sheets");
        els.gasTestMessage.textContent = "Đã xóa URL kết nối. Dữ liệu chỉ lưu cục bộ trên trình duyệt.";
        return;
      }
      els.gasTestMessage.textContent = "Đang kiểm tra kết nối tới Google Sheet...";
      try {
        const ping = await sync.pingConnection(url);
        setSyncUiState("synced", "Đã nối Sheet");
        renderUpdateLogs();
        els.gasTestMessage.textContent =
          "Kết nối thành công tới file Google Sheet: " + (ping.spreadsheetName || "Tồn Kho");
      } catch (err) {
        setSyncUiState("error", "Lỗi nối Sheet");
        els.gasTestMessage.textContent = "Không kết nối được: " + err.message;
      }
    });

    els.btnPullRemoteNow.addEventListener("click", async () => {
      if (!sync.getAppsScriptUrl()) {
        showToast("Vui lòng dán URL Apps Script và bấm Lưu trước.");
        return;
      }
      els.gasTestMessage.hidden = false;
      els.gasTestMessage.textContent = "Đang tải bản tồn kho mới nhất từ Google Sheets...";
      try {
        const res = await sync.pullFromSheets(true);
        if (res.source === "cache-remote-empty") {
          setSyncUiState("local", "Chưa đẩy lên Sheet");
          if (els.pendingPushBanner) els.pendingPushBanner.hidden = false;
          els.gasTestMessage.textContent =
            "Google Sheet hiện chưa có dữ liệu tồn kho nào (vẫn đang hiển thị bản lưu trên máy này).";
        } else if (res.snapshot && (res.snapshot.hnRows.length || res.snapshot.nmRows.length)) {
          state.snapshot = res.snapshot;
          buildIndexes(res.snapshot);
          updateSummaryMetrics();
          populateWarehouseFilterOptions();
          applyFiltersAndRender(true);
          renderUpdateLogs();
          if (els.pendingPushBanner) els.pendingPushBanner.hidden = true;
          setSyncUiState("synced", "Đã đồng bộ Sheet");
          els.gasTestMessage.textContent =
            "Đã tải xong tồn kho ngày " + fmtIsoToVnDate(res.snapshot.meta.ngayTonKho) + ".";
        } else {
          setSyncUiState("local", "Sheet chưa có dữ liệu");
          els.gasTestMessage.textContent = "Google Sheet hiện chưa có dữ liệu tồn kho nào.";
        }
      } catch (err) {
        setSyncUiState("error", "Lỗi tải Sheet");
        els.gasTestMessage.textContent = "Lỗi tải từ Google Sheets: " + err.message;
      }
    });

    els.btnPushCurrentNow.addEventListener("click", async () => {
      if (!sync.getAppsScriptUrl()) {
        showToast("Vui lòng lưu URL Google Apps Script trước khi đẩy.");
        return;
      }
      if (!state.snapshot || (!state.hnItems.length && !state.nmItems.length)) {
        showToast("Chưa có dữ liệu tồn kho trên máy để đẩy lên Google Sheets.");
        return;
      }
      els.sheetsModal.hidden = true;
      els.importerSection.hidden = false;
      els.parsedPreviewPane.hidden = false;
      await pushSnapshotWithProgress(state.snapshot);
    });

    if (els.btnQuickPushLocalToSheet) {
      els.btnQuickPushLocalToSheet.addEventListener("click", async () => {
        if (!sync.getAppsScriptUrl()) {
          showToast("Vui lòng cấu hình URL Google Apps Script trước khi đẩy.");
          return;
        }
        if (!state.snapshot || (!state.hnItems.length && !state.nmItems.length)) {
          showToast("Chưa có dữ liệu tồn kho trên máy để đẩy lên Google Sheets.");
          return;
        }
        els.importerSection.hidden = false;
        els.parsedPreviewPane.hidden = false;
        els.pendingPushBanner.hidden = true;
        await pushSnapshotWithProgress(state.snapshot);
      });
    }
  }

  function syncLoanNavVisibility() {
    const btn = document.getElementById("btnNavLoanManager");
    const qrcBtn = document.getElementById("btnNavQrcSales");
    let isAdmin = false;
    try {
      const raw = localStorage.getItem("ml_admin_session_v1") || sessionStorage.getItem("ml_admin_session_v1");
      const sess = raw ? JSON.parse(raw) : null;
      isAdmin = Boolean(sess && (sess.verified || sess.password));
    } catch {
      isAdmin = false;
    }
    if (btn) btn.style.display = isAdmin ? "" : "none";
    if (qrcBtn) {
      qrcBtn.style.display = isAdmin ? "" : "none";
      if ((window.location.hostname || "").toLowerCase() === "milo.ducanh.us") {
        qrcBtn.setAttribute("href", "/qrc/");
      }
    }
  }

  async function bootstrapApp() {
    cacheDom();
    initPriceCatalog();
    syncLoanNavVisibility();
    bindEvents();

    // Tải tức thì từ IndexedDB trước để hiển thị ngay dưới 50ms
    const localSnap = await sync.readLocalSnapshot();
    if (localSnap && ((localSnap.hnRows && localSnap.hnRows.length) || (localSnap.nmRows && localSnap.nmRows.length))) {
      state.snapshot = localSnap;
      buildIndexes(localSnap);
      updateSummaryMetrics();
      populateWarehouseFilterOptions();
      applyFiltersAndRender(true);
      els.importerSection.hidden = true;
      setSyncUiState(sync.getAppsScriptUrl() ? "synced" : "local", sync.getAppsScriptUrl() ? "Đã nối Sheet" : "Lưu trên máy");
    } else {
      updateSummaryMetrics();
      populateWarehouseFilterOptions();
      applyFiltersAndRender(true);
      if (window.innerWidth <= 640 && sync.getAppsScriptUrl()) {
        els.importerSection.hidden = true;
      }
    }

    // Nếu có cấu hình Google Sheets, kiểm tra bản cập nhật mới hơn ở hậu trường
    if (sync.getAppsScriptUrl()) {
      setSyncUiState("syncing", "Đang kiểm tra Sheet...");
      try {
        const remoteRes = await sync.pullFromSheets(false);
        const hasRemoteRows =
          remoteRes.snapshot &&
          ((remoteRes.snapshot.hnRows && remoteRes.snapshot.hnRows.length) ||
            (remoteRes.snapshot.nmRows && remoteRes.snapshot.nmRows.length));

        if (remoteRes.source === "cache-remote-empty") {
          setSyncUiState("local", "Chưa đẩy lên Sheet");
          if (els.pendingPushBanner) {
            const localDate =
              (state.snapshot && state.snapshot.meta && fmtIsoToVnDate(state.snapshot.meta.ngayTonKho)) || "--/--/----";
            if (els.pendingPushDesc) {
              els.pendingPushDesc.textContent =
                `Bản tồn kho ngày ${localDate} mới chỉ lưu trên máy tính này (Google Sheet đang trống) nên điện thoại chưa thấy dữ liệu.`;
            }
            els.pendingPushBanner.hidden = false;
          }
        } else if (remoteRes.source === "remote-empty") {
          setSyncUiState("local", "Sheet chưa có dữ liệu");
          if (els.pendingPushBanner) els.pendingPushBanner.hidden = true;
        } else if (remoteRes.source === "cache-offline") {
          setSyncUiState("error", "Offline / Lỗi Sheet");
        } else {
          if (hasRemoteRows && (remoteRes.source === "remote" || !state.snapshot)) {
            state.snapshot = remoteRes.snapshot;
            buildIndexes(remoteRes.snapshot);
            updateSummaryMetrics();
            populateWarehouseFilterOptions();
            applyFiltersAndRender(false);
            if (remoteRes.source === "remote") {
              els.importerSection.hidden = true;
              showToast("Đã đồng bộ tồn kho ngày " + fmtIsoToVnDate(remoteRes.snapshot.meta.ngayTonKho) + " từ Google Sheets.");
            }
          }
          if (els.pendingPushBanner) els.pendingPushBanner.hidden = true;
          setSyncUiState("synced", "Đã đồng bộ Sheet");
        }
      } catch {
        setSyncUiState("error", "Offline / Lỗi Sheet");
      }
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    bootstrapApp();
    document.addEventListener("keydown", (e) => {
      if (document.querySelector(".modal-backdrop:not([hidden])")) return;
      const isCmdK = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k";
      const tag = (e.target && e.target.tagName) || "";
      const isEditable =
        tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable);
      const isSlash = !isEditable && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === "/";
      if (!isCmdK && !isSlash) return;
      const s = document.getElementById("searchInput");
      if (s && !s.closest("[hidden]")) {
        e.preventDefault();
        if (isSlash) {
          const ac = new AbortController();
          s.addEventListener("beforeinput", (ev) => { if (ev.data === "/") ev.preventDefault(); }, { signal: ac.signal });
          setTimeout(() => ac.abort(), 80);
        }
        s.focus();
        s.select();
      }
    });
  });
})();
