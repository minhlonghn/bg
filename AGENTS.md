---
description: Quy tắc tự động commit và đẩy (push) thay đổi lên GitHub Pages (minhlonghn/bg) sau mỗi lần chỉnh sửa mã nguồn.
---

# Quy tắc dự án Báo Giá Minh Long I (`minhlonghn/bg`)

- **Tự động đẩy lên GitHub sau mỗi lần sửa:**
  - Sau mỗi lần hoàn tất chỉnh sửa mã nguồn hoặc giao diện theo yêu cầu của người dùng và đã kiểm tra không có lỗi cú pháp, **tự động `git add`, `git commit` (với thông điệp ngắn gọn, rõ ràng) và đẩy lên nhánh `main`** của repository `https://github.com/minhlonghn/bg.git` mà không cần hỏi lại.
  - Khi sửa các tệp `.js` hoặc `.css` được nhúng trong `index.html`, `mobile.html`, `ton-kho/*.html`, `hang-muon/*.html`, luôn tăng tham số chống cache (`?v=YYYYMMDDx`) trong thẻ `<script>` / `<link>` tương ứng để trang `https://minhlonghn.github.io/bg/` nhận ngay bản mới nhất.
  - Nếu `git push` thuần gặp lỗi thiếu đăng nhập Git trên Windows mới cài, sử dụng GitHub CLI (`gh api`) của plugin GitHub đã kết nối tài khoản `minhlonghn` để đẩy commit lên `repos/minhlonghn/bg`, sau đó `git fetch origin` để đồng bộ nhánh `main` cục bộ.
