# Sổ Tay: kế hoạch triển khai (bản 4)

> **Dành cho AI thực thi:** Làm từng Task theo thứ tự, đánh dấu `- [x]` ngay trong file này khi xong từng bước. Nếu có skill `superpowers:executing-plans` hoặc `superpowers:subagent-driven-development` thì dùng. Đọc hết Phần A và B trước khi viết dòng code đầu tiên. Gặp mục **DỪNG** thì dừng và hỏi chủ dự án.

**Mục tiêu:** Web app cá nhân gồm sổ thu chi và ghi chú, cài được lên iPhone, dùng được khi mất mạng, đồng bộ giữa các máy và hoàn tác được mọi thay đổi.

**Kiến trúc:** PWA một bộ code, không có máy chủ riêng. Bản chính của dữ liệu là file JSON trong một repo GitHub private. IndexedDB trên máy chỉ là bộ nhớ tạm: giữ thứ mới dùng trong 3 ngày và thứ chưa gửi lên. Giao diện đọc/ghi qua bộ nhớ tạm, bộ đồng bộ chạy nền trao đổi với GitHub REST API.

**Công nghệ:** Vite, React, TypeScript (strict), React Router (`HashRouter`), Dexie + dexie-react-hooks, uuid, vite-plugin-pwa, Vitest, fake-indexeddb, Testing Library, Playwright. Gọi GitHub bằng `fetch`, không cần Octokit.

---

# BẢN 2.0: QCNOTE (23/12/2026)

Chủ dự án yêu cầu chuyển app thành app thuần ghi chú. Phần này thay cho những chỗ khác với nó ở dưới.

| Việc | Quyết định |
|---|---|
| Tên | Hiện là **QCnote**. Giữ nguyên `so-tay` ở tên repo, địa chỉ trang, tên kho IndexedDB, khóa localStorage và trường `app` trong `meta.json`, file sao lưu, vì đổi là mất kết nối với dữ liệu cũ |
| Thu chi | Bỏ giao diện, danh mục mặc định, xuất CSV. **Không xóa dữ liệu**: `types`, `codec`, `engine`, `cache` vẫn hiểu các bảng này để thay đổi chưa gửi lên được GitHub và bản sao lưu vẫn đủ. Từ 24/12/2026 bỏ luôn phần tổng hợp tháng (`openMonth`, `monthSummary`, `makeMonthSummary`) vì không còn màn hình nào dùng; bảng `months` vẫn khai báo nhưng không đọc, ghi nữa, vì xóa bảng phải tăng phiên bản kho |
| Checklist | Bỏ. Ghi chú cũ hiện thành dòng `☐`/`☑` (`asText`); kho chỉ đổi khi người dùng sửa, bản checklist nằm trong lịch sử |
| Điều hướng | Từ 24/12/2026, màn hình từ 900px bỏ thanh bên trái: trang ghi chú có icon Cài đặt ở góc trên bên phải, trang Cài đặt có link quay lại. Điện thoại vẫn dùng thanh dưới |
| Thứ tự | `Note.position` (số lớn đứng trước), chưa kéo thì theo `created_at`. Sửa ghi chú không làm nó nhảy lên đầu. Dời một ghi chú thường chỉ ghi một file (`moveNote`) |
| Cử chỉ | Chuột: kéo để dời, bấm phải mở menu. Cảm ứng: giữ 0,4 giây rồi kéo để dời, giữ rồi thả mở menu (`useSortable`) |
| File đính kèm | `Note.attachments` chỉ giữ `sha, name, type, size`. Nội dung ở `attachments/<sha>`, trên máy ở bảng `attachments` (Dexie version 2). Gửi sau phần chữ, trong commit riêng, để file lớn hỏng không giữ chân ghi chú. Dọn sau 3 ngày như ghi chú. Trên GitHub chỉ xóa khi ghi chú bị xóa hẳn khỏi thùng rác; bản cũ vẫn tải được theo SHA vì commit cũ còn giữ |
| Thùng rác | Tự xóa hẳn sau **30 ngày** tính từ `deleted_at`, trong lượt đồng bộ, sau khi đã nhận thay đổi từ GitHub (`sync/trash.ts`). File ghi chú được thay bằng dấu rỗng có `purged: true` để máy lâu ngày không mở không gửi lại; `updated_at` của dấu chỉ tăng 1 nên bản sửa hoặc lấy lại ở máy khác vẫn thắng. Xóa luôn ảnh, file không còn ghi chú nào dùng và `conflicts/` của ghi chú đó. App không viết lại lịch sử git, việc đó do dòng dưới làm |
| Xóa sạch lịch sử | Mỗi ngày GitHub Actions trong `so-tay-data` chạy `data-repo/clean_history.py` của repo này: viết lại commit cũ để bỏ nội dung, ảnh, file của ghi chú có dấu `purged`, giữ nguyên mọi bản cũ của ghi chú khác, so lại trước khi gửi, và nhường nếu có máy vừa ghi. Workflow nằm ở nhánh mặc định `tu-dong`, vì token của Actions không được gửi commit có file workflow; dữ liệu vẫn ở `main`. Máy nào còn file mà ghi chú đang dùng nhưng GitHub thiếu thì gửi lại (`resendAttachments`). GitHub có thể còn giữ commit cũ một thời gian, chỉ mở được bằng đúng mã commit |
| An toàn | Không mở file đính kèm bằng địa chỉ `blob:` trong tab, vì HTML hay SVG sẽ chạy mã với quyền của app; chỉ hiện các loại ảnh ở `isImage`, còn lại là tải xuống. CSP thêm `blob:` cho `img-src` |
| Tương thích | Hai trường mới không bắt buộc, app 1.0 đọc được và giữ nguyên, nên `schema` vẫn là 1 |
| Icon iOS | Web app không khai báo được icon riêng cho sáng và tối. Icon nền trắng, hình xanh ngọc, để iOS bản mới có thể tự làm tối. Chưa kiểm chứng trên máy thật |

---

# PHẦN A. THIẾT KẾ

## A1. Hai repo

| Repo | Chế độ | Chứa |
|---|---|---|
| `so-tay` | **Công khai** | Mã nguồn, kế hoạch này. GitHub Pages phát hành app từ đây |
| `so-tay-data` | **Private** | Toàn bộ ghi chú và thu chi, do app tự ghi |

Người lạ mở được trang app nhưng chỉ thấy màn hình kết nối. Không có token thì không có dữ liệu.

## A2. Phạm vi

| Có trong bản 1.0 | Không làm |
|---|---|
| Thu/chi, danh mục, ngân sách tháng, lịch tháng hiện tổng từng ngày, báo cáo | Nhập hoặc đồng bộ với Google Keep, MoneyNote |
| Ghi chú chữ, checklist, màu, nhãn, ghim, lưu trữ, thùng rác, tìm kiếm | Lịch hẹn, nhắc giờ, thông báo đẩy |
| Hoàn tác, lịch sử phiên bản | Ảnh, ghi âm trong ghi chú |
| Offline, đồng bộ nhiều máy, xuất/khôi phục JSON, xuất CSV | Nhiều người dùng, nhiều ví, giao dịch định kỳ, App Store, widget |

