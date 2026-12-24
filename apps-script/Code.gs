/**
 * Google Apps Script Web App Backend cho Ứng dụng Báo giá Minh Long I
 * Hướng dẫn triển khai:
 * 1. Mở Google Sheet -> Tiện ích mở rộng (Extensions) -> Apps Script
 * 2. Dán toàn bộ mã này vào Code.gs và Lưu (Ctrl+S)
 * 3. Nhấn Triển khai (Deploy) -> Tùy chọn triển khai mới (New deployment) -> Loại: Ứng dụng web (Web app)
 *    - Thực thi dưới dạng (Execute as): Tôi (Me)
 *    - Người có quyền truy cập (Who has access): Bất kỳ ai (Anyone)
 * 4. Sao chép URL Web App và dán vào mục "Cấu hình Google Sheets" trên web báo giá.
 */

var FALLBACK_SPREADSHEET_ID = "1zFyuoilawTcTmjXGaNyMf06ANJdiF8U8iOuSkPq3INM";
var DEFAULT_ADMIN_HASH = "ccf43a0f99e500a8374dcaf7ddd3de0b4c883c93af3b83b1a822258ec2dc905d";

function sha256Hex_(str) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(str || ""), Utilities.Charset.UTF_8);
  var out = [];
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i];
    if (b < 0) b += 256;
    var h = b.toString(16);
    out.push(h.length === 1 ? "0" + h : h);
  }
  return out.join("");
}

function getConfiguredAdminPassword_(ss) {
  var sheet = ss.getSheetByName("CauHinh");
  if (!sheet || sheet.getLastRow() < 2) return "";
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getDisplayValues();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][0] || "").trim() === "admin_password") {
      return String(rows[i][1] || "").trim();
    }
  }
  return "";
}

function verifyAdmin_(ss, inputPassword) {
  var pwd = String(inputPassword == null ? "" : inputPassword);
  if (!pwd) return false;
  var configured = getConfiguredAdminPassword_(ss);
  if (configured) {
    return pwd === configured || sha256Hex_(pwd) === configured;
  }
  return sha256Hex_(pwd) === DEFAULT_ADMIN_HASH;
}

function updateAdminPassword_(ss, newPassword) {
  var sheet = ss.getSheetByName("CauHinh");
  if (!sheet) throw new Error("Không tìm thấy sheet CauHinh");
  var clean = String(newPassword || "").trim();
  if (clean.length < 4) throw new Error("Mật khẩu mới phải có ít nhất 4 ký tự");
  var lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    var keys = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i][0] || "").trim() === "admin_password") {
        sheet.getRange(i + 2, 2).setValue(clean);
        return true;
      }
    }
  }
  sheet.appendRow(["admin_password", clean, "Mật khẩu Admin xem lịch sử báo giá (chỉ kiểm tra ở máy chủ, không gửi ra web)"]);
  return true;
}

