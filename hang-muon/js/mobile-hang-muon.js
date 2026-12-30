(function () {
  "use strict";

  const cfg = window.LOAN_CONFIG;
  const matcher = window.LoanCatalogMatcher;
  const sync = window.SheetsSync;
  const importer = window.LoanPhotoImporter;
  const printTpl = window.LoanPrintTemplate;

  try {
    sessionStorage.removeItem("ml_prefer_desktop");
  } catch {
    // ignore
  }

  const FALLBACK_SVG_LIGHT =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="none"><circle cx="24" cy="24" r="24" fill="#ECECEF"/><path d="M15 21h18v3.5a9 9 0 0 1-18 0V21Z" stroke="#66656B" stroke-width="1.9"/><path d="M33 22h2a2.2 2.2 0 0 1 0 4.4H32.6" stroke="#66656B" stroke-width="1.9"/><path d="M17 32.5h14" stroke="#66656B" stroke-width="1.9" stroke-linecap="round"/></svg>'
    );

  const state = {
    activeTab: "slips",
    statusFilter: "all",
    loans: [],
    draft: null,
    activeLoanId: null,
    returnDraftItems: [],
    returnPhotos: []
  };

  const $ = (id) => document.getElementById(id);

  function getFallbackThumb() {
    return FALLBACK_SVG_LIGHT;
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function foldVi(str) {
    return matcher && matcher.foldVi
      ? matcher.foldVi(str)
      : String(str || "")
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/đ/g, "d")
          .replace(/Đ/g, "D")
          .toLowerCase();
  }

  function isoToday() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function fmtNum(n) {
    return Math.round(Number(n) || 0).toLocaleString("en-US");
  }

  function fmtDmy(iso) {
    return printTpl && printTpl.fmtDmy ? printTpl.fmtDmy(iso) : String(iso || "");
  }

  function resolveLoanNote(loan) {
    if (!loan) return "";
    const topNote = String(loan.ghiChu || "").trim();
    if (topNote) return topNote;
    const itemNotes = [];
    for (const it of loan.items || []) {
      const n = String((it && it.ghiChu) || "").trim();
      if (n && !itemNotes.includes(n)) itemNotes.push(n);
    }
    return itemNotes.join(" · ");
  }

  function resolveItemSpecs(it) {
    if (!it) return { msp: "", bo: "", hoaVan: "" };
    const msp = String(it.msp || "").trim();
    const cat = msp && matcher && typeof matcher.getByMsp === "function" ? matcher.getByMsp(msp) : null;
    const bo = String(it.bo || (cat && cat.bo) || "").trim();
    const hoaVan = String(it.hoaVan || (cat && cat.hoaVan) || "").trim();
    return { msp, bo, hoaVan };
  }

  function renderFullSpecsLineHtml(it, parentNote) {
    const { msp, bo, hoaVan } = resolveItemSpecs(it);
    const parts = [];
    if (msp) parts.push(`<span class="tabular">${esc(msp)}</span>`);
    parts.push(`Bộ: <span class="loan-attr-val">${esc(bo || "—")}</span>`);
    parts.push(`Hoa văn: <span class="loan-attr-val">${esc(hoaVan || "—")}</span>`);
    const rowNote = String((it && it.ghiChu) || "").trim();
    if (rowNote && rowNote !== String(parentNote || "").trim()) {
      parts.push(`GC mượn: <span class="loan-attr-val">${esc(rowNote)}</span>`);
    }
    const rowRetNote = String((it && it.ghiChuTra) || "").trim();
    if (rowRetNote) {
      parts.push(`GC trả: <span class="loan-attr-val" style="color:var(--status-positive);">${esc(rowRetNote)}</span>`);
    }
    return parts.join(" · ");
  }

  function showToast(msg) {
    const el = $("mToast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function applyStyle() {
    document.documentElement.setAttribute("data-style", "champagne-light");
  }

  function createEmptyLoan(seed = {}) {
    const today = isoToday();
    const ngayMuon = seed.ngayMuon || today;
    const due = seed.ngayDuKienTra || (importer ? importer.addDaysIso(ngayMuon, cfg.DEFAULT_LOAN_DAYS || 15) : today);
    const parts = ngayMuon.split("-");
    const defaultSo = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : today;
    const defaultBorrower = (localStorage.getItem(cfg.STORAGE_KEYS.BORROWER_PREF) || "").trim() || "";

    return {
      id: seed.id || "",
      soPhieu: seed.soPhieu != null ? seed.soPhieu : defaultSo,
      pbYeuCau: seed.pbYeuCau || cfg.DEFAULT_DEPARTMENT || "KINH DOANH HÀ NỘI",
      ngayMuon,
      ngayDuKienTra: due,
      ngayTraThucTe: seed.ngayTraThucTe || "",
      mucDichMuon: seed.mucDichMuon || "Mượn mẫu",
      nguoiYeuCau: seed.nguoiYeuCau != null ? seed.nguoiYeuCau : defaultBorrower,
      nguoiNhan: seed.nguoiNhan != null ? seed.nguoiNhan : seed.nguoiYeuCau || defaultBorrower,
      ghiChu: seed.ghiChu || "",
      ghiChuTra: seed.ghiChuTra || "",
      sourceType: seed.sourceType || "manual",
      photoThumb: seed.photoThumb || "",
      returnPhotos: Array.isArray(seed.returnPhotos) ? seed.returnPhotos.slice() : [],
      items: Array.isArray(seed.items) ? seed.items.map((x) => Object.assign({}, x)) : []
    };
  }

  function evaluateLoan(loan) {
    const items = Array.isArray(loan.items) ? loan.items : [];
    let totalLoan = 0;
    let totalReturned = 0;
    items.forEach((it) => {
      const sl = Math.max(0, Number(it.sl) || 0);
      const tra = Math.max(0, Math.min(sl, Number(it.slDaTra) || 0));
      totalLoan += sl;
      totalReturned += tra;
    });
    const remaining = Math.max(0, totalLoan - totalReturned);
    let statusKey = "dang_muon";
    if ((totalLoan > 0 && remaining === 0) || loan.status === "da_tra") {
      statusKey = "da_tra";
    } else if (totalReturned > 0 && remaining > 0) {
      statusKey = "tra_mot_phan";
    }
    let isOverdue = false;
    let overdueDays = 0;
    const due = String(loan.ngayDuKienTra || "").trim();
    if (statusKey !== "da_tra" && /^\d{4}-\d{2}-\d{2}$/.test(due)) {
      const diff = Math.round((Date.parse(due + "T00:00:00Z") - Date.parse(isoToday() + "T00:00:00Z")) / 86400000);
      if (diff < 0) {
        isOverdue = true;
        overdueDays = Math.abs(diff);
      }
    }
    return { totalLoan, totalReturned, remaining, statusKey, isOverdue, overdueDays };
  }

  /* ------------------------------------------------------------------------
     RENDER CHAMPAGNE TRACE FOR ACTIVE LOANS
     ------------------------------------------------------------------------ */
  function renderLoanTraceSvg(openLoans) {
    const stage = $("ctLoanTraceStage");
    if (!stage) return;
    if (!openLoans.length) {
      stage.innerHTML = `
        <svg class="ct-trace-svg" viewBox="0 0 370 108">
          <line x1="0" y1="84" x2="370" y2="84" stroke="rgba(0,0,0,0.14)" stroke-width="1" stroke-dasharray="4 4"/>
          <text x="185" y="50" text-anchor="middle" fill="#8A8990" font-size="12.5">Không có phiếu mượn nào đang mở</text>
        </svg>`;
      stage.style.height = "108px";
      return;
    }

    stage.style.height = "144px";
    const sample = openLoans.slice(0, 6);
    const cumulative = [0];
    let sum = 0;
    for (const entry of sample) {
      sum += entry.ev.remaining;
      cumulative.push(sum);
    }

    const maxVal = Math.max(1, sum);
    const w = 370;
    const h = 142;
    const padL = 6;
    const padR = 14;
    const topY = 18;
    const botY = 118;
    const spanX = w - padL - padR;
    const spanY = botY - topY;

    const pts = cumulative.map((v, idx) => ({
      x: Number((padL + (idx / Math.max(1, cumulative.length - 1)) * spanX).toFixed(1)),
      y: Number((botY - (v / maxVal) * spanY).toFixed(1))
    }));

    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 1];
      const p1 = pts[i];
      const midX = ((p0.x + p1.x) / 2).toFixed(1);
      d += ` C ${midX} ${p0.y}, ${midX} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    const last = pts[pts.length - 1];
    const areaD = `${d} L ${last.x} ${botY} L ${pts[0].x} ${botY} Z`;

    stage.innerHTML = `
      <svg class="ct-trace-svg" viewBox="0 0 ${w} ${h}">
        <defs>
          <linearGradient id="loanHaze" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#1d4ed8" stop-opacity="0.16"/>
            <stop offset="100%" stop-color="#1d4ed8" stop-opacity="0"/>
          </linearGradient>
          <filter id="loanGlow" x="-10%" y="-20%" width="125%" height="150%">
            <feGaussianBlur stdDeviation="3.5"/>
          </filter>
        </defs>
        <line x1="0" y1="${topY}" x2="${w}" y2="${topY}" stroke="rgba(15,23,42,0.06)" stroke-width="1"/>
        <text x="2" y="${topY - 4}" fill="#64748b" font-size="10.5">${fmtNum(maxVal)} SP</text>
        <line x1="0" y1="${botY}" x2="${w}" y2="${botY}" stroke="rgba(15,23,42,0.08)" stroke-width="1"/>
        <path d="${areaD}" fill="url(#loanHaze)"/>
        <path d="${d}" fill="none" stroke="#1d4ed8" stroke-opacity="0.25" stroke-width="3" filter="url(#loanGlow)"/>
        <path d="${d}" fill="none" stroke="#132d59" stroke-width="1.8" stroke-linecap="round"/>
        <circle cx="${last.x}" cy="${last.y}" r="8.5" fill="#1d4ed8" fill-opacity="0.18"/>
        <circle cx="${last.x}" cy="${last.y}" r="4.5" fill="#132d59" stroke="#f5f7fb" stroke-width="2"/>
      </svg>`;
  }

  function renderSlipsView() {
    const evaluated = state.loans.map((l) => ({ loan: l, ev: evaluateLoan(l) }));
    let openSlips = 0;
    let overdueSlips = 0;
    let returnedSlips = 0;
    let openQty = 0;
    const openEntries = [];

    for (const entry of evaluated) {
      if (entry.ev.statusKey === "da_tra") {
        returnedSlips++;
      } else {
        openSlips++;
        openQty += entry.ev.remaining;
        openEntries.push(entry);
        if (entry.ev.isOverdue) overdueSlips++;
      }
    }

    const tabTitles = {
      slips: "Quản lý hàng mượn",
      create: state.draft && state.draft.id ? "Sửa phiếu · Hàng mượn" : "Tạo phiếu · Hàng mượn",
      scan: "Quét ảnh phiếu · Hàng mượn",
      skus: "Theo mã SP · Hàng mượn"
    };
    $("loanHeaderTitle").textContent = tabTitles[state.activeTab] || "Quản lý hàng mượn";
    $("loanSubMeta").textContent = `${fmtNum(state.loans.length)} phiếu · ${fmtNum(openQty)} SP chưa trả`;

    $("ctOpenQtyFigure").textContent = fmtNum(openQty);
    $("ctOpenSlipsCapsule").textContent = `${fmtNum(openSlips)} phiếu mở`;
    $("ctReturnedLabel").textContent = `Đã trả ${fmtNum(returnedSlips)} phiếu`;
    const overBox = $("ctOverdueBox");
    overBox.textContent = `${overdueSlips} quá hạn`;
    overBox.style.background = overdueSlips > 0 ? "var(--status-warn-bg)" : "var(--status-positive-bg)";
    overBox.style.color = overdueSlips > 0 ? "var(--status-warn)" : "var(--status-positive)";

    $("ctTileOpen").textContent = fmtNum(openSlips);
    $("ctTileOverdue").textContent = fmtNum(overdueSlips);
    $("ctTileReturned").textContent = fmtNum(returnedSlips);

    const totalCount = Math.max(1, state.loans.length);
    $("ctMeterLoanOpen").style.width = `${Math.round((openSlips / totalCount) * 100)}%`;
    $("ctMeterLoanOver").style.width = `${Math.round((overdueSlips / totalCount) * 100)}%`;
    $("ctMeterLoanRet").style.width = `${Math.round((returnedSlips / totalCount) * 100)}%`;

    renderLoanTraceSvg(openEntries);

    // Filtered Slips Panel
    const qFold = foldVi($("mLoanSearch").value || "").trim();
    const filtered = evaluated.filter(({ loan, ev }) => {
      if (state.statusFilter === "open" && ev.statusKey === "da_tra") return false;
      if (state.statusFilter === "overdue" && !ev.isOverdue) return false;
      if (state.statusFilter === "returned" && ev.statusKey !== "da_tra") return false;
      if (!qFold) return true;
      const itemText = (loan.items || [])
        .map((it) => {
          const sp = resolveItemSpecs(it);
          return `${sp.msp} ${it.ten || ""} ${sp.bo} ${sp.hoaVan} ${it.ghiChu || ""} ${it.ghiChuTra || ""}`;
        })
        .join(" ");
      const blob = foldVi(`${loan.soPhieu} ${fmtDmy(loan.ngayMuon)} ${loan.nguoiYeuCau} ${loan.nguoiNhan} ${loan.ghiChu} ${loan.ghiChuTra || ""} ${itemText}`);
      return blob.includes(qFold);
    });

    const panel = $("loanSlipsPanel");
    if (!filtered.length) {
      panel.innerHTML = `<div class="empty-block">Chưa có phiếu mượn khớp bộ lọc. Chạm dấu <strong>+</strong> góc phải hoặc <strong>Quét ảnh</strong> để tạo phiếu.</div>`;
      return;
    }

    panel.innerHTML = filtered
      .map(({ loan, ev }) => {
        let badgeCls = "status-tag-ok";
        let badgeTxt = "Đã trả đủ";
        if (ev.statusKey !== "da_tra") {
          if (ev.isOverdue) {
            badgeCls = "status-tag-warn";
            badgeTxt = `Quá hạn ${ev.overdueDays}d`;
          } else {
            badgeCls = "status-tag-ok";
            badgeTxt = `Còn ${ev.remaining} SP`;
          }
        }

        const noteText = resolveLoanNote(loan);
        const noteHtml = noteText
          ? `<div class="loan-note-title">${esc(noteText)}</div>`
          : `<div class="loan-note-title is-empty">Chưa có ghi chú</div>`;

        const muonDmy = fmtDmy(loan.ngayMuon) || "--";
        const hanDmy = fmtDmy(loan.ngayDuKienTra) || "--";
        const soPhieuClean = String(loan.soPhieu || "").trim();
        const datePartsHtml = [
          `Mượn: <strong class="loan-date-strong tabular">${esc(muonDmy)}</strong>`,
          `Hạn: <span class="tabular">${esc(hanDmy)}</span>`
        ];
        if (soPhieuClean && soPhieuClean !== muonDmy) {
          datePartsHtml.push(`Phiếu: <span class="tabular">${esc(soPhieuClean)}</span>`);
        }
        if (loan.ngayTraThucTe) {
          datePartsHtml.push(`Trả: <span class="tabular" style="color:var(--status-positive); font-weight:500;">${esc(fmtDmy(loan.ngayTraThucTe))}</span>`);
        }

        const items = Array.isArray(loan.items) ? loan.items : [];
        const itemsListHtml = items.length
          ? `<div class="loan-items-list">${items
              .map((it) => {
                const sl = Math.max(0, Number(it.sl) || 0);
                const tra = Math.max(0, Math.min(sl, Number(it.slDaTra) || 0));
                let retSubHtml = "";
                if (sl > 0 && tra >= sl) {
                  retSubHtml = `<span class="loan-line-ret">✓ Đã trả</span>`;
                } else if (tra > 0) {
                  retSubHtml = `<span class="loan-line-ret">Trả ${fmtNum(tra)}/${fmtNum(sl)}</span>`;
                }
                return `
                  <div class="loan-line-item">
                    <div class="loan-line-main">
                      <div class="loan-line-name">${esc(it.ten || it.msp || "Sản phẩm")}</div>
                      <div class="loan-line-attrs">${renderFullSpecsLineHtml(it, noteText)}</div>
                    </div>
                    <div class="loan-line-qty tabular">
                      ×${fmtNum(sl)}${retSubHtml}
                    </div>
                  </div>`;
              })
              .join("")}</div>`
          : `<div class="loan-items-list"><div class="loan-line-attrs">Chưa có sản phẩm trong phiếu</div></div>`;

        const retNoteClean = String(loan.ghiChuTra || "").trim();
        const retNoteHtml = retNoteClean
          ? `<div class="loan-return-note"><strong>Ghi chú trả:</strong> ${esc(retNoteClean)}</div>`
          : "";

        return `
          <div class="item-row" data-open-loan="${esc(loan.id)}" style="cursor:pointer;">
            <div class="loan-slip-head">
              <div style="flex:1; min-width:0;">
                ${noteHtml}
                <div class="loan-slip-dates">${datePartsHtml.join(" · ")}</div>
              </div>
              <div class="row-right tabular">
                <span class="${badgeCls}">${badgeTxt}</span>
                <div class="row-sub" style="margin-top:4px;">Trả ${fmtNum(ev.totalReturned)}/${fmtNum(ev.totalLoan)}</div>
              </div>
            </div>
            ${itemsListHtml}
            ${retNoteHtml}
          </div>`;
      })
      .join("");
  }

  function renderDraftSlipForm() {
    const d = state.draft;
    if (!d) return;
    $("createSlipHeading").textContent = d.id ? `Sửa phiếu ${d.soPhieu}` : "Tạo phiếu mượn mới";
    if (document.activeElement !== $("fLoanSoPhieu")) $("fLoanSoPhieu").value = d.soPhieu || "";
    if (document.activeElement !== $("fLoanNguoiMuon")) $("fLoanNguoiMuon").value = d.nguoiYeuCau || "";
    if (document.activeElement !== $("fLoanNguoiNhan")) $("fLoanNguoiNhan").value = d.nguoiNhan || "";
    if (document.activeElement !== $("fLoanPb")) $("fLoanPb").value = d.pbYeuCau || "";
    if (document.activeElement !== $("fLoanNgayMuon")) $("fLoanNgayMuon").value = d.ngayMuon || "";
    if (document.activeElement !== $("fLoanHanTra")) $("fLoanHanTra").value = d.ngayDuKienTra || "";
    if (document.activeElement !== $("fLoanMucDich")) $("fLoanMucDich").value = d.mucDichMuon || "";
    if (document.activeElement !== $("fLoanGhiChu")) $("fLoanGhiChu").value = d.ghiChu || "";

    const panel = $("draftSlipItemsPanel");
    if (!d.items.length) {
      panel.innerHTML = `<div class="empty-block">Phiếu chưa có sản phẩm. Gõ tìm ở ô phía trên, dán mã hoặc thêm SP ngoài Minh Long.</div>`;
      return;
    }

    const fallbackThumb = getFallbackThumb();
    panel.innerHTML = d.items
      .map((it, idx) => {
        const imgUrl = it.msp ? cfg.IMAGE_URL_TEMPLATE.replace("{MSP}", encodeURIComponent(it.msp)) : fallbackThumb;
        return `
          <div class="item-row">
            <div class="item-row-top">
              <img class="prod-thumb" src="${esc(imgUrl)}" alt="" loading="lazy" onerror="this.onerror=null;this.src='${fallbackThumb}';">
              <div class="row-main">
                <div class="row-name" style="display:block; -webkit-line-clamp:unset;">${esc(it.ten || it.msp || "Sản phẩm mượn")}</div>
                <div class="loan-line-attrs">${renderFullSpecsLineHtml(it, d.ghiChu)}</div>
              </div>
              <div class="qty-stepper tabular">
                <button type="button" class="qty-btn" data-draft-step="${idx}" data-delta="-1">−</button>
                <input type="number" min="1" step="1" inputmode="numeric" class="qty-val-input tabular" data-draft-qty="${idx}" value="${it.sl || 1}">
                <button type="button" class="qty-btn" data-draft-step="${idx}" data-delta="1">+</button>
              </div>
            </div>
          </div>`;
      })
      .join("");
  }

  function renderSkuSummaryView() {
    const skuMap = new Map();
    for (const loan of state.loans) {
      const ev = evaluateLoan(loan);
      if (ev.statusKey === "da_tra") continue;
      const holderLabel = resolveLoanNote(loan) || fmtDmy(loan.ngayMuon) || loan.soPhieu;
      for (const it of loan.items || []) {
        const rem = Math.max(0, (Number(it.sl) || 0) - (Number(it.slDaTra) || 0));
        if (rem <= 0) continue;
        const specs = resolveItemSpecs(it);
        const key = (specs.msp || it.ten || "KHAC").toUpperCase();
        const prev = skuMap.get(key) || {
          msp: specs.msp || "",
          ten: it.ten || specs.msp || "Sản phẩm",
          bo: specs.bo,
          hoaVan: specs.hoaVan,
          remaining: 0,
          holders: []
        };
        prev.remaining += rem;
        prev.holders.push(`${holderLabel} (×${rem})`);
        skuMap.set(key, prev);
      }
    }

    const list = Array.from(skuMap.values()).sort((a, b) => b.remaining - a.remaining);
    const panel = $("loanSkuSummaryPanel");
    if (!list.length) {
      panel.innerHTML = `<div class="empty-block">Hiện không có mã sản phẩm nào đang mượn chưa trả.</div>`;
      return;
    }

    panel.innerHTML = list
      .map(
        (s) => `
        <div class="item-row">
          <div class="item-row-top" style="align-items:flex-start;">
            <div class="row-main">
              <div class="row-name" style="display:block; -webkit-line-clamp:unset;">${esc(s.ten)}</div>
              <div class="loan-line-attrs">${renderFullSpecsLineHtml(s, "")}</div>
              <div class="loan-line-attrs" style="margin-top:4px; color:var(--ink-primary);">Phiếu giữ: ${esc(s.holders.join(" · "))}</div>
            </div>
            <span class="status-tag-warn tabular">${fmtNum(s.remaining)} SP</span>
          </div>
        </div>`
      )
      .join("");
  }

  function renderAll() {
    renderSlipsView();
    renderDraftSlipForm();
    renderSkuSummaryView();
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll(".m-view").forEach((v) => v.classList.toggle("active", v.id === `view-${tab}`));
    document.querySelectorAll(".m-tab-btn").forEach((b) => b.classList.toggle("active", b.getAttribute("data-nav") === tab));
    renderSlipsView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openLoanReturnSheet(loanId) {
    const loan = state.loans.find((x) => x.id === loanId);
    if (!loan) return;
    state.activeLoanId = loanId;
    state.returnDraftItems = (loan.items || []).map((it) => Object.assign({}, it, { slDaTra: Number(it.slDaTra) || 0 }));
    state.returnPhotos = Array.isArray(loan.returnPhotos) ? loan.returnPhotos.slice() : [];

    const noteTitle = resolveLoanNote(loan) || `Phiếu ${loan.soPhieu}`;
    $("loanReturnTitle").textContent = noteTitle;
    $("loanReturnMeta").innerHTML = `Mượn: <strong class="loan-date-strong">${esc(fmtDmy(loan.ngayMuon))}</strong> · Hạn trả: ${esc(fmtDmy(loan.ngayDuKienTra))} · ${esc(loan.mucDichMuon || "Mượn mẫu")}${loan.nguoiYeuCau ? " · YC: " + esc(loan.nguoiYeuCau) : ""}`;
    $("mSlipNoteInRet").value = loan.ghiChu || "";
    $("mRetDate").value = loan.ngayTraThucTe || isoToday();
    $("mRetNote").value = loan.ghiChuTra || "";

    renderReturnSheetItems();
    renderReturnPhotosStrip();
    $("loanReturnBackdrop").classList.add("open");
  }

  function renderReturnSheetItems() {
    const activeLoan = state.loans.find((x) => x.id === state.activeLoanId);
    const parentNote = resolveLoanNote(activeLoan);
    $("loanReturnItemsPanel").innerHTML = state.returnDraftItems
      .map(
        (it, idx) => `
        <div class="item-row">
          <div class="item-row-top" style="align-items:flex-start;">
            <div class="row-main">
              <div class="row-name" style="display:block; -webkit-line-clamp:unset;">${esc(it.ten || it.msp)}</div>
              <div class="loan-line-attrs">${renderFullSpecsLineHtml(it, parentNote)}</div>
              <div class="loan-line-attrs tabular" style="margin-top:3px;">SL mượn: <strong class="loan-date-strong">${it.sl}</strong></div>
            </div>
            <div class="qty-stepper tabular">
              <button type="button" class="qty-btn" data-ret-step="${idx}" data-delta="-1">−</button>
              <input type="number" min="0" max="${it.sl}" step="1" inputmode="numeric" class="qty-val-input tabular" data-ret-qty="${idx}" value="${it.slDaTra}">
              <button type="button" class="qty-btn" data-ret-step="${idx}" data-delta="1">+</button>
            </div>
          </div>
        </div>`
      )
      .join("");
  }

  function renderReturnPhotosStrip() {
    $("mRetPhotoCount").textContent = state.returnPhotos.length;
    $("mRetPhotoStrip").innerHTML = state.returnPhotos
      .map(
        (uri, idx) =>
          `<img src="${uri}" alt="Ảnh trả ${idx + 1}" data-del-ret-photo="${idx}" title="Chạm để xóa ảnh" style="width:42px;height:42px;border-radius:8px;object-fit:cover;cursor:pointer;">`
      )
      .join("");
  }

  async function handlePhotoScanFile(file) {
    if (!file || !importer) return;
    $("mScanStatusBox").style.display = "block";
    $("mScanStatusText").textContent = "Đang xử lý ảnh và nhận diện chữ...";
    try {
      const assets = await importer.preparePhotoAssets(file);
      $("mScanPreviewImg").src = assets.previewDataUrl;
      const res = await importer.extractLoanFromAssets(assets, {
        onProgress: (st, pct) => {
          $("mScanStatusText").textContent = `Đang đọc OCR (${Math.round((pct || 0) * 100)}%)...`;
        }
      });
      const p = res.parsed || {};
      const matchedItems = (p.items || []).map((rawIt) => {
        const m = matcher.matchExtractedItem(rawIt);
        const prod = m && m.product;
        return {
          msp: (prod && prod.msp) || rawIt.mspRaw || "",
          ten: (prod && prod.ten) || rawIt.tenRaw || "Sản phẩm",
          bo: (prod && prod.bo) || rawIt.boRaw || "",
          hoaVan: (prod && prod.hoaVan) || rawIt.hoaVanRaw || "",
          cl: (prod && prod.cl) || "L1",
          sl: Math.max(1, Number(rawIt.sl) || 1),
          slDaTra: 0
        };
      });

      state.draft = createEmptyLoan({
        soPhieu: p.soPhieu || undefined,
        pbYeuCau: p.pbYeuCau || undefined,
        ngayMuon: p.ngayMuon || isoToday(),
        ngayDuKienTra: p.ngayDuKienTra || undefined,
        mucDichMuon: p.mucDichMuon || "Mượn mẫu",
        nguoiYeuCau: p.nguoiYeuCau || "",
        nguoiNhan: p.nguoiNhan || p.nguoiYeuCau || "",
        sourceType: "photo",
        photoThumb: assets.thumbDataUrl || "",
        items: matchedItems
      });

      $("mScanStatusText").textContent = `Đã đọc ${matchedItems.length} dòng bằng ${res.engineLabel}. Đang chuyển sang khung kiểm tra...`;
      renderDraftSlipForm();
      setTimeout(() => switchTab("create"), 500);
    } catch (err) {
      $("mScanStatusText").textContent = "Lỗi đọc ảnh: " + (err.message || err);
    }
  }

  async function pullLoansFromCloud() {
    showToast("Đang tải danh sách phiếu mượn...");
    const res = await sync.pullLoans();
    if (res.source === "unauthorized") {
      sync.adminLogout();
      updateAuthGateUI(false);
      showToast("Phiên Admin hết hạn, vui lòng đăng nhập lại");
      return;
    }
    state.loans = Array.isArray(res.loans) ? res.loans : [];
    renderAll();
  }

  function updateAuthGateUI(authorized) {
    $("mAdminGate").style.display = authorized ? "none" : "block";
    $("mLoanWorkspace").style.display = authorized ? "block" : "none";
    const qrcMob = $("btnMNavQrcSales");
    if (qrcMob) qrcMob.style.display = authorized ? "" : "none";
  }

  function bindEvents() {
    document.querySelectorAll("[data-set-style]").forEach((btn) => {
      btn.addEventListener("click", () => applyStyle(btn.getAttribute("data-set-style"), true));
    });

    $("mAdminLoginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const pwd = $("mAdminPassword").value;
      const btn = $("btnMAdminSubmit");
      btn.disabled = true;
      try {
        await sync.adminLogin(pwd);
        $("mAdminPassword").value = "";
        updateAuthGateUI(true);
        await pullLoansFromCloud();
        showToast("Đã mở khóa Quản lý Hàng mượn");
      } catch (err) {
        showToast(err.message || "Mật khẩu không đúng");
      } finally {
        btn.disabled = false;
      }
    });

    $("btnMobileAdminLogout").addEventListener("click", () => {
      sync.adminLogout();
      updateAuthGateUI(false);
      showToast("Đã thoát chế độ Admin");
    });

    document.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.getAttribute("data-nav")));
    });

    $("btnLoanCameraQuick").addEventListener("click", () => switchTab("scan"));
    $("btnLoanNewSlip").addEventListener("click", () => {
      state.draft = createEmptyLoan();
      renderDraftSlipForm();
      switchTab("create");
    });
    $("btnResetDraftSlip").addEventListener("click", () => {
      state.draft = createEmptyLoan();
      renderDraftSlipForm();
      showToast("Đã làm mới form tạo phiếu");
    });

    $("mLoanSearch").addEventListener("input", renderSlipsView);
    $("btnLoanRefresh").addEventListener("click", pullLoansFromCloud);

    document.querySelectorAll("[data-loan-filter]").forEach((chip) => {
      chip.addEventListener("click", () => {
        state.statusFilter = chip.getAttribute("data-loan-filter") || "all";
        document.querySelectorAll("[data-loan-filter]").forEach((c) => c.classList.toggle("active", c === chip));
        renderSlipsView();
      });
    });

    // Draft form bindings
    const draftFields = [
      ["fLoanSoPhieu", "soPhieu"],
      ["fLoanNguoiMuon", "nguoiYeuCau"],
      ["fLoanNguoiNhan", "nguoiNhan"],
      ["fLoanPb", "pbYeuCau"],
      ["fLoanNgayMuon", "ngayMuon"],
      ["fLoanHanTra", "ngayDuKienTra"],
      ["fLoanMucDich", "mucDichMuon"],
      ["fLoanGhiChu", "ghiChu"]
    ];
    draftFields.forEach(([id, key]) => {
      $(id).addEventListener("input", (e) => {
        if (state.draft) state.draft[key] = e.target.value;
      });
    });

    // Product search autocomplete in Create Slip
    $("fLoanProdSearch").addEventListener("input", (e) => {
      const q = (e.target.value || "").trim();
      const box = $("loanProdSuggestPanel");
      if (!q) {
        box.style.display = "none";
        return;
      }
      const matches = matcher.searchProducts(q, 8);
      if (!matches.length) {
        box.style.display = "none";
        return;
      }
      box.style.display = "block";
      box.innerHTML = matches
        .map(
          (p) => `
          <div class="item-row" data-pick-loan-msp="${esc(p.msp)}" style="cursor:pointer;">
            <div class="item-row-top">
              <div class="row-main">
                <div class="row-name" style="display:block; -webkit-line-clamp:unset;">${esc(p.ten)}</div>
                <div class="loan-line-attrs">${renderFullSpecsLineHtml(p, "")}</div>
              </div>
              <span class="catalog-add-btn">+ Thêm</span>
            </div>
          </div>`
        )
        .join("");
    });

    $("btnLoanBulkOpen").addEventListener("click", () => $("loanBulkBackdrop").classList.add("open"));
    $("btnLoanAddCustomItem").addEventListener("click", () => {
      $("mLoanExtTen").value = "";
      $("mLoanExtMsp").value = "";
      $("mLoanExtBo").value = "";
      $("mLoanExtHv").value = "";
      $("mLoanExtSl").value = 1;
      $("loanCustomItemBackdrop").classList.add("open");
    });

    $("btnConfirmLoanCustomItem").addEventListener("click", () => {
      const ten = ($("mLoanExtTen").value || "").trim();
      if (!ten) {
        showToast("Vui lòng nhập tên sản phẩm");
        return;
      }
      state.draft.items.push({
        msp: ($("mLoanExtMsp").value || "").trim(),
        ten,
        bo: ($("mLoanExtBo").value || "").trim(),
        hoaVan: ($("mLoanExtHv").value || "").trim(),
        cl: "L1",
        sl: Math.max(1, Number($("mLoanExtSl").value) || 1),
        slDaTra: 0
      });
      $("loanCustomItemBackdrop").classList.remove("open");
      renderDraftSlipForm();
    });

    $("btnApplyLoanBulk").addEventListener("click", () => {
      const raw = ($("mLoanBulkInput").value || "").trim();
      if (!raw) return;
      let added = 0;
      for (const line of raw.split(/\r?\n/)) {
        const parts = line.trim().split(/[\s,;\t]+/).filter(Boolean);
        if (!parts.length) continue;
        const prod = matcher.getByMsp(parts[0]);
        const sl = parts.length > 1 ? Math.max(1, Number(parts[1]) || 1) : 1;
        if (prod) {
          state.draft.items.push({
            msp: prod.msp,
            ten: prod.ten,
            bo: prod.bo,
            hoaVan: prod.hoaVan,
            cl: prod.cl || "L1",
            sl,
            slDaTra: 0
          });
          added++;
        }
      }
      $("mLoanBulkInput").value = "";
      $("loanBulkBackdrop").classList.remove("open");
      renderDraftSlipForm();
      showToast(added ? `Đã thêm ${added} mã vào phiếu` : "Không tìm thấy mã hợp lệ");
    });

    // Save slip
    $("btnSaveLoanSlip").addEventListener("click", async () => {
      const d = state.draft;
      if (!d.nguoiYeuCau.trim()) {
        showToast("Vui lòng nhập tên người yêu cầu mượn");
        $("fLoanNguoiMuon").focus();
        return;
      }
      if (!d.items.length) {
        showToast("Vui lòng thêm ít nhất 1 sản phẩm mượn");
        return;
      }
      if (!d.nguoiNhan.trim()) d.nguoiNhan = d.nguoiYeuCau.trim();
      if (!d.id) d.id = "loan_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);

      const nextLoans = state.loans.slice();
      const exIdx = nextLoans.findIndex((x) => x.id === d.id);
      if (exIdx >= 0) nextLoans[exIdx] = d;
      else nextLoans.unshift(d);

      const btn = $("btnSaveLoanSlip");
      btn.disabled = true;
      showToast("Đang lưu phiếu mượn...");
      try {
        const res = await sync.saveLoanRemote(d, nextLoans);
        const saved = res.loan || d;
        if (exIdx >= 0) nextLoans[exIdx] = saved;
        else nextLoans[0] = saved;
        state.loans = nextLoans;
        state.draft = createEmptyLoan();
        renderAll();
        switchTab("slips");
        showToast(res.syncedRemote ? "Đã lưu phiếu lên Google Sheets" : "Đã lưu phiếu trên máy");
      } catch (err) {
        showToast("Lỗi lưu phiếu: " + (err.message || err));
      } finally {
        btn.disabled = false;
      }
    });

    // Camera / Gallery Scan
    $("btnTakeLoanPhoto").addEventListener("click", () => $("mLoanCameraInput").click());
    $("btnPickLoanPhoto").addEventListener("click", () => $("mLoanGalleryInput").click());
    $("mLoanCameraInput").addEventListener("change", (e) => {
      handlePhotoScanFile(e.target.files && e.target.files[0]);
      e.target.value = "";
    });
    $("mLoanGalleryInput").addEventListener("change", (e) => {
      handlePhotoScanFile(e.target.files && e.target.files[0]);
      e.target.value = "";
    });

    // Return proof photo
    $("btnPickRetProof").addEventListener("click", () => {
      if (state.returnPhotos.length >= 3) {
        showToast("Tối đa 3 ảnh bằng chứng trả hàng");
        return;
      }
      $("mRetProofInput").click();
    });
    $("mRetProofInput").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file || !importer) return;
      try {
        const compressed = await importer.compressProofPhoto(file);
        state.returnPhotos.push(compressed);
        renderReturnPhotosStrip();
      } catch {
        showToast("Không nén được ảnh trả hàng");
      } finally {
        e.target.value = "";
      }
    });

    // Return Sheet actions
    $("btnLoanFillAllReturn").addEventListener("click", () => {
      state.returnDraftItems.forEach((it) => {
        it.slDaTra = it.sl;
      });
      renderReturnSheetItems();
    });

    $("btnLoanEditSlip").addEventListener("click", () => {
      const loan = state.loans.find((x) => x.id === state.activeLoanId);
      if (!loan) return;
      state.draft = createEmptyLoan(JSON.parse(JSON.stringify(loan)));
      $("loanReturnBackdrop").classList.remove("open");
      renderDraftSlipForm();
      switchTab("create");
    });

    $("btnLoanPrintSlip").addEventListener("click", () => {
      const loan = state.loans.find((x) => x.id === state.activeLoanId);
      if (!loan || !printTpl) return;
      const html = printTpl.buildPrintHtml(loan, "./assets/minhlong-logo.jpg");
      const win = window.open("", "_blank");
      if (!win) {
        showToast("Hãy cho phép mở tab mới để in phiếu");
        return;
      }
      win.document.open();
      win.document.write(html);
      win.document.close();
    });

    $("btnLoanDeleteSlip").addEventListener("click", async () => {
      const loan = state.loans.find((x) => x.id === state.activeLoanId);
      if (!loan) return;
      if (!confirm(`Xóa phiếu mượn ${loan.soPhieu} của ${loan.nguoiYeuCau}?`)) return;
      const next = state.loans.filter((x) => x.id !== loan.id);
      try {
        await sync.deleteLoanRemote(loan.id, next);
        state.loans = next;
        $("loanReturnBackdrop").classList.remove("open");
        renderAll();
        showToast("Đã xóa phiếu mượn");
      } catch (err) {
        showToast("Lỗi xóa: " + (err.message || err));
      }
    });

    $("btnConfirmLoanReturn").addEventListener("click", async () => {
      const loan = state.loans.find((x) => x.id === state.activeLoanId);
      if (!loan) return;
      const updated = JSON.parse(JSON.stringify(loan));
      updated.items = state.returnDraftItems;
      updated.ghiChu = $("mSlipNoteInRet").value.trim();
      updated.ghiChuTra = $("mRetNote").value.trim();
      updated.returnPhotos = state.returnPhotos.slice();
      const ev = evaluateLoan(updated);
      updated.status = ev.statusKey;
      updated.ngayTraThucTe = ev.totalReturned > 0 ? ($("mRetDate").value || isoToday()) : "";

      const next = state.loans.map((x) => (x.id === updated.id ? updated : x));
      try {
        const res = await sync.saveLoanRemote(updated, next);
        state.loans = state.loans.map((x) => (x.id === updated.id ? res.loan || updated : x));
        $("loanReturnBackdrop").classList.remove("open");
        renderAll();
        showToast("Đã cập nhật trạng thái trả hàng");
      } catch (err) {
        showToast("Lỗi lưu trả hàng: " + (err.message || err));
      }
    });

    // Close sheets
    document.querySelectorAll("[data-close-sheet]").forEach((btn) => {
      btn.addEventListener("click", () => $(btn.getAttribute("data-close-sheet")).classList.remove("open"));
    });
    document.querySelectorAll(".m-sheet-backdrop").forEach((bd) => {
      bd.addEventListener("click", (e) => {
        if (e.target === bd) bd.classList.remove("open");
      });
    });

    // Inline inputs & delegated clicks
    document.addEventListener("change", (e) => {
      const dQty = e.target.closest("[data-draft-qty]");
      if (dQty && state.draft) {
        const idx = Number(dQty.getAttribute("data-draft-qty"));
        if (state.draft.items[idx]) {
          state.draft.items[idx].sl = Math.max(1, Math.round(Number(dQty.value) || 1));
          renderDraftSlipForm();
        }
        return;
      }
      const rQty = e.target.closest("[data-ret-qty]");
      if (rQty) {
        const idx = Number(rQty.getAttribute("data-ret-qty"));
        const it = state.returnDraftItems[idx];
        if (it) {
          it.slDaTra = Math.max(0, Math.min(it.sl, Math.round(Number(rQty.value) || 0)));
          renderReturnSheetItems();
        }
      }
    });

    document.addEventListener("click", (e) => {
      const openRow = e.target.closest("[data-open-loan]");
      if (openRow) {
        openLoanReturnSheet(openRow.getAttribute("data-open-loan"));
        return;
      }

      const pickProd = e.target.closest("[data-pick-loan-msp]");
      if (pickProd) {
        const prod = matcher.getByMsp(pickProd.getAttribute("data-pick-loan-msp"));
        if (prod && state.draft) {
          const ex = state.draft.items.find((x) => x.msp && x.msp.toUpperCase() === prod.msp.toUpperCase());
          if (ex) ex.sl = (Number(ex.sl) || 1) + 1;
          else {
            state.draft.items.push({
              msp: prod.msp,
              ten: prod.ten,
              bo: prod.bo,
              hoaVan: prod.hoaVan,
              cl: prod.cl || "L1",
              sl: 1,
              slDaTra: 0
            });
          }
          $("fLoanProdSearch").value = "";
          $("loanProdSuggestPanel").style.display = "none";
          renderDraftSlipForm();
        }
        return;
      }

      const dStep = e.target.closest("[data-draft-step]");
      if (dStep && state.draft) {
        const idx = Number(dStep.getAttribute("data-draft-step"));
        const delta = Number(dStep.getAttribute("data-delta"));
        const it = state.draft.items[idx];
        if (!it) return;
        const next = (Number(it.sl) || 1) + delta;
        if (next <= 0) state.draft.items.splice(idx, 1);
        else it.sl = next;
        renderDraftSlipForm();
        return;
      }

      const rStep = e.target.closest("[data-ret-step]");
      if (rStep) {
        const idx = Number(rStep.getAttribute("data-ret-step"));
        const delta = Number(rStep.getAttribute("data-delta"));
        const it = state.returnDraftItems[idx];
        if (!it) return;
        it.slDaTra = Math.max(0, Math.min(it.sl, (Number(it.slDaTra) || 0) + delta));
        renderReturnSheetItems();
        return;
      }

      const delPhoto = e.target.closest("[data-del-ret-photo]");
      if (delPhoto) {
        state.returnPhotos.splice(Number(delPhoto.getAttribute("data-del-ret-photo")), 1);
        renderReturnPhotosStrip();
      }
    });
  }

  async function init() {
    if (matcher) matcher.setProducts(window.FALLBACK_PRODUCTS || []);
    state.draft = createEmptyLoan();
    applyStyle(state.style, false);
    bindEvents();

    if (sync.isAdminLoggedIn()) {
      updateAuthGateUI(true);
      const local = await sync.readLocalState();
      if (local && Array.isArray(local.loans)) {
        state.loans = local.loans;
        renderAll();
      }
      const ok = await sync.verifyActiveAdminSession();
      if (!ok) {
        updateAuthGateUI(false);
        return;
      }
      await pullLoansFromCloud();
    } else {
      updateAuthGateUI(false);
    }
  }

  init();
})();