Keep và MoneyNote chỉ dùng để tham khảo tính năng. Không sao chép tên, logo, icon hay bố cục đặc trưng của chúng.

**Coi như thất bại nếu:** mất hoặc nhân đôi dữ liệu; ghi đè nhầm mà không lấy lại được; ghi một khoản chi mất hơn 10 giây; tổng tiền sai dù 1 đồng; lộ token.

## A3. Quyết định đã chốt

| Vấn đề | Quyết định |
|---|---|
| App iOS | PWA, cài từ Safari bằng "Thêm vào MH chính" |
| Lưu trữ | Bản chính ở repo GitHub private, không dùng Supabase hay Cloudflare |
| Dữ liệu trên máy | Xóa khi **3 ngày không mở hoặc sửa** và đã lên GitHub; mở lại thì tải về (A10) |
| Đăng nhập | Fine-grained personal access token, chỉ có quyền Contents đọc/ghi trên `so-tay-data` |
| Xung đột | Bản sửa sau thắng theo từng dòng; **bản thua được cất vào lịch sử**, không mất |
| Xóa | Xóa mềm bằng `deleted_at` |
| Tiền | Số nguyên VND |

## A4. Màn hình

Điện thoại: thanh dưới 3 tab. Từ 900px trở lên: thanh bên trái, nội dung nhiều cột.

```
┌────────────────────────┐ ┌────────────────────────┐
│ ‹   Tháng 12/2026   ›  │ │ ‹ Xong     ↶  ↷   🕘   │
│ Thu 15.000.000         │ │ Đi chợ                 │
│ Chi  6.250.000         │ │ ☐ Gạo 5kg              │
│ Ngân sách ▓▓▓▓▓░░ 78%  │ │ ☐ Trứng                │
│ [Sổ] [Lịch] [Báo cáo]  │ ├────────────────────────┤
│ T3 22/12      -95.000  │ │ 🕘 Lịch sử             │
│  🍜 Ăn uống   -45.000  │ │ Hôm nay 14:32          │
│  ⛽ Xăng      -50.000  │ │   - Gạo ST25 10kg      │
│                   (+)  │ │   + Gạo 5kg            │
│ Thu chi│Ghi chú│Cài đặt│ │   [Khôi phục bản này]  │
└────────────────────────┘ └────────────────────────┘
```

- **Thêm khoản:** bấm `+` → con trỏ ở ô số tiền → chọn danh mục → Lưu. Mặc định là Chi, ngày hôm nay. Ô tiền nhận `45k`, `1tr2`, `1.500.000` và hiện ngay số đã hiểu.
- **Ghi chú:** tự lưu 500 ms sau khi ngừng gõ và khi rời màn hình, không có nút Lưu.
- **Cài đặt:** trạng thái đồng bộ, kết nối GitHub, danh mục, ngân sách, xuất/khôi phục, dung lượng, sáng/tối, phiên bản.

## A5. Dữ liệu trên máy

```ts
interface Base { id: string; created_at: number; updated_at: number; deleted_at: number | null }  // mili giây
interface Category extends Base { kind: Kind; name: string; icon: string; color: string; sort_order: number }
interface Budget extends Base { category_id: string | null; amount: number }      // null = tổng chi cả tháng
interface Transaction extends Base { bucket: string; kind: Kind; amount: number;
  category_id: string; occurred_on: string; note: string }                        // occurred_on "YYYY-MM-DD"
interface Note extends Base { kind: 'text' | 'checklist'; title: string; body: string;
  items: { id: string; text: string; done: boolean }[];
  color: string; labels: string[]; pinned: boolean; archived: boolean }
interface HistoryEntry { hid: string; table: TableName; row_id: string; saved_at: number;
  reason: 'edit' | 'conflict' | 'restore' | 'delete'; row: Row }                  // bản TRƯỚC khi đổi
type Kind = 'expense' | 'income';
type TableName = 'categories' | 'budgets' | 'transactions' | 'notes';
```

- `bucket` là tháng `YYYY-MM` của `occurred_on` lúc tạo và **không bao giờ đổi**, kể cả khi sửa ngày. Nhờ vậy một khoản luôn nằm trong đúng một file.
- Danh mục mặc định và ngân sách dùng id cố định (`uuidv5` với một namespace hằng số): `category:<slug>`, `budget:<category_id>`, `budget:total`. Danh mục mặc định có `created_at = 0`, `updated_at = 1` nên không bao giờ đè lên bản đã sửa.
- Danh mục chi: Ăn uống, Đi lại, Nhà ở, Hóa đơn, Mua sắm, Sức khỏe, Giải trí, Gia đình, Khác. Thu: Lương, Thưởng, Khác. Slug ví dụ `expense-an-uong`.

## A6. File trong `so-tay-data`

```
meta.json                      {"app":"so-tay","schema":1}
categories.json   budgets.json
transactions/2026-12.json      theo bucket
notes/<id>.json                mỗi ghi chú một file
conflicts/<bảng>/<id>-<updated_at>.json   bản thua khi hai máy sửa trùng nhau
```

Mỗi file là mảng JSON, **mỗi dòng dữ liệu nằm trên một dòng chữ**, xếp theo `id`, khóa xếp theo bảng chữ cái, UTF-8, kết thúc bằng xuống dòng. Cùng dữ liệu thì luôn ra cùng nội dung file.

## A7. Quy tắc đồng bộ

