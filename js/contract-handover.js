(function () {
  const cfg = window.APP_CONFIG || {};
  const tpl = window.QuotationTemplate;

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function foldVi(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toLowerCase();
  }

  function isoToday() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function extractDateParts(isoDate) {
    const parts = String(isoDate || "").split("-");
    if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
      return {
        dd: parts[2].padStart(2, "0"),
        mm: parts[1].padStart(2, "0"),
        yyyy: parts[0]
      };
    }
    const now = new Date();
    return {
      dd: String(now.getDate()).padStart(2, "0"),
      mm: String(now.getMonth() + 1).padStart(2, "0"),
      yyyy: String(now.getFullYear())
    };
  }

  function readJsonStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJsonStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // ignore quota errors
    }
  }

  function showToast(msg, type) {
    const el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.className = "toast show" + (type ? " " + type : "");
    clearTimeout(el._timer);
    el._timer = setTimeout(() => {
      el.classList.remove("show");
    }, 3200);
  }

  function getCompanyProfile(companyKey) {
    const profiles = cfg.COMPANY_LEGAL_PROFILES || {};
    const key = profiles[companyKey] ? companyKey : "maingocanh";
    return JSON.parse(JSON.stringify(profiles[key]));
  }

  function resolveInitialCompanyKey(quote) {
    const u = String((quote && quote.headerUnit) || "").trim().toLowerCase();
    if (u === "maingocanh" || u === "qrc" || u === "minhlong") return u;
    return "maingocanh";
  }

  function deriveCustomerAbbrev(customerName, style) {
    const raw = foldVi(customerName || "")
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!raw) return "KH";

    const stopWords = new Set([
      "CONG", "TY", "TNHH", "CO", "PHAN", "CP", "TM", "DV", "THUong",
      "THUONG", "MAI", "DICH", "VU", "VA", "MTV", "MOT", "THANH", "VIEN",
      "TAP", "DOAN", "DAU", "TU", "PHAT", "TRIEN", "DO", "THI", "XAY",
      "DUNG", "QUOC", "TE", "VIET", "NAM", "VN", "CHI", "NHANH", "VAN",
      "PHONG", "DAI", "DIEN", "ANH", "CHI", "ONG", "BA", "MR", "MS", "MRS"
    ]);

    const words = raw.split(" ").filter((w) => w && !stopWords.has(w));
    const targetWords = words.length ? words : raw.split(" ").slice(-2);

    if (targetWords.length === 1) {
      return targetWords[0].slice(0, 12);
    }
    if (style === "initials" || targetWords.length >= 2) {
      if (style === "qrc") {
        return targetWords.map((w) => w[0]).join("").slice(0, 6) || targetWords[0].slice(0, 8);
      }
      const joined = targetWords.join("");
      if (joined.length <= 8) return joined;
      return targetWords.map((w) => w[0]).join("").slice(0, 6);
    }
    return targetWords[0].slice(0, 10);
  }

  function generateContractNo(companyKey, signDateIso, customerName) {
    const dp = extractDateParts(signDateIso);
    if (companyKey === "qrc") {
      const abbr = deriveCustomerAbbrev(customerName, "qrc");
      return `${dp.dd}${dp.mm}/HĐMB/${abbr} - QRC/${dp.yyyy}`;
    }
    const shortCode = companyKey === "minhlong" ? "ML" : "MNA";
    const abbr = deriveCustomerAbbrev(customerName, "full");
    return `${dp.dd}${dp.mm}${dp.yyyy}/HĐMB-${shortCode}-${abbr}`;
  }

  function normalizeCustomerKey(name) {
    return foldVi(name || "").replace(/[^a-z0-9]/g, "");
  }

  function loadSavedCustomerProfile(customerName) {
    const key = normalizeCustomerKey(customerName);
    if (!key) return null;
    const map = readJsonStorage(cfg.STORAGE_KEYS.CUSTOMER_PROFILES_LOCAL || "ml_customer_profiles_v1", {});
    return (map && map[key]) || null;
  }

  function saveCustomerProfile(customerName, data) {
    const storageKey = cfg.STORAGE_KEYS.CUSTOMER_PROFILES_LOCAL || "ml_customer_profiles_v1";
    const map = readJsonStorage(storageKey, {}) || {};
    const nowIso = new Date().toISOString();
    const record = Object.assign({}, data, {
      companyName: String((data && data.companyName) || customerName || "").trim(),
      updatedAt: nowIso
    });
    const k1 = normalizeCustomerKey(customerName);
    const k2 = normalizeCustomerKey(record.companyName);
    if (k1) map[k1] = Object.assign({}, map[k1] || {}, record);
    if (k2) map[k2] = Object.assign({}, map[k2] || {}, record);
    writeJsonStorage(storageKey, map);
  }

  function listSavedCustomerProfiles() {
    const storageKey = cfg.STORAGE_KEYS.CUSTOMER_PROFILES_LOCAL || "ml_customer_profiles_v1";
    const map = readJsonStorage(storageKey, {}) || {};
    const seen = new Set();
    const list = [];
    Object.values(map).forEach((entry) => {
      if (!entry || typeof entry !== "object") return;
      const name = String(entry.companyName || "").trim();
      const mst = String(entry.mst || "").trim();
      const dedupeKey = normalizeCustomerKey(name) + "|" + mst;
      if (!name || seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      list.push(entry);
    });
    list.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
    return list;
  }

  function loadContractDraftForQuote(quoteId) {
    if (!quoteId) return null;
    const map = readJsonStorage(cfg.STORAGE_KEYS.CONTRACT_DRAFTS_LOCAL || "ml_contract_drafts_v1", {});
    return (map && map[quoteId]) || null;
  }

  function saveContractDraftForQuote(quoteId, draft) {
    if (!quoteId) return;
    const storageKey = cfg.STORAGE_KEYS.CONTRACT_DRAFTS_LOCAL || "ml_contract_drafts_v1";
    const map = readJsonStorage(storageKey, {});
    map[quoteId] = Object.assign({}, draft, { updatedAt: new Date().toISOString() });
    writeJsonStorage(storageKey, map);
  }

  function getAllHandoverBatchesMap() {
    return readJsonStorage(cfg.STORAGE_KEYS.HANDOVER_BATCHES_LOCAL || "ml_handover_batches_v1", {}) || {};
  }

  function getHandoverBatchesForQuote(quoteId) {
    if (!quoteId) return [];
    const map = getAllHandoverBatchesMap();
    return Array.isArray(map[quoteId]) ? map[quoteId] : [];
  }

  function saveHandoverBatchesForQuote(quoteId, batches) {
    if (!quoteId) return;
    const storageKey = cfg.STORAGE_KEYS.HANDOVER_BATCHES_LOCAL || "ml_handover_batches_v1";
    const map = getAllHandoverBatchesMap();
    if (!batches || !batches.length) {
      delete map[quoteId];
    } else {
      map[quoteId] = batches;
    }
    writeJsonStorage(storageKey, map);
  }

  function getQuoteHandoverSummary(quoteRecord) {
    if (!quoteRecord) return null;
    const q = quoteRecord.payload || quoteRecord;
    const batches = getHandoverBatchesForQuote(quoteRecord.id || q.id);
    if (!batches.length) return null;
    const totalQuoteQty = (Array.isArray(q.items) ? q.items : []).reduce(
      (acc, it) => acc + Math.max(0, Number(it.sl) || 0),
      0
    );
    let deliveredQty = 0;
    batches.forEach((b) => {
      (b.items || []).forEach((it) => {
        if (it.selected !== false) {
          deliveredQty += Math.max(0, Number(it.deliverQty) || 0);
        }
      });
    });
    return {
      batchCount: batches.length,
      deliveredQty,
      totalQuoteQty,
      isComplete: totalQuoteQty > 0 && deliveredQty >= totalQuoteQty
    };
  }

  function toTitleCaseWords(str) {
    const s = String(str || "").trim();
    if (!s) return "";
    return s
      .toLowerCase()
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  }

  const BO_DISPLAY_MAP = {
    CAME: "Camellia",
    CAMELLIA: "Camellia",
    "MAUDON IFP": "Mẫu Đơn IFP",
    MAUDON: "Mẫu Đơn",
    "MAU DON": "Mẫu Đơn",
    JAS: "Jasmine",
    JASMINE: "Jasmine",
    "JAS LYS": "Jas Lys",
    "DAISY LYS": "Daisy Lys",
    ANNA: "Anna",
    DAISY: "Daisy",
    TULIP: "Tulip",
    LOTUS: "Sen",
    SEN: "Sen",
    HCUNG: "Hoàng Cung",
    "DAI CAC": "Đài Các",
    "ANH VU": "Anh Vũ",
    "ANHVU LYS": "Anh Vũ Lys",
    NGOCBIEN: "Ngọc Biển",
    "HEALTHY COOK": "Dưỡng Sinh",
    SAGO: "Sago",
    COR: "Cordon",
    BINHHOA: "Bình Hoa",
    "MISC-ASSORTMENT": "Misc Assortment",
    "MISC-ASSORTMENT LYS": "Misc Assortment Lys",
    "MISC-ASSORTMENT IFP": "Misc Assortment IFP"
  };

  const HOAVAN_DISPLAY_MAP = {
    VCV: "Chỉ vàng",
    CBK: "Chỉ bạch kim",
    VCBK: "Chỉ bạch kim",
    TRG: "Trắng",
    SENVANG: "Sen Vàng",
    CAMTU: "Cẩm Tú",
    LACHONG: "Lạc Hồng",
    HONVIET: "Hồn Việt",
    NGOCBICH: "Ngọc Bích",
    HHONG: "Hoa Hồng",
    QNGOT: "Quả Ngọt",
    QSAC: "Quốc Sắc",
    TTUE: "Trí Tuệ",
    KETDUYEN: "Kết Duyên",
    COINGUON: "Cội Nguồn",
    HOANGBAO: "Hoàng Bảo",
    MENNGOC: "Men Ngọc",
    DONGQUE: "Đồng Quê",
    LAXANH: "Lá Xanh",
    XANHSEN: "Xanh Sen",
    TUQUY: "Tứ Quý"
  };

  function composeHandoverItemName(item, companyKey, isB2b) {
    if (!item) return "";
    const base =
      isB2b && String(item.tenB2b || "").trim()
        ? String(item.tenB2b).trim()
        : String(item.ten || item.tenB2b || "").trim();
    const rawBo = String(item.bo || "").trim();
    const rawHv = String(item.hoaVan || "").trim();

    const boUpper = rawBo.toUpperCase();
    const prettyBo = Object.prototype.hasOwnProperty.call(BO_DISPLAY_MAP, boUpper)
      ? BO_DISPLAY_MAP[boUpper]
      : rawBo;

    const hvUpper = rawHv.toUpperCase();
    const prettyHv = Object.prototype.hasOwnProperty.call(HOAVAN_DISPLAY_MAP, hvUpper)
      ? HOAVAN_DISPLAY_MAP[hvUpper]
      : rawHv;

    const parts = [];
    if (base) parts.push(base);

    const containsToken = (haystack, rawToken, prettyToken) => {
      const h = foldVi(haystack);
      if (prettyToken && h.includes(foldVi(prettyToken))) return true;
      if (rawToken && rawToken.length >= 3 && h.includes(foldVi(rawToken))) return true;
      return false;
    };

    if (prettyBo && !containsToken(parts.join(" "), rawBo, prettyBo)) {
      parts.push(prettyBo);
    }
    if (prettyHv && !containsToken(parts.join(" "), rawHv, prettyHv)) {
      parts.push(prettyHv);
    }
    return parts.join(" - ");
  }

  function detectDepositPercentFromQuote(quote) {
    if (!quote) return 50;
    const l1 = String(quote.ptttLine1 || "");
    const l2 = String(quote.ptttLine2 || "");
    const m1 = /(\d+(?:[.,]\d+)?)\s*%/.exec(l1);
    if (m1) {
      const p1 = parseFloat(m1[1].replace(",", "."));
      if (p1 > 0 && p1 <= 100) {
        if (p1 === 100) {
          const isAfter = /sau khi|nhận hàng|bàn giao/i.test(l1) && !/trước khi|ngay sau khi ký/i.test(l1);
          return isAfter ? 0 : 100;
        }
        return p1;
      }
    }
    if (!l2 && /100%/.test(l1)) return 100;
    return 50;
  }

  function buildFileSlug(str, maxLen = 28) {
    return foldVi(str || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, maxLen);
  }

  function moneyWordsWithDot(amount) {
    const w = tpl.numberToVietnameseWords(amount);
    return `${w}./.`;
  }

  function formatBuyerAuthClause(raw) {
    let s = String(raw || "").trim();
    if (!s) return "";
    if (s.startsWith("(") && s.endsWith(")")) {
      s = s.slice(1, -1).trim();
    }
    if (!s) return "";
    if (/^theo\b/i.test(s)) {
      return s.charAt(0).toUpperCase() + s.slice(1);
    }
    if (/^(giấy\s+u[ỷy]\s+quyền|quyết\s+định|văn\s+bản)/i.test(s)) {
      return "Theo " + s;
    }
    if (/^số\b/i.test(s)) {
      return "Theo Giấy ủy quyền " + s.charAt(0).toLowerCase() + s.slice(1);
    }
    if (/^[0-9]/.test(s)) {
      return "Theo Giấy ủy quyền số " + s;
    }
    return "Theo Giấy ủy quyền " + s;
  }

  function isNonDirectorPosition(pos) {
    const norm = foldVi(pos || "").replace(/\s+/g, " ").trim();
    if (!norm) return false;
    // "giam doc", "tong giam doc", "chu tich..." are typically primary legal representatives unless "pho ..."
    if (/\bpho\b/.test(norm)) return true;
    if (/^(giam doc|tong giam doc|gd|tgd)$/.test(norm)) return false;
    return true;
  }

  // =========================================================================
  // CONTRACT HTML BUILDERS (MAI NGOC ANH / MINH LONG I & QRC VIET NAM)
  // =========================================================================

  function computeContractLines(quote, splitB2bFees) {
    const isB2b = quote && quote.quoteType === "b2b";
    const vatRate = Number(quote && quote.vatPercent != null ? quote.vatPercent : 10);
    const items = Array.isArray(quote && quote.items) ? quote.items : [];
    const lines = [];
    let stt = 0;
    let subtotal = 0;

    items.forEach((it) => {
      const sl = Math.max(0, Number(it.sl) || 0);
      if (sl <= 0) return;
      stt++;
      const giaBan = Math.max(0, Math.round(Number(it.giaBan) || 0));
      const giaIn = isB2b ? Math.max(0, Math.round(Number(it.giaIn) || 0)) : 0;
      const giaHop = isB2b ? Math.max(0, Math.round(Number(it.giaHop) || 0)) : 0;
      const giaTui = isB2b ? Math.max(0, Math.round(Number(it.giaTui) || 0)) : 0;
      const extraSum = giaIn + giaHop + giaTui;

      if (isB2b && splitB2bFees && extraSum > 0) {
        const lineTotal = Math.round(sl * giaBan);
        subtotal += lineTotal;
        lines.push({
          isServiceRow: false,
          stt,
          msp: String(it.msp || ""),
          ten: String(it.ten || it.tenB2b || "").trim(),
          tenDisplay: String(it.tenB2b || tpl.composeB2bProductName(it) || it.ten || "").trim(),
          dvt: String(it.dvt || "Cái"),
          bo: String(it.bo || ""),
          hoaVan: String(it.hoaVan || ""),
          sl,
          donGia: giaBan,
          thanhTien: lineTotal
        });

        const pushFeeRow = (label, feeUnit) => {
          if (feeUnit <= 0) return;
          const feeTotal = Math.round(sl * feeUnit);
          subtotal += feeTotal;
          lines.push({
            isServiceRow: true,
            stt: "",
            msp: "",
            ten: label,
            tenDisplay: label,
            dvt: String(it.dvt || "Bộ"),
            bo: "",
            hoaVan: "",
            sl,
            donGia: feeUnit,
            thanhTien: feeTotal
          });
        };
        pushFeeRow("In ấn theo yêu cầu", giaIn);
        pushFeeRow("Hộp quà theo yêu cầu", giaHop);
        pushFeeRow("Túi giấy theo yêu cầu", giaTui);
      } else {
        const unit = isB2b ? giaBan + extraSum : giaBan;
        const lineTotal = Math.round(sl * unit);
        subtotal += lineTotal;
        lines.push({
          isServiceRow: false,
          stt,
          msp: String(it.msp || ""),
          ten: String(it.ten || it.tenB2b || "").trim(),
          tenDisplay: isB2b
            ? String(it.tenB2b || tpl.composeB2bProductName(it) || it.ten || "").trim()
            : String(it.ten || "").trim(),
          dvt: String(it.dvt || "Cái"),
          bo: String(it.bo || ""),
          hoaVan: String(it.hoaVan || ""),
          sl,
          donGia: unit,
          thanhTien: lineTotal
        });
      }
    });

    const shippingFee = isB2b ? Math.max(0, Math.round(Number(quote && quote.phiVanChuyen) || 0)) : 0;
    if (shippingFee > 0) {
      subtotal += shippingFee;
      lines.push({
        isServiceRow: true,
        stt: "",
        msp: "",
        ten: "Chi phí vận chuyển",
        tenDisplay: "Chi phí vận chuyển",
        dvt: "Chuyến",
        bo: "",
        hoaVan: "",
        sl: 1,
        donGia: shippingFee,
        thanhTien: shippingFee
      });
    }

    const vatAmount = Math.round((subtotal * vatRate) / 100);
    const grandTotal = subtotal + vatAmount;

    return {
      isB2b,
      lines,
      subtotal,
      vatRate,
      vatAmount,
      grandTotal
    };
  }

  function computeContractInstallments(grandTotal, paymentMode, customPct1) {
    const total = Math.max(0, Math.round(Number(grandTotal) || 0));
    if (paymentMode === "100-after") {
      return {
        count: 1,
        timing: "after",
        pct1: 100,
        amt1: total,
        words1: moneyWordsWithDot(total),
        pct2: 0,
        amt2: 0,
        words2: ""
      };
    }
    if (paymentMode === "100-before") {
      return {
        count: 1,
        timing: "before",
        pct1: 100,
        amt1: total,
        words1: moneyWordsWithDot(total),
        pct2: 0,
        amt2: 0,
        words2: ""
      };
    }
    const p1 = Math.min(99, Math.max(1, Number(customPct1) || 50));
    const p2 = Number((100 - p1).toFixed(2));
    const amt1 = Math.round((total * p1) / 100);
    const amt2 = Math.max(0, total - amt1);
    return {
      count: 2,
      timing: "split",
      pct1: p1,
      amt1,
      words1: moneyWordsWithDot(amt1),
      pct2: p2,
      amt2,
      words2: moneyWordsWithDot(amt2)
    };
  }

  function getLegalDocCommonCss() {
    return `
      @page {
        size: A4 portrait;
        margin: 16mm 16mm 16mm 20mm;
      }
      * {
        box-sizing: border-box;
      }
      html, body {
        margin: 0;
        padding: 0;
        background: #FFFFFF;
        color: #000000;
        font-family: "Times New Roman", Times, serif;
        font-size: 12.5pt;
        line-height: 1.42;
      }
      @media screen {
        html {
          background: #E2E8F0;
          padding: 12px 10px 24px;
        }
        body {
          width: 100%;
          max-width: 210mm;
          min-height: 297mm;
          margin: 0 auto;
          padding: 12mm 12mm 16mm 14mm;
          box-shadow: 0 6px 24px rgba(15, 23, 42, 0.14);
        }
      }
      .doc-section {
        width: 100%;
      }
      .page-break-before {
        page-break-before: always;
        break-before: page;
      }
      @media screen {
        .page-break-before {
          margin-top: 28px;
          padding-top: 24px;
          border-top: 2px dashed #94A3B8;
        }
      }
      table {
        border-collapse: collapse;
        width: 100%;
      }
      .no-border-table td {
        border: none;
        padding: 2px 4px;
        vertical-align: top;
      }
      .items-table {
        width: 100%;
        border-collapse: collapse;
        margin: 8px 0 10px;
        font-size: 11.5pt;
      }
      .items-table th,
      .items-table td {
        border: 1px solid #000000;
        padding: 5px 6px;
        vertical-align: middle;
      }
      .items-table thead {
        display: table-header-group;
      }
      .items-table tr {
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .text-center { text-align: center; }
      .text-right { text-align: right; }
      .text-left { text-align: left; }
      .bold { font-weight: bold; }
      .italic { font-style: italic; }
      .underline { text-decoration: underline; }
      p {
        margin: 4px 0;
        text-align: justify;
      }
      .clause-title {
        font-weight: bold;
        margin: 10px 0 4px;
        text-align: left;
      }
      .sub-clause-title {
        font-weight: bold;
        margin: 6px 0 3px;
        text-align: left;
      }
      .bullet-list {
        margin: 3px 0 6px 0;
        padding-left: 0;
        list-style: none;
      }
      .bullet-list li {
        margin: 3px 0;
        text-align: justify;
        padding-left: 16px;
        position: relative;
      }
      .bullet-list li::before {
        content: "-";
        position: absolute;
        left: 0;
      }
      .plus-list {
        margin: 3px 0 6px 14px;
        padding-left: 0;
        list-style: none;
      }
      .plus-list li {
        margin: 2px 0;
        text-align: justify;
        padding-left: 16px;
        position: relative;
      }
      .plus-list li::before {
        content: "+";
        position: absolute;
        left: 0;
      }
      .sign-block {
        margin-top: 16px;
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .sign-table td {
        width: 50%;
        text-align: center;
        vertical-align: top;
        padding-top: 6px;
        padding-bottom: 75px;
      }
    `;
  }

  function buildMnaOrMlContractHTML(data, quote) {
    const dp = extractDateParts(data.signDate);
    const calc = computeContractLines(quote, data.splitB2bFees);
    const pay = computeContractInstallments(calc.grandTotal, data.paymentMode, data.pct1);

    const rowsHtml = calc.lines
      .map((r) => {
        if (r.isServiceRow) {
          return `
            <tr>
              <td class="text-center"></td>
              <td colspan="2" class="text-center">${escapeHtml(r.ten)}</td>
              <td class="text-center">${escapeHtml(r.dvt)}</td>
              <td class="text-center"></td>
              <td class="text-center"></td>
              <td class="text-center">${tpl.fmtInt(r.sl)}</td>
              <td class="text-right bold">${tpl.fmtMoney(r.donGia)}</td>
              <td class="text-right">${tpl.fmtMoney(r.thanhTien)}</td>
            </tr>`;
        }
        return `
          <tr>
            <td class="text-center">${r.stt}</td>
            <td class="text-center">${escapeHtml(r.msp)}</td>
            <td>${escapeHtml(r.ten)}</td>
            <td class="text-center">${escapeHtml(r.dvt)}</td>
            <td class="text-center">${escapeHtml(r.bo)}</td>
            <td class="text-center">${escapeHtml(r.hoaVan)}</td>
            <td class="text-center">${tpl.fmtInt(r.sl)}</td>
            <td class="text-right bold">${tpl.fmtMoney(r.donGia)}</td>
            <td class="text-right">${tpl.fmtMoney(r.thanhTien)}</td>
          </tr>`;
      })
      .join("");

    let paymentClauseHtml = "";
    if (pay.count === 2) {
      paymentClauseHtml = `
        <p>Bên A thanh toán cho bên B thành 02 đợt, cụ thể như sau:</p>
        <p style="text-indent: 14px;">- <b>Đợt 1:</b> Bên A tạm ứng cho Bên B ${pay.pct1}% giá trị hợp đồng, số tiền <b>${tpl.fmtMoney(pay.amt1)} Đồng</b> <i>(${escapeHtml(pay.words1)})</i> ngay sau khi hợp đồng được ký kết.</p>
        <p style="text-indent: 14px;">- <b>Đợt 2:</b> Bên A thanh toán cho Bên B số tiền còn lại là: <b>${tpl.fmtMoney(pay.amt2)} Đồng</b> <i>(${escapeHtml(pay.words2)})</i> ngay sau khi bên B bàn giao đầy đủ hàng hóa, hóa đơn hợp lệ và chứng từ liên quan cho bên A.</p>`;
    } else if (pay.timing === "before") {
      paymentClauseHtml = `
        <p>- Bên A thanh toán cho Bên B 100% giá trị hợp đồng, số tiền <b>${tpl.fmtMoney(pay.amt1)} Đồng</b> <i>(${escapeHtml(pay.words1)})</i> ngay sau khi hợp đồng được ký kết và trước khi Bên B giao hàng.</p>`;
    } else {
      paymentClauseHtml = `
        <p>- Bên A thanh toán cho Bên B 100% giá trị hợp đồng, số tiền <b>${tpl.fmtMoney(pay.amt1)} Đồng</b> <i>(${escapeHtml(pay.words1)})</i> ngay sau khi bên B bàn giao đầy đủ hàng hóa, hóa đơn hợp lệ và chứng từ liên quan cho bên A.</p>`;
    }

    const sellerBankFull = data.sellerBankNo && data.sellerBankName
      ? `${data.sellerBankNo} tại ${data.sellerBankName}`
      : (data.sellerBankNo || data.sellerBankName || "");

    const deliveryDaysText = String(data.deliveryTimeline || "").trim() || "....................";
    const deliveryPlaceText = String(data.deliveryPlace || "").trim() || "Tại kho của bên A";
    const buyerAuthClause = formatBuyerAuthClause(data.buyerAuthDoc);

    const paymentReqAmount = pay.count === 2 ? pay.amt1 : pay.amt1;
    const paymentReqWords = pay.count === 2 ? pay.words1 : pay.words1;

    const paymentRequestPageHtml = data.includePaymentRequest
      ? `
        <div class="doc-section page-break-before">
          <table class="no-border-table" style="margin-bottom: 10px;">
            <tr>
              <td style="width: 46%; text-align: center; font-weight: bold; font-size: 11.5pt;">
                <div>${escapeHtml(data.sellerName)}</div>
                <div style="font-weight: bold; margin-top: 2px;">Số: ..../${escapeHtml(dp.yyyy)}/ĐNTT</div>
              </td>
              <td style="width: 54%; text-align: center;">
                <div style="font-weight: bold; font-size: 11.5pt;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
                <div style="font-weight: bold; font-size: 11.5pt;">Độc lập – Tự do – Hạnh phúc</div>
                <div style="font-size: 11pt;">---------o0o---------</div>
                <div style="font-style: italic; margin-top: 8px; text-align: right;">${escapeHtml(data.signLocation || "Hà Nội")}, ngày ${escapeHtml(dp.dd)} tháng ${escapeHtml(dp.mm)} năm ${escapeHtml(dp.yyyy)}</div>
              </td>
            </tr>
          </table>

          <div style="text-align: center; margin: 22px 0 16px;">
            <div style="font-size: 15pt; font-weight: bold;">GIẤY ĐỀ NGHỊ THANH TOÁN</div>
            <div style="font-size: 12.5pt; margin-top: 10px;">Kính gửi: <b>${escapeHtml(data.buyerName)}</b></div>
          </div>

          <p>Thực hiện theo hợp đồng số: <b>${escapeHtml(data.contractNo)}</b> giữa ${escapeHtml(data.sellerName)} và ${escapeHtml(data.buyerName)} về việc cung cấp các sản phẩm về sứ.</p>
          <p style="margin-top: 10px;">Theo đó căn cứ vào điều II Phương thức thanh toán, chúng tôi kính đề nghị quý công ty thực hiện nghĩa vụ thanh toán tiền hàng cụ thể như sau:</p>
          <p>Số tiền thanh toán: <b>${tpl.fmtMoney(paymentReqAmount)} đồng</b></p>
          <p><i>(Bằng chữ: ${escapeHtml(paymentReqWords)})</i></p>

          <ul class="bullet-list" style="margin-left: 16px; margin-top: 8px;">
            <li>Tên tài khoản: <b>${escapeHtml(data.sellerBankAccountName || data.sellerName)}</b></li>
            <li>Số tài khoản : <b>${escapeHtml(sellerBankFull)}</b></li>
          </ul>

          <p style="margin-top: 12px;">Rất mong nhận được sự hợp tác từ quý cơ quan.</p>
          <p><i>Chúng tôi xin trân trọng cảm ơn!</i></p>

          <table class="no-border-table sign-block">
            <tr>
              <td style="width: 50%;"></td>
              <td style="width: 50%; text-align: center; padding-bottom: 80px;">
                <div style="font-weight: bold;">${escapeHtml(data.sellerPosition || "Giám đốc")}</div>
              </td>
            </tr>
          </table>
        </div>`
      : "";

    return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(data.contractNo || "Hop dong mua ban")}</title>
  <style>${getLegalDocCommonCss()}</style>
</head>
<body>
  <div class="doc-section">
    <table class="no-border-table" style="margin-bottom: 12px;">
      <tr>
        <td style="width: 46%; text-align: center; font-weight: bold; font-size: 11pt; line-height: 1.35;">
          <div>${escapeHtml(data.sellerName)}</div>
          ${data.sellerMst ? `<div style="margin-top: 2px;">MST: ${escapeHtml(data.sellerMst)}</div>` : ""}
        </td>
        <td style="width: 54%; text-align: center; font-weight: bold; font-size: 11.5pt; line-height: 1.35;">
          <div>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
          <div>Độc lập – Tự do – Hạnh phúc</div>
          <div style="font-weight: normal; font-size: 11pt;">---------o0o---------</div>
        </td>
      </tr>
    </table>

    <div style="text-align: center; margin: 14px 0 12px;">
      <div style="font-size: 15pt; font-weight: bold;">HỢP ĐỒNG MUA BÁN HÀNG HÓA</div>
      <div style="font-size: 12pt; font-weight: bold; margin-top: 3px;">Số: ${escapeHtml(data.contractNo)}</div>
    </div>

    <ul class="bullet-list italic" style="margin-bottom: 10px;">
      <li>Căn cứ Luật thương mại nước cộng hòa xã hội chủ nghĩa Việt Nam được Quốc hội thông qua ngày 14/06/2005 và có hiệu lực thi hành ngày 01/01/2006;</li>
      <li>Căn cứ Bộ luật Dân sự số 91/2015/QH13 ngày 24/11/2015 của Quốc hội nước Cộng hòa xã hội chủ nghĩa Việt Nam;</li>
      <li>Căn cứ vào khả năng và nhu cầu của hai bên;</li>
    </ul>

    <p style="text-indent: 18px; margin-bottom: 8px;">Hôm nay, ngày ${escapeHtml(dp.dd)} tháng ${escapeHtml(dp.mm)} năm ${escapeHtml(dp.yyyy)}, chúng tôi gồm:</p>

    <div style="margin-bottom: 6px;">
      <div><span class="bold underline">Bên Mua (Bên A):</span> <span class="bold">${escapeHtml(data.buyerName)}</span></div>
      <table class="no-border-table" style="margin-top: 2px;">
        <tr>
          <td style="width: 115px;">Địa chỉ</td>
          <td>: ${escapeHtml(data.buyerAddress)}</td>
        </tr>
        ${
          data.buyerPhone
            ? `<tr><td>Điện thoại</td><td>: ${escapeHtml(data.buyerPhone)}</td></tr>`
            : ""
        }
        <tr>
          <td>Mã số thuế</td>
          <td>: ${escapeHtml(data.buyerMst || "................................................")}</td>
        </tr>
        ${
          data.buyerBank
            ? `<tr><td>Số tài khoản</td><td>: ${escapeHtml(data.buyerBank)}</td></tr>`
            : ""
        }
        <tr>
          <td>Người đại diện</td>
          <td>
            <span style="display:inline-block; min-width: 220px;">: ${escapeHtml(data.buyerRep || "........................................")}</span>
            <span>Chức vụ: <b>${escapeHtml(data.buyerPosition || "........................")}</b></span>
          </td>
        </tr>
        ${
          buyerAuthClause
            ? `<tr>
          <td colspan="2" style="font-style: italic; padding-top: 1px;">(${escapeHtml(buyerAuthClause)})</td>
        </tr>`
            : ""
        }
      </table>
    </div>

    <p style="margin: 4px 0;">Và</p>

    <div style="margin-bottom: 8px;">
      <div><span class="bold underline">Bên Bán (Bên B):</span> <span class="bold">${escapeHtml(data.sellerName)}</span></div>
      <table class="no-border-table" style="margin-top: 2px;">
        <tr>
          <td style="width: 115px;">Địa chỉ</td>
          <td>: ${escapeHtml(data.sellerAddress)}</td>
        </tr>
        ${
          data.sellerPhone
            ? `<tr><td>Điện thoại</td><td>: ${escapeHtml(data.sellerPhone)}</td></tr>`
            : ""
        }
        ${
          sellerBankFull
            ? `<tr><td>Số tài khoản</td><td>: ${escapeHtml(sellerBankFull)}</td></tr>`
            : ""
        }
        ${
          data.sellerMst
            ? `<tr><td>Mã số thuế</td><td>: ${escapeHtml(data.sellerMst)}</td></tr>`
            : ""
        }
        <tr>
          <td>Người đại diện</td>
          <td>
            <span style="display:inline-block; min-width: 220px;">: <b>${escapeHtml(data.sellerRep || "........................................")}</b></span>
            <span>Chức vụ: <b>${escapeHtml(data.sellerPosition || "Giám Đốc")}</b></span>
          </td>
        </tr>
      </table>
    </div>

    <p style="text-indent: 18px;">Sau khi bàn bạc và thỏa thuận, hai bên đồng ý ký hợp đồng mua bán hàng hóa với những điều kiện và điều khoản như sau:</p>

    <div class="clause-title"><span class="underline">ĐIỀU I:</span> ĐỐI TƯỢNG CỦA HỢP ĐỒNG:</div>
    <div class="sub-clause-title">1. &nbsp;&nbsp;<span class="underline">Nội dung của hợp đồng:</span></div>
    <p style="text-indent: 18px;">Bên B nhận cung cấp cho Bên A các sản phẩm sứ cụ thể như sau:</p>

    <table class="items-table">
      <thead>
        <tr>
          <th style="width: 36px;">Stt</th>
          <th style="width: 86px;">MH</th>
          <th>Tên hàng</th>
          <th style="width: 46px;">ĐVT</th>
          <th style="width: 66px;">Bộ</th>
          <th style="width: 64px;">Hoa văn</th>
          <th style="width: 44px;">SL</th>
          <th style="width: 84px;">Giá bán<br>chiết khấu</th>
          <th style="width: 96px;">Thành tiền<br>(Chưa VAT)</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        <tr>
          <td colspan="8" class="text-right bold" style="padding-right: 12px;">Tổng &nbsp;&nbsp;:</td>
          <td class="text-right bold">${tpl.fmtMoney(calc.subtotal)}</td>
        </tr>
        <tr>
          <td colspan="8" class="text-right bold" style="padding-right: 12px;">VAT ${calc.vatRate}% &nbsp;&nbsp;:</td>
          <td class="text-right bold">${tpl.fmtMoney(calc.vatAmount)}</td>
        </tr>
        <tr>
          <td colspan="8" class="text-right bold" style="padding-right: 12px;">Tổng cộng &nbsp;&nbsp;:</td>
          <td class="text-right bold">${tpl.fmtMoney(calc.grandTotal)}</td>
        </tr>
      </tbody>
    </table>

    <p><b>Tổng giá trị hợp đồng: ${tpl.fmtMoney(calc.grandTotal)} đồng.</b></p>
    <p><i>Bằng chữ: ${escapeHtml(moneyWordsWithDot(calc.grandTotal))}</i></p>
    <p>(giá trên đã bao gồm thuế VAT ${calc.vatRate}% và chi phí vận chuyển đến tận kho bên A)</p>

    <div class="sub-clause-title">2. &nbsp;&nbsp;<span class="underline">Chất lượng và kiểu dáng:</span></div>
    <p style="margin-left: 22px;">Chất lượng sản phẩm là hàng loại I theo tiêu chuẩn của Minh Long.</p>

    <div class="sub-clause-title">3. &nbsp;&nbsp;<span class="underline">Thời gian giao hàng:</span></div>
    <p style="margin-left: 22px;">Bên B sẽ giao hàng từ ${escapeHtml(deliveryDaysText)} ngày sau khi hợp đồng được ký kết.</p>
    <p style="margin-left: 22px;">Bên B sẽ thông báo trước thời gian giao hàng cho bên A.</p>

    <div class="sub-clause-title">4. &nbsp;&nbsp;<span class="underline">Địa điểm giao hàng:</span></div>
    <p style="margin-left: 22px;">${escapeHtml(deliveryPlaceText)}</p>
    <p style="margin-left: 22px;">Bên B hỗ trợ bốc xếp hàng đối với kho có mặt bằng thuận tiện cho xe hàng dừng đỗ, đối với kho hàng không thuận tiện (tầng cao, dưới hầm) bên A vui lòng hỗ trợ trong quá trình vận chuyển hàng hóa.</p>
    <p style="margin-left: 22px; margin-top: 6px;"><span class="bold underline">Kiểm hàng và đóng gói:</span></p>
    <p style="margin-left: 22px;">Kiểm hàng: Đại diện Bên A sẽ kiểm hàng tại địa điểm giao hàng</p>
    <p style="margin-left: 22px;">Đóng gói: Theo qui cách đóng gói của bên B.</p>

    <div class="clause-title"><span class="underline">ĐIỀU II:</span> PHƯƠNG THỨC THANH TOÁN</div>
    <p style="text-indent: 18px;">Bên A sẽ thanh toán cho bên B bằng hình thức chuyển khoản.</p>
    ${paymentClauseHtml}
    <p style="text-indent: 18px;">Chứng từ bên B bàn giao cùng hàng hóa gồm có:</p>
    <ul class="plus-list">
      <li>Hóa đơn GTGT theo quy định của Bộ Tài Chính.</li>
      <li>Biên bản giao nhận hàng hóa: Bản gốc.</li>
      <li>Giấy đề nghị thanh toán</li>
    </ul>

    <div class="clause-title"><span class="underline">ĐIỀU III:</span> TRÁCH NHIỆM MỖI BÊN</div>
    <div class="sub-clause-title">1. &nbsp;&nbsp;Trách nhiệm của bên A</div>
    <ul class="bullet-list">
      <li>Kiểm tra, xác nhận số lượng và chất lượng quy cách hàng hóa ngay thời điểm giao nhận hàng hóa.</li>
      <li>Khi đã chấp nhận mẫu do Bên B sản xuất thì không được thay đổi kiểu mẫu khác, nếu có thay đổi, tất cả chi phí phát sinh do Bên A chịu.</li>
      <li>Bên A chịu trách nhiệm thanh toán tiền đầy đủ, đúng hẹn cho bên B theo Điều II của hợp đồng.</li>
    </ul>
    <div class="sub-clause-title">2. &nbsp;&nbsp;Trách nhiệm của bên B</div>
    <ul class="bullet-list">
      <li>Bên B cam kết toàn bộ hàng hóa được cung cấp mới 100% chưa qua sử dụng, đúng mẫu mã quy định trong hợp đồng.</li>
      <li>Bên B giao hàng đúng chủng loại cũng như số lượng, thời gian và địa điểm quy định trong hợp đồng.</li>
      <li>Trường hợp bên B giao hàng cho bên A không đúng mẫu, chất lượng như đã thỏa thuận thì bên A không nhận hàng đồng thời bên B phải giao lại lô hàng khác đúng như mẫu trong vòng 03 ngày.</li>
    </ul>

    <div class="clause-title"><span class="underline">ĐIỀU IV:</span> PHẠT VI PHẠM HỢP ĐỒNG</div>
    <ul class="bullet-list">
      <li>Nếu Bên B giao hàng chậm, không đúng theo thời hạn qui định trong Điều I điểm 3 của hợp đồng này thì Bên B phải chịu tiền phạt được tính bằng 0,5% tổng giá trị hàng giao chậm/1 ngày giao chậm, mức phạt không quá 8% tổng giá trị của hợp đồng.</li>
      <li>Nếu bên B giao hàng chậm quá 3 ngày thì bên A có quyền chấm dứt hợp đồng, đồng thời Bên B phải hoàn trả lại cho Bên A toàn bộ số tiền đã thanh toán trong vòng 02 ngày làm việc sau khi nhận được thông báo của bên A. Bên B phải chịu hoàn toàn các chi phí phát sinh liên quan đến việc giao hàng, đồng thời chịu mức phạt 0.5% tổng giá trị hợp đồng/1 ngày giao chậm nhưng không quá 8% tổng giá trị hợp đồng.</li>
      <li>Sau 15 ngày kể từ ngày nhận được đầy đủ hàng hóa và chứng từ hợp lệ (theo quy định tại điều II) mà bên A chưa thanh toán cho bên B thì bên A phải chịu mức lãi suất chậm trả của ngân hàng TMCP Ngoại Thương Việt Nam cùng thời điểm.</li>
      <li>Trong vòng 10 ngày làm việc bên vi phạm phải thanh toán khoản bị phạt cho bên bị vi phạm.</li>
    </ul>

    <div class="clause-title"><span class="underline">ĐIỀU V:</span> TẠM DỪNG VÀ HỦY HỢP ĐỒNG</div>
    <div class="sub-clause-title">1. &nbsp;&nbsp;Tạm dừng thực hiện hợp đồng</div>
    <p style="text-indent: 18px;">Hợp đồng có thể được tạm dừng thực hiện trong các trường hợp sau:</p>
    <ul class="bullet-list">
      <li>Do lỗi của một trong hai bên trong quá trình thực hiện.</li>
      <li>Do xảy ra sự kiện bất khả kháng.</li>
      <li>Do sự thỏa thuận của hai bên.</li>
      <li>Một bên có quyền quyết định tạm dừng thực hiện hợp đồng do lỗi của bên kia gây ra, nhưng phải báo cho bên kia biết bằng văn bản và cùng bàn bạc giải quyết vướng mắc để tiếp tục thực hiện hợp đồng đã ký. Nếu bên tạm dừng không thông báo mà việc tạm dừng đó gây thiệt hại thì phải bồi thường cho bên bị thiệt hại.</li>
      <li>Thời gian tạm dừng và mức đền bù thiệt hại do tạm dừng hợp đồng sẽ được hai bên thỏa thuận theo thực tế.</li>
    </ul>
    <div class="sub-clause-title">2. &nbsp;&nbsp;Hủy bỏ hợp đồng:</div>
    <ul class="bullet-list">
      <li>Một bên có quyền hủy bỏ hợp đồng và không phải bồi thường thiệt hại khi bên kia vi phạm hợp đồng trong các trường hợp:
        <br>Bên B có ý kéo dài thời gian thực hiện hợp đồng gây chậm tiến độ mà không có lý do xác đáng.
        <br>Bên B cố ý đưa ra các loại hàng không đúng chủng loại, chất lượng theo yêu cầu.
        <br>Bên A cố tình cản trở việc thực hiện hợp đồng của Bên B.</li>
      <li>Một bên đơn phương hủy hợp đồng không do lỗi của bên kia sẽ phải bồi thường toàn bộ thiệt hại do việc hủy bỏ hợp đồng, bên hủy bỏ hợp đồng phải thông báo ngay cho bên kia biết về việc hủy bỏ. Nếu không thông báo mà gây thiệt hại cho bên kia thì bên hủy bỏ hợp đồng phải bồi thường thiệt hại.</li>
      <li>Khi hợp đồng được hủy bỏ thì hợp đồng đó không còn hiệu lực tính từ thời điểm hợp đồng được bị hủy bỏ.</li>
    </ul>

    <div class="clause-title"><span class="underline">ĐIỀU VI:</span> BẤT KHẢ KHÁNG</div>
    <ul class="bullet-list">
      <li>Sự kiện bất khả kháng là sự kiện xảy ra mang tính khách quan và nằm ngoài tầm kiểm soát của các bên như: động đất, bão lụt, sóng thần, dịch bệnh, chiến tranh, bạo loạn, nội chiến, bãi công... và thay đổi trong chính sách của cơ quan có thẩm quyền của Việt Nam.</li>
      <li>Việc một bên không hoàn thành nghĩa vụ do sự kiện bất khả kháng sẽ không phải là cơ sở để bên kia chấm dứt hợp đồng. Tuy nhiên, bên bị ảnh hưởng bởi sự kiện bất khả kháng có nghĩa vụ:
        <div style="margin-top: 3px;">+ Tiến hành các biện pháp ngăn ngừa hợp lý và các biện pháp thay thế cần thiết để hạn chế tối đa ảnh hưởng do sự kiện bất khả kháng gây ra.</div>
        <div style="margin-top: 3px;">+ Cần phải thông báo cho bên kia trong vòng 05 ngày bằng điện báo kể từ ngày xảy ra và được khẳng định bằng văn bản trong vòng 07 ngày (kể từ ngày nhận điện báo).</div>
        <div style="margin-top: 3px;">+ Trong trường hợp xảy ra sự kiện bất khả kháng, thời gian thực hiện hợp đồng sẽ được kéo dài bằng thời gian diễn ra sự kiện bất khả kháng mà bên bị ảnh hưởng không thể thực hiện các nghĩa vụ của mình theo hợp đồng.</div>
      </li>
    </ul>

    <div class="clause-title"><span class="underline">ĐIỀU VII:</span> ĐIỀU KHOẢN CHUNG:</div>
    <p style="text-indent: 18px;">Hai bên cam kết thực hiện nghiêm chỉnh các điều khoản đã ký trong Hợp Đồng. Trong quá trình thực hiện, nếu gặp khó khăn vướng mắc phải thông báo cho nhau để cùng giải quyết. Mọi khiếu nại phát sinh trước hết phải được giải quyết thông qua thương lượng, nếu không đạt được sự thỏa thuận sẽ đưa lên Tòa án có thẩm quyền để giải quyết.</p>
    <p style="text-indent: 18px;">Hợp Đồng được lập thành 04 (bốn) bản có giá trị pháp lý như nhau, mỗi bên giữ 02 (hai) bản.</p>
    <p style="text-indent: 18px;">Hợp Đồng có hiệu lực kể từ ngày ký, hợp đồng sẽ tự động thanh lý khi Bên B giao đủ hàng, đúng chất lượng và chủng loại như đã thỏa thuận cũng như các chứng từ hợp lệ quy định tại điều II của hợp đồng và Bên A thanh toán toàn bộ số tiền trên hợp đồng cho Bên B.</p>

    <div class="sign-block">
      <table class="no-border-table sign-table">
        <tr>
          <td><b>ĐẠI DIỆN BÊN A</b></td>
          <td><b>ĐẠI DIỆN BÊN B</b></td>
        </tr>
      </table>
    </div>
  </div>
  ${paymentRequestPageHtml}
</body>
</html>`;
  }

  function buildQrcContractHTML(data, quote) {
    const dp = extractDateParts(data.signDate);
    const calc = computeContractLines(quote, data.splitB2bFees);
    const pay = computeContractInstallments(calc.grandTotal, data.paymentMode, data.pct1);
    const hasLogoClause = Boolean(data.includeLogoClause);

    const rowsHtml = calc.lines
      .map((r) => {
        if (r.isServiceRow) {
          return `
            <tr>
              <td class="text-center"></td>
              <td colspan="2" class="text-center">${escapeHtml(r.tenDisplay)}</td>
              <td class="text-center">${escapeHtml(r.dvt)}</td>
              <td class="text-center">${tpl.fmtInt(r.sl)}</td>
              <td class="text-center">${tpl.fmtMoney(r.donGia)}</td>
              <td class="text-right">${tpl.fmtMoney(r.thanhTien)}</td>
            </tr>`;
        }
        return `
          <tr>
            <td class="text-center">${r.stt}</td>
            <td class="text-center">${escapeHtml(r.msp)}</td>
            <td class="text-center">${escapeHtml(r.tenDisplay)}</td>
            <td class="text-center">${escapeHtml(r.dvt)}</td>
            <td class="text-center">${tpl.fmtInt(r.sl)}</td>
            <td class="text-center">${tpl.fmtMoney(r.donGia)}</td>
            <td class="text-right">${tpl.fmtMoney(r.thanhTien)}</td>
          </tr>`;
      })
      .join("");

    let paymentLinesHtml = "";
    if (pay.count === 2) {
      paymentLinesHtml = `
        <p>- Lần 1: Thanh toán ${pay.pct1}% giá trị hợp đồng tương ứng với số tiền là: <b>${tpl.fmtMoney(pay.amt1)} VNĐ</b> <i>(Bằng chữ: ${escapeHtml(pay.words1)})</i> ngay sau khi ký hợp đồng.</p>
        <p>- Lần 2: Thanh toán số tiền còn lại cụ thể là: <b>${tpl.fmtMoney(pay.amt2)} VNĐ</b> <i>(Bằng chữ: ${escapeHtml(pay.words2)})</i> sau khi bên B hoàn thành bàn giao hàng hoá cho bên A theo đúng số lượng, chất lượng, chủng loại và hồ sơ chứng từ hợp lệ.</p>`;
    } else if (pay.timing === "before") {
      paymentLinesHtml = `
        <p>- Thanh toán 100% giá trị hợp đồng tương ứng với số tiền là: <b>${tpl.fmtMoney(pay.amt1)} VNĐ</b> <i>(Bằng chữ: ${escapeHtml(pay.words1)})</i> ngay sau khi ký hợp đồng.</p>`;
    } else {
      paymentLinesHtml = `
        <p>- Thanh toán 100% giá trị hợp đồng tương ứng với số tiền là: <b>${tpl.fmtMoney(pay.amt1)} VNĐ</b> <i>(Bằng chữ: ${escapeHtml(pay.words1)})</i> sau khi bên B hoàn thành bàn giao hàng hoá cho bên A theo đúng số lượng, chất lượng, chủng loại và hồ sơ chứng từ hợp lệ.</p>`;
    }

    const goodsDesc = String(data.goodsCategoryDesc || "").trim() || "sản phẩm gốm sứ";
    const deliveryDaysText = String(data.deliveryTimeline || "").trim() || "từ 12-15 ngày kể từ ngày nhận được thanh toán lần 1";
    const deliveryPlaceText = String(data.deliveryPlace || "").trim() || "Nội thành Hà Nội do bên A chỉ định";
    const buyerAuthClause = formatBuyerAuthClause(data.buyerAuthDoc);
    const scopeIncludeNote = hasLogoClause
      ? `Tổng giá trị Hợp đồng nêu trên đã bao gồm ${calc.vatRate}% Thuế GTGT, chi phí vận chuyển, in logo, bốc xếp đến địa điểm giao hàng của Bên A. Giá của Hợp đồng nêu trên là cố định trong suốt quá trình thực hiện Hợp đồng này.`
      : `Tổng giá trị Hợp đồng nêu trên đã bao gồm ${calc.vatRate}% Thuế GTGT, chi phí vận chuyển, bốc xếp đến địa điểm giao hàng của Bên A. Giá của Hợp đồng nêu trên là cố định trong suốt quá trình thực hiện Hợp đồng này.`;

    const logoClause62Html = hasLogoClause
      ? `
        <p>6.2. Đối với sản phẩm in logo: Hai Bên thống nhất rằng do đặc thù của chất liệu sứ, nước men và kỹ thuật nung ở nhiệt độ cao, <b>màu sắc logo thể hiện trên sản phẩm sau khi nung không thể trùng khớp tuyệt đối 100%</b> so với màu sắc trong file thiết kế hoặc mẫu do Bên A cung cấp. Với các sản phẩm in vàng trên sứ, có thể xuất hiện vết chấm nhỏ trên tại vị trí in nhưng không ảnh hưởng đến tính thẩm mỹ tổng thể và công năng sử dụng.</p>
        <ul class="bullet-list">
          <li>Bên A có trách nhiệm cung cấp file thiết kế logo và <b>mã màu tham chiếu (Pantone/CMYK/RGB) nếu có.</b></li>
          <li>Bên B sẽ tiến hành sản xuất theo đúng quy trình kỹ thuật gốm sứ và đảm bảo màu sắc logo <b>đạt tỷ lệ tương đồng trong phạm vi cho phép</b>, hài hòa với tổng thể sản phẩm, không làm thay đổi ý nghĩa, nhận diện và giá trị thương hiệu của Bên A.</li>
          <li>Mức sai lệch màu sắc trong phạm vi nêu trên được Hai Bên thừa nhận là <b>đặc thù kỹ thuật của sản phẩm gốm sứ</b>, không được xem là lỗi chất lượng hay căn cứ để khiếu nại.</li>
        </ul>
        <p>6.3. Ngoài trách nhiệm như trên Bên B phải chịu mọi chi phí liên quan đến việc bổ sung hoặc thay thế, đồng thời phải chịu phạt và bồi thường thiệt hại cho Bên A.</p>`
      : `
        <p>6.2. Ngoài trách nhiệm như trên Bên B phải chịu mọi chi phí liên quan đến việc bổ sung hoặc thay thế, đồng thời phải chịu phạt và bồi thường thiệt hại cho Bên A.</p>`;

    return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(data.contractNo || "Hop dong kinh te QRC")}</title>
  <style>
    ${getLegalDocCommonCss()}
    .qrc-thead th {
      background: #C5D9F1;
      font-weight: bold;
      text-align: center;
    }
  </style>
</head>
<body>
  <div class="doc-section">
    <div style="text-align: center; margin-bottom: 12px;">
      <div style="font-weight: bold; font-size: 13pt;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
      <div style="font-weight: bold; font-size: 12.5pt;">Độc lập - Tự do - Hạnh phúc</div>
      <div style="font-size: 12pt;">---------o0o---------</div>
    </div>

    <div style="text-align: center; margin: 14px 0 10px;">
      <div style="font-size: 14.5pt; font-weight: bold;">HỢP ĐỒNG KINH TẾ</div>
      <div style="font-size: 12pt; margin-top: 2px;">Số: ${escapeHtml(data.contractNo)}</div>
    </div>

    <ul class="bullet-list italic" style="margin-left: 16px;">
      <li>Căn cứ Bộ luật Dân sự 2015 và Luật Thương mại 2005;</li>
      <li>Căn cứ vào nhu cầu mua bán hàng hóa và sự thỏa thuận của hai Bên.</li>
    </ul>

    <p style="margin: 8px 0;">Hôm nay, ngày ${escapeHtml(dp.dd)} tháng ${escapeHtml(dp.mm)} năm ${escapeHtml(dp.yyyy)} tại ${escapeHtml(data.signLocation || "Hà Nội")}, chúng tôi gồm có:</p>

    <table class="no-border-table" style="margin-bottom: 6px;">
      <tr>
        <td style="width: 112px; font-weight: bold;">BÊN A</td>
        <td style="font-weight: bold;">: ${escapeHtml(data.buyerName)}</td>
      </tr>
      <tr>
        <td>Địa chỉ</td>
        <td>: ${escapeHtml(data.buyerAddress)}</td>
      </tr>
      ${
        data.buyerPhone
          ? `<tr><td>Điện thoại</td><td>: ${escapeHtml(data.buyerPhone)}</td></tr>`
          : ""
      }
      <tr>
        <td>Mã số thuế</td>
        <td>: ${escapeHtml(data.buyerMst || "................................................")}</td>
      </tr>
      ${
        data.buyerBank
          ? `<tr><td>Tài khoản</td><td>: ${escapeHtml(data.buyerBank)}</td></tr>`
          : ""
      }
      <tr>
        <td>Đại diện</td>
        <td>
          <span style="display:inline-block; min-width: 230px;">: ${escapeHtml(data.buyerRep || "Ông/Bà ................................")}</span>
          <span>Chức vụ: ${escapeHtml(data.buyerPosition || "........................")}</span>
        </td>
      </tr>
      ${
        buyerAuthClause
          ? `<tr>
        <td colspan="2" style="font-style: italic; padding-top: 1px;">(${escapeHtml(buyerAuthClause)})</td>
      </tr>`
          : ""
      }
      <tr><td colspan="2" style="height: 4px;"></td></tr>
      <tr>
        <td style="font-weight: bold;">BÊN B</td>
        <td style="font-weight: bold;">: ${escapeHtml(data.sellerName)}</td>
      </tr>
      <tr>
        <td>Địa chỉ</td>
        <td>: ${escapeHtml(data.sellerAddress)}</td>
      </tr>
      <tr>
        <td>Điện thoại</td>
        <td>: ${escapeHtml(data.sellerPhone)}</td>
      </tr>
      <tr>
        <td>Mã số thuế</td>
        <td>: ${escapeHtml(data.sellerMst)}</td>
      </tr>
      <tr>
        <td>Tài khoản</td>
        <td>: ${escapeHtml(data.sellerBankNo)}</td>
      </tr>
      <tr>
        <td>Tại</td>
        <td>: ${escapeHtml(data.sellerBankName)}</td>
      </tr>
      <tr>
        <td>Đại diện</td>
        <td>
          <span style="display:inline-block; min-width: 230px;">: <b>${escapeHtml(data.sellerRep)}</b></span>
          <span>Chức vụ: <b>${escapeHtml(data.sellerPosition)}</b></span>
        </td>
      </tr>
    </table>

    <p class="bold italic" style="text-indent: 22px; margin: 8px 0;">Sau khi thỏa thuận các bên thống nhất ký kết Hợp đồng Mua bán với các điều khoản sau:</p>

    <div class="clause-title">Điều 1. Giải thích từ ngữ</div>
    <p style="text-indent: 22px;">Trong hợp đồng này, các từ ngữ dưới đây được hiểu như sau:</p>
    <p style="text-indent: 22px;">1.1. “Hợp đồng” là sự thỏa thuận giữa Bên A và Bên B, thể hiện bằng văn bản, được hai bên ký kết, bao gồm cả phụ lục và tài liệu kèm theo.</p>
    <p style="text-indent: 22px;">1.2. “Giá trị hợp đồng” là tổng số tiền mà Bên A phải trả cho Bên B theo hợp đồng.</p>
    <p style="text-indent: 22px;">1.3. “Hàng hóa” là ${escapeHtml(goodsDesc)} loại I Minh Long ( Sản phẩm của công ty TNHH Minh Long I - gọi tắt là Gốm sứ Minh Long) Bên B phải cung cấp cho Bên A.</p>
    <p style="text-indent: 22px;">1.4. “Ngày” là ngày dương lịch, được tính liên tục, kể cả ngày lễ và ngày nghỉ cuối tuần.</p>

    <div class="clause-title">Điều 2. Phạm vi của Hợp đồng</div>
    <p style="text-indent: 16px;">- &nbsp;Bên B nhận bán cho Bên A hàng hóa có số lượng và giá cả như sau:</p>

    <table class="items-table">
      <thead class="qrc-thead">
        <tr>
          <th style="width: 42px;">STT</th>
          <th style="width: 98px;">MÃ HÀNG</th>
          <th>TÊN HÀNG</th>
          <th style="width: 52px;">ĐVT</th>
          <th style="width: 54px;">SL</th>
          <th style="width: 88px;">ĐƠN GIÁ</th>
          <th style="width: 104px;">THÀNH TIỀN</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        <tr>
          <td colspan="6" class="text-center bold">TỔNG TIỀN</td>
          <td class="text-right bold">${tpl.fmtMoney(calc.subtotal)}</td>
        </tr>
        <tr>
          <td colspan="6" class="text-center bold">VAT ${calc.vatRate}%</td>
          <td class="text-right bold">${tpl.fmtMoney(calc.vatAmount)}</td>
        </tr>
        <tr>
          <td colspan="6" class="text-center bold">TỔNG TIỀN THANH TOÁN</td>
          <td class="text-right bold">${tpl.fmtMoney(calc.grandTotal)}</td>
        </tr>
      </tbody>
    </table>

    <div class="clause-title">Điều 3: Giá trị hợp đồng, thời hạn và phương thức thanh toán</div>
    <p><b>3.1. Tổng giá trị Hợp đồng: ${tpl.fmtMoney(calc.grandTotal)} VNĐ</b></p>
    <p><i>Bằng chữ: ${escapeHtml(moneyWordsWithDot(calc.grandTotal))}</i></p>
    <p>${escapeHtml(scopeIncludeNote)}</p>

    <p class="bold" style="margin-top: 6px;">3.2. Thời hạn thanh toán:</p>
    ${paymentLinesHtml}

    <p style="margin-top: 6px;"><b>Phương thức thanh toán :</b> Chuyển khoản qua Ngân hàng thông tin như sau</p>
    <p>- &nbsp;Tên tài khoản: <b><i>${escapeHtml(data.sellerBankAccountName || data.sellerName)}</i></b></p>
    <p>- &nbsp;Tài khoản số: ${escapeHtml(data.sellerBankNo)}</p>
    <p>- &nbsp;Tại: ${escapeHtml(data.sellerBankName)}</p>

    <div class="clause-title">Điều 4. Nguồn gốc xuất xứ, Chất lượng và quy cách hàng hoá</div>
    <p>- Hàng hóa do Bên B cung cấp là hàng do Công ty TNHH Minh Long I sản xuất, chất lượng và sản phẩm đạt chuẩn theo đúng mô tả tại điểm 1.3 thuộc Điều 1.</p>
    <p>- Hàng hóa được đóng gói theo tiêu chuẩn nhà sản xuất.</p>

    <div class="clause-title">Điều 5. Tiến độ và địa điểm giao nhận hàng</div>
    <p>5.1. Tiến độ giao hàng:</p>
    <p style="text-indent: 16px;">- Bên B thực hiện giao hàng theo tiến độ như sau:</p>
    <p style="text-indent: 16px;">- Ngày giao hàng: ${escapeHtml(deliveryDaysText)}.</p>
    <p>5.2. Địa điểm giao hàng: ${escapeHtml(deliveryPlaceText)}</p>

    <div class="clause-title">Điều 6. Tiêu chuẩn kỹ thuật hàng hóa</div>
    <p>6.1. Khi giao nhận hàng, đại diện của Bên A và Bên B sẽ cùng kiểm tra về chủng loại, chất lượng, số lượng, quy cách hàng hoá và lập thành biên bản bàn giao hàng hóa. Nếu kết quả kiểm tra không phù hợp với hợp đồng về số lượng hoặc không đúng với mẫu đã được hai Bên nhất trí, thì Bên B có trách nhiệm bổ sung hoặc thay thế hàng hoá mới cho phù hợp với các thỏa thuận của hợp đồng, việc bổ sung thay thế chỉ trong vòng 05 ngày kể từ ngày giao hàng và phát hiện có hàng lỗi.</p>
    ${logoClause62Html}

    <div class="clause-title">Điều 7. Bảo hành và bảo lãnh bảo hành</div>
    <p>7.1. Hàng hoá kém chất lượng, không đúng với mẫu, hoặc bị sự cố do lỗi của Bên B trong thời gian giao nhận hàng sẽ được Bên B nhận lại và thay thế bằng hàng hóa đảm bảo chất lượng theo thỏa thuận. Hàng hóa sau khi được bổ sung hoặc thay mới (miễn phí) sẽ được bên B bàn giao tới kho của bên A. Chi phí chuyển hàng tới địa điểm của bên A do bên B chịu.</p>
    <p>7.2. Thời gian hoàn trả hàng bị lỗi: Trong vòng 05 ngày làm việc từ ngày bên A bàn giao hàng thuộc diện bị lỗi cho bên B.</p>

    <div class="clause-title">Điều 8. Điều khoản phạt và bồi thường thiệt hại</div>
    <p>Bên vi phạm hợp đồng phải chịu phạt và bồi thường thiệt hại trực tiếp cho bên kia do sự kiện vi phạm hợp đồng gây ra. Mức bồi thường thiệt hại sẽ do hai bên thoả thuận và xác định. Cụ thể như sau:</p>
    <p>8.1. Khi Bên B vi phạm hợp đồng, Bên A có quyền gửi giấy đòi tiền phạt hoặc bồi thường thiệt hại cho Bên A. Bên B có trách nhiệm trả tiền phạt và bồi thường trong vòng 15 ngày kể từ ngày nhận được giấy đòi tiền phạt hoặc bồi thường. Nếu quá thời hạn trên, Bên B phải chịu lãi suất trả chậm trên số tiền phạt theo mức lãi suất quá hạn của ngân hàng tại thời điểm đó.</p>
    <p>8.2. Nếu Bên B giao hàng không đúng chất lượng đã quy định trong hợp đồng, thì Bên B có trách nhiệm bổ sung hoặc thay thế hàng hoá mới cho phù hợp với thỏa thuận của hợp đồng trong vòng 05 ngày kể từ ngày giao hàng, quá thời hạn trên bên B phải chịu mức phạt 5% trên giá trị phần hàng hóa vi phạm chất lượng và bồi thường tổn thất nếu có (mức tổn thất do bên thứ 3 đánh giá). Nếu phần hàng hóa thay thế bổ sung vẫn tiếp tục không đáp ứng chất lượng đã quy định trong hợp đồng thì bên A có quyền đơn phương hủy hợp đồng.</p>
    <p>8.3. Nếu Bên B giao hàng chậm so với tiến độ quy định thì Bên B sẽ phải chịu mức phạt bằng 1%/ngày trên giá trị lô hàng giao chậm.</p>
    <p>8.4. Nếu một bên đơn phương hủy bỏ hợp đồng mà không thuộc những điều khoản cho phép hoặc không có sự thỏa thuận bằng văn bản của bên kia thì phải chịu phạt 8% tổng giá trị hợp đồng.</p>

    <div class="clause-title">Điều 9. Giải quyết tranh chấp</div>
    <p>9.1. Trong trường hợp có tranh chấp xuất phát từ Hợp đồng, hai Bên sẽ cố gắng giải quyết bằng con đường thương lượng.</p>
    <p>9.2. Trong trường hợp tranh chấp không giải quyết được bằng thương lượng thì sẽ đưa ra Toà án có thẩm quyền để giải quyết, quyết định của Toà án sẽ là quyết định cuối cùng và có giá trị bắt buộc đối với các bên.</p>
    <p>9.3. Án Phí và các chi phí liên quan sẽ do bên thua kiện chịu.</p>

    <div class="clause-title">Điều 10. Điều khoản chung</div>
    <p>10.1. Hợp đồng có hiệu lực kể từ ngày ký.</p>
    <p>10.2. Mọi sửa đổi và bổ sung cho Hợp đồng này sẽ chỉ có hiệu lực khi được làm thành văn bản và có chữ ký đầy đủ người có thẩm quyền của hai bên. Bản sửa đổi bổ sung này sẽ được coi là một phần không tách rời của Hợp đồng.</p>
    <p>10.3. Hai bên cam kết sẽ thực hiện nghiêm chỉnh các điều khoản quy định trong Hợp đồng.</p>
    <p style="text-indent: 22px;">Hợp đồng được lập thành 03 bản, Bên A giữ 02 bản, Bên B giữ 01 bản có giá trị pháp lý như nhau kể từ ngày ký.</p>

    <div class="sign-block">
      <table class="no-border-table sign-table">
        <tr>
          <td><b>ĐẠI DIỆN BÊN A</b></td>
          <td><b>ĐẠI DIỆN BÊN B</b></td>
        </tr>
      </table>
    </div>
  </div>
</body>
</html>`;
  }

  function buildContractHTML(contractData, quote) {
    if (contractData.companyKey === "qrc") {
      return buildQrcContractHTML(contractData, quote);
    }
    return buildMnaOrMlContractHTML(contractData, quote);
  }

  // =========================================================================
  // HANDOVER (BIÊN BẢN BÀN GIAO) HTML BUILDERS
  // =========================================================================

  function computeHandoverTotals(handoverData) {
    const vatRate = Number(handoverData.vatPercent != null ? handoverData.vatPercent : 10);
    const activeItems = (handoverData.items || []).filter(
      (it) => it.selected !== false && Math.max(0, Number(it.deliverQty) || 0) > 0
    );
    let totalQty = 0;
    let subtotal = 0;
    const rows = activeItems.map((it, idx) => {
      const qty = Math.max(0, Number(it.deliverQty) || 0);
      const unitPrice = Math.max(0, Math.round(Number(it.unitPrice) || 0));
      const lineTotal = Math.round(qty * unitPrice);
      totalQty += qty;
      subtotal += lineTotal;
      return Object.assign({}, it, {
        stt: idx + 1,
        qty,
        unitPrice,
        lineTotal
      });
    });
    const vatAmount = Math.round((subtotal * vatRate) / 100);
    const grandTotal = subtotal + vatAmount;
    return {
      rows,
      totalQty,
      subtotal,
      vatRate,
      vatAmount,
      grandTotal
    };
  }

  function buildMnaOrMlHandoverHTML(data) {
    const dp = extractDateParts(data.handoverDate);
    const calc = computeHandoverTotals(data);
    const showPrice = Boolean(data.showPrice);
    const loc = String(data.signLocation || "Hà Nội").trim();
    const dateLine = `${loc}, ngày ${dp.dd} tháng ${dp.mm} năm ${dp.yyyy}`;
    const batchNote = String(data.batchLabel || "").trim();

    const receiverContact = [data.receiverPerson, data.receiverPhone]
      .map((s) => String(s || "").trim())
      .filter(Boolean)
      .join(" - ");

    const tableHtml = showPrice
      ? `
        <table class="items-table">
          <thead>
            <tr>
              <th style="width: 40px;">STT</th>
              <th>Tên hàng</th>
              <th style="width: 56px;">ĐVT</th>
              <th style="width: 58px;">SL</th>
              <th style="width: 96px;">Đơn giá</th>
              <th style="width: 112px;">Thành tiền</th>
            </tr>
          </thead>
          <tbody>
            ${calc.rows
              .map(
                (r) => `
              <tr>
                <td class="text-center">${r.stt}</td>
                <td>${escapeHtml(r.displayName)}</td>
                <td class="text-center">${escapeHtml(r.dvt)}</td>
                <td class="text-center">${tpl.fmtInt(r.qty)}</td>
                <td class="text-right">${tpl.fmtMoney(r.unitPrice)}</td>
                <td class="text-right">${tpl.fmtMoney(r.lineTotal)}</td>
              </tr>`
              )
              .join("")}
            <tr>
              <td colspan="5" class="text-right bold" style="padding-right: 12px;">Tổng &nbsp;&nbsp;&nbsp;:</td>
              <td class="text-right bold">${tpl.fmtMoney(calc.subtotal)}</td>
            </tr>
            <tr>
              <td colspan="5" class="text-right bold" style="padding-right: 12px;">VAT (${calc.vatRate}%) &nbsp;&nbsp;&nbsp;:</td>
              <td class="text-right bold">${tpl.fmtMoney(calc.vatAmount)}</td>
            </tr>
            <tr>
              <td colspan="5" class="text-right bold" style="padding-right: 12px;">Tổng cộng &nbsp;&nbsp;&nbsp;:</td>
              <td class="text-right bold">${tpl.fmtMoney(calc.grandTotal)}</td>
            </tr>
          </tbody>
        </table>`
      : `
        <table class="items-table">
          <thead>
            <tr>
              <th style="width: 46px;">STT</th>
              <th>Tên hàng</th>
              <th style="width: 72px;">ĐVT</th>
              <th style="width: 82px;">SL</th>
            </tr>
          </thead>
          <tbody>
            ${calc.rows
              .map(
                (r) => `
              <tr>
                <td class="text-center">${r.stt}</td>
                <td>${escapeHtml(r.displayName)}</td>
                <td class="text-center">${escapeHtml(r.dvt)}</td>
                <td class="text-center bold">${tpl.fmtInt(r.qty)}</td>
              </tr>`
              )
              .join("")}
            <tr>
              <td colspan="3" class="text-right bold" style="padding-right: 12px;">Tổng số lượng :</td>
              <td class="text-center bold">${tpl.fmtInt(calc.totalQty)}</td>
            </tr>
          </tbody>
        </table>`;

    return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Bien ban giao nhan hang hoa</title>
  <style>${getLegalDocCommonCss()}</style>
</head>
<body>
  <div class="doc-section">
    <table class="no-border-table" style="margin-bottom: 12px;">
      <tr>
        <td style="width: 46%; text-align: center; font-weight: bold; font-size: 11pt; line-height: 1.38;">
          <div>${escapeHtml(data.sellerName)}</div>
        </td>
        <td style="width: 54%; text-align: center; line-height: 1.38;">
          <div style="font-weight: bold; font-size: 11.5pt;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
          <div style="font-weight: bold; font-size: 11.5pt;">Độc lập - Tự do - Hạnh Phúc</div>
          <div style="font-style: italic; font-size: 11.5pt; margin-top: 3px;">${escapeHtml(dateLine)}</div>
        </td>
      </tr>
    </table>

    <div style="text-align: center; margin: 16px 0 12px;">
      <div style="font-size: 15pt; font-weight: bold;">BIÊN BẢN GIAO NHẬN HÀNG HÓA</div>
      ${batchNote ? `<div style="font-size: 11.5pt; font-style: italic; margin-top: 2px;">(${escapeHtml(batchNote)})</div>` : ""}
    </div>

    <p style="margin: 3px 0;">${escapeHtml(dateLine)}</p>
    <p style="margin: 3px 0 8px;">Tại địa chỉ: ${escapeHtml(data.deliveryAddress || data.buyerAddress)}</p>

    <p style="margin: 6px 0;">Chúng tôi gồm :</p>

    <div style="margin-bottom: 10px;">
      <p><b>BÊN NHẬN HÀNG : ${escapeHtml(data.buyerName)}</b></p>
      <p>Địa chỉ: ${escapeHtml(data.buyerAddress || data.deliveryAddress)}</p>
      <p>Mã số thuế: ${escapeHtml(data.buyerMst || "")}</p>
      <p>SĐT người nhận hàng : <b>${escapeHtml(receiverContact || "................................................")}</b></p>
    </div>

    <div style="margin-bottom: 10px;">
      <p><b>BÊN GIAO HÀNG : ${escapeHtml(data.sellerName)}</b></p>
      <p>Địa chỉ: ${escapeHtml(data.sellerAddress)}</p>
      <p>Mã số thuế: ${escapeHtml(data.sellerMst)}</p>
      <p>
        <span style="display:inline-block; min-width: 290px;">Người giao hàng : ${escapeHtml(data.delivererPerson || "………………………………………")}</span>
        <span>Chức vụ: ${escapeHtml(data.delivererPosition || "………………………..")}</span>
      </p>
    </div>

    <p style="text-indent: 24px; margin: 8px 0 6px;">Hàng hóa được bàn giao cụ thể như sau:</p>

    ${tableHtml}

    <p style="margin-top: 10px;">Biên bản giao nhận hàng hóa được lập thành 02 bản, mỗi bên giữ 01 bản, có giá trị pháp lý như nhau và có hiệu lực kể từ ngày ký.</p>

    <div class="sign-block">
      <table class="no-border-table sign-table">
        <tr>
          <td><b>ĐẠI DIỆN BÊN GIAO HÀNG</b></td>
          <td><b>ĐẠI DIỆN BÊN NHẬN HÀNG</b></td>
        </tr>
      </table>
    </div>
  </div>
</body>
</html>`;
  }

  function buildQrcHandoverHTML(data) {
    const dp = extractDateParts(data.handoverDate);
    const calc = computeHandoverTotals(data);
    const showPrice = Boolean(data.showPrice);
    const batchNote = String(data.batchLabel || "").trim();

    const receiverContact = [data.receiverPerson, data.receiverPhone]
      .map((s) => String(s || "").trim())
      .filter(Boolean)
      .join(" - ");

    const delivererContact = [data.delivererPerson, data.delivererPhone]
      .map((s) => String(s || "").trim())
      .filter(Boolean)
      .join(" - ");

    const itemsTableHtml = showPrice
      ? `
        <table class="items-table" style="margin-top: 12px;">
          <thead>
            <tr>
              <th style="width: 44px;">STT</th>
              <th>Tên Sản Phẩm</th>
              <th style="width: 60px;">ĐVT</th>
              <th style="width: 62px;">SL</th>
              <th style="width: 98px;">Đơn giá</th>
              <th style="width: 112px;">Thành tiền</th>
            </tr>
          </thead>
          <tbody>
            ${calc.rows
              .map(
                (r) => `
              <tr>
                <td class="text-center">${r.stt}</td>
                <td class="text-center">${escapeHtml(r.displayName)}</td>
                <td class="text-center">${escapeHtml(r.dvt)}</td>
                <td class="text-center">${tpl.fmtInt(r.qty)}</td>
                <td class="text-right">${tpl.fmtMoney(r.unitPrice)}</td>
                <td class="text-right">${tpl.fmtMoney(r.lineTotal)}</td>
              </tr>`
              )
              .join("")}
            <tr>
              <td colspan="5" class="text-right bold" style="padding-right: 12px;">Tổng tiền :</td>
              <td class="text-right bold">${tpl.fmtMoney(calc.subtotal)}</td>
            </tr>
            <tr>
              <td colspan="5" class="text-right bold" style="padding-right: 12px;">VAT (${calc.vatRate}%) :</td>
              <td class="text-right bold">${tpl.fmtMoney(calc.vatAmount)}</td>
            </tr>
            <tr>
              <td colspan="5" class="text-right bold" style="padding-right: 12px;">Tổng thanh toán :</td>
              <td class="text-right bold">${tpl.fmtMoney(calc.grandTotal)}</td>
            </tr>
          </tbody>
        </table>`
      : `
        <table class="items-table" style="margin-top: 12px;">
          <thead>
            <tr>
              <th style="width: 54px;">STT</th>
              <th>Tên Sản Phẩm</th>
              <th style="width: 80px;">ĐVT</th>
              <th style="width: 92px;">SL</th>
            </tr>
          </thead>
          <tbody>
            ${calc.rows
              .map(
                (r) => `
              <tr>
                <td class="text-center" style="padding: 8px 6px;">${r.stt}</td>
                <td class="text-center" style="padding: 8px 10px;">${escapeHtml(r.displayName)}</td>
                <td class="text-center" style="padding: 8px 6px;">${escapeHtml(r.dvt)}</td>
                <td class="text-center" style="padding: 8px 6px;">${tpl.fmtInt(r.qty)}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>`;

    return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Bien ban ban giao hang hoa QRC</title>
  <style>${getLegalDocCommonCss()}</style>
</head>
<body>
  <div class="doc-section">
    <div style="text-align: center; margin-bottom: 14px;">
      <div style="font-weight: bold; font-size: 13pt;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
      <div style="font-weight: bold; font-size: 12.5pt;">Độc lập - Tự do - Hạnh phúc</div>
      <div style="font-weight: bold; font-size: 12pt;">..........***..........</div>
    </div>

    <div style="text-align: center; margin: 18px 0 14px;">
      <div style="font-size: 14.5pt; font-weight: bold;">BIÊN BẢN BÀN GIAO HÀNG HÓA</div>
      ${batchNote ? `<div style="font-size: 11.5pt; font-style: italic; margin-top: 2px;">(${escapeHtml(batchNote)})</div>` : ""}
    </div>

    <p class="italic" style="margin-bottom: 8px;">Hôm nay, ngày ${escapeHtml(dp.dd)} tháng ${escapeHtml(dp.mm)} năm ${escapeHtml(dp.yyyy)}. Chúng tôi gồm có:</p>

    <p class="bold" style="margin: 8px 0 4px;">BÊN A: ${escapeHtml(data.buyerName)}</p>
    <table class="items-table" style="margin: 4px 0 6px;">
      <thead>
        <tr>
          <th style="width: 48px; font-weight: normal;">STT</th>
          <th style="font-weight: normal;">Họ tên</th>
          <th style="width: 175px; font-weight: normal;">Chức vụ</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td class="text-center">1</td>
          <td class="bold">${escapeHtml(receiverContact || "................................................")}</td>
          <td class="text-center">${escapeHtml(data.receiverPosition || "Nhân viên")}</td>
        </tr>
      </tbody>
    </table>
    <p style="margin: 4px 0 10px;">Địa chỉ: ${escapeHtml(data.deliveryAddress || data.buyerAddress)}</p>
    ${data.buyerMst ? `<p style="margin: -6px 0 10px;">Mã số thuế: ${escapeHtml(data.buyerMst)}</p>` : ""}

    <p class="bold" style="margin: 10px 0 4px;">BÊN B: ${escapeHtml(data.sellerName)}</p>
    <table class="items-table" style="margin: 4px 0 6px;">
      <thead>
        <tr>
          <th style="width: 48px; font-weight: normal;">STT</th>
          <th style="font-weight: normal;">Họ tên</th>
          <th style="width: 175px; font-weight: normal;">Chức vụ</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td class="text-center">1</td>
          <td>${escapeHtml(delivererContact || "................................................")}</td>
          <td class="text-center">${escapeHtml(data.delivererPosition || "Nhân viên")}</td>
        </tr>
      </tbody>
    </table>
    <p style="margin: 4px 0 2px;">Địa chỉ: ${escapeHtml(data.sellerAddress)}</p>
    <p style="margin: 2px 0 10px;">Mã số thuế: ${escapeHtml(data.sellerMst)}</p>

    ${itemsTableHtml}

    <p style="margin-top: 10px;">Bên B đã bàn giao hàng hóa đầy đủ số hàng hoá trên cho Bên A.</p>
    <p>Chất lượng hàng hoá: Đảm bảo đúng quy cách, chất lượng, chủng loại như Bên A yêu cầu.</p>
    <p>Biên bản bàn giao hàng hóa này được lập thành 02 bản, mỗi bên giữ 01 bản, có giá trị pháp lý như nhau.</p>

    <div class="sign-block">
      <table class="no-border-table sign-table">
        <tr>
          <td><b>ĐẠI DIỆN BÊN A</b></td>
          <td><b>ĐẠI DIỆN BÊN B</b></td>
        </tr>
      </table>
    </div>
  </div>
</body>
</html>`;
  }

  function buildHandoverHTML(handoverData) {
    if (handoverData.companyKey === "qrc") {
      return buildQrcHandoverHTML(handoverData);
    }
    return buildMnaOrMlHandoverHTML(handoverData);
  }

  // =========================================================================
  // EXPORT UTILITIES: PRINT PDF, DOWNLOAD WORD (.DOC), DOWNLOAD EXCEL (.XLSX)
  // =========================================================================

  function printLegalDocumentPdf(html, baseFileName) {
    let printFrame = document.getElementById("hiddenLegalPrintFrame");
    if (!printFrame) {
      printFrame = document.createElement("iframe");
      printFrame.id = "hiddenLegalPrintFrame";
      printFrame.title = "In tài liệu A4";
      printFrame.style.cssText =
        "position:fixed;right:0;bottom:0;width:210mm;height:297mm;opacity:0;pointer-events:none;border:0;z-index:-1;";
      document.body.appendChild(printFrame);
    }

    let printed = false;
    const triggerPrint = () => {
      if (printed) return;
      printed = true;
      const prevTitle = document.title;
      document.title = baseFileName;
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
        showToast("Không mở được hộp thoại in. Bạn có thể tải bản Word (.doc) để in.", "error");
      }
    };

    printFrame.onload = () => {
      try {
        const doc = printFrame.contentDocument;
        if (doc) doc.title = baseFileName;
      } catch {
        // ignore
      }
      setTimeout(triggerPrint, 80);
    };

    printFrame.srcdoc = html;
  }

  function downloadWordDoc(html, baseFileName) {
    const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
    const styleMatch = /<style[^>]*>([\s\S]*?)<\/style>/i.exec(html);
    const bodyInner = bodyMatch ? bodyMatch[1] : html;
    const rawCss = styleMatch ? styleMatch[1] : "";

    const wordDoc = `<html xmlns:o="urn:schemas-microsoft-com:office:office"
xmlns:w="urn:schemas-microsoft-com:office:word"
xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8">
<title>${escapeHtml(baseFileName)}</title>
<!--[if gte mso 9]>
<xml>
  <w:WordDocument>
    <w:View>Print</w:View>
    <w:Zoom>100</w:Zoom>
    <w:DoNotOptimizeForBrowser/>
  </w:WordDocument>
</xml>
<![endif]-->
<style>
  @page WordSection1 {
    size: 595.3pt 841.9pt;
    margin: 45pt 45pt 45pt 56.7pt;
    mso-header-margin: 35.4pt;
    mso-footer-margin: 35.4pt;
  }
  div.WordSection1 { page: WordSection1; }
  ${rawCss}
  .page-break-before { page-break-before: always; mso-break-type: section-break; }
</style>
</head>
<body>
<div class="WordSection1">
${bodyInner}
</div>
</body>
</html>`;

    const blob = new Blob(["\ufeff", wordDoc], {
      type: "application/msword;charset=utf-8"
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${baseFileName}.doc`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  async function downloadHandoverExcel(data, baseFileName) {
    if (!window.ExcelJS) {
      showToast("Thư viện ExcelJS chưa sẵn sàng", "error");
      return;
    }
    const calc = computeHandoverTotals(data);
    if (!calc.rows.length) {
      showToast("Chưa có sản phẩm nào có SL bàn giao > 0", "error");
      return;
    }

    const dp = extractDateParts(data.handoverDate);
    const showPrice = Boolean(data.showPrice);
    const isQrc = data.companyKey === "qrc";
    const wb = new window.ExcelJS.Workbook();
    const ws = wb.addWorksheet("BB_BAN_GIAO", {
      pageSetup: {
        paperSize: 9,
        orientation: "portrait",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: { left: 0.6, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 }
      }
    });

    const fontBase = { name: "Times New Roman", size: 12 };
    const fontBold = { name: "Times New Roman", size: 12, bold: true };
    const fontTitle = { name: "Times New Roman", size: 15, bold: true };
    const thinBorder = {
      top: { style: "thin" },
      left: { style: "thin" },
      bottom: { style: "thin" },
      right: { style: "thin" }
    };

    if (showPrice) {
      ws.columns = [
        { width: 7 },
        { width: 42 },
        { width: 10 },
        { width: 10 },
        { width: 15 },
        { width: 18 }
      ];
    } else {
      ws.columns = [
        { width: 8 },
        { width: 54 },
        { width: 12 },
        { width: 14 }
      ];
    }
    const lastCol = showPrice ? 6 : 4;
    const lastColLet = showPrice ? "F" : "D";
    const loc = String(data.signLocation || "Hà Nội").trim();
    const dateLine = `${loc}, ngày ${dp.dd} tháng ${dp.mm} năm ${dp.yyyy}`;
    const receiverContact = [data.receiverPerson, data.receiverPhone].filter(Boolean).join(" - ");
    const delivererContact = [data.delivererPerson, data.delivererPhone].filter(Boolean).join(" - ");

    let rowIdx = 1;
    if (isQrc) {
      ws.mergeCells(`A${rowIdx}:${lastColLet}${rowIdx}`);
      ws.getCell(`A${rowIdx}`).value = "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM";
      ws.getCell(`A${rowIdx}`).font = fontBold;
      ws.getCell(`A${rowIdx}`).alignment = { horizontal: "center" };
      rowIdx++;

      ws.mergeCells(`A${rowIdx}:${lastColLet}${rowIdx}`);
      ws.getCell(`A${rowIdx}`).value = "Độc lập - Tự do - Hạnh phúc";
      ws.getCell(`A${rowIdx}`).font = fontBold;
      ws.getCell(`A${rowIdx}`).alignment = { horizontal: "center" };
      rowIdx++;

      ws.mergeCells(`A${rowIdx}:${lastColLet}${rowIdx}`);
      ws.getCell(`A${rowIdx}`).value = "..........***..........";
      ws.getCell(`A${rowIdx}`).font = fontBold;
      ws.getCell(`A${rowIdx}`).alignment = { horizontal: "center" };
      rowIdx += 2;
    } else {
      const splitLeftEnd = showPrice ? "B" : "B";
      const splitRightStart = "C";
      ws.mergeCells(`A${rowIdx}:${splitLeftEnd}${rowIdx + 1}`);
      ws.getCell(`A${rowIdx}`).value = data.sellerName;
      ws.getCell(`A${rowIdx}`).font = { name: "Times New Roman", size: 11, bold: true };
      ws.getCell(`A${rowIdx}`).alignment = { horizontal: "center", vertical: "middle", wrapText: true };

      ws.mergeCells(`${splitRightStart}${rowIdx}:${lastColLet}${rowIdx}`);
      ws.getCell(`${splitRightStart}${rowIdx}`).value = "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM";
      ws.getCell(`${splitRightStart}${rowIdx}`).font = { name: "Times New Roman", size: 11, bold: true };
      ws.getCell(`${splitRightStart}${rowIdx}`).alignment = { horizontal: "center" };
      rowIdx++;

      ws.mergeCells(`${splitRightStart}${rowIdx}:${lastColLet}${rowIdx}`);
      ws.getCell(`${splitRightStart}${rowIdx}`).value = "Độc lập - Tự do - Hạnh Phúc";
      ws.getCell(`${splitRightStart}${rowIdx}`).font = { name: "Times New Roman", size: 11, bold: true };
      ws.getCell(`${splitRightStart}${rowIdx}`).alignment = { horizontal: "center" };
      rowIdx++;

      ws.mergeCells(`${splitRightStart}${rowIdx}:${lastColLet}${rowIdx}`);
      ws.getCell(`${splitRightStart}${rowIdx}`).value = dateLine;
      ws.getCell(`${splitRightStart}${rowIdx}`).font = { name: "Times New Roman", size: 11, italic: true };
      ws.getCell(`${splitRightStart}${rowIdx}`).alignment = { horizontal: "right" };
      rowIdx += 2;
    }

    ws.mergeCells(`A${rowIdx}:${lastColLet}${rowIdx}`);
    ws.getCell(`A${rowIdx}`).value = isQrc ? "BIÊN BẢN BÀN GIAO HÀNG HÓA" : "BIÊN BẢN GIAO NHẬN HÀNG HÓA";
    ws.getCell(`A${rowIdx}`).font = fontTitle;
    ws.getCell(`A${rowIdx}`).alignment = { horizontal: "center" };
    rowIdx++;

    if (data.batchLabel) {
      ws.mergeCells(`A${rowIdx}:${lastColLet}${rowIdx}`);
      ws.getCell(`A${rowIdx}`).value = `(${data.batchLabel})`;
      ws.getCell(`A${rowIdx}`).font = { name: "Times New Roman", size: 11, italic: true };
      ws.getCell(`A${rowIdx}`).alignment = { horizontal: "center" };
      rowIdx++;
    }
    rowIdx++;

    const addFullLine = (text, font = fontBase) => {
      ws.mergeCells(`A${rowIdx}:${lastColLet}${rowIdx}`);
      const c = ws.getCell(`A${rowIdx}`);
      c.value = text;
      c.font = font;
      c.alignment = { vertical: "middle", wrapText: true };
      rowIdx++;
    };

    addFullLine(`Hôm nay, ngày ${dp.dd} tháng ${dp.mm} năm ${dp.yyyy}. Chúng tôi gồm có:`, {
      name: "Times New Roman",
      size: 12,
      italic: true
    });
    if (!isQrc) {
      addFullLine(`Tại địa chỉ: ${data.deliveryAddress || data.buyerAddress}`);
    }
    rowIdx++;

    addFullLine(`${isQrc ? "BÊN A" : "BÊN NHẬN HÀNG"} : ${data.buyerName}`, fontBold);
    addFullLine(`Địa chỉ: ${isQrc ? (data.deliveryAddress || data.buyerAddress) : (data.buyerAddress || data.deliveryAddress)}`);
    if (data.buyerMst) addFullLine(`Mã số thuế: ${data.buyerMst}`);
    addFullLine(`Người nhận hàng: ${receiverContact || "................................"} (${data.receiverPosition || "Nhân viên"})`);
    rowIdx++;

    addFullLine(`${isQrc ? "BÊN B" : "BÊN GIAO HÀNG"} : ${data.sellerName}`, fontBold);
    addFullLine(`Địa chỉ: ${data.sellerAddress}`);
    if (data.sellerMst) addFullLine(`Mã số thuế: ${data.sellerMst}`);
    addFullLine(`Người giao hàng: ${delivererContact || "................................"} (${data.delivererPosition || "Nhân viên"})`);
    rowIdx++;

    addFullLine("Hàng hóa được bàn giao cụ thể như sau:", fontBold);

    const headerRow = ws.getRow(rowIdx);
    const headers = showPrice
      ? ["STT", isQrc ? "Tên Sản Phẩm" : "Tên hàng", "ĐVT", "SL", "Đơn giá", "Thành tiền"]
      : ["STT", isQrc ? "Tên Sản Phẩm" : "Tên hàng", "ĐVT", "SL"];
    headers.forEach((h, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = h;
      cell.font = fontBold;
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = thinBorder;
    });
    headerRow.height = 24;
    rowIdx++;

    const firstDataRow = rowIdx;
    calc.rows.forEach((r) => {
      const row = ws.getRow(rowIdx);
      row.getCell(1).value = r.stt;
      row.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
      row.getCell(2).value = r.displayName;
      row.getCell(2).alignment = { horizontal: isQrc ? "center" : "left", vertical: "middle", wrapText: true };
      row.getCell(3).value = r.dvt;
      row.getCell(3).alignment = { horizontal: "center", vertical: "middle" };
      row.getCell(4).value = r.qty;
      row.getCell(4).numFmt = "#,##0";
      row.getCell(4).alignment = { horizontal: "center", vertical: "middle" };

      if (showPrice) {
        row.getCell(5).value = r.unitPrice;
        row.getCell(5).numFmt = "#,##0";
        row.getCell(5).alignment = { horizontal: "right", vertical: "middle" };

        row.getCell(6).value = { formula: `E${rowIdx}*D${rowIdx}`, result: r.lineTotal };
        row.getCell(6).numFmt = "#,##0";
        row.getCell(6).alignment = { horizontal: "right", vertical: "middle" };
      }

      for (let c = 1; c <= lastCol; c++) {
        row.getCell(c).font = fontBase;
        row.getCell(c).border = thinBorder;
      }
      row.height = 22;
      rowIdx++;
    });
    const lastDataRow = rowIdx - 1;

    if (showPrice) {
      const subRowIdx = rowIdx;
      ws.mergeCells(`A${subRowIdx}:E${subRowIdx}`);
      ws.getCell(`A${subRowIdx}`).value = "Tổng :";
      ws.getCell(`A${subRowIdx}`).alignment = { horizontal: "right", vertical: "middle" };
      ws.getCell(`F${subRowIdx}`).value = { formula: `SUM(F${firstDataRow}:F${lastDataRow})`, result: calc.subtotal };
      ws.getCell(`F${subRowIdx}`).numFmt = "#,##0";
      for (let c = 1; c <= 6; c++) {
        ws.getCell(subRowIdx, c).font = fontBold;
        ws.getCell(subRowIdx, c).border = thinBorder;
      }
      rowIdx++;

      const vatRowIdx = rowIdx;
      ws.mergeCells(`A${vatRowIdx}:E${vatRowIdx}`);
      ws.getCell(`A${vatRowIdx}`).value = `VAT (${calc.vatRate}%) :`;
      ws.getCell(`A${vatRowIdx}`).alignment = { horizontal: "right", vertical: "middle" };
      ws.getCell(`F${vatRowIdx}`).value = { formula: `ROUND(F${subRowIdx}*${calc.vatRate}%,0)`, result: calc.vatAmount };
      ws.getCell(`F${vatRowIdx}`).numFmt = "#,##0";
      for (let c = 1; c <= 6; c++) {
        ws.getCell(vatRowIdx, c).font = fontBold;
        ws.getCell(vatRowIdx, c).border = thinBorder;
      }
      rowIdx++;

      const grandRowIdx = rowIdx;
      ws.mergeCells(`A${grandRowIdx}:E${grandRowIdx}`);
      ws.getCell(`A${grandRowIdx}`).value = "Tổng cộng :";
      ws.getCell(`A${grandRowIdx}`).alignment = { horizontal: "right", vertical: "middle" };
      ws.getCell(`F${grandRowIdx}`).value = { formula: `F${subRowIdx}+F${vatRowIdx}`, result: calc.grandTotal };
      ws.getCell(`F${grandRowIdx}`).numFmt = "#,##0";
      for (let c = 1; c <= 6; c++) {
        ws.getCell(grandRowIdx, c).font = fontBold;
        ws.getCell(grandRowIdx, c).border = thinBorder;
      }
      rowIdx++;
    } else {
      ws.mergeCells(`A${rowIdx}:C${rowIdx}`);
      ws.getCell(`A${rowIdx}`).value = "Tổng số lượng :";
      ws.getCell(`A${rowIdx}`).alignment = { horizontal: "right", vertical: "middle" };
      ws.getCell(`D${rowIdx}`).value = { formula: `SUM(D${firstDataRow}:D${lastDataRow})`, result: calc.totalQty };
      ws.getCell(`D${rowIdx}`).numFmt = "#,##0";
      ws.getCell(`D${rowIdx}`).alignment = { horizontal: "center", vertical: "middle" };
      for (let c = 1; c <= 4; c++) {
        ws.getCell(rowIdx, c).font = fontBold;
        ws.getCell(rowIdx, c).border = thinBorder;
      }
      rowIdx++;
    }

    rowIdx++;
    addFullLine(
      "Biên bản giao nhận hàng hóa được lập thành 02 bản, mỗi bên giữ 01 bản, có giá trị pháp lý như nhau và có hiệu lực kể từ ngày ký."
    );
    rowIdx++;

    const leftEndCol = showPrice ? "C" : "B";
    const rightStartCol = showPrice ? "D" : "C";
    ws.mergeCells(`A${rowIdx}:${leftEndCol}${rowIdx}`);
    ws.getCell(`A${rowIdx}`).value = isQrc ? "ĐẠI DIỆN BÊN A" : "ĐẠI DIỆN BÊN GIAO HÀNG";
    ws.getCell(`A${rowIdx}`).font = fontBold;
    ws.getCell(`A${rowIdx}`).alignment = { horizontal: "center" };

    ws.mergeCells(`${rightStartCol}${rowIdx}:${lastColLet}${rowIdx}`);
    ws.getCell(`${rightStartCol}${rowIdx}`).value = isQrc ? "ĐẠI DIỆN BÊN B" : "ĐẠI DIỆN BÊN NHẬN HÀNG";
    ws.getCell(`${rightStartCol}${rowIdx}`).font = fontBold;
    ws.getCell(`${rightStartCol}${rowIdx}`).alignment = { horizontal: "center" };

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${baseFileName}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  // =========================================================================
  // MODAL STATE & INTERACTIVE CONTROLLERS
  // =========================================================================

  const modalState = {
    intakeMode: "contract",
    intakeQuote: null,
    intakeOnSaved: null,
    intakeSelectedProfile: null,
    customerSyncTimer: null,

    contractQuote: null,
    contractQuoteId: "",
    contractData: null,
    contractNoManuallyEdited: false,
    contractPreviewTimer: null,

    handoverQuote: null,
    handoverQuoteId: "",
    handoverData: null,
    editingBatchId: null,
    hoPriceManuallyToggled: false,
    hoDeliveryManuallyEdited: false,
    handoverPreviewTimer: null
  };

  function ensureAdminAccess() {
    if (window.SheetsAPI && typeof window.SheetsAPI.isAdminLoggedIn === "function") {
      if (!window.SheetsAPI.isAdminLoggedIn()) {
        showToast("Chức năng này chỉ dành cho Admin", "error");
        return false;
      }
    }
    return true;
  }

  // ---------------- CONTRACT MODAL ----------------

  function syncCustomerToSheet(record, immediate = false) {
    if (!record || !window.SheetsAPI || typeof window.SheetsAPI.saveCustomer !== "function") {
      return Promise.resolve({ synced: false });
    }
    if (immediate) {
      clearTimeout(modalState.customerSyncTimer);
      return window.SheetsAPI.saveCustomer(record);
    }
    clearTimeout(modalState.customerSyncTimer);
    return new Promise((resolve) => {
      modalState.customerSyncTimer = setTimeout(() => {
        window.SheetsAPI.saveCustomer(record).then(resolve).catch(() => resolve({ synced: false }));
      }, 1200);
    });
  }

  function buildCustomerRecordFromLegalAndQuote(legalFields, quoteObj, extraId) {
    const q = quoteObj || {};
    const lf = legalFields || {};
    const companyName = String(lf.companyName || q.tenKhachHang || "").trim();
    const quoteName = String(q.tenKhachHang || companyName || "").trim();
    return {
      id: String(extraId || lf.id || "").trim(),
      companyName,
      quoteName,
      mst: String(lf.mst || "").trim(),
      address: String(lf.address || "").trim(),
      phone: String(lf.phone || "").trim(),
      rep: String(lf.rep || "").trim(),
      position: String(lf.position || "Giám Đốc").trim() || "Giám Đốc",
      authDoc: String(lf.authDoc || "").trim(),
      bank: String(lf.bank || "").trim(),
      contactName: String(q.nguoiLienHe || "").trim(),
      contactPhone: String(q.telKh || "").trim(),
      deliveryAddress: String(q.diaChi || "").trim(),
      nvkd: String(q.tenNvkd || "").trim(),
      lastQuoteNo: String(q.soBg || "").trim(),
      updatedAt: new Date().toISOString()
    };
  }

  function populateIntakeSavedSelect() {
    const savedProfiles = listSavedCustomerProfiles();
    const wrapSel = $("wrapIntakeSavedSelect");
    const sel = $("fIntakeSavedSelect");
    if (wrapSel && sel) {
      if (savedProfiles.length > 0) {
        wrapSel.style.display = "";
        sel.innerHTML =
          `<option value="">-- Chọn công ty đã lưu (${savedProfiles.length}) hoặc nhập mới bên dưới --</option>` +
          savedProfiles
            .map((p, idx) => {
              const lbl = p.mst ? `${p.companyName} (MST: ${p.mst})` : p.companyName;
              return `<option value="${idx}">${escapeHtml(lbl)}</option>`;
            })
            .join("");
        sel.value = "";
      } else {
        wrapSel.style.display = "none";
      }
    }
  }

  function createDefaultContractData(quote, quoteId) {
    const savedDraft = loadContractDraftForQuote(quoteId);
    const companyKey = (savedDraft && savedDraft.companyKey) || resolveInitialCompanyKey(quote);
    const profile = getCompanyProfile(companyKey);
    const quoteLegal = quote && quote.customerLegal && typeof quote.customerLegal === "object" ? quote.customerLegal : {};
    const custMem = loadSavedCustomerProfile(quoteLegal.companyName || quote.tenKhachHang) || {};
    const signDate = (savedDraft && savedDraft.signDate) || isoToday();
    const isB2b = quote.quoteType === "b2b";

    const detectedPct = detectDepositPercentFromQuote(quote);
    let defaultPayMode = "split";
    let defaultPct1 = 50;
    if (detectedPct === 100) {
      defaultPayMode = "100-before";
      defaultPct1 = 100;
    } else if (detectedPct === 0) {
      defaultPayMode = "100-after";
      defaultPct1 = 100;
    } else {
      defaultPayMode = "split";
      defaultPct1 = detectedPct;
    }

    const hasPrintOrExtra =
      isB2b &&
      (quote.items || []).some(
        (it) => (Number(it.giaIn) || 0) > 0 || (Number(it.giaHop) || 0) > 0 || (Number(it.giaTui) || 0) > 0
      );

    return {
      companyKey,
      contractNo:
        (savedDraft && savedDraft.contractNo) ||
        generateContractNo(companyKey, signDate, quote.tenKhachHang || quote.nguoiLienHe),
      signDate,
      signLocation: (savedDraft && savedDraft.signLocation) || "Hà Nội",

      buyerName: (savedDraft && savedDraft.buyerName) || quoteLegal.companyName || custMem.companyName || quote.tenKhachHang || "",
      buyerAddress: (savedDraft && savedDraft.buyerAddress) || quoteLegal.address || custMem.address || "",
      buyerPhone: (savedDraft && savedDraft.buyerPhone) || quoteLegal.phone || custMem.phone || "",
      buyerMst: (savedDraft && savedDraft.buyerMst) || quoteLegal.mst || custMem.mst || "",
      buyerBank: (savedDraft && savedDraft.buyerBank) || quoteLegal.bank || custMem.bank || "",
      buyerRep: (savedDraft && savedDraft.buyerRep) || quoteLegal.rep || custMem.rep || "",
      buyerPosition: (savedDraft && savedDraft.buyerPosition) || quoteLegal.position || custMem.position || "Giám Đốc",
      buyerAuthDoc:
        savedDraft && savedDraft.buyerAuthDoc != null
          ? savedDraft.buyerAuthDoc
          : (quoteLegal.authDoc != null ? quoteLegal.authDoc : (custMem.authDoc || "")),

      sellerName: (savedDraft && savedDraft.sellerName) || profile.companyName,
      sellerAddress: (savedDraft && savedDraft.sellerAddress) || profile.address,
      sellerPhone: (savedDraft && savedDraft.sellerPhone) || profile.phone,
      sellerMst: (savedDraft && savedDraft.sellerMst) || profile.mst,
      sellerRep: (savedDraft && savedDraft.sellerRep) || profile.representative,
      sellerPosition: (savedDraft && savedDraft.sellerPosition) || profile.position,
      sellerBankAccountName: (savedDraft && savedDraft.sellerBankAccountName) || profile.bankAccountName,
      sellerBankNo: (savedDraft && savedDraft.sellerBankNo) || profile.bankAccountNo,
      sellerBankName: (savedDraft && savedDraft.sellerBankName) || profile.bankName,

      paymentMode: (savedDraft && savedDraft.paymentMode) || defaultPayMode,
      pct1: (savedDraft && savedDraft.pct1) || defaultPct1,

      deliveryTimeline:
        (savedDraft && savedDraft.deliveryTimeline) ||
        (companyKey === "qrc" ? "từ 12-15 ngày kể từ ngày nhận được thanh toán lần 1" : "10 - 15"),
      deliveryPlace:
        (savedDraft && savedDraft.deliveryPlace) ||
        quote.diaDiemGiaoHang ||
        quote.diaChi ||
        (companyKey === "qrc" ? "Nội thành Hà Nội do bên A chỉ định" : "Tại kho của bên A"),
      goodsCategoryDesc: (savedDraft && savedDraft.goodsCategoryDesc) || "sản phẩm gốm sứ",
      splitB2bFees: savedDraft && savedDraft.splitB2bFees != null ? Boolean(savedDraft.splitB2bFees) : true,
      includeLogoClause:
        savedDraft && savedDraft.includeLogoClause != null ? Boolean(savedDraft.includeLogoClause) : Boolean(hasPrintOrExtra || isB2b),
      includePaymentRequest:
        savedDraft && savedDraft.includePaymentRequest != null ? Boolean(savedDraft.includePaymentRequest) : false
    };
  }

  function applyCompanyToContractData(nextKey) {
    const d = modalState.contractData;
    const q = modalState.contractQuote;
    if (!d || !q) return;
    const prevKey = d.companyKey;
    const profile = getCompanyProfile(nextKey);
    d.companyKey = profile.key;
    d.sellerName = profile.companyName;
    d.sellerAddress = profile.address;
    d.sellerPhone = profile.phone;
    d.sellerMst = profile.mst;
    d.sellerRep = profile.representative;
    d.sellerPosition = profile.position;
    d.sellerBankAccountName = profile.bankAccountName;
    d.sellerBankNo = profile.bankAccountNo;
    d.sellerBankName = profile.bankName;

    if (!modalState.contractNoManuallyEdited || prevKey !== nextKey) {
      d.contractNo = generateContractNo(profile.key, d.signDate, d.buyerName || q.tenKhachHang);
    }
    if (profile.key === "qrc" && /^[\d\s-]+$/.test(String(d.deliveryTimeline || "").trim())) {
      d.deliveryTimeline = `từ ${d.deliveryTimeline.trim()} ngày kể từ ngày nhận được thanh toán lần 1`;
    } else if (profile.key !== "qrc" && /kể từ ngày/i.test(String(d.deliveryTimeline || ""))) {
      const m = /(\d+\s*-\s*\d+|\d+)/.exec(d.deliveryTimeline);
      d.deliveryTimeline = m ? m[1] : "10 - 15";
    }
  }

  function fillContractModalForm() {
    const d = modalState.contractData;
    const q = modalState.contractQuote;
    if (!d || !q) return;

    document.querySelectorAll("#contractCompanySwitch [data-doc-company]").forEach((btn) => {
      const active = btn.dataset.docCompany === d.companyKey;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-checked", active ? "true" : "false");
    });

    const profile = getCompanyProfile(d.companyKey);
    const bankPresetSel = $("fContractBankPreset");
    if (bankPresetSel) {
      const accounts = Array.isArray(profile.bankAccounts) ? profile.bankAccounts : [];
      bankPresetSel.innerHTML = accounts
        .map((acc, idx) => `<option value="${idx}">${escapeHtml(acc.label)}</option>`)
        .join("");
      const matchedIdx = accounts.findIndex((a) => a.accountNo === d.sellerBankNo);
      if (matchedIdx >= 0) bankPresetSel.value = String(matchedIdx);
      bankPresetSel.parentElement.style.display = accounts.length > 1 ? "" : "none";
    }

    $("fContractNo").value = d.contractNo || "";
    $("fContractDate").value = d.signDate || "";
    $("fContractLocation").value = d.signLocation || "";

    $("fContractBuyerName").value = d.buyerName || "";
    $("fContractBuyerMst").value = d.buyerMst || "";
    if ($("fContractBuyerPhone")) $("fContractBuyerPhone").value = d.buyerPhone || "";
    $("fContractBuyerAddress").value = d.buyerAddress || "";
    $("fContractBuyerRep").value = d.buyerRep || "";
    $("fContractBuyerPos").value = d.buyerPosition || "";
    if ($("fContractBuyerAuthDoc")) $("fContractBuyerAuthDoc").value = d.buyerAuthDoc || "";
    $("fContractBuyerBank").value = d.buyerBank || "";

    $("fContractSellerName").value = d.sellerName || "";
    $("fContractSellerMst").value = d.sellerMst || "";
    $("fContractSellerAddress").value = d.sellerAddress || "";
    $("fContractSellerPhone").value = d.sellerPhone || "";
    $("fContractSellerRep").value = d.sellerRep || "";
    $("fContractSellerPos").value = d.sellerPosition || "";
    $("fContractSellerBankNameHolder").value = d.sellerBankAccountName || "";
    $("fContractSellerBankNo").value = d.sellerBankNo || "";
    $("fContractSellerBankBranch").value = d.sellerBankName || "";

    $("fContractPayMode").value = d.paymentMode || "split";
    $("fContractPct1").value = d.pct1 != null ? d.pct1 : 50;
    $("wrapContractPct1").style.display = d.paymentMode === "split" ? "" : "none";

    $("fContractDeliveryTime").value = d.deliveryTimeline || "";
    $("fContractDeliveryPlace").value = d.deliveryPlace || "";
    $("fContractGoodsDesc").value = d.goodsCategoryDesc || "";

    const isQrc = d.companyKey === "qrc";
    const isB2b = q.quoteType === "b2b";
    $("wrapContractGoodsDesc").style.display = isQrc ? "" : "none";
    $("wrapContractLogoClause").style.display = isQrc ? "" : "none";
    $("wrapContractPaymentReq").style.display = !isQrc ? "" : "none";
    $("wrapContractSplitB2b").style.display = isB2b ? "" : "none";

    $("fContractSplitB2b").checked = Boolean(d.splitB2bFees);
    $("fContractLogoClause").checked = Boolean(d.includeLogoClause);
    $("fContractPaymentReq").checked = Boolean(d.includePaymentRequest);

    const timeHint = $("lblContractDeliveryTime");
    if (timeHint) {
      timeHint.textContent = isQrc
        ? "Tiến độ giao hàng (Điều 5.1)"
        : "Số ngày giao hàng sau ký HĐ (Điều I.3)";
    }
  }

  function readContractModalForm() {
    const d = modalState.contractData;
    if (!d) return;
    d.contractNo = $("fContractNo").value.trim();
    d.signDate = $("fContractDate").value;
    d.signLocation = $("fContractLocation").value.trim();

    d.buyerName = $("fContractBuyerName").value.trim();
    d.buyerMst = $("fContractBuyerMst").value.trim();
    if ($("fContractBuyerPhone")) d.buyerPhone = $("fContractBuyerPhone").value.trim();
    d.buyerAddress = $("fContractBuyerAddress").value.trim();
    d.buyerRep = $("fContractBuyerRep").value.trim();
    d.buyerPosition = $("fContractBuyerPos").value.trim();
    if ($("fContractBuyerAuthDoc")) d.buyerAuthDoc = $("fContractBuyerAuthDoc").value.trim();
    d.buyerBank = $("fContractBuyerBank").value.trim();

    d.sellerName = $("fContractSellerName").value.trim();
    d.sellerMst = $("fContractSellerMst").value.trim();
    d.sellerAddress = $("fContractSellerAddress").value.trim();
    d.sellerPhone = $("fContractSellerPhone").value.trim();
    d.sellerRep = $("fContractSellerRep").value.trim();
    d.sellerPosition = $("fContractSellerPos").value.trim();
    d.sellerBankAccountName = $("fContractSellerBankNameHolder").value.trim();
    d.sellerBankNo = $("fContractSellerBankNo").value.trim();
    d.sellerBankName = $("fContractSellerBankBranch").value.trim();

    d.paymentMode = $("fContractPayMode").value;
    d.pct1 = Math.min(99, Math.max(1, Number($("fContractPct1").value) || 50));
    $("wrapContractPct1").style.display = d.paymentMode === "split" ? "" : "none";

    d.deliveryTimeline = $("fContractDeliveryTime").value.trim();
    d.deliveryPlace = $("fContractDeliveryPlace").value.trim();
    d.goodsCategoryDesc = $("fContractGoodsDesc").value.trim();
    d.splitB2bFees = Boolean($("fContractSplitB2b").checked);
    d.includeLogoClause = Boolean($("fContractLogoClause").checked);
    d.includePaymentRequest = Boolean($("fContractPaymentReq").checked);
  }

  function persistContractDraftAndCustomer() {
    const d = modalState.contractData;
    const q = modalState.contractQuote;
    if (!d) return;
    if (modalState.contractQuoteId) {
      saveContractDraftForQuote(modalState.contractQuoteId, d);
    }
    const profilePayload = {
      companyName: d.buyerName,
      mst: d.buyerMst,
      address: d.buyerAddress,
      phone: d.buyerPhone || "",
      bank: d.buyerBank,
      rep: d.buyerRep,
      position: d.buyerPosition,
      authDoc: d.buyerAuthDoc || ""
    };
    if (d.buyerName) {
      saveCustomerProfile(d.buyerName, profilePayload);
    }
    if (q && q.tenKhachHang && q.tenKhachHang !== d.buyerName) {
      saveCustomerProfile(q.tenKhachHang, profilePayload);
    }
    const syncRecord = buildCustomerRecordFromLegalAndQuote(profilePayload, q, (q && q.customerLegal && q.customerLegal.id) || "");
    if (syncRecord.companyName) {
      syncCustomerToSheet(syncRecord, false);
    }
  }

  function refreshContractPreview(immediate = false) {
    const run = () => {
      const d = modalState.contractData;
      const q = modalState.contractQuote;
      if (!d || !q) return;
      const html = buildContractHTML(d, q);
      const frame = $("contractPreviewFrame");
      if (frame) frame.srcdoc = html;
      const calc = computeContractLines(q, d.splitB2bFees);
      const metaEl = $("contractModalMeta");
      if (metaEl) {
        metaEl.textContent = `Báo giá gốc: ${q.soBg || "-"} • Tổng giá trị HĐ (+VAT ${calc.vatRate}%): ${tpl.fmtMoney(calc.grandTotal)} đ`;
      }
    };
    clearTimeout(modalState.contractPreviewTimer);
    if (immediate) run();
    else modalState.contractPreviewTimer = setTimeout(run, 140);
  }

  function buildContractFileName() {
    const d = modalState.contractData;
    const dp = extractDateParts(d.signDate);
    const compShort = d.companyKey === "qrc" ? "QRC" : (d.companyKey === "minhlong" ? "ML" : "MNA");
    const custSlug = buildFileSlug(d.buyerName || "KHACH_HANG", 26);
    return `${dp.dd}${dp.mm}${dp.yyyy}_HOP_DONG_${compShort}_${custSlug || "KH"}`;
  }

  function syncIntakeAuthHint() {
    const hint = $("hintIntakeAuthDoc");
    const posEl = $("fIntakePos");
    const authEl = $("fIntakeAuthDoc");
    if (!hint || !posEl) return;
    const needHint = isNonDirectorPosition(posEl.value) && !(authEl && authEl.value.trim());
    hint.style.display = needHint ? "inline-flex" : "none";
  }

  function openCompanyIntakeForQuote(quoteObj, onSaved) {
    const q = quoteObj || {};
    const intakeModal = $("companyIntakeModal");
    if (!intakeModal) {
      showToast("Không tìm thấy cửa sổ nhập thông tin khách hàng", "error");
      return;
    }

    modalState.intakeMode = "quote";
    modalState.intakeQuote = q;
    modalState.intakeOnSaved = typeof onSaved === "function" ? onSaved : null;
    modalState.intakeSelectedProfile = null;

    const quoteLegal = q.customerLegal && typeof q.customerLegal === "object" ? q.customerLegal : {};
    const savedMem = loadSavedCustomerProfile(quoteLegal.companyName || q.tenKhachHang) || {};
    const init = {
      companyName: quoteLegal.companyName || savedMem.companyName || q.tenKhachHang || "",
      mst: quoteLegal.mst || savedMem.mst || "",
      phone: quoteLegal.phone || savedMem.phone || "",
      address: quoteLegal.address || savedMem.address || "",
      rep: quoteLegal.rep || savedMem.rep || "",
      position: quoteLegal.position || savedMem.position || "Giám Đốc",
      authDoc: quoteLegal.authDoc != null ? quoteLegal.authDoc : (savedMem.authDoc || ""),
      bank: quoteLegal.bank || savedMem.bank || ""
    };

    if ($("companyIntakeTitle")) {
      $("companyIntakeTitle").textContent = "Thông tin pháp lý làm Hợp đồng (Bên A)";
    }
    if ($("companyIntakeQuoteRef")) {
      const refParts = [
        q.soBg ? `BG ${q.soBg}` : "",
        q.nguoiLienHe ? `Liên hệ: ${q.nguoiLienHe}` : "",
        q.telKh ? `SĐT: ${q.telKh}` : ""
      ].filter(Boolean);
      $("companyIntakeQuoteRef").textContent = refParts.length
        ? `${refParts.join(" • ")} — lưu tự động vào tab KhachHang trên Google Sheet.`
        : "Nhập thông tin pháp nhân ký hợp đồng — tự động lưu vào tab KhachHang trên Google Sheet.";
    }
    if ($("btnConfirmCompanyIntake")) {
      $("btnConfirmCompanyIntake").textContent = "Lưu thông tin khách hàng";
    }

    populateIntakeSavedSelect();

    $("fIntakeCompanyName").value = init.companyName;
    $("fIntakeMst").value = init.mst;
    $("fIntakePhone").value = init.phone;
    $("fIntakeAddress").value = init.address;
    $("fIntakeRep").value = init.rep;
    $("fIntakePos").value = init.position;
    if ($("fIntakeAuthDoc")) $("fIntakeAuthDoc").value = init.authDoc;
    $("fIntakeBank").value = init.bank;
    syncIntakeAuthHint();

    const copyAddrBtn = $("btnCopyQuoteAddrToIntake");
    if (copyAddrBtn) {
      copyAddrBtn.style.display = q.diaChi ? "inline-flex" : "none";
    }

    intakeModal.classList.add("open");
    setTimeout(() => {
      if (!$("fIntakeCompanyName").value.trim()) $("fIntakeCompanyName").focus();
      else if (!$("fIntakeMst").value.trim()) $("fIntakeMst").focus();
      else if (!$("fIntakeAddress").value.trim()) $("fIntakeAddress").focus();
      else if (!$("fIntakeRep").value.trim()) $("fIntakeRep").focus();
    }, 80);
  }

  function openCompanyIntakePopup() {
    const d = modalState.contractData;
    const q = modalState.contractQuote;
    const intakeModal = $("companyIntakeModal");
    if (!d || !q || !intakeModal) {
      fillContractModalForm();
      refreshContractPreview(true);
      if ($("contractModal")) $("contractModal").classList.add("open");
      return;
    }

    modalState.intakeMode = "contract";
    modalState.intakeQuote = q;
    modalState.intakeOnSaved = null;
    modalState.intakeSelectedProfile = null;

    if ($("companyIntakeTitle")) {
      $("companyIntakeTitle").textContent = "Thông tin pháp lý Công ty khách hàng (Bên A)";
    }
    if ($("btnConfirmCompanyIntake")) {
      $("btnConfirmCompanyIntake").innerHTML = "Xác nhận &amp; Mở Hợp đồng &rarr;";
    }

    const refParts = [
      q.soBg ? `BG ${q.soBg}` : "",
      q.nguoiLienHe ? `Người liên hệ: ${q.nguoiLienHe}` : "",
      q.telKh ? `SĐT: ${q.telKh}` : "",
      q.diaChi ? `ĐC trên BG: ${q.diaChi}` : ""
    ].filter(Boolean);
    if ($("companyIntakeQuoteRef")) {
      $("companyIntakeQuoteRef").textContent = refParts.length
        ? `Thông tin liên hệ trên báo giá (${refParts.join(" • ")}) — hãy điền thông tin pháp nhân công ty bên dưới:`
        : "Điền thông tin pháp nhân Công ty Bên A (MST, Địa chỉ ĐKKD, Người đại diện ký hợp đồng):";
    }

    populateIntakeSavedSelect();

    $("fIntakeCompanyName").value = d.buyerName || "";
    $("fIntakeMst").value = d.buyerMst || "";
    $("fIntakePhone").value = d.buyerPhone || "";
    $("fIntakeAddress").value = d.buyerAddress || "";
    $("fIntakeRep").value = d.buyerRep || "";
    $("fIntakePos").value = d.buyerPosition || "Giám Đốc";
    if ($("fIntakeAuthDoc")) $("fIntakeAuthDoc").value = d.buyerAuthDoc || "";
    $("fIntakeBank").value = d.buyerBank || "";
    syncIntakeAuthHint();

    const copyAddrBtn = $("btnCopyQuoteAddrToIntake");
    if (copyAddrBtn) {
      copyAddrBtn.style.display = q.diaChi ? "inline-flex" : "none";
    }

    intakeModal.classList.add("open");
    setTimeout(() => {
      if (!$("fIntakeCompanyName").value.trim()) $("fIntakeCompanyName").focus();
      else if (!$("fIntakeMst").value.trim()) $("fIntakeMst").focus();
      else if (!$("fIntakeAddress").value.trim()) $("fIntakeAddress").focus();
      else if (!$("fIntakeRep").value.trim()) $("fIntakeRep").focus();
    }, 80);
  }

  function openContractModal(quoteRecord) {
    if (!ensureAdminAccess()) return;
    const q = JSON.parse(JSON.stringify((quoteRecord && quoteRecord.payload) || quoteRecord || {}));
    const qId = (quoteRecord && quoteRecord.id) || q.id || "";
    if (!Array.isArray(q.items) || !q.items.length) {
      showToast("Báo giá này chưa có sản phẩm để tạo hợp đồng", "error");
      return;
    }
    modalState.contractQuote = q;
    modalState.contractQuoteId = qId;
    modalState.contractNoManuallyEdited = Boolean(loadContractDraftForQuote(qId));
    modalState.contractData = createDefaultContractData(q, qId);

    openCompanyIntakePopup();
  }

  // ---------------- HANDOVER (BBBG) MODAL ----------------

  function computeDeliveredMapExcludingBatch(quoteId, excludeBatchId) {
    const batches = getHandoverBatchesForQuote(quoteId);
    const map = {};
    batches.forEach((b) => {
      if (excludeBatchId && b.batchId === excludeBatchId) return;
      (b.items || []).forEach((it) => {
        if (it.selected === false) return;
        const key = String(it.rowKey);
        map[key] = (map[key] || 0) + Math.max(0, Number(it.deliverQty) || 0);
      });
    });
    return map;
  }

  function buildHandoverItemsFromQuote(quote, companyKey, deliveredMap, mode) {
    const isB2b = quote.quoteType === "b2b";
    return (quote.items || [])
      .map((it, idx) => {
        const quoteQty = Math.max(0, Number(it.sl) || 0);
        if (quoteQty <= 0) return null;
        const rowKey = `${idx}_${String(it.msp || "").trim()}`;
        const prevDelivered = Math.max(0, Number(deliveredMap[rowKey]) || 0);
        const remainingQty = Math.max(0, quoteQty - prevDelivered);
        const giaBan = Math.max(0, Math.round(Number(it.giaBan) || 0));
        const extra = isB2b
          ? Math.max(0, Math.round(Number(it.giaIn) || 0)) +
            Math.max(0, Math.round(Number(it.giaHop) || 0)) +
            Math.max(0, Math.round(Number(it.giaTui) || 0))
          : 0;
        const unitPrice = giaBan + extra;
        const defaultDeliver = mode === "remaining" ? remainingQty : quoteQty;

        return {
          rowKey,
          msp: String(it.msp || ""),
          displayName: composeHandoverItemName(it, companyKey, isB2b),
          rawItem: JSON.parse(JSON.stringify(it)),
          dvt: String(it.dvt || "Cái"),
          quoteQty,
          prevDelivered,
          remainingQty,
          deliverQty: defaultDeliver,
          unitPrice,
          selected: defaultDeliver > 0
        };
      })
      .filter(Boolean);
  }

  function createFreshHandoverData(quote, quoteId, deliveryModeOverride) {
    const existingBatches = getHandoverBatchesForQuote(quoteId);
    const hasSavedBatches = existingBatches.length > 0;
    const savedContract = loadContractDraftForQuote(quoteId);
    const companyKey = (savedContract && savedContract.companyKey) || resolveInitialCompanyKey(quote);
    const profile = getCompanyProfile(companyKey);
    const custMem = loadSavedCustomerProfile(quote.tenKhachHang) || {};

    const deliveryMode = deliveryModeOverride || (hasSavedBatches ? "batch" : "full");
    const deliveredMap = computeDeliveredMapExcludingBatch(quoteId, null);
    const qtyFillMode = deliveryMode === "batch" && hasSavedBatches ? "remaining" : "full";
    const items = buildHandoverItemsFromQuote(quote, companyKey, deliveredMap, qtyFillMode);

    const nextBatchNum = existingBatches.length + 1;
    const batchLabel = deliveryMode === "batch" ? `Giao hàng đợt ${nextBatchNum}` : "";

    const resolvedCompanyAddr = (savedContract && savedContract.buyerAddress) || custMem.address || quote.diaChi || "";

    return {
      companyKey,
      deliveryMode,
      batchLabel,
      handoverDate: isoToday(),
      signLocation: "Hà Nội",
      showPrice: Boolean(profile.defaultHandoverShowPrice),
      vatPercent: Number(quote.vatPercent != null ? quote.vatPercent : 10),

      buyerName: (savedContract && savedContract.buyerName) || custMem.companyName || quote.tenKhachHang || "",
      buyerAddress: resolvedCompanyAddr,
      deliveryAddress: resolvedCompanyAddr,
      buyerMst: (savedContract && savedContract.buyerMst) || custMem.mst || "",
      receiverPerson: quote.nguoiLienHe || "",
      receiverPhone: quote.telKh || "",
      receiverPosition: "Nhân viên",

      sellerName: profile.companyName,
      sellerAddress: profile.handoverAddress || profile.address,
      sellerMst: profile.mst,
      delivererPerson: quote.tenNvkd || "",
      delivererPhone: quote.telNvkd || "",
      delivererPosition: "Nhân viên",

      items
    };
  }

  function loadSavedBatchIntoHandoverState(batch) {
    const q = modalState.handoverQuote;
    const qId = modalState.handoverQuoteId;
    if (!q || !batch) return;

    modalState.editingBatchId = batch.batchId;
    const deliveredMap = computeDeliveredMapExcludingBatch(qId, batch.batchId);
    const baseItems = buildHandoverItemsFromQuote(q, batch.companyKey || "maingocanh", deliveredMap, "full");

    const savedItemMap = new Map();
    (batch.items || []).forEach((it) => savedItemMap.set(String(it.rowKey), it));

    baseItems.forEach((row) => {
      const saved = savedItemMap.get(String(row.rowKey));
      if (saved) {
        row.deliverQty = Math.max(0, Number(saved.deliverQty) || 0);
        row.selected = saved.selected !== false && row.deliverQty > 0;
        if (saved.displayName) row.displayName = saved.displayName;
        if (saved.unitPrice != null) row.unitPrice = Number(saved.unitPrice) || 0;
      } else {
        row.deliverQty = 0;
        row.selected = false;
      }
    });

    modalState.handoverData = Object.assign({}, batch, {
      items: baseItems
    });
    modalState.hoDeliveryManuallyEdited = Boolean(
      batch.deliveryAddress && batch.buyerAddress && batch.deliveryAddress !== batch.buyerAddress
    );
  }

  function applyCompanyToHandoverData(nextKey) {
    const d = modalState.handoverData;
    const q = modalState.handoverQuote;
    if (!d || !q) return;
    const profile = getCompanyProfile(nextKey);
    const isB2b = q.quoteType === "b2b";
    d.companyKey = profile.key;
    d.sellerName = profile.companyName;
    d.sellerAddress = profile.handoverAddress || profile.address;
    d.sellerMst = profile.mst;
    if (!modalState.hoPriceManuallyToggled) {
      d.showPrice = Boolean(profile.defaultHandoverShowPrice);
    }

    (d.items || []).forEach((row) => {
      if (row.rawItem) {
        row.displayName = composeHandoverItemName(row.rawItem, profile.key, isB2b);
      }
    });
  }

  function renderSavedBatchesBar() {
    const wrap = $("handoverSavedBatchesBar");
    const listEl = $("handoverSavedBatchesList");
    if (!wrap || !listEl) return;

    const batches = getHandoverBatchesForQuote(modalState.handoverQuoteId);
    if (!batches.length) {
      wrap.style.display = "none";
      listEl.innerHTML = "";
      return;
    }

    wrap.style.display = "";
    listEl.innerHTML =
      batches
        .map((b, idx) => {
          const isCurr = modalState.editingBatchId === b.batchId;
          const qtySum = (b.items || []).reduce(
            (acc, it) => acc + (it.selected !== false ? Math.max(0, Number(it.deliverQty) || 0) : 0),
            0
          );
          const label = b.batchLabel || `Đợt ${idx + 1}`;
          return `
            <div class="batch-chip${isCurr ? " active" : ""}" data-batch-id="${escapeHtml(b.batchId)}">
              <button type="button" class="batch-chip-main" data-batch-act="open" title="Mở xem / sửa / in lại đợt bàn giao này">
                <b>${escapeHtml(label)}</b>
                <span>${escapeHtml(tpl.formatDmy(b.handoverDate))} • ${tpl.fmtInt(qtySum)} SP</span>
              </button>
              <button type="button" class="batch-chip-del" data-batch-act="delete" title="Xóa đợt lưu này" aria-label="Xóa đợt">&times;</button>
            </div>`;
        })
        .join("") +
      `<button type="button" id="btnNewNextBatch" class="btn btn-secondary btn-sm">+ Tạo đợt giao tiếp theo</button>`;
  }

  function buildRowQtyStatusHtml(it) {
    const isChecked = it.selected !== false && it.deliverQty > 0;
    const totalAfterThis = it.prevDelivered + (it.selected !== false ? it.deliverQty : 0);
    if (!isChecked || it.deliverQty === 0) {
      return `<span class="ho-qty-tag muted">Chưa giao đợt này</span>`;
    }
    if (totalAfterThis > it.quoteQty) {
      return `<span class="ho-qty-tag warn">Vượt +${tpl.fmtInt(totalAfterThis - it.quoteQty)}</span>`;
    }
    if (totalAfterThis === it.quoteQty) {
      return `<span class="ho-qty-tag ok">Đủ SL</span>`;
    }
    return `<span class="ho-qty-tag partial">Còn thiếu ${tpl.fmtInt(it.quoteQty - totalAfterThis)}</span>`;
  }

  function renderHandoverItemsTable() {
    const d = modalState.handoverData;
    const tbody = $("handoverItemsTbody");
    if (!d || !tbody) return;

    const allChecked = d.items.length > 0 && d.items.every((it) => it.selected !== false && it.deliverQty > 0);
    const chkAll = $("chkHandoverAll");
    if (chkAll) chkAll.checked = allChecked;

    const isBatchMode = d.deliveryMode === "batch";

    tbody.innerHTML = d.items
      .map((it, idx) => {
        const isChecked = it.selected !== false && it.deliverQty > 0;
        const statusBadge = buildRowQtyStatusHtml(it);

        return `
          <tr data-ho-idx="${idx}" class="${isChecked ? "" : "ho-row-muted"}">
            <td class="text-center">
              <input type="checkbox" class="ho-row-check" data-ho-field="selected" ${isChecked ? "checked" : ""} aria-label="Chọn dòng ${idx + 1}">
            </td>
            <td class="text-center">${idx + 1}</td>
            <td class="ho-code">${escapeHtml(it.msp || "-")}</td>
            <td>
              <input type="text" class="cell-input" data-ho-field="displayName" value="${escapeHtml(it.displayName)}">
            </td>
            <td class="text-center">${escapeHtml(it.dvt)}</td>
            <td class="text-right tabular">${tpl.fmtInt(it.quoteQty)}</td>
            <td class="text-right tabular">${tpl.fmtInt(it.prevDelivered)}</td>
            <td class="text-right tabular"><b>${tpl.fmtInt(it.remainingQty)}</b></td>
            <td>
              <div class="ho-qty-input-wrap">
                <input type="number" class="cell-input center ho-qty-input" data-ho-field="deliverQty" min="0" step="1" value="${it.deliverQty}" ${!isBatchMode ? "readonly title='Chuyển sang Giao từng đợt để sửa lẻ từng dòng'" : ""}>
                <span class="ho-status-slot">${statusBadge}</span>
              </div>
            </td>
          </tr>`;
      })
      .join("");

    updateHandoverStatsSummary();
  }

  function updateHandoverStatsSummary() {
    const d = modalState.handoverData;
    if (!d) return;
    const calc = computeHandoverTotals(d);
    const totalQuoteQty = d.items.reduce((acc, it) => acc + it.quoteQty, 0);
    const sumEl = $("handoverQtySummary");
    if (sumEl) {
      const pricePart = d.showPrice
        ? ` • Giá trị đợt giao (+VAT): <b>${tpl.fmtMoney(calc.grandTotal)} đ</b>`
        : "";
      sumEl.innerHTML = `Đang chọn bàn giao: <b>${calc.rows.length}/${d.items.length}</b> mặt hàng • Tổng SL đợt này: <b>${tpl.fmtInt(calc.totalQty)} / ${tpl.fmtInt(totalQuoteQty)}</b> SP${pricePart}`;
    }
  }

  function fillHandoverModalForm() {
    const d = modalState.handoverData;
    const q = modalState.handoverQuote;
    if (!d || !q) return;

    document.querySelectorAll("#handoverCompanySwitch [data-ho-company]").forEach((btn) => {
      const active = btn.dataset.hoCompany === d.companyKey;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-checked", active ? "true" : "false");
    });

    document.querySelectorAll("#handoverModeSwitch [data-ho-mode]").forEach((btn) => {
      const active = btn.dataset.hoMode === d.deliveryMode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-checked", active ? "true" : "false");
    });

    const quickTools = $("handoverBatchQuickTools");
    if (quickTools) {
      quickTools.style.display = d.deliveryMode === "batch" ? "flex" : "none";
    }

    $("fHoBatchLabel").value = d.batchLabel || "";
    $("fHoDate").value = d.handoverDate || "";
    $("fHoLocation").value = d.signLocation || "";
    if ($("fHoHidePrice")) $("fHoHidePrice").checked = !d.showPrice;

    $("fHoBuyerName").value = d.buyerName || "";
    $("fHoBuyerMst").value = d.buyerMst || "";
    if ($("fHoBuyerAddress")) $("fHoBuyerAddress").value = d.buyerAddress || "";
    $("fHoDeliveryAddress").value = d.deliveryAddress || d.buyerAddress || "";
    $("fHoReceiverPerson").value = d.receiverPerson || "";
    $("fHoReceiverPhone").value = d.receiverPhone || "";
    $("fHoReceiverPos").value = d.receiverPosition || "";

    $("fHoSellerName").value = d.sellerName || "";
    $("fHoSellerMst").value = d.sellerMst || "";
    $("fHoSellerAddress").value = d.sellerAddress || "";
    $("fHoDelivererPerson").value = d.delivererPerson || "";
    $("fHoDelivererPhone").value = d.delivererPhone || "";
    $("fHoDelivererPos").value = d.delivererPosition || "";

    const editBanner = $("handoverEditingBadge");
    if (editBanner) {
      if (modalState.editingBatchId) {
        editBanner.style.display = "inline-flex";
        editBanner.textContent = `Đang mở sửa: ${d.batchLabel || "Đợt đã lưu"}`;
      } else {
        editBanner.style.display = "none";
      }
    }

    renderSavedBatchesBar();
    renderHandoverItemsTable();
  }

  function readHandoverModalForm() {
    const d = modalState.handoverData;
    if (!d) return;
    d.batchLabel = $("fHoBatchLabel").value.trim();
    d.handoverDate = $("fHoDate").value;
    d.signLocation = $("fHoLocation").value.trim();
    if ($("fHoHidePrice")) d.showPrice = !$("fHoHidePrice").checked;

    d.buyerName = $("fHoBuyerName").value.trim();
    d.buyerMst = $("fHoBuyerMst").value.trim();
    if ($("fHoBuyerAddress")) {
      d.buyerAddress = $("fHoBuyerAddress").value.trim();
    }
    d.deliveryAddress = $("fHoDeliveryAddress").value.trim();
    d.receiverPerson = $("fHoReceiverPerson").value.trim();
    d.receiverPhone = $("fHoReceiverPhone").value.trim();
    d.receiverPosition = $("fHoReceiverPos").value.trim();

    d.sellerName = $("fHoSellerName").value.trim();
    d.sellerMst = $("fHoSellerMst").value.trim();
    d.sellerAddress = $("fHoSellerAddress").value.trim();
    d.delivererPerson = $("fHoDelivererPerson").value.trim();
    d.delivererPhone = $("fHoDelivererPhone").value.trim();
    d.delivererPosition = $("fHoDelivererPos").value.trim();
  }

  function refreshHandoverPreview(immediate = false) {
    const run = () => {
      const d = modalState.handoverData;
      const q = modalState.handoverQuote;
      if (!d || !q) return;
      updateHandoverStatsSummary();
      const html = buildHandoverHTML(d);
      const frame = $("handoverPreviewFrame");
      if (frame) frame.srcdoc = html;
      const metaEl = $("handoverModalMeta");
      if (metaEl) {
        metaEl.textContent = `Báo giá gốc: ${q.soBg || "-"} • Khách hàng: ${q.tenKhachHang || "-"}`;
      }
    };
    clearTimeout(modalState.handoverPreviewTimer);
    if (immediate) run();
    else modalState.handoverPreviewTimer = setTimeout(run, 140);
  }

  function buildHandoverFileName() {
    const d = modalState.handoverData;
    const dp = extractDateParts(d.handoverDate);
    const compShort = d.companyKey === "qrc" ? "QRC" : (d.companyKey === "minhlong" ? "ML" : "MNA");
    const batchSlug = d.batchLabel ? `_${buildFileSlug(d.batchLabel, 14)}` : "";
    const custSlug = buildFileSlug(d.buyerName || "KHACH_HANG", 24);
    return `${dp.dd}${dp.mm}${dp.yyyy}_BBBG${batchSlug}_${compShort}_${custSlug || "KH"}`;
  }

  function saveCurrentHandoverBatch(silent = false) {
    readHandoverModalForm();
    const d = modalState.handoverData;
    const qId = modalState.handoverQuoteId;
    if (!d || !qId) return false;

    const calc = computeHandoverTotals(d);
    if (!calc.rows.length) {
      if (!silent) showToast("Vui lòng chọn ít nhất 1 sản phẩm có SL bàn giao > 0", "error");
      return false;
    }

    if (d.buyerName && d.buyerMst) {
      saveCustomerProfile(d.buyerName, { mst: d.buyerMst });
    }

    const batches = getHandoverBatchesForQuote(qId);
    const batchId = modalState.editingBatchId || `hb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const defaultLabel = d.batchLabel || (d.deliveryMode === "full" ? "Giao cả đơn" : `Giao hàng đợt ${batches.length + 1}`);

    const record = Object.assign({}, JSON.parse(JSON.stringify(d)), {
      batchId,
      batchLabel: defaultLabel,
      savedAt: new Date().toISOString()
    });
    record.items.forEach((it) => {
      delete it.rawItem;
    });

    const existingIdx = batches.findIndex((b) => b.batchId === batchId);
    if (existingIdx >= 0) {
      batches[existingIdx] = record;
    } else {
      batches.push(record);
    }

    saveHandoverBatchesForQuote(qId, batches);
    modalState.editingBatchId = batchId;
    d.batchLabel = defaultLabel;
    $("fHoBatchLabel").value = defaultLabel;
    renderSavedBatchesBar();

    const editBanner = $("handoverEditingBadge");
    if (editBanner) {
      editBanner.style.display = "inline-flex";
      editBanner.textContent = `Đang mở sửa: ${defaultLabel}`;
    }

    if (typeof window.onHandoverBatchesUpdated === "function") {
      window.onHandoverBatchesUpdated();
    }
    if (!silent) {
      showToast(`Đã lưu "${defaultLabel}" (${tpl.fmtInt(calc.totalQty)} SP) cho báo giá này`, "success");
    }
    return true;
  }

  function openHandoverModal(quoteRecord) {
    if (!ensureAdminAccess()) return;
    const q = JSON.parse(JSON.stringify((quoteRecord && quoteRecord.payload) || quoteRecord || {}));
    const qId = (quoteRecord && quoteRecord.id) || q.id || "";
    if (!Array.isArray(q.items) || !q.items.length) {
      showToast("Báo giá này chưa có sản phẩm để tạo biên bản bàn giao", "error");
      return;
    }
    modalState.handoverQuote = q;
    modalState.handoverQuoteId = qId;
    modalState.editingBatchId = null;
    modalState.hoPriceManuallyToggled = false;
    modalState.hoDeliveryManuallyEdited = false;
    modalState.handoverData = createFreshHandoverData(q, qId);

    fillHandoverModalForm();
    refreshHandoverPreview(true);
    $("handoverModal").classList.add("open");
  }

  // =========================================================================
  // EVENT BINDING FOR BOTH MODALS
  // =========================================================================

  function bindContractAndHandoverEvents() {
    const intakeModal = $("companyIntakeModal");
    if (intakeModal) {
      intakeModal.addEventListener("click", (e) => {
        if (e.target === intakeModal) intakeModal.classList.remove("open");
      });

      const savedSel = $("fIntakeSavedSelect");
      if (savedSel) {
        savedSel.addEventListener("change", () => {
          const profiles = listSavedCustomerProfiles();
          const chosen = profiles[Number(savedSel.value)];
          modalState.intakeSelectedProfile = chosen || null;
          if (!chosen) return;
          $("fIntakeCompanyName").value = chosen.companyName || "";
          $("fIntakeMst").value = chosen.mst || "";
          $("fIntakePhone").value = chosen.phone || "";
          $("fIntakeAddress").value = chosen.address || "";
          $("fIntakeRep").value = chosen.rep || "";
          $("fIntakePos").value = chosen.position || "Giám Đốc";
          if ($("fIntakeAuthDoc")) $("fIntakeAuthDoc").value = chosen.authDoc || "";
          $("fIntakeBank").value = chosen.bank || "";
          syncIntakeAuthHint();
        });
      }

      if ($("fIntakePos")) {
        $("fIntakePos").addEventListener("input", syncIntakeAuthHint);
      }
      if ($("fIntakeAuthDoc")) {
        $("fIntakeAuthDoc").addEventListener("input", syncIntakeAuthHint);
      }

      const copyAddrBtn = $("btnCopyQuoteAddrToIntake");
      if (copyAddrBtn) {
        copyAddrBtn.addEventListener("click", () => {
          const q = modalState.intakeMode === "quote" ? modalState.intakeQuote : modalState.contractQuote;
          if (q && q.diaChi) {
            $("fIntakeAddress").value = q.diaChi;
            $("fIntakeAddress").focus();
          }
        });
      }

      const reopenBtn = $("btnReopenCompanyIntake");
      if (reopenBtn) {
        reopenBtn.addEventListener("click", () => {
          readContractModalForm();
          if ($("contractModal")) $("contractModal").classList.remove("open");
          openCompanyIntakePopup();
        });
      }

      $("companyIntakeForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const nextName = $("fIntakeCompanyName").value.trim();
        if (!nextName) {
          showToast("Vui lòng nhập Tên công ty / pháp nhân Bên A", "error");
          $("fIntakeCompanyName").focus();
          return;
        }

        const legalFields = {
          companyName: nextName,
          mst: $("fIntakeMst").value.trim(),
          phone: $("fIntakePhone").value.trim(),
          address: $("fIntakeAddress").value.trim(),
          rep: $("fIntakeRep").value.trim(),
          position: $("fIntakePos").value.trim() || "Giám Đốc",
          authDoc: $("fIntakeAuthDoc") ? $("fIntakeAuthDoc").value.trim() : "",
          bank: $("fIntakeBank").value.trim()
        };

        if (modalState.intakeMode === "quote") {
          const q = modalState.intakeQuote || {};
          const picked = modalState.intakeSelectedProfile;
          const prevId = (picked && picked.id) || (q.customerLegal && q.customerLegal.id) || "";
          const customerRecord = buildCustomerRecordFromLegalAndQuote(legalFields, q, prevId);
          saveCustomerProfile(customerRecord.companyName, customerRecord);
          if (q.tenKhachHang && q.tenKhachHang !== customerRecord.companyName) {
            saveCustomerProfile(q.tenKhachHang, customerRecord);
          }

          const submitBtn = $("btnConfirmCompanyIntake");
          const prevText = submitBtn ? submitBtn.textContent : "";
          if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = "Đang lưu...";
          }
          let syncRes = { synced: false };
          try {
            syncRes = await syncCustomerToSheet(customerRecord, true);
          } finally {
            if (submitBtn) {
              submitBtn.disabled = false;
              submitBtn.textContent = prevText || "Lưu thông tin khách hàng";
            }
          }

          const finalRec = (syncRes && syncRes.customer) || customerRecord;
          if (modalState.intakeOnSaved) {
            modalState.intakeOnSaved(finalRec, picked);
          }
          intakeModal.classList.remove("open");
          if (syncRes && syncRes.synced) {
            showToast("Đã lưu thông tin khách hàng vào Google Sheet (tab KhachHang)", "success");
          } else {
            showToast("Đã lưu trên máy (chưa đồng bộ tab KhachHang — hãy cập nhật phiên bản Apps Script)", "success");
          }
          return;
        }

        const d = modalState.contractData;
        if (!d) return;
        d.buyerName = legalFields.companyName;
        d.buyerMst = legalFields.mst;
        d.buyerPhone = legalFields.phone;
        d.buyerAddress = legalFields.address;
        d.buyerRep = legalFields.rep;
        d.buyerPosition = legalFields.position;
        d.buyerAuthDoc = legalFields.authDoc;
        d.buyerBank = legalFields.bank;

        if (!modalState.contractNoManuallyEdited) {
          d.contractNo = generateContractNo(d.companyKey, d.signDate, d.buyerName);
        }

        persistContractDraftAndCustomer();
        const contractCustRec = buildCustomerRecordFromLegalAndQuote(
          legalFields,
          modalState.contractQuote,
          (modalState.contractQuote && modalState.contractQuote.customerLegal && modalState.contractQuote.customerLegal.id) || ""
        );
        syncCustomerToSheet(contractCustRec, true);
        intakeModal.classList.remove("open");
        fillContractModalForm();
        refreshContractPreview(true);
        if ($("contractModal")) $("contractModal").classList.add("open");
      });
    }

    const contractModal = $("contractModal");
    if (contractModal) {
      $("contractCompanySwitch").addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-doc-company]");
        if (!btn || !modalState.contractData) return;
        readContractModalForm();
        applyCompanyToContractData(btn.dataset.docCompany);
        fillContractModalForm();
        persistContractDraftAndCustomer();
        refreshContractPreview(true);
      });

      const bankSel = $("fContractBankPreset");
      if (bankSel) {
        bankSel.addEventListener("change", () => {
          const d = modalState.contractData;
          if (!d) return;
          const profile = getCompanyProfile(d.companyKey);
          const acc = (profile.bankAccounts || [])[Number(bankSel.value)];
          if (!acc) return;
          $("fContractSellerBankNameHolder").value = acc.accountName || "";
          $("fContractSellerBankNo").value = acc.accountNo || "";
          $("fContractSellerBankBranch").value = acc.bankName || "";
          readContractModalForm();
          persistContractDraftAndCustomer();
          refreshContractPreview(true);
        });
      }

      document.querySelectorAll("[data-contract-pay-preset]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const preset = btn.dataset.contractPayPreset;
          if (preset === "50-50") {
            $("fContractPayMode").value = "split";
            $("fContractPct1").value = 50;
          } else if (preset === "30-70") {
            $("fContractPayMode").value = "split";
            $("fContractPct1").value = 30;
          } else if (preset === "70-30") {
            $("fContractPayMode").value = "split";
            $("fContractPct1").value = 70;
          } else if (preset === "100-after") {
            $("fContractPayMode").value = "100-after";
          } else if (preset === "100-before") {
            $("fContractPayMode").value = "100-before";
          }
          readContractModalForm();
          persistContractDraftAndCustomer();
          refreshContractPreview(true);
        });
      });

      contractModal.addEventListener("input", (e) => {
        if (!modalState.contractData) return;
        if (e.target.id === "fContractNo") {
          modalState.contractNoManuallyEdited = true;
        }
        readContractModalForm();
        if ((e.target.id === "fContractDate" || e.target.id === "fContractBuyerName") && !modalState.contractNoManuallyEdited) {
          modalState.contractData.contractNo = generateContractNo(
            modalState.contractData.companyKey,
            modalState.contractData.signDate,
            modalState.contractData.buyerName
          );
          $("fContractNo").value = modalState.contractData.contractNo;
        }
        persistContractDraftAndCustomer();
        refreshContractPreview(false);
      });

      contractModal.addEventListener("change", () => {
        if (!modalState.contractData) return;
        readContractModalForm();
        persistContractDraftAndCustomer();
        refreshContractPreview(true);
      });

      $("btnContractResetNo").addEventListener("click", () => {
        const d = modalState.contractData;
        if (!d) return;
        modalState.contractNoManuallyEdited = false;
        d.contractNo = generateContractNo(d.companyKey, d.signDate, d.buyerName);
        $("fContractNo").value = d.contractNo;
        persistContractDraftAndCustomer();
        refreshContractPreview(true);
      });

      $("btnContractPrintPdf").addEventListener("click", () => {
        readContractModalForm();
        persistContractDraftAndCustomer();
        const html = buildContractHTML(modalState.contractData, modalState.contractQuote);
        printLegalDocumentPdf(html, buildContractFileName());
      });

      $("btnContractExportWord").addEventListener("click", () => {
        readContractModalForm();
        persistContractDraftAndCustomer();
        const html = buildContractHTML(modalState.contractData, modalState.contractQuote);
        const fname = buildContractFileName();
        downloadWordDoc(html, fname);
        showToast(`Đã tải file ${fname}.doc`, "success");
      });
    }

    const handoverModal = $("handoverModal");
    if (handoverModal) {
      $("handoverCompanySwitch").addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-ho-company]");
        if (!btn || !modalState.handoverData) return;
        readHandoverModalForm();
        applyCompanyToHandoverData(btn.dataset.hoCompany);
        fillHandoverModalForm();
        refreshHandoverPreview(true);
      });

      $("handoverModeSwitch").addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-ho-mode]");
        if (!btn || !modalState.handoverData) return;
        readHandoverModalForm();
        const nextMode = btn.dataset.hoMode;
        const d = modalState.handoverData;
        d.deliveryMode = nextMode;
        if (nextMode === "full") {
          d.batchLabel = "";
          d.items.forEach((it) => {
            it.deliverQty = it.quoteQty;
            it.selected = it.quoteQty > 0;
          });
        } else if (!d.batchLabel) {
          const existingCount = getHandoverBatchesForQuote(modalState.handoverQuoteId).length;
          d.batchLabel = `Giao hàng đợt ${modalState.editingBatchId ? Math.max(1, existingCount) : existingCount + 1}`;
        }
        fillHandoverModalForm();
        refreshHandoverPreview(true);
      });

      $("btnHoFillAllQuote").addEventListener("click", () => {
        const d = modalState.handoverData;
        if (!d) return;
        d.items.forEach((it) => {
          it.deliverQty = it.quoteQty;
          it.selected = it.quoteQty > 0;
        });
        renderHandoverItemsTable();
        refreshHandoverPreview(true);
      });

      $("btnHoFillRemaining").addEventListener("click", () => {
        const d = modalState.handoverData;
        if (!d) return;
        d.items.forEach((it) => {
          it.deliverQty = it.remainingQty;
          it.selected = it.remainingQty > 0;
        });
        renderHandoverItemsTable();
        refreshHandoverPreview(true);
      });

      $("btnHoClearZero").addEventListener("click", () => {
        const d = modalState.handoverData;
        if (!d) return;
        d.items.forEach((it) => {
          it.deliverQty = 0;
          it.selected = false;
        });
        renderHandoverItemsTable();
        refreshHandoverPreview(true);
      });

      $("chkHandoverAll").addEventListener("change", (e) => {
        const d = modalState.handoverData;
        if (!d) return;
        const checked = e.target.checked;
        if (d.deliveryMode === "full" && !checked) {
          d.deliveryMode = "batch";
        }
        d.items.forEach((it) => {
          it.selected = checked;
          if (checked && it.deliverQty <= 0) {
            it.deliverQty = it.remainingQty > 0 ? it.remainingQty : it.quoteQty;
          }
        });
        fillHandoverModalForm();
        refreshHandoverPreview(true);
      });

      $("handoverItemsTbody").addEventListener("input", (e) => {
        const d = modalState.handoverData;
        if (!d) return;
        const tr = e.target.closest("tr[data-ho-idx]");
        if (!tr) return;
        const idx = Number(tr.dataset.hoIdx);
        const row = d.items[idx];
        if (!row) return;
        const field = e.target.dataset.hoField;

        if (field === "deliverQty") {
          const val = Math.max(0, Math.round(Number(e.target.value) || 0));
          row.deliverQty = val;
          row.selected = val > 0;
          const chk = tr.querySelector('[data-ho-field="selected"]');
          if (chk) chk.checked = row.selected;
          tr.classList.toggle("ho-row-muted", !row.selected);
          const statusSlot = tr.querySelector(".ho-status-slot");
          if (statusSlot) statusSlot.innerHTML = buildRowQtyStatusHtml(row);
          const chkAll = $("chkHandoverAll");
          if (chkAll) {
            chkAll.checked = d.items.length > 0 && d.items.every((it) => it.selected !== false && it.deliverQty > 0);
          }
          updateHandoverStatsSummary();
        } else if (field === "displayName") {
          row.displayName = e.target.value;
        }
        refreshHandoverPreview(false);
      });

      $("handoverItemsTbody").addEventListener("change", (e) => {
        const d = modalState.handoverData;
        if (!d) return;
        if (e.target.dataset.hoField !== "selected") return;
        const tr = e.target.closest("tr[data-ho-idx]");
        if (!tr) return;
        const idx = Number(tr.dataset.hoIdx);
        const row = d.items[idx];
        if (!row) return;

        if (d.deliveryMode === "full" && !e.target.checked) {
          d.deliveryMode = "batch";
        }
        row.selected = e.target.checked;
        if (row.selected && row.deliverQty <= 0) {
          row.deliverQty = row.remainingQty > 0 ? row.remainingQty : row.quoteQty;
        }
        fillHandoverModalForm();
        refreshHandoverPreview(true);
      });

      $("handoverSavedBatchesList").addEventListener("click", (e) => {
        const newBtn = e.target.closest("#btnNewNextBatch");
        if (newBtn) {
          modalState.editingBatchId = null;
          modalState.handoverData = createFreshHandoverData(
            modalState.handoverQuote,
            modalState.handoverQuoteId,
            "batch"
          );
          fillHandoverModalForm();
          refreshHandoverPreview(true);
          showToast("Đã tạo đợt giao tiếp theo với số lượng còn lại");
          return;
        }

        const chip = e.target.closest(".batch-chip[data-batch-id]");
        if (!chip) return;
        const batchId = chip.dataset.batchId;
        const actBtn = e.target.closest("[data-batch-act]");
        if (!actBtn) return;
        const act = actBtn.dataset.batchAct;
        const batches = getHandoverBatchesForQuote(modalState.handoverQuoteId);

        if (act === "open") {
          const found = batches.find((b) => b.batchId === batchId);
          if (found) {
            loadSavedBatchIntoHandoverState(found);
            fillHandoverModalForm();
            refreshHandoverPreview(true);
          }
        } else if (act === "delete") {
          const found = batches.find((b) => b.batchId === batchId);
          if (!found) return;
          if (!confirm(`Xóa đợt bàn giao "${found.batchLabel || "Đã lưu"}" khỏi lịch sử đợt giao?`)) return;
          const nextBatches = batches.filter((b) => b.batchId !== batchId);
          saveHandoverBatchesForQuote(modalState.handoverQuoteId, nextBatches);
          if (modalState.editingBatchId === batchId) {
            modalState.editingBatchId = null;
          }
          modalState.handoverData = createFreshHandoverData(
            modalState.handoverQuote,
            modalState.handoverQuoteId
          );
          fillHandoverModalForm();
          refreshHandoverPreview(true);
          if (typeof window.onHandoverBatchesUpdated === "function") {
            window.onHandoverBatchesUpdated();
          }
          showToast("Đã xóa đợt bàn giao");
        }
      });

      handoverModal.addEventListener("input", (e) => {
        if (!modalState.handoverData) return;
        if (e.target.closest("#handoverItemsTbody")) return;
        if (e.target.id === "fHoDeliveryAddress") {
          modalState.hoDeliveryManuallyEdited =
            $("fHoDeliveryAddress").value.trim() !== ($("fHoBuyerAddress") ? $("fHoBuyerAddress").value.trim() : "");
        } else if (e.target.id === "fHoBuyerAddress" && !modalState.hoDeliveryManuallyEdited) {
          $("fHoDeliveryAddress").value = $("fHoBuyerAddress").value;
        }
        readHandoverModalForm();
        refreshHandoverPreview(false);
      });

      handoverModal.addEventListener("change", (e) => {
        if (!modalState.handoverData) return;
        if (e.target.id === "fHoHidePrice") {
          modalState.hoPriceManuallyToggled = true;
        }
        if (e.target.closest("#handoverItemsTbody") || e.target.id === "chkHandoverAll") return;
        readHandoverModalForm();
        refreshHandoverPreview(true);
      });

      $("btnHoSaveBatch").addEventListener("click", () => {
        saveCurrentHandoverBatch(false);
      });

      $("btnHoPrintPdf").addEventListener("click", () => {
        readHandoverModalForm();
        const calc = computeHandoverTotals(modalState.handoverData);
        if (!calc.rows.length) {
          showToast("Vui lòng chọn ít nhất 1 sản phẩm có SL bàn giao > 0", "error");
          return;
        }
        if (modalState.handoverData.deliveryMode === "batch") {
          saveCurrentHandoverBatch(true);
        }
        const html = buildHandoverHTML(modalState.handoverData);
        printLegalDocumentPdf(html, buildHandoverFileName());
      });

      $("btnHoExportWord").addEventListener("click", () => {
        readHandoverModalForm();
        const calc = computeHandoverTotals(modalState.handoverData);
        if (!calc.rows.length) {
          showToast("Vui lòng chọn ít nhất 1 sản phẩm có SL bàn giao > 0", "error");
          return;
        }
        if (modalState.handoverData.deliveryMode === "batch") {
          saveCurrentHandoverBatch(true);
        }
        const html = buildHandoverHTML(modalState.handoverData);
        const fname = buildHandoverFileName();
        downloadWordDoc(html, fname);
        showToast(`Đã tải file ${fname}.doc`, "success");
      });

      $("btnHoExportExcel").addEventListener("click", async () => {
        readHandoverModalForm();
        const calc = computeHandoverTotals(modalState.handoverData);
        if (!calc.rows.length) {
          showToast("Vui lòng chọn ít nhất 1 sản phẩm có SL bàn giao > 0", "error");
          return;
        }
        if (modalState.handoverData.deliveryMode === "batch") {
          saveCurrentHandoverBatch(true);
        }
        const fname = buildHandoverFileName();
        await downloadHandoverExcel(modalState.handoverData, fname);
        showToast(`Đã tải file ${fname}.xlsx`, "success");
      });
    }
  }

  document.addEventListener("DOMContentLoaded", bindContractAndHandoverEvents);

  window.ContractHandoverManager = {
    openCompanyIntakeForQuote,
    openContractModal,
    openHandoverModal,
    getQuoteHandoverSummary,
    buildContractHTML,
    buildHandoverHTML,
    createDefaultContractData,
    createFreshHandoverData,
    applyCompanyOption: (contractData, quote, companyKey) => {
      const profile = getCompanyProfile(companyKey);
      contractData.companyKey = profile.key;
      contractData.sellerName = profile.companyName;
      contractData.sellerAddress = profile.address;
      contractData.sellerPhone = profile.phone;
      contractData.sellerMst = profile.mst;
      contractData.sellerRep = profile.representative;
      contractData.sellerPosition = profile.position;
      contractData.sellerBankAccountName = profile.bankAccountName;
      contractData.sellerBankNo = profile.bankAccountNo;
      contractData.sellerBankName = profile.bankName;
      contractData.contractNo = generateContractNo(profile.key, contractData.signDate, contractData.buyerName || (quote && quote.tenKhachHang) || "");
      return contractData;
    },
    applyHandoverCompanyOption: (hoData, companyKey) => {
      const profile = getCompanyProfile(companyKey);
      hoData.companyKey = profile.key;
      hoData.sellerName = profile.companyName;
      hoData.sellerAddress = profile.handoverAddress || profile.address;
      hoData.sellerMst = profile.mst;
      hoData.showPrice = Boolean(profile.defaultHandoverShowPrice);
      return hoData;
    },
    saveCustomerProfile,
    loadSavedCustomerProfile,
    listSavedCustomerProfiles,
    saveContractDraftForQuote,
    downloadWordDoc,
    downloadHandoverExcel,
    printLegalDocumentPdf
  };
})();
