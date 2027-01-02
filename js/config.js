window.APP_CONFIG = {
  SPREADSHEET_ID: "1zFyuoilawTcTmjXGaNyMf06ANJdiF8U8iOuSkPq3INM",
  SPREADSHEET_URL: "https://docs.google.com/spreadsheets/d/1zFyuoilawTcTmjXGaNyMf06ANJdiF8U8iOuSkPq3INM/edit",
  IMAGE_URL_TEMPLATE: "https://product.minhlong.com/product/{MSP}/avatar.png",
  DEFAULT_ADMIN_HASH: "ccf43a0f99e500a8374dcaf7ddd3de0b4c883c93af3b83b1a822258ec2dc905d",
  DEFAULT_APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbxcSiQEapBkGYALPaPpKjZHAk6loDyOJ0jMy_sRIZpHvj146EUnAqBO3aUBZoM0ogbQyQ/exec",
  BACKUP_APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbz2uWff0IYrFcrPGK3TtOT5H-H6bFTMHw2Pvh0sG0EcTv1esdQNgUjl7SeG1oY3s5CTSw/exec",
  LEGACY_APPS_SCRIPT_URLS: [
    "https://script.google.com/macros/s/AKfycbz2uWff0IYrFcrPGK3TtOT5H-H6bFTMHw2Pvh0sG0EcTv1esdQNgUjl7SeG1oY3s5CTSw/exec",
    "https://script.google.com/macros/s/AKfycbzi0-oIzhf2NnCDMQHcusxUyaCp49RbyE4JLwZk4VU06yUSNEwk3j7KDLFZxOSH1-xPBQ/exec"
  ],
  STORAGE_KEYS: {
    APPS_SCRIPT_URL: "ml_apps_script_url",
    QUOTES_CACHE: "ml_quotes_cache_v1",
    SETTINGS_CACHE: "ml_settings_cache_v1",
    PRODUCTS_CACHE: "ml_products_cache_v1",
    DRAFT_QUOTE: "ml_draft_quote_v1",
    ADMIN_HASH_LOCAL: "ml_admin_hash_v1",
    ADMIN_SESSION_KEY: "ml_admin_session_v1",
    SAVED_REPS_LOCAL: "ml_saved_reps_v1",
    ACTIVE_REP_LOCAL: "ml_active_rep_v1",
    SO_BG_SEQ_LOCAL: "ml_so_bg_seq_v1",
    CONTRACT_DRAFTS_LOCAL: "ml_contract_drafts_v1",
    HANDOVER_BATCHES_LOCAL: "ml_handover_batches_v1",
    CUSTOMER_PROFILES_LOCAL: "ml_customer_profiles_v1"
  },
  DEFAULT_SETTINGS: {
    ten_nvkd: "",
    tel_nvkd: "",
    email_nvkd: "",
    chiet_khau_mac_dinh: "10",
    vat_percent: "10",
    hieu_luc_ngay: "30",
    ghi_chu: "Giá trên đã bao gồm VAT (10%).",
    pttt_title: "Bằng tiền mặt hoặc chuyển khoản.",
    pttt_line1: "Thanh toán 100% giá trị đơn hàng trước khi nhận hàng.",
    pttt_line2: "",
    tk_ten: "CÔNG TY TNHH MINH LONG I",
    tk_so: "0281000000426 tại ngân hàng TMCP Ngoại thương Việt Nam",
    dia_diem_giao_hang: "Tại Kho của Khách hàng tại nội thành Hà nội.",
    dia_danh_ky: "Hà Nội",
    image_url_template: "https://product.minhlong.com/product/{MSP}/avatar.png"
  },
  PAYMENT_PRESETS: [
    {
      key: "100",
      label: "100%",
      title: "Bằng tiền mặt hoặc chuyển khoản.",
      line1: "Thanh toán 100% giá trị đơn hàng trước khi nhận hàng.",
      line2: ""
    },
    {
      key: "50-50",
      label: "50-50",
      title: "Bằng tiền mặt hoặc chuyển khoản.",
      line1: "Thanh toán tạm ứng 50% khi xác nhận đơn hàng.",
      line2: "Thanh toán 50% còn lại sau khi nhận hàng."
    },
    {
      key: "30-70",
      label: "30-70",
      title: "Bằng tiền mặt hoặc chuyển khoản.",
      line1: "Thanh toán tạm ứng 30% khi xác nhận đơn hàng.",
      line2: "Thanh toán 70% còn lại sau khi nhận hàng."
    },
    {
      key: "70-30",
      label: "70-30",
      title: "Bằng tiền mặt hoặc chuyển khoản.",
      line1: "Thanh toán tạm ứng 70% khi xác nhận đơn hàng.",
      line2: "Thanh toán 30% còn lại sau khi nhận hàng."
    },
    {
      key: "b2b-50-50",
      label: "HĐ 50-50",
      title: "",
      line1: "- Lần 1: 50% ngay sau khi kí hợp đồng.",
      line2: "- Lần 2: 50% số tiền còn lại sau khi nhận đủ hàng."
    }
  ],
  B2B_DEFAULTS: {
    ghi_chu: "- Báo giá trên đã bao gồm chi phí in ấn & VAT (10%).\n- Hỗ trợ vận chuyển đến 01 điểm tại Hà Nội (có thể phát sinh chi phí bốc xếp nếu điểm nhận hàng trên lầu).",
    pttt_title: "",
    pttt_line1: "- Lần 1: 50% ngay sau khi kí hợp đồng.",
    pttt_line2: "- Lần 2: 50% số tiền còn lại sau khi nhận đủ hàng.",
    dia_danh_ky: "Hà Nội"
  },
  HEADER_PRESETS: [
    {
      key: "minhlong",
      label: "Minh Long I",
      vnName: "CÔNG TY TNHH MINH LONG I",
      subTitle: "MINH LONG I COMPANY LIMITED",
      tagline: "SPECIALIZING IN HIGH QUALITY CERAMIC AND PORCELAINWARES",
      addr1: "VP TP.HCM: 17 Bà Huyện Thanh Quan, P. Võ Thị Sáu, Quận 3, TP.HCM • ĐT: (028) 3930 2634 – 3930 2635",
      addr2: "Trụ sở chính: 333 Hưng Định, TP. Thuận An, Bình Dương • ĐT: (0274) 366 8899 • Email: sales@minhlong.com • Website: www.minhlong.com"
    },
    {
      key: "maingocanh",
      label: "Mai Ngọc Anh",
      vnName: "CÔNG TY TNHH THƯƠNG MẠI VÀ DỊCH VỤ MAI NGỌC ANH",
      subTitle: "NHÀ PHÂN PHỐI SẢN PHẨM GỐM SỨ MINH LONG I",
      tagline: "",
      addr1: "Địa chỉ: Căn nhà biệt thự số 18, Khu nhà ở Hoàng Văn Thụ, phường Hoàng Văn Thụ, quận Hoàng Mai, Thành phố Hà Nội",
      addr2: "Điện thoại: 096 254 2845"
    },
    {
      key: "qrc",
      label: "QRC Việt Nam",
      vnName: "CÔNG TY CỔ PHẦN QRC VIỆT NAM",
      subTitle: "HỆ THỐNG PHÂN PHỐI GỐM SỨ CAO CẤP MINH LONG",
      tagline: "",
      addr1: "SR 1: 16 Nguyễn Chánh, Yên Hòa, Hà Nội • SR 2: 31H Láng Hạ • SR 3: 106 Nguyễn Thái Học • SR 4: 311 Kim Mã • SR 5: 160 Hoàng Văn Thụ, Bắc Ninh",
      addr2: "Điện thoại: 19001896 • Email: sales@gomsuminhlong.vn • Website: http://gomsuminhlong.vn"
    }
  ],
  BANK_PRESETS: [
    {
      key: "minhlong",
      label: "Minh Long I",
      bankBin: "970436",
      bankCode: "VCB",
      bankShortName: "Vietcombank",
      accountNo: "0281000000426",
      tkTen: "CÔNG TY TNHH MINH LONG I",
      tkSo: "0281000000426 tại ngân hàng TMCP Ngoại thương Việt Nam"
    },
    {
      key: "maingocanh",
      label: "Mai Ngọc Anh",
      bankBin: "970418",
      bankCode: "BIDV",
      bankShortName: "BIDV",
      accountNo: "2120555382",
      tkTen: "Công ty TNHH thương mại và dịch vụ Mai Ngọc Anh",
      tkSo: "2120555382 tại Ngân hàng TMCP đầu tư và phát triển Việt Nam – Chi nhánh Tây Hồ"
    },
    {
      key: "qrc",
      label: "QRC",
      bankBin: "970432",
      bankCode: "VPB",
      bankShortName: "VPBank",
      accountNo: "27105227",
      tkTen: "CÔNG TY CỔ PHẦN QRC VIỆT NAM",
      tkSo: "27105227 tại Ngân hàng TMCP Việt Nam Thịnh Vượng - Chi nhánh Ngô Quyền."
    }
  ],
  HIDE_VAT_PERSONAL_BANK: {
    key: "personal_hide_vat",
    label: "Nguyễn Đức Anh (VPBank)",
    bankBin: "970432",
    bankCode: "VPB",
    bankShortName: "VPBank",
    accountNo: "10082008",
    tkTen: "NGUYEN DUC ANH",
    tkSo: "10082008 tại Ngân hàng TMCP Việt Nam Thịnh Vượng (VPBank)"
  },
  COMPANY_LEGAL_PROFILES: {
    maingocanh: {
      key: "maingocanh",
      label: "Mai Ngọc Anh",
      shortCode: "MNA",
      companyName: "CÔNG TY TNHH THƯƠNG MẠI VÀ DỊCH VỤ MAI NGỌC ANH",
      mst: "0108263815",
      address: "Căn nhà Biệt thự số 18, khu nhà ở Hoàng Văn Thụ, phường Tương Mai, Hà Nội.",
      handoverAddress: "Căn nhà Biệt thự số 18, Khu nhà ở Hoàng Văn Thụ, phường Hoàng Văn Thụ, quận Hoàng Mai, Hà Nội",
      phone: "096 254 2845",
      representative: "Bà Nguyễn Thị Mai Anh",
      position: "Giám Đốc",
      bankAccountName: "Công ty TNHH thương mại và dịch vụ Mai Ngọc Anh",
      bankAccountNo: "2120555382",
      bankName: "Ngân hàng TMCP đầu tư và phát triển Việt Nam – Chi nhánh Tây Hồ",
      defaultHandoverShowPrice: true,
      bankAccounts: [
        {
          label: "BIDV – CN Tây Hồ (2120555382)",
          accountName: "Công ty TNHH thương mại và dịch vụ Mai Ngọc Anh",
          accountNo: "2120555382",
          bankName: "Ngân hàng TMCP đầu tư và phát triển Việt Nam – Chi nhánh Tây Hồ"
        }
      ]
    },
    qrc: {
      key: "qrc",
      label: "QRC Việt Nam",
      shortCode: "QRC",
      companyName: "CÔNG TY CỔ PHẦN QRC VIỆT NAM",
      mst: "0105163756",
      address: "Số 16 Nguyễn Chánh, P.Yên Hoà, Tp. Hà Nội",
      handoverAddress: "Số 16 Phố Nguyễn Chánh, Phường Yên Hòa, Thành phố Hà Nội",
      phone: "024.37833355",
      representative: "Ông Nguyễn Đăng Hùng",
      position: "Giám đốc",
      bankAccountName: "CÔNG TY CỔ PHẦN QRC VIỆT NAM",
      bankAccountNo: "936656666",
      bankName: "Ngân hàng TMCP Kỹ Thương Việt Nam ( Techcombank) – CN Hà Nội.",
      defaultHandoverShowPrice: false,
      bankAccounts: [
        {
          label: "Techcombank – CN Hà Nội (936656666 • Mẫu HĐ)",
          accountName: "CÔNG TY CỔ PHẦN QRC VIỆT NAM",
          accountNo: "936656666",
          bankName: "Ngân hàng TMCP Kỹ Thương Việt Nam ( Techcombank) – CN Hà Nội."
        },
        {
          label: "VPBank – CN Ngô Quyền (27105227 • Mẫu BG)",
          accountName: "CÔNG TY CỔ PHẦN QRC VIỆT NAM",
          accountNo: "27105227",
          bankName: "Ngân hàng TMCP Việt Nam Thịnh Vượng - Chi nhánh Ngô Quyền."
        }
      ]
    },
    minhlong: {
      key: "minhlong",
      label: "Minh Long I",
      shortCode: "ML",
      companyName: "CÔNG TY TNHH MINH LONG I",
      mst: "3700147378",
      address: "333 Hưng Định, P. Hưng Định, TP. Thuận An, Tỉnh Bình Dương",
      handoverAddress: "333 Hưng Định, P. Hưng Định, TP. Thuận An, Tỉnh Bình Dương",
      phone: "(0274) 366 8899",
      representative: "",
      position: "Giám Đốc",
      bankAccountName: "CÔNG TY TNHH MINH LONG I",
      bankAccountNo: "0281000000426",
      bankName: "Ngân hàng TMCP Ngoại thương Việt Nam",
      defaultHandoverShowPrice: true,
      bankAccounts: [
        {
          label: "Vietcombank (0281000000426)",
          accountName: "CÔNG TY TNHH MINH LONG I",
          accountNo: "0281000000426",
          bankName: "Ngân hàng TMCP Ngoại thương Việt Nam"
        }
      ]
    }
  }
};