1. **Ghi trên máy:** trong một giao dịch Dexie, lưu dòng với `updated_at = max(Date.now(), updated_at_cũ + 1)`, thêm vào `outbox`, và lưu lịch sử theo A8.
2. **Kéo:** đọc `git/ref/heads/main`. Nếu commit khác `base_commit` thì đọc cây (`git/trees/{sha}?recursive=1`), chỉ tải các blob có SHA khác bảng `files`, rồi hợp nhất từng dòng.
3. **Hợp nhất:** `updated_at` lớn hơn thắng. Bằng nhau mà nội dung khác thì chuỗi JSON lớn hơn thắng, để mọi máy ra cùng kết quả. Dòng trong outbox bị thua thì cất bản thua vào lịch sử với `reason: 'conflict'`, đưa bản đó vào hàng chờ gửi lên `conflicts/`, và bỏ mục outbox. File trong `conflicts/` chỉ tải khi mở Lịch sử. Dòng trên máy thắng thì phải có trong outbox.
4. **Đẩy:** gom outbox theo file, tạo nội dung từ **mọi** dòng thuộc file đó. File nào trên máy không ở trạng thái `full` (A10) thì **bắt buộc** tải bản trên GitHub về hợp nhất trước; không tải được thì chưa gửi file đó. File có SHA không đổi thì bỏ qua. Còn lại: `POST git/trees` (kèm `base_tree`, nội dung nhúng thẳng) → `POST git/commits` → `PATCH git/refs/heads/main` với `force: false`. Nhiều file nằm trong một commit nên không bao giờ lên một nửa.
5. **Có máy khác vừa ghi** (PATCH báo 422 không fast-forward): kéo, hợp nhất, đẩy lại, tối đa 5 lần, nghỉ ngẫu nhiên tăng dần. **Cấm dùng `force: true`.**
6. **Đẩy xong:** xóa mục outbox chỉ khi dòng đó chưa bị sửa tiếp trong lúc gửi.
7. **Khi nào chạy:** mở app, app hiện lại, có mạng lại, 5 giây sau lần ghi cuối, khi app bị ẩn, mỗi 60 giây lúc đang mở. Mỗi lúc chỉ một lượt; được gọi khi đang chạy thì chạy thêm đúng một lượt.
8. **Lỗi:** luôn giữ outbox. 401 → yêu cầu token mới, không xóa dữ liệu. 403/429 do quá hạn mức → chờ theo `Retry-After` hoặc `X-RateLimit-Reset`. Mất mạng/5xx → thử lại sau 5, 10, 20... tối đa 300 giây.
9. **An toàn:** file trên GitHub không đọc được → báo tên file, không ghi đè file đó. `meta.schema` lớn hơn bản app hiểu → ngừng đồng bộ, yêu cầu cập nhật app.

## A8. Hoàn tác

| Lớp | Dùng khi | Cách hoạt động |
|---|---|---|
| **Nút ↶ ↷** | Vừa gõ hoặc xóa nhầm | Từng bước trong lúc đang mở ghi chú, có cả `Ctrl+Z`, `Ctrl+Y` |
| **"Đã xóa · Hoàn tác"** | Vừa xóa/sửa khoản chi, xóa/lưu trữ ghi chú | Thanh báo 6 giây |
| **Lịch sử phiên bản** | Hôm sau mới phát hiện đã ghi đè | Xem khác biệt từng dòng, khôi phục cả bản hoặc chép lại một dòng |
| **Bản cũ trên GitHub** | Quá 3 ngày hoặc đổi máy | Đọc các commit của file ghi chú, cần có mạng |

- **Lúc lưu lịch sử ghi chú:** trước thay đổi đầu tiên của mỗi lần mở soạn, và cứ sau 5 phút soạn liên tục nếu nội dung đã khác. Khoản thu chi, danh mục, ngân sách: trước mỗi lần sửa hoặc xóa.
- **Khôi phục cũng là một lần sửa:** bản hiện tại được cất vào lịch sử trước, nên khôi phục nhầm vẫn hoàn tác được.
- **Lịch sử trên máy giữ 3 ngày**, tối đa 30 bản mỗi dòng và 20 MB. Sau đó xem bản cũ qua các commit trên GitHub, cần có mạng.
- **Chỉ có trên máy, mất sau 3 ngày:** các bản trung gian nằm giữa hai lần đồng bộ. Bản đã đồng bộ và bản thua xung đột luôn còn trên GitHub.
- Lịch sử của dòng còn trong outbox không bị xóa theo hạn 3 ngày.

## A9. Dung lượng (ước tính bằng dữ liệu giả, 10 khoản/ngày)

| Trên máy | Ước tính |
|---|---|
| Ghi chú và tháng thu chi mới dùng trong 3 ngày | thường dưới 1 MB |
| Bản rút gọn của 2.000 ghi chú, tổng hợp 10 năm thu chi | khoảng 1–2 MB |
| Lịch sử 3 ngày | tối đa 20 MB, thường rất nhỏ |

Đo ngày 22/12/2026 bằng Chromium trên máy chủ, với 36.500 khoản và 2.000 ghi chú bịa (chưa đo trên iPhone):

| Đo | Kết quả |
|---|---|
| Dung lượng khi máy giữ đủ mọi thứ, gồm cả app | khoảng 35 MB |
| Dung lượng sau khi dọn, gồm cả app (trình duyệt cần một lúc mới trả lại chỗ trống) | khoảng 4 MB |
| Mở danh sách ghi chú, mở tháng thu chi | khoảng 0,3 giây; CPU chậm đi 4 lần thì tối đa 1,1 giây |
| Xuất toàn bộ sau khi đã dọn (chưa tính độ trễ mạng thật) | khoảng 6 giây |

Repo dữ liệu tăng khoảng 30 MB/năm trước khi Git tự nén thêm, nếu mỗi khoản là một commit. App không tải lịch sử Git về máy.

## A10. Xóa dữ liệu trên máy sau 3 ngày

`KEEP_DAYS = 3` là hằng số ở một chỗ duy nhất. Mốc tính là `last_used_at`: lần cuối **mở hoặc sửa**, không phải ngày tạo.

| Luôn còn trên máy | Xóa sau 3 ngày không dùng |
|---|---|
| Mọi thứ chưa gửi lên GitHub | Nội dung ghi chú |
| Danh mục, ngân sách, token | Danh sách khoản của từng tháng |
| Bản rút gọn của ghi chú và tổng hợp từng tháng | Lịch sử phiên bản trên máy |

- **Bản rút gọn ghi chú** (`stubs`): `id, title, snippet` (100 ký tự đầu), `color, labels, pinned, archived, deleted_at, updated_at`. Nhờ vậy danh sách ghi chú vẫn hiện đủ.
- **Tổng hợp tháng** (`months`): tổng thu, tổng chi, theo ngày, theo danh mục kèm số khoản. Nhờ vậy báo cáo và lịch vẫn chạy.
- **Trạng thái file trên máy** (`files.state`): `full` có đủ dòng; `none` đã xóa; `partial` có dòng mới ghi lúc offline nhưng thiếu phần còn lại; `bad` không đọc được, không gửi gì vào file này.
- **Mở thứ đã xóa:** tải từ GitHub, hiện trạng thái đang tải. Mất mạng thì hiện "Cần có mạng để mở". Không cho sửa, ghim hay xóa khi chưa có bản đầy đủ. Riêng **thêm khoản mới** luôn làm được, kể cả offline.
- **Tìm kiếm:** tìm ngay trong tiêu đề, đoạn đầu, nhãn và nội dung còn trên máy; có nút "Tìm trong toàn bộ nội dung" để tải phần còn thiếu, có tiến độ.
- **Khi nào dọn:** chỉ **sau một lượt đồng bộ thành công**, lúc mở app và mỗi 6 giờ khi đang mở. Bỏ qua thứ đang hiện trên màn hình. Xóa theo cả file, trong một giao dịch, và kiểm tra outbox ngay trong giao dịch đó.
- **Giới hạn của trình duyệt:** app web không chạy ngầm được. Không mở app thì dữ liệu nằm lại tới lần mở sau. Vì vậy đây là cách giữ app nhẹ, **không phải** cách bảo vệ khi mất máy; mất máy thì thu hồi token.
- **Máy mới:** lần đầu tải toàn bộ một lần để dựng bản rút gọn và tổng hợp, rồi chỉ giữ nội dung 3 ngày gần nhất.

