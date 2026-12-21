# Xây dựng Notifications API trên AWS Lambda trong 2 giờ

**Mục tiêu trong 120 phút** là có một Lambda TypeScript chạy được, PostgreSQL lưu dữ liệu thật và PR tự kiểm tra cả code lẫn gói Lambda. Portal tải A, lần kế tiếp không nhận lại A. Backoffice sửa A rồi tạo B, portal chỉ nhận B. Dùng luồng này làm tiêu chí hoàn thành.

Đề tuyển dụng yêu cầu code trong repository GitHub do ứng viên sở hữu, CRUD và API nhận mốc ISO cùng nằm trong một Lambda, có GitHub Actions để kiểm tra PR. Đề cho phép chọn database và không yêu cầu deploy AWS. Ví dụ này dùng API Gateway HTTP API v2, JWT, Node.js 24, PostgreSQL 16 và AWS SAM. Các lựa chọn đó có thể thay đổi theo hạ tầng của đội.

# Chạy thử trước khi tự viết

Giải nén bản mẫu, mở terminal trong thư mục có `package.json` và `template.yaml`. Cần Node.js 24, npm và Docker Compose. Mở Docker Desktop rồi chạy các lệnh sau. Trên máy đã có `.env.test`, giữ cấu hình test hiện tại nếu nó đúng.

```bash
node --version
docker compose version
npm ci
cp -n .env.test.example .env.test
docker compose up -d --wait postgres
npm run verify
```

**Kết quả cần thấy** gồm lint và TypeScript thành công, 17 unit test, 4 integration test, migration chạy được và dòng `Built Lambda OK`. Bộ test này chạy độc lập với tài khoản AWS. Muốn thử runtime Lambda bằng Docker, tiếp tục bước 6.

## Thử bằng Postman Desktop

Sau khi bật PostgreSQL như trên, chạy `npm run postman` và giữ terminal mở. Lệnh này chạy migration trên DB test, build code rồi mở HTTP tại `http://127.0.0.1:3000`. Nếu Docker Hub hết thời gian chờ và máy đã có image PostgreSQL 16, dùng `docker compose up -d --wait --pull never postgres` để bật lại database.

1. Chọn **Import** trong Postman và mở [collection Notifications API · Local](postman/Notifications.local.postman_collection.json). Không cần chọn Environment.
2. Chọn **Run collection** và chạy đủ 14 request theo thứ tự, một lượt. Collection tự lưu ID và `fetchedAt`. Nếu bấm Send từng bước, hãy bắt đầu từ 01 để có các biến cần thiết.
3. Xem bước 05 và 08. Lần tải tiếp theo bỏ qua A, sau khi sửa A và tạo B thì portal chỉ nhận B trong hai tin thử. Các phản hồi 401, 403, 400 và 404 đều là kết quả mong đợi. Collection xóa hai tin vừa tạo ở bước 12 và 13. Kết quả cả lượt là 26 kiểm tra đạt.

Muốn tự gửi request, chọn **Authorization → Bearer Token**. Nhập `local-portal` cho `GET /notifications` hoặc `local-admin` cho các route quản trị. Hai token này chỉ chọn dữ liệu xác thực giả lập trong script chạy trên máy. Handler và PostgreSQL chạy thật. Để thử bản đóng gói trong runtime Lambda, dùng SAM ở bước 6.

Nhấn Ctrl+C để dừng server. Nếu cổng 3000 bận, chạy `POSTMAN_PORT=3100 npm run postman` rồi đổi biến collection `notificationsLocalUrl` thành `http://127.0.0.1:3100`.

# 1. Tạo repo và chốt cách hiểu đề · phút 0–10

Để tự làm lại, tạo một thư mục riêng bên ngoài repo khác. Dùng bản mẫu đặt cạnh cửa sổ code để đối chiếu từng file. Nếu đã chạy bản mẫu thì bỏ qua lệnh khởi tạo bên dưới.

```bash
mkdir notifications-api
cd notifications-api
git init -b main
npm init -y
mkdir -p src migrations events scripts tests .github/workflows
npm install pg@8 zod@4
npm install -D typescript@5.9 @types/node@24 @types/aws-lambda @types/pg esbuild@0.27 vitest@4 @biomejs/biome@2
```

