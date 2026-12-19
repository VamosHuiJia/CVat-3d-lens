# CVAT 3D Lens 2.3.0

Chỉnh hiển thị point cloud và chiếu cuboid 3D lên ảnh camera. Có bản **extension Chrome/Edge** và bản cài trực tiếp vào CVAT local. Các bộ calibration cài sẵn được đặt tên theo hướng trục.

## Mặt đất và góc Z

Mở **3D Tools → Mặt đất / góc Z**:

1. Chọn box. Chọn trục hướng lên và đơn vị tọa độ; chế độ tự động lấy trục có hướng ra màn hình trong hệ box đã khai báo ở tab chiếu. Chưa biết hệ trục thì tool yêu cầu chọn, không đoán +Z.
2. Bấm **Xem trước mặt đất**. Lưới xanh dùng một mặt phẳng cục bộ, không sửa nhãn. Bán kính mặc định 6 m, giới hạn dịch chuyển 2 m; sai số fit chỉ thể hiện độ khớp với điểm đã chọn, không phải độ chính xác mặt đất đo độc lập.
3. Kiểm tra lưới trong các view rồi bấm **Đặt box đang chọn sát đất**, hoặc bật **Tự bám đất khi hoàn tất vẽ/sửa box**. Chỉ tọa độ theo trục đứng đổi; giữ nguyên tâm ngang, kích thước, góc quay và thuộc tính. Dùng CVAT Undo/Save như bình thường.
4. Box khóa, hidden/outside, điểm đất quá ít/một phía hoặc dịch quá giới hạn sẽ được bỏ qua. Tự bám đất mặc định tắt, tắt lại khi đổi job/trang; chọn box, playback và xem trước không tự chỉnh nhãn. Một mặt phẳng không mô tả được đồng thời cầu vượt, bậc thang hoặc nhiều mặt đường.
5. **Đồng bộ góc Z** dành cho một track: lấy Euler Z tại frame đang chọn cho các keyframe đang hiện, giữ các giá trị khác. Chỉ gọi đây là yaw theo mặt đất khi trục Z là trục đứng. Có hộp xác nhận, Save trước, ghi vào CVAT server rồi reload; **Khôi phục góc Z** chỉ phục hồi những frame vẫn giữ góc đã đồng bộ. Bản khôi phục gần nhất lưu trong localStorage của website; không dùng Ctrl+Z cho thao tác ghi server này.

Ước lượng mặt đất và đồng bộ track dựa trên giao diện canvas/API đã có trong CVAT 2.84.0; cần thử trên bản CVAT thực tế trước khi dùng cho nhãn quan trọng. Kiểm tra tự động hiện dùng dữ liệu giả lập, không ghi nhãn vào CVAT đang chạy.

## Cài extension

1. Mở `chrome://extensions` hoặc `edge://extensions`, bật **Developer mode**.
2. Chọn **Load unpacked**, chọn thư mục `D:\AI_VinUni\tools\cvat-contrast\extension`.
3. Mở website CVAT, bấm extension **CVAT 3D Lens → Bật trên website CVAT này**, cấp quyền cho tên miền đó.
4. Mở job 3D; bấm **▦ 3D Tools** ở góc dưới bên phải.
5. Trong **Box → ảnh 2D**, bấm **Nạp JSON** để nạp calibration. Có thể nạp file đã **Xuất cấu hình** từ bản local để giữ cả calibration và phép đổi trục.

Gói nén: [cvat-3d-lens-extension.zip](cvat-3d-lens-extension.zip). Giải nén vào thư mục cố định rồi Load unpacked thư mục đó; giữ thư mục sau khi cài. Đây là bản cài thử, chưa phát hành trên Chrome Web Store/Edge Add-ons và chưa tự cài vào trình duyệt của bạn.

Extension không cần thay Docker/WSL hay quyền quản trị CVAT. Quyền áp dụng cho tên miền HTTP/HTTPS, gồm các cổng. Tự chạy lại khi tải trang; **Tắt trên website này** gỡ ở tab hiện tại và ngừng tự chạy. Các tab khác áp dụng sau khi tải lại. Nếu server đã có tool local, extension thay công cụ hiển thị trong tab để chỉ có một nút 3D Tools. Tắt extension rồi tải lại sẽ trở về bản local.