---

# PHẦN B. RÀNG BUỘC CHUNG

**Bảo mật (repo code là công khai):**
- Không commit token, dữ liệu thật, ảnh chụp có dữ liệu thật, tên tài khoản GitHub hay tên repo dữ liệu. Người dùng nhập các thông tin này trong app. Dữ liệu trong test phải là bịa.
- Token chỉ lưu trong IndexedDB; không in ra console, không đưa vào URL, thông báo lỗi, file xuất hay commit.
- Trang có thẻ CSP: `default-src 'self'; connect-src 'self' https://api.github.com; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'`. Không tải script, font hay analytics từ nơi khác.
- Nội dung ghi chú render dạng chữ thuần, cấm `dangerouslySetInnerHTML`. Chỉ link `http://`, `https://` bấm được, kèm `rel="noopener noreferrer"`.
- Mọi trang GitHub Pages của cùng tài khoản dùng chung kho lưu trữ trình duyệt. README phải ghi: không đăng trang không tin cậy lên cùng tài khoản.

**Kỹ thuật:**
- Mọi lệnh đọc GitHub API dùng `cache: 'no-store'`, nếu không trình duyệt có thể trả bản cũ tới 60 giây.
- Giải mã blob base64 qua `Uint8Array` + `TextDecoder`; `atob` một mình làm hỏng tiếng Việt.
- Không dùng `toISOString()` để lấy ngày (ở UTC+7, trước 7 giờ sáng sẽ lệch một ngày). Vitest chạy với `TZ=Asia/Ho_Chi_Minh`.
- Component không gọi GitHub hay Dexie trực tiếp để ghi, chỉ qua `src/data/repo.ts`.
- App phải mở ngay, không chờ mạng: hiện dữ liệu còn trên máy hoặc bản rút gọn, phần thiếu tải sau.
- **Không bao giờ xóa trên máy thứ chưa có trên GitHub. Không bao giờ ghi lên GitHub một file dựng từ dữ liệu thiếu.**
- Đổi cấu trúc dữ liệu: tăng version Dexie và `schema`, đọc được bản cũ.

**Giao diện:** 100% tiếng Việt. Tiền `1.500.000 ₫`, ngày `22/12/2026`, tuần bắt đầu thứ Hai. Ô nhập tối thiểu 16px (nhỏ hơn thì iOS tự phóng to), vùng chạm tối thiểu 44px, chừa `env(safe-area-inset-*)`. Không dùng riêng màu sắc để phân biệt thu/chi.

**Quy trình:** Conventional Commits, mỗi Task ít nhất một commit, `npm run check` xanh trước khi commit. Dùng bản ổn định mới nhất, khóa bằng `package-lock.json`. Tiết kiệm token AI: không đọc `node_modules`, `dist`, `package-lock.json`; chỉ đọc file mà Task nêu; dọn file tạm khi xong.

## Các lỗi dễ gặp nhất (đã gắn test)

1. Sửa một dòng đúng lúc nó đang được gửi → bản sửa không được mất (Task 4).
2. Hai máy cùng ghi một lúc → cả hai thay đổi đều còn (Task 4).
3. Ghi đè ghi chú rồi app đóng ngay → vẫn lấy lại được bản cũ (Task 2, 7).
4. Ghi khoản chi lúc 0–7 giờ sáng → đúng ngày hôm nay (Task 1).
5. Sửa ngày của khoản sang tháng khác → không bị nhân đôi (Task 3).
6. Thêm khoản vào một tháng đã bị dọn khỏi máy → các khoản cũ của tháng đó trên GitHub không được mất (Task 5).

## Cấu trúc file

```
.github/workflows/  ci.yml  deploy.yml  release.yml
docs/KE_HOACH.md
src/
  lib/       money.ts  dates.ts  ids.ts  text.ts  diff.ts
  data/      types.ts  db.ts  repo.ts  history.ts  seed.ts
  sync/      codec.ts  merge.ts  github.ts  engine.ts  scheduler.ts  cache.ts
  app/       App.tsx  Shell.tsx  Toast.tsx  theme.css
  features/  connect/  money/  notes/  history/  settings/
e2e/         (unit test đặt cạnh file nguồn: *.test.ts)
```

---

# PHẦN C. VIỆC CHỦ DỰ ÁN TỰ LÀM

AI hướng dẫn từng cú bấm khi được hỏi, không làm thay.

- [ ] GitHub → Settings → Emails: bật **Keep my email addresses private** và cấu hình Git dùng địa chỉ `noreply`, vì lịch sử repo code là công khai.
- [ ] Tạo repo **công khai** `so-tay`. Settings → Pages → Source: **GitHub Actions**.
- [ ] Tạo repo **private** `so-tay-data`, **tích "Add a README"** (repo trống hoàn toàn thì API không ghi được).
- [ ] Trước Task 4: tạo fine-grained token. Repository access: **Only select repositories → `so-tay-data`**. Permissions: **Contents: Read and write**, không thêm quyền nào. Lưu token và ngày hết hạn vào trình quản lý mật khẩu.
- [ ] Bật xác thực hai lớp cho tài khoản GitHub.

Không dán token vào khung chat với AI.

---

# PHẦN D. CÁC TASK

**Mốc 1: nền tảng và đồng bộ (1–6)** · **Mốc 2: Ghi chú và hoàn tác (7–8)** · **Mốc 3: Thu chi (9–10)** · **Mốc 4: phát hành 1.0 (11)**

### Task 1: Khung dự án, hàm nền, đưa lên GitHub Pages

**File:** cấu hình Vite/TS/ESLint/Vitest, `.gitignore`, `README.md`, `.github/workflows/{ci,deploy}.yml`, `src/lib/{money,dates,ids,text}.ts` và test.

**Tạo ra:**
```ts
parseVnd(input: string): number | null      // null nếu không hiểu, <= 0 hoặc > 999_999_999_999
formatVnd(amount: number): string           // 1500000 -> "1.500.000 ₫" (dấu cách thường)
todayLocal(now?: Date): string              // "YYYY-MM-DD" theo giờ máy
monthOf(date: string): string               // "2026-12"
addMonths(month: string, n: number): string
monthRange(month: string): [string, string] // ngày đầu, ngày cuối (gồm cả hai)
newId(): string
stableId(key: string): string               // uuidv5, namespace hằng số
fold(s: string): string                     // chữ thường, bỏ dấu, đ -> d
```