function getSpreadsheet_() {
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  return SpreadsheetApp.openById(FALLBACK_SPREADSHEET_ID);
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function foldVi_(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function isHiddenFromPublic_(q) {
  if (!q) return false;
  var p = q.payload || {};
  var fields = [q.tenNvkd, p.tenNvkd, q.tenKhachHang, p.tenKhachHang, q.nguoiLienHe, p.nguoiLienHe];
  for (var i = 0; i < fields.length; i++) {
    if (foldVi_(fields[i]).indexOf("nguyen duc anh") !== -1) {
      return true;
    }
  }
  return false;
}

function readPublicQuotes_(ss) {
  var all = readQuotes_(ss);
  var out = [];
  for (var i = 0; i < all.length; i++) {
    if (!isHiddenFromPublic_(all[i])) {
      out.push(all[i]);
    }
  }
  return out;
}

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : "bootstrap";
    var ss = getSpreadsheet_();

    if (action === "ping") {
      var prodSheet = ss.getSheetByName("SanPham");
      return jsonResponse_({
        ok: true,
        spreadsheetName: ss.getName(),
        spreadsheetId: ss.getId(),
        spreadsheetUrl: ss.getUrl(),
        productCount: prodSheet ? Math.max(0, prodSheet.getLastRow() - 1) : 0
      });
    }

    if (action === "invPing") {
      ensureAllInvSheets_(ss);
      return jsonResponse_({
        ok: true,
        spreadsheetName: ss.getName(),
        spreadsheetId: ss.getId(),
        spreadsheetUrl: ss.getUrl(),
        meta: readInvMeta_(ss)
      });
    }

    if (action === "invMeta") {
      ensureAllInvSheets_(ss);
      return jsonResponse_({
        ok: true,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        meta: readInvMeta_(ss),
        logs: readInvLogs_(ss)
      });
    }

    if (action === "invBootstrap") {
      ensureAllInvSheets_(ss);
      return jsonResponse_({
        ok: true,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        meta: readInvMeta_(ss),
        logs: readInvLogs_(ss),
        hnRows: readInventorySheet_(ss, INV_SHEET_HN, 11, [7, 8]),
        nmRows: readInventorySheet_(ss, INV_SHEET_NM, 8, [6, 7])
      });
    }

    if (action === "loanPing") {
      var loanSheet = ensureLoanSheet_(ss);
      return jsonResponse_({
        ok: true,
        spreadsheetName: ss.getName(),
        spreadsheetId: ss.getId(),
        spreadsheetUrl: ss.getUrl(),
        loanCount: loanSheet ? Math.max(0, loanSheet.getLastRow() - 1) : 0,
        hasGeminiKey: Boolean(getGeminiApiKey_(ss))
      });
    }

    if (action === "loanList") {
      var getPwd = (e && e.parameter && e.parameter.password) ? String(e.parameter.password) : "";
      if (!verifyAdmin_(ss, getPwd)) {
        return jsonResponse_({ ok: false, unauthorized: true, error: "Chỉ Admin mới có quyền xem danh sách hàng mượn" });
      }
      ensureLoanSheet_(ss);
      return jsonResponse_({
        ok: true,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        loans: readLoans_(ss),
        hasGeminiKey: Boolean(getGeminiApiKey_(ss))
      });
    }

    if (action === "products") {
      return jsonResponse_({ ok: true, products: readProducts_(ss) });
    }

    if (action === "quotes") {
      return jsonResponse_({ ok: true, quotes: readPublicQuotes_(ss) });
    }

    if (action === "settings") {
      return jsonResponse_({ ok: true, settings: readSettings_(ss) });
    }

    if (action === "customers") {
      ensureCustomerSheet_(ss);
      return jsonResponse_({ ok: true, customers: readCustomers_(ss) });
    }

    if (action === "image") {
      var msp = (e && e.parameter && e.parameter.msp) ? String(e.parameter.msp).trim() : "";
      if (!msp) return jsonResponse_({ ok: false, error: "Thiếu mã MSP" });
      var imgUrl = "https://product.minhlong.com/product/" + encodeURIComponent(msp) + "/avatar.png";
      var resp = UrlFetchApp.fetch(imgUrl, {
        muteHttpExceptions: true,
        headers: { "User-Agent": "Mozilla/5.0" }
      });
      var code = resp.getResponseCode();
      if (code === 200) {
        var blob = resp.getBlob();
        return jsonResponse_({
          ok: true,
          contentType: blob.getContentType() || "image/png",
          base64: Utilities.base64Encode(resp.getContent())
        });
      }
      return jsonResponse_({ ok: false, error: "HTTP " + code });
    }

    // Default: bootstrap (trả về products, settings, danh sách khách hàng và lịch sử công khai đã ẩn báo giá riêng của Admin)
    ensureCustomerSheet_(ss);
    return jsonResponse_({
      ok: true,
      spreadsheetName: ss.getName(),
      products: readProducts_(ss),
      settings: readSettings_(ss),
      quotes: readPublicQuotes_(ss),
      customers: readCustomers_(ss)
    });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function doPost(e) {
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : "{}";
    var body = JSON.parse(raw);
    var action = body.action || "";
    var ss = getSpreadsheet_();

    if (action === "adminLogin" || action === "getQuotes") {
      if (!verifyAdmin_(ss, body.password)) {
        return jsonResponse_({ ok: false, unauthorized: true, error: "Mật khẩu Admin không đúng" });
      }
      return jsonResponse_({ ok: true, quotes: readQuotes_(ss) });
    }

    if (action === "changeAdminPassword") {
      if (!verifyAdmin_(ss, body.password)) {
        return jsonResponse_({ ok: false, unauthorized: true, error: "Mật khẩu Admin hiện tại không đúng" });
      }
      updateAdminPassword_(ss, body.newPassword);
      return jsonResponse_({ ok: true });
    }

    if (action === "saveQuote") {
      var saveRes = saveQuote_(ss, body.quote || {});
      return jsonResponse_({ ok: true, id: saveRes.id, createdNew: saveRes.createdNew });
    }

    if (action === "saveCustomer") {
      var custLock = LockService.getScriptLock();
      custLock.waitLock(25000);
      try {
        ensureCustomerSheet_(ss);
        var savedCust = upsertCustomer_(ss, body.customer || {});
        return jsonResponse_({ ok: true, customer: savedCust, customers: readCustomers_(ss) });
      } finally {
        custLock.releaseLock();
      }
    }

    if (action === "deleteQuote") {
      if (!verifyAdmin_(ss, body.password)) {
        return jsonResponse_({ ok: false, unauthorized: true, error: "Chỉ Admin mới có quyền xóa báo giá" });
      }
      var deleted = deleteQuote_(ss, String(body.id || ""));
      return jsonResponse_({ ok: true, deleted: deleted });
    }

    if (action === "saveSettings") {
      saveSettings_(ss, body.settings || {});
      return jsonResponse_({ ok: true });
    }

    if (action === "upsertProduct") {
      var msp = upsertProduct_(ss, body.product || {});
      return jsonResponse_({ ok: true, msp: msp });
    }

    if (action === "loanList") {
      if (!verifyAdmin_(ss, body.password)) {
        return jsonResponse_({ ok: false, unauthorized: true, error: "Chỉ Admin mới có quyền xem danh sách hàng mượn" });
      }
      ensureLoanSheet_(ss);
      return jsonResponse_({
        ok: true,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        loans: readLoans_(ss),
        hasGeminiKey: Boolean(getGeminiApiKey_(ss))
      });
    }

    if (action === "parseLoanImage") {
      if (!verifyAdmin_(ss, body.password)) {
        return jsonResponse_({ ok: false, unauthorized: true, error: "Chỉ Admin mới có quyền thao tác mục Hàng mượn" });
      }
      var parsed = parseLoanImageWithGemini_(ss, body);
      return jsonResponse_({ ok: true, parsed: parsed });
    }

    if (action === "saveGeminiKey") {
      if (!verifyAdmin_(ss, body.password)) {
        return jsonResponse_({ ok: false, unauthorized: true, error: "Chỉ Admin mới có quyền thao tác mục Hàng mượn" });
      }
      setGeminiApiKey_(ss, String(body.apiKey || ""));
      return jsonResponse_({ ok: true, hasGeminiKey: Boolean(getGeminiApiKey_(ss)) });
    }

    if (action === "saveLoan" || action === "deleteLoan") {
      if (!verifyAdmin_(ss, body.password)) {
        return jsonResponse_({ ok: false, unauthorized: true, error: "Chỉ Admin mới có quyền thao tác mục Hàng mượn" });
      }
      var loanLock = LockService.getScriptLock();
      loanLock.waitLock(25000);
      try {
        ensureLoanSheet_(ss);
        if (action === "saveLoan") {
          var savedLoan = saveLoan_(ss, body.loan || {});
          return jsonResponse_({ ok: true, loan: savedLoan });
        }
        var loanDeleted = deleteLoan_(ss, String(body.id || ""));
        return jsonResponse_({ ok: true, deleted: loanDeleted });
      } finally {
        loanLock.releaseLock();
      }
    }

    if (action === "writeSheetBatch" || action === "finalizeUpdate") {
      var lock = LockService.getScriptLock();
      lock.waitLock(25000);
      try {
        ensureAllInvSheets_(ss);
        if (action === "writeSheetBatch") {
          var target = String(body.target || "");
          if (target !== INV_SHEET_HN && target !== INV_SHEET_NM) {
            return jsonResponse_({ ok: false, error: "Sheet đích không hợp lệ: " + target });
          }
          var headers = target === INV_SHEET_HN ? INV_HEADERS_HN : INV_HEADERS_NM;
          var sheet = ensureInvSheet_(ss, target, headers);
          var rows = Array.isArray(body.rows) ? body.rows : [];
          var reset = Boolean(body.reset);
          var startRow = Number(body.startRow) || 2;
          var totalExpected = Number(body.totalRows) || rows.length;

          if (reset) {
            var existingLast = sheet.getLastRow();
            if (existingLast > 1) {
              sheet.getRange(2, 1, existingLast - 1, headers.length).clearContent();
            }
            sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
            if (totalExpected > 0) {
              // Định dạng cột A (MSP) và cột E (Kho) dạng văn bản thuần để giữ nguyên số 0 đầu mã SP
              sheet.getRange(2, 1, totalExpected, 1).setNumberFormat("@");
              sheet.getRange(2, 5, totalExpected, 1).setNumberFormat("@");
            }
          }

          if (rows.length > 0) {
            var colCount = headers.length;
            var normalized = new Array(rows.length);
            for (var i = 0; i < rows.length; i++) {
              var src = rows[i] || [];
              var line = new Array(colCount);
              for (var c = 0; c < colCount; c++) {
                line[c] = src[c] != null ? src[c] : "";
              }
              normalized[i] = line;
            }
            sheet.getRange(startRow, 1, normalized.length, colCount).setValues(normalized);
          }

          if (body.isLastChunk) {
            var desiredLastRow = Math.max(1, 1 + totalExpected);
            var currentMax = sheet.getLastRow();
            if (currentMax > desiredLastRow) {
              sheet.getRange(desiredLastRow + 1, 1, currentMax - desiredLastRow, headers.length).clearContent();
            }
          }

          SpreadsheetApp.flush();
          return jsonResponse_({
            ok: true,
            target: target,
            written: rows.length,
            startRow: startRow
          });
        }

        var meta = body.meta || {};
        writeInvMeta_(ss, meta);
        appendInvLog_(ss, meta);
        SpreadsheetApp.flush();
        return jsonResponse_({
          ok: true,
          meta: readInvMeta_(ss),
          logs: readInvLogs_(ss)
        });
      } finally {
        lock.releaseLock();
      }
    }

    return jsonResponse_({ ok: false, error: "Hành động không hợp lệ: " + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function readProducts_(ss) {
  var sheet = ss.getSheetByName("SanPham");
  if (!sheet || sheet.getLastRow() < 2) return [];
  var lastRow = sheet.getLastRow();
  // Dùng getDisplayValues cho cột A để luôn giữ số 0 ở đầu mã MSP
  var displayValues = sheet.getRange(2, 1, lastRow - 1, 7).getDisplayValues();
  var rawValues = sheet.getRange(2, 7, lastRow - 1, 1).getValues();
  var list = [];
  for (var i = 0; i < displayValues.length; i++) {
    var r = displayValues[i];
    var msp = String(r[0] || "").trim();
    if (!msp) continue;
    var gia = Number(rawValues[i][0]) || 0;
    list.push({
      msp: msp,
      ten: String(r[1] || "").trim(),
      bo: String(r[2] || "").trim(),
      hoaVan: String(r[3] || "").trim(),
      dvt: String(r[4] || "").trim(),
      cl: String(r[5] || "").trim(),
      gia: gia
    });
  }
  return list;
}

function readSettings_(ss) {
  var sheet = ss.getSheetByName("CauHinh");
  var settings = {};
  if (!sheet || sheet.getLastRow() < 2) return settings;
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getDisplayValues();
  for (var i = 0; i < rows.length; i++) {
    var key = String(rows[i][0] || "").trim();
    if (!key || key === "admin_password" || key === "gemini_api_key") continue;
    settings[key] = rows[i][1];
  }
  return settings;
}

function saveSettings_(ss, settings) {
  var sheet = ss.getSheetByName("CauHinh");
  if (!sheet) return;
  var lastRow = sheet.getLastRow();
  var existing = {};
  if (lastRow >= 2) {
    var keys = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
    for (var i = 0; i < keys.length; i++) {
      var k = String(keys[i][0] || "").trim();
      if (k) existing[k] = i + 2;
    }
  }
  Object.keys(settings).forEach(function (key) {
    if (key === "admin_password" || key === "gemini_api_key") return;
    var val = settings[key] == null ? "" : String(settings[key]);
    if (existing[key]) {
      sheet.getRange(existing[key], 2).setValue(val);
    } else {
      sheet.appendRow([key, val, ""]);
    }
  });
}

function readQuotes_(ss) {
  var sheet = ss.getSheetByName("LichSuBaoGia");
  if (!sheet || sheet.getLastRow() < 2) return [];
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 18).getDisplayValues();
  var quotes = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    var id = String(r[0] || "").trim();
    if (!id) continue;
    var payload = null;
    try {
      payload = r[16] ? JSON.parse(r[16]) : null;
    } catch (err) {
      payload = null;
    }
    quotes.push({
      id: id,
      soBg: r[1],
      ngayBg: r[2],
      tenKhachHang: r[3],
      nguoiLienHe: r[4],
      diaChi: r[5],
      telKh: r[6],
      tenNvkd: r[7],
      telNvkd: r[8],
      emailNvkd: r[9],
      chietKhauMacDinh: Number(r[10]) || 0,
      vatPercent: Number(r[11]) || 8,
      tongSl: Number(r[12]) || 0,
      tongTruocVat: Number(r[13]) || 0,
      tienVat: Number(r[14]) || 0,
      tongThanhToan: Number(r[15]) || 0,
      payload: payload,
      updatedAt: r[17]
    });
  }
  quotes.sort(function (a, b) {
    return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
  });
  return quotes;
}

function normalizeQuoteForCompare_(q) {
  if (!q || typeof q !== "object") return "";
  var copy = JSON.parse(JSON.stringify(q));
  delete copy.id;
  delete copy.updatedAt;
  return JSON.stringify(copy);
}

function saveQuote_(ss, q) {
  var sheet = ss.getSheetByName("LichSuBaoGia");
  if (!sheet) throw new Error("Không tìm thấy sheet LichSuBaoGia");
  var requestedId = String(q.id || "").trim();
  var id = requestedId || Utilities.getUuid();
  var createdNew = !requestedId;

  var lastRow = sheet.getLastRow();
  if (requestedId && lastRow >= 2) {
    var existingRows = sheet.getRange(2, 1, lastRow - 1, 17).getDisplayValues();
    for (var i = 0; i < existingRows.length; i++) {
      if (String(existingRows[i][0] || "").trim() === requestedId) {
        var oldPayload = null;
        try {
          oldPayload = existingRows[i][16] ? JSON.parse(existingRows[i][16]) : null;
        } catch (err) {
          oldPayload = null;
        }
        if (oldPayload && normalizeQuoteForCompare_(oldPayload) === normalizeQuoteForCompare_(q)) {
          // Nội dung không thay đổi: giữ nguyên bản cũ, không ghi đè và không nhân đôi
          return { id: requestedId, createdNew: false };
        }
        // Đã chỉnh sửa trên báo giá cũ: cấp ID mới để lưu thành 1 bản mới, tuyệt đối không sửa bản cũ
        id = Utilities.getUuid();
        createdNew = true;
        break;
      }
    }
  }

  q.id = id;
  var nowIso = new Date().toISOString();
  var payloadStr = JSON.stringify(q);

  var rowValues = [
    "'" + id,
    "'" + String(q.soBg || ""),
    "'" + String(q.ngayBg || ""),
    String(q.tenKhachHang || ""),
    String(q.nguoiLienHe || ""),
    String(q.diaChi || ""),
    "'" + String(q.telKh || ""),
    String(q.tenNvkd || ""),
    "'" + String(q.telNvkd || ""),
    String(q.emailNvkd || ""),
    Number(q.chietKhauMacDinh || 0),
    Number(q.vatPercent != null ? q.vatPercent : 8),
    Number(q.tongSl || 0),
    Number(q.tongTruocVat || 0),
    Number(q.tienVat || 0),
    Number(q.tongThanhToan || 0),
    payloadStr,
    nowIso
  ];

  sheet.appendRow(rowValues);
  try {
    upsertCustomerFromQuote_(ss, q);
  } catch (custErr) {
    // Không làm gián đoạn lưu báo giá nếu tab KhachHang gặp lỗi phụ
  }
  return { id: id, createdNew: createdNew };
}

function deleteQuote_(ss, id) {
  var sheet = ss.getSheetByName("LichSuBaoGia");
  if (!sheet || sheet.getLastRow() < 2) return false;
  var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0] || "").trim() === id) {
      sheet.deleteRow(i + 2);
      return true;
    }
  }
  return false;
}

