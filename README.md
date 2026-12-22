# Sổ Tay

Web app cá nhân gồm ghi chú và sổ thu chi, cài được lên iPhone, dùng được khi mất mạng.
Đang xây dựng theo [kế hoạch](docs/KE_HOACH.md).

## Chạy trên máy

Cần Node.js 22.12 trở lên.

```
npm ci
npm run dev      # mở địa chỉ hiện ra, có /so-tay/ ở cuối
npm run check    # kiểm tra kiểu, lint và test
npm run build
npm run e2e      # thử app đã build trong trình duyệt, cần chạy build trước
```

Mỗi lần nhánh `main` thay đổi, GitHub Actions kiểm tra rồi phát hành app lên GitHub Pages.
Kiểm tra lỗi thì không phát hành.

## Thử đồng bộ với GitHub thật

Workflow "Thử với GitHub thật" ghi dữ liệu bịa vào một repo private riêng để thử, tên phải kết
thúc bằng `-thu`. Workflow cần hai secret trong repo này: `SMOKE_REPO` là tên repo thử,
`SMOKE_TOKEN` là token chỉ có quyền Contents đọc/ghi trên repo thử đó.

## Bảo mật

- Repo này công khai. Không commit token, dữ liệu thật hay ảnh chụp có dữ liệu thật.
- Mọi trang GitHub Pages của cùng tài khoản dùng chung kho lưu trữ của trình duyệt.
  Không đăng trang không tin cậy lên cùng tài khoản này.
