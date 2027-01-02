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

    if (action === "qrcPing") {
      ensureAllQrcSheets_(ss);
      var qrcSheet = ss.getSheetByName(QRC_SHEET_DATA);
      return jsonResponse_({
        ok: true,
        qrcReady: true,
        spreadsheetName: ss.getName(),
        spreadsheetId: ss.getId(),
        recordCount: qrcSheet ? Math.max(0, qrcSheet.getLastRow() - 1) : 0
      });
    }

    if (action === "qrcBootstrap") {
      var qrcInit = readQrcInitialData_(ss);
      return jsonResponse_({
        ok: true,
        qrcReady: true,
        spreadsheetName: ss.getName(),
        records: qrcInit.records,
        targets: qrcInit.targets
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

    if (action === "qrcAdminVerify") {
      if (!verifyAdmin_(ss, body.password)) {
        return jsonResponse_({ ok: false, unauthorized: true, error: "Mật khẩu Admin không đúng" });
      }
      ensureAllQrcSheets_(ss);
      return jsonResponse_({
        ok: true,
        qrcReady: true,
        spreadsheetName: ss.getName(),
        sheetUrl: ss.getUrl()
      });
    }

    if (action === "qrcImportPdf") {
      if (!verifyAdmin_(ss, body.password)) {
        return jsonResponse_({ ok: false, unauthorized: true, error: "Chỉ Admin mới có quyền thêm hoặc cập nhật phiếu xuất" });
      }
      var qrcImp = importQrcPdfRecords_(ss, body.rows || [], body.mode || "skip");
      return jsonResponse_({
        ok: true,
        qrcReady: true,
        added: qrcImp.added,
        addedRows: qrcImp.addedRows,
        skipped: qrcImp.skipped,
        skippedPhieuCount: qrcImp.skippedPhieuCount,
        data: qrcImp.data
      });
    }

    if (action === "qrcToggleTinhDs") {
      if (!verifyAdmin_(ss, body.password)) {
        return jsonResponse_({ ok: false, unauthorized: true, error: "Chỉ Admin mới có quyền chỉnh sửa trạng thái tính doanh số" });
      }
      var qrcTog = toggleQrcTinhDoanhSo_(ss, body.rowIndex, body.newVal);
      return jsonResponse_({
        ok: true,
        qrcReady: true,
        success: qrcTog.success,
        rowIndex: qrcTog.rowIndex,
        newVal: qrcTog.newVal
      });
    }

    if (action === "qrcSyncSummary") {
      if (!verifyAdmin_(ss, body.password)) {
        return jsonResponse_({ ok: false, unauthorized: true, error: "Chỉ Admin mới có quyền đồng bộ bảng tổng hợp" });
      }
      ensureAllQrcSheets_(ss);
      syncQrcTongHopSheet_(ss);
      var qrcSynced = readQrcInitialData_(ss);
      return jsonResponse_({
        ok: true,
        qrcReady: true,
        spreadsheetName: ss.getName(),
        records: qrcSynced.records,
        targets: qrcSynced.targets
      });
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
      vatPercent: Number(r[11]) || 10,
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
    Number(q.vatPercent != null ? q.vatPercent : 10),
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

// =========================================================
// QUẢN LÝ DOANH SỐ NPP QRC (CHUNG GOOGLE SHEET BÁO GIÁ)
// 3 tab riêng biệt: DATA_XUAT, TARGET, TONG_HOP_2026
// =========================================================

var QRC_SHEET_DATA = "DATA_XUAT";
var QRC_SHEET_TARGET = "TARGET";
var QRC_SHEET_SUMMARY = "TONG_HOP_2026";

var QRC_DATA_HEADERS = [
  "Ngày",
  "Phiếu xuất",
  "Mã SP",
  "Tên sản phẩm",
  "Bộ",
  "Hoa văn",
  "Số lượng",
  "Đơn giá",
  "Chiết khấu (%)",
  "Tổng giá gồm VAT",
  "Kho lấy",
  "Có tính vào doanh số ko",
  "Đơn hàng"
];

var QRC_DEFAULT_TARGETS = [
  { tenThang: "Tháng 04/2026", thang: 4, nam: 2026, quy: "Quý 1", target: 2100000000 },
  { tenThang: "Tháng 05/2026", thang: 5, nam: 2026, quy: "Quý 1", target: 1600000000 },
  { tenThang: "Tháng 06/2026", thang: 6, nam: 2026, quy: "Quý 1", target: 1500000000 },
  { tenThang: "Tháng 07/2026", thang: 7, nam: 2026, quy: "Quý 2", target: 1700000000 },
  { tenThang: "Tháng 08/2026", thang: 8, nam: 2026, quy: "Quý 2", target: 2400000000 },
  { tenThang: "Tháng 09/2026", thang: 9, nam: 2026, quy: "Quý 2", target: 3200000000 },
  { tenThang: "Tháng 10/2026", thang: 10, nam: 2026, quy: "Quý 3", target: 2900000000 },
  { tenThang: "Tháng 11/2026", thang: 11, nam: 2026, quy: "Quý 3", target: 3200000000 },
  { tenThang: "Tháng 12/2026", thang: 12, nam: 2026, quy: "Quý 3", target: 6000000000 },
  { tenThang: "Tháng 01/2027", thang: 1, nam: 2027, quy: "Quý 4", target: 6600000000 },
  { tenThang: "Tháng 02/2027", thang: 2, nam: 2027, quy: "Quý 4", target: 1200000000 },
  { tenThang: "Tháng 03/2027", thang: 3, nam: 2027, quy: "Quý 4", target: 2600000000 }
];

var QRC_INITIAL_NM_ORDER_MAP_ = {"PDLT083/2646":"DDLT0127/1025","CDLT0094/0426_1":"DDLT0127/1025","PDLT084/2646":"DDLT0127/1025","CDLT0095/0426_1":"DDLT0127/1025","PDLT106/2647":"DDLT0063/0426","CDLT0121/0426_1":"DDLT0063/0426","PDLT113/2648":"DDLT0980/0326","CDLT0122/0426_1":"DDLT0980/0326","PDLT121/2648":"DDLT0030/0426","CDLT0140/0426_1":"DDLT0030/0426","PDLT122/2648":"DDLT0107/0426","CDLT0133/0426_1":"DDLT0107/0426","PDLT123/2648":"DDLT0030/0426","CDLT0138/0426_1":"DDLT0030/0426","PDLT124/2648":"DDLT0107/0426","CDLT0131/0426_1":"DDLT0107/0426","PDLT386/264M":"DDLT0646/0426","CDLT0409/0426_1":"DDLT0646/0426","PDLT387/264M":"DDLT0503/0426","CDLT0408/0426_1":"DDLT0503/0426","PDLT388/264M":"DDLT0086/0426","CDLT0376/0426_1":"DDLT0086/0426","PDLT389/264M":"DDLT0270/0426","CDLT0377/0426_1":"DDLT0270/0426","PDLT390/264M":"DDLT0467/0426","CDLT0378/0426_1":"DDLT0467/0426","PDLT401/264N":"DDLT0698/0426","CDLT0470/0426_1":"DDLT0698/0426","PDLT402/264N":"DDLT0699/0426","CDLT0465/0426_1":"DDLT0699/0426","PDLT408/264N":"DDLT0799/0426","CDLT0453/0426_1":"DDLT0799/0426","PDLT409/264N":"DDLT0799/0426","CDLT0454/0426_1":"DDLT0799/0426","PDLT420/264N":"DDLT0698/0426","91-2026":"DDLT0698/0426","PDLT424/264N":"DDLT0549/0426","CDLT0495/0426_1":"DDLT0549/0426","PDLT426/264N":"DDLT0158/0426","CDLT0496/0426_1":"DDLT0158/0426","PHTK026/264Q":"XHTK033/0426","CHTK0021/0426_1":"XHTK033/0426","PHTK027/264Q":"XHTK034/0426","CHTK0029/0426_1":"XHTK034/0426","PHTK028/264R":"XHTK036/0426","CHTK0030/0426_1":"XHTK036/0426","PDLT017/2654":"DDLT0495/0426","CDLT0022/0526_1":"DDLT0495/0426","PDLT018/2654":"DDLT0467/0426","CDLT0021/0526_1":"DDLT0467/0426","PDLT019/2654":"DDLT0967/0426","CDLT0023/0526_1":"DDLT0967/0426","PDLT020/2654":"DDLT0698/0426","CDLT0533/0426_1":"DDLT0698/0426","PDLT021/2654":"DDLT0804/0426","CDLT0566/0426_1":"DDLT0804/0426","PDLT022/2654":"DDLT0804/0426","CDLT0567/0426_1":"DDLT0804/0426","PDLT023/2654":"DDLT0336/0426","CDLT0641/0426_1":"DDLT0336/0426","PDLT024/2654":"DDLT0803/0426","CDLT0634/0426_1":"DDLT0803/0426","PDLT025/2654":"DDLT0803/0426","CDLT0632/0426_1":"DDLT0803/0426","PDLT026/2654":"DDLT0803/0426","CDLT0629/0426_1":"DDLT0803/0426","PDLT027/2654":"DDLT0747/0426","CDLT0565/0426_1":"DDLT0747/0426","PDLT028/2654":"DDLT0967/0426","CDLT0671/0426_1":"DDLT0967/0426","PDLT036/2654":"DDLT0026/0526","CDLT0030/0526_1":"DDLT0026/0526","PDLT037/2654":"DDLT0026/0526","CDLT0029/0526_1":"DDLT0026/0526","PDLT145/265B":"DDLT0506/0426","CDLT0155/0526_1":"DDLT0506/0426","PDLT146/265B":"DDLT0831/0426","CDLT0154/0526_1":"DDLT0831/0426","PDLT148/265B":"DDLT0507/0426","CDLT0160/0526_1":"DDLT0507/0426","PDLT151/265B":"DDLT0328/0426","CDLT0167/0526_1":"DDLT0328/0426","PLMG008/265D":"XMLG013/0526","CMKL0010/0526_1":"XMLG013/0526","PDLT355/265L":"DDLT0387/0526","CDLT0382/0526_1":"DDLT0387/0526","PDLT360/265L":"DDLT0298/0526","CDLT0396/0526_1":"DDLT0298/0526","PDLT361/265L":"DDLT0452/0526","CDLT0398/0526_1":"DDLT0452/0526","PLMG003/265P":"XMLG028/0526","CMKL0021/0526_1":"XMLG028/0526","PDLT036/2663":"DDLT0474/0526","CDLT0030/0626_1":"DDLT0474/0526","PDLT051/2664":"DDLT0474/0526","CDLT0052/0626_1":"DDLT0474/0526","PLMG002/2663":"XMLG005/0626","CMKL0002/0626_1":"XMLG005/0626","PDLT270/266G":"DDLT0015/0626","CDLT0302/0626_1":"DDLT0015/0626","PDLT271/266G":"DDLT0540/0426","CDLT0303/0626_1":"DDLT0540/0426","PDLT272/266G":"DDLT0099/0626","CDLT0305/0626_1":"DDLT0099/0626","PDLT273/266G":"DDLT0279/0526","CDLT0307/0626_1":"DDLT0279/0526","PDLT292/266H":"DDLT0497/0626","CDLT0318/0626_1":"DDLT0497/0626","PDLT294/266H":"DDLT0026/0626","CDLT0321/0626_1":"DDLT0026/0626","PDLT295/266H":"DDLT0025/0626","CDLT0319/0626_1":"DDLT0025/0626","PDLT332/266K":"DDLT0829/0426","CDLT0360/0626_1":"DDLT0829/0426","PDLT333/266K":"DDLT0472/0526","CDLT0361/0626_1":"DDLT0472/0526","PDLT334/266K":"DDLT0026/0626","CDLT0372/0626_1":"DDLT0026/0626","PDLT335/266K":"DDLT0049/0526","CDLT0374/0626_1":"DDLT0049/0526","PDLT336/266K":"DDLT0048/0526","CDLT0375/0626_1":"DDLT0048/0526","PDLT337/266K":"DDLT0228/0626","CDLT0379/0626_1":"DDLT0228/0626","PDLT338/266K":"DDLT0737/0526","CDLT0380/0626_1":"DDLT0737/0526","PDLT339/266K":"DDLT0048/0526","CDLT0378/0626_1":"DDLT0048/0526","PDLT340/266K":"DDLT0048/0526","CDLT0376/0626_1":"DDLT0048/0526","PDLT023/266P":"DDLT0738/0526","CDLT0451/0626_1":"DDLT0738/0526","PDLT024/266P":"DDLT0738/0526","CDLT0450/0626_1":"DDLT0738/0526","PDLT025/266P":"DDLT0049/0526","CDLT0454/0626_1":"DDLT0049/0526","PDLT010/2671":"DDLT0628/0626","CDLT0623/0626_1":"DDLT0628/0626","PDLT012/2671":"DDLT0940/0626","CDLT0625/0626_1":"DDLT0940/0626","PDLT057/2673":"DDLT0734/0526","CDLT0636/0626_1":"DDLT0734/0526","PDLT058/2673":"DDLT0736/0526","CDLT0640/0626_1":"DDLT0736/0526","PDLT059/2673":"DDLT0387/0526","CDLT0639/0626_1":"DDLT0387/0526","PDLT060/2673":"DDLT0049/0526","CDLT0638/0626_1":"DDLT0049/0526","PDLT061/2673":"DDLT0734/0526","CDLT0635/0626_1":"DDLT0734/0526","PDLT062/2673":"DDLT0048/0526","CDLT0634/0626_1":"DDLT0048/0526","PDLT065/2673":"DDLT0963/0626","CDLT0060/0726_1":"DDLT0963/0626","PDLT075/2674":"DDLT0042/0726","CDLT0076/0726_1":"DDLT0042/0726","PDLT168/266W":"DDLT0938/0426","CDLT0508/0626_1":"DDLT0938/0426","PDLT169/266W":"DDLT0938/0426","CDLT0514/0626_1":"DDLT0938/0426","PDLT170/266W":"DDLT0938/0426","CDLT0516/0626_1":"DDLT0938/0426","PDLT177/267A":"DDLT0262/0726","CDLT0191/0726_1":"DDLT0262/0726","PDLT178/267A":"DDLT0567/0526","CDLT0193/0726_1":"DDLT0567/0526","PLNH005/2679":"DLNH009/0526","CLNH0008/0726_1":"DLNH009/0526","PLNH006/2679":"DLNH009/0526","CLNH0012/0726_1":"DLNH009/0526","PLNH007/2679":"DLNH009/0526","CLNH0010/0726_1":"DLNH009/0526","PLNH008/2679":"DLNH009/0526","CLNH0013/0726_1":"DLNH009/0526","PDLT364/267J":"DDLT0400/0726","CDLT0383/0726_1":"DDLT0400/0726","PDLT365/267J":"DDLT0321/0626","CDLT0384/0726_1":"DDLT0321/0626","PDLT378/267L":"DDLT0321/0626","CDLT0403/0726_1":"DDLT0321/0626","PLNH001/2683":"DLNH022/0726","CLNH0001/0826_1":"DLNH022/0726","PLNH018/268E":"DLNH002/0826","CLNH0019/0826_1":"DLNH002/0826","PDLT507/268T":"DDLT0175/0626","CDLT0544/0826_1":"DDLT0175/0626","PDLT508/268T":"DDLT0175/0626","CDLT0546/0826_1":"DDLT0175/0626","PDLT509/268T":"DDLT0175/0626","CDLT0547/0826_1":"DDLT0175/0626","PDLT510/268T":"DDLT0938/0426","CDLT0549/0826_1":"DDLT0938/0426","PDLT511/268T":"DDLT0938/0426","CDLT0550/0826_1":"DDLT0938/0426","PDLT512/268T":"DDLT0427/0726","CDLT0551/0826_1":"DDLT0427/0726","PDLT565/268V":"DDLT0048/0526","CDLT0606/0826_1":"DDLT0048/0526","PDLT571/268V":"DDLT0158/0726","CDLT0602/0826_1":"DDLT0158/0726","PDLT572/268V":"DDLT0673/0626","CDLT0614/0826_1":"DDLT0673/0626","PLNH032/268V":"DLNH025/0826","CLNH0038/0826_1":"DLNH025/0826","PLMG001/2693":"XMLG002/0926","CMKL0001/0926_1":"XMLG002/0926","PLMG010/2699":"XMLG016/0926","CMKL0010/0926_1":"XMLG016/0926","PLMG012/2699":"XMLG019/0926","CMKL0011/0926_1":"XMLG019/0926","PDLT294/269J":"DDLT0374/0926","CDLT0330/0926_1":"DDLT0374/0926","PDLT295/269J":"DDLT0438/0926","CDLT0334/0926_1":"DDLT0438/0926","PLNH013/269J":"DLNH045/0826","CLNH0016/0926_1":"DLNH045/0826","PDLT388/269R":"DDLT0765/0926","CDLT0449/0926_1":"DDLT0765/0926","PDLT400/269R":"DDLT0693/0926","CDLT0457/0926_1":"DDLT0693/0926","PDLT403/269R":"DDLT0693/0926","CDLT0461/0926_1":"DDLT0693/0926","PDLT413/269S":"DDLT0693/0926","CDLT0479/0926_1":"DDLT0693/0926","PHTK029/269R":"XHTK023/0926","CHTK0036/0926_1":"XHTK023/0926","PLMG020/269M":"XMLG035/0926","CMKL0021/0926_1":"XMLG035/0926","PLNH021/269N":"DLNH042/0826","CLNH0024/0926_1":"DLNH042/0826","PLNH026/269R":"DLNH043/0826","CLNH0025/0926_1":"DLNH043/0826","PLNH027/269R":"DLNH043/0826","CLNH0029/0926_1":"DLNH043/0826","PDLT018/26X1":"DDLT1207/0726","CDLT0018/1026_1":"DDLT1207/0726","PDLT024/26X2":"DDLT0693/0926","CDLT0530/0926_1":"DDLT0693/0926","PDLT025/26X2":"DDLT0693/0926","CDLT0027/1026_1":"DDLT0693/0926","PDLT027/26X2":"DDLT1007/0926","CDLT0029/1026_1":"DDLT1007/0926","PDLT504/269V":"DDLT0962/0726","CDLT0561/0926_1":"DDLT0962/0726","PDLT505/269V":"DDLT0962/0726","CDLT0531/0926_1":"DDLT0962/0726","PDLT507/269V":"DDLT0867/0926","CDLT0560/0926_1":"DDLT0867/0926","PDLT223/26XE":"DDLT0048/0526","CDLT0231/1026_1":"DDLT0048/0526","PHTK023/26XM":"XHTK044/1026","CHTK0028/1026_1":"XHTK044/1026","PDLT554/26XV":"DDLT0159/0726","CDLT0617/1026_1":"DDLT0159/0726","PDLT555/26XV":"DDLT0387/0526","CDLT0619/1026_1":"DDLT0387/0526","PDLT574/26XW":"DDLT0387/0526","CDLT0620/1026_1":"DDLT0387/0526","PDLT587/26XX":"DDLT0673/0626","CDLT0621/1026_1":"DDLT0673/0626","PHTK036/26XU":"XHTK058/1026","CHTK0054/1026_1":"XHTK058/1026","PLNH032/26XW":"DLNH007/1026","CLNH0036/1026_1":"DLNH007/1026","PLNH033/26XW":"DLNH007/1026","CLNH0035/1026_1":"DLNH007/1026","PDLT027/26Y3":"DDLT0952/1026","CDLT0027/1126_1":"DDLT0952/1026","PDLT077/26YA":"DDLT1063/1026","CDLT0176/1126_1":"DDLT1063/1026","PDLT078/26YA":"DDLT0244/1126","CDLT0178/1126_1":"DDLT0244/1126","PDLT086/26YB":"DDLT0244/1126","CDLT0201/1126_1":"DDLT0244/1126","PDLT088/26YB":"DDLT0244/1126","CDLT0214/1126_1":"DDLT0244/1126","PDLT151/26YD":"DDLT0037/1126","CDLT0263/1126_1":"DDLT0037/1126","PDLT161/26YE":"DDLT1063/1026","CDLT0281/1126_1":"DDLT1063/1026","PDLT162/26YE":"DDLT1063/1026","CDLT0283/1126_1":"DDLT1063/1026","PDLT163/26YE":"DDLT1063/1026","CDLT0284/1126_1":"DDLT1063/1026","PDLT164/26YE":"DDLT1063/1026","CDLT0287/1126_1":"DDLT1063/1026","PLNH014/26YE":"DLNH026/1026","CLNH0021/1126_1":"DLNH026/1026","PDLT187/26YG":"DDLT1064/1026","CDLT0314/1126_1":"DDLT1064/1026","PDLT188/26YG":"DDLT1063/1026","CDLT0312/1126_1":"DDLT1063/1026","PDLT201/26YG":"DDLT0516/1026","CDLT0318/1126_1":"DDLT0516/1026","PDLT213/26YG":"DDLT0049/1026","CDLT0335/1126_1":"DDLT0049/1026","PLNH018/26YJ":"DLNH007/1026","CLNH0026/1126_1":"DLNH007/1026"};

function ensureQrcDataSheet_(ss) {
  var shData = ss.getSheetByName(QRC_SHEET_DATA);
  if (!shData) {
    shData = ss.insertSheet(QRC_SHEET_DATA);
    shData.getRange(1, 1, 1, QRC_DATA_HEADERS.length).setValues([QRC_DATA_HEADERS]);
    shData.getRange(1, 1, 1, QRC_DATA_HEADERS.length).setFontWeight("bold");
    shData.setFrozenRows(1);
  } else if (shData.getLastRow() === 0) {
    shData.getRange(1, 1, 1, QRC_DATA_HEADERS.length).setValues([QRC_DATA_HEADERS]);
    shData.getRange(1, 1, 1, QRC_DATA_HEADERS.length).setFontWeight("bold");
    shData.setFrozenRows(1);
  }
  return shData;
}

function ensureQrcTargetSheet_(ss) {
  var shTarget = ss.getSheetByName(QRC_SHEET_TARGET);
  if (!shTarget) {
    shTarget = ss.insertSheet(QRC_SHEET_TARGET);
    var rows = [["Tên Tháng", "Tháng", "Năm", "Quý", "Target Tháng (VNĐ)"]];
    for (var i = 0; i < QRC_DEFAULT_TARGETS.length; i++) {
      var t = QRC_DEFAULT_TARGETS[i];
      rows.push([t.tenThang, t.thang, t.nam, t.quy, t.target]);
    }
    shTarget.getRange(1, 1, rows.length, 5).setValues(rows);
    shTarget.getRange(1, 1, 1, 5).setFontWeight("bold");
    shTarget.getRange(2, 5, QRC_DEFAULT_TARGETS.length, 1).setNumberFormat("#,##0");
    shTarget.setFrozenRows(1);
  }
  return shTarget;
}

function ensureQrcSummarySheet_(ss) {
  var shSum = ss.getSheetByName(QRC_SHEET_SUMMARY);
  if (!shSum) {
    shSum = ss.insertSheet(QRC_SHEET_SUMMARY);
    shSum.getRange(1, 1, 1, 14).setValues([[
      "Chỉ tiêu / Kho", "T4", "T5", "T6", "T7", "T8", "T9", "T10", "T11", "T12", "T1", "T2", "T3", "Tổng Năm"
    ]]);
    shSum.getRange(1, 1, 1, 14).setFontWeight("bold");
    shSum.getRange(2, 1, 5, 1).setValues([
      ["Target"],
      ["Thực hiện"],
      ["Kho Hà Nội (HN)"],
      ["Kho Nhà Máy (NM)"],
      ["Tỷ lệ đạt (%)"]
    ]);
    shSum.setFrozenRows(1);
  }
  return shSum;
}

function ensureAllQrcSheets_(ss) {
  ensureQrcDataSheet_(ss);
  ensureQrcTargetSheet_(ss);
  ensureQrcSummarySheet_(ss);
}

function isQrcGiaiTonCode_(maSp) {
  return /^GT/i.test(String(maSp || "").replace(/^'+/, "").trim());
}

function normalizeQrcTinhDs_(val) {
  var s = String(val || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .trim()
    .toLowerCase();
  if (s === "khong" || s === "no" || s === "0" || s === "false" || s === "k") return "KHÔNG";
  return "CÓ";
}

function parseQrcFlexibleDate_(str) {
  var s = String(str || "").trim();
  var m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 12, 0, 0);
  m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  return null;
}

function parseQrcSheetNumber_(rawVal) {
  if (typeof rawVal === "number") return isNaN(rawVal) ? 0 : rawVal;
  var s = String(rawVal == null ? "" : rawVal).replace(/%/g, "").trim();
  if (!s) return 0;
  if (s.indexOf(".") !== -1 && s.indexOf(",") !== -1) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) {
      s = s.replace(/\./g, "").replace(/,/g, ".");
    } else {
      s = s.replace(/,/g, "");
    }
  } else if (s.indexOf(",") !== -1) {
    var parts = s.split(",");
    if (parts.length === 2 && parts[1].length <= 2) s = s.replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (s.indexOf(".") !== -1) {
    var dParts = s.split(".");
    if (dParts.length > 2 || (dParts.length === 2 && dParts[1].length === 3)) s = s.replace(/\./g, "");
  }
  var n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}

function getQrcTargets_(ss) {
  var shTarget = ss.getSheetByName(QRC_SHEET_TARGET);
  if (!shTarget || shTarget.getLastRow() < 2) return QRC_DEFAULT_TARGETS.slice();
  var tz = ss.getSpreadsheetTimeZone() || "Asia/Ho_Chi_Minh";
  var raw = shTarget.getRange(2, 1, shTarget.getLastRow() - 1, 5).getValues();
  var out = [];
  for (var i = 0; i < raw.length; i++) {
    var r = raw[i];
    var thang = parseInt(r[1], 10);
    var nam = parseInt(r[2], 10);
    if (isNaN(thang) || isNaN(nam)) continue;
    var tenThang = (r[0] instanceof Date && !isNaN(r[0].getTime()))
      ? ("Tháng " + Utilities.formatDate(r[0], tz, "MM/yyyy"))
      : String(r[0] || "").trim();
    var rawTgt = typeof r[4] === "number"
      ? r[4]
      : (Number(String(r[4] || "0").replace(/\./g, "").replace(/,/g, "")) || 0);
    out.push({
      tenThang: tenThang,
      thang: thang,
      nam: nam,
      quy: String(r[3] || "").trim(),
      target: rawTgt
    });
  }
  return out.length ? out : QRC_DEFAULT_TARGETS.slice();
}

function readQrcInitialData_(ss) {
  ensureAllQrcSheets_(ss);
  var tz = ss.getSpreadsheetTimeZone() || "Asia/Ho_Chi_Minh";
  var shData = ensureQrcDataSheet_(ss);

  var lastRow = Math.max(1, shData.getLastRow());
  var allRaw = shData.getRange(1, 1, lastRow, 13).getValues();
  var allDisp = shData.getRange(1, 1, lastRow, 13).getDisplayValues();
  if (!String(allRaw[0][12] || "").trim()) {
    shData.getRange(1, 13).setValue("Đơn hàng");
  }

  var records = [];
  var hasGtMarkedCo = false;
  var needsDhBackfill = false;

  if (lastRow >= 2) {
    var raw = allRaw.slice(1);
    var disp = allDisp.slice(1);
    for (var i = 0; i < raw.length; i++) {
      var r = raw[i];
      var dRow = disp[i];
      if (!r[0] && !r[1] && !r[2] && !dRow[0] && !dRow[1] && !dRow[2]) continue;

      var dateStr = "";
      var isoDate = "";
      if (r[0] instanceof Date && !isNaN(r[0].getTime())) {
        isoDate = Utilities.formatDate(r[0], tz, "yyyy-MM-dd");
        var p = isoDate.split("-");
        dateStr = p[2] + "/" + p[1] + "/" + p[0];
      } else if (dRow[0] || r[0]) {
        var parsed = parseQrcFlexibleDate_(String(dRow[0] || r[0]));
        if (parsed) {
          isoDate = Utilities.formatDate(parsed, tz, "yyyy-MM-dd");
          var p2 = isoDate.split("-");
          dateStr = p2[2] + "/" + p2[1] + "/" + p2[0];
        } else {
          dateStr = String(dRow[0] || r[0]).trim();
        }
      }

      var rawCk = parseQrcSheetNumber_(r[8]);
      if (rawCk > 0 && rawCk < 1) rawCk = Math.round(rawCk * 10000) / 100;

      var pxStr = String(dRow[1] || r[1] || "").replace(/^'+/, "").trim();
      var maSpStr = String(dRow[2] || r[2] || "").replace(/^'+/, "").trim();
      var khoStr = String(dRow[10] || r[10] || "").trim().toUpperCase();
      var tinhDsVal = normalizeQrcTinhDs_(dRow[11] || r[11]);
      var donHangStr = String(dRow[12] || r[12] || "").replace(/^'+/, "").trim();

      if (tinhDsVal === "CÓ" && isQrcGiaiTonCode_(maSpStr)) {
        hasGtMarkedCo = true;
      }
      if (!donHangStr && khoStr === "NM" && pxStr) {
        var mappedDh = QRC_INITIAL_NM_ORDER_MAP_[pxStr.toUpperCase()] || "";
        if (mappedDh) {
          donHangStr = mappedDh;
          needsDhBackfill = true;
        }
      }

      records.push({
        rowIndex: i + 2,
        ngay: dateStr,
        isoDate: isoDate,
        phieuXuat: pxStr,
        donHang: donHangStr,
        maSp: maSpStr,
        tenSp: String(dRow[3] || r[3] || "").trim(),
        bo: String(dRow[4] || r[4] || "").trim(),
        hoaVan: String(dRow[5] || r[5] || "").trim(),
        soLuong: parseQrcSheetNumber_(r[6]),
        donGia: parseQrcSheetNumber_(r[7]),
        chietKhau: rawCk,
        tongVat: parseQrcSheetNumber_(r[9]),
        kho: khoStr,
        tinhDs: tinhDsVal
      });
    }

    if (needsDhBackfill) {
      var updatedCol13 = [];
      for (var k = 0; k < raw.length; k++) {
        var cur = String(disp[k][12] || raw[k][12] || "").trim();
        if (cur) {
          updatedCol13.push([cur]);
        } else {
          var khoU = String(disp[k][10] || raw[k][10] || "").trim().toUpperCase();
          var pxU = String(disp[k][1] || raw[k][1] || "").trim().toUpperCase();
          updatedCol13.push([(khoU === "NM" && pxU && QRC_INITIAL_NM_ORDER_MAP_[pxU]) ? QRC_INITIAL_NM_ORDER_MAP_[pxU] : ""]);
        }
      }
      shData.getRange(2, 13, raw.length, 1).setNumberFormat("@");
      shData.getRange(2, 13, raw.length, 1).setValues(updatedCol13);
    }

    if (hasGtMarkedCo) {
      var headerCell = shData.getRange(1, 12);
      var headerNote = String(headerCell.getNote() || "");
      if (headerNote.indexOf("GT_RULE_V1") === -1) {
        var updatedCol12 = [];
        for (var g = 0; g < raw.length; g++) {
          var codeVal = disp[g][2] || raw[g][2];
          updatedCol12.push([isQrcGiaiTonCode_(codeVal) ? "KHÔNG" : normalizeQrcTinhDs_(disp[g][11] || raw[g][11])]);
        }
        shData.getRange(2, 12, raw.length, 1).setValues(updatedCol12);
        for (var j = 0; j < records.length; j++) {
          if (isQrcGiaiTonCode_(records[j].maSp)) {
            records[j].tinhDs = "KHÔNG";
          }
        }
        headerCell.setNote((headerNote ? headerNote + " | " : "") + "GT_RULE_V1");
        syncQrcTongHopSheet_(ss);
      }
    }
  }

  return {
    sheetName: ss.getName(),
    sheetUrl: "",
    records: records,
    targets: getQrcTargets_(ss)
  };
}

function importQrcPdfRecords_(ss, newRows, mode) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    if (!newRows || !newRows.length) {
      return { added: 0, addedRows: 0, skipped: 0, skippedPhieuCount: 0, data: readQrcInitialData_(ss) };
    }

    ensureAllQrcSheets_(ss);
    var shData = ensureQrcDataSheet_(ss);
    if (!String(shData.getRange(1, 13).getValue() || "").trim()) {
      shData.getRange(1, 13).setValue("Đơn hàng");
    }
    var lastRow = shData.getLastRow();

    var existingPhieuMap = {};
    var existingRowsRaw = null;
    var existingRowsDisp = null;
    if (lastRow >= 2) {
      existingRowsRaw = shData.getRange(2, 1, lastRow - 1, 13).getValues();
      existingRowsDisp = shData.getRange(2, 1, lastRow - 1, 13).getDisplayValues();
      for (var eIdx = 0; eIdx < existingRowsDisp.length; eIdx++) {
        var px = String(existingRowsDisp[eIdx][1] || existingRowsRaw[eIdx][1] || "").replace(/^'+/, "").trim().toUpperCase();
        if (px) existingPhieuMap[px] = true;
      }
    }

    if (mode === "overwrite" && lastRow >= 2 && existingRowsRaw) {
      var incomingMap = {};
      for (var inIdx = 0; inIdx < newRows.length; inIdx++) {
        var inPx = String((newRows[inIdx] && newRows[inIdx].phieuXuat) || "").trim().toUpperCase();
        if (inPx) incomingMap[inPx] = true;
      }
      var keptRows = [];
      for (var kIdx = 0; kIdx < existingRowsRaw.length; kIdx++) {
        var rowPx = String(existingRowsDisp[kIdx][1] || existingRowsRaw[kIdx][1] || "").replace(/^'+/, "").trim().toUpperCase();
        if (!incomingMap[rowPx]) {
          var preserved = existingRowsRaw[kIdx].slice();
          // Bảo toàn số 0 ở đầu cho cột Phiếu xuất, Mã SP và Đơn hàng khi ghi lại
          preserved[1] = String(existingRowsDisp[kIdx][1] || preserved[1] || "").replace(/^'+/, "").trim();
          preserved[2] = String(existingRowsDisp[kIdx][2] || preserved[2] || "").replace(/^'+/, "").trim();
          preserved[12] = String(existingRowsDisp[kIdx][12] || preserved[12] || "").replace(/^'+/, "").trim();
          keptRows.push(preserved);
        }
      }

      shData.getRange(2, 1, lastRow - 1, 13).clearContent();
      if (keptRows.length > 0) {
        shData.getRange(2, 2, keptRows.length, 2).setNumberFormat("@");
        shData.getRange(2, 13, keptRows.length, 1).setNumberFormat("@");
        shData.getRange(2, 1, keptRows.length, 13).setValues(keptRows);
      }
      existingPhieuMap = {};
      existingRowsRaw = null;
      existingRowsDisp = null;
    }

    var valuesToAppend = [];
    var skippedCount = 0;
    var skippedPhieuMap = {};
    var incomingDhByPx = {};

    for (var i = 0; i < newRows.length; i++) {
      var item = newRows[i] || {};
      var pxKey = String(item.phieuXuat || "").trim().toUpperCase();
      var dhClean = String(item.donHang || "").trim();
      if (pxKey && dhClean) incomingDhByPx[pxKey] = dhClean;

      if (mode !== "overwrite" && pxKey && existingPhieuMap[pxKey]) {
        skippedCount++;
        skippedPhieuMap[pxKey] = true;
        continue;
      }

      var dObj = parseQrcFlexibleDate_(item.ngay) || item.ngay;
      var maSpClean = String(item.maSp || "").trim();
      var khoClean = String(item.kho || "").trim().toUpperCase();
      var finalTinhDs = (!item.manualOverride && isQrcGiaiTonCode_(maSpClean))
        ? "KHÔNG"
        : normalizeQrcTinhDs_(item.tinhDs);

      valuesToAppend.push([
        dObj,
        String(item.phieuXuat || "").trim(),
        maSpClean,
        String(item.tenSp || "").trim(),
        String(item.bo || "").trim(),
        String(item.hoaVan || "").trim(),
        Number(item.soLuong) || 0,
        Number(item.donGia) || 0,
        Number(item.chietKhau) || 0,
        Math.round((Number(item.tongVat) || 0) * 10) / 10,
        khoClean,
        finalTinhDs,
        dhClean
      ]);
    }

    if (mode !== "overwrite" && existingRowsDisp && Object.keys(incomingDhByPx).length > 0) {
      var patchedAnyDh = false;
      var col13Patch = [];
      for (var pIdx = 0; pIdx < existingRowsDisp.length; pIdx++) {
        var curDh = String(existingRowsDisp[pIdx][12] || "").replace(/^'+/, "").trim();
        if (curDh) {
          col13Patch.push([curDh]);
        } else {
          var exPxKey = String(existingRowsDisp[pIdx][1] || "").replace(/^'+/, "").trim().toUpperCase();
          if (exPxKey && incomingDhByPx[exPxKey]) {
            patchedAnyDh = true;
            col13Patch.push([incomingDhByPx[exPxKey]]);
          } else {
            col13Patch.push([""]);
          }
        }
      }
      if (patchedAnyDh) {
        shData.getRange(2, 13, existingRowsDisp.length, 1).setNumberFormat("@");
        shData.getRange(2, 13, existingRowsDisp.length, 1).setValues(col13Patch);
      }
    }

    if (valuesToAppend.length > 0) {
      var startRow = shData.getLastRow() + 1;
      shData.getRange(startRow, 1, valuesToAppend.length, 1).setNumberFormat("dd/MM/yyyy");
      shData.getRange(startRow, 2, valuesToAppend.length, 2).setNumberFormat("@");
      shData.getRange(startRow, 7, valuesToAppend.length, 2).setNumberFormat("#,##0");
      shData.getRange(startRow, 9, valuesToAppend.length, 1).setNumberFormat("0.##");
      shData.getRange(startRow, 10, valuesToAppend.length, 1).setNumberFormat("#,##0.0");
      shData.getRange(startRow, 13, valuesToAppend.length, 1).setNumberFormat("@");
      shData.getRange(startRow, 1, valuesToAppend.length, 13).setValues(valuesToAppend);
    }

    syncQrcTongHopSheet_(ss);
    SpreadsheetApp.flush();

    return {
      added: valuesToAppend.length,
      addedRows: valuesToAppend.length,
      skipped: skippedCount,
      skippedPhieuCount: Object.keys(skippedPhieuMap).length,
      data: readQrcInitialData_(ss)
    };
  } finally {
    lock.releaseLock();
  }
}

function toggleQrcTinhDoanhSo_(ss, rowIndex, newVal) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var shData = ensureQrcDataSheet_(ss);
    var rIdx = Number(rowIndex);
    if (!rIdx || rIdx < 2 || rIdx > shData.getLastRow()) {
      throw new Error("Dòng dữ liệu không hợp lệ (#" + rowIndex + ")");
    }
    var val = normalizeQrcTinhDs_(newVal);
    shData.getRange(rIdx, 12).setValue(val);
    syncQrcTongHopSheet_(ss);
    SpreadsheetApp.flush();
    return { success: true, rowIndex: rIdx, newVal: val };
  } finally {
    lock.releaseLock();
  }
}

function syncQrcTongHopSheet_(ss) {
  var shSum = ensureQrcSummarySheet_(ss);
  var shData = ensureQrcDataSheet_(ss);
  if (!shSum || !shData) return;

  var tz = ss.getSpreadsheetTimeZone() || "Asia/Ho_Chi_Minh";
  var targets = getQrcTargets_(ss);

  var monthOrder = targets.length === 12
    ? targets.map(function (t) { return { month: t.thang, year: t.nam, target: t.target }; })
    : QRC_DEFAULT_TARGETS.map(function (t) { return { month: t.thang, year: t.nam, target: t.target }; });

  var mapHN = {};
  var mapNM = {};
  for (var mIdx = 0; mIdx < monthOrder.length; mIdx++) {
    var mKey = monthOrder[mIdx].year + "-" + monthOrder[mIdx].month;
    mapHN[mKey] = 0;
    mapNM[mKey] = 0;
  }

  var lastRow = shData.getLastRow();
  if (lastRow >= 2) {
    var raw = shData.getRange(2, 1, lastRow - 1, 12).getValues();
    var disp = shData.getRange(2, 1, lastRow - 1, 12).getDisplayValues();
    for (var i = 0; i < raw.length; i++) {
      var r = raw[i];
      if (normalizeQrcTinhDs_(disp[i][11] || r[11]) !== "CÓ") continue;

      var d = null;
      if (r[0] instanceof Date && !isNaN(r[0].getTime())) {
        d = r[0];
      } else if (disp[i][0] || r[0]) {
        d = parseQrcFlexibleDate_(String(disp[i][0] || r[0]));
      }
      if (!d) continue;

      var ymStr = Utilities.formatDate(d, tz, "yyyy-M");
      var val = parseQrcSheetNumber_(r[9]);
      var kho = String(disp[i][10] || r[10] || "").trim().toUpperCase();

      if (Object.prototype.hasOwnProperty.call(mapHN, ymStr)) {
        if (kho === "HN") mapHN[ymStr] += val;
        else mapNM[ymStr] += val;
      }
    }
  }

  var rowTarget = [];
  var rowActual = [];
  var rowHN = [];
  var rowNM = [];
  var rowRate = [];
  var sumTarget = 0, sumActual = 0, sumHN = 0, sumNM = 0;

  for (var j = 0; j < monthOrder.length; j++) {
    var mo = monthOrder[j];
    var key = mo.year + "-" + mo.month;
    var hn = Math.round(mapHN[key] || 0);
    var nm = Math.round(mapNM[key] || 0);
    var act = hn + nm;
    var tgt = Number(mo.target) || 0;

    rowTarget.push(tgt);
    rowActual.push(act);
    rowHN.push(hn);
    rowNM.push(nm);
    rowRate.push(tgt > 0 ? act / tgt : 0);

    sumTarget += tgt;
    sumActual += act;
    sumHN += hn;
    sumNM += nm;
  }

  rowTarget.push(sumTarget);
  rowActual.push(sumActual);
  rowHN.push(sumHN);
  rowNM.push(sumNM);
  rowRate.push(sumTarget > 0 ? sumActual / sumTarget : 0);

  shSum.getRange(2, 2, 4, 13).setNumberFormat("#,##0");
  shSum.getRange(6, 2, 1, 13).setNumberFormat("0.0%");
  shSum.getRange(2, 2, 5, 13).setValues([rowTarget, rowActual, rowHN, rowNM, rowRate]);
}