function upsertProduct_(ss, p) {
  var sheet = ss.getSheetByName("SanPham");
  if (!sheet) throw new Error("Không tìm thấy sheet SanPham");
  var msp = String(p.msp || "").trim();
  if (!msp) throw new Error("Thiếu mã sản phẩm (MSP)");

  var rowValues = [
    "'" + msp,
    String(p.ten || ""),
    String(p.bo || ""),
    String(p.hoaVan || ""),
    String(p.dvt || "Cái"),
    String(p.cl || "L1"),
    Number(p.gia || 0)
  ];

  var lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    var codes = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
    for (var i = 0; i < codes.length; i++) {
      if (String(codes[i][0] || "").trim().toUpperCase() === msp.toUpperCase()) {
        sheet.getRange(i + 2, 1, 1, 7).setValues([rowValues]);
        return msp;
      }
    }
  }
  sheet.appendRow(rowValues);
  return msp;
}

// =========================================================
// QUẢN LÝ KHÁCH HÀNG (CHUNG GOOGLE SHEET BÁO GIÁ)
// Tab riêng biệt: KhachHang
// =========================================================

var CUSTOMER_SHEET = "KhachHang";

var CUSTOMER_HEADERS = [
  "ID",
  "Tên Công Ty (ĐKKD)",
  "Tên Trên Báo Giá",
  "Mã Số Thuế",
  "Địa Chỉ ĐKKD",
  "SĐT Công Ty",
  "Người Đại Diện",
  "Chức Vụ",
  "STK & Ngân Hàng",
  "Người Liên Hệ",
  "SĐT Liên Hệ",
  "Địa Chỉ Giao Hàng / BG",
  "NVKD Phụ Trách",
  "Số BG Gần Nhất",
  "Cập Nhật Lúc",
  "Giấy Ủy Quyền"
];