(function migrateVat10Default2027() {
  try {
    var MIGRATION_KEY = "ml_vat_10_migrated_2027";
    if (localStorage.getItem(MIGRATION_KEY) === "1") return;
    var settingsRaw = localStorage.getItem("ml_settings_cache_v1");
    if (settingsRaw) {
      var s = JSON.parse(settingsRaw);
      if (s && typeof s === "object") {
        if (String(s.vat_percent || "").trim() === "8") s.vat_percent = "10";
        if (typeof s.ghi_chu === "string") {
          s.ghi_chu = s.ghi_chu.replace(/VAT\s*\(8%\)/gi, "VAT (10%)");
        }
        localStorage.setItem("ml_settings_cache_v1", JSON.stringify(s));
      }
    }
    var draftRaw = localStorage.getItem("ml_draft_quote_v1");
    if (draftRaw) {
      var d = JSON.parse(draftRaw);
      if (d && typeof d === "object") {
        if (Number(d.vatPercent) === 8) d.vatPercent = 10;
        if (typeof d.ghiChu === "string") {
          d.ghiChu = d.ghiChu.replace(/VAT\s*\(8%\)/gi, "VAT (10%)");
        }
        localStorage.setItem("ml_draft_quote_v1", JSON.stringify(d));
      }
    }
    localStorage.setItem(MIGRATION_KEY, "1");
  } catch (e) {}
})();
