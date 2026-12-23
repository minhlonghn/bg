(function () {
  const tpl = window.QuotationTemplate;

  const FONT_NAME = "Arial";
  const NAVY_HEX = "FF153866";
  const SUB_NAVY_HEX = "FF214B82";
  const GRAND_BG_HEX = "FFEBF2FA";
  const INFO_BG_HEX = "FFF8FAFC";

  const THIN_SLATE = { style: "thin", color: { argb: "FFCBD5E1" } };
  const THIN_HEADER = { style: "thin", color: { argb: "FF35629E" } };
  const MED_NAVY = { style: "medium", color: { argb: NAVY_HEX } };

  function colLetter(colIdx1Based) {
    let n = colIdx1Based;
    let s = "";
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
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

  function parseDataUri(dataUri) {
    const m = /^data:image\/(png|jpeg|jpg);base64,(.+)$/i.exec(String(dataUri || ""));
    if (!m) return null;
    return {
      extension: m[1].toLowerCase() === "jpg" ? "jpeg" : m[1].toLowerCase(),
      base64: m[2]
    };
  }

  async function fetchProductImageViaScript(scriptUrl, msp) {
    if (!scriptUrl || !msp) return null;
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 6000) : null;
    try {
      const target = new URL(scriptUrl);
      target.searchParams.set("action", "image");
      target.searchParams.set("msp", msp);
      const res = await fetch(target.toString(), {
        method: "GET",
        redirect: "follow",
        signal: ctrl ? ctrl.signal : undefined
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (!data || !data.ok || !data.base64) return null;
      const ext = String(data.contentType || "").toLowerCase().includes("jpeg") ? "jpeg" : "png";
      return { base64: data.base64, extension: ext };
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function fetchImagesMap(rows, scriptUrl) {
    const map = new Map();
    if (!scriptUrl || !rows.length) return map;

    const uniqueMsps = Array.from(
      new Set(
        rows
          .filter((r) => !r.hideImage && !r.customImage && !r.isExternal)
          .map((r) => String(r.msp || "").trim())
          .filter(Boolean)
      )
    );
    const concurrency = 4;
    let cursor = 0;

    async function worker() {
      while (cursor < uniqueMsps.length) {
        const idx = cursor++;
        const msp = uniqueMsps[idx];
        const img = await fetchProductImageViaScript(scriptUrl, msp);
        if (img) map.set(msp, img);
      }
    }

    const workers = [];
    for (let i = 0; i < Math.min(concurrency, uniqueMsps.length); i++) {
      workers.push(worker());
    }
    await Promise.all(workers);
    return map;
  }

  function styleInfoCardRange(ws, r1, c1, r2, c2) {
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        const cell = ws.getCell(r, c);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: INFO_BG_HEX } };
        const border = {
          top: r === r1 ? MED_NAVY : THIN_SLATE,
          bottom: r === r2 ? THIN_SLATE : THIN_SLATE,
          left: c === c1 ? THIN_SLATE : undefined,
          right: c === c2 ? THIN_SLATE : undefined
        };
        cell.border = border;
      }
    }
  }

  function applyCellBorder(cell, borderObj) {
    cell.border = borderObj || {
      top: THIN_SLATE,
      left: THIN_SLATE,
      bottom: THIN_SLATE,
      right: THIN_SLATE
    };
  }

  function calcExcelNumWidth(formattedValues, minWidth) {
    let maxLen = 0;
    for (let i = 0; i < formattedValues.length; i++) {
      const len = String(formattedValues[i] == null ? "" : formattedValues[i]).length;
      if (len > maxLen) maxLen = len;
    }
    return Math.max(minWidth, Math.ceil(maxLen * 1.18) + 2);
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

  function writeCorporateLetterhead(wb, ws, totalCols, headerUnit) {
    const preset = getHeaderPreset(headerUnit);
    if (preset.key === "qrc") {
      const qrcParsed = parseDataUri(window.QRC_HEADER_DATA_URI);
      if (qrcParsed) {
        const approxSheetPx = (ws.columns || []).reduce(
          (sum, c) => sum + ((c && c.width) || 10) * 7.1,
          0
        );
        const imgW = Math.round(Math.max(660, Math.min(approxSheetPx - 10, 860)));
        const imgH = Math.round(imgW * (174 / 954));
        const rowH = Math.max(22, Math.ceil((imgH * 0.75 + 6) / 4));
        for (let r = 1; r <= 4; r++) {
          ws.getRow(r).height = rowH;
        }
        const qrcId = wb.addImage({
          base64: qrcParsed.base64,
          extension: qrcParsed.extension
        });
        ws.addImage(qrcId, {
          tl: { col: 0.05, row: 0.05 },
          ext: { width: imgW, height: imgH }
        });
        return;
      }
    }
    const lastColLetter = colLetter(totalCols);
    const logoParsed = parseDataUri(window.MINHLONG_LOGO_DATA_URI);
    const bannerParsed = parseDataUri(window.MINHLONG_HEADER_DATA_URI);
    const nameSize = String(preset.vnName || "").length > 34 ? 12 : 13.5;

    if (logoParsed) {
      ws.getRow(1).height = 20;
      ws.getRow(2).height = 16;
      ws.getRow(3).height = 14;
      ws.getRow(4).height = 15;

      const logoId = wb.addImage({
        base64: logoParsed.base64,
        extension: logoParsed.extension
      });
      ws.addImage(logoId, {
        tl: { col: 0.25, row: 0.12 },
        ext: { width: 68, height: 78 }
      });

      ws.mergeCells(`C1:${lastColLetter}1`);
      const c1 = ws.getCell("C1");
      c1.value = preset.vnName;
      c1.font = { name: FONT_NAME, size: nameSize, bold: true, color: { argb: NAVY_HEX } };
      c1.alignment = { horizontal: "center", vertical: "middle" };

      ws.mergeCells(`C2:${lastColLetter}2`);
      const c2 = ws.getCell("C2");
      c2.value = [preset.subTitle, preset.tagline].filter(Boolean).join("  •  ");
      c2.font = { name: FONT_NAME, size: 8, bold: true, color: { argb: "FF1E4B85" } };
      c2.alignment = { horizontal: "center", vertical: "middle" };

      ws.mergeCells(`C3:${lastColLetter}3`);
      const c3 = ws.getCell("C3");
      c3.value = preset.addr1 || "";
      c3.font = { name: FONT_NAME, size: 7.5, color: { argb: "FF334155" } };
      c3.alignment = { horizontal: "center", vertical: "middle" };

      ws.mergeCells(`C4:${lastColLetter}4`);
      const c4 = ws.getCell("C4");
      c4.value = preset.addr2 || "";
      c4.font = { name: FONT_NAME, size: 7.5, color: { argb: "FF334155" } };
      c4.alignment = { horizontal: "center", vertical: "middle" };

      for (let c = 1; c <= totalCols; c++) {
        ws.getCell(4, c).border = { bottom: MED_NAVY };
      }
      return;
    }

    for (let r = 1; r <= 4; r++) ws.getRow(r).height = 24;
    if (bannerParsed && preset.key === "minhlong") {
      const bannerId = wb.addImage({
        base64: bannerParsed.base64,
        extension: bannerParsed.extension
      });
      ws.addImage(bannerId, {
        tl: { col: 0.4, row: 0.1 },
        ext: { width: 685, height: 95 }
      });
    } else {
      ws.mergeCells(`A1:${lastColLetter}2`);
      const cell = ws.getCell("A1");
      cell.value = preset.vnName;
      cell.font = { name: FONT_NAME, size: nameSize, bold: true, color: { argb: NAVY_HEX } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
    }
  }

  function writePaymentLinesExcel(ws, startRow, totalCols, ptttTitle, paymentInfo, writeMergedLine) {
    let r = startRow;
    writeMergedLine(r++, {
      richText: [
        { text: "PHƯƠNG THỨC THANH TOÁN: ", font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } } },
        { text: String(ptttTitle || ""), font: { name: FONT_NAME, size: 8.5, color: { argb: "FF1E293B" } } }
      ]
    });

    [paymentInfo && paymentInfo.line1, paymentInfo && paymentInfo.line2].forEach((line) => {
      if (!line || !line.text) return;
      if (line.amount > 0 && line.token) {
        writeMergedLine(r++, {
          richText: [
            { text: `   ${line.before}`, font: { name: FONT_NAME, size: 8.5, color: { argb: "FF1E293B" } } },
            { text: `${line.token} (= ${tpl.fmtMoney(line.amount)} VNĐ)`, font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } } },
            { text: String(line.after || ""), font: { name: FONT_NAME, size: 8.5, color: { argb: "FF1E293B" } } }
          ]
        });
        if (line.words) {
          writeMergedLine(r++, `      Bằng chữ: ${line.words}.`, {
            height: 16,
            font: { name: FONT_NAME, size: 8.2, italic: true, color: { argb: "FF475569" } }
          });
        }
      } else {
        writeMergedLine(r++, `   ${line.text}`);
      }
    });

    return r;
  }

  function writeBankCalloutExcel(wb, ws, startRow, totalCols, quote, tkTen, tkSo, paymentInfo) {
    if (!tkTen && !tkSo) return startRow;

    let r = startRow + 1;
    const vqr = window.VietQR;
    const bankInfo = vqr && typeof vqr.resolveBankInfo === "function"
      ? vqr.resolveBankInfo(quote && quote.headerUnit, tkTen, tkSo)
      : null;

    const depAmt = paymentInfo && paymentInfo.depositAmount > 0 ? paymentInfo.depositAmount : 0;
    const depPct = (paymentInfo && paymentInfo.depositPercent) || 100;
    const depLabel = depPct < 100 ? `Số tiền tạm ứng (${depPct}%)` : `Số tiền thanh toán (${depPct}%)`;

    let memoText = "";
    let qrImg = null;
    if (bankInfo && vqr && typeof vqr.buildVietQrPayload === "function") {
      memoText = vqr.buildTransferMemo(quote, depPct);
      const payload = vqr.buildVietQrPayload({
        bankBin: bankInfo.bankBin,
        accountNo: bankInfo.accountNo,
        amount: depAmt,
        addInfo: memoText
      });
      if (payload && typeof vqr.renderQrImageForExcel === "function") {
        qrImg = vqr.renderQrImageForExcel(payload);
      }
    }

    const beneficiaryLabel =
      typeof tpl.isCorporateBeneficiaryName === "function" && !tpl.isCorporateBeneficiaryName(tkTen)
        ? "Chủ tài khoản"
        : "Đơn vị thụ hưởng";
    const lines = [
      { text: "THÔNG TIN CHUYỂN KHOẢN:", font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } } }
    ];
    if (tkTen) lines.push({ text: `   • ${beneficiaryLabel}: ${tkTen}`, font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: "FF0F172A" } } });
    if (tkSo) lines.push({ text: `   • Số tài khoản: ${tkSo}`, font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: "FF0F172A" } } });
    if (qrImg && depAmt > 0) {
      lines.push({
        text: `   • ${depLabel}: ${tpl.fmtMoney(depAmt)} VNĐ`,
        font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } }
      });
    }
    if (qrImg && memoText) {
      lines.push({
        text: `   • Nội dung CK (QR): ${memoText}`,
        font: { name: FONT_NAME, size: 8.2, color: { argb: "FF334155" } }
      });
    }

    if (qrImg) {
      while (lines.length < 5) {
        lines.push({ text: "", font: { name: FONT_NAME, size: 8.5, color: { argb: "FF1E293B" } } });
      }
    }

    const qrCols = qrImg ? (totalCols >= 8 ? 2 : 1) : 0;
    const textEndCol = totalCols - qrCols;
    const firstRow = r;
    const lastRow = r + lines.length - 1;

    lines.forEach((item, idx) => {
      const rowNum = firstRow + idx;
      ws.mergeCells(rowNum, 1, rowNum, textEndCol);
      ws.getRow(rowNum).height = qrImg ? 19 : 17;
      const cell = ws.getCell(rowNum, 1);
      cell.value = item.text;
      cell.font = item.font;
      cell.alignment = { horizontal: "left", vertical: "middle", wrapText: true };

      for (let c = 1; c <= textEndCol; c++) {
        const sc = ws.getCell(rowNum, c);
        sc.fill = { type: "pattern", pattern: "solid", fgColor: { argb: INFO_BG_HEX } };
        sc.border = {
          left: c === 1 ? MED_NAVY : undefined,
          right: !qrImg && c === textEndCol ? THIN_SLATE : undefined,
          top: idx === 0 ? THIN_SLATE : undefined,
          bottom: idx === lines.length - 1 ? THIN_SLATE : undefined
        };
      }
    });

    if (qrImg) {
      const qrStartCol = textEndCol + 1;
      ws.mergeCells(firstRow, qrStartCol, lastRow, totalCols);
      for (let rr = firstRow; rr <= lastRow; rr++) {
        for (let cc = qrStartCol; cc <= totalCols; cc++) {
          const qc = ws.getCell(rr, cc);
          qc.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
          qc.border = {
            left: cc === qrStartCol ? THIN_SLATE : undefined,
            right: cc === totalCols ? THIN_SLATE : undefined,
            top: rr === firstRow ? THIN_SLATE : undefined,
            bottom: rr === lastRow ? THIN_SLATE : undefined
          };
        }
      }
      const qrImgId = wb.addImage({
        base64: qrImg.base64,
        extension: qrImg.extension
      });
      ws.addImage(qrImgId, {
        tl: { col: qrStartCol - 1 + 0.15, row: firstRow - 1 + 0.12 },
        ext: { width: 92, height: 92 }
      });
    }

    return lastRow + 1;
  }

  async function buildB2bWorkbookBuffer(ExcelJS, quote, s, totals, imagesMap, imageTemplate) {
    const wb = new ExcelJS.Workbook();
    wb.creator = "Minh Long I Quotation App";
    wb.created = new Date();

    const ws = wb.addWorksheet("Bao Gia B2B", {
      views: [{ showGridLines: false }],
      pageSetup: {
        paperSize: 9,
        orientation: "portrait",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: {
          left: 0.35,
          right: 0.35,
          top: 0.35,
          bottom: 0.35,
          header: 0.2,
          footer: 0.2
        }
      }
    });

    const hideVat = Boolean(totals.hideVat);
    const showDiscount = !quote.hideDiscount;
    const showRetailPrice = !quote.hideRetailPrice;
    const showRowTotalWithVat = Boolean(quote.b2bOptionsMode) && !hideVat;
    const showGiaIn = totals.showGiaIn;
    const showGiaHop = totals.showGiaHop;
    const showGiaTui = totals.showGiaTui;
    const hasExtraFees = totals.hasExtraFees;

    // Large HÌNH ẢNH column (width 23), compact SẢN PHẨM column (width 21), dynamic numeric widths to avoid ###
    const b2bGiaLeW = showRetailPrice ? calcExcelNumWidth(totals.rows.map((r) => tpl.fmtMoney(r.giaLeCoVat)), 14) : 0;
    const b2bGiaBanW = calcExcelNumWidth(
      totals.rows.map((r) => {
        const base = tpl.fmtMoney(r.giaBanDisplay);
        const ckVal = Number(Number(r.ck || 0).toFixed(2));
        return showDiscount && ckVal > 0 ? `${base} (-${ckVal}%)` : base;
      }),
      14.5
    );
    const b2bGiaInW = calcExcelNumWidth(totals.rows.map((r) => tpl.fmtMoney(r.giaInDisplay)), 12);
    const b2bGiaHopW = calcExcelNumWidth(totals.rows.map((r) => tpl.fmtMoney(r.giaHopDisplay)), 12);
    const b2bGiaTuiW = calcExcelNumWidth(totals.rows.map((r) => tpl.fmtMoney(r.giaTuiDisplay)), 12);
    const b2bDonGiaW = calcExcelNumWidth(totals.rows.map((r) => tpl.fmtMoney(r.donGiaB2bDisplay)), 13.5);
    const b2bSlW = calcExcelNumWidth(totals.rows.map((r) => tpl.fmtInt(r.sl)), 9);
    const b2bTtW = calcExcelNumWidth(
      totals.rows
        .map((r) => tpl.fmtMoney(r.thanhTienDisplay))
        .concat(
          showRowTotalWithVat
            ? [tpl.fmtMoney(totals.subtotal)]
            : [tpl.fmtMoney(hideVat ? totals.itemsDisplaySubtotal : totals.subtotal), tpl.fmtMoney(totals.grandTotal)]
        ),
      showRowTotalWithVat ? 15 : 16
    );
    const b2bTcW = showRowTotalWithVat
      ? calcExcelNumWidth(
          totals.rows.map((r) => tpl.fmtMoney(r.tongCongCoVat)).concat([tpl.fmtMoney(totals.grandTotal)]),
          16
        )
      : 0;

    const colDefs = [
      { key: "stt", width: 5 },
      { key: "sp", width: 21 },
      { key: "img", width: 23 },
      { key: "dvt", width: 6.5 }
    ];
    if (showRetailPrice) colDefs.push({ key: "giaLe", width: b2bGiaLeW });
    colDefs.push({ key: "giaBan", width: b2bGiaBanW });
    if (hasExtraFees) {
      if (showGiaIn) colDefs.push({ key: "giaIn", width: b2bGiaInW });
      if (showGiaHop) colDefs.push({ key: "giaHop", width: b2bGiaHopW });
      if (showGiaTui) colDefs.push({ key: "giaTui", width: b2bGiaTuiW });
      colDefs.push({ key: "donGia", width: b2bDonGiaW });
    }
    colDefs.push(
      { key: "sl", width: b2bSlW },
      { key: "thanhTien", width: b2bTtW }
    );
    if (showRowTotalWithVat) colDefs.push({ key: "tongCong", width: b2bTcW });

    ws.columns = colDefs.map((c) => ({ width: c.width }));
    const totalCols = colDefs.length;
    const lastColLetter = colLetter(totalCols);

    const idxOf = (k) => colDefs.findIndex((c) => c.key === k) + 1;
    const colGiaLe = showRetailPrice ? idxOf("giaLe") : 0;
    const colGiaBan = idxOf("giaBan");
    const colDonGia = hasExtraFees ? idxOf("donGia") : colGiaBan;
    const colSl = idxOf("sl");
    const colThanhTien = idxOf("thanhTien");
    const colTongCong = showRowTotalWithVat ? idxOf("tongCong") : 0;

    // 1. Corporate Letterhead (Rows 1..4)
    writeCorporateLetterhead(wb, ws, totalCols, quote.headerUnit);
    ws.getRow(5).height = 8;

    // 2. Document Title (Row 6)
    ws.mergeCells(`A6:${lastColLetter}6`);
    ws.getRow(6).height = 26;
    const titleCell = ws.getCell("A6");
    titleCell.value = "BẢNG BÁO GIÁ";
    titleCell.font = { name: FONT_NAME, size: 15.5, bold: true, color: { argb: NAVY_HEX } };
    titleCell.alignment = { horizontal: "center", vertical: "middle" };

    ws.getRow(7).height = 6;

    // 3. Info Card (Rows 8..11)
    const dateText = tpl.formatDmy(quote.ngayBg);
    const contactWithTel = [quote.nguoiLienHe, quote.telKh].map((v) => String(v || "").trim()).filter(Boolean).join(" - ");
    const infoRows = [
      ["Số báo giá:", quote.soBg || "", "QLKH:", quote.tenNvkd || ""],
      ["Khách hàng:", quote.tenKhachHang || "", "Điện thoại:", quote.telNvkd || ""],
      ["Người liên hệ:", contactWithTel, "Email:", quote.emailNvkd || ""],
      ["Địa chỉ:", quote.diaChi || "", "Ngày lập:", dateText]
    ];

    const rightLblCol = Math.max(5, totalCols - 3);
    infoRows.forEach((pair, idx) => {
      const r = 8 + idx;
      ws.getRow(r).height = 19;
      ws.mergeCells(r, 1, r, 2);
      ws.mergeCells(r, 3, r, rightLblCol - 1);
      ws.mergeCells(r, rightLblCol + 1, r, totalCols);

      const cLeftLbl = ws.getCell(r, 1);
      cLeftLbl.value = pair[0];
      cLeftLbl.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: "FF334155" } };
      cLeftLbl.alignment = { horizontal: "right", vertical: "middle" };

      const cLeftVal = ws.getCell(r, 3);
      cLeftVal.value = pair[1];
      cLeftVal.font = {
        name: FONT_NAME,
        size: 8.5,
        bold: idx <= 1,
        color: { argb: idx === 0 ? NAVY_HEX : "FF0F172A" }
      };
      cLeftVal.alignment = { horizontal: "left", vertical: "middle", wrapText: true };

      const cRightLbl = ws.getCell(r, rightLblCol);
      cRightLbl.value = pair[2];
      cRightLbl.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: "FF334155" } };
      cRightLbl.alignment = { horizontal: "right", vertical: "middle" };

      const cRightVal = ws.getCell(r, rightLblCol + 1);
      cRightVal.value = pair[3];
      cRightVal.font = { name: FONT_NAME, size: 8.5, bold: idx === 0, color: { argb: "FF0F172A" } };
      cRightVal.alignment = { horizontal: "left", vertical: "middle", wrapText: true };
    });
    styleInfoCardRange(ws, 8, 1, 11, totalCols);
    for (let r = 8; r <= 11; r++) {
      const divCell = ws.getCell(r, rightLblCol);
      divCell.border = Object.assign({}, divCell.border || {}, { left: THIN_SLATE });
    }

    ws.getRow(12).height = 8;

    // 4. Greeting (Rows 13..15)
    const greetingTarget = quote.tenKhachHang || quote.nguoiLienHe || "";
    ws.mergeCells(`A13:${lastColLetter}13`);
    ws.getRow(13).height = 17;
    ws.getCell("A13").value = {
      richText: [
        { text: "Kính gửi: ", font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: "FF0F172A" } } },
        { text: greetingTarget, font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } } }
      ]
    };

    ws.mergeCells(`A14:${lastColLetter}14`);
    ws.getRow(14).height = 17;
    ws.getCell("A14").value =
      quote.headerUnit && quote.headerUnit !== "minhlong"
        ? "Cảm ơn sự quan tâm của Quý khách đến sản phẩm sứ Minh Long I của Công ty chúng tôi."
        : "Cảm ơn sự quan tâm của Quý khách đến sản phẩm của Công ty TNHH Minh Long I.";
    ws.getCell("A14").font = { name: FONT_NAME, size: 8.5, color: { argb: "FF1E293B" } };

    ws.mergeCells(`A15:${lastColLetter}15`);
    ws.getRow(15).height = 17;
    ws.getCell("A15").value = "Theo yêu cầu của Quý khách, chúng tôi trân trọng gửi bảng chào giá chi tiết như sau:";
    ws.getCell("A15").font = { name: FONT_NAME, size: 8.5, color: { argb: "FF1E293B" } };

    ws.getRow(16).height = 6;

    // 5. Table Header (1-row if no extra fees, 2-row if extra fees exist)
    const styleHeaderCell = (cell, text, bgHex = NAVY_HEX) => {
      if (text !== undefined) cell.value = text;
      cell.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bgHex } };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.border = {
        top: MED_NAVY,
        bottom: MED_NAVY,
        left: THIN_HEADER,
        right: THIN_HEADER
      };
    };

    let firstItemRow;
    if (hasExtraFees) {
      const hRow1 = 17;
      const hRow2 = 18;
      ws.getRow(hRow1).height = 20;
      ws.getRow(hRow2).height = 24;

      const topRowspans = [
        [1, "STT"],
        [2, "SẢN PHẨM"],
        [3, "HÌNH ẢNH"],
        [4, "ĐVT"]
      ];
      if (showRetailPrice) topRowspans.push([colGiaLe, hideVat ? "GIÁ BÁN LẺ" : "GIÁ BÁN LẺ\n(+VAT)"]);
      topRowspans.push(
        [colSl, "SỐ\nLƯỢNG"],
        [colThanhTien, hideVat ? "THÀNH TIỀN" : "THÀNH TIỀN\n(-VAT)"]
      );
      if (showRowTotalWithVat) topRowspans.push([colTongCong, "TỔNG CỘNG\n(+VAT)"]);

      topRowspans.forEach(([c, label]) => {
        ws.mergeCells(hRow1, c, hRow2, c);
        styleHeaderCell(ws.getCell(hRow1, c), label, NAVY_HEX);
        styleHeaderCell(ws.getCell(hRow2, c), undefined, NAVY_HEX);
      });

      ws.mergeCells(hRow1, colGiaBan, hRow1, colDonGia);
      for (let c = colGiaBan; c <= colDonGia; c++) {
        styleHeaderCell(ws.getCell(hRow1, c), c === colGiaBan ? (hideVat ? "GIÁ BÁN" : "GIÁ BÁN (-VAT)") : undefined, NAVY_HEX);
      }

      styleHeaderCell(ws.getCell(hRow2, colGiaBan), "GIÁ SP", SUB_NAVY_HEX);
      let feeCursor = colGiaBan + 1;
      if (showGiaIn) styleHeaderCell(ws.getCell(hRow2, feeCursor++), "PHÍ IN", SUB_NAVY_HEX);
      if (showGiaHop) styleHeaderCell(ws.getCell(hRow2, feeCursor++), "LÀM HỘP", SUB_NAVY_HEX);
      if (showGiaTui) styleHeaderCell(ws.getCell(hRow2, feeCursor++), "LÀM TÚI", SUB_NAVY_HEX);
      styleHeaderCell(ws.getCell(hRow2, colDonGia), "ĐƠN GIÁ", SUB_NAVY_HEX);

      firstItemRow = 19;
    } else {
      const hRow = 17;
      ws.getRow(hRow).height = 30;
      const singleHeaders = [
        [1, "STT"],
        [2, "SẢN PHẨM"],
        [3, "HÌNH ẢNH"],
        [4, "ĐVT"]
      ];
      if (showRetailPrice) singleHeaders.push([colGiaLe, hideVat ? "GIÁ BÁN LẺ" : "GIÁ BÁN LẺ\n(+VAT)"]);
      singleHeaders.push(
        [colGiaBan, hideVat ? "GIÁ BÁN" : "GIÁ BÁN\n(-VAT)"],
        [colSl, "SỐ\nLƯỢNG"],
        [colThanhTien, hideVat ? "THÀNH TIỀN" : "THÀNH TIỀN\n(-VAT)"]
      );
      if (showRowTotalWithVat) singleHeaders.push([colTongCong, "TỔNG CỘNG\n(+VAT)"]);
      singleHeaders.forEach(([c, label]) => styleHeaderCell(ws.getCell(hRow, c), label, NAVY_HEX));
      firstItemRow = 18;
    }

    // 6. Item Rows (Tall 88pt rows for large maquette photos!)
    let currentRow = firstItemRow;
    let embeddedImages = 0;

    if (totals.rows.length === 0) {
      ws.mergeCells(currentRow, 1, currentRow, totalCols);
      ws.getRow(currentRow).height = 26;
      const emptyCell = ws.getCell(currentRow, 1);
      emptyCell.value = "Chưa có sản phẩm trong báo giá B2B";
      emptyCell.font = { name: FONT_NAME, size: 8.5, italic: true, color: { argb: "FF64748B" } };
      emptyCell.alignment = { horizontal: "center", vertical: "middle" };
      for (let c = 1; c <= totalCols; c++) applyCellBorder(ws.getCell(currentRow, c));
      currentRow++;
    } else {
      const lGiaBan = colLetter(colGiaBan);
      const lBeforeDonGia = colLetter(colDonGia - 1);
      const lEffectiveUnit = colLetter(colDonGia);
      const lSl = colLetter(colSl);
      const lThanhTien = colLetter(colThanhTien);

      totals.rows.forEach((row) => {
        const r = currentRow++;
        ws.getRow(r).height = 88;

        const cStt = ws.getCell(r, 1);
        cStt.value = row.stt;
        cStt.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: "FF475569" } };
        cStt.alignment = { horizontal: "center", vertical: "middle" };

        const cSp = ws.getCell(r, 2);
        cSp.value = String(row.tenB2bDisplay || row.ten || row.msp || "");
        cSp.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: "FF0F172A" } };
        cSp.alignment = { horizontal: "left", vertical: "middle", wrapText: true };

        const cImg = ws.getCell(r, 3);
        const mspKey = String(row.msp || "").trim();
        if (!row.hideImage) {
          const customImg = row.customImage ? parseDataUri(row.customImage) : null;
          const imgData = customImg || (!row.isExternal && mspKey ? imagesMap.get(mspKey) : null);
          if (imgData) {
            const imgId = wb.addImage({
              base64: imgData.base64,
              extension: imgData.extension
            });
            ws.addImage(imgId, {
              tl: { col: 2.08, row: r - 1 + 0.06 },
              ext: { width: 136, height: 106 }
            });
            embeddedImages++;
          } else if (!row.isExternal && mspKey) {
            const url = tpl.getImageUrl(mspKey, imageTemplate);
            cImg.value = { text: "Xem ảnh", hyperlink: url };
            cImg.font = { name: FONT_NAME, size: 8, color: { argb: "FF0A4A8A" }, underline: true };
            cImg.alignment = { horizontal: "center", vertical: "middle" };
          }
        }

        const cDvt = ws.getCell(r, 4);
        cDvt.value = String(row.dvt || "");
        cDvt.font = { name: FONT_NAME, size: 8.5 };
        cDvt.alignment = { horizontal: "center", vertical: "middle" };

        if (showRetailPrice) {
          const cGiaLe = ws.getCell(r, colGiaLe);
          cGiaLe.value = Number(row.giaLeCoVat) || 0;
          cGiaLe.numFmt = '#,##0;-#,##0;"-"';
          cGiaLe.font = { name: FONT_NAME, size: 8.5 };
          cGiaLe.alignment = { horizontal: "right", vertical: "middle" };
        }

        const ckVal = Number(Number(row.ck || 0).toFixed(2));
        const cGiaBan = ws.getCell(r, colGiaBan);
        cGiaBan.value = Number(row.giaBanDisplay) || 0;
        cGiaBan.numFmt = showDiscount && ckVal > 0
          ? `#,##0" (-${ckVal}%)";-#,##0;"-"`
          : '#,##0;-#,##0;"-"';
        cGiaBan.font = { name: FONT_NAME, size: 8.5, bold: !hasExtraFees };
        cGiaBan.alignment = { horizontal: "right", vertical: "middle", wrapText: true };

        if (hasExtraFees) {
          let fCol = colGiaBan + 1;
          if (showGiaIn) {
            const cell = ws.getCell(r, fCol++);
            cell.value = Number(row.giaInDisplay) || 0;
            cell.numFmt = '#,##0;-#,##0;"-"';
            cell.font = { name: FONT_NAME, size: 8.5 };
            cell.alignment = { horizontal: "right", vertical: "middle" };
          }
          if (showGiaHop) {
            const cell = ws.getCell(r, fCol++);
            cell.value = Number(row.giaHopDisplay) || 0;
            cell.numFmt = '#,##0;-#,##0;"-"';
            cell.font = { name: FONT_NAME, size: 8.5 };
            cell.alignment = { horizontal: "right", vertical: "middle" };
          }
          if (showGiaTui) {
            const cell = ws.getCell(r, fCol++);
            cell.value = Number(row.giaTuiDisplay) || 0;
            cell.numFmt = '#,##0;-#,##0;"-"';
            cell.font = { name: FONT_NAME, size: 8.5 };
            cell.alignment = { horizontal: "right", vertical: "middle" };
          }

          const cDonGia = ws.getCell(r, colDonGia);
          cDonGia.value = { formula: `SUM(${lGiaBan}${r}:${lBeforeDonGia}${r})`, result: row.donGiaB2bDisplay };
          cDonGia.numFmt = '#,##0;-#,##0;"-"';
          cDonGia.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: "FF0F172A" } };
          cDonGia.alignment = { horizontal: "right", vertical: "middle" };
        }

        const cSl = ws.getCell(r, colSl);
        cSl.value = Number(row.sl) || 0;
        cSl.numFmt = "#,##0";
        cSl.font = { name: FONT_NAME, size: 8.5, bold: true };
        cSl.alignment = { horizontal: "center", vertical: "middle" };

        const cTt = ws.getCell(r, colThanhTien);
        cTt.value = { formula: `${lEffectiveUnit}${r}*${lSl}${r}`, result: row.thanhTienDisplay };
        cTt.numFmt = '#,##0;-#,##0;"-"';
        cTt.font = showRowTotalWithVat
          ? { name: FONT_NAME, size: 8.5 }
          : { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } };
        cTt.alignment = { horizontal: "right", vertical: "middle" };

        if (showRowTotalWithVat) {
          const cTc = ws.getCell(r, colTongCong);
          cTc.value = {
            formula: `ROUND(${lThanhTien}${r}*(1+${totals.vatRate}/100),0)`,
            result: row.tongCongCoVat
          };
          cTc.numFmt = '#,##0;-#,##0;"-"';
          cTc.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } };
          cTc.alignment = { horizontal: "right", vertical: "middle" };
        }

        for (let c = 1; c <= totalCols; c++) applyCellBorder(ws.getCell(r, c));
      });
    }

    const lastItemRow = currentRow - 1;
    const hasItems = totals.rows.length > 0;
    const lThanhTien = colLetter(colThanhTien);

    // 7. Summary Rows
    const writeSummaryRow = (label, valOrFormula, isGrand = false) => {
      const r = currentRow++;
      ws.getRow(r).height = isGrand ? 24 : 20;
      ws.mergeCells(r, 1, r, totalCols - 1);

      const cLbl = ws.getCell(r, 1);
      cLbl.value = label;
      cLbl.font = {
        name: FONT_NAME,
        size: isGrand ? 9 : 8.5,
        bold: true,
        color: { argb: isGrand ? NAVY_HEX : "FF1E293B" }
      };
      cLbl.alignment = { horizontal: "right", vertical: "middle" };

      const cVal = ws.getCell(r, totalCols);
      cVal.value = valOrFormula;
      cVal.numFmt = "#,##0";
      cVal.font = {
        name: FONT_NAME,
        size: isGrand ? 9.5 : 8.5,
        bold: true,
        color: { argb: isGrand ? NAVY_HEX : "FF0F172A" }
      };
      cVal.alignment = { horizontal: "right", vertical: "middle" };

      for (let c = 1; c <= totalCols; c++) {
        const cell = ws.getCell(r, c);
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: isGrand ? GRAND_BG_HEX : INFO_BG_HEX }
        };
        cell.border = {
          top: isGrand ? MED_NAVY : THIN_SLATE,
          bottom: isGrand ? MED_NAVY : THIN_SLATE,
          left: THIN_SLATE,
          right: THIN_SLATE
        };
      }
      return r;
    };

    if (quote.b2bOptionsMode) {
      if (totals.shippingFeeDisplay > 0) {
        writeSummaryRow(
          hideVat ? "PHÍ VẬN CHUYỂN" : "PHÍ VẬN CHUYỂN (CHƯA VAT)",
          totals.shippingFeeDisplay,
          false
        );
      }
    } else if (hideVat) {
      const valColLetter = colLetter(totalCols);
      if (totals.shippingFeeDisplay > 0) {
        const itemsRow = writeSummaryRow(
          "TIỀN HÀNG",
          hasItems
            ? { formula: `SUM(${lThanhTien}${firstItemRow}:${lThanhTien}${lastItemRow})`, result: totals.itemsDisplaySubtotal }
            : 0
        );
        const shipRow = writeSummaryRow("PHÍ VẬN CHUYỂN", totals.shippingFeeDisplay);
        writeSummaryRow(
          "TỔNG GIÁ TRỊ THANH TOÁN",
          { formula: `${valColLetter}${itemsRow}+${valColLetter}${shipRow}`, result: totals.grandTotal },
          true
        );
      } else {
        writeSummaryRow(
          "TỔNG GIÁ TRỊ THANH TOÁN",
          hasItems
            ? { formula: `SUM(${lThanhTien}${firstItemRow}:${lThanhTien}${lastItemRow})`, result: totals.grandTotal }
            : 0,
          true
        );
      }
    } else {
      const valColLetter = colLetter(totalCols);
      let sumRow;
      if (totals.shippingFee > 0) {
        const itemsRow = writeSummaryRow(
          "TIỀN HÀNG (CHƯA VAT)",
          hasItems
            ? { formula: `SUM(${lThanhTien}${firstItemRow}:${lThanhTien}${lastItemRow})`, result: totals.itemsSubtotal }
            : 0
        );
        const shipRow = writeSummaryRow("PHÍ VẬN CHUYỂN (CHƯA VAT)", totals.shippingFee);
        sumRow = writeSummaryRow("THÀNH TIỀN (CHƯA VAT)", {
          formula: `${valColLetter}${itemsRow}+${valColLetter}${shipRow}`,
          result: totals.subtotal
        });
      } else {
        sumRow = writeSummaryRow(
          "THÀNH TIỀN (CHƯA VAT)",
          hasItems
            ? { formula: `SUM(${lThanhTien}${firstItemRow}:${lThanhTien}${lastItemRow})`, result: totals.subtotal }
            : 0
        );
      }
      const vatRow = writeSummaryRow(`THUẾ GTGT (VAT ${totals.vatRate}%)`, {
        formula: `ROUND(${valColLetter}${sumRow}*${totals.vatRate}/100,0)`,
        result: totals.vatAmount
      });
      writeSummaryRow(
        "TỔNG GIÁ TRỊ THANH TOÁN",
        { formula: `${valColLetter}${sumRow}+${valColLetter}${vatRow}`, result: totals.grandTotal },
        true
      );
    }

    // 8. Footer Terms Block
    const b2bDef = window.APP_CONFIG.B2B_DEFAULTS || {};
    const rawB2bGhiChu = quote.ghiChu != null && quote.ghiChu !== ""
      ? quote.ghiChu
      : (b2bDef.ghi_chu || `- Báo giá trên đã bao gồm chi phí in ấn & VAT (${totals.vatRate}%).`);
    const ghiChuText = hideVat && typeof tpl.sanitizeNotesForHiddenVat === "function"
      ? tpl.sanitizeNotesForHiddenVat(rawB2bGhiChu)
      : rawB2bGhiChu;
    const ptttTitle = quote.ptttTitle != null ? quote.ptttTitle : "";
    const ptttLine1 = quote.ptttLine1 != null ? quote.ptttLine1 : (b2bDef.pttt_line1 || "");
    const ptttLine2 = quote.ptttLine2 != null ? quote.ptttLine2 : (b2bDef.pttt_line2 || "");
    const { tkTen, tkSo } = typeof tpl.resolveEffectiveBankDisplay === "function"
      ? tpl.resolveEffectiveBankDisplay(quote, s)
      : { tkTen: quote.tkTen != null ? quote.tkTen : "", tkSo: quote.tkSo != null ? quote.tkSo : "" };
    const diaDiemGiaoHang = quote.diaDiemGiaoHang != null ? quote.diaDiemGiaoHang : "";
    const diaDanhKy = quote.diaDanhKy || b2bDef.dia_danh_ky || "Hà Nội";
    const validUntilText = tpl.formatDmy(quote.hieuLucDen);
    const dateParts = extractDateParts(quote.ngayBg);
    const partnerLabel = quote.tenKhachHang
      ? `Quý khách hàng ${quote.tenKhachHang}`
      : "Quý khách hàng";

    let r = currentRow + 1;
    const writeMergedLine = (rowNum, richOrText, opts = {}) => {
      ws.mergeCells(rowNum, 1, rowNum, totalCols);
      ws.getRow(rowNum).height = opts.height || 17;
      const cell = ws.getCell(rowNum, 1);
      cell.value = richOrText;
      if (!richOrText || typeof richOrText === "string") {
        cell.font = Object.assign({ name: FONT_NAME, size: 8.5, color: { argb: "FF1E293B" } }, opts.font || {});
      }
      cell.alignment = { horizontal: "left", vertical: "middle", wrapText: true };
    };

    const ghiChuLines = String(ghiChuText || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (ghiChuLines.length) {
      writeMergedLine(r++, "GHI CHÚ:", { font: { bold: true, color: { argb: NAVY_HEX } } });
      ghiChuLines.forEach((line) => writeMergedLine(r++, `   ${line}`));
      r++;
    }

    const paymentInfo = tpl.computePaymentBreakdown(quote, totals, ptttLine1, ptttLine2);
    r = writePaymentLinesExcel(ws, r, totalCols, ptttTitle, paymentInfo, writeMergedLine);
    r = writeBankCalloutExcel(wb, ws, r, totalCols, quote, tkTen, tkSo, paymentInfo);

    if (diaDiemGiaoHang) {
      writeMergedLine(r++, {
        richText: [
          { text: "ĐỊA ĐIỂM GIAO HÀNG: ", font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } } },
          { text: String(diaDiemGiaoHang), font: { name: FONT_NAME, size: 8.5, color: { argb: "FF1E293B" } } }
        ]
      });
    }

    writeMergedLine(r++, {
      richText: [
        { text: "HIỆU LỰC BÁO GIÁ: ", font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } } },
        { text: "Đến hết ngày ", font: { name: FONT_NAME, size: 8.5, color: { argb: "FF1E293B" } } },
        { text: String(validUntilText || ""), font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } } }
      ]
    });

    writeMergedLine(
      r++,
      `Rất mong nhận được sự hợp tác của ${partnerLabel}. Mọi thông tin chi tiết vui lòng liên hệ nhân viên phụ trách.`,
      { height: 20 }
    );

    r++;
    ws.getRow(r).height = 19;
    const midCol = Math.floor(totalCols / 2);
    ws.mergeCells(r, 1, r, midCol);
    const cSignLeft = ws.getCell(r, 1);
    cSignLeft.value = "Trân trọng,";
    cSignLeft.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } };
    cSignLeft.alignment = { horizontal: "left", vertical: "middle" };

    ws.mergeCells(r, midCol + 1, r, totalCols);
    const cSignRight = ws.getCell(r, midCol + 1);
    cSignRight.value = `${diaDanhKy}, ngày ${dateParts.dd} tháng ${dateParts.mm} năm ${dateParts.yyyy}`;
    cSignRight.font = { name: FONT_NAME, size: 8.5, italic: true, color: { argb: "FF334155" } };
    cSignRight.alignment = { horizontal: "center", vertical: "middle" };

    const deptRow = r + 1;
    ws.getRow(deptRow).height = 19;
    ws.mergeCells(deptRow, midCol + 1, deptRow, totalCols);
    const cDept = ws.getCell(deptRow, midCol + 1);
    cDept.value = "PHÒNG KINH DOANH";
    cDept.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } };
    cDept.alignment = { horizontal: "center", vertical: "middle" };

    const buffer = await wb.xlsx.writeBuffer();
    return {
      buffer,
      embeddedImages,
      totalImages: totals.rows.filter((x) => !x.hideImage && (x.customImage || (!x.isExternal && x.msp))).length
    };
  }

  async function buildWorkbookBuffer(quote, settings, options = {}) {
    const ExcelJS = window.ExcelJS || (typeof globalThis !== "undefined" ? globalThis.ExcelJS : null);
    if (!ExcelJS) throw new Error("Thư viện ExcelJS chưa sẵn sàng");

    const s = Object.assign({}, window.APP_CONFIG.DEFAULT_SETTINGS, settings || {});
    const totals = tpl.computeTotals(
      quote.items,
      quote.vatPercent != null ? quote.vatPercent : s.vat_percent,
      quote
    );
    const imageTemplate = s.image_url_template || window.APP_CONFIG.IMAGE_URL_TEMPLATE;
    const scriptUrl = options.scriptUrl != null
      ? options.scriptUrl
      : (window.SheetsAPI ? window.SheetsAPI.getAppsScriptUrl() : "");

    const imagesMap = await fetchImagesMap(totals.rows, scriptUrl);

    if (quote.quoteType === "b2b") {
      return await buildB2bWorkbookBuffer(ExcelJS, quote, s, totals, imagesMap, imageTemplate);
    }

    const wb = new ExcelJS.Workbook();
    wb.creator = "Minh Long I Quotation App";
    wb.created = new Date();

    const ws = wb.addWorksheet("Bao Gia", {
      views: [{ showGridLines: false }],
      pageSetup: {
        paperSize: 9,
        orientation: "portrait",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: {
          left: 0.38,
          right: 0.38,
          top: 0.38,
          bottom: 0.38,
          header: 0.2,
          footer: 0.2
        }
      }
    });

    const hideVat = Boolean(totals.hideVat);
    const showDiscount = !quote.hideDiscount;
    const showRetailPrice = !quote.hideRetailPrice;
    const hiddenCount = (showRetailPrice ? 0 : 1) + (showDiscount ? 0 : 1);

    const stdSlW = calcExcelNumWidth(
      totals.rows.map((r) => tpl.fmtInt(r.sl)).concat([tpl.fmtInt(totals.totalQty)]),
      hiddenCount === 0 ? 6.5 : 7
    );
    const stdGiaLeW = showRetailPrice
      ? calcExcelNumWidth(totals.rows.map((r) => tpl.fmtMoney(r.giaLeDisplay)), hiddenCount === 0 ? 13 : 14)
      : 0;
    const stdGiaBanW = calcExcelNumWidth(totals.rows.map((r) => tpl.fmtMoney(r.giaBanDisplay)), hiddenCount === 0 ? 13 : 14);
    const stdTtW = calcExcelNumWidth(
      totals.rows.map((r) => tpl.fmtMoney(r.thanhTienDisplay)).concat([tpl.fmtMoney(totals.grandTotal)]),
      hiddenCount === 0 ? 16 : 16.5
    );

    const colDefs = [
      { key: "stt", width: hiddenCount === 0 ? 5 : 5.5 },
      { key: "msp", width: hiddenCount === 0 ? 14 : 14.5 },
      { key: "ten", width: hiddenCount === 0 ? 23 : hiddenCount === 1 ? 25 : 27 },
      { key: "bo", width: hiddenCount === 0 ? 11 : 12 },
      { key: "hv", width: hiddenCount === 0 ? 11 : 12 },
      { key: "dvt", width: hiddenCount === 0 ? 6.5 : 7 },
      { key: "sl", width: stdSlW },
      { key: "img", width: hiddenCount === 0 ? 18 : hiddenCount === 1 ? 19 : 21 }
    ];
    if (showRetailPrice) colDefs.push({ key: "giaLe", width: stdGiaLeW });
    if (showDiscount) colDefs.push({ key: "ck", width: 8 });
    colDefs.push(
      { key: "giaBan", width: stdGiaBanW },
      { key: "thanhTien", width: stdTtW }
    );

    ws.columns = colDefs.map((c) => ({ width: c.width }));
    const totalCols = colDefs.length;
    const lastColLetter = colLetter(totalCols);
    const idxOf = (k) => colDefs.findIndex((c) => c.key === k) + 1;
    const colGiaLe = showRetailPrice ? idxOf("giaLe") : 0;
    const colCk = showDiscount ? idxOf("ck") : 0;
    const colGiaBan = idxOf("giaBan");
    const colTotal = idxOf("thanhTien");

    // 1. Corporate Letterhead (Rows 1..4)
    writeCorporateLetterhead(wb, ws, totalCols, quote.headerUnit);
    ws.getRow(5).height = 8;

    // 2. Document Title (Row 6)
    ws.mergeCells(`A6:${lastColLetter}6`);
    ws.getRow(6).height = 26;
    const titleCell = ws.getCell("A6");
    titleCell.value = "BẢNG BÁO GIÁ";
    titleCell.font = { name: FONT_NAME, size: 15.5, bold: true, color: { argb: NAVY_HEX } };
    titleCell.alignment = { horizontal: "center", vertical: "middle" };

    ws.getRow(7).height = 6;

    // 3. Info Card (Rows 8..11)
    const dateText = tpl.formatDmy(quote.ngayBg);
    const contactWithTel = [quote.nguoiLienHe, quote.telKh].map((v) => String(v || "").trim()).filter(Boolean).join(" - ");
    const infoRows = [
      ["Số báo giá:", quote.soBg || "", "Ngày lập:", dateText],
      ["Khách hàng:", quote.tenKhachHang || "", "Tên NVKD:", quote.tenNvkd || ""],
      ["Địa chỉ:", quote.diaChi || "", "Điện thoại:", quote.telNvkd || ""],
      ["Người liên hệ:", contactWithTel, "Email:", quote.emailNvkd || ""]
    ];

    infoRows.forEach((pair, idx) => {
      const r = 8 + idx;
      ws.getRow(r).height = 19;
      ws.mergeCells(r, 1, r, 2);
      ws.mergeCells(r, 3, r, 7);
      ws.mergeCells(r, 9, r, totalCols);

      const cLeftLbl = ws.getCell(r, 1);
      cLeftLbl.value = pair[0];
      cLeftLbl.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: "FF334155" } };
      cLeftLbl.alignment = { horizontal: "right", vertical: "middle" };

      const cLeftVal = ws.getCell(r, 3);
      cLeftVal.value = pair[1];
      cLeftVal.font = {
        name: FONT_NAME,
        size: 8.5,
        bold: idx <= 1,
        color: { argb: idx === 0 ? NAVY_HEX : "FF0F172A" }
      };
      cLeftVal.alignment = { horizontal: "left", vertical: "middle", wrapText: true };

      const cRightLbl = ws.getCell(r, 8);
      cRightLbl.value = pair[2];
      cRightLbl.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: "FF334155" } };
      cRightLbl.alignment = { horizontal: "right", vertical: "middle" };

      const cRightVal = ws.getCell(r, 9);
      cRightVal.value = pair[3];
      cRightVal.font = { name: FONT_NAME, size: 8.5, bold: idx === 1, color: { argb: "FF0F172A" } };
      cRightVal.alignment = { horizontal: "left", vertical: "middle", wrapText: true };
    });
    styleInfoCardRange(ws, 8, 1, 11, totalCols);
    for (let r = 8; r <= 11; r++) {
      const divCell = ws.getCell(r, 8);
      divCell.border = Object.assign({}, divCell.border || {}, { left: THIN_SLATE });
    }

    ws.getRow(12).height = 8;

    // 4. Greeting (Rows 13..15)
    const greetingTarget = quote.tenKhachHang || quote.nguoiLienHe || "";
    ws.mergeCells(`A13:${lastColLetter}13`);
    ws.getRow(13).height = 17;
    ws.getCell("A13").value = {
      richText: [
        { text: "Kính gửi: ", font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: "FF0F172A" } } },
        { text: greetingTarget, font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } } }
      ]
    };

    ws.mergeCells(`A14:${lastColLetter}14`);
    ws.getRow(14).height = 17;
    ws.getCell("A14").value =
      quote.headerUnit && quote.headerUnit !== "minhlong"
        ? "Cảm ơn sự quan tâm của Quý khách đến sản phẩm sứ Minh Long I của Công ty chúng tôi."
        : "Cảm ơn sự quan tâm của Quý khách đến sản phẩm của Công ty TNHH Minh Long I.";
    ws.getCell("A14").font = { name: FONT_NAME, size: 8.5, color: { argb: "FF1E293B" } };

    ws.mergeCells(`A15:${lastColLetter}15`);
    ws.getRow(15).height = 17;
    ws.getCell("A15").value = "Theo yêu cầu của Quý khách, chúng tôi trân trọng gửi bảng chào giá các sản phẩm sứ theo chi tiết như sau:";
    ws.getCell("A15").font = { name: FONT_NAME, size: 8.5, color: { argb: "FF1E293B" } };

    ws.getRow(16).height = 6;

    // 5. Table Header (Row 17)
    const headerRowIdx = 17;
    ws.getRow(headerRowIdx).height = 30;
    const headers = [
      "STT",
      "MÃ HÀNG",
      "TÊN HÀNG",
      "BỘ",
      "HOA\nVĂN",
      "ĐVT",
      "SL",
      "HÌNH ẢNH"
    ];
    if (showRetailPrice) headers.push(hideVat ? "GIÁ LẺ" : "GIÁ LẺ\n(-VAT)");
    if (showDiscount) headers.push("% CK");
    headers.push(hideVat ? "GIÁ BÁN" : "GIÁ BÁN\n(-VAT)", hideVat ? "THÀNH TIỀN" : "THÀNH TIỀN\n(-VAT)");
    headers.forEach((hText, i) => {
      const cell = ws.getCell(headerRowIdx, i + 1);
      cell.value = hText;
      cell.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY_HEX } };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.border = {
        top: MED_NAVY,
        bottom: MED_NAVY,
        left: THIN_HEADER,
        right: THIN_HEADER
      };
    });

    // 6. Item Rows
    const firstItemRow = 18;
    let currentRow = firstItemRow;
    let embeddedImages = 0;

    if (totals.rows.length === 0) {
      ws.mergeCells(currentRow, 1, currentRow, totalCols);
      ws.getRow(currentRow).height = 24;
      const emptyCell = ws.getCell(currentRow, 1);
      emptyCell.value = "Chưa có sản phẩm trong báo giá";
      emptyCell.font = { name: FONT_NAME, size: 8.5, italic: true, color: { argb: "FF64748B" } };
      emptyCell.alignment = { horizontal: "center", vertical: "middle" };
      for (let c = 1; c <= totalCols; c++) applyCellBorder(ws.getCell(currentRow, c));
      currentRow++;
    } else {
      totals.rows.forEach((row, rowIdx) => {
        const r = currentRow++;
        const isEvenRow = rowIdx % 2 === 1;
        ws.getRow(r).height = 76;

        const cStt = ws.getCell(r, 1);
        cStt.value = row.stt;
        cStt.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: "FF475569" } };
        cStt.alignment = { horizontal: "center", vertical: "middle" };

        const cMsp = ws.getCell(r, 2);
        cMsp.value = String(row.msp || (row.isExternal ? "-" : ""));
        cMsp.numFmt = "@";
        cMsp.font = { name: FONT_NAME, size: 8, bold: true, color: { argb: "FF334155" } };
        cMsp.alignment = { horizontal: "center", vertical: "middle" };

        const cTen = ws.getCell(r, 3);
        cTen.value = String(row.ten || row.tenB2bDisplay || "");
        cTen.font = { name: FONT_NAME, size: 8.5, bold: true };
        cTen.alignment = { horizontal: "left", vertical: "middle", wrapText: true };

        const cBo = ws.getCell(r, 4);
        cBo.value = String(row.bo || "");
        cBo.font = { name: FONT_NAME, size: 8.5 };
        cBo.alignment = { horizontal: "center", vertical: "middle", wrapText: true };

        const cHv = ws.getCell(r, 5);
        cHv.value = String(row.hoaVan || "");
        cHv.font = { name: FONT_NAME, size: 8.5 };
        cHv.alignment = { horizontal: "center", vertical: "middle", wrapText: true };

        const cDvt = ws.getCell(r, 6);
        cDvt.value = String(row.dvt || "");
        cDvt.font = { name: FONT_NAME, size: 8.5 };
        cDvt.alignment = { horizontal: "center", vertical: "middle" };

        const cSl = ws.getCell(r, 7);
        cSl.value = Number(row.sl) || 0;
        cSl.numFmt = "#,##0";
        cSl.font = { name: FONT_NAME, size: 8.5, bold: true };
        cSl.alignment = { horizontal: "center", vertical: "middle" };

        const cImg = ws.getCell(r, 8);
        const mspKey = String(row.msp || "").trim();
        if (!row.hideImage) {
          const customImg = row.customImage ? parseDataUri(row.customImage) : null;
          const imgData = customImg || (!row.isExternal && mspKey ? imagesMap.get(mspKey) : null);
          if (imgData) {
            const imgId = wb.addImage({
              base64: imgData.base64,
              extension: imgData.extension
            });
            ws.addImage(imgId, {
              tl: { col: 7.08, row: r - 1 + 0.06 },
              ext: { width: 102, height: 88 }
            });
            embeddedImages++;
          } else if (!row.isExternal && mspKey) {
            const url = tpl.getImageUrl(mspKey, imageTemplate);
            cImg.value = { text: "Xem ảnh", hyperlink: url };
            cImg.font = { name: FONT_NAME, size: 8, color: { argb: "FF0A4A8A" }, underline: true };
            cImg.alignment = { horizontal: "center", vertical: "middle" };
          }
        }

        if (showRetailPrice) {
          const cGiaLe = ws.getCell(r, colGiaLe);
          cGiaLe.value = Number(row.giaLeDisplay) || 0;
          cGiaLe.numFmt = '#,##0;-#,##0;"-"';
          cGiaLe.font = { name: FONT_NAME, size: 8.5 };
          cGiaLe.alignment = { horizontal: "right", vertical: "middle" };
        }

        if (showDiscount) {
          const ckVal = Number(row.ck) || 0;
          const cCk = ws.getCell(r, colCk);
          cCk.value = ckVal / 100;
          cCk.numFmt = Number.isInteger(ckVal) ? "0%" : "0.0%";
          cCk.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } };
          cCk.alignment = { horizontal: "center", vertical: "middle" };
        }

        const lGiaLe = colGiaLe ? colLetter(colGiaLe) : "";
        const lCk = colCk ? colLetter(colCk) : "";
        const lGiaBan = colLetter(colGiaBan);

        const cGiaBan = ws.getCell(r, colGiaBan);
        cGiaBan.value = showRetailPrice && showDiscount && row.giaLeDisplay > 0 && row.isFormulaDerivedGiaBan
          ? { formula: `ROUND(${lGiaLe}${r}*(1-${lCk}${r}),0)`, result: row.giaBanDisplay }
          : (Number(row.giaBanDisplay) || 0);
        cGiaBan.numFmt = '#,##0;-#,##0;"-"';
        cGiaBan.font = { name: FONT_NAME, size: 8.5, bold: true };
        cGiaBan.alignment = { horizontal: "right", vertical: "middle" };

        const cTotal = ws.getCell(r, colTotal);
        cTotal.value = { formula: `G${r}*${lGiaBan}${r}`, result: row.thanhTienDisplay };
        cTotal.numFmt = '#,##0;-#,##0;"-"';
        cTotal.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } };
        cTotal.alignment = { horizontal: "right", vertical: "middle" };

        for (let c = 1; c <= totalCols; c++) {
          const cell = ws.getCell(r, c);
          if (isEvenRow && c !== 8) {
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFAFBFD" } };
          }
          applyCellBorder(cell);
        }
      });
    }

    const lastItemRow = currentRow - 1;
    const hasItems = totals.rows.length > 0;

    // 7. Summary Rows
    let grandRow;
    if (hideVat) {
      grandRow = currentRow++;
      ws.getRow(grandRow).height = 24;
      ws.mergeCells(grandRow, 1, grandRow, 6);
      const cQtyLbl = ws.getCell(grandRow, 1);
      cQtyLbl.value = "TỔNG SỐ LƯỢNG";
      cQtyLbl.font = { name: FONT_NAME, size: 8.8, bold: true, color: { argb: NAVY_HEX } };
      cQtyLbl.alignment = { horizontal: "right", vertical: "middle" };

      const cQtyVal = ws.getCell(grandRow, 7);
      cQtyVal.value = hasItems
        ? { formula: `SUM(G${firstItemRow}:G${lastItemRow})`, result: totals.totalQty }
        : 0;
      cQtyVal.numFmt = "#,##0";
      cQtyVal.font = { name: FONT_NAME, size: 9, bold: true, color: { argb: NAVY_HEX } };
      cQtyVal.alignment = { horizontal: "center", vertical: "middle" };

      ws.mergeCells(grandRow, 8, grandRow, totalCols - 1);
      const cGrandLbl = ws.getCell(grandRow, 8);
      cGrandLbl.value = "TỔNG TIỀN THANH TOÁN";
      cGrandLbl.font = { name: FONT_NAME, size: 9, bold: true, color: { argb: NAVY_HEX } };
      cGrandLbl.alignment = { horizontal: "right", vertical: "middle" };

      const cGrandVal = ws.getCell(grandRow, totalCols);
      cGrandVal.value = hasItems
        ? { formula: `SUM(${lastColLetter}${firstItemRow}:${lastColLetter}${lastItemRow})`, result: totals.grandTotal }
        : 0;
      cGrandVal.numFmt = "#,##0";
      cGrandVal.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: NAVY_HEX } };
      cGrandVal.alignment = { horizontal: "right", vertical: "middle" };

      for (let c = 1; c <= totalCols; c++) {
        const cell = ws.getCell(grandRow, c);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GRAND_BG_HEX } };
        cell.border = {
          top: MED_NAVY,
          bottom: MED_NAVY,
          left: THIN_SLATE,
          right: THIN_SLATE
        };
      }
    } else {
      const sumRow = currentRow++;
      ws.getRow(sumRow).height = 21;
      ws.mergeCells(sumRow, 1, sumRow, 6);
      const cQtyLbl = ws.getCell(sumRow, 1);
      cQtyLbl.value = "TỔNG SỐ LƯỢNG";
      cQtyLbl.font = { name: FONT_NAME, size: 8.5, bold: true };
      cQtyLbl.alignment = { horizontal: "right", vertical: "middle" };

      const cQtyVal = ws.getCell(sumRow, 7);
      cQtyVal.value = hasItems
        ? { formula: `SUM(G${firstItemRow}:G${lastItemRow})`, result: totals.totalQty }
        : 0;
      cQtyVal.numFmt = "#,##0";
      cQtyVal.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } };
      cQtyVal.alignment = { horizontal: "center", vertical: "middle" };

      ws.mergeCells(sumRow, 8, sumRow, totalCols - 1);
      const cSubLbl = ws.getCell(sumRow, 8);
      cSubLbl.value = "TỔNG TIỀN (CHƯA VAT)";
      cSubLbl.font = { name: FONT_NAME, size: 8.5, bold: true };
      cSubLbl.alignment = { horizontal: "right", vertical: "middle" };

      const cSubVal = ws.getCell(sumRow, totalCols);
      cSubVal.value = hasItems
        ? { formula: `SUM(${lastColLetter}${firstItemRow}:${lastColLetter}${lastItemRow})`, result: totals.subtotal }
        : 0;
      cSubVal.numFmt = "#,##0";
      cSubVal.font = { name: FONT_NAME, size: 8.5, bold: true };
      cSubVal.alignment = { horizontal: "right", vertical: "middle" };

      for (let c = 1; c <= totalCols; c++) {
        const cell = ws.getCell(sumRow, c);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: INFO_BG_HEX } };
        applyCellBorder(cell);
      }

      const vatRow = currentRow++;
      ws.getRow(vatRow).height = 20;
      ws.mergeCells(vatRow, 1, vatRow, totalCols - 1);
      const cVatLbl = ws.getCell(vatRow, 1);
      cVatLbl.value = `THUẾ GTGT (VAT ${totals.vatRate}%)`;
      cVatLbl.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: "FF1E293B" } };
      cVatLbl.alignment = { horizontal: "right", vertical: "middle" };

      const cVatVal = ws.getCell(vatRow, totalCols);
      cVatVal.value = { formula: `ROUND(${lastColLetter}${sumRow}*${totals.vatRate}/100,0)`, result: totals.vatAmount };
      cVatVal.numFmt = "#,##0";
      cVatVal.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: "FF0F172A" } };
      cVatVal.alignment = { horizontal: "right", vertical: "middle" };

      for (let c = 1; c <= totalCols; c++) {
        const cell = ws.getCell(vatRow, c);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: INFO_BG_HEX } };
        applyCellBorder(cell);
      }

      grandRow = currentRow++;
      ws.getRow(grandRow).height = 24;
      ws.mergeCells(grandRow, 1, grandRow, totalCols - 1);
      const cGrandLbl = ws.getCell(grandRow, 1);
      cGrandLbl.value = "TỔNG TIỀN THANH TOÁN";
      cGrandLbl.font = { name: FONT_NAME, size: 9, bold: true, color: { argb: NAVY_HEX } };
      cGrandLbl.alignment = { horizontal: "right", vertical: "middle" };

      const cGrandVal = ws.getCell(grandRow, totalCols);
      cGrandVal.value = { formula: `${lastColLetter}${sumRow}+${lastColLetter}${vatRow}`, result: totals.grandTotal };
      cGrandVal.numFmt = "#,##0";
      cGrandVal.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: NAVY_HEX } };
      cGrandVal.alignment = { horizontal: "right", vertical: "middle" };

      for (let c = 1; c <= totalCols; c++) {
        const cell = ws.getCell(grandRow, c);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GRAND_BG_HEX } };
        cell.border = {
          top: MED_NAVY,
          bottom: MED_NAVY,
          left: THIN_SLATE,
          right: THIN_SLATE
        };
      }
    }

    // 8. Footer Terms Block
    const rawStdGhiChu = quote.ghiChu != null
      ? quote.ghiChu
      : (hideVat ? "" : `Giá trên đã bao gồm VAT (${totals.vatRate}%).`);
    const ghiChuText = hideVat && typeof tpl.sanitizeNotesForHiddenVat === "function"
      ? tpl.sanitizeNotesForHiddenVat(rawStdGhiChu)
      : rawStdGhiChu;
    const ptttTitle = quote.ptttTitle != null ? quote.ptttTitle : s.pttt_title;
    const ptttLine1 = quote.ptttLine1 != null ? quote.ptttLine1 : s.pttt_line1;
    const ptttLine2 = quote.ptttLine2 != null ? quote.ptttLine2 : s.pttt_line2;
    const { tkTen, tkSo } = typeof tpl.resolveEffectiveBankDisplay === "function"
      ? tpl.resolveEffectiveBankDisplay(quote, s)
      : { tkTen: quote.tkTen != null ? quote.tkTen : s.tk_ten, tkSo: quote.tkSo != null ? quote.tkSo : s.tk_so };
    const diaDiemGiaoHang = quote.diaDiemGiaoHang != null ? quote.diaDiemGiaoHang : s.dia_diem_giao_hang;
    const diaDanhKy = quote.diaDanhKy != null ? quote.diaDanhKy : s.dia_danh_ky;
    const validUntilText = tpl.formatDmy(quote.hieuLucDen);
    const dateParts = extractDateParts(quote.ngayBg);

    let r = grandRow + 2;

    const writeMergedLine = (rowNum, richOrText, opts = {}) => {
      ws.mergeCells(rowNum, 1, rowNum, totalCols);
      ws.getRow(rowNum).height = opts.height || 17;
      const cell = ws.getCell(rowNum, 1);
      cell.value = richOrText;
      if (!richOrText || typeof richOrText === "string") {
        cell.font = Object.assign({ name: FONT_NAME, size: 8.5, color: { argb: "FF1E293B" } }, opts.font || {});
      }
      cell.alignment = { horizontal: "left", vertical: "middle", wrapText: true };
    };

    const ghiChuLines = String(ghiChuText || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (ghiChuLines.length) {
      writeMergedLine(r++, "GHI CHÚ:", { font: { bold: true, color: { argb: NAVY_HEX } } });
      ghiChuLines.forEach((line) => writeMergedLine(r++, `   ${line}`));
      r++;
    }

    const stdPaymentInfo = tpl.computePaymentBreakdown(quote, totals, ptttLine1, ptttLine2);
    r = writePaymentLinesExcel(ws, r, totalCols, ptttTitle, stdPaymentInfo, writeMergedLine);
    r = writeBankCalloutExcel(wb, ws, r, totalCols, quote, tkTen, tkSo, stdPaymentInfo);

    if (diaDiemGiaoHang) {
      writeMergedLine(r++, {
        richText: [
          { text: "ĐỊA ĐIỂM GIAO HÀNG: ", font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } } },
          { text: String(diaDiemGiaoHang || ""), font: { name: FONT_NAME, size: 8.5, color: { argb: "FF1E293B" } } }
        ]
      });
    }

    writeMergedLine(r++, {
      richText: [
        { text: "HIỆU LỰC BÁO GIÁ: ", font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } } },
        { text: "Đến hết ngày ", font: { name: FONT_NAME, size: 8.5, color: { argb: "FF1E293B" } } },
        { text: String(validUntilText || ""), font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } } }
      ]
    });

    const partnerLabel = quote.tenKhachHang
      ? `Quý khách hàng ${quote.tenKhachHang}`
      : "Quý khách hàng";
    writeMergedLine(
      r++,
      `Rất mong nhận được sự hợp tác của ${partnerLabel}. Mọi thông tin chi tiết vui lòng liên hệ nhân viên phụ trách.`,
      { height: 20 }
    );

    r++;
    ws.getRow(r).height = 19;
    ws.mergeCells(r, 1, r, 6);
    const cSignLeft = ws.getCell(r, 1);
    cSignLeft.value = "Trân trọng,";
    cSignLeft.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } };
    cSignLeft.alignment = { horizontal: "left", vertical: "middle" };

    ws.mergeCells(r, 7, r, totalCols);
    const cSignRight = ws.getCell(r, 7);
    cSignRight.value = `${diaDanhKy}, ngày ${dateParts.dd} tháng ${dateParts.mm} năm ${dateParts.yyyy}`;
    cSignRight.font = { name: FONT_NAME, size: 8.5, italic: true, color: { argb: "FF334155" } };
    cSignRight.alignment = { horizontal: "center", vertical: "middle" };

    const deptRow = r + 1;
    ws.getRow(deptRow).height = 19;
    ws.mergeCells(deptRow, 7, deptRow, totalCols);
    const cDept = ws.getCell(deptRow, 7);
    cDept.value = "PHÒNG KINH DOANH";
    cDept.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: NAVY_HEX } };
    cDept.alignment = { horizontal: "center", vertical: "middle" };

    const buffer = await wb.xlsx.writeBuffer();
    return { buffer, embeddedImages, totalImages: totals.rows.filter((x) => !x.hideImage && (x.customImage || (!x.isExternal && x.msp))).length };
  }

  function makeSafeFilename(quote) {
    const datePart = (quote.ngayBg || new Date().toISOString().slice(0, 10)).replace(/-/g, "").slice(2);
    const rawCustomer = (quote.tenKhachHang || quote.nguoiLienHe || "KHACH_HANG")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32);
    const prefix = quote.quoteType === "b2b" ? "BAO_GIA_B2B" : "BAO_GIA";
    return `${datePart}_${prefix}_${rawCustomer || "MINHLONG"}.xlsx`;
  }

  async function exportExcelFile(quote, settings, options = {}) {
    const { buffer, embeddedImages, totalImages } = await buildWorkbookBuffer(quote, settings, options);
    const filename = makeSafeFilename(quote);
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { filename, embeddedImages, totalImages };
  }

  window.ExcelExporter = {
    buildWorkbookBuffer,
    exportExcelFile
  };
})();