function ensureCustomerSheet_(ss) {
  var sheet = ensureInvSheet_(ss, CUSTOMER_SHEET, CUSTOMER_HEADERS);
  if (sheet.getLastColumn() < CUSTOMER_HEADERS.length) {
    sheet.getRange(1, 1, 1, CUSTOMER_HEADERS.length).setValues([CUSTOMER_HEADERS]);
  }
  var maxRows = Math.max(sheet.getMaxRows(), 2);
  sheet.getRange(2, 1, maxRows - 1, 1).setNumberFormat("@");
  sheet.getRange(2, 4, maxRows - 1, 1).setNumberFormat("@");
  sheet.getRange(2, 6, maxRows - 1, 1).setNumberFormat("@");
  sheet.getRange(2, 11, maxRows - 1, 1).setNumberFormat("@");
  return sheet;
}

function normalizeCustomerKey_(str) {
  return foldVi_(str).replace(/[^a-z0-9]/g, "");
}

function normalizeMstKey_(str) {
  return String(str || "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
}

function readCustomers_(ss) {
  var sheet = ensureCustomerSheet_(ss);
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var rows = sheet.getRange(2, 1, lastRow - 1, CUSTOMER_HEADERS.length).getDisplayValues();
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    var id = String(r[0] || "").trim();
    var companyName = String(r[1] || "").trim();
    var quoteName = String(r[2] || "").trim();
    if (!id && !companyName && !quoteName) continue;
    out.push({
      id: id,
      companyName: companyName,
      quoteName: quoteName,
      mst: String(r[3] || "").trim(),
      address: String(r[4] || "").trim(),
      phone: String(r[5] || "").trim(),
      rep: String(r[6] || "").trim(),
      position: String(r[7] || "").trim(),
      bank: String(r[8] || "").trim(),
      contactName: String(r[9] || "").trim(),
      contactPhone: String(r[10] || "").trim(),
      deliveryAddress: String(r[11] || "").trim(),
      nvkd: String(r[12] || "").trim(),
      lastQuoteNo: String(r[13] || "").trim(),
      updatedAt: String(r[14] || "").trim(),
      authDoc: String(r[15] || "").trim()
    });
  }
  out.sort(function (a, b) {
    return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
  });
  return out;
}