- [x] **Bước 1:** Tạo khung, `base: '/so-tay/'`, script `dev`, `build`, `test` (`vitest run`), `check` (typecheck + lint + test).
- [x] **Bước 2:** Viết test, chạy để thấy FAIL:
```ts
test.each([
  ['45k', 45_000], ['12k5', 12_500], ['1tr', 1_000_000], ['1tr2', 1_200_000],
  ['1tr25', 1_250_000], ['1tr050', 1_050_000], ['1,5tr', 1_500_000], ['1.5 TR', 1_500_000],
  ['1.500.000', 1_500_000], ['1,500,000', 1_500_000], ['95000', 95_000],
  ['', null], ['0', null], ['-5k', null], ['1.5.0', null], ['1.50', null], ['abc', null],
  ['9999999999999', null],
])('parseVnd(%s)', (s, want) => expect(parseVnd(s)).toBe(want));

test('0h30 sáng ở VN vẫn là ngày hôm nay', () =>
  expect(todayLocal(new Date('2026-12-21T17:30:00Z'))).toBe('2026-12-22'));
test('qua năm', () => expect(addMonths('2026-12', 1)).toBe('2027-01'));
test('tháng 2 nhuận', () => expect(monthRange('2028-02')).toEqual(['2028-02-01', '2028-02-29']));
test('bỏ dấu', () => expect(fold('Đi Chợ')).toBe('di cho'));
```
- [x] **Bước 3:** Cài đặt. Quy tắc tiền: có `k`/`tr` thì `.` hoặc `,` là dấu thập phân, chữ số đứng sau `k`/`tr` được thêm 0 bên phải cho đủ 3 số. Không có hậu tố thì `.`/`,` là dấu ngăn nghìn và phải đúng nhóm 3 số.
- [x] **Bước 4:** `ci.yml` chạy `npm ci && npm run check && npm run build` cho mọi push. `deploy.yml` chạy khi push `main`: cùng các lệnh trên rồi `actions/upload-pages-artifact` + `actions/deploy-pages`. Kiểm tra lỗi thì không deploy.
- [x] **Bước 5: DỪNG.** Chủ dự án mở địa chỉ Pages trên iPhone, thấy trang chào. Commit `chore: khởi tạo dự án`.

### Task 2: Dữ liệu trên máy và lịch sử

**File:** `src/data/{types,db,repo,history,seed}.ts` và test (dùng `fake-indexeddb`).

**Tạo ra:**
```ts
// Dexie: categories 'id' | budgets 'id' | transactions 'id, occurred_on, category_id, bucket'
//        notes 'id, updated_at' | outbox '[table+id]' | history 'hid, [table+row_id+saved_at], saved_at'
//        files 'path' | stubs 'id, updated_at' | months '[path+month], month' | conflicts 'path' | meta 'key'
type Draft<T> = Omit<T, 'created_at' | 'updated_at' | 'deleted_at' | 'bucket'>;
putRow<K extends TableName>(table: K, draft: Draft<RowMap[K]>, opts?: { snapshot?: boolean }): Promise<RowMap[K]>;
softDelete(table: TableName, id: string): Promise<void>;
undelete(table: TableName, id: string): Promise<void>;
seedCategories(): Promise<void>;
onLocalWrite(cb: () => void): () => void;
listHistory(table: TableName, rowId: string): Promise<HistoryEntry[]>;   // mới trước
restoreVersion(table: TableName, row: Row): Promise<void>;
pruneHistory(limits?: { perRow: number; totalBytes: number; maxAgeDays: number }): Promise<void>;
```
`snapshot` mặc định `true`; trình soạn ghi chú truyền `false` giữa các mốc lưu ở A8.

- [x] **Bước 1:** Viết test, thấy FAIL: `ghi dòng, outbox và lịch sử cùng một giao dịch`; `lỗi giữa chừng thì không ghi gì`; `sửa 3 lần chỉ có 1 mục outbox và 3 bản lịch sử`; `tạo mới không sinh lịch sử`; `ghi lại y hệt không sinh lịch sử, không vào outbox`; `updated_at luôn tăng kể cả khi đồng hồ lùi`; `sửa ngày sang tháng khác không đổi bucket`; `khôi phục rồi khôi phục ngược lại ra đúng bản ban đầu`; `khôi phục dòng đã xóa thì dòng hiện lại`; `quá 30 bản thì xóa bản cũ nhất`; `lịch sử quá 3 ngày bị xóa, trừ dòng còn trong outbox`; `quá tổng dung lượng thì xóa bản cũ nhất của mọi dòng`; `seedCategories gọi 2 lần vẫn 12 danh mục và không đè danh mục đã sửa/xóa`.
- [x] **Bước 2:** Cài đặt, `npm run check` xanh, commit `feat: kho dữ liệu offline có lịch sử`.

### Task 3: Định dạng file và hợp nhất

**File:** `src/sync/{codec,merge}.ts` và test. Toàn bộ là hàm thuần, không gọi mạng.

**Tạo ra:**
```ts
pathOf(table: TableName, row: Row): string            // "transactions/2026-12.json", "notes/<id>.json"
tableOf(path: string): TableName | null               // null: file lạ, bỏ qua
encodeFile(rows: Row[]): string
decodeFile(path: string, text: string): Row[]         // sai cấu trúc -> ném BadFileError(path)
gitBlobSha(text: string): Promise<string>             // SHA-1 của "blob <số byte>\0<nội dung>"
pickWinner(local: Row, remote: Row): 'local' | 'remote' | 'same'
```

- [x] **Bước 1:** Viết test, thấy FAIL:
```ts
test('SHA khớp với git', async () => {
  expect(await gitBlobSha('')).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
  expect(await gitBlobSha('Đi chợ\n')).toBe('bae0eb75ab340769396446c018d34f8f78740f26');
});
```
  Kèm: `đảo thứ tự dòng và thứ tự khóa vẫn ra cùng file`; `ghi rồi đọc lại giống hệt, có tiếng Việt, emoji, xuống dòng, dấu ngoặc kép`; `sửa occurred_on từ 12/2026 sang 01/2027 vẫn ở transactions/2026-12.json`; `updated_at bằng nhau: đổi vai local/remote vẫn chọn cùng một nội dung`; `JSON hỏng, amount là chữ, amount số lẻ → BadFileError`; `trường lạ do bản app mới thêm được giữ nguyên khi ghi lại`.
- [x] **Bước 2:** Cài đặt, xanh, commit `feat: định dạng file và hợp nhất`.

### Task 4: Đồng bộ với GitHub

**File:** `src/sync/{github,engine,scheduler}.ts` và test, `e2e/smoke.ts`.

