(function () {
  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtInt(n) {
    const num = Math.round(Number(n) || 0);
    return num.toLocaleString("en-US");
  }

  function fmtMoney(n) {
    const num = Math.round(Number(n) || 0);
    return num.toLocaleString("en-US");
  }

  function fmtPercent(n) {
    const num = Number(n) || 0;
    const rounded = Number(num.toFixed(2));
    return `${rounded}%`;
  }

  function formatDmy(isoDate) {
    if (!isoDate) return "";
    const parts = String(isoDate).split("-");
    if (parts.length !== 3) return isoDate;
    return `${parts[2].padStart(2, "0")}/${parts[1].padStart(2, "0")}/${parts[0]}`;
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

  function getImageUrl(msp, template) {
    const tpl = template || window.APP_CONFIG.IMAGE_URL_TEMPLATE;
    return tpl.replace(/\{MSP\}/gi, encodeURIComponent(String(msp || "").trim()));
  }

  function estimateNumTextPx(str, fontPt, isBold = false) {
    const s = String(str == null ? "" : str);
    const charFactor = isBold ? 0.9 : 0.83;
    let px = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === "," || ch === "." || ch === "-" || ch === " ") {
        px += fontPt * 0.42;
      } else {
        px += fontPt * charFactor;
      }
    }
    return px;
  }

  function calcAdaptiveNumColPx(strings, fontPt, minPx, padPx, isBold = false) {
    let maxTextPx = 0;
    for (let i = 0; i < strings.length; i++) {
      const w = estimateNumTextPx(strings[i], fontPt, isBold);
      if (w > maxTextPx) maxTextPx = w;
    }
    return Math.max(minPx, Math.ceil(maxTextPx + padPx));
  }

  const BO_PRETTY_MAP = {
    CAME: "Camellia",
    CAMELLIA: "Camellia",
    "MAUDON IFP": "Mẫu Đơn",
    MAUDON: "Mẫu Đơn",
    JAS: "Jasmine",
    JASMINE: "Jasmine",
    ANNA: "Anna",
    DAISY: "Daisy",
    TULIP: "Tulip",
    LOTUS: "Sen",
    SEN: "Sen",
    HCUNG: "Hoàng Cung",
    "HEALTHY COOK": "Dưỡng Sinh",
    BINHHOA: "",
    "MISC-ASSORTMENT": "",
    MISC: ""
  };

  const HOAVAN_PRETTY_MAP = {
    VCV: "Chỉ vàng",
    CBK: "Chỉ bạch kim",
    VCBK: "Chỉ bạch kim",
    TRG: "Trắng"
  };

  function composeB2bProductName(item) {
    if (!item) return "";
    const explicit = String(item.tenB2b || "").trim();
    if (explicit) return explicit;

    const ten = String(item.ten || "").trim();
    const rawBo = String(item.bo || "").trim();
    const rawHv = String(item.hoaVan || "").trim();

    const boUpper = rawBo.toUpperCase();
    const prettyBo = Object.prototype.hasOwnProperty.call(BO_PRETTY_MAP, boUpper)
      ? BO_PRETTY_MAP[boUpper]
      : rawBo;

    const hvUpper = rawHv.toUpperCase();
    const prettyHv = Object.prototype.hasOwnProperty.call(HOAVAN_PRETTY_MAP, hvUpper)
      ? HOAVAN_PRETTY_MAP[hvUpper]
      : rawHv;

    const parts = [];
    if (ten) parts.push(ten);
    if (prettyBo && !ten.toLowerCase().includes(prettyBo.toLowerCase())) {
      parts.push(prettyBo);
    }
    if (prettyHv && !ten.toLowerCase().includes(prettyHv.toLowerCase())) {
      parts.push(prettyHv);
    }
    return parts.join(" - ");
  }

  function sanitizeNotesForHiddenVat(text) {
    if (!text) return "";
    return String(text)
      .split(/\r?\n/)
      .map((line) => {
        const trimmed = line.trim();
        if (/^[-•*]?\s*Giá trên đã bao gồm VAT\s*\(\d+(?:[.,]\d+)?%\)\.?\s*$/i.test(trimmed)) {
          return "";
        }
        return line
          .replace(/\s*(?:&|và|\+)\s*(?:thuế\s*)?VAT\s*\(\d+(?:[.,]\d+)?%\)/gi, "")
          .replace(/\s*\((?:đã\s*)?bao gồm VAT[^)]*\)/gi, "");
      })
      .map((l) => l.trim())
      .filter(Boolean)
      .join("\n");
  }

  function computeTotals(items, vatPercent, quoteOrOpts) {
    const opts = quoteOrOpts && typeof quoteOrOpts === "object" ? quoteOrOpts : {};
    const isB2b = opts.quoteType === "b2b";
    const hideVat = Boolean(opts.hideVat);
    const vatRate = Number(vatPercent != null ? vatPercent : 10);
    const vatFactor = 1 + vatRate / 100;

    let totalQty = 0;
    let itemsSubtotal = 0;
    let itemsDisplaySubtotal = 0;

    const rows = (items || []).map((item, idx) => {
      const sl = Math.max(0, Number(item.sl) || 0);
      const giaLe = Math.max(0, Number(item.giaLe) || 0);
      const giaLeCoVat = Math.round(giaLe * vatFactor);
      const giaBan = Math.max(0, Number(item.giaBan) || 0);
      const hasCk = item.ck != null && item.ck !== "" && !Number.isNaN(Number(item.ck));
      const ck = hasCk
        ? Number(item.ck)
        : (giaLe > 0 ? Number(((1 - giaBan / giaLe) * 100).toFixed(2)) : 0);

      const isFormulaDerivedGiaBan = giaLe > 0 && giaBan === Math.round(giaLe * (1 - ck / 100));
      const giaBanCoVat = isFormulaDerivedGiaBan
        ? Math.round(giaLeCoVat * (1 - ck / 100))
        : Math.round(giaBan * vatFactor);

      const giaIn = isB2b ? Math.max(0, Math.round(Number(item.giaIn) || 0)) : 0;
      const giaHop = isB2b ? Math.max(0, Math.round(Number(item.giaHop) || 0)) : 0;
      const giaTui = isB2b ? Math.max(0, Math.round(Number(item.giaTui) || 0)) : 0;
      const giaInCoVat = isB2b ? Math.round(giaIn * vatFactor) : 0;
      const giaHopCoVat = isB2b ? Math.round(giaHop * vatFactor) : 0;
      const giaTuiCoVat = isB2b ? Math.round(giaTui * vatFactor) : 0;

      const donGiaB2b = giaBan + giaIn + giaHop + giaTui;
      const donGiaB2bCoVat = giaBanCoVat + giaInCoVat + giaHopCoVat + giaTuiCoVat;
      const effectiveUnit = isB2b ? donGiaB2b : giaBan;

      const thanhTien = Math.round(sl * effectiveUnit);
      const tongCongCoVat = Math.round(thanhTien * vatFactor);

      const giaLeDisplay = hideVat ? giaLeCoVat : giaLe;
      const giaBanDisplay = hideVat ? giaBanCoVat : giaBan;
      const giaInDisplay = hideVat ? giaInCoVat : giaIn;
      const giaHopDisplay = hideVat ? giaHopCoVat : giaHop;
      const giaTuiDisplay = hideVat ? giaTuiCoVat : giaTui;
      const donGiaB2bDisplay = hideVat ? donGiaB2bCoVat : donGiaB2b;
      const effectiveUnitDisplay = isB2b ? donGiaB2bDisplay : giaBanDisplay;
      const thanhTienDisplay = hideVat ? Math.round(sl * effectiveUnitDisplay) : thanhTien;

      totalQty += sl;
      itemsSubtotal += thanhTien;
      itemsDisplaySubtotal += thanhTienDisplay;

      return Object.assign({}, item, {
        stt: idx + 1,
        tenB2bDisplay: composeB2bProductName(item),
        sl,
        giaLe,
        giaLeCoVat,
        ck,
        giaBan,
        giaBanCoVat,
        isFormulaDerivedGiaBan,
        giaIn,
        giaHop,
        giaTui,
        giaInCoVat,
        giaHopCoVat,
        giaTuiCoVat,
        donGiaB2b,
        donGiaB2bCoVat,
        thanhTien,
        tongCongCoVat,
        giaLeDisplay,
        giaBanDisplay,
        giaInDisplay,
        giaHopDisplay,
        giaTuiDisplay,
        donGiaB2bDisplay,
        effectiveUnitDisplay,
        thanhTienDisplay
      });
    });

    // Strict auto-hide: only display add-on fee columns that actually have a price > 0
    const showGiaIn = isB2b && rows.some((r) => r.giaIn > 0);
    const showGiaHop = isB2b && rows.some((r) => r.giaHop > 0);
    const showGiaTui = isB2b && rows.some((r) => r.giaTui > 0);
    const extraFeeCount = (showGiaIn ? 1 : 0) + (showGiaHop ? 1 : 0) + (showGiaTui ? 1 : 0);
    const hasExtraFees = extraFeeCount > 0;

    const shippingFee = isB2b ? Math.max(0, Math.round(Number(opts.phiVanChuyen) || 0)) : 0;
    const shippingFeeDisplay = hideVat ? Math.round(shippingFee * vatFactor) : shippingFee;
    const subtotal = itemsSubtotal + shippingFee;
    const grandTotal = hideVat
      ? itemsDisplaySubtotal + shippingFeeDisplay
      : subtotal + Math.round((subtotal * vatRate) / 100);
    const vatAmount = hideVat
      ? Math.max(0, grandTotal - subtotal)
      : Math.round((subtotal * vatRate) / 100);

    return {
      isB2b,
      hideVat,
      rows,
      totalQty,
      itemsSubtotal,
      itemsDisplaySubtotal,
      shippingFee,
      shippingFeeDisplay,
      subtotal,
      vatRate,
      vatAmount,
      grandTotal,
      showGiaIn,
      showGiaHop,
      showGiaTui,
      extraFeeCount,
      hasExtraFees
    };
  }

  function renderMultilineNotesHtml(text) {
    const lines = String(text || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return "";
    return lines
      .map((line) => `<div class="term-line">${escapeHtml(line)}</div>`)
      .join("\n          ");
  }

  const VI_NUM_DIGITS = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
  const VI_NUM_SCALES = ["", "nghìn", "triệu", "tỷ", "nghìn tỷ", "triệu tỷ"];

  function readThreeDigitGroupVi(num, isTopGroup) {
    const h = Math.floor(num / 100);
    const t = Math.floor((num % 100) / 10);
    const u = num % 10;
    const parts = [];

    if (!isTopGroup || h > 0) {
      parts.push(VI_NUM_DIGITS[h], "trăm");
    }

    if (t === 0 && u > 0) {
      if (!isTopGroup || h > 0) parts.push("linh");
      parts.push(VI_NUM_DIGITS[u]);
    } else if (t === 1) {
      parts.push("mười");
      if (u === 5) parts.push("lăm");
      else if (u > 0) parts.push(VI_NUM_DIGITS[u]);
    } else if (t >= 2) {
      parts.push(VI_NUM_DIGITS[t], "mươi");
      if (u === 1) parts.push("mốt");
      else if (u === 5) parts.push("lăm");
      else if (u > 0) parts.push(VI_NUM_DIGITS[u]);
    }

    return parts.join(" ");
  }

  function numberToVietnameseWords(amount) {
    const n = Math.round(Math.abs(Number(amount) || 0));
    if (n === 0) return "Không đồng";

    const groups = [];
    let rem = n;
    while (rem > 0) {
      groups.push(rem % 1000);
      rem = Math.floor(rem / 1000);
    }

    const parts = [];
    for (let i = groups.length - 1; i >= 0; i--) {
      const val = groups[i];
      if (val === 0) continue;
      const isTopGroup = i === groups.length - 1;
      const groupWords = readThreeDigitGroupVi(val, isTopGroup);
      const scale = VI_NUM_SCALES[i] || "";
      parts.push(scale ? `${groupWords} ${scale}` : groupWords);
    }

    const joined = parts.join(" ").replace(/\s+/g, " ").trim();
    const capitalized = joined.charAt(0).toUpperCase() + joined.slice(1);
    return (Number(amount) < 0 ? `Âm ${capitalized.charAt(0).toLowerCase()}${capitalized.slice(1)}` : capitalized) + " đồng";
  }

  function extractPercentFromLine(lineText) {
    const text = String(lineText || "").trim();
    if (!text) return { text: "", pct: 0, token: "", index: -1, matchLen: 0 };
    const m = /(\d+(?:[.,]\d+)?)\s*%/.exec(text);
    if (!m) return { text, pct: 0, token: "", index: -1, matchLen: 0 };
    const pct = parseFloat(m[1].replace(",", "."));
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
      return { text, pct: 0, token: "", index: -1, matchLen: 0 };
    }
    return {
      text,
      pct,
      token: m[0],
      index: m.index,
      matchLen: m[0].length
    };
  }

  function computePaymentBreakdown(quote, totals, ptttLine1, ptttLine2) {
    const grandTotal = Math.max(0, Math.round(Number(totals && totals.grandTotal) || 0));
    const hasGrandTotal = Boolean(!(quote && quote.b2bOptionsMode) && grandTotal > 0);
    const l1 = extractPercentFromLine(ptttLine1);
    const l2 = extractPercentFromLine(ptttLine2);

    let amt1 = 0;
    let amt2 = 0;
    if (hasGrandTotal) {
      if (l1.pct > 0) {
        amt1 = Math.round((grandTotal * l1.pct) / 100);
      }
      if (l2.pct > 0) {
        if (l1.pct > 0 && Math.abs(l1.pct + l2.pct - 100) < 0.01) {
          amt2 = Math.max(0, grandTotal - amt1);
        } else {
          amt2 = Math.round((grandTotal * l2.pct) / 100);
        }
      }
    }

    const enrichLine = (parsed, amount) => {
      const before = parsed.index >= 0 ? parsed.text.slice(0, parsed.index) : parsed.text;
      const after = parsed.index >= 0 ? parsed.text.slice(parsed.index + parsed.matchLen) : "";
      return {
        text: parsed.text,
        pct: parsed.pct,
        token: parsed.token,
        before,
        after,
        amount,
        words: amount > 0 ? numberToVietnameseWords(amount) : ""
      };
    };

    const depositPercent = l1.pct > 0 ? l1.pct : 100;
    const depositAmount = hasGrandTotal ? (amt1 > 0 ? amt1 : grandTotal) : 0;

    return {
      grandTotal,
      hasGrandTotal,
      depositPercent,
      depositAmount,
      line1: enrichLine(l1, amt1),
      line2: enrichLine(l2, amt2)
    };
  }

  function renderPaymentLineHtml(lineInfo) {
    if (!lineInfo || !lineInfo.text) return "";
    if (lineInfo.amount > 0 && lineInfo.token) {
      return `
          <div class="term-line payment-line">
            <div class="payment-main">${escapeHtml(lineInfo.before)}<strong class="payment-pct">${escapeHtml(lineInfo.token)}</strong> <span class="payment-amt-badge">(= ${fmtMoney(lineInfo.amount)} VNĐ)</span>${escapeHtml(lineInfo.after)}</div>
            <div class="payment-words">Bằng chữ: <em>${escapeHtml(lineInfo.words)}.</em></div>
          </div>`;
    }
    return `<div class="term-line">${escapeHtml(lineInfo.text)}</div>`;
  }

  function isCorporateBeneficiaryName(name) {
    return /^(công\s+ty|cong\s+ty|chi\s+nhánh|chi\s+nhanh|tập\s+đoàn|tap\s+doan|doanh\s+nghiệp|doanh\s+nghiep)\b/i.test(
      String(name || "").trim()
    );
  }

  function resolveEffectiveBankDisplay(quote, settings) {
    const q = quote || {};
    const s = Object.assign({}, (window.APP_CONFIG && window.APP_CONFIG.DEFAULT_SETTINGS) || {}, settings || {});
    const isB2b = q.quoteType === "b2b";
    const hideVat = Boolean(q.hideVat);
    const personalBank = window.APP_CONFIG && window.APP_CONFIG.HIDE_VAT_PERSONAL_BANK;
    const corpPresets = (window.APP_CONFIG && window.APP_CONFIG.BANK_PRESETS) || [];

    let tkTen = q.tkTen != null ? String(q.tkTen).trim() : (isB2b ? "" : String(s.tk_ten || "").trim());
    let tkSo = q.tkSo != null ? String(q.tkSo).trim() : (isB2b ? "" : String(s.tk_so || "").trim());

    if (hideVat && personalBank) {
      const isDefaultCorp = corpPresets.some(
        (p) =>
          (p.accountNo && tkSo.includes(String(p.accountNo))) ||
          (p.tkSo && tkSo.toLowerCase() === String(p.tkSo).trim().toLowerCase())
      );
      if ((!tkTen && !tkSo) || isDefaultCorp) {
        tkTen = personalBank.tkTen;
        tkSo = personalBank.tkSo;
      }
    }

    return { tkTen, tkSo };
  }

  function buildBankCalloutHtml(quote, tkTen, tkSo, paymentInfo) {
    if (!tkTen && !tkSo) return "";

    const beneficiaryLabel = isCorporateBeneficiaryName(tkTen) ? "Đơn vị thụ hưởng" : "Chủ tài khoản";

    const vqr = window.VietQR;
    const bankInfo = vqr && typeof vqr.resolveBankInfo === "function"
      ? vqr.resolveBankInfo(quote && quote.headerUnit, tkTen, tkSo)
      : null;

    let qrSvgUri = "";
    let memoText = "";
    const depAmt = paymentInfo && paymentInfo.depositAmount > 0 ? paymentInfo.depositAmount : 0;
    const depPct = (paymentInfo && paymentInfo.depositPercent) || 100;

    if (bankInfo && vqr && typeof vqr.buildVietQrPayload === "function") {
      memoText = vqr.buildTransferMemo(quote, depPct);
      const payload = vqr.buildVietQrPayload({
        bankBin: bankInfo.bankBin,
        accountNo: bankInfo.accountNo,
        amount: depAmt,
        addInfo: memoText
      });
      if (payload && typeof vqr.renderQrSvgDataUri === "function") {
        qrSvgUri = vqr.renderQrSvgDataUri(payload);
      }
    }

    const depLabel = depPct < 100 ? `Số tiền tạm ứng (${fmtPercent(depPct)})` : `Số tiền thanh toán (${fmtPercent(depPct)})`;
    const qrCap = depAmt > 0
      ? (depPct < 100 ? `Tạm ứng ${fmtPercent(depPct)}: ${fmtMoney(depAmt)}đ` : `${fmtMoney(depAmt)} VNĐ`)
      : "Quét để chuyển khoản";

    if (qrSvgUri) {
      return `<div class="bank-callout has-qr">
          <div class="bank-info-col">
            <div class="terms-section-title">THÔNG TIN CHUYỂN KHOẢN:</div>
            ${tkTen ? `<div>&bull; ${beneficiaryLabel}: <strong>${escapeHtml(tkTen)}</strong></div>` : ""}
            ${tkSo ? `<div>&bull; Số tài khoản: <strong>${escapeHtml(tkSo)}</strong></div>` : ""}
            ${depAmt > 0 ? `<div class="bank-deposit-amt">&bull; ${escapeHtml(depLabel)}: <strong>${fmtMoney(depAmt)} VNĐ</strong></div>` : ""}
            ${memoText ? `<div class="bank-memo">&bull; Nội dung CK: <code>${escapeHtml(memoText)}</code></div>` : ""}
          </div>
          <div class="bank-qr-col">
            <div class="bank-qr-card">
              <div class="qr-brand-row">VietQR &middot; Napas 247</div>
              <img src="${qrSvgUri}" alt="VietQR chuyển khoản" class="bank-qr-img">
              ${bankInfo && bankInfo.bankShortName ? `<div class="qr-bank-name">${escapeHtml(bankInfo.bankShortName)}</div>` : ""}
              <div class="qr-amt-cap">${escapeHtml(qrCap)}</div>
            </div>
          </div>
        </div>`;
    }

    return `<div class="bank-callout">
          <div class="terms-section-title">THÔNG TIN CHUYỂN KHOẢN:</div>
          ${tkTen ? `<div>&bull; ${beneficiaryLabel}: <strong>${escapeHtml(tkTen)}</strong></div>` : ""}
          ${tkSo ? `<div>&bull; Số tài khoản: <strong>${escapeHtml(tkSo)}</strong></div>` : ""}
        </div>`;
  }

  function getHeaderPreset(headerUnit) {
    const list = (window.APP_CONFIG && window.APP_CONFIG.HEADER_PRESETS) || [];
    const key = String(headerUnit || "minhlong").trim().toLowerCase();
    return (
      list.find((h) => h.key === key) ||
      list[0] || {
        key: "minhlong",
        vnName: "CÔNG TY TNHH MINH LONG I",
        subTitle: "MINH LONG I COMPANY LIMITED",
        tagline: "SPECIALIZING IN HIGH QUALITY CERAMIC AND PORCELAINWARES",
        addr1: "VP TP.HCM: 17 Bà Huyện Thanh Quan, P. Võ Thị Sáu, Quận 3, TP.HCM • ĐT: (028) 3930 2634 – 3930 2635",
        addr2: "Trụ sở chính: 333 Hưng Định, TP. Thuận An, Bình Dương • ĐT: (0274) 366 8899 • Email: sales@minhlong.com • Website: www.minhlong.com"
      }
    );
  }

  function buildLetterheadHtml(headerUnit) {
    const preset = getHeaderPreset(headerUnit);
    if (preset.key === "qrc" && window.QRC_HEADER_DATA_URI) {
      return `
    <header class="letterhead-banner">
      <img src="${window.QRC_HEADER_DATA_URI}" alt="${escapeHtml(preset.vnName)}">
    </header>`;
    }
    const logoSrc = window.MINHLONG_LOGO_DATA_URI || "";
    const bannerFallback = window.MINHLONG_HEADER_DATA_URI || "";
    const longNameClass = String(preset.vnName || "").length > 34 ? " is-long" : "";
    if (logoSrc) {
      return `
    <header class="letterhead">
      <div class="lh-logo">
        <img src="${logoSrc}" alt="Minh Long I Since 1970">
      </div>
      <div class="lh-body">
        <div class="lh-vn-name${longNameClass}">${escapeHtml(preset.vnName)}</div>
        ${preset.subTitle ? `<div class="lh-en-name">${escapeHtml(preset.subTitle)}</div>` : ""}
        ${preset.tagline ? `<div class="lh-tagline">${escapeHtml(preset.tagline)}</div>` : ""}
        <div class="lh-rule"></div>
        ${preset.addr1 ? `<div class="lh-addr">${escapeHtml(preset.addr1)}</div>` : ""}
        ${preset.addr2 ? `<div class="lh-addr">${escapeHtml(preset.addr2)}</div>` : ""}
      </div>
    </header>`;
    }
    if (bannerFallback && preset.key === "minhlong") {
      return `<div class="banner-fallback"><img src="${bannerFallback}" alt="${escapeHtml(preset.vnName)}"></div>`;
    }
    return `<div style="font-weight:700;color:#153866;font-size:13pt;text-align:center;">${escapeHtml(preset.vnName)}</div>`;
  }

  function buildSharedStyles() {
    return `
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 18px 0;
      background: #E8EDF4;
      font-family: "Be Vietnam Pro", "Segoe UI", Roboto, Arial, sans-serif;
      color: #0F172A;
      font-size: 8.5pt;
      line-height: 1.48;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
    }
    .page-wrap {
      width: 210mm;
      min-height: 297mm;
      margin: 0 auto;
      padding: 9mm 9.5mm 12mm 9.5mm;
      background: #FFFFFF;
      box-shadow: 0 6px 28px rgba(15, 23, 42, 0.12);
    }
    .letterhead {
      display: flex;
      align-items: center;
      gap: 16px;
      padding-bottom: 8px;
      margin-bottom: 8px;
    }
    .letterhead-banner {
      margin-bottom: 8px;
    }
    .letterhead-banner img {
      width: 100%;
      height: auto;
      display: block;
    }
    .lh-logo {
      width: 72px;
      flex-shrink: 0;
      text-align: center;
    }
    .lh-logo img {
      width: 68px;
      height: auto;
      display: block;
      margin: 0 auto;
    }
    .lh-body {
      flex: 1;
      text-align: center;
      min-width: 0;
    }
    .lh-vn-name {
      font-size: 13.5pt;
      font-weight: 700;
      color: #153866;
      letter-spacing: 0.04em;
      line-height: 1.2;
    }
    .lh-vn-name.is-long {
      font-size: 11.8pt;
      letter-spacing: 0.02em;
    }
    .lh-en-name {
      font-size: 9pt;
      font-weight: 600;
      color: #1E4B85;
      letter-spacing: 0.06em;
      line-height: 1.25;
      margin-top: 1px;
    }
    .lh-tagline {
      font-size: 6.8pt;
      font-weight: 600;
      color: #475569;
      letter-spacing: 0.07em;
      margin-top: 1px;
    }
    .lh-rule {
      margin: 4px auto 4px;
      height: 3px;
      border-top: 1.4pt solid #153866;
      border-bottom: 0.7pt solid #2B5B9E;
    }
    .lh-addr {
      font-size: 6.9pt;
      color: #334155;
      line-height: 1.35;
    }
    .banner-fallback img {
      width: 100%;
      max-width: 685px;
      height: auto;
      display: block;
      margin: 0 auto 8px;
    }
    .doc-title-wrap {
      text-align: center;
      margin: 4px 0 10px 0;
    }
    .doc-title {
      margin: 0;
      font-size: 15.5pt;
      font-weight: 700;
      color: #153866;
      letter-spacing: 0.06em;
      line-height: 1.2;
    }
    .info-card {
      border: 1pt solid #CBD5E1;
      border-top: 2pt solid #153866;
      border-radius: 4px;
      background: #F8FAFC;
      overflow: hidden;
      margin-bottom: 10px;
    }
    .info-box {
      width: 100%;
      border-collapse: collapse;
      font-size: 8.3pt;
    }
    .info-box tr + tr td {
      border-top: 0.6pt solid #E2E8F0;
    }
    .info-box td {
      padding: 4.5px 9px;
      vertical-align: middle;
    }
    .info-label {
      width: 100px;
      white-space: nowrap;
      font-weight: 600;
      color: #334155;
      padding: 4.5px 4px 4.5px 10px !important;
    }
    .info-label-right {
      width: 82px;
      white-space: nowrap;
      font-weight: 600;
      color: #334155;
      padding: 4.5px 4px 4.5px 10px !important;
    }
    .lbl-flex {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 4px;
      width: 100%;
    }
    .info-val {
      color: #0F172A;
      font-weight: 500;
      padding-left: 3px !important;
    }
    .info-val-strong {
      color: #153866;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      padding-left: 3px !important;
    }
    .info-divider {
      border-left: 0.75pt solid #CBD5E1;
    }
    .greeting {
      font-size: 8.4pt;
      color: #1E293B;
      margin: 6px 0 9px 0;
      line-height: 1.48;
    }
    .greeting strong {
      color: #0F172A;
    }
    .greeting-target {
      color: #153866;
    }
    .quote-table {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
      font-variant-numeric: tabular-nums;
      border: 1.2pt solid #153866;
    }
    .quote-table thead {
      display: table-header-group;
    }
    .quote-table th,
    .quote-table td {
      border: 0.65pt solid #CBD5E1;
      vertical-align: middle;
      overflow-wrap: break-word;
    }
    .quote-table thead th {
      background: #153866;
      color: #FFFFFF;
      font-weight: 600;
      text-align: center;
      line-height: 1.24;
      border-color: #2B548A;
      letter-spacing: 0.01em;
    }
    .quote-table thead tr.sub-head th {
      background: #214B82;
      color: #FFFFFF;
      font-weight: 600;
      border-color: #35629E;
    }
    .item-row {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .item-row:nth-child(even) td {
      background: #FAFBFD;
    }
    .item-row td.img-cell {
      background: #FFFFFF !important;
      text-align: center;
    }
    .summary-row,
    .grand-row {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .summary-row td {
      background: #F8FAFC;
      border-top: 0.8pt solid #94A3B8;
    }
    .summary-label {
      text-align: right;
      font-weight: 600;
      color: #1E293B;
      padding: 5.5px 9px !important;
    }
    .summary-val {
      text-align: right;
      font-weight: 700;
      color: #0F172A;
      padding: 5.5px 6px !important;
      white-space: nowrap;
    }
    .summary-qty {
      text-align: center;
      font-weight: 700;
      color: #153866;
    }
    .grand-row td {
      background: #EBF2FA !important;
      border-top: 1.2pt solid #153866 !important;
      border-bottom: 1.2pt solid #153866 !important;
    }
    .grand-row .summary-label,
    .grand-row .summary-val,
    .grand-row .summary-qty {
      color: #153866 !important;
      font-weight: 700 !important;
      font-size: 8.6pt !important;
      padding-top: 6.5px !important;
      padding-bottom: 6.5px !important;
    }
    .no-border {
      border: none !important;
      background: transparent !important;
    }
    .terms-block {
      margin-top: 9px;
      font-size: 8.2pt;
      color: #1E293B;
      line-height: 1.44;
    }
    .terms-grid {
      display: block;
    }
    .terms-grid > * {
      margin-bottom: 5.5px;
    }
    .terms-grid > *:last-child {
      margin-bottom: 0;
    }
    .terms-section,
    .meta-inline,
    .bank-callout,
    .closing-sign-wrap {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .terms-section-title {
      font-weight: 700;
      color: #153866;
      margin-bottom: 2px;
    }
    .term-line {
      padding-left: 12px;
      color: #1E293B;
    }
    .payment-line {
      margin-bottom: 3px;
    }
    .payment-main {
      color: #0F172A;
    }
    .payment-pct {
      color: #153866;
    }
    .payment-amt-badge {
      display: inline-block;
      font-weight: 700;
      color: #153866;
      background: #EBF2FA;
      border: 0.6pt solid #BFD3EC;
      border-radius: 3px;
      padding: 0 5px;
      font-size: 8pt;
      line-height: 1.35;
      white-space: nowrap;
    }
    .payment-words {
      margin-top: 1px;
      padding-left: 10px;
      font-size: 7.9pt;
      color: #475569;
      line-height: 1.35;
    }
    .payment-words em {
      font-style: italic;
      color: #334155;
    }
    .bank-callout {
      margin: 4px 0;
      padding: 6px 10px;
      background: #F8FAFC;
      border: 0.75pt solid #CBD5E1;
      border-left: 2.5pt solid #153866;
      border-radius: 3px;
    }
    .bank-callout.has-qr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 6px 10px;
    }
    .bank-info-col {
      flex: 1;
      min-width: 0;
      line-height: 1.46;
    }
    .bank-deposit-amt {
      margin-top: 2px;
      color: #153866;
    }
    .bank-deposit-amt strong {
      color: #0F2D54;
    }
    .bank-memo {
      font-size: 7.9pt;
      color: #334155;
    }
    .bank-memo code {
      font-family: "Consolas", "Courier New", monospace;
      font-size: 7.8pt;
      font-weight: 700;
      color: #153866;
      background: #EBF2FA;
      padding: 0 4px;
      border-radius: 2px;
    }
    .bank-qr-col {
      flex-shrink: 0;
    }
    .bank-qr-card {
      width: 118px;
      padding: 4px 6px;
      background: #FFFFFF;
      border: 0.75pt solid #CBD5E1;
      border-radius: 4px;
      text-align: center;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
    }
    .qr-brand-row {
      font-size: 6pt;
      font-weight: 700;
      color: #153866;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      white-space: nowrap;
      margin-bottom: 2px;
    }
    .bank-qr-img {
      width: 76px;
      height: 76px;
      display: block;
      margin: 0 auto;
    }
    .qr-bank-name {
      font-size: 6.8pt;
      font-weight: 700;
      color: #0F172A;
      margin-top: 3px;
      line-height: 1.15;
    }
    .qr-amt-cap {
      font-size: 6.6pt;
      font-weight: 600;
      color: #1E4B85;
      margin-top: 1px;
      line-height: 1.2;
      word-break: break-word;
    }
    .bank-callout .terms-section-title {
      margin-bottom: 2px;
    }
    .meta-inline {
      margin-top: 2px;
    }
    .validity-pill {
      display: inline-block;
      font-weight: 700;
      color: #153866;
    }
    .closing-line {
      margin: 6px 0 4px 0;
      color: #1E293B;
    }
    .sign-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 5px;
      font-size: 8.4pt;
    }
    .sign-table td {
      border: none;
      vertical-align: top;
      padding: 0 0 22px 0;
    }
    .sign-dept {
      font-weight: 700;
      color: #153866;
      margin-top: 3px;
      text-transform: uppercase;
      font-size: 8.2pt;
      letter-spacing: 0.03em;
    }
    @media print {
      @page {
        size: A4 portrait;
        margin: 8.5mm 9mm;
      }
      body {
        margin: 0;
        padding: 0;
        background: #FFFFFF;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .page-wrap {
        width: 100%;
        min-height: auto;
        padding: 0;
        margin: 0;
        box-shadow: none;
      }
    }`;
  }

  function buildB2bQuotationHTML(quote, s, totals) {
    const dateParts = extractDateParts(quote.ngayBg);
    const dateText = formatDmy(quote.ngayBg);
    const validUntilText = formatDmy(quote.hieuLucDen);
    const greetingTarget = quote.tenKhachHang || quote.nguoiLienHe || "";
    const contactWithTel = [quote.nguoiLienHe, quote.telKh].map((v) => String(v || "").trim()).filter(Boolean).join(" - ");
    const imageTemplate = s.image_url_template || window.APP_CONFIG.IMAGE_URL_TEMPLATE;

    const hideVat = Boolean(totals.hideVat);
    const showDiscount = !quote.hideDiscount;
    const showRetailPrice = !quote.hideRetailPrice;
    const showRowTotalWithVat = Boolean(quote.b2bOptionsMode) && !hideVat;
    const showGiaIn = totals.showGiaIn;
    const showGiaHop = totals.showGiaHop;
    const showGiaTui = totals.showGiaTui;
    const extraFeeCount = totals.extraFeeCount;
    const hasExtraFees = totals.hasExtraFees;

    // Price group columns: if extra fees exist -> [GIÁ SP] + active fees + [ĐƠN GIÁ]; otherwise single [GIÁ BÁN (-VAT)]
    const priceSubColCount = hasExtraFees ? extraFeeCount + 2 : 1;
    // STT, SẢN PHẨM, HÌNH ẢNH, ĐVT, [GIÁ BÁN LẺ (+VAT)], priceSubColCount, SỐ LƯỢNG, THÀNH TIỀN (-VAT), [TỔNG CỘNG (+VAT)]
    const totalCols = (showRetailPrice ? 5 : 4) + priceSubColCount + (showRowTotalWithVat ? 3 : 2);
    const summaryValColspan = showRowTotalWithVat ? 2 : 1;
    const summaryLabelColspan = totalCols - summaryValColspan;

    // Dynamic geometry: keep HÌNH ẢNH large & prominent, flex smoothly for large numbers
    let baseImgColW = 178;
    let numColW = 64;
    let feeColW = 50;
    let baseSlColW = 48;
    let baseTtColW = 76;
    let baseTcColW = 80;
    let sttColW = 29;
    let dvtColW = 32;
    let baseTblFontPt = 7.6;

    if (extraFeeCount === 1) {
      baseImgColW = 152;
      numColW = 58;
      feeColW = 50;
      baseSlColW = 48;
      baseTtColW = 73;
      baseTcColW = 77;
      sttColW = 29;
      dvtColW = 31;
      baseTblFontPt = 7.4;
    } else if (extraFeeCount === 2) {
      baseImgColW = 132;
      numColW = 55;
      feeColW = 47;
      baseSlColW = 46;
      baseTtColW = 70;
      baseTcColW = 74;
      sttColW = 28;
      dvtColW = 30;
      baseTblFontPt = 7.2;
    } else if (extraFeeCount >= 3) {
      baseImgColW = 116;
      numColW = 52;
      feeColW = 45;
      baseSlColW = 44;
      baseTtColW = 67;
      baseTcColW = 71;
      sttColW = 27;
      dvtColW = 29;
      baseTblFontPt = 7.0;
    }

    const giaLeStrs = totals.rows.map((r) => (r.giaLeCoVat > 0 ? fmtMoney(r.giaLeCoVat) : "-"));
    const giaBanStrs = totals.rows.map((r) => (r.giaBanDisplay > 0 ? fmtMoney(r.giaBanDisplay) : "-"));
    const giaInStrs = totals.rows.map((r) => (r.giaInDisplay > 0 ? fmtMoney(r.giaInDisplay) : "-"));
    const giaHopStrs = totals.rows.map((r) => (r.giaHopDisplay > 0 ? fmtMoney(r.giaHopDisplay) : "-"));
    const giaTuiStrs = totals.rows.map((r) => (r.giaTuiDisplay > 0 ? fmtMoney(r.giaTuiDisplay) : "-"));
    const donGiaStrs = totals.rows.map((r) => (r.donGiaB2bDisplay > 0 ? fmtMoney(r.donGiaB2bDisplay) : "-"));
    const slStrs = totals.rows.map((r) => fmtInt(r.sl));
    const ttStrs = totals.rows.map((r) => (r.sl === 0 || r.thanhTienDisplay === 0 ? "-" : fmtMoney(r.thanhTienDisplay)));
    if (!showRowTotalWithVat) {
      ttStrs.push(fmtMoney(hideVat ? totals.itemsDisplaySubtotal : totals.subtotal), fmtMoney(totals.grandTotal));
    }
    const tcStrs = totals.rows.map((r) => (r.sl === 0 || r.tongCongCoVat === 0 ? "-" : fmtMoney(r.tongCongCoVat)));
    const giaBanCkStrs = showDiscount
      ? totals.rows.filter((r) => r.ck > 0).map((r) => `(-${fmtPercent(r.ck)})`)
      : [];

    const PAGE_CONTENT_PX = 722;
    const minSpW = extraFeeCount === 0 ? 96 : extraFeeCount === 1 ? 84 : 74;
    const minImgW = 90;
    const fontCandidates = [baseTblFontPt, Math.min(baseTblFontPt, 6.8), 6.3, 5.9].filter(
      (v, i, a) => i === 0 || v < a[i - 1]
    );

    let layout = null;
    for (let i = 0; i < fontCandidates.length; i++) {
      const fPt = fontCandidates[i];
      const padX = fPt < baseTblFontPt ? 3 : 4;
      const regPadPx = padX * 2 + 1;
      const midPadPx = padX * 2 + 3;
      const boldPadPx = padX * 2 + 4;
      const minNum = fPt <= 6.3 ? Math.max(48, numColW - 4) : numColW;
      const minFee = fPt <= 6.3 ? Math.max(42, feeColW - 3) : feeColW;

      const cGiaLe = showRetailPrice ? calcAdaptiveNumColPx(giaLeStrs, fPt, minNum, regPadPx, false) : 0;
      const cGiaBanMain = calcAdaptiveNumColPx(
        giaBanStrs,
        fPt,
        minNum + 4,
        hasExtraFees ? regPadPx : boldPadPx,
        !hasExtraFees
      );
      const cGiaBanCk = giaBanCkStrs.length
        ? calcAdaptiveNumColPx(giaBanCkStrs, Math.min(6.5, fPt), 0, regPadPx, false)
        : 0;
      const cGiaBan = Math.max(cGiaBanMain, cGiaBanCk);
      const cGiaIn = showGiaIn ? calcAdaptiveNumColPx(giaInStrs, fPt, minFee, regPadPx, false) : 0;
      const cGiaHop = showGiaHop ? calcAdaptiveNumColPx(giaHopStrs, fPt, minFee, regPadPx, false) : 0;
      const cGiaTui = showGiaTui ? calcAdaptiveNumColPx(giaTuiStrs, fPt, minFee, regPadPx, false) : 0;
      const cDonGia = hasExtraFees ? calcAdaptiveNumColPx(donGiaStrs, fPt, minNum, boldPadPx, true) : 0;
      const cSl = calcAdaptiveNumColPx(slStrs, fPt, baseSlColW, boldPadPx, true);
      const cTt = calcAdaptiveNumColPx(
        ttStrs,
        fPt,
        showRowTotalWithVat ? baseTtColW : Math.max(baseTtColW, baseTcColW),
        showRowTotalWithVat ? midPadPx : boldPadPx,
        !showRowTotalWithVat
      );
      const cTc = showRowTotalWithVat ? calcAdaptiveNumColPx(tcStrs, fPt, baseTcColW, boldPadPx, true) : 0;

      const nonImgFixed =
        sttColW +
        dvtColW +
        cGiaLe +
        cGiaBan +
        cGiaIn +
        cGiaHop +
        cGiaTui +
        cDonGia +
        cSl +
        cTt +
        cTc;
      const maxFixedAllowed = PAGE_CONTENT_PX - minSpW;
      const overflow = nonImgFixed + baseImgColW - maxFixedAllowed;
      const cImg = overflow > 0 ? Math.max(minImgW, baseImgColW - overflow) : baseImgColW;

      layout = {
        tblFontPt: `${baseTblFontPt}pt`,
        numFontPt: `${fPt}pt`,
        numPadX: padX,
        imgColW: cImg,
        imgMaxW: Math.max(78, cImg - 12),
        imgMaxH: Math.max(66, Math.round((cImg - 12) * 0.82)),
        giaLeColW: cGiaLe,
        giaBanColW: cGiaBan,
        giaInColW: cGiaIn,
        giaHopColW: cGiaHop,
        giaTuiColW: cGiaTui,
        donGiaColW: cDonGia,
        slColW: cSl,
        ttColW: cTt,
        tcColW: cTc
      };

      if (nonImgFixed + cImg <= maxFixedAllowed) {
        break;
      }
    }

    const {
      tblFontPt,
      numFontPt,
      numPadX,
      imgColW,
      imgMaxW,
      imgMaxH,
      giaLeColW,
      giaBanColW,
      giaInColW,
      giaHopColW,
      giaTuiColW,
      donGiaColW,
      slColW,
      ttColW,
      tcColW
    } = layout;

    const colgroupHtml = `
      <colgroup>
        <col style="width:${sttColW}px;">
        <col>
        <col style="width:${imgColW}px;">
        <col style="width:${dvtColW}px;">${showRetailPrice ? `\n        <col style="width:${giaLeColW}px;">` : ""}
        <col style="width:${giaBanColW}px;">${
          hasExtraFees
            ? `${showGiaIn ? `\n        <col style="width:${giaInColW}px;">` : ""}${
                showGiaHop ? `\n        <col style="width:${giaHopColW}px;">` : ""
              }${showGiaTui ? `\n        <col style="width:${giaTuiColW}px;">` : ""}
        <col style="width:${donGiaColW}px;">`
            : ""
        }
        <col style="width:${slColW}px;">
        <col style="width:${ttColW}px;">${showRowTotalWithVat ? `\n        <col style="width:${tcColW}px;">` : ""}
      </colgroup>`;

    const b2bGiaLeHead = hideVat ? "GIÁ BÁN LẺ" : "GIÁ BÁN LẺ<br>(+VAT)";
    const b2bGiaBanGroupHead = hideVat ? "GIÁ BÁN" : "GIÁ BÁN (-VAT)";
    const b2bGiaBanSingleHead = hideVat ? "GIÁ BÁN" : "GIÁ BÁN<br>(-VAT)";
    const b2bTtHead = hideVat ? "THÀNH TIỀN" : "THÀNH TIỀN<br>(-VAT)";

    const theadHtml = hasExtraFees
      ? `<thead>
        <tr>
          <th rowspan="2">STT</th>
          <th rowspan="2">SẢN PHẨM</th>
          <th rowspan="2">HÌNH ẢNH</th>
          <th rowspan="2">ĐVT</th>${showRetailPrice ? `\n          <th rowspan="2">${b2bGiaLeHead}</th>` : ""}
          <th colspan="${priceSubColCount}">${b2bGiaBanGroupHead}</th>
          <th rowspan="2">SỐ<br>LƯỢNG</th>
          <th rowspan="2">${b2bTtHead}</th>${showRowTotalWithVat ? "\n          <th rowspan=\"2\">TỔNG CỘNG<br>(+VAT)</th>" : ""}
        </tr>
        <tr class="sub-head">
          <th>GIÁ SP</th>${showGiaIn ? "\n          <th>PHÍ IN</th>" : ""}${
            showGiaHop ? "\n          <th>LÀM HỘP</th>" : ""
          }${showGiaTui ? "\n          <th>LÀM TÚI</th>" : ""}
          <th>ĐƠN GIÁ</th>
        </tr>
      </thead>`
      : `<thead>
        <tr>
          <th>STT</th>
          <th>SẢN PHẨM</th>
          <th>HÌNH ẢNH</th>
          <th>ĐVT</th>${showRetailPrice ? `\n          <th>${b2bGiaLeHead}</th>` : ""}
          <th>${b2bGiaBanSingleHead}</th>
          <th>SỐ<br>LƯỢNG</th>
          <th>${b2bTtHead}</th>${showRowTotalWithVat ? "\n          <th>TỔNG CỘNG<br>(+VAT)</th>" : ""}
        </tr>
      </thead>`;

    const itemRowsHtml = totals.rows.length
      ? totals.rows
          .map((row) => {
            const imgSrc = row.hideImage
              ? ""
              : (row.customImage || (!row.isExternal && row.msp ? getImageUrl(row.msp, imageTemplate) : ""));
            const thanhTienCell = row.sl === 0 || row.thanhTienDisplay === 0 ? "-" : fmtMoney(row.thanhTienDisplay);
            const tongCongCell = row.sl === 0 || row.tongCongCoVat === 0 ? "-" : fmtMoney(row.tongCongCoVat);
            const ckInline = showDiscount && row.ck > 0
              ? `<span class="c-ck-sub">(-${fmtPercent(row.ck)})</span>`
              : "";
            const giaSpInner = row.giaBanDisplay > 0
              ? `<span class="c-price-anchor"><span>${fmtMoney(row.giaBanDisplay)}</span>${ckInline}</span>`
              : "-";

            const priceCells = hasExtraFees
              ? `
            <td class="c-num">${giaSpInner}</td>${
                showGiaIn ? `\n            <td class="c-num">${row.giaInDisplay > 0 ? fmtMoney(row.giaInDisplay) : "-"}</td>` : ""
              }${
                showGiaHop ? `\n            <td class="c-num">${row.giaHopDisplay > 0 ? fmtMoney(row.giaHopDisplay) : "-"}</td>` : ""
              }${
                showGiaTui ? `\n            <td class="c-num">${row.giaTuiDisplay > 0 ? fmtMoney(row.giaTuiDisplay) : "-"}</td>` : ""
              }
            <td class="c-num c-strong">${row.donGiaB2bDisplay > 0 ? fmtMoney(row.donGiaB2bDisplay) : "-"}</td>`
              : `\n            <td class="c-num c-strong">${giaSpInner}</td>`;

            const giaLeCell = showRetailPrice
              ? `\n            <td class="c-num">${row.giaLeCoVat > 0 ? fmtMoney(row.giaLeCoVat) : "-"}</td>`
              : "";

            return `
          <tr class="item-row">
            <td class="c-center c-muted">${row.stt}</td>
            <td class="c-sp">${escapeHtml(row.tenB2bDisplay || row.ten || row.msp)}</td>
            <td class="img-cell">${
              imgSrc
                ? `<img src="${escapeHtml(imgSrc)}" referrerpolicy="no-referrer" alt="${escapeHtml(row.tenB2bDisplay || row.msp)}" onerror="this.style.display='none'">`
                : ""
            }</td>
            <td class="c-center">${escapeHtml(row.dvt)}</td>${giaLeCell}${priceCells}
            <td class="c-center c-strong c-sl">${fmtInt(row.sl)}</td>
            <td class="c-num${showRowTotalWithVat ? "" : " c-strong c-grand-cell"}">${thanhTienCell}</td>${
              showRowTotalWithVat ? `\n            <td class="c-num c-grand-cell">${tongCongCell}</td>` : ""
            }
          </tr>`;
          })
          .join("\n")
      : `
          <tr class="item-row">
            <td colspan="${totalCols}" style="text-align:center;color:#64748B;padding:22px;">Chưa có sản phẩm trong báo giá B2B</td>
          </tr>`;

    let summaryRowsHtml = "";
    if (quote.b2bOptionsMode) {
      if (totals.shippingFeeDisplay > 0) {
        summaryRowsHtml = `
        <tr class="summary-row">
          <td colspan="${summaryLabelColspan}" class="summary-label">${hideVat ? "PHÍ VẬN CHUYỂN" : "PHÍ VẬN CHUYỂN (CHƯA VAT)"}</td>
          <td colspan="${summaryValColspan}" class="summary-val">${fmtMoney(totals.shippingFeeDisplay)}</td>
        </tr>`;
      }
    } else if (hideVat) {
      const shippingRows = totals.shippingFeeDisplay > 0
        ? `
        <tr class="summary-row">
          <td colspan="${summaryLabelColspan}" class="summary-label">TIỀN HÀNG</td>
          <td colspan="${summaryValColspan}" class="summary-val">${fmtMoney(totals.itemsDisplaySubtotal)}</td>
        </tr>
        <tr class="summary-row">
          <td colspan="${summaryLabelColspan}" class="summary-label">PHÍ VẬN CHUYỂN</td>
          <td colspan="${summaryValColspan}" class="summary-val">${fmtMoney(totals.shippingFeeDisplay)}</td>
        </tr>`
        : "";

      summaryRowsHtml = `${shippingRows}
        <tr class="grand-row">
          <td colspan="${summaryLabelColspan}" class="summary-label">TỔNG GIÁ TRỊ THANH TOÁN</td>
          <td colspan="${summaryValColspan}" class="summary-val">${fmtMoney(totals.grandTotal)}</td>
        </tr>`;
    } else {
      const shippingRows = totals.shippingFee > 0
        ? `
        <tr class="summary-row">
          <td colspan="${summaryLabelColspan}" class="summary-label">TIỀN HÀNG (CHƯA VAT)</td>
          <td colspan="${summaryValColspan}" class="summary-val">${fmtMoney(totals.itemsSubtotal)}</td>
        </tr>
        <tr class="summary-row">
          <td colspan="${summaryLabelColspan}" class="summary-label">PHÍ VẬN CHUYỂN (CHƯA VAT)</td>
          <td colspan="${summaryValColspan}" class="summary-val">${fmtMoney(totals.shippingFee)}</td>
        </tr>`
        : "";

      summaryRowsHtml = `${shippingRows}
        <tr class="summary-row">
          <td colspan="${summaryLabelColspan}" class="summary-label">THÀNH TIỀN (CHƯA VAT)</td>
          <td colspan="${summaryValColspan}" class="summary-val">${fmtMoney(totals.subtotal)}</td>
        </tr>
        <tr class="summary-row">
          <td colspan="${summaryLabelColspan}" class="summary-label">THUẾ GTGT (VAT ${totals.vatRate}%)</td>
          <td colspan="${summaryValColspan}" class="summary-val">${fmtMoney(totals.vatAmount)}</td>
        </tr>
        <tr class="grand-row">
          <td colspan="${summaryLabelColspan}" class="summary-label">TỔNG GIÁ TRỊ THANH TOÁN</td>
          <td colspan="${summaryValColspan}" class="summary-val">${fmtMoney(totals.grandTotal)}</td>
        </tr>`;
    }

    const b2bDef = window.APP_CONFIG.B2B_DEFAULTS || {};
    const rawB2bGhiChu = quote.ghiChu != null && quote.ghiChu !== ""
      ? quote.ghiChu
      : (b2bDef.ghi_chu || `- Báo giá trên đã bao gồm chi phí in ấn & VAT (${totals.vatRate}%).`);
    const ghiChuText = hideVat ? sanitizeNotesForHiddenVat(rawB2bGhiChu) : rawB2bGhiChu;
    const ghiChuHtml = renderMultilineNotesHtml(ghiChuText);
    const ptttTitle = quote.ptttTitle != null ? quote.ptttTitle : "";
    const ptttLine1 = quote.ptttLine1 != null ? quote.ptttLine1 : (b2bDef.pttt_line1 || "");
    const ptttLine2 = quote.ptttLine2 != null ? quote.ptttLine2 : (b2bDef.pttt_line2 || "");
    const { tkTen, tkSo } = resolveEffectiveBankDisplay(quote, s);
    const diaDiemGiaoHang = quote.diaDiemGiaoHang != null ? quote.diaDiemGiaoHang : "";
    const diaDanhKy = quote.diaDanhKy || b2bDef.dia_danh_ky || "Hà Nội";
    const paymentInfo = computePaymentBreakdown(quote, totals, ptttLine1, ptttLine2);
    const partnerLabel = quote.tenKhachHang
      ? `Quý khách hàng ${escapeHtml(quote.tenKhachHang)}`
      : "Quý khách hàng";

    return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Bảng Báo Giá B2B - ${escapeHtml(quote.tenKhachHang || quote.soBg || "Minh Long I")}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:ital,wght@0,400;0,500;0,600;0,700;1,400&display=swap" rel="stylesheet">
  <style>
    ${buildSharedStyles()}
    .quote-table {
      font-size: ${tblFontPt};
    }
    .quote-table th {
      padding: 6px 3px;
      font-size: ${tblFontPt};
    }
    .quote-table td {
      padding: 6px 4px;
    }
    .quote-table .item-row td {
      padding-top: 13px;
      padding-bottom: 13px;
    }
    .c-price-anchor {
      position: relative;
      display: inline-block;
    }
    .c-center { text-align: center; }
    .c-muted { color: #475569; font-weight: 600; }
    .c-sp {
      text-align: left;
      padding: 6px 7px !important;
      font-weight: 600;
      color: #0F172A;
      line-height: 1.38;
    }
    .img-cell {
      padding: 6px !important;
    }
    .img-cell img {
      max-width: ${imgMaxW}px;
      max-height: ${imgMaxH}px;
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
      margin: 0 auto;
    }
    .c-ck-sub {
      position: absolute;
      top: 100%;
      right: 0;
      margin-top: 2px;
      font-size: 6.5pt;
      font-weight: 600;
      color: #153866;
      line-height: 1.15;
      white-space: nowrap;
    }
    .c-sl {
      white-space: nowrap;
      font-size: ${numFontPt};
      padding-left: ${numPadX}px !important;
      padding-right: ${numPadX}px !important;
    }
    .c-num {
      text-align: right;
      white-space: nowrap;
      color: #1E293B;
      font-size: ${numFontPt};
      padding-left: ${numPadX}px !important;
      padding-right: ${numPadX}px !important;
    }
    .c-strong {
      font-weight: 700;
      color: #0F172A;
    }
    .c-grand-cell {
      font-weight: 700;
      color: #153866;
    }
  </style>
</head>
<body>
  <div class="page-wrap">
    ${buildLetterheadHtml(quote.headerUnit)}

    <div class="doc-title-wrap">
      <h1 class="doc-title">BẢNG BÁO GIÁ</h1>
    </div>

    <div class="info-card">
      <table class="info-box">
        <tr>
          <td class="info-label"><span class="lbl-flex"><span>Số báo giá</span><span>:</span></span></td>
          <td class="info-val-strong" style="width: 44%;">${escapeHtml(quote.soBg)}</td>
          <td class="info-label-right info-divider"><span class="lbl-flex"><span>QLKH</span><span>:</span></span></td>
          <td class="info-val"><strong>${escapeHtml(quote.tenNvkd)}</strong></td>
        </tr>
        <tr>
          <td class="info-label"><span class="lbl-flex"><span>Khách hàng</span><span>:</span></span></td>
          <td class="info-val"><strong>${escapeHtml(quote.tenKhachHang)}</strong></td>
          <td class="info-label-right info-divider"><span class="lbl-flex"><span>Điện thoại</span><span>:</span></span></td>
          <td class="info-val">${escapeHtml(quote.telNvkd)}</td>
        </tr>
        <tr>
          <td class="info-label"><span class="lbl-flex"><span>Người liên hệ</span><span>:</span></span></td>
          <td class="info-val">${escapeHtml(contactWithTel)}</td>
          <td class="info-label-right info-divider"><span class="lbl-flex"><span>Email</span><span>:</span></span></td>
          <td class="info-val">${escapeHtml(quote.emailNvkd)}</td>
        </tr>
        <tr>
          <td class="info-label"><span class="lbl-flex"><span>Địa chỉ</span><span>:</span></span></td>
          <td class="info-val">${escapeHtml(quote.diaChi)}</td>
          <td class="info-label-right info-divider"><span class="lbl-flex"><span>Ngày lập</span><span>:</span></span></td>
          <td class="info-val">${escapeHtml(dateText)}</td>
        </tr>
      </table>
    </div>

    <div class="greeting">
      <div><strong>Kính gửi: ${escapeHtml(greetingTarget)}</strong></div>
      <div>${
        quote.headerUnit && quote.headerUnit !== "minhlong"
          ? "Cảm ơn sự quan tâm của Quý khách đến sản phẩm sứ Minh Long I của Công ty chúng tôi."
          : "Cảm ơn sự quan tâm của Quý khách đến sản phẩm của Công ty TNHH Minh Long I."
      }</div>
      <div>Theo yêu cầu của Quý khách, chúng tôi trân trọng gửi bảng chào giá chi tiết như sau:</div>
    </div>

    <table class="quote-table">${colgroupHtml}
      ${theadHtml}
      <tbody>
        ${itemRowsHtml}
        ${summaryRowsHtml}
      </tbody>
    </table>

    <div class="terms-block">
      <div class="terms-grid">
        ${
          ghiChuHtml
            ? `<div class="terms-section">
          <div class="terms-section-title">GHI CHÚ:</div>
          ${ghiChuHtml}
        </div>`
            : ""
        }

        <div class="terms-section">
          <div class="terms-section-title">PHƯƠNG THỨC THANH TOÁN:${ptttTitle ? ` <span style="font-weight:500;color:#1E293B;">${escapeHtml(ptttTitle)}</span>` : ""}</div>
          ${renderPaymentLineHtml(paymentInfo.line1)}
          ${renderPaymentLineHtml(paymentInfo.line2)}
        </div>

        ${buildBankCalloutHtml(quote, tkTen, tkSo, paymentInfo)}

        ${
          diaDiemGiaoHang
            ? `<div class="meta-inline"><span class="terms-section-title">ĐỊA ĐIỂM GIAO HÀNG:</span> ${escapeHtml(diaDiemGiaoHang)}</div>`
            : ""
        }

        <div class="meta-inline">
          <span class="terms-section-title">HIỆU LỰC BÁO GIÁ:</span> Đến hết ngày <span class="validity-pill">${escapeHtml(validUntilText)}</span>
        </div>
      </div>

      <div class="closing-sign-wrap">
        <div class="closing-line">
          Rất mong nhận được sự hợp tác của ${partnerLabel}. Mọi thông tin chi tiết vui lòng liên hệ nhân viên phụ trách.
        </div>

        <table class="sign-table">
          <tr>
            <td style="width: 48%;">
              <div style="font-weight: 700; color: #153866;">Trân trọng,</div>
            </td>
            <td style="width: 52%; text-align: center;">
              <div style="font-style: italic; color: #334155;">${escapeHtml(diaDanhKy)}, ngày ${escapeHtml(dateParts.dd)} tháng ${escapeHtml(dateParts.mm)} năm ${escapeHtml(dateParts.yyyy)}</div>
              <div class="sign-dept">Phòng Kinh Doanh</div>
            </td>
          </tr>
        </table>
      </div>
    </div>
  </div>
</body>
</html>`;
  }

  function buildQuotationHTML(quote, settings) {
    const s = Object.assign({}, window.APP_CONFIG.DEFAULT_SETTINGS, settings || {});
    const totals = computeTotals(
      quote.items,
      quote.vatPercent != null ? quote.vatPercent : s.vat_percent,
      quote
    );

    if (quote.quoteType === "b2b") {
      return buildB2bQuotationHTML(quote, s, totals);
    }

    const dateParts = extractDateParts(quote.ngayBg);
    const dateText = formatDmy(quote.ngayBg);
    const validUntilText = formatDmy(quote.hieuLucDen);
    const greetingTarget = quote.tenKhachHang || quote.nguoiLienHe || "";
    const contactWithTel = [quote.nguoiLienHe, quote.telKh].map((v) => String(v || "").trim()).filter(Boolean).join(" - ");
    const imageTemplate = s.image_url_template || window.APP_CONFIG.IMAGE_URL_TEMPLATE;
    const hideVat = Boolean(totals.hideVat);
    const showDiscount = !quote.hideDiscount;
    const showRetailPrice = !quote.hideRetailPrice;
    const hiddenCount = (showRetailPrice ? 0 : 1) + (showDiscount ? 0 : 1);
    const totalCols = 12 - hiddenCount;

    // Standard mode: executive B2B proportion, balanced 12/11/10-column grid with adaptive numeric widths
    const baseSttW = hiddenCount === 0 ? 28 : 29;
    const baseMspW = hiddenCount === 0 ? 64 : 66;
    const baseBoW = hiddenCount === 0 ? 48 : 50;
    const baseHvW = hiddenCount === 0 ? 46 : 48;
    const baseDvtW = hiddenCount === 0 ? 32 : 33;
    const baseSlW = hiddenCount === 0 ? 36 : 38;
    const baseImgW = hiddenCount === 0 ? 100 : hiddenCount === 1 ? 116 : 136;
    const baseGiaLeW = showRetailPrice ? (hiddenCount === 0 ? 60 : 61) : 0;
    const baseCkW = showDiscount ? 38 : 0;
    const baseGiaBanW = hiddenCount === 0 ? 60 : 61;
    const baseTtW = hiddenCount === 0 ? 74 : 76;

    const stdSlStrs = totals.rows.map((r) => fmtInt(r.sl));
    stdSlStrs.push(fmtInt(totals.totalQty));
    const stdGiaLeStrs = totals.rows.map((r) => (r.giaLeDisplay > 0 ? fmtMoney(r.giaLeDisplay) : "-"));
    const stdGiaBanStrs = totals.rows.map((r) => (r.giaBanDisplay > 0 ? fmtMoney(r.giaBanDisplay) : "-"));
    const stdTtStrs = totals.rows.map((r) => (r.sl === 0 || r.thanhTienDisplay === 0 ? "-" : fmtMoney(r.thanhTienDisplay)));

    const STD_PAGE_CONTENT_PX = 722;
    const minTenW = 104;
    const stdFontCandidates = [7.5, 6.9, 6.4, 6.0];
    let stdLayout = null;

    for (let i = 0; i < stdFontCandidates.length; i++) {
      const fPt = stdFontCandidates[i];
      const padX = fPt < 7.5 ? 3 : 4;
      const regPadPx = padX * 2 + 1;
      const boldPadPx = padX * 2 + 4;

      const cSl = calcAdaptiveNumColPx(stdSlStrs, fPt, baseSlW, boldPadPx, true);
      const cGiaLe = showRetailPrice ? calcAdaptiveNumColPx(stdGiaLeStrs, fPt, baseGiaLeW, regPadPx, false) : 0;
      const cGiaBan = calcAdaptiveNumColPx(stdGiaBanStrs, fPt, baseGiaBanW, boldPadPx, true);
      const cTt = calcAdaptiveNumColPx(stdTtStrs, fPt, baseTtW, boldPadPx, true);

      let cImg = baseImgW;
      let cBo = baseBoW;
      let cHv = baseHvW;
      let cMsp = baseMspW;

      const fixedBeforeFlex = baseSttW + cMsp + cBo + cHv + baseDvtW + cSl + cImg + cGiaLe + baseCkW + cGiaBan + cTt;
      let overflow = fixedBeforeFlex - (STD_PAGE_CONTENT_PX - minTenW);
      if (overflow > 0) {
        const imgSave = Math.min(overflow, cImg - 80);
        if (imgSave > 0) {
          cImg -= imgSave;
          overflow -= imgSave;
        }
        const boSave = Math.min(overflow, cBo - 42);
        if (boSave > 0) {
          cBo -= boSave;
          overflow -= boSave;
        }
        const hvSave = Math.min(overflow, cHv - 40);
        if (hvSave > 0) {
          cHv -= hvSave;
          overflow -= hvSave;
        }
        const mspSave = Math.min(overflow, cMsp - 58);
        if (mspSave > 0) {
          cMsp -= mspSave;
          overflow -= mspSave;
        }
      }

      stdLayout = {
        numFontPt: `${fPt}pt`,
        numPadX: padX,
        sttW: baseSttW,
        mspW: cMsp,
        boW: cBo,
        hvW: cHv,
        dvtW: baseDvtW,
        slW: cSl,
        imgW: cImg,
        imgMaxW: Math.max(70, cImg - 10),
        imgMaxH: Math.max(66, Math.round((cImg - 10) * 0.88)),
        giaLeW: cGiaLe,
        ckW: baseCkW,
        giaBanW: cGiaBan,
        ttW: cTt
      };

      if (overflow <= 0) {
        break;
      }
    }

    const {
      numFontPt,
      numPadX,
      sttW,
      mspW,
      boW,
      hvW,
      dvtW,
      slW,
      imgW,
      imgMaxW,
      imgMaxH,
      giaLeW,
      ckW,
      giaBanW,
      ttW
    } = stdLayout;

    const stdColgroup = `
      <colgroup>
        <col style="width:${sttW}px;">
        <col style="width:${mspW}px;">
        <col>
        <col style="width:${boW}px;">
        <col style="width:${hvW}px;">
        <col style="width:${dvtW}px;">
        <col style="width:${slW}px;">
        <col style="width:${imgW}px;">${showRetailPrice ? `\n        <col style="width:${giaLeW}px;">` : ""}${showDiscount ? `\n        <col style="width:${ckW}px;">` : ""}
        <col style="width:${giaBanW}px;">
        <col style="width:${ttW}px;">
      </colgroup>`;

    const itemRowsHtml = totals.rows.length
      ? totals.rows
          .map((row) => {
            const imgSrc = row.hideImage
              ? ""
              : (row.customImage || (!row.isExternal && row.msp ? getImageUrl(row.msp, imageTemplate) : ""));
            const giaLeCell = showRetailPrice
              ? `\n            <td class="col-num">${row.giaLeDisplay > 0 ? fmtMoney(row.giaLeDisplay) : "-"}</td>`
              : "";
            const giaBanCell = row.giaBanDisplay > 0 ? fmtMoney(row.giaBanDisplay) : "-";
            const thanhTienCell = row.sl === 0 || row.thanhTienDisplay === 0 ? "-" : fmtMoney(row.thanhTienDisplay);
            const ckText = row.giaLe === 0 && row.ck === 0 ? "-" : fmtPercent(row.ck);
            const ckCell = showDiscount ? `\n            <td class="col-ck">${ckText}</td>` : "";
            return `
          <tr class="item-row">
            <td class="col-stt">${row.stt}</td>
            <td class="col-msp">${escapeHtml(row.msp || (row.isExternal ? "-" : ""))}</td>
            <td class="col-ten">${escapeHtml(row.ten || row.tenB2bDisplay || "")}</td>
            <td class="col-bo">${escapeHtml(row.bo)}</td>
            <td class="col-hv">${escapeHtml(row.hoaVan)}</td>
            <td class="col-dvt">${escapeHtml(row.dvt)}</td>
            <td class="col-sl">${fmtInt(row.sl)}</td>
            <td class="img-cell col-img">${
              imgSrc
                ? `<img src="${escapeHtml(imgSrc)}" referrerpolicy="no-referrer" alt="${escapeHtml(row.msp)}" onerror="this.style.display='none'">`
                : ""
            }</td>${giaLeCell}${ckCell}
            <td class="col-num col-strong">${giaBanCell}</td>
            <td class="col-num col-grand">${thanhTienCell}</td>
          </tr>`;
          })
          .join("\n")
      : `
          <tr class="item-row">
            <td colspan="${totalCols}" style="text-align:center;color:#64748B;padding:22px;">Chưa có sản phẩm trong báo giá</td>
          </tr>`;

    const rawStdGhiChu = quote.ghiChu != null
      ? quote.ghiChu
      : (hideVat ? "" : `Giá trên đã bao gồm VAT (${totals.vatRate}%).`);
    const ghiChuText = hideVat ? sanitizeNotesForHiddenVat(rawStdGhiChu) : rawStdGhiChu;
    const stdGhiChuHtml = renderMultilineNotesHtml(ghiChuText);
    const stdGiaLeHead = hideVat ? "GIÁ LẺ" : "GIÁ LẺ<br>(-VAT)";
    const stdGiaBanHead = hideVat ? "GIÁ BÁN" : "GIÁ BÁN<br>(-VAT)";
    const stdTtHead = hideVat ? "THÀNH TIỀN" : "THÀNH TIỀN<br>(-VAT)";
    const stdSummaryRowsHtml = hideVat
      ? `<tr class="grand-row">
          <td colspan="6" class="summary-label">TỔNG SỐ LƯỢNG</td>
          <td class="summary-qty">${fmtInt(totals.totalQty)}</td>
          <td colspan="${totalCols - 9}" class="summary-label">TỔNG TIỀN THANH TOÁN</td>
          <td colspan="2" class="summary-val">${fmtMoney(totals.grandTotal)}</td>
        </tr>`
      : `<tr class="summary-row">
          <td colspan="6" class="summary-label">TỔNG SỐ LƯỢNG</td>
          <td class="summary-qty">${fmtInt(totals.totalQty)}</td>
          <td colspan="${totalCols - 9}" class="summary-label">TỔNG TIỀN (CHƯA VAT)</td>
          <td colspan="2" class="summary-val">${fmtMoney(totals.subtotal)}</td>
        </tr>
        <tr class="summary-row">
          <td colspan="${totalCols - 2}" class="summary-label">THUẾ GTGT (VAT ${totals.vatRate}%)</td>
          <td colspan="2" class="summary-val">${fmtMoney(totals.vatAmount)}</td>
        </tr>
        <tr class="grand-row">
          <td colspan="${totalCols - 2}" class="summary-label">TỔNG TIỀN THANH TOÁN</td>
          <td colspan="2" class="summary-val">${fmtMoney(totals.grandTotal)}</td>
        </tr>`;
    const ptttTitle = quote.ptttTitle != null ? quote.ptttTitle : s.pttt_title;
    const ptttLine1 = quote.ptttLine1 != null ? quote.ptttLine1 : s.pttt_line1;
    const ptttLine2 = quote.ptttLine2 != null ? quote.ptttLine2 : s.pttt_line2;
    const { tkTen, tkSo } = resolveEffectiveBankDisplay(quote, s);
    const diaDiemGiaoHang = quote.diaDiemGiaoHang != null ? quote.diaDiemGiaoHang : s.dia_diem_giao_hang;
    const diaDanhKy = quote.diaDanhKy != null ? quote.diaDanhKy : s.dia_danh_ky;
    const paymentInfo = computePaymentBreakdown(quote, totals, ptttLine1, ptttLine2);
    const partnerLabel = quote.tenKhachHang
      ? `Quý khách hàng ${escapeHtml(quote.tenKhachHang)}`
      : "Quý khách hàng";

    return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Bảng Báo Giá - ${escapeHtml(quote.tenKhachHang || quote.soBg || "Minh Long I")}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:ital,wght@0,400;0,500;0,600;0,700;1,400&display=swap" rel="stylesheet">
  <style>
    ${buildSharedStyles()}
    .quote-table {
      font-size: 7.5pt;
    }
    .quote-table th {
      padding: 6px 3px;
      font-size: 7.3pt;
    }
    .quote-table td {
      padding: 6px 4px;
    }
    .quote-table .item-row td {
      padding-top: 9px;
      padding-bottom: 9px;
    }
    .col-stt { text-align: center; color: #475569; font-weight: 600; }
    .col-msp { text-align: center; white-space: nowrap; font-weight: 600; color: #334155; font-size: 7.1pt; letter-spacing: -0.01em; }
    .col-ten { text-align: left; font-weight: 600; color: #0F172A; padding: 6px 7px !important; line-height: 1.38; }
    .col-bo, .col-hv, .col-dvt { text-align: center; color: #334155; font-size: 7.2pt; line-height: 1.32; }
    .col-sl {
      text-align: center;
      font-weight: 700;
      color: #0F172A;
      white-space: nowrap;
      font-size: ${numFontPt};
      padding-left: ${numPadX}px !important;
      padding-right: ${numPadX}px !important;
    }
    .summary-qty {
      white-space: nowrap;
      font-size: ${numFontPt};
      padding-left: ${numPadX}px !important;
      padding-right: ${numPadX}px !important;
    }
    .col-img { padding: 5px !important; }
    .col-img img {
      max-width: ${imgMaxW}px;
      max-height: ${imgMaxH}px;
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
      margin: 0 auto;
    }
    .col-ck { text-align: center; white-space: nowrap; font-weight: 600; color: #153866; }
    .col-num {
      text-align: right;
      white-space: nowrap;
      color: #1E293B;
      font-size: ${numFontPt};
      padding-left: ${numPadX}px !important;
      padding-right: ${numPadX}px !important;
    }
    .col-strong { font-weight: 700; color: #0F172A; }
    .col-grand { font-weight: 700; color: #153866; }
  </style>
</head>
<body>
  <div class="page-wrap">
    ${buildLetterheadHtml(quote.headerUnit)}

    <div class="doc-title-wrap">
      <h1 class="doc-title">BẢNG BÁO GIÁ</h1>
    </div>

    <div class="info-card">
      <table class="info-box">
        <tr>
          <td class="info-label"><span class="lbl-flex"><span>Số báo giá</span><span>:</span></span></td>
          <td class="info-val-strong" style="width: 44%;">${escapeHtml(quote.soBg)}</td>
          <td class="info-label-right info-divider"><span class="lbl-flex"><span>Ngày lập</span><span>:</span></span></td>
          <td class="info-val">${escapeHtml(dateText)}</td>
        </tr>
        <tr>
          <td class="info-label"><span class="lbl-flex"><span>Khách hàng</span><span>:</span></span></td>
          <td class="info-val"><strong>${escapeHtml(quote.tenKhachHang)}</strong></td>
          <td class="info-label-right info-divider"><span class="lbl-flex"><span>Tên NVKD</span><span>:</span></span></td>
          <td class="info-val"><strong>${escapeHtml(quote.tenNvkd)}</strong></td>
        </tr>
        <tr>
          <td class="info-label"><span class="lbl-flex"><span>Địa chỉ</span><span>:</span></span></td>
          <td class="info-val">${escapeHtml(quote.diaChi)}</td>
          <td class="info-label-right info-divider"><span class="lbl-flex"><span>Điện thoại</span><span>:</span></span></td>
          <td class="info-val">${escapeHtml(quote.telNvkd)}</td>
        </tr>
        <tr>
          <td class="info-label"><span class="lbl-flex"><span>Người liên hệ</span><span>:</span></span></td>
          <td class="info-val">${escapeHtml(contactWithTel)}</td>
          <td class="info-label-right info-divider"><span class="lbl-flex"><span>Email</span><span>:</span></span></td>
          <td class="info-val">${escapeHtml(quote.emailNvkd)}</td>
        </tr>
      </table>
    </div>

    <div class="greeting">
      <div><strong>Kính gửi: <span class="greeting-target">${escapeHtml(greetingTarget)}</span></strong></div>
      <div>${
        quote.headerUnit && quote.headerUnit !== "minhlong"
          ? "Cảm ơn sự quan tâm của Quý khách đến sản phẩm sứ Minh Long I của Công ty chúng tôi."
          : "Cảm ơn sự quan tâm của Quý khách đến sản phẩm của Công ty TNHH Minh Long I."
      }</div>
      <div>Theo yêu cầu của Quý khách, chúng tôi trân trọng gửi bảng chào giá các sản phẩm sứ theo chi tiết như sau:</div>
    </div>

    <table class="quote-table">${stdColgroup}
      <thead>
        <tr>
          <th>STT</th>
          <th>MÃ HÀNG</th>
          <th>TÊN HÀNG</th>
          <th>BỘ</th>
          <th>HOA<br>VĂN</th>
          <th>ĐVT</th>
          <th>SL</th>
          <th>HÌNH ẢNH</th>${showRetailPrice ? `\n          <th>${stdGiaLeHead}</th>` : ""}${showDiscount ? "\n          <th>% CK</th>" : ""}
          <th>${stdGiaBanHead}</th>
          <th>${stdTtHead}</th>
        </tr>
      </thead>
      <tbody>
        ${itemRowsHtml}
        ${stdSummaryRowsHtml}
      </tbody>
    </table>

    <div class="terms-block">
      <div class="terms-grid">
        ${
          stdGhiChuHtml
            ? `<div class="terms-section">
          <div class="terms-section-title">GHI CHÚ:</div>
          ${stdGhiChuHtml}
        </div>`
            : ""
        }

        <div class="terms-section">
          <div class="terms-section-title">PHƯƠNG THỨC THANH TOÁN:${ptttTitle ? ` <span style="font-weight:500;color:#1E293B;">${escapeHtml(ptttTitle)}</span>` : ""}</div>
          ${renderPaymentLineHtml(paymentInfo.line1)}
          ${renderPaymentLineHtml(paymentInfo.line2)}
        </div>

        ${buildBankCalloutHtml(quote, tkTen, tkSo, paymentInfo)}

        ${
          diaDiemGiaoHang
            ? `<div class="meta-inline"><span class="terms-section-title">ĐỊA ĐIỂM GIAO HÀNG:</span> ${escapeHtml(diaDiemGiaoHang)}</div>`
            : ""
        }

        <div class="meta-inline">
          <span class="terms-section-title">HIỆU LỰC BÁO GIÁ:</span> Đến hết ngày <span class="validity-pill">${escapeHtml(validUntilText)}</span>
        </div>
      </div>

      <div class="closing-sign-wrap">
        <div class="closing-line">
          Rất mong nhận được sự hợp tác của ${partnerLabel}. Mọi thông tin chi tiết vui lòng liên hệ nhân viên phụ trách.
        </div>

        <table class="sign-table">
          <tr>
            <td style="width: 48%;">
              <div style="font-weight: 700; color: #153866;">Trân trọng,</div>
            </td>
            <td style="width: 52%; text-align: center;">
              <div style="font-style: italic; color: #334155;">${escapeHtml(diaDanhKy)}, ngày ${escapeHtml(dateParts.dd)} tháng ${escapeHtml(dateParts.mm)} năm ${escapeHtml(dateParts.yyyy)}</div>
              <div class="sign-dept">Phòng Kinh Doanh</div>
            </td>
          </tr>
        </table>
      </div>
    </div>
  </div>
</body>
</html>`;
  }

  window.QuotationTemplate = {
    computeTotals,
    computePaymentBreakdown,
    numberToVietnameseWords,
    composeB2bProductName,
    sanitizeNotesForHiddenVat,
    isCorporateBeneficiaryName,
    resolveEffectiveBankDisplay,
    buildQuotationHTML,
    getImageUrl,
    fmtMoney,
    fmtInt,
    formatDmy
  };
})();