function pickNonEmpty_(incoming, existing) {
  var val = incoming != null ? String(incoming).trim() : "";
  return val ? val : String(existing != null ? existing : "").trim();
}

function upsertCustomer_(ss, input) {
  var sheet = ensureCustomerSheet_(ss);
  var src = input && typeof input === "object" ? input : {};
  var companyName = String(src.companyName || src.quoteName || "").trim();
  var quoteName = String(src.quoteName || src.companyName || "").trim();
  if (!companyName && !quoteName) return null;

  var reqId = String(src.id || "").trim();
  var mstKey = normalizeMstKey_(src.mst);
  var cKey = normalizeCustomerKey_(companyName);
  var qKey = normalizeCustomerKey_(quoteName);
  var nowIso = new Date().toISOString();

  var lastRow = sheet.getLastRow();
  var matchRowIdx = -1;
  var existing = null;

  if (lastRow >= 2) {
    var rows = sheet.getRange(2, 1, lastRow - 1, CUSTOMER_HEADERS.length).getDisplayValues();
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var rId = String(r[0] || "").trim();
      var rCompKey = normalizeCustomerKey_(r[1]);
      var rQuoteKey = normalizeCustomerKey_(r[2]);
      var rMstKey = normalizeMstKey_(r[3]);

      var isMatch = false;
      if (mstKey && rMstKey && mstKey === rMstKey) {
        isMatch = true;
      } else if (reqId && rId && reqId === rId) {
        isMatch = true;
      } else if (cKey && (cKey === rCompKey || cKey === rQuoteKey)) {
        isMatch = true;
      } else if (qKey && (qKey === rCompKey || qKey === rQuoteKey)) {
        isMatch = true;
      }

      if (isMatch) {
        matchRowIdx = i + 2;
        existing = {
          id: rId,
          companyName: r[1],
          quoteName: r[2],
          mst: r[3],
          address: r[4],
          phone: r[5],
          rep: r[6],
          position: r[7],
          bank: r[8],
          contactName: r[9],
          contactPhone: r[10],
          deliveryAddress: r[11],
          nvkd: r[12],
          lastQuoteNo: r[13],
          updatedAt: r[14],
          authDoc: r[15] || ""
        };
        break;
      }
    }
  }

  var merged = {
    id: (existing && existing.id) || reqId || ("KH-" + Utilities.getUuid().slice(0, 8).toUpperCase()),
    companyName: pickNonEmpty_(src.companyName, existing && existing.companyName) || quoteName,
    quoteName: pickNonEmpty_(src.quoteName, existing && existing.quoteName) || companyName,
    mst: pickNonEmpty_(src.mst, existing && existing.mst),
    address: pickNonEmpty_(src.address, existing && existing.address),
    phone: pickNonEmpty_(src.phone, existing && existing.phone),
    rep: pickNonEmpty_(src.rep, existing && existing.rep),
    position: pickNonEmpty_(src.position, existing && existing.position),
    authDoc: src.authDoc != null ? String(src.authDoc).trim() : String((existing && existing.authDoc) || "").trim(),
    bank: pickNonEmpty_(src.bank, existing && existing.bank),
    contactName: pickNonEmpty_(src.contactName, existing && existing.contactName),
    contactPhone: pickNonEmpty_(src.contactPhone, existing && existing.contactPhone),
    deliveryAddress: pickNonEmpty_(src.deliveryAddress, existing && existing.deliveryAddress),
    nvkd: pickNonEmpty_(src.nvkd, existing && existing.nvkd),
    lastQuoteNo: pickNonEmpty_(src.lastQuoteNo, existing && existing.lastQuoteNo),
    updatedAt: nowIso
  };

  var rowValues = [
    "'" + merged.id,
    merged.companyName,
    merged.quoteName,
    merged.mst ? ("'" + merged.mst) : "",
    merged.address,
    merged.phone ? ("'" + merged.phone) : "",
    merged.rep,
    merged.position,
    merged.bank,
    merged.contactName,
    merged.contactPhone ? ("'" + merged.contactPhone) : "",
    merged.deliveryAddress,
    merged.nvkd,
    merged.lastQuoteNo ? ("'" + merged.lastQuoteNo) : "",
    merged.updatedAt,
    merged.authDoc || ""
  ];

  if (matchRowIdx >= 2) {
    sheet.getRange(matchRowIdx, 1, 1, CUSTOMER_HEADERS.length).setValues([rowValues]);
  } else {
    sheet.appendRow(rowValues);
  }
  SpreadsheetApp.flush();
  return merged;
}

function upsertCustomerFromQuote_(ss, q) {
  if (!q || typeof q !== "object") return null;
  var legal = q.customerLegal && typeof q.customerLegal === "object" ? q.customerLegal : {};
  var quoteName = String(q.tenKhachHang || "").trim();
  var companyName = String(legal.companyName || quoteName || "").trim();
  if (!companyName && !quoteName) return null;
  return upsertCustomer_(ss, {
    id: legal.id || "",
    companyName: companyName,
    quoteName: quoteName || companyName,
    mst: legal.mst || "",
    address: legal.address || "",
    phone: legal.phone || "",
    rep: legal.rep || "",
    position: legal.position || "",
    authDoc: legal.authDoc || "",
    bank: legal.bank || "",
    contactName: String(q.nguoiLienHe || "").trim(),
    contactPhone: String(q.telKh || "").trim(),
    deliveryAddress: String(q.diaChi || "").trim(),
    nvkd: String(q.tenNvkd || "").trim(),
    lastQuoteNo: String(q.soBg || "").trim()
  });
}