Extension dùng Manifest V3, activeTab, scripting và quyền tên miền tùy chọn. Script chạy trong MAIN world để đọc canvas.scene và getDrawnObjects() của CVAT. Tham khảo [Chrome: permissions](https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions) và [Scripting API](https://developer.chrome.com/docs/extensions/reference/api/scripting).

Dùng với CVAT local hoặc server từ xa có giao diện tương thích. Các bộ đọc canvas đã có cho CVAT 2.74.1 / 2.83.0 / 2.84.0-SAM3; cần kiểm tra lại khi nâng CVAT, không mặc định hỗ trợ mọi phiên bản hoặc CVAT cloud. Extension không gọi endpoint calibration của server; chưa nạp JSON thì contrast vẫn hoạt động, phần chiếu nhắc chọn calibration.

## Chọn hệ tọa độ box → ảnh 2D

1. Chọn/nạp **Calibration của dự án** đúng camera và dữ liệu.
2. Chọn **Hệ trục của box 3D** và **Hệ trục đầu vào của calibration**.
3. Đối chiếu hai sơ đồ, bấm **Áp dụng hai hệ trục**, kiểm tra hộp trên camera.

Mỗi danh sách có đủ **48 hệ trục vuông góc**: 6 hoán vị X/Y/Z × 8 cách đổi dấu, gồm 24 hệ tay phải và 24 hệ tay trái. Có x-trái/y-dưới/z-ra, x-phải/y-trên/z-ra, x-dưới/y-phải/z-ra; cả đảo Z và các trường hợp X/Y/Z hoán vị ra/vào màn hình. Không bao gồm góc quay tùy ý giữa các hệ.

Các hướng phải đọc từ **cùng một góc nhìn tham chiếu cố định**:

| Ký hiệu | Hướng tham chiếu | Khi nhìn từ trên xuống, phía tiến ở trên |
| --- | --- | --- |
| ← / → | Trái / phải | Trái / phải |
| ↑ / ↓ | Trên / dưới | Tiến / lùi |
| ⊙ / ⊗ | Ra / vào màn hình | Lên cao / xuống thấp |

Xoay camera 3D làm đổi hướng nhìn thấy trên màn hình, không đổi tọa độ box. Ảnh chụp không đủ xác định calibration hoặc hướng trục dữ liệu. Nếu dùng hướng vật lý tiến/trái/lên, đối chiếu theo góc nhìn từ trên xuống ở bảng.

Ví dụ box **x-dưới/y-phải/z-ra**, calibration **x-trái/y-dưới/z-ra**: tool tính **Xcal = -Ybox; Ycal = Xbox; Zcal = Zbox**. Nếu calibration đã chuyển sang hệ của box, chọn cùng một hệ ở hai bên để tránh đổi hai lần.

Phép đổi áp dụng cho tâm và toàn bộ tám góc, sau khi tính quay Euler XYZ theo CVAT:

**Góc box → đổi trục/dấu → nhân hệ số đơn vị → cộng độ dời gốc → extrinsic → intrinsic và méo ảnh.**

Trong **Nâng cao**, có thể chọn nguồn ±X/±Y/±Z cho ba trục đích, đơn vị (0.001 cho mm → m) và độ dời gốc theo đơn vị calibration. Ba trục đích phải dùng ba trục nguồn khác nhau. Sửa phép đổi thủ công xóa tên cặp hệ đã lưu nếu không còn mô tả phép đổi đó.

Lưu riêng theo **website + task** trong trình duyệt. Nạp/xuất JSON giữ calibration, tên hai hệ, đơn vị và độ dời. **Trở về tự động theo task** khôi phục mặc định bản local; với extension chưa có calibration mặc định, cần chọn lại bộ đã nạp. Các lựa chọn chiếu không sửa tọa độ, góc quay, kích thước hay nhãn trong CVAT.

## Calibration JSON

Dùng [calibration-template.json](calibration-template.json), thay các số minh họa bằng calibration thật:

- **name**: tên bộ calibration, nên ghi hướng trục.
- **coordinateSystem**: tùy chọn, mô tả hệ đầu vào của T, ví dụ up-left-out = x-trên/y-trái/z-ra. Ba hướng trong right, left, up, down, out, in nối bằng dấu "-", dùng đủ ba phương vuông góc. Khi cùng hệ, tool dùng thông tin này điền hai danh sách.
- **cameras**: tên camera tùy ý. Mỗi camera có **K** 3×3; **T** 3×4/4×4 từ hệ calibration sang camera quang học x-phải/y-xuống/z-tiến; **size** [rộng,cao] khi hiệu chuẩn; **D** [k1,k2,p1,p2,k3], cũng chấp nhận bốn hệ số nếu k3=0.
- **model**: brown hoặc pinhole; pinhole bỏ D. Ảnh đã sửa méo cần K tương ứng và D=0; fisheye/rational cần mô hình riêng.
- **aliases**: tên ảnh thay thế, ví dụ image_02. Không đoán khi nhiều camera cùng khớp.

Một bộ cameras dùng cho mọi tên frame. Nhiều bộ dùng sequences theo tên tùy ý, chọn **Sequence của ảnh**, hoặc thêm frameSequences ghép tên frame với sequence. Frame dạng s01f00 vẫn tự nhận diện.

Nạp được dạng gốc meta_info + calib hoặc dạng gộp s01/s02/...; cam_to_velo được đảo chiều. Giới hạn file 2 MB, 1–128 camera mỗi bộ, tối đa 256 sequence. File sai không thay cấu hình đang dùng.

Calibration phải khớp cảm biến, gốc tọa độ, độ phân giải và crop/sửa méo. Chọn hướng không tự tìm intrinsic/extrinsic hoặc bù góc quay tùy ý chưa biết.

## Hiển thị và dữ liệu

**3D contrast** chỉnh độ sáng, cỡ/màu điểm và nền; tắt Enhance 3D points để trở về gốc. **Box → ảnh 2D** chọn khung + tâm hoặc chỉ tâm, mọi box/chỉ box chọn, bật/tắt ID.

Xanh lá = box đã gán; cyan = đang chọn/vừa vẽ. Hidden/outside không chiếu. Overlay cập nhật khi sửa/chọn box, đổi frame, zoom/pan/resize; cắt theo viewport và biên ảnh. Dấu chiếu không xác nhận đúng/đã kiểm duyệt/đã Save, không xét che khuất.

Tool đọc file tại máy, không gửi ảnh, point cloud, nhãn hay calibration sang dịch vụ ngoài. Extension chạy cùng môi trường trang CVAT; localStorage thuộc website đó.

## Build và cài bản local

Sau khi sửa JavaScript gốc, chạy **build-extension.ps1** để đồng bộ sáu file dùng chung vào extension và tạo lại ZIP. Bấm Reload trong trang quản lý extensions; Save nhãn trước khi tải lại CVAT.

Bản local vẫn dùng **install.ps1**, với tham số Distribution, CvatDirectory, DataDirectory. Mặc định WSL Ubuntu và CVAT /home/huy/cvat-2.84.0-sam3; đường dẫn calibration mặc định trong script.

Installer dựng calibration theo sequence và [task-calibrations.json](task-calibrations.json), sao lưu assets/override trong .point-contrast-backups, mount read-only và chỉ tạo lại cvat_ui; giữ Compose/SAM3 hiện hành. Save rồi Ctrl+F5 để nhận bản mới. Gỡ bằng **install.ps1 -Remove**.

Manifest gắn task 86, 87, 89 trên máy này với calibration đã đối chiếu; tên hiển thị đều theo trục. Không dùng các task ID này trên server khác khi chưa đối chiếu. Thiếu sequence của task đã cấu hình thì không lấy calibration khác thay thế. Script khởi động CVAT/SAM3 đang dùng trên máy là D:\YOLO26\sam3\start.ps1, có nạp override của tool.

## Kiểm tra

Chạy trong thư mục cvat-contrast:

- node --test tests/projection-config.test.cjs tests/extension.test.cjs
- node --test tests/ground-math.test.cjs tests/yaw-sync.test.cjs
- python -m unittest discover -s tests -p test_projection.py -v
- node tests/run-viewer-tests.cjs
- node tests/run-extension-smoke.cjs

Build extension trước khi kiểm tra. Giao diện cần Playwright; có thể đặt CVAT_TEST_PLAYWRIGHT_MODULE và CVAT_TEST_BROWSER trỏ tới bản đã cài. Bao gồm 2.304 cặp hệ trục, nạp/xuất/lưu theo task, quyền website của popup, phép chiếu và bố cục CVAT 2.84. Dùng dữ liệu giả lập; chưa xác nhận trên bộ ảnh đính kèm vì chưa có calibration tương ứng.

Kiểm tra smoke tải gói Manifest V3 trong Chromium thật bằng profile tạm, thêm quyền localhost và worker chỉ trong bản sao phục vụ kiểm tra. Xác nhận MAIN world, phép chiếu, lưu sau reload, không lặp nút khi nạp lại và gỡ đăng ký script. Luồng xin quyền từ popup được kiểm tra riêng bằng API giả lập; chưa thao tác hộp cấp quyền trong trình duyệt của người dùng.