**Tạo ra:**
```ts
interface Remote {
  check(): Promise<{ isPrivate: boolean }>;
  head(): Promise<string>;
  tree(commit: string): Promise<Map<string, string>>;                       // path -> blob sha
  blob(sha: string): Promise<string>;
  commit(parent: string, files: Map<string, string>, message: string): Promise<string>;  // ném StaleHeadError
  versions(path: string, page: number): Promise<{ commit: string; date: number }[]>;
  fileAt(path: string, commit: string): Promise<string | null>;
}
class StaleHeadError extends Error {}  class AuthError extends Error {}
class RateLimitError extends Error { retryAt: number }
createGitHubRemote(cfg: { owner: string; repo: string; token: string }): Remote;
type SyncStatus = { state: 'idle'|'syncing'|'offline'|'waiting'|'error'|'needs-token'|'needs-update';
  pending: number; lastSyncedAt: number | null; progress?: { done: number; total: number }; message?: string; retryAt?: number };
createSyncEngine(db: AppDb, remote: Remote): { sync(): Promise<void>; getStatus(): SyncStatus;
  subscribe(cb: (s: SyncStatus) => void): () => void };
startScheduler(engine): () => void;
```

- [x] **Bước 1:** Viết `FakeRemote`: lưu cây file theo commit, `commit()` ném `StaleHeadError` khi `parent` không phải đầu nhánh, có móc để chèn thao tác giữa các bước.
- [x] **Bước 2:** Viết test engine với hai DB A và B dùng chung một `FakeRemote`, thấy FAIL:
  - `A thêm, B nhận`; `A xóa, B cũng thấy đã xóa`.
  - `A và B cùng thêm khoản trong một tháng, đẩy cùng lúc: cả hai khoản đều còn ở hai máy`.
  - `A và B cùng sửa một ghi chú offline: bản sau thắng ở cả hai máy, bản thua nằm trong lịch sử máy đã viết nó và trong conflicts/ trên GitHub`.
  - `sửa trong lúc đang gửi: bản mới còn trong outbox và lên ở lượt sau`.
  - `mất mạng sau khi GitHub đã nhận commit: đồng bộ lại không nhân đôi, không tạo commit rỗng`.
  - `đổi cả danh mục và khoản chi: nằm trong một commit`.
  - `chỉ 1 file đổi thì chỉ tải 1 blob`.
  - `một file hỏng: file khác vẫn đồng bộ, file hỏng không bị ghi đè`.
  - `StaleHeadError 5 lần: dừng, giữ outbox`; `AuthError: needs-token, dữ liệu còn nguyên`; `schema mới hơn: needs-update, không ghi gì`.
  - `gọi sync() 5 lần cùng lúc: tối đa 2 lượt chạy`.
- [x] **Bước 3:** Viết test `github.ts` với `fetch` giả: header `Authorization: Bearer`, `cache: 'no-store'` khi đọc; tiếng Việt qua base64 không hỏng; `truncated: true` → báo lỗi, không coi là file bị xóa; 422 khi PATCH → `StaleHeadError`; 401 → `AuthError`; 403 kèm `X-RateLimit-Remaining: 0` hoặc `Retry-After` → `RateLimitError`; body luôn có `force: false`; token không xuất hiện trong bất kỳ thông báo lỗi nào.
- [x] **Bước 4:** Cài đặt. Tải blob tối đa 6 luồng, có tiến độ. Lần đầu tạo `meta.json`. Thông điệp commit chỉ là `sync: <số> thay đổi`, không chứa nội dung.
- [x] **Bước 5: DỪNG: thử với GitHub thật.** `e2e/smoke.ts` đọc biến môi trường do chủ dự án tự đặt, trên một repo private **thử nghiệm** với token riêng: ghi, đọc lại, tạo xung đột thật, xem phiên bản cũ. Đạt mới làm tiếp, vì cả app dựa vào phần này. Commit `feat: đồng bộ GitHub`.

### Task 5: Dọn dữ liệu trên máy sau 3 ngày

**File:** `src/sync/cache.ts` và test; sửa `engine.ts`, `db.ts`.

**Tạo ra:**
```ts
const KEEP_DAYS = 3;
type NoteStub = Omit<Note, 'body' | 'items' | 'created_at'> & { snippet: string; stub: true };
interface MonthSummary { month: string; income: number; expense: number;
  days: { date: string; income: number; expense: number }[];
  categories: { category_id: string; kind: Kind; total: number; count: number }[] }
type Loaded<T> = { state: 'ready'; value: T } | { state: 'loading' } | { state: 'need-network' } | { state: 'missing' };
openNote(id: string): Promise<Loaded<Note>>;               // tải nếu thiếu, cập nhật last_used_at
openMonth(month: string): Promise<Loaded<Transaction[]>>;  // theo occurred_on
loadAll(onProgress?: (done: number, total: number) => void): Promise<void>;
makeStub(n: Note): NoteStub;   makeMonthSummary(month: string, rows: Transaction[]): MonthSummary;
purge(now: number, visible: Set<string>): Promise<{ files: number }>;   // visible: các path đang hiện
```
Khoản đã sửa ngày có thể nằm ở file của tháng khác. `months` vì vậy lưu theo từng cặp (file, tháng) và chỉ cho file đã dọn; `monthSummary(month)` cộng các phần đó với khoản còn trên máy, `openMonth` tải mọi file có chứa tháng đó. Danh sách ghi chú lấy từ `listNotes()`.

- [x] **Bước 1:** Viết test với `FakeRemote`, thấy FAIL:
  - `2 ngày 23 giờ chưa xóa; quá 3 ngày thì xóa; mở xem lại thì tính lại từ đầu`.
  - `còn trong outbox thì không xóa dù quá hạn`; `lượt đồng bộ lỗi thì không dọn`; `đang hiện trên màn hình thì không xóa`.
  - `sửa đúng lúc đang dọn: bản sửa không mất`.
  - `tháng có 50 khoản đã bị dọn, offline thêm 1 khoản, có mạng lại: GitHub có đủ 51 khoản`.
  - `như trên nhưng tải file cũ bị lỗi: không gửi file đó, khoản mới vẫn còn trong outbox`.
  - `khoản dời từ tháng 12 sang tháng 1: sau khi dọn, mở tháng 1 vẫn thấy, mở tháng 12 không thấy`.
  - `sau khi dọn: danh sách ghi chú, tổng tháng, báo cáo không đổi`.
  - `máy khác sửa ghi chú đã dọn: bản rút gọn cập nhật theo, nội dung vẫn không giữ lại`.
  - `mất mạng, mở ghi chú đã dọn: need-network, không hiện ghi chú trống`.
- [x] **Bước 2:** Cài đặt theo A10, xanh, commit `feat: dọn dữ liệu trên máy sau 3 ngày`.

### Task 6: Kết nối, khung app, PWA

**File:** `src/features/connect/ConnectPage.tsx`, `src/app/*`, `src/features/settings/{SettingsPage,SyncStatus,StoragePage}.tsx`, cấu hình `vite-plugin-pwa`, icon.