// =========================================================
// QUẢN LÝ TỒN KHO (CHUNG GOOGLE SHEET BÁO GIÁ)
// 4 tab riêng biệt: KhoHaNoi, KhoNhaMay, ThongTinTonKho, NhatKyCapNhat
// =========================================================

var INV_SHEET_HN = "KhoHaNoi";
var INV_SHEET_NM = "KhoNhaMay";
var INV_SHEET_META = "ThongTinTonKho";
var INV_SHEET_LOG = "NhatKyCapNhat";

var INV_HEADERS_HN = [
  "Mã Sản Phẩm",
  "Tên Sản Phẩm",
  "Bộ",
  "Hoa Văn",
  "Kho",
  "CL",
  "ĐVT",
  "Tồn Thực (TT)",
  "Tồn Ảo (TA)",
  "Dòng Sản Phẩm",
  "ĐH Đang Giữ Tồn"
];

var INV_HEADERS_NM = [
  "Mã Sản Phẩm",
  "Tên Sản Phẩm",
  "Bộ",
  "Hoa Văn",
  "Kho",
  "CL",
  "Tồn Thực (TT)",
  "Tồn Ảo (TA)"
];

var INV_HEADERS_META = ["Khoa", "GiaTri"];

var INV_HEADERS_LOG = [
  "Thời Điểm Cập Nhật",
  "Ngày Tồn Kho",
  "Tên File",
  "Dòng Kho HN",
  "TT Kho HN",
  "TA Kho HN",
  "Dòng Kho NM",
  "TT Kho NM",
  "TA Kho NM",
  "Danh Sách Kho NM",
  "Sheet Bỏ Qua"
];

function ensureInvSheet_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function ensureAllInvSheets_(ss) {
  ensureInvSheet_(ss, INV_SHEET_HN, INV_HEADERS_HN);
  ensureInvSheet_(ss, INV_SHEET_NM, INV_HEADERS_NM);
  ensureInvSheet_(ss, INV_SHEET_META, INV_HEADERS_META);
  ensureInvSheet_(ss, INV_SHEET_LOG, INV_HEADERS_LOG);
}

function readInventorySheet_(ss, name, colCount, numericCols) {
  var sheet = ss.getSheetByName(name);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var rowCount = sheet.getLastRow() - 1;
  var display = sheet.getRange(2, 1, rowCount, colCount).getDisplayValues();
  var raw = sheet.getRange(2, 1, rowCount, colCount).getValues();
  var numMap = {};
  for (var n = 0; n < numericCols.length; n++) {
    numMap[numericCols[n]] = true;
  }

  var out = [];
  for (var i = 0; i < display.length; i++) {
    var dRow = display[i];
    var msp = String(dRow[0] || "").trim();
    if (!msp) continue;
    var item = new Array(colCount);
    for (var c = 0; c < colCount; c++) {
      if (numMap[c]) {
        var v = Number(raw[i][c]);
        item[c] = isNaN(v) ? 0 : v;
      } else {
        item[c] = String(dRow[c] || "").trim();
      }
    }
    out.push(item);
  }
  return out;
}

function readInvMeta_(ss) {
  var sheet = ss.getSheetByName(INV_SHEET_META);
  var out = {};
  if (!sheet || sheet.getLastRow() < 2) return out;
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getDisplayValues();
  for (var i = 0; i < rows.length; i++) {
    var k = String(rows[i][0] || "").trim();
    if (!k) continue;
    out[k] = rows[i][1];
  }
  return out;
}

function writeInvMeta_(ss, meta) {
  var sheet = ensureInvSheet_(ss, INV_SHEET_META, INV_HEADERS_META);
  var keys = [
    "ngayTonKho",
    "tenFile",
    "capNhatLuc",
    "tongDongHN",
    "tongTTHN",
    "tongTAHN",
    "tongDongNM",
    "tongTTNM",
    "tongTANM",
    "cacKhoNM",
    "sheetBoQua"
  ];
  var rows = [];
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    rows.push([k, meta[k] != null ? String(meta[k]) : ""]);
  }
  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).clearContent();
  }
  sheet.getRange(2, 1, rows.length, 2).setValues(rows);
}

function appendInvLog_(ss, meta) {
  var sheet = ensureInvSheet_(ss, INV_SHEET_LOG, INV_HEADERS_LOG);
  sheet.appendRow([
    String(meta.capNhatLuc || new Date().toISOString()),
    "'" + String(meta.ngayTonKho || ""),
    String(meta.tenFile || ""),
    Number(meta.tongDongHN || 0),
    Number(meta.tongTTHN || 0),
    Number(meta.tongTAHN || 0),
    Number(meta.tongDongNM || 0),
    Number(meta.tongTTNM || 0),
    Number(meta.tongTANM || 0),
    String(meta.cacKhoNM || ""),
    String(meta.sheetBoQua || "")
  ]);
  // Giữ tối đa 200 dòng lịch sử gần nhất để file Google Sheet luôn nhẹ
  var last = sheet.getLastRow();
  if (last > 201) {
    sheet.deleteRows(2, last - 201);
  }
}

function readInvLogs_(ss) {
  var sheet = ss.getSheetByName(INV_SHEET_LOG);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var start = Math.max(2, sheet.getLastRow() - 29);
  var numRows = sheet.getLastRow() - start + 1;
  var rows = sheet.getRange(start, 1, numRows, 11).getDisplayValues();
  var out = [];
  for (var i = rows.length - 1; i >= 0; i--) {
    var r = rows[i];
    if (!r[0] && !r[1]) continue;
    out.push({
      capNhatLuc: r[0],
      ngayTonKho: r[1],
      tenFile: r[2],
      tongDongHN: Number(r[3]) || 0,
      tongTTHN: Number(r[4]) || 0,
      tongTAHN: Number(r[5]) || 0,
      tongDongNM: Number(r[6]) || 0,
      tongTTNM: Number(r[7]) || 0,
      tongTANM: Number(r[8]) || 0,
      cacKhoNM: r[9] || "",
      sheetBoQua: r[10] || ""
    });
  }
  return out;
}

