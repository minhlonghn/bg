(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.InventorySmartSearch = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DEFAULT_APPROX_RATIO = 0.2; // ±20% khi tìm "giá khoảng ..."

  function foldKeepChars(str) {
    return String(str || "")
      .normalize("NFC")
      .replace(/[\u0300-\u036f]/g, "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "d")
      .toLowerCase();
  }

  function cleanOriginalNfc(str) {
    return String(str || "")
      .normalize("NFC")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function fmtVnd(n) {
    const v = Math.round(Number(n) || 0);
    return v.toLocaleString("en-US");
  }

  function fmtShortVnd(n) {
    const v = Math.round(Number(n) || 0);
    if (v <= 0) return "0 đ";
    if (v >= 1000000) {
      const tr = v / 1000000;
      const s = Number.isInteger(tr) ? String(tr) : tr.toFixed(2).replace(/\.?0+$/, "");
      return s + "tr";
    }
    if (v >= 1000) {
      const k = v / 1000;
      const s = Number.isInteger(k) ? String(k) : k.toFixed(1).replace(/\.0$/, "");
      return s + "k";
    }
    return fmtVnd(v) + " đ";
  }

  /**
   * Giải mã chuỗi tiền tệ tiếng Việt:
   * Hỗ trợ: "200k", "200 nghìn", "1.5tr", "1,5 triệu", "1tr5", "200.000", "200,000", "200000",
   * hoặc số trần < 1000 (VD: "300" -> 300,000) khi allowBareThousand = true.
   */
  function parseMoneyValue(rawStr, opts) {
    const options = opts || {};
    const allowBareThousand = Boolean(options.allowBareThousand);
    const inheritedMultiplier = Number(options.inheritedMultiplier) || 0;

    let s = foldKeepChars(rawStr).trim();
    if (!s) return null;

    s = s.replace(/\s*(?:vnd|dong|d)\s*$/i, "").trim();
    if (!s) return null;

    // Dạng "1tr5", "1tr25", "1 trieu 5", "1m5"
    let m = /^(\d+)\s*(?:tr|trieu|cu|m)\s*(\d+)$/.exec(s);
    if (m) {
      const whole = Number(m[1]);
      const decStr = m[2];
      const frac = Number(decStr) / Math.pow(10, decStr.length);
      return {
        value: Math.round((whole + frac) * 1000000),
        multiplier: 1000000,
        hasExplicitUnit: true
      };
    }

    // Dạng "200k5"
    m = /^(\d+)\s*(?:k|ng|nghin|ngan)\s*(\d+)$/.exec(s);
    if (m) {
      const whole = Number(m[1]);
      const decStr = m[2];
      const frac = Number(decStr) / Math.pow(10, decStr.length);
      return {
        value: Math.round((whole + frac) * 1000),
        multiplier: 1000,
        hasExplicitUnit: true
      };
    }

    // Tách hậu tố đơn vị tiền (k / nghìn / ngàn / tr / triệu / m)
    m = /^([\d.,]+)\s*(k|ng|nghin|ngan|tr|trieu|cu|m)?$/.exec(s);
    if (!m) return null;

    const numPart = m[1];
    const unitPart = m[2] || "";
    let multiplier = 1;
    let hasExplicitUnit = false;

    if (unitPart) {
      hasExplicitUnit = true;
      if (unitPart === "tr" || unitPart === "trieu" || unitPart === "cu" || unitPart === "m") {
        multiplier = 1000000;
      } else {
        multiplier = 1000;
      }
    }

    let numeric = NaN;
    if (hasExplicitUnit) {
      // Với hậu tố k/tr: dấu chấm hoặc phẩy thường là phần thập phân (VD: 1.5tr, 1,5tr, 2.5k),
      // trừ khi có đúng định dạng phân tách hàng nghìn kiểu 1.200k
      if (/^\d{1,3}([.,]\d{3})+$/.test(numPart) && multiplier === 1000 && Number(numPart.replace(/[.,]/g, "")) >= 10000) {
        numeric = Number(numPart.replace(/[.,]/g, ""));
        multiplier = 1;
      } else {
        numeric = Number(numPart.replace(",", "."));
      }
    } else {
      // Không có hậu tố: "200.000", "1.250.000", "200,000" là dấu phân cách hàng nghìn
      if (/^\d{1,3}([.,]\d{3})+$/.test(numPart)) {
        numeric = Number(numPart.replace(/[.,]/g, ""));
      } else if (/^\d+[.,]\d+$/.test(numPart)) {
        // VD: "1.5" trong cụm "1.5 - 2tr" (thừa kế đơn vị tr)
        numeric = Number(numPart.replace(",", "."));
      } else {
        numeric = Number(numPart.replace(/[.,]/g, ""));
      }
    }

    if (!Number.isFinite(numeric) || numeric < 0) return null;

    let finalValue = numeric * multiplier;
    if (!hasExplicitUnit) {
      if (inheritedMultiplier > 1 && numeric < 1000) {
        finalValue = numeric * inheritedMultiplier;
        multiplier = inheritedMultiplier;
      } else if (allowBareThousand && numeric > 0 && numeric < 1000) {
        // Sản phẩm Minh Long thấp nhất 5,000 đ -> nhập số < 1000 (VD: 200) hiểu là 200,000 đ
        finalValue = numeric * 1000;
        multiplier = 1000;
      }
    }

    return {
      value: Math.round(finalValue),
      multiplier,
      hasExplicitUnit
    };
  }

  /**
   * Giải mã 2 ô nhập Giá từ / Giá đến trên giao diện Bộ lọc thông minh.
   * Hỗ trợ gõ "~300k" hoặc "khoảng 300k" vào ô Giá từ (khi ô Giá đến để trống) để tự lấy ±20%.
   */
  function resolveUiPriceFilter(rawMinInput, rawMaxInput, approxRatio) {
    const ratio = Number(approxRatio) > 0 ? Number(approxRatio) : DEFAULT_APPROX_RATIO;
    const minStr = String(rawMinInput || "").trim();
    const maxStr = String(rawMaxInput || "").trim();

    if (!minStr && !maxStr) return null;

    const foldedMin = foldKeepChars(minStr);
    const approxMatch = /^(?:~|≈|khoang|tam|quanh|xap\s*xi)\s*(.+?)(?:\s*(?:±|\+-)\s*(\d{1,2})\s*%)?$/.exec(foldedMin);
    if (approxMatch && !maxStr) {
      const parsedTarget = parseMoneyValue(approxMatch[1], { allowBareThousand: true });
      if (parsedTarget && parsedTarget.value > 0) {
        const customRatio = approxMatch[2] ? Number(approxMatch[2]) / 100 : ratio;
        const lo = Math.max(0, Math.round(parsedTarget.value * (1 - customRatio)));
        const hi = Math.round(parsedTarget.value * (1 + customRatio));
        return {
          min: lo,
          max: hi,
          isApprox: true,
          target: parsedTarget.value,
          ratio: customRatio
        };
      }
    }

    const pMax = maxStr ? parseMoneyValue(maxStr, { allowBareThousand: true }) : null;
    const pMin = minStr
      ? parseMoneyValue(minStr.replace(/^[~≈]\s*/, ""), {
          allowBareThousand: true,
          inheritedMultiplier: pMax && pMax.hasExplicitUnit ? pMax.multiplier : 0
        })
      : null;

    let minVal = pMin ? pMin.value : null;
    let maxVal = pMax ? pMax.value : null;

    if (minVal == null && maxVal == null) return null;
    if (minVal != null && maxVal != null && minVal > maxVal) {
      const tmp = minVal;
      minVal = maxVal;
      maxVal = tmp;
    }

    return {
      min: minVal,
      max: maxVal,
      isApprox: false,
      target: null,
      ratio
    };
  }

  function parseQtyNumber(raw) {
    const clean = String(raw || "").replace(/[.,\s]/g, "");
    if (!/^\d+$/.test(clean)) return null;
    const n = Number(clean);
    return Number.isFinite(n) ? n : null;
  }

  function normalizeWarehouseToken(rawWh) {
    const s = foldKeepChars(rawWh).replace(/\s+/g, " ").trim();
    if (!s) return null;
    if (s.includes("ha noi") || s === "hn" || s === "khn" || s.endsWith(" hn") || s.endsWith(" khn")) {
      return "HN";
    }
    if (s.includes("nha may") || s === "nm" || s.endsWith(" nm")) {
      return "NM";
    }
    if (s.includes("tong") || s.includes("tat ca") || s.includes("ca hai")) {
      return "ALL";
    }
    return null;
  }

  function normalizeMetricToken(rawMetric) {
    const s = foldKeepChars(rawMetric).replace(/\s+/g, " ").trim();
    if (!s) return null;
    if (s.includes("ao") || s === "ta") return "TA";
    if (s.includes("thuc") || s === "tt") return "TT";
    return null;
  }

  function looksLikeMultiSkuCommaList(rawQuery) {
    const s = String(rawQuery || "").trim();
    if (!s || (!s.includes(",") && !s.includes(";"))) return false;
    const folded = foldKeepChars(s);
    if (/\b(?:ton|thuc|ao|gia|khoang|duoi|tren|nha\s*may|ha\s*noi)\b/.test(folded)) {
      return false;
    }
    if (/(?:>=|<=|≥|≤|~|\d+\s*(?:k|tr|trieu|nghin|ngan)\b)/.test(folded)) {
      return false;
    }
    const parts = s.split(/[,;]+/).map((p) => p.trim()).filter(Boolean);
    return parts.length >= 2 && parts.every((p) => /^[A-Za-z0-9._/-]+$/.test(p));
  }

  /**
   * Phân tích câu tìm kiếm thông minh bằng ngôn ngữ tự nhiên tiếng Việt.
   * Ví dụ:
   * - "bộ trà tồn ảo hn từ 50 trở lên giá khoảng 500k"
   * - "dĩa tròn nm thực >= 200 giá 100-300k"
   * - "tồn thực ở hn từ 100 giá dưới 200k"
   */
  function parseSmartQuery(rawQuery, defaultMetric) {
    const fallbackMetric = defaultMetric === "TA" ? "TA" : "TT";
    const orig = cleanOriginalNfc(rawQuery);
    if (!orig.trim() || looksLikeMultiSkuCommaList(orig)) {
      return {
        textQuery: orig.trim(),
        stockRules: [],
        priceRule: null,
        hasSmartClauses: false
      };
    }

    const folded = foldKeepChars(orig);
    const removals = []; // [{ start, end }]
    let priceRule = null;
    const stockRules = [];

    function overlaps(start, end) {
      for (let i = 0; i < removals.length; i++) {
        const r = removals[i];
        if (start < r.end && end > r.start) return true;
      }
      return false;
    }

    function markRemoval(start, end) {
      removals.push({ start, end });
    }

    const MONEY_WITH_UNIT =
      "(?:\\d+\\s*(?:tr|trieu|cu|m|k|ng|nghin|ngan)\\s*\\d+|\\d+(?:[.,]\\d+)*\\s*(?:k|ng|nghin|ngan|tr|trieu|cu|m))";
    const ANY_MONEY =
      "(?:\\d+\\s*(?:tr|trieu|cu|m|k|ng|nghin|ngan)\\s*\\d+|\\d+(?:[.,]\\d+)*(?:\\s*(?:k|ng|nghin|ngan|tr|trieu|cu|m|d|vnd|dong))?)";
    const NOT_DIMENSION_AFTER = "(?!\\s*(?:cm|mm|ml|l|lit|kg|gr|inch|mon|cai|bo|chiec|sp)\\b)";

    function isFalseGiaPrefix(matchStart) {
      const before = folded.slice(Math.max(0, matchStart - 10), matchStart);
      return /(?:hoang|dai|quan|chuyen|tham)\s+$/.test(before);
    }

    // 1A. Khoảng giá có từ khóa "giá": VD "giá 200k - 500k", "giá khoảng 200 - 400k", "giá từ 300000 đến 600000"
    const rePriceRangeWithWord = new RegExp(
      "(?:^|[\\s,;])(" +
        "gia(?:\\s+(?:ban|le))?\\s*(?:(?:khoang|tam|quanh|tu)\\s+)?" +
        "(" + ANY_MONEY + ")\\s*(?:-|–|—|~|\\.\\.|den|toi)\\s*(" + ANY_MONEY + ")" +
        "(?:\\s*(?:d|vnd|dong))?" +
      ")" + NOT_DIMENSION_AFTER + "(?=$|[\\s,;])",
      "g"
    );

    let m;
    while ((m = rePriceRangeWithWord.exec(folded)) !== null) {
      const fullOff = m.index + m[0].indexOf(m[1]);
      const fullEnd = fullOff + m[1].length;
      if (overlaps(fullOff, fullEnd) || isFalseGiaPrefix(fullOff)) continue;
      const p2 = parseMoneyValue(m[3], { allowBareThousand: true });
      const p1 = parseMoneyValue(m[2], {
        allowBareThousand: true,
        inheritedMultiplier: p2 && p2.hasExplicitUnit ? p2.multiplier : 0
      });
      if (p1 && p2 && (p1.value > 0 || p2.value > 0)) {
        priceRule = {
          min: Math.min(p1.value, p2.value),
          max: Math.max(p1.value, p2.value),
          isApprox: false,
          target: null
        };
        markRemoval(fullOff, fullEnd);
        break;
      }
    }

    // 1B. Khoảng giá không cần chữ "giá" khi vế sau có đơn vị tiền (k / nghìn / tr / triệu): VD "200-500k", "500k đến 1.2tr"
    if (!priceRule) {
      const rePriceRangeUnit = new RegExp(
        "(?:^|[\\s,;])(" +
          "(?:(?:khoang|tam|tu)\\s+)?" +
          "(" + ANY_MONEY + ")\\s*(?:-|–|—|\\.\\.|den|toi)\\s*(" + MONEY_WITH_UNIT + ")" +
        ")" + NOT_DIMENSION_AFTER + "(?=$|[\\s,;])",
        "g"
      );
      while ((m = rePriceRangeUnit.exec(folded)) !== null) {
        const fullOff = m.index + m[0].indexOf(m[1]);
        const fullEnd = fullOff + m[1].length;
        if (overlaps(fullOff, fullEnd)) continue;
        const p2 = parseMoneyValue(m[3], { allowBareThousand: false });
        const p1 = parseMoneyValue(m[2], {
          allowBareThousand: false,
          inheritedMultiplier: p2 ? p2.multiplier : 0
        });
        if (p1 && p2) {
          priceRule = {
            min: Math.min(p1.value, p2.value),
            max: Math.max(p1.value, p2.value),
            isApprox: false,
            target: null
          };
          markRemoval(fullOff, fullEnd);
          break;
        }
      }
    }

    // 1C. Giá tối thiểu / Giá tối đa (có chữ "giá", hoặc có đơn vị k/tr rõ ràng): VD "giá dưới 200k", "giá từ 500k trở lên", "dưới 150k"
    if (!priceRule) {
      const rePriceBoundWithWord = new RegExp(
        "(?:^|[\\s,;])(" +
          "gia(?:\\s+(?:ban|le))?\\s*(tu|tren|lon\\s*hon|toi\\s*thieu|duoi|nho\\s*hon|toi\\s*da|>=|≥|>|<=|≤|<)\\s*(" + ANY_MONEY + ")" +
          "(?:\\s*(?:d|vnd|dong))?(?:\\s*tro\\s*(?:len|xuong))?" +
        ")" + NOT_DIMENSION_AFTER + "(?=$|[\\s,;])",
        "g"
      );
      while ((m = rePriceBoundWithWord.exec(folded)) !== null) {
        const fullOff = m.index + m[0].indexOf(m[1]);
        const fullEnd = fullOff + m[1].length;
        if (overlaps(fullOff, fullEnd) || isFalseGiaPrefix(fullOff)) continue;
        const opWord = m[2].replace(/\s+/g, " ");
        const pv = parseMoneyValue(m[3], { allowBareThousand: true });
        if (pv && pv.value > 0) {
          const isMax = opWord === "duoi" || opWord === "nho hon" || opWord === "toi da" || opWord === "<=" || opWord === "≤" || opWord === "<";
          priceRule = {
            min: isMax ? null : pv.value,
            max: isMax ? pv.value : null,
            isApprox: false,
            target: null
          };
          markRemoval(fullOff, fullEnd);
          break;
        }
      }
    }

    // 1D. Giá xấp xỉ: "giá khoảng 300k", "giá tầm 1tr2", "giá ~300k", "giá 300k", "~300k", "khoảng 300k"
    if (!priceRule) {
      const rePriceApproxWithWord = new RegExp(
        "(?:^|[\\s,;])(" +
          "gia(?:\\s+(?:ban|le))?\\s*((?:khoang|tam|quanh|co|xap\\s*xi|gan)\\s*)?([~≈])?\\s*(" + ANY_MONEY + ")" +
          "(?:\\s*(?:±|\\+-)\\s*(\\d{1,2})\\s*%)?(?:\\s*(?:d|vnd|dong))?" +
        ")" + NOT_DIMENSION_AFTER + "(?=$|[\\s,;])",
        "g"
      );
      while ((m = rePriceApproxWithWord.exec(folded)) !== null) {
        const fullOff = m.index + m[0].indexOf(m[1]);
        const fullEnd = fullOff + m[1].length;
        if (overlaps(fullOff, fullEnd) || isFalseGiaPrefix(fullOff)) continue;
        const hasApproxKeyword = Boolean(m[2] || m[3]);
        const pv = parseMoneyValue(m[4], { allowBareThousand: hasApproxKeyword });
        if (!pv || pv.value <= 0) continue;
        // Nếu chỉ viết "gia <số>" không có chữ "khoảng/tầm/~", yêu cầu có đơn vị tiền (k/tr) hoặc số >= 5000
        if (!hasApproxKeyword && !pv.hasExplicitUnit && pv.value < 5000) continue;
        const ratio = m[5] ? Number(m[5]) / 100 : DEFAULT_APPROX_RATIO;
        priceRule = {
          min: Math.max(0, Math.round(pv.value * (1 - ratio))),
          max: Math.round(pv.value * (1 + ratio)),
          isApprox: true,
          target: pv.value,
          ratio
        };
        markRemoval(fullOff, fullEnd);
        break;
      }
    }

    if (!priceRule) {
      // Không có chữ "giá" nhưng có đơn vị tiền tệ rõ ràng (k / tr): "~300k", "khoảng 300k", "dưới 200k", "trên 500k"
      const rePriceStandaloneUnit = new RegExp(
        "(?:^|[\\s,;])(" +
          "(khoang|tam|quanh|xap\\s*xi|~|≈|duoi|tren|tu|>=|≥|>|<=|≤|<)\\s*[~≈]?\\s*(" + MONEY_WITH_UNIT + ")" +
          "(?:\\s*(?:±|\\+-)\\s*(\\d{1,2})\\s*%)?(?:\\s*tro\\s*(?:len|xuong))?" +
        ")(?=$|[\\s,;])",
        "g"
      );
      while ((m = rePriceStandaloneUnit.exec(folded)) !== null) {
        const fullOff = m.index + m[0].indexOf(m[1]);
        const fullEnd = fullOff + m[1].length;
        if (overlaps(fullOff, fullEnd)) continue;
        const kw = m[2].replace(/\s+/g, " ");
        const pv = parseMoneyValue(m[3], { allowBareThousand: false });
        if (pv && pv.value > 0) {
          if (kw === "duoi" || kw === "<=" || kw === "≤" || kw === "<") {
            priceRule = { min: null, max: pv.value, isApprox: false, target: null };
          } else if (kw === "tren" || kw === "tu" || kw === ">=" || kw === "≥" || kw === ">") {
            priceRule = { min: pv.value, max: null, isApprox: false, target: null };
          } else {
            const ratio = m[4] ? Number(m[4]) / 100 : DEFAULT_APPROX_RATIO;
            priceRule = {
              min: Math.max(0, Math.round(pv.value * (1 - ratio))),
              max: Math.round(pv.value * (1 + ratio)),
              isApprox: true,
              target: pv.value,
              ratio
            };
          }
          markRemoval(fullOff, fullEnd);
          break;
        }
      }
    }

    // 2. Cú pháp Tồn kho ("tồn thực/ảo ở HN/NM từ bao nhiêu trở lên")
    const WH_GROUP = "(?:kho\\s+(?:ha\\s*noi|nha\\s*may|khn|hn|nm)|ha\\s*noi|nha\\s*may|khn|hn|nm|tong)";

    function resolveOp(opRaw, dirRaw) {
      if (opRaw === ">" || opRaw === "tren") return ">";
      if (opRaw === "<=" || opRaw === "≤" || dirRaw === "xuong") return "<=";
      if (opRaw === "<" || opRaw === "duoi") return "<";
      return ">=";
    }

    // Mẫu 2A: Kho đứng trước + Từ khóa Tồn/Thực/Ảo ("ở hn tồn thực từ 80", "kho hn ảo >= 100", "nm thực 200+")
    const reWhWithMetric = new RegExp(
      "(?:^|[\\s,;])(" +
        "(?:(?:o|tai|ben)\\s+)?" +
        "(" + WH_GROUP + ")" +
        "\\s+(?:co\\s+)?(ton\\s*(?:kho\\s*)?(?:thuc|ao)|ton(?:\\s*kho)?|thuc|ao|tt|ta)" +
        "\\s*(?:(tu|tren|duoi|>=|≥|>|<=|≤|<|=)\\s*)?" +
        "(\\d[\\d.]*)\\s*(\\+)?" +
        "(?:\\s*(?:sp|san\\s*pham|cai|bo|chiec|mon))?" +
        "(?:\\s*tro\\s*(len|xuong))?" +
      ")(?=$|[\\s,;])",
      "g"
    );

    while ((m = reWhWithMetric.exec(folded)) !== null) {
      const fullOff = m.index + m[0].indexOf(m[1]);
      const fullEnd = fullOff + m[1].length;
      if (overlaps(fullOff, fullEnd)) continue;

      const qty = parseQtyNumber(m[5]);
      if (qty == null) continue;

      const scope = normalizeWarehouseToken(m[2]) || "ALL";
      const parsedMetric = normalizeMetricToken(m[3]);
      const explicitMetric = Boolean(parsedMetric);
      const metric = parsedMetric || fallbackMetric;
      const op = resolveOp(m[4] || "", m[7] || "");

      stockRules.push({ scope, metric, op, qty, explicitMetric });
      markRemoval(fullOff, fullEnd);
    }

    // Mẫu 2B: Bắt đầu bằng "tồn / tồn thực / tồn ảo / tt / ta" ("tồn thực ở hn từ 100 trở lên", "tồn từ 500")
    const reStockFirst = new RegExp(
      "(?:^|[\\s,;])(" +
        "(?:co\\s+)?" +
        "(ton\\s*(?:kho\\s*)?(?:thuc|ao)|ton(?:\\s*kho)?|tt|ta)" +
        "(?:\\s+(?:o|tai|ben))?" +
        "(?:\\s+(" + WH_GROUP + "))?" +
        "(?:\\s+(thuc|ao|tt|ta))?" +
        "\\s*(?:(tu|tren|duoi|>=|≥|>|<=|≤|<|=)\\s*)?" +
        "(\\d[\\d.]*)\\s*(\\+)?" +
        "(?:\\s*(?:sp|san\\s*pham|cai|bo|chiec|mon))?" +
        "(?:\\s*tro\\s*(len|xuong))?" +
      ")(?=$|[\\s,;])",
      "g"
    );

    while ((m = reStockFirst.exec(folded)) !== null) {
      const fullOff = m.index + m[0].indexOf(m[1]);
      const fullEnd = fullOff + m[1].length;
      if (overlaps(fullOff, fullEnd)) continue;

      const qty = parseQtyNumber(m[6]);
      if (qty == null) continue;

      const metricFromHead = normalizeMetricToken(m[2]);
      const metricFromTail = normalizeMetricToken(m[4]);
      const explicitMetric = Boolean(metricFromHead || metricFromTail);
      const metric = metricFromTail || metricFromHead || fallbackMetric;
      const scope = normalizeWarehouseToken(m[3]) || "ALL";
      const op = resolveOp(m[5] || "", m[8] || "");

      stockRules.push({ scope, metric, op, qty, explicitMetric });
      markRemoval(fullOff, fullEnd);
    }

    // Mẫu 2C: Kho + Toán tử số lượng trực tiếp không ghi chữ tồn ("hn >= 100", "kho hn từ 50 trở lên", "nm 200+")
    const reWhOpOnly = new RegExp(
      "(?:^|[\\s,;])(" +
        "(?:(?:o|tai|ben)\\s+)?" +
        "(" + WH_GROUP + ")" +
        "\\s*(?:(tu|tren|duoi|>=|≥|>|<=|≤|<|=)\\s*)?" +
        "(\\d[\\d.]*)\\s*(\\+)?" +
        "(?:\\s*(?:sp|san\\s*pham|cai|bo|chiec|mon))?" +
        "(?:\\s*tro\\s*(len|xuong))?" +
      ")(?=$|[\\s,;])",
      "g"
    );

    while ((m = reWhOpOnly.exec(folded)) !== null) {
      const fullOff = m.index + m[0].indexOf(m[1]);
      const fullEnd = fullOff + m[1].length;
      if (overlaps(fullOff, fullEnd)) continue;

      const hasOpWord = Boolean(m[3] || m[5] || m[6]);
      if (!hasOpWord) continue;

      const qty = parseQtyNumber(m[4]);
      if (qty == null) continue;

      const scope = normalizeWarehouseToken(m[2]) || "ALL";
      const op = resolveOp(m[3] || "", m[6] || "");

      stockRules.push({ scope, metric: fallbackMetric, op, qty, explicitMetric: false });
      markRemoval(fullOff, fullEnd);
    }

    if (!removals.length) {
      return {
        textQuery: orig.trim(),
        stockRules: [],
        priceRule: null,
        hasSmartClauses: false
      };
    }

    // Cắt các mệnh đề thông minh đã nhận diện ra khỏi chuỗi từ khóa gốc (1-1 index với orig NFC)
    removals.sort((a, b) => a.start - b.start);
    let cursor = 0;
    const keptParts = [];
    for (let i = 0; i < removals.length; i++) {
      const r = removals[i];
      if (r.start > cursor) {
        keptParts.push(orig.slice(cursor, r.start));
      }
      cursor = Math.max(cursor, r.end);
    }
    if (cursor < orig.length) {
      keptParts.push(orig.slice(cursor));
    }

    // Dọn từ nối thừa ở biên ("sp có", "sản phẩm có", dấu phẩy/chấm phẩy thừa)
    let remaining = keptParts
      .join(" ")
      .replace(/^[\s,;.·|-]+|[\s,;.·|-]+$/g, "")
      .replace(/\s{2,}/g, " ")
      .trim();

    const remFold = foldKeepChars(remaining);
    if (/^(?:tim\s+)?(?:sp|san\s*pham)(?:\s+co)?$/.test(remFold) || /^(?:co|tim)$/.test(remFold)) {
      remaining = "";
    } else {
      // Bóc tiền tố giao tiếp kiểu "tìm sp ..." ở đầu câu nếu còn từ khóa sản phẩm phía sau
      const prefixMatch = /^(?:tim\s+)?(?:sp|san\s*pham)\s+/.exec(remFold);
      if (prefixMatch) {
        remaining = remaining.slice(prefixMatch[0].length).replace(/\s+co$/, "").trim();
      }
    }

    return {
      textQuery: remaining,
      stockRules,
      priceRule,
      hasSmartClauses: Boolean(stockRules.length || priceRule)
    };
  }

  function getStockValueForRule(combItem, rowItem, viewMode, whFilter, rule) {
    const scope = rule.scope || "ALL";
    const isTA = rule.metric === "TA";

    if (viewMode === "nm" && rowItem && scope !== "HN") {
      return isTA ? Number(rowItem.ta) || 0 : Number(rowItem.tt) || 0;
    }
    if (viewMode === "hn" && rowItem && scope !== "NM") {
      return isTA ? Number(rowItem.ta) || 0 : Number(rowItem.tt) || 0;
    }

    const c = combItem || rowItem;
    if (!c) return 0;

    if (scope === "HN") {
      return isTA ? Number(c.hnTA) || 0 : Number(c.hnTT) || 0;
    }
    if (scope === "NM") {
      if (whFilter && whFilter.startsWith("WH:") && c.nmByKho instanceof Map) {
        const sub = c.nmByKho.get(whFilter.slice(3));
        if (!sub) return 0;
        return isTA ? Number(sub.ta) || 0 : Number(sub.tt) || 0;
      }
      return isTA ? Number(c.nmTA) || 0 : Number(c.nmTT) || 0;
    }
    return isTA ? Number(c.totalTA) || 0 : Number(c.totalTT) || 0;
  }

  function matchesStockRule(val, rule) {
    const q = Number(rule.qty) || 0;
    switch (rule.op) {
      case ">":
        return val > q;
      case "<=":
        return val <= q;
      case "<":
        return val < q;
      default:
        return val >= q;
    }
  }

  function matchesPriceRule(itemPriceVnd, priceRule) {
    if (!priceRule) return true;
    const p = Number(itemPriceVnd) || 0;
    if (p <= 0) return false;
    if (priceRule.min != null && p < priceRule.min) return false;
    if (priceRule.max != null && p > priceRule.max) return false;
    return true;
  }

  function formatStockRuleLabel(rule) {
    const scopeMap = {
      HN: "Kho HN",
      NM: "Kho NM",
      ALL: "Tổng HN+NM"
    };
    const metricLabel = rule.metric === "TA" ? "Tồn ảo" : "Tồn thực";
    const opMap = {
      ">=": "≥",
      ">": ">",
      "<=": "≤",
      "<": "<"
    };
    return (
      (scopeMap[rule.scope] || "Tổng") +
      " · " +
      metricLabel +
      " " +
      (opMap[rule.op] || "≥") +
      " " +
      Number(rule.qty || 0).toLocaleString("en-US")
    );
  }

  function formatPriceRuleLabel(priceRule, vatLabel) {
    if (!priceRule) return "";
    const prefix = "Giá" + (vatLabel ? " (" + vatLabel + ")" : "") + ": ";
    if (priceRule.isApprox && priceRule.target) {
      return (
        prefix +
        "~" +
        fmtVnd(priceRule.target) +
        " đ (" +
        fmtVnd(priceRule.min) +
        " – " +
        fmtVnd(priceRule.max) +
        " đ)"
      );
    }
    if (priceRule.min != null && priceRule.max != null) {
      return prefix + fmtVnd(priceRule.min) + " – " + fmtVnd(priceRule.max) + " đ";
    }
    if (priceRule.min != null) {
      return prefix + "≥ " + fmtVnd(priceRule.min) + " đ";
    }
    if (priceRule.max != null) {
      return prefix + "≤ " + fmtVnd(priceRule.max) + " đ";
    }
    return "";
  }

  /**
   * Định dạng chuỗi số tiền đang gõ thành dạng có dấu phẩy phân tách hàng nghìn (VD: 4000000 -> 4,000,000),
   * giữ nguyên vị trí con trỏ và vẫn cho phép gõ hậu tố tắt như 200k, 1.5tr, ~300,000.
   */
  function formatPriceInputString(rawValue, caretPos, isUserDecimalMode) {
    const raw = String(rawValue == null ? "" : rawValue);
    const caret = typeof caretPos === "number" ? caretPos : raw.length;
    if (!raw) {
      return { text: "", caret: 0, decimalMode: false };
    }

    // Nếu có chữ cái (k, tr, m, khoảng...) thì giữ nguyên để người dùng gõ tự nhiên
    if (/[a-zA-ZÀ-ỹ]/.test(raw)) {
      return { text: raw, caret, decimalMode: false };
    }

    // Nếu kết thúc bằng dấu chấm hoặc phẩy (VD: "1." hoặc "1," để chuẩn bị gõ "1.5tr") thì giữ nguyên
    if (/[.,]\s*$/.test(raw)) {
      return { text: raw, caret, decimalMode: true };
    }

    const matchPrefix = /^(\s*[~≈]?\s*)(.*)$/.exec(raw);
    if (!matchPrefix) {
      return { text: raw, caret, decimalMode: false };
    }
    const prefix = matchPrefix[1];
    const body = matchPrefix[2];

    // Nếu đang ở chế độ gõ số thập phân ngắn kiểu "1.5" hoặc "1,5" (chờ gõ thêm "tr")
    if (/^\d{1,3}\.\d{1,2}$/.test(body) || (isUserDecimalMode && /^\d{1,3},\d{1,2}$/.test(body))) {
      return { text: raw, caret, decimalMode: true };
    }

    // Chỉ xử lý khi phần thân thuần chữ số và dấu phân tách nhóm nghìn (phẩy, chấm, khoảng trắng)
    if (!/^[\d.,\s]+$/.test(body)) {
      return { text: raw, caret, decimalMode: false };
    }

    // Đếm số ký tự có nghĩa (tiền tố ~ + chữ số) nằm trước con trỏ hiện tại
    let sigBeforeCaret = 0;
    for (let i = 0; i < Math.min(caret, raw.length); i++) {
      const ch = raw[i];
      if (i < prefix.length) {
        if (!/\s/.test(ch)) sigBeforeCaret++;
      } else if (ch >= "0" && ch <= "9") {
        sigBeforeCaret++;
      }
    }

    const cleanPrefix = prefix.trim() ? prefix.trim() : "";
    let digits = body.replace(/\D/g, "");
    if (!digits) {
      return { text: cleanPrefix, caret: cleanPrefix.length, decimalMode: false };
    }

    // Bỏ số 0 dư ở đầu (trừ khi chỉ gõ duy nhất số "0")
    const trimmedDigits = digits.replace(/^0+(?=\d)/, "");
    const leadingRemoved = digits.length - trimmedDigits.length;
    digits = trimmedDigits;
    const targetSig = Math.max(
      cleanPrefix.length,
      sigBeforeCaret - leadingRemoved
    );

    const formattedDigits = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    const nextText = cleanPrefix + formattedDigits;

    if (targetSig <= 0) {
      return { text: nextText, caret: 0, decimalMode: false };
    }

    let seenSig = 0;
    let nextCaret = nextText.length;
    for (let i = 0; i < nextText.length; i++) {
      const ch = nextText[i];
      if (i < cleanPrefix.length || (ch >= "0" && ch <= "9")) {
        seenSig++;
        if (seenSig === targetSig) {
          nextCaret = i + 1;
          break;
        }
      }
    }

    return { text: nextText, caret: nextCaret, decimalMode: false };
  }

  /**
   * Gắn bộ tự động phân tách hàng nghìn trực tiếp vào thẻ <input> giá tiền
   * (hỗ trợ Backspace/Delete xuyên qua dấu phẩy mượt mà).
   */
  function attachPriceInputFormatter(inputEl, onValueChange) {
    if (!inputEl) return;
    let decimalMode = false;

    inputEl.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const start = inputEl.selectionStart;
      const end = inputEl.selectionEnd;
      if (start == null || start !== end) return;
      const val = inputEl.value || "";
      if (e.key === "Backspace" && start > 0 && val[start - 1] === "," && !decimalMode) {
        inputEl.setSelectionRange(start - 1, start - 1);
      } else if (e.key === "Delete" && start < val.length && val[start] === "," && !decimalMode) {
        inputEl.setSelectionRange(start + 1, start + 1);
      }
    });

    inputEl.addEventListener("input", () => {
      const prevVal = inputEl.value;
      const prevCaret = inputEl.selectionStart;
      const res = formatPriceInputString(prevVal, prevCaret, decimalMode);
      decimalMode = res.decimalMode;
      if (res.text !== prevVal) {
        inputEl.value = res.text;
        try {
          inputEl.setSelectionRange(res.caret, res.caret);
        } catch {
          // ignore on unsupported input types
        }
      }
      if (typeof onValueChange === "function") {
        onValueChange(inputEl.value);
      }
    });
  }

  return {
    parseMoneyValue,
    resolveUiPriceFilter,
    parseSmartQuery,
    getStockValueForRule,
    matchesStockRule,
    matchesPriceRule,
    formatStockRuleLabel,
    formatPriceRuleLabel,
    formatPriceInputString,
    attachPriceInputFormatter,
    fmtVnd,
    fmtShortVnd
  };
});