Chép phần `scripts` và `engines` từ `package.json` mẫu, cùng `tsconfig.json`, `.nvmrc` và `.gitignore`. Giữ `strict`, `noEmit` và `isolatedModules`. Commit lockfile do npm tạo. Để dùng chính xác phiên bản trong mẫu, lấy cả hai file `package*.json` từ mẫu rồi chạy `npm ci` thay cho hai lệnh cài thư viện.

Trong README, ghi giả định tạo là phát hành ngay, tin dành cho mọi người, lần đầu trả toàn bộ, sửa không phát lại, xóa hẳn. Nếu nâng mức cảnh báo cần phát lại, thống nhất quy tắc riêng với sản phẩm. Câu hỏi quyết định là người dùng cần nhận tin mới hay phải xác nhận đã đọc từng tin.

# 2. Dựng PostgreSQL và định nghĩa dữ liệu · phút 10–25

Tạo `compose.yaml`, `.env.test.example`, `scripts/test-db.mjs` và `scripts/migrate.mjs` theo mẫu. PostgreSQL 16 chỉ mở cổng local `127.0.0.1:55432`. Đặt tên database `notifications_test`. Các lệnh test đọc `TEST_DATABASE_URL` và từ chối địa chỉ ngoài local. Mỗi bộ integration test tự tạo schema riêng rồi xóa schema của nó.