// =========================================================
// QUẢN LÝ HÀNG MƯỢN (CHUNG GOOGLE SHEET BÁO GIÁ)
// Tab riêng biệt: PhieuMuonHang
// =========================================================

var LOAN_SHEET = "PhieuMuonHang";

var LOAN_HEADERS = [
  "ID",
  "Số Phiếu",
  "PB/BP Yêu Cầu",
  "Ngày Mượn",
  "Ngày Dự Kiến Trả",
  "Ngày Trả Thực Tế",
  "Trạng Thái",
  "Mục Đích Mượn",
  "Người Yêu Cầu",
  "Người Nhận",
  "Tổng SL Mượn",
  "Tổng SL Đã Trả",
  "Tóm Tắt Sản Phẩm",
  "Ghi Chú",
  "PayloadJSON",
  "Cập Nhật Lúc"
];

function ensureLoanSheet_(ss) {
  return ensureInvSheet_(ss, LOAN_SHEET, LOAN_HEADERS);
}

function getGeminiApiKey_(ss) {
  var sheet = ss.getSheetByName("CauHinh");
  if (!sheet || sheet.getLastRow() < 2) return "";
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getDisplayValues();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][0] || "").trim() === "gemini_api_key") {
      return String(rows[i][1] || "").trim();
    }
  }
  return "";
}

function setGeminiApiKey_(ss, apiKey) {
  var sheet = ss.getSheetByName("CauHinh");
  if (!sheet) {
    sheet = ss.insertSheet("CauHinh");
    sheet.appendRow(["Khoa", "GiaTri", "MoTa"]);
  }
  var clean = String(apiKey || "").trim();
  var lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    var keys = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i][0] || "").trim() === "gemini_api_key") {
        sheet.getRange(i + 2, 2).setValue(clean);
        return true;
      }
    }
  }
  sheet.appendRow(["gemini_api_key", clean, "Gemini API Key dung de doc anh phieu muon (khong gui ra client)"]);
  return true;
}

function computeLoanSummaryFields_(loan) {
  var items = Array.isArray(loan.items) ? loan.items : [];
  var totalLoanQty = 0;
  var totalReturnedQty = 0;
  var summaryParts = [];

  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};
    var sl = Math.max(0, Number(it.sl) || 0);
    var slTra = Math.max(0, Math.min(sl, Number(it.slDaTra) || 0));
    totalLoanQty += sl;
    totalReturnedQty += slTra;
    if (i < 4) {
      var label = String(it.ten || it.msp || "").trim();
      if (label) summaryParts.push(label + " x" + sl);
    }
  }
  if (items.length > 4) {
    summaryParts.push("+" + (items.length - 4) + " mã khác");
  }

  var status = "dang_muon";
  if (totalLoanQty > 0 && totalReturnedQty >= totalLoanQty) {
    status = "da_tra";
  } else if (loan.ngayTraThucTe && String(loan.ngayTraThucTe).trim() && totalReturnedQty === 0 && items.length > 0 && loan.status === "da_tra") {
    status = "da_tra";
    totalReturnedQty = totalLoanQty;
  } else if (totalReturnedQty > 0 && totalReturnedQty < totalLoanQty) {
    status = "tra_mot_phan";
  } else if (loan.status === "da_tra") {
    status = "da_tra";
  }

  return {
    totalLoanQty: totalLoanQty,
    totalReturnedQty: totalReturnedQty,
    summaryText: summaryParts.join("; "),
    status: status
  };
}

function readLoans_(ss) {
  var sheet = ensureLoanSheet_(ss);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, LOAN_HEADERS.length).getDisplayValues();
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    var id = String(r[0] || "").trim();
    if (!id) continue;
    var parsed = null;
    try {
      parsed = r[14] ? JSON.parse(r[14]) : null;
    } catch (err) {
      parsed = null;
    }
    var loan = parsed && typeof parsed === "object" ? parsed : {};
    loan.id = id;
    if (loan.soPhieu == null) loan.soPhieu = r[1] || "";
    if (loan.pbYeuCau == null) loan.pbYeuCau = r[2] || "";
    if (loan.ngayMuon == null) loan.ngayMuon = r[3] || "";
    if (loan.ngayDuKienTra == null) loan.ngayDuKienTra = r[4] || "";
    if (loan.ngayTraThucTe == null) loan.ngayTraThucTe = r[5] || "";
    if (loan.status == null) loan.status = r[6] || "dang_muon";
    if (loan.mucDichMuon == null) loan.mucDichMuon = r[7] || "";
    if (loan.nguoiYeuCau == null) loan.nguoiYeuCau = r[8] || "";
    if (loan.nguoiNhan == null) loan.nguoiNhan = r[9] || "";
    if (loan.ghiChu == null) loan.ghiChu = r[13] || "";
    loan.updatedAt = loan.updatedAt || r[15] || "";
    if (!Array.isArray(loan.items)) loan.items = [];
    out.push(loan);
  }
  out.sort(function (a, b) {
    var cmpDate = String(b.ngayMuon || "").localeCompare(String(a.ngayMuon || ""));
    if (cmpDate !== 0) return cmpDate;
    return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
  });
  return out;
}