- [x] **Bước 1:** Test: `repo công khai thì từ chối kết nối và giải thích`; `token không bắt đầu bằng github_pat_ bị từ chối`; `thiếu quyền báo đúng quyền cần thêm`; `ngắt kết nối khi outbox còn mục thì cảnh báo số thay đổi sẽ mất`; `đổi sang repo khác khi máy đang có dữ liệu thì hỏi trước`; `scheduler gọi sync khi online, visibilitychange, 5 giây sau khi ghi`.
- [x] **Bước 2:** Màn hình kết nối: tài khoản, tên repo dữ liệu, token (ô che), ngày hết hạn (không bắt buộc). Kéo dữ liệu xong mới `seedCategories`. Còn 14 ngày trước hạn thì nhắc tạo token mới. Cho thay token mà không mất dữ liệu. Gọi `navigator.storage.persist()`.
- [x] **Bước 3:** PWA: `display: standalone`, tên `Sổ Tay`, `scope` và `start_url` là `/so-tay/`, icon 192/512/maskable và `apple-touch-icon` 180px. Lưu sẵn toàn bộ giao diện, **không** lưu phản hồi `api.github.com`. `registerType: 'prompt'`, có bản mới thì hiện "Có bản mới – Tải lại".
- [x] **Bước 4:** Khung giao diện theo A4, sáng/tối theo hệ thống và chọn tay được, chữ hệ thống, một màu nhấn, số tiền `tabular-nums`. Trang Dung lượng dùng `navigator.storage.estimate()`.
- [x] **Bước 5:** Playwright: ngắt mạng, tải lại trang → app và dữ liệu vẫn hiện. **DỪNG:** chủ dự án cài lên iPhone và kết nối trong **app đã cài** (kho của app tách với Safari). Commit `feat: kết nối và PWA`.

### Task 7: Ghi chú và hoàn tác khi soạn

**File:** `src/features/notes/{NotesPage,NoteCard,NoteEditor,ChecklistEditor,AutoTextarea,TrashPage}.tsx`, `src/features/notes/{filter,undoStack,noteDraft,colors}.ts` (`noteDraft` lo tự lưu và chọn bản khi hai máy cùng sửa), `src/app/Toast.tsx`.

**Tạo ra:**
```ts
filterNotes(notes: (Note | NoteStub)[], q: { text: string; label?: string; view: 'active'|'archived'|'trash' }):
  { pinned: (Note | NoteStub)[]; others: (Note | NoteStub)[] }                         // theo updated_at, mới trước
type Content = Pick<Note, 'kind' | 'title' | 'body' | 'items'>;
createUndoStack(initial: Content, max?: number): {           // mặc định 200 bước
  push(c: Content): void; undo(): Content | null; redo(): Content | null; canUndo: boolean; canRedo: boolean };
showUndo(message: string, undo: () => Promise<void>): void                           // 6 giây
```

- [x] **Bước 1:** Test tìm và lọc: `tìm "di cho" ra "Đi chợ"`; `tìm được chữ trong checklist và nhãn`; `lưu trữ và thùng rác không lẫn vào danh sách chính`; `ghi chú đã dọn vẫn hiện trong danh sách và tìm được theo tiêu đề`; `tìm toàn bộ nội dung thấy chữ ở cuối ghi chú đã dọn`.
- [x] **Bước 2:** Test hoàn tác: `gõ liền một mạch là một bước, ngừng 500 ms hoặc xuống dòng là bước mới`; `chọn một dòng rồi dán đè là một bước riêng, ↶ trả lại dòng cũ`; `tích, xóa, kéo mục checklist và đổi kiểu đều hoàn tác được`; `sau ↶ mà gõ tiếp thì ↷ bị xóa`; `xóa hoặc lưu trữ ghi chú rồi bấm Hoàn tác trên thanh báo thì ghi chú trở lại y nguyên`; `đang gõ dở bộ gõ tiếng Việt (compositionstart → compositionend) không tạo bước giữa chừng`.
- [x] **Bước 3:** Test tự lưu: `rời màn hình trước 500 ms vẫn lưu`; `ghi đè rồi đóng app ngay: mở lại, bản cũ có trong lịch sử`; `ghi chú mới còn trống thì không lưu`; `đồng bộ về khi đang gõ không làm mất chữ hay nhảy con trỏ`.
- [x] **Bước 4:** Cài đặt: 10 màu nền đạt tương phản ở cả sáng và tối, nhãn, ghim, lưu trữ, thùng rác (từ 23/12/2026 tự xóa sau 30 ngày, xem Bản 2.0), dạng lưới/danh sách. Checklist: Enter thêm dòng, Backspace ở dòng trống xóa dòng, kéo để sắp xếp, mục đã xong dồn xuống dưới.
- [x] **Bước 5:** Đang soạn mà có bản mới từ máy khác: giữ nội dung đang soạn, hiện "Ghi chú này vừa được sửa ở thiết bị khác" với **Giữ bản này** / **Lấy bản kia**; bản không chọn được cất vào lịch sử. Commit `feat: ghi chú`.

### Task 8: Lịch sử phiên bản

**File:** `src/lib/diff.ts`, `src/sync/oldVersions.ts`, `src/features/history/{HistoryPanel,DiffView}.tsx`, `src/features/notes/noteToText.ts`, gắn vào `NoteEditor`.

**Tạo ra:** `diffLines(before: string, after: string): { type: 'same' | 'add' | 'del'; text: string }[]` (thuật toán LCS theo dòng); `noteToText(n: Note): string` (checklist thành `☐ `/`☑ ` + nội dung).

- [x] **Bước 1:** Test:
```ts
test('ghi đè một dòng', () =>
  expect(diffLines('Gạo ST25 10kg\nTrứng', 'Gạo 5kg\nTrứng')).toEqual([
    { type: 'del', text: 'Gạo ST25 10kg' }, { type: 'add', text: 'Gạo 5kg' }, { type: 'same', text: 'Trứng' }]));
```
  Kèm: `khôi phục bản cũ xong, bản vừa bị thay nằm đầu lịch sử`; `bản do xung đột có nhãn "Từ thiết bị khác"`; `mất mạng: phần bản cũ trên GitHub hiện thông báo, phần trên máy vẫn dùng được`; `bản trên GitHub trùng nội dung bản trên máy chỉ hiện một lần`.
- [x] **Bước 2:** Bảng lịch sử: nhóm theo ngày, xem khác biệt so với **bản hiện tại**, nút **Khôi phục bản này** (có Hoàn tác) và **Chép dòng này**. Cuối danh sách có **Xem bản cũ hơn trên GitHub**, dùng `versions` và `fileAt`, 20 bản mỗi lần, gộp cả các file trong `conflicts/` của ghi chú đó. Commit `feat: lịch sử phiên bản`.

### Task 9: Ghi thu chi và danh mục

**File:** `src/features/money/{MoneyPage,TransactionForm,TransactionList}.tsx`, `src/features/money/summary.ts`, `src/features/settings/CategoriesPage.tsx`.

**Tạo ra:**
```ts
summarize(rows: Transaction[]): { income: number; expense: number; balance: number;
  byDay: { date: string; income: number; expense: number; rows: Transaction[] }[];   // ngày mới trước
  byCategory: { category_id: string; kind: Kind; total: number }[] }                 // lớn trước; bỏ dòng đã xóa
```

