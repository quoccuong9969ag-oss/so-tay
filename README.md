# QCnote

Web app ghi chú cá nhân, cài được lên iPhone, dùng được khi mất mạng. Trước bản 2.0 app tên là Sổ Tay.
Dữ liệu nằm trên máy và trong một repo GitHub private của bạn. Cách app hoạt động ghi trong
[kế hoạch](docs/KE_HOACH.md).

## Cài lên iPhone

1. Mở địa chỉ app bằng Safari.
2. Bấm Chia sẻ, chọn "Thêm vào MH chính".
3. Mở app từ biểu tượng mới rồi kết nối GitHub theo mục dưới. App ngoài màn hình chính và tab
   Safari lưu dữ liệu riêng, nên hãy kết nối ngay trong app.
4. Chờ mục Cài đặt báo đã đồng bộ và dùng được khi mất mạng.

iPhone chụp lại tên và icon lúc cài, nên muốn đổi sang tên và icon mới thì phải xóa app ngoài màn
hình chính rồi thêm lại. **Xóa app là xóa cả dữ liệu trong máy và token**: trước khi xóa, mở Cài đặt,
chờ báo "Không có gì chờ gửi", và chuẩn bị sẵn token.

## Dùng nhanh

- **Ghi nhanh:** viết vào ô "Ghi chú…" rồi bấm Lưu (hoặc Ctrl+Enter). Nút ảnh bên phải để chèn ảnh, file.
- **Sắp xếp:** kéo bằng chuột; trên điện thoại nhấn giữ rồi kéo.
- **Menu:** bấm chuột phải vào ghi chú; trên điện thoại nhấn giữ rồi thả tại chỗ.
- **Ảnh và file:** tối đa 20 MB mỗi file. Ảnh chụp lớn được thu còn cạnh dài 2048 điểm ảnh.

## Tạo và thay token

1. Trên GitHub, mở Settings, Developer settings, Fine-grained tokens, bấm Generate new token.
2. Đặt ngày hết hạn. Ở Repository access chọn Only select repositories, rồi chọn đúng repo dữ liệu.
3. Ở Permissions chỉ cấp Contents: Read and write.
4. Dán token vào app. Chỉ dán token vào app, không gửi cho ai và không dán vào khung chat.

Khi token sắp hết hạn, tạo token mới rồi vào Cài đặt, "Thay token hoặc đổi repo".

## Khi mất máy

Mở GitHub trên máy khác, vào Settings, Developer settings, Fine-grained tokens và xóa token của
máy bị mất. Token bị xóa thì máy đó không đọc hay ghi repo dữ liệu được nữa. Phần dữ liệu đã nằm
sẵn trên máy đó thì vẫn còn, nên hãy khóa hoặc xóa máy từ xa bằng Tìm (Find My).
Thay đổi chưa gửi lên GitHub từ máy bị mất sẽ không lấy lại được.

## Lấy lại dữ liệu

- **Lỡ sửa hoặc xóa:** bấm Hoàn tác, hoặc mở mục đó rồi xem Lịch sử. Ghi chú đã xóa nằm trong
  Thùng rác 30 ngày rồi tự bị xóa hẳn cùng ảnh và file đính kèm. Sau đó app không lấy lại được nữa,
  và trong vòng một ngày nội dung cũng bị xóa khỏi lịch sử của repo dữ liệu (xem `data-repo/`). Bản cũ hơn 3 ngày được tải từ lịch sử của GitHub.
- **Máy mới:** cài app rồi kết nối tới repo dữ liệu, mọi thứ tự tải về.
- **Sổ thu chi cũ:** app không còn hiện, nhưng dữ liệu vẫn ở thư mục `transactions/` của repo dữ liệu
  và trong file sao lưu.
- **Từ file sao lưu:** file chỉ có chữ, còn ảnh và file đính kèm nằm ở thư mục `attachments/` của repo dữ
  liệu. Vào Cài đặt, "Xuất và khôi phục". Mục khác với file được đưa về như trong
  file, bản đang có vào lịch sử, mục không có trong file thì giữ nguyên.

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

## Phát hành một phiên bản

Trên nhánh `main` đã kiểm tra xanh:

```
npm run release
```

Lệnh này tăng số phiên bản, ghi [CHANGELOG](CHANGELOG.md), tạo tag rồi đẩy lên. GitHub Actions
kiểm tra lại và tạo GitHub Release kèm bản build.

## Thử đồng bộ với GitHub thật

Workflow "Thử với GitHub thật" ghi dữ liệu bịa vào một repo private riêng để thử, tên phải kết
thúc bằng `-thu`. Workflow cần hai secret trong repo này: `SMOKE_REPO` là tên repo thử,
`SMOKE_TOKEN` là token chỉ có quyền Contents đọc/ghi trên repo thử đó.

## Bảo mật

- Repo này công khai. Không commit token, dữ liệu thật hay ảnh chụp có dữ liệu thật.
- Mọi trang GitHub Pages của cùng tài khoản dùng chung kho lưu trữ của trình duyệt.
  Không đăng trang không tin cậy lên cùng tài khoản này.
