/**
 * Kiểm tồn kho trực tiếp cho các mã đang soạn trong Báo giá
 * - Đọc từ bộ nhớ IndexedDB dùng chung với mục Kiểm tồn kho (/ton-kho/)
 * - Hoặc tải trực tiếp từ 4 sheet tồn kho (KhoHaNoi, KhoNhaMay, ThongTinTonKho, NhatKyCapNhat) trong cùng Google Sheet Báo giá
 * - Phân biệt chuẩn Tồn thực (TT: Cột H ở HN, Cột G ở NM) và Tồn ảo (TA: Cột I ở HN, Cột H ở NM)
 */
(function () {
  "use strict";

  const INV_STORAGE_URL_KEY = "ml_inv_apps_script_url_v1";
  const IDB_NAME = "ml_inventory_cache_v1";
  const IDB_VERSION = 1;
  const IDB_STORE = "snapshots";
  const IDB_KEY = "latest";

  let cachedIndex = null;
  let lastEvalRows = [];

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtNum(n) {
    return (Number(n) || 0).toLocaleString("vi-VN");
  }

  function fmtVnDate(iso) {
    if (!iso) return "--/--/----";
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso).trim());
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso);
  }

  function fmtDateTime(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return String(isoStr);
    const pad = (x) => String(x).padStart(2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  }

  function numCls(val) {
    const n = Number(val) || 0;
    if (n > 0) return "stock-num-pos";
    if (n < 0) return "stock-num-neg";
    return "stock-num-zero";
  }

  function getDmsxInfo(rawMsp, isExternal) {
    return window.DMSX_2026
      ? window.DMSX_2026.getInfo(rawMsp, { isExternal: Boolean(isExternal) })
      : { valid: false, inDmsx: false, compactLabel: "", shortLabel: "", fullLabel: "", excelLabel: "" };
  }

  function renderDmsxBadge(rawMsp, compact, isExternal) {
    return window.DMSX_2026
      ? window.DMSX_2026.renderBadgeHtml(rawMsp, { compact: Boolean(compact), isExternal: Boolean(isExternal) })
      : "";
  }

  function openInventoryIdb() {
    return new Promise((resolve) => {
      if (!window.indexedDB) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
  }

  async function readSnapshotFromIdb() {
    const db = await openInventoryIdb();
    if (!db) return null;
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function writeSnapshotToIdb(snapshot) {
    const db = await openInventoryIdb();
    if (!db) return;
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(snapshot, IDB_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  function getInventoryGasUrl() {
    const customInv = (localStorage.getItem(INV_STORAGE_URL_KEY) || "").trim();
    if (customInv) return customInv;
    if (window.SheetsAPI && typeof window.SheetsAPI.getAppsScriptUrl === "function") {
      const mainUrl = (window.SheetsAPI.getAppsScriptUrl() || "").trim();
      if (mainUrl) return mainUrl;
    }
    return ((window.APP_CONFIG && window.APP_CONFIG.DEFAULT_APPS_SCRIPT_URL) || "").trim();
  }

  async function pullInventoryFromSheet() {
    const url = getInventoryGasUrl();
    if (!url) {
      throw new Error("Chưa cấu hình URL Google Sheets. Hãy mở trang Kiểm tồn kho để đẩy file Excel.");
    }
    const target = new URL(url);
    target.searchParams.set("action", "invBootstrap");
    const res = await fetch(target.toString(), { method: "GET", redirect: "follow" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Apps Script Sheet Tồn kho báo lỗi");
    const snapshot = {
      meta: data.meta || {},
      logs: data.logs || [],
      hnRows: data.hnRows || [],
      nmRows: data.nmRows || []
    };
    await writeSnapshotToIdb(snapshot);
    return snapshot;
  }

  function buildLookupFromSnapshot(snapshot) {
    if (!snapshot || ((!snapshot.hnRows || !snapshot.hnRows.length) && (!snapshot.nmRows || !snapshot.nmRows.length))) {
      return null;
    }
    const map = new Map();
    const zeroStripped = new Map();

    function ensure(msp, ten) {
      const key = msp.toUpperCase();
      let obj = map.get(key);
      if (!obj) {
        obj = {
          key,
          msp,
          ten: ten || "",
          hnTT: 0,
          hnTA: 0,
          nmTT: 0,
          nmTA: 0,
          nmByKho: new Map(),
          nmBreakdown: []
        };
        map.set(key, obj);
      } else if (!obj.ten && ten) {
        obj.ten = ten;
      }
      return obj;
    }

    (snapshot.hnRows || []).forEach((r) => {
      const msp = String(r[0] || "").trim();
      if (!msp) return;
      const it = ensure(msp, String(r[1] || "").trim());
      it.hnTT += Number(r[7]) || 0;
      it.hnTA += Number(r[8]) || 0;
    });

    (snapshot.nmRows || []).forEach((r) => {
      const msp = String(r[0] || "").trim();
      if (!msp) return;
      const kho = String(r[4] || "").trim().toUpperCase();
      const tt = Number(r[6]) || 0;
      const ta = Number(r[7]) || 0;
      const it = ensure(msp, String(r[1] || "").trim());
      it.nmTT += tt;
      it.nmTA += ta;
      const prev = it.nmByKho.get(kho);
      if (prev) {
        prev.tt += tt;
        prev.ta += ta;
      } else {
        it.nmByKho.set(kho, { kho, tt, ta });
      }
    });

    map.forEach((it) => {
      it.nmBreakdown = Array.from(it.nmByKho.values()).sort(
        (a, b) => b.tt - a.tt || b.ta - a.ta || a.kho.localeCompare(b.kho)
      );
      if (it.key.startsWith("0")) {
        const stripped = it.key.replace(/^0+/, "");
        if (stripped.length >= 4 && !zeroStripped.has(stripped)) {
          zeroStripped.set(stripped, it.key);
        }
      }
    });

    return {
      meta: snapshot.meta || {},
      map,
      zeroStripped
    };
  }

  function resolveStockItem(indexObj, rawMsp) {
    if (!indexObj || !rawMsp) return null;
    const clean = String(rawMsp).trim().toUpperCase();
    if (!clean) return null;
    if (indexObj.map.has(clean)) return indexObj.map.get(clean);
    const stripped = clean.replace(/^0+/, "");
    if (stripped.length >= 4 && indexObj.zeroStripped.has(stripped)) {
      return indexObj.map.get(indexObj.zeroStripped.get(stripped)) || null;
    }
    return null;
  }

  function formatWhTag(w) {
    if (w.tt === w.ta) return `${w.kho}: ${fmtNum(w.tt)}`;
    return `${w.kho}: ${fmtNum(w.tt)} thực / ${fmtNum(w.ta)} ảo`;
  }

  function evaluateQuoteLine(stock, reqQty) {
    const qty = Math.max(0, Number(reqQty) || 0);
    // Căn cứ 100% theo Tồn ảo (TA = Tồn thực - SL đơn đã giữ); nếu TA <= 0 coi như khả dụng = 0
    const uHnTA = Math.max(0, Number(stock.hnTA) || 0);
    const uNmTA = Math.max(0, Number(stock.nmTA) || 0);

    if (uHnTA >= qty) {
      return { bucket: "ok_hn", label: "Đủ tại HN", cls: "stock-badge stock-badge-ok" };
    }
    if (uHnTA + uNmTA >= qty) {
      const pull = qty - uHnTA;
      return {
        bucket: "need_nm",
        label: `Điều thêm NM (${fmtNum(pull)})`,
        cls: "stock-badge stock-badge-warn"
      };
    }
    const shortTA = qty - (uHnTA + uNmTA);
    return {
      bucket: "short",
      label: uHnTA + uNmTA === 0 ? `Hết tồn ảo (Thiếu ${fmtNum(shortTA)})` : `Thiếu ${fmtNum(shortTA)} tồn ảo`,
      cls: "stock-badge stock-badge-danger"
    };
  }

  async function ensureInventoryIndex(forceRemote) {
    let snap = null;
    if (forceRemote) {
      snap = await pullInventoryFromSheet();
    } else {
      snap = await readSnapshotFromIdb();
      if (!snap && getInventoryGasUrl()) {
        try {
          snap = await pullInventoryFromSheet();
        } catch {
          snap = null;
        }
      }
    }
    cachedIndex = buildLookupFromSnapshot(snap);
    return cachedIndex;
  }

  function renderQuoteStockModal() {
    const metaEl = $("quoteStockMetaLine");
    const summaryEl = $("quoteStockSummaryText");
    const tbody = $("quoteStockTbody");
    const refreshBtn = $("btnRefreshQuoteStockRemote");
    refreshBtn.style.display = getInventoryGasUrl() ? "" : "none";

    const quote = typeof window.getCurrentQuoteForStockCheck === "function"
      ? window.getCurrentQuoteForStockCheck()
      : null;
    const items = (quote && Array.isArray(quote.items) ? quote.items : []).filter(
      (it) => String(it.msp || "").trim() || String(it.ten || "").trim() || String(it.tenB2b || "").trim()
    );

    if (!cachedIndex) {
      metaEl.textContent = "Chưa có dữ liệu tồn kho được nạp trên trình duyệt này.";
      summaryEl.textContent = `${fmtNum(items.length)} dòng trong báo giá`;
      lastEvalRows = [];
      tbody.innerHTML =
        '<tr><td colspan="8" class="stock-empty-cell">' +
        'Chưa có dữ liệu tồn kho. Hãy bấm <strong>Mở trang Kiểm tồn kho &amp; Cập nhật Excel</strong> ở góc trên để đẩy file Excel tồn kho hàng ngày (hoặc cấu hình Google Sheet Tồn kho).' +
        "</td></tr>";
      return;
    }

    const meta = cachedIndex.meta || {};
    const dateLabel = fmtVnDate(meta.ngayTonKho);
    const timeLabel = fmtDateTime(meta.capNhatLuc);
    metaEl.textContent =
      `Ngày dữ liệu tồn: ${dateLabel}` +
      (meta.tenFile ? ` · File: ${meta.tenFile}` : "") +
      (timeLabel ? ` · Cập nhật: ${timeLabel}` : "");

    if (!items.length) {
      summaryEl.textContent = "Báo giá hiện chưa có sản phẩm nào";
      lastEvalRows = [];
      tbody.innerHTML =
        '<tr><td colspan="8" class="stock-empty-cell">Hãy thêm mã sản phẩm vào bảng báo giá trước khi bấm Kiểm tồn kho.</td></tr>';
      return;
    }

    // Cộng dồn tổng SL nếu 1 mã xuất hiện nhiều dòng trong cùng báo giá
    const totalReqByKey = new Map();
    const countLinesByKey = new Map();
    items.forEach((it) => {
      if (it.isExternal) return;
      const found = resolveStockItem(cachedIndex, it.msp);
      const k = found ? found.key : String(it.msp || "").trim().toUpperCase();
      if (!k) return;
      totalReqByKey.set(k, (totalReqByKey.get(k) || 0) + (Number(it.sl) || 0));
      countLinesByKey.set(k, (countLinesByKey.get(k) || 0) + 1);
    });

    let okHn = 0;
    let needNm = 0;
    let shortOrMissing = 0;
    let externalCount = 0;
    let outDmsxCount = 0;
    const evalRows = [];

    const htmlRows = items.map((it, idx) => {
      const mspRaw = String(it.msp || "").trim();
      const itemName = String(it.ten || it.tenB2b || "-").trim() || "-";
      const qty = Number(it.sl) || 0;
      const found = it.isExternal ? null : resolveStockItem(cachedIndex, mspRaw);

      if (it.isExternal && !found) {
        externalCount++;
        evalRows.push({
          stt: idx + 1,
          msp: mspRaw || "-",
          ten: itemName,
          dmsx: "SP ngoài ML",
          qty,
          hnTT: 0,
          hnTA: 0,
          nmTT: 0,
          nmTA: 0,
          nmDetail: "",
          status: "SP ngoài ML (không kiểm kho)"
        });
        return (
          "<tr>" +
          `<td class="text-right">${idx + 1}</td>` +
          `<td class="stock-code-cell">${escapeHtml(mspRaw || "-")}</td>` +
          `<td>${escapeHtml(itemName)}</td>` +
          `<td class="text-right"><strong>${fmtNum(qty)}</strong></td>` +
          '<td class="text-right stock-num-zero">-</td>' +
          '<td class="text-right stock-num-zero">-</td>' +
          '<td class="stock-wh-detail">-</td>' +
          '<td><span class="stock-badge stock-badge-neutral">SP ngoài ML (không kiểm kho)</span></td>' +
          "</tr>"
        );
      }

      if (!found) {
        shortOrMissing++;
        const missDmsx = getDmsxInfo(mspRaw, false);
        if (missDmsx.valid && !missDmsx.inDmsx) outDmsxCount++;
        const missDmsxBadge = renderDmsxBadge(mspRaw, true, false);
        const missActionNote = missDmsx.valid
          ? (missDmsx.inDmsx
              ? '<div class="stock-dmsx-action is-in">Thuộc DMSX 2026 · Nhận đặt SX tiếp</div>'
              : '<div class="stock-dmsx-action is-out">Ngoài DMSX 2026 · Không SX nữa</div>')
          : "";
        evalRows.push({
          stt: idx + 1,
          msp: mspRaw || "-",
          ten: itemName,
          dmsx: missDmsx.excelLabel || "-",
          qty,
          hnTT: 0,
          hnTA: 0,
          nmTT: 0,
          nmTA: 0,
          nmDetail: "",
          status: "Không có trong file tồn"
        });
        return (
          "<tr>" +
          `<td class="text-right">${idx + 1}</td>` +
          `<td class="stock-code-cell">${escapeHtml(mspRaw || "-")}${missDmsxBadge ? `<div class="stock-dmsx-wrap">${missDmsxBadge}</div>` : ""}</td>` +
          `<td>${escapeHtml(itemName)}</td>` +
          `<td class="text-right"><strong>${fmtNum(qty)}</strong></td>` +
          '<td class="text-right stock-num-zero">0 / 0</td>' +
          '<td class="text-right stock-num-zero">0 / 0</td>' +
          '<td class="stock-wh-detail">-</td>' +
          `<td><span class="stock-badge stock-badge-danger">Không có mã trong tồn kho</span>${missActionNote}</td>` +
          "</tr>"
        );
      }

      const dmsxInfo = getDmsxInfo(found.msp, false);
      if (dmsxInfo.valid && !dmsxInfo.inDmsx) outDmsxCount++;
      const dmsxBadge = renderDmsxBadge(found.msp, true, false);

      const dupLines = countLinesByKey.get(found.key) || 1;
      const effectiveQty = dupLines > 1 ? totalReqByKey.get(found.key) : qty;
      const ev = evaluateQuoteLine(found, effectiveQty);
      if (ev.bucket === "ok_hn") okHn++;
      else if (ev.bucket === "need_nm") needNm++;
      else shortOrMissing++;

      const nmText = found.nmBreakdown.length
        ? found.nmBreakdown.map(formatWhTag).join(" · ")
        : "-";
      const dupNote = dupLines > 1 ? ` (gộp ${dupLines} dòng: ${fmtNum(effectiveQty)})` : "";
      const shortActionHtml =
        ev.bucket === "short" && dmsxInfo.valid
          ? (dmsxInfo.inDmsx
              ? '<div class="stock-dmsx-action is-in">Thuộc DMSX 2026 · Nhận đặt SX tiếp</div>'
              : '<div class="stock-dmsx-action is-out">Ngoài DMSX 2026 · Không SX nữa</div>')
          : "";

      evalRows.push({
        stt: idx + 1,
        msp: found.msp,
        ten: it.ten || found.ten || "-",
        dmsx: dmsxInfo.excelLabel || "-",
        qty,
        hnTT: found.hnTT,
        hnTA: found.hnTA,
        nmTT: found.nmTT,
        nmTA: found.nmTA,
        nmDetail: found.nmBreakdown.map(formatWhTag).join(" | "),
        status: ev.label + dupNote
      });

      return (
        "<tr>" +
        `<td class="text-right">${idx + 1}</td>` +
        `<td class="stock-code-cell">${escapeHtml(found.msp)}${dmsxBadge ? `<div class="stock-dmsx-wrap">${dmsxBadge}</div>` : ""}</td>` +
        `<td>${escapeHtml(it.ten || found.ten || "-")}` +
        (dupNote ? `<div class="stock-wh-detail">Lưu ý mã lặp trong BG${escapeHtml(dupNote)}</div>` : "") +
        "</td>" +
        `<td class="text-right"><strong>${fmtNum(qty)}</strong></td>` +
        `<td class="text-right"><span class="${numCls(found.hnTT)}">${fmtNum(found.hnTT)}</span> / <span class="${numCls(found.hnTA)}">${fmtNum(found.hnTA)}</span></td>` +
        `<td class="text-right"><span class="${numCls(found.nmTT)}">${fmtNum(found.nmTT)}</span> / <span class="${numCls(found.nmTA)}">${fmtNum(found.nmTA)}</span></td>` +
        `<td class="stock-wh-detail">${escapeHtml(nmText)}</td>` +
        `<td><span class="${ev.cls}">${escapeHtml(ev.label)}</span>${shortActionHtml}</td>` +
        "</tr>"
      );
    });

    lastEvalRows = evalRows;
    summaryEl.textContent =
      `Đang kiểm ${fmtNum(items.length)} dòng (theo Tồn ảo) · Đủ HN: ${fmtNum(okHn)} · Điều NM: ${fmtNum(needNm)} · Thiếu / Chưa có: ${fmtNum(shortOrMissing)}` +
      (outDmsxCount > 0 ? ` · Ngoài DMSX 2026: ${fmtNum(outDmsxCount)} mã` : "") +
      (externalCount > 0 ? ` · SP ngoài ML: ${fmtNum(externalCount)}` : "");
    tbody.innerHTML = htmlRows.join("");
  }

  async function openQuoteStockModal() {
    const modal = $("quoteStockModal");
    if (!modal) return;
    modal.classList.add("open");
    $("quoteStockMetaLine").textContent = "Đang kiểm tra dữ liệu tồn kho...";
    await ensureInventoryIndex(false);
    renderQuoteStockModal();
  }

  function showQuickToast(msg) {
    const el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.className = "toast show success";
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove("show"), 3000);
  }

  function bindQuoteStockEvents() {
    const btnOpen = $("btnCheckQuoteStock");
    if (btnOpen) {
      btnOpen.addEventListener("click", openQuoteStockModal);
    }

    const btnRefresh = $("btnRefreshQuoteStockRemote");
    if (btnRefresh) {
      btnRefresh.addEventListener("click", async () => {
        btnRefresh.disabled = true;
        $("quoteStockMetaLine").textContent = "Đang tải bản tồn mới nhất từ Google Sheet Tồn kho...";
        try {
          await ensureInventoryIndex(true);
          renderQuoteStockModal();
          showQuickToast("Đã cập nhật số liệu mới nhất từ Google Sheet Tồn kho");
        } catch (err) {
          $("quoteStockMetaLine").textContent = "Lỗi tải Sheet Tồn kho: " + err.message;
        } finally {
          btnRefresh.disabled = false;
        }
      });
    }

    const btnCopy = $("btnCopyQuoteStockExcel");
    if (btnCopy) {
      btnCopy.addEventListener("click", async () => {
        if (!lastEvalRows.length) return;
        const clean = (v) => String(v == null ? "" : v).replace(/[\t\r\n]+/g, " ").trim();
        const lines = [
          ["STT", "Mã Hàng", "Tên Hàng", "Danh Mục SX 2026", "SL Báo Giá", "HN Tồn Thực", "HN Tồn Ảo", "NM Tồn Thực", "NM Tồn Ảo", "Chi Tiết Kho NM", "Đáp Ứng"].join("\t")
        ];
        lastEvalRows.forEach((r) => {
          lines.push(
            [
              r.stt,
              clean(r.msp),
              clean(r.ten),
              clean(r.dmsx),
              r.qty,
              r.hnTT,
              r.hnTA,
              r.nmTT,
              r.nmTA,
              clean(r.nmDetail),
              clean(r.status)
            ].join("\t")
          );
        });
        const tsv = lines.join("\r\n");
        try {
          await navigator.clipboard.writeText(tsv);
        } catch {
          const ta = document.createElement("textarea");
          ta.value = tsv;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
        }
        showQuickToast(`Đã copy ${lastEvalRows.length} dòng kiểm tồn báo giá để dán vào Excel`);
      });
    }
  }

  document.addEventListener("DOMContentLoaded", bindQuoteStockEvents);
})();
