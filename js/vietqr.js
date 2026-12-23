(function () {
  const BANK_KEYWORD_RULES = [
    {
      bin: "970436",
      code: "VCB",
      shortName: "Vietcombank",
      patterns: ["vietcombank", "ngoai thuong", "vcb"]
    },
    {
      bin: "970418",
      code: "BIDV",
      shortName: "BIDV",
      patterns: ["bidv", "dau tu va phat trien"]
    },
    {
      bin: "970432",
      code: "VPB",
      shortName: "VPBank",
      patterns: ["vpbank", "vp bank", "viet nam thinh vuong", "vpb"]
    },
    {
      bin: "970407",
      code: "TCB",
      shortName: "Techcombank",
      patterns: ["techcombank", "ky thuong", "tcb"]
    },
    {
      bin: "970415",
      code: "ICB",
      shortName: "VietinBank",
      patterns: ["vietinbank", "cong thuong", "icb"]
    },
    {
      bin: "970422",
      code: "MB",
      shortName: "MBBank",
      patterns: ["mbbank", "quan doi", "mb bank"]
    },
    {
      bin: "970416",
      code: "ACB",
      shortName: "ACB",
      patterns: ["acb", "a chau"]
    },
    {
      bin: "970403",
      code: "STB",
      shortName: "Sacombank",
      patterns: ["sacombank", "sai gon thuong tin"]
    },
    {
      bin: "970405",
      code: "VBA",
      shortName: "Agribank",
      patterns: ["agribank", "nong nghiep"]
    },
    {
      bin: "970423",
      code: "TPB",
      shortName: "TPBank",
      patterns: ["tpbank", "tien phong"]
    },
    {
      bin: "970441",
      code: "VIB",
      shortName: "VIB",
      patterns: ["vib", "quoc te"]
    },
    {
      bin: "970443",
      code: "SHB",
      shortName: "SHB",
      patterns: ["shb", "sai gon ha noi"]
    },
    {
      bin: "970437",
      code: "HDB",
      shortName: "HDBank",
      patterns: ["hdbank", "phat trien tp"]
    }
  ];

  function foldAscii(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D");
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(String(str));
    }
    const encoded = unescape(encodeURIComponent(String(str)));
    const arr = new Uint8Array(encoded.length);
    for (let i = 0; i < encoded.length; i++) {
      arr[i] = encoded.charCodeAt(i);
    }
    return arr;
  }

  function crc16CcittFalse(str) {
    const bytes = utf8Bytes(str);
    let crc = 0xFFFF;
    for (let idx = 0; idx < bytes.length; idx++) {
      crc ^= bytes[idx] << 8;
      for (let bit = 0; bit < 8; bit++) {
        if ((crc & 0x8000) !== 0) {
          crc = ((crc << 1) ^ 0x1021) & 0xFFFF;
        } else {
          crc = (crc << 1) & 0xFFFF;
        }
      }
    }
    return crc.toString(16).toUpperCase().padStart(4, "0");
  }

  function tlv(tag, value) {
    const strVal = String(value == null ? "" : value);
    const len = utf8Bytes(strVal).length;
    if (len <= 0 || len > 99) return "";
    return `${tag}${String(len).padStart(2, "0")}${strVal}`;
  }

  function sanitizeTransferMemo(raw, maxLen = 25) {
    const clean = foldAscii(raw)
      .replace(/[\/_-]+/g, " ")
      .replace(/[^A-Za-z0-9 ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!clean) return "";
    return clean.slice(0, maxLen).trim();
  }

  function buildVietQrPayload({ bankBin, accountNo, amount, addInfo }) {
    const bin = String(bankBin || "").replace(/\D+/g, "");
    const acc = String(accountNo || "").replace(/[^A-Za-z0-9]/g, "");
    if (!/^\d{6}$/.test(bin) || !acc) return "";

    const amt = Math.max(0, Math.round(Number(amount) || 0));
    const cleanMemo = sanitizeTransferMemo(addInfo, 25);

    const beneficiaryInfo = tlv("00", bin) + tlv("01", acc);
    const merchantInfo = tlv("00", "A000000727") + tlv("01", beneficiaryInfo) + tlv("02", "QRIBFTTA");

    let payload = "";
    payload += tlv("00", "01");
    payload += tlv("01", amt > 0 ? "12" : "11");
    payload += tlv("38", merchantInfo);
    payload += tlv("53", "704");
    if (amt > 0) {
      payload += tlv("54", String(amt));
    }
    payload += tlv("58", "VN");
    if (cleanMemo) {
      payload += tlv("62", tlv("08", cleanMemo));
    }

    const withCrcTag = `${payload}6304`;
    return withCrcTag + crc16CcittFalse(withCrcTag);
  }

  function resolveBankInfo(headerUnit, tkTen, tkSo) {
    const rawSo = String(tkSo || "").trim();
    const accMatch = rawSo.match(/\b(\d{6,20})\b/);
    const accountNo = accMatch ? accMatch[1] : "";
    if (!accountNo) return null;

    const basePresets = (window.APP_CONFIG && window.APP_CONFIG.BANK_PRESETS) || [];
    const personalPreset = window.APP_CONFIG && window.APP_CONFIG.HIDE_VAT_PERSONAL_BANK;
    const presets = personalPreset ? basePresets.concat([personalPreset]) : basePresets;
    const byAcc = presets.find((p) => p.accountNo && String(p.accountNo).trim() === accountNo);
    if (byAcc && byAcc.bankBin) {
      return {
        bankBin: byAcc.bankBin,
        bankCode: byAcc.bankCode || "",
        bankShortName: byAcc.bankShortName || byAcc.label || "",
        accountNo
      };
    }

    const foldedSo = foldAscii(rawSo).toLowerCase();
    const byKeyword = BANK_KEYWORD_RULES.find((rule) =>
      rule.patterns.some((pat) => foldedSo.includes(pat))
    );
    if (byKeyword) {
      return {
        bankBin: byKeyword.bin,
        bankCode: byKeyword.code,
        bankShortName: byKeyword.shortName,
        accountNo
      };
    }

    const unitKey = String(headerUnit || "minhlong").trim().toLowerCase();
    const byHeader = presets.find((p) => p.key === unitKey && p.bankBin);
    if (byHeader) {
      return {
        bankBin: byHeader.bankBin,
        bankCode: byHeader.bankCode || "",
        bankShortName: byHeader.bankShortName || byHeader.label || "",
        accountNo
      };
    }

    return null;
  }

  function buildTransferMemo(quote, depositPercent) {
    const pct = Number(depositPercent);
    const soBg = String((quote && quote.soBg) || "").trim();
    const prefix = Number.isFinite(pct) && pct > 0 && pct < 100 ? "Tam ung" : "TT";
    const raw = soBg ? `${prefix} ${soBg}` : "Thanh toan bao gia";
    return sanitizeTransferMemo(raw, 25) || "Thanh toan bao gia";
  }

  function createQrMatrix(payload) {
    const qrFactory = window.qrcode || (typeof globalThis !== "undefined" ? globalThis.qrcode : null);
    if (!qrFactory || !payload) return null;
    const qr = qrFactory(0, "M");
    qr.addData(String(payload), "Byte");
    qr.make();
    return qr;
  }

  function encodeBase64Utf8(str) {
    if (typeof Buffer !== "undefined") {
      return Buffer.from(str, "utf8").toString("base64");
    }
    return btoa(unescape(encodeURIComponent(str)));
  }

  function renderQrSvgDataUri(payload) {
    const qr = createQrMatrix(payload);
    if (!qr) return "";
    const count = qr.getModuleCount();
    const pad = 2;
    const size = count + pad * 2;
    const rects = [];
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) {
          rects.push(`M${c + pad},${r + pad}h1v1h-1z`);
        }
      }
    }
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
      `<rect width="${size}" height="${size}" fill="#FFFFFF"/>` +
      `<path d="${rects.join("")}" fill="#0F172A"/>` +
      `</svg>`;
    return `data:image/svg+xml;base64,${encodeBase64Utf8(svg)}`;
  }

  function renderQrImageForExcel(payload) {
    const qr = createQrMatrix(payload);
    if (!qr) return null;

    if (typeof document !== "undefined" && document.createElement) {
      try {
        const count = qr.getModuleCount();
        const pad = 2;
        const totalMods = count + pad * 2;
        const targetPx = 260;
        const scale = Math.max(4, Math.floor(targetPx / totalMods));
        const canvasSize = totalMods * scale;
        const canvas = document.createElement("canvas");
        canvas.width = canvasSize;
        canvas.height = canvasSize;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, canvasSize, canvasSize);
          ctx.fillStyle = "#000000";
          for (let r = 0; r < count; r++) {
            for (let c = 0; c < count; c++) {
              if (qr.isDark(r, c)) {
                ctx.fillRect((c + pad) * scale, (r + pad) * scale, scale, scale);
              }
            }
          }
          const pngUri = canvas.toDataURL("image/png");
          const commaIdx = pngUri.indexOf(",");
          if (commaIdx > 0) {
            return {
              base64: pngUri.slice(commaIdx + 1),
              extension: "png"
            };
          }
        }
      } catch {
        // Fallback to GIF data URL below
      }
    }

    if (typeof qr.createDataURL === "function") {
      const gifUri = qr.createDataURL(6, 12);
      const match = /^data:image\/(png|jpeg|jpg|gif);base64,(.+)$/i.exec(gifUri || "");
      if (match) {
        return {
          base64: match[2],
          extension: match[1].toLowerCase() === "jpg" ? "jpeg" : match[1].toLowerCase()
        };
      }
    }

    return null;
  }

  window.VietQR = {
    crc16CcittFalse,
    sanitizeTransferMemo,
    buildVietQrPayload,
    resolveBankInfo,
    buildTransferMemo,
    renderQrSvgDataUri,
    renderQrImageForExcel
  };
})();