- [x] **Bước 1:** Test: `dòng đã xóa không tính`; `ngày cuối tháng vẫn tính`; `gõ 45k → hiện 45.000 ₫ → chọn Ăn uống → Lưu → có trong danh sách`; `thiếu tiền hoặc danh mục thì không lưu được`; `bấm Lưu hai lần nhanh chỉ tạo một dòng`; `xóa rồi Hoàn tác thì khoản trở lại y nguyên`; `sửa số tiền rồi Hoàn tác thì về số cũ`.
- [x] **Bước 2:** Thêm, sửa, xóa, chuyển tháng, tìm theo ghi chú và danh mục bằng `fold` (tháng đã dọn: theo A10). Danh mục trong form xếp theo số lần dùng trong tháng này và tháng trước, lấy từ `months`.
- [x] **Bước 3:** Quản lý danh mục: thêm, đổi tên/icon/màu, sắp xếp, xóa. Danh mục đã xóa vẫn hiện tên ở khoản cũ nhưng không chọn được cho khoản mới.
- [x] **Bước 4:** Playwright khung iPhone: thêm một khoản từ màn hình chính không quá 4 lần chạm, không tính gõ phím.
- [x] **Bước 5:** Gắn `HistoryPanel` (Task 8) vào `TransactionForm`: khoản thu chi có lịch sử tương tự ghi chú, hiện dạng "Số tiền: 45.000 ₫ → 54.000 ₫". Commit `feat: ghi thu chi`.

### Task 10: Ngân sách, lịch tháng, báo cáo

**File:** `src/features/money/{BudgetBar,MonthCalendar,ReportPage}.tsx`, `src/features/money/budget.ts`, `src/features/settings/BudgetsPage.tsx`.

**Tạo ra:** `budgetProgress(limit: number, spent: number): { percent: number; left: number; level: 'ok' | 'warn' | 'over' }`

- [x] **Bước 1:** Test: chi 79% → `ok`; 80% → `warn`; đúng 100% → `warn`, còn 0; 101% → `over`, `left` âm. Lịch: tháng 02/2027 bắt đầu thứ Hai chỉ cần 4 hàng.
- [x] **Bước 2:** Ngân sách tổng và theo danh mục chi, áp dụng cho mọi tháng.
- [x] **Bước 3:** Lịch tháng: mỗi ô hiện tổng thu và chi trong ngày, bấm vào thì mở danh sách và thêm khoản cho ngày đó.
- [x] **Bước 4:** Báo cáo: chi theo danh mục (thanh ngang kèm số tiền và %), thu và chi 12 tháng gần nhất, so với tháng trước. Vẽ bằng SVG/CSS. Bấm danh mục thì mở danh sách khoản. Commit `feat: ngân sách, lịch, báo cáo`.

### Task 11: Xuất dữ liệu, phát hành, nghiệm thu 1.0

**File:** `src/features/settings/{DataPage.tsx,backup.ts}`, `.github/workflows/release.yml`, `CHANGELOG.md`, `README.md`.

**Tạo ra:** `exportJson(): Promise<BackupFile>` với `BackupFile = { app: 'so-tay'; schema: 1; exported_at: string; data: { [K in TableName]: RowMap[K][] } }`; `restoreJson(file: unknown): Promise<{ restored: number }>`; `exportCsv(from: string, to: string): Promise<Blob>` (UTF-8 có BOM).

- [x] **Bước 1:** Xuất JSON/CSV gọi `loadAll` trước; mất mạng mà máy thiếu dữ liệu thì báo lỗi, không xuất file thiếu. Test: `có tháng đã dọn vẫn xuất đủ`; `xuất rồi khôi phục vào máy trống ra dữ liệu giống hệt, trừ updated_at`; `khôi phục đè bản đang có và bản bị đè nằm trong lịch sử`; `file sai định dạng không ghi gì`; `file xuất không chứa token`; `CSV: ô chữ bắt đầu bằng = + - @ được thêm dấu ' phía trước, cột tiền vẫn là số`.
- [x] **Bước 2:** `npm run release` dùng `commit-and-tag-version` (tự tăng version, ghi CHANGELOG, tạo tag) rồi `git push --follow-tags`. `release.yml` chạy khi có tag `v*`: kiểm tra, build, nén `dist`, tạo GitHub Release với nội dung từ CHANGELOG.
- [x] **Bước 3:** Thử với 36.500 khoản và 2.000 ghi chú bịa: mở app dưới 2 giây, cuộn không giật, ghi lại dung lượng thực tế vào A9.
- [x] **Bước 4: DỪNG: chủ dự án thử trên iPhone và máy tính.**
  - Chế độ máy bay: thêm khoản, tắt hẳn app, mở lại vẫn còn; có mạng thì web hiện khoản đó.
  - Sửa ở máy này, máy kia đang mở thấy trong khoảng 1 phút.
  - Ghi đè một dòng ghi chú, tắt app, hôm sau lấy lại được dòng cũ; sau 4 ngày vẫn lấy lại được từ GitHub.
  - Không đụng tới một ghi chú 4 ngày rồi mở app: ghi chú vẫn trong danh sách, bấm vào tải về được; dung lượng trong Cài đặt giảm.
  - (22/12/2026: chủ dự án báo đạt. Hai mục cần chờ hôm sau và sau 4 ngày thì chưa kiểm tra được trong ngày.)
  - Hai máy cùng offline, sửa cùng ghi chú, bật mạng: hai bên giống nhau, bản kia có trong lịch sử.
- [x] **Bước 5:** Rà code và toàn bộ lịch sử Git của repo công khai: không có token, email cá nhân hay dữ liệu thật.
- [x] **Bước 6:** README ghi: cài lên iPhone, tạo và thay token, thu hồi token khi mất máy, khôi phục dữ liệu, cách phát hành. Phát hành `v1.0.0`.

---

# PHẦN E. CÂU LỆNH GIAO VIỆC CHO AI

**Bắt đầu một phiên:**
```
Đọc docs/KE_HOACH.md, phần A và B, rồi làm Task tiếp theo chưa đánh dấu.
Viết test trước, chỉ làm trong phạm vi Task đó. Xong thì chạy npm run check,
đánh dấu vào kế hoạch, commit, và báo tôi trong 5 dòng: đã làm gì, test nào chạy,
tôi cần làm gì. Gặp mục DỪNG hoặc kế hoạch mâu thuẫn thực tế thì hỏi, đừng tự đoán.
```

**Kiểm tra lại (dùng phiên mới):**
```
Đọc docs/KE_HOACH.md phần A và B và Task N. Xem diff của Task N, tìm chỗ sai so với
kế hoạch, ưu tiên mất dữ liệu, trùng dữ liệu, sai tiền, lộ token. Chưa sửa, chỉ liệt kê
lỗi kèm cách tái hiện.
```