Trong `migrations/001_notifications.sql`, tạo khóa chính UUID, CHECK cho `severity`, ba trường văn bản và hai cột `timestamptz(3)`. Tạo chỉ mục `(created_at, id)`. Trong `src/database.ts`, tạo pool khi có truy vấn đầu tiên và giữ pool ở phạm vi module. Mỗi môi trường Lambda có thể có pool riêng. Không lưu token, dữ liệu người dùng hay mốc tải trong biến toàn cục. Xem [AWS Lambda best practices](https://docs.aws.amazon.com/lambda/latest/dg/best-practices.html).

```bash
cp -n .env.test.example .env.test
docker compose up -d --wait postgres
npm run db:migrate:test
docker compose exec postgres psql -U notifications -d notifications_test -c '\d notifications'
```

**Kiểm tra** bảng có đúng bảy cột và chỉ mục. Migration chạy riêng trước khi phục vụ request. Không chạy DDL ở mỗi lần Lambda khởi động.

# 3. Viết luồng tạo và tải tin trước · phút 25–50

Trong `src/schemas.ts`, dùng `z.strictObject` cho bốn trường client được ghi. Chỉ nhận `info`, `warning`, `critical`. Kiểm tra chuỗi trống nhưng giữ thụt lề Markdown. Giới hạn độ dài trong bản mẫu là lựa chọn kỹ thuật. Từ chối `id`, `createdAt`, `updatedAt` do client gửi. Backend trả bảy trường đúng tên camelCase, thời gian ISO UTC.

```json
{
  "severity": "warning",
  "title": "Bảo trì hệ thống",
  "summary": "Portal tạm dừng lúc 02:00 UTC.",
  "content": "**Lưu công việc** trước 02:00 UTC."
}
```

Trong `src/repository.ts`, dùng `INSERT … RETURNING` cho POST. Với GET, lấy `fetchedAt` từ đồng hồ PostgreSQL trước khi đọc, rồi truyền `since` và `fetchedAt` qua tham số SQL. Nếu thiếu `since`, dùng `-infinity` của PostgreSQL. Dùng cùng độ chính xác mili giây ở hai đầu.

```sql
SELECT id, severity, title, summary, content,
       created_at AS "createdAt", updated_at AS "updatedAt"
FROM notifications
WHERE created_at > $1::timestamptz
  AND created_at <= $2::timestamptz
ORDER BY created_at, id
```

Trong `src/handler.ts`, nối POST và GET đầu tiên với repository. Trả `201` và thông báo đã tạo cho POST. GET trả `200` cùng `{ items, fetchedAt }` ngay cả khi rỗng. Giữ `fetchedAt` bên ngoài từng thông báo để không đổi hợp đồng frontend.

**Thử bằng một dòng thời gian.** Đã tải đến 09:00. Lúc 09:01 admin sửa A, lúc 09:02 đăng B. Gọi `GET /notifications?since=2026-12-19T09:00:00.000Z` lúc 09:03 thì chỉ nhận B. Portal lưu mốc server trả về theo tài khoản sau khi xử lý thành công. Nếu mất mạng, giữ mốc cũ và loại trùng theo ID khi thử lại. Dùng `URLSearchParams` để mã hóa dấu cộng trong múi giờ.

# 4. Hoàn thành sáu route và phân quyền · phút 50–75

Chọn HTTP API payload 2.0. Khai báo từng route trong `template.yaml` cùng trỏ về `NotificationsFunction`, rồi khớp `event.routeKey` trong handler. Giữ nguyên `{id}` trong route key và lấy UUID thực từ `event.pathParameters.id`. Xem [định dạng event của AWS](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-lambda.html).

| Route | Scope | Thành công |
| --- | --- | --- |
| `GET /notifications?since=…` | `notifications:read` | 200 · Tin mới và mốc tải |
| `POST /admin/notifications` | `notifications:manage` | 201 · Bản ghi mới |
| `GET /admin/notifications` | `notifications:manage` | 200 · Mới nhất trước |
| `GET /admin/notifications/{id}` | `notifications:manage` | 200 · Chi tiết |
| `PUT /admin/notifications/{id}` | `notifications:manage` | 200 · Thay bốn trường nội dung |
| `DELETE /admin/notifications/{id}` | `notifications:manage` | 204 · Không có body |

Đặt JWT authorizer tại API Gateway với issuer, audience và scope cho từng route. Handler chỉ dùng `requestContext.authorizer.jwt.scopes`, kiểm tra trước khi chạy SQL. Body sai hoặc ID sai định dạng trả 400, thiếu xác thực trả 401, thiếu quyền trả 403, UUID hợp lệ nhưng không có bản ghi trả 404. Lỗi 500 chỉ trả mã lỗi và request ID. Không ghi token, nội dung Markdown hay URL kết nối vào log.

Kiểm tra `isBase64Encoded` trước `JSON.parse`. Gán `updated_at` bằng đồng hồ DB khi PUT và giữ nguyên `created_at`. Client phải lọc HTML không an toàn khi render Markdown. Cấu hình CORS theo đúng origin của hai giao diện. CORS không thay thế phân quyền.

# 5. Viết test bắt được lỗi nghiệp vụ · phút 75–95

Tạo `events/get.json` và `events/create.json` theo định dạng HTTP API v2. Trong `tests/unit.test.ts`, dùng `satisfies` để TypeScript kiểm tra cấu trúc mẫu. Test quyền đọc trên cả năm route quản trị, JSON hỏng, ngày thiếu múi giờ và việc client cố ghi trường do server quản lý.

Trong `tests/integration.test.ts`, gọi trực tiếp `handler(event)` với PostgreSQL thật. Chỉ mô phỏng đầu vào API Gateway và danh tính. Kiểm tra CRUD, lần tải tiếp theo, hai tin cùng timestamp, hai múi giờ tương đương, dữ liệu không hợp lệ và trường hợp cập nhật không phát lại.

```bash
npm run lint
npm run typecheck
npm run test:unit
npm run test:integration
npm run build
npm run smoke
```

**Tự kiểm tra chất lượng test.** Tạm đổi `created_at > $1` thành `created_at >= $1`, chạy lại integration test. Test mốc bằng nhau phải thất bại. Khôi phục dấu `>` và chạy `npm run verify`. Phép thử này cho biết test thực sự phát hiện lỗi gửi trùng.

# 6. Đóng gói và gọi Lambda bằng Docker · phút 95–110

Cài [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) và mở Docker. File mẫu chọn `nodejs24.x`, ARM64, bộ nhớ 256 MB và timeout 10 giây. `EntryPoints: [src/handler.ts]` tạo `handler.js` với export `handler`, nên cấu hình là `Handler: handler.handler`. [esbuild không kiểm tra kiểu](https://docs.aws.amazon.com/lambda/latest/dg/lambda-typescript.html), vì vậy giữ bước `tsc --noEmit`.

```bash
sam --version
export AWS_DEFAULT_REGION=us-east-1
export AWS_EC2_METADATA_DISABLED=true
sam validate --lint
npm run sam:build
node scripts/check-package.mjs
npm run demo:sam
```

Đọc kết quả theo thứ tự. `sam validate --lint` kiểm tra template. `sam build` đóng gói code. `check-package.mjs` nạp bản build ở thư mục tạm cách xa `node_modules` và yêu cầu 401 nếu thiếu xác thực. `demo:sam` dùng [SAM Local Invoke](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/serverless-sam-cli-using-invoke.html) để gọi bản build bốn lần. Phải thấy 201 → 200 → 200 → 204 và `PASS: the item appears once`.

**Khi bị lỗi kết nối**, kiểm tra hai địa chỉ. Vitest chạy trên máy dùng `127.0.0.1:55432`. Lambda chạy trong Docker dùng `postgres:5432` qua `notifications-workshop_default`, được cấu hình trong `events/env.local.json`. Nếu sửa code, build lại trước khi gọi. Máy x86 cần hỗ trợ giả lập ARM64 hoặc chọn kiến trúc `x86_64` rồi build lại cho môi trường đích.

**Đọc log SAM.** Trong lúc thử, có lần runtime ghi `Failed to get next invocation` sau khi trả phản hồi. Kiểm tra đủ bốn mã, dữ liệu và mã thoát của lệnh. Nếu thiếu phản hồi hoặc lệnh thất bại, chạy riêng từng event để chẩn đoán. Các event có sẵn scope giả lập, nên bước này chưa chứng minh JWT authorizer trên AWS hoạt động.

# 7. Nộp bằng PR có thể kiểm chứng · phút 110–120

Đặt nội dung thư mục dự án ở gốc repo GitHub riêng của bạn. Đảm bảo `.github/workflows` ở đúng gốc. Nếu repo trống, tạo commit nền trên `main` trước, rồi đưa phần triển khai lên nhánh tính năng để có thay đổi cho reviewer xem. Không đưa `.env.test`, `node_modules`, `.aws-sam`, `dist` hoặc khóa AWS vào Git.

Trong `.github/workflows/ci.yml`, chạy `npm ci`, lint, typecheck, unit test, build, migration, integration test và smoke test trên [PostgreSQL service container](https://docs.github.com/en/actions/tutorials/use-containerized-services/create-postgresql-service-containers). Trong `sam.yml`, kiểm tra template và nạp gói Lambda độc lập. Cả hai workflow dùng `contents: read` và chạy trên PR cùng các lần push lên `main`.

**Trước khi gửi**, mở PR, ghi cách chạy, API mẫu, giả định và giới hạn. Xác nhận kết quả hai workflow ở tab Checks. Hết 120 phút thì dừng và nêu rõ bước nào còn chạy. Không cần dựng UI hay cấp tài nguyên AWS để hoàn tất phạm vi code của đề.

# Những điểm cần nói rõ khi phỏng vấn

- **Đã tải và đã đọc.** Một mốc ISO không cho biết người dùng đã đọc từng tin trên nhiều thiết bị. Nếu cần, thêm xác nhận theo người dùng và mã thông báo.
- **Ghi đồng thời.** Cửa sổ `(since, fetchedAt]` giảm rủi ro do lệch đồng hồ. Vẫn có thể bỏ sót tin commit muộn hoặc tạo trùng mili giây với mốc cũ. Nếu nghiệp vụ cần bảo đảm phát tin, cân nhắc nhật ký phát theo thứ tự commit hoặc xác nhận từng tin. Không dùng riêng ID tuần tự để suy ra thứ tự commit.
- **Quy mô và retry.** Bài tập giả định ít tin viết tay. Khi phân trang, cố định mốc trên và tiếp tục bằng cặp `(created_at, id)` đến trang cuối. POST hiện có thể tạo hai tin nếu retry. Có thể bổ sung khóa idempotency với ràng buộc duy nhất.
- **Trước production.** Kiểm tra JWT bằng token thật, CORS, IAM, VPC, TLS và kết nối RDS, cấp tối thiểu quyền SQL, giám sát lỗi và độ trễ. Đo số kết nối khi Lambda tăng đồng thời và cân nhắc [RDS Proxy](https://docs.aws.amazon.com/lambda/latest/dg/services-rds.html).

**Dọn môi trường.** Chạy `docker compose down` trong thư mục dự án khi xong. PostgreSQL mẫu dùng `tmpfs`, nên dữ liệu thử nghiệm sẽ mất khi container dừng. Lần chạy sau cần khởi động lại và chạy `npm run db:migrate:test` hoặc `npm run verify`.