function saveLoan_(ss, loanInput) {
  var sheet = ensureLoanSheet_(ss);
  var loan = JSON.parse(JSON.stringify(loanInput || {}));
  var id = String(loan.id || "").trim() || ("PM-" + Utilities.getUuid().slice(0, 8).toUpperCase());
  var nowIso = new Date().toISOString();

  loan.id = id;
  loan.createdAt = loan.createdAt || nowIso;
  loan.updatedAt = nowIso;

  var calc = computeLoanSummaryFields_(loan);
  loan.status = calc.status;

  var payloadStr = JSON.stringify(loan);
  if (payloadStr.length > 48000 && loan.photoThumb) {
    loan.photoThumb = "";
    payloadStr = JSON.stringify(loan);
  }
  if (payloadStr.length > 48000 && Array.isArray(loan.returnPhotos) && loan.returnPhotos.length > 1) {
    while (payloadStr.length > 48000 && loan.returnPhotos.length > 1) {
      loan.returnPhotos.pop();
      payloadStr = JSON.stringify(loan);
    }
  }
  if (payloadStr.length > 48000) {
    loan.returnPhotos = [];
    loan.returnPhotoThumb = "";
    payloadStr = JSON.stringify(loan);
  }

  var rowValues = [
    "'" + id,
    "'" + String(loan.soPhieu || ""),
    String(loan.pbYeuCau || ""),
    "'" + String(loan.ngayMuon || ""),
    "'" + String(loan.ngayDuKienTra || ""),
    "'" + String(loan.ngayTraThucTe || ""),
    String(calc.status || "dang_muon"),
    String(loan.mucDichMuon || ""),
    String(loan.nguoiYeuCau || ""),
    String(loan.nguoiNhan || ""),
    calc.totalLoanQty,
    calc.totalReturnedQty,
    calc.summaryText,
    String(loan.ghiChu || ""),
    payloadStr,
    nowIso
  ];

  var lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0] || "").trim() === id) {
        sheet.getRange(i + 2, 1, 1, LOAN_HEADERS.length).setValues([rowValues]);
        SpreadsheetApp.flush();
        return loan;
      }
    }
  }

  sheet.appendRow(rowValues);
  SpreadsheetApp.flush();
  return loan;
}

function deleteLoan_(ss, id) {
  if (!id) return false;
  var sheet = ensureLoanSheet_(ss);
  if (!sheet || sheet.getLastRow() < 2) return false;
  var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0] || "").trim() === id) {
      sheet.deleteRow(i + 2);
      SpreadsheetApp.flush();
      return true;
    }
  }
  return false;
}

function parseLoanImageWithGemini_(ss, body) {
  var apiKey = String((body && body.apiKey) || "").trim() || getGeminiApiKey_(ss);
  if (!apiKey) {
    throw new Error("Chưa cấu hình Gemini API Key. Hãy nhập API Key trong mục Sheet & AI hoặc dùng OCR tích hợp sẵn trên trình duyệt.");
  }
  var base64 = String((body && body.imageBase64) || "").replace(/^data:image\/[^;]+;base64,/, "").trim();
  if (!base64) {
    throw new Error("Thiếu dữ liệu ảnh để nhận diện.");
  }
  var mimeType = String((body && body.mimeType) || "image/jpeg");

  var promptText =
    "Bạn đang đọc ảnh chụp tờ 'PHIẾU YÊU CẦU MƯỢN & GIA HẠN SẢN PHẨM (BM-01/QĐ/KD/005)' của Công ty TNHH Minh Long I.\n" +
    "Chú ý: cột MÃ SP bên trái có thể bị kẹp giấy/lề sổ che mất phần đầu (chỉ thấy các ký tự cuối như '...03', '...CH', '...V03', '...22068'). Hãy giữ nguyên phần mã nhìn thấy được.\n" +
    "Mục 'MỤC ĐÍCH MƯỢN' nếu các dòng dưới đánh dấu nháy (v / \") giống dòng trên thì ghi rõ mục đích đó (ví dụ 'Mượn mẫu').\n" +
    "Trả về DUY NHẤT một JSON object hợp lệ (không markdown, không giải thích) với cấu trúc:\n" +
    "{\n" +
    "  \"soPhieu\": \"số phiếu hoặc chuỗi ngày ở ô SỐ PHIẾU\",\n" +
    "  \"pbYeuCau\": \"tên PB/BP yêu cầu (VD: KINH DOANH HÀ NỘI)\",\n" +
    "  \"ngayMuon\": \"DD/MM/YYYY nếu có trên phiếu (hoặc ô SỐ PHIẾU / góc ký)\",\n" +
    "  \"ngayDuKienTra\": \"DD/MM/YYYY nếu có\",\n" +
    "  \"ngayTraThucTe\": \"DD/MM/YYYY nếu có ghi tay, trống nếu không\",\n" +
    "  \"mucDichMuon\": \"mục đích mượn chung\",\n" +
    "  \"nguoiYeuCau\": \"tên người yêu cầu nếu đọc được\",\n" +
    "  \"nguoiNhan\": \"tên người nhận nếu đọc được\",\n" +
    "  \"ghiChu\": \"ghi chú chung nếu có\",\n" +
    "  \"items\": [\n" +
    "    { \"msp\": \"mã SP nhìn thấy\", \"ten\": \"tên sản phẩm\", \"bo\": \"mã bộ VD: JAS, HCUNG, MAUDON IFP, CAME, SEN, DUONGSINH, BINHHOA\", \"hoaVan\": \"hoa văn VD: Trg, VCV, CBK, Qsac, ThachVan\", \"cl\": \"chất lượng VD: L1\", \"sl\": 1, \"ghiChu\": \"\" }\n" +
    "  ]\n" +
    "}";

  var models = ["gemini-2.5-flash", "gemini-2.0-flash"];
  var lastErr = "Không kết nối được Gemini Vision";

  for (var m = 0; m < models.length; m++) {
    var endpoint =
      "https://generativelanguage.googleapis.com/v1beta/models/" +
      models[m] +
      ":generateContent?key=" +
      encodeURIComponent(apiKey);

    var reqBody = {
      contents: [
        {
          parts: [
            { text: promptText },
            { inline_data: { mime_type: mimeType, data: base64 } }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json"
      }
    };

    var resp = UrlFetchApp.fetch(endpoint, {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify(reqBody),
      muteHttpExceptions: true
    });

    var code = resp.getResponseCode();
    var text = resp.getContentText();
    if (code >= 200 && code < 300) {
      var data = JSON.parse(text);
      var rawOut =
        data &&
        data.candidates &&
        data.candidates[0] &&
        data.candidates[0].content &&
        data.candidates[0].content.parts &&
        data.candidates[0].content.parts[0] &&
        data.candidates[0].content.parts[0].text;
      if (rawOut) {
        var cleaned = String(rawOut).replace(/```json|```/gi, "").trim();
        return JSON.parse(cleaned);
      }
    } else {
      lastErr = "Gemini HTTP " + code + ": " + String(text || "").slice(0, 220);
    }
  }
  throw new Error(lastErr);
}
