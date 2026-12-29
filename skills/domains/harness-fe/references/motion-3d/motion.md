# Motion — tham chiếu dùng ngay

Nguồn đã gộp: `impeccable/reference/animate.md`, `emil-design-eng/SKILL.md`, `gsap-skills/references/motion.md`, `scroll-world/SKILL.md`.
Khi các nguồn lệch nhau, thứ tự ưu tiên là **impeccable > emil > gsap**. Lựa chọn cụ thể ghi ở mục 7.

## 0. Quyết định trước khi code

- Chỉ animate khi chuyển động giúp người dùng làm một trong các việc sau: **xác nhận thao tác**, **thấy rõ state/quan hệ không gian**, **giữ mạch khi điều hướng hoặc đổi layout**, **hướng sự chú ý vào một khoảnh khắc đáng giá**. Nếu lý do duy nhất là "cho đẹp" thì không animate. (nguồn: impeccable)
- Thao tác lặp hơn 100 lần/ngày (command palette, phím tắt) thì **không animate**. Lặp vài chục lần/ngày (hover, điều hướng list) thì giảm mạnh. Modal/drawer/toast dùng mức chuẩn. Onboarding hoặc lúc ăn mừng mới được thêm "delight". (nguồn: emil-design-eng)
- **Không animate hành động khởi tạo từ bàn phím.** (nguồn: emil-design-eng)
- Viết "motion thesis" 4 dòng trước khi code: Focal moment (tối đa 1) / Continuity / Feedback / Budget. Fade-and-rise chung chung không được tính là thesis. (nguồn: impeccable)
- Theo mode: trang **Operate/Read** (app, dashboard, docs) chỉ dùng motion cho feedback và state, không có màn dàn dựng khi load trang. Trang **Persuade** (landing) được có 1 chuỗi focal và tối đa 2–3 scroll scene. (nguồn: impeccable, gsap-skills)

## 1. Duration theo loại tương tác

| Tương tác | Duration | Ghi chú |
|---|---|---|
| Press feedback (`:active`) | 100–160ms | Mặc định 140ms (nguồn: emil, gsap) |
| Hover đổi màu/contrast | 150–200ms | Mặc định 180ms, easing `ease` (nguồn: gsap) |
| Hover làm phần tử dịch chuyển (arrow, label roll) | 240–300ms | (nguồn: gsap) |
| Tooltip, popover nhỏ | 125–200ms | (nguồn: emil) |
| Dropdown, select, menu | 150–250ms | 180ms có cảm giác nhanh hơn 400ms (nguồn: emil) |
| Routine state change | 150–300ms | **Trần cho UI thường: 300ms** (nguồn: impeccable, emil) |
| Modal, drawer, overlay, view transition | 300–500ms | (nguồn: impeccable; emil cho 200–500) |
| Focal entrance được dàn dựng (hero) | 500–800ms | **Trần cứng 800ms** cho mọi animation theo thời gian (nguồn: impeccable) |
| Scroll-scrubbed | không có duration | Scroll đóng vai trò easing, dùng `linear` (nguồn: gsap) |
| Exit | ~70% thời gian enter | Exit luôn nhanh hơn enter (nguồn: impeccable, gsap) |
| Hold-to-confirm (hold-to-delete) | nhấn 2s `linear`, nhả 200ms ease-out | Chậm ở chỗ người dùng đang quyết định, nhanh ở chỗ hệ thống phản hồi (nguồn: emil) |

## 2. Easing tokens (cubic-bezier thật)

```css
:root {
  --ease-out:    cubic-bezier(0.16, 1, 0.3, 1);    /* expo-out: enter/arrive, mặc định (impeccable) */
  --ease-out-ui: cubic-bezier(0.23, 1, 0.32, 1);   /* quint-ish: UI ngắn <300ms (emil) */
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);  /* di chuyển/morph khi đang hiển thị (emil) */
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);   /* drawer/sheet kiểu iOS (emil) */
  --ease-soft:   cubic-bezier(0.33, 1, 0.68, 1);   /* scale/drift chậm trên ảnh lớn (gsap) */
  --t-press: 140ms; --t-hover: 180ms; --t-ui: 240ms; --t-overlay: 360ms; --t-focal: 700ms;
}
```

Chọn easing theo cây quyết định (nguồn: emil-design-eng):
- Enter/exit: `--ease-out` (bắt đầu nhanh nên có cảm giác phản hồi tức thì).
- Di chuyển/morph trên màn hình: `--ease-in-out`.
- Hover đổi màu/opacity: `ease`.
- Chuyển động liên tục (marquee, progress, scroll-scrub): `linear`.
- **Cấm `ease-in` cho UI**: chuyển động trễ ngay ở frame đầu, đúng lúc mắt người dùng đang nhìn.
- Không dùng `ease`/`ease-out` mặc định của CSS cho chuyển động dịch chuyển vì quá yếu. Dùng custom curve.

## 3. Spring config (Framer Motion / Motion)

| Ngữ cảnh | Config | Nguồn |
|---|---|---|
| UI mặc định (panel, layout, toggle) | `{ type: "spring", duration: 0.35, bounce: 0 }` | emil (bounce mặc định nên là 0) |
| Phần tử nhỏ/nhanh (chip, badge) | `{ type: "spring", duration: 0.25, bounce: 0 }` | emil |
| Drag-to-dismiss, gesture vật lý | `{ type: "spring", duration: 0.5, bounce: 0.15 }` (bounce trong khoảng 0.1–0.3) | emil |
| Dạng vật lý (khi cần velocity) | `{ type: "spring", stiffness: 400, damping: 40, mass: 1 }` | tổng hợp; tránh `stiffness:100, damping:10` vì nảy nhiều |

- Ưu tiên spring cho các thứ người dùng **kéo/ném**, vì spring giữ được velocity khi bị interrupt. Với enter/exit đơn giản thì CSS transition là đủ. (nguồn: emil)
- Overscroll/kéo quá biên: thêm damping, kéo càng xa phần tử càng nhích ít. (nguồn: emil)

## 4. Giá trị transform cụ thể

| Trạng thái | Giá trị | Nguồn |
|---|---|---|
| Press button | `scale(0.97)`, `transition: transform 140ms var(--ease-out-ui)` | emil |
| Hover card/ảnh (chỉ trên pointer fine) | `scale(1.02)`–`scale(1.05)` cho ảnh nằm *trong* frame `overflow: clip`; card dùng `translateY(-2px)` | emil, gsap |
| Enter popover/modal | từ `scale(0.95); opacity: 0` → `scale(1); opacity: 1` | emil |
| **Không bao giờ** | `scale(0)`. Sàn là `scale(0.9)` | emil |
| Section entrance (landing) | `translateY(16px–32px)` + opacity, chạy 1 lần | gsap |
| List item enter | `translateY(8px)` + opacity | tổng hợp từ emil |
| Parallax ảnh | hành trình < 8% kích thước phần tử, ảnh để 106–110% trong frame | gsap |
| Blur-in | tối đa `blur(8px)`, ≤600ms, gỡ sau khi đã settle, **cấm trên body text** | gsap |
| `transform-origin` | đặt ở vị trí trigger (dropdown mở từ nút, không mở từ tâm) | emil |

**Stagger**
- List UI: 30–80ms giữa các item. (nguồn: emil)
- Section landing: 60–90ms. Dòng chữ: 75–120ms. Ký tự (chỉ heading ngắn): 20–40ms. (nguồn: gsap)
- **Tổng delay cả chuỗi ≤ 500ms**: impeccable yêu cầu có trần ("cap the total delay"), con số 500ms do bản gộp này chọn.
- Không chặn interaction trong lúc stagger đang chạy. (nguồn: emil)

## 5. Checklist kỹ thuật

- [ ] **Mặc định chỉ animate `transform` + `opacity`.** `clip-path`, `filter`, `blur`, `box-shadow` chỉ được dùng khi có lý do và giới hạn trong vùng nhỏ, cô lập. (nguồn: impeccable)
- [ ] **Cấm animate** `width`, `height`, `top`, `left`, `margin`, `padding`. Thay bằng FLIP, `transform` hoặc `grid-template-rows: 0fr → 1fr` cho accordion. (nguồn: impeccable, gsap)
- [ ] **Cấm `transition: all`**. Ghi rõ từng property: `transition: transform 200ms var(--ease-out), opacity 200ms var(--ease-out)`. (nguồn: emil)
- [ ] **`prefers-reduced-motion`**: bỏ hoặc giảm chuyển động không gian (translate/scale/parallax/scrub), **giữ** opacity/màu và feedback mang nghĩa. Reduced không có nghĩa là bằng 0. (nguồn: impeccable, emil)
  ```css
  @media (prefers-reduced-motion: reduce) {
    .panel { transition: opacity 200ms ease; transform: none; }
  }
  ```
  React: `const reduce = useReducedMotion(); const x = reduce ? 0 : "-100%";`. GSAP: `gsap.matchMedia()` với `(prefers-reduced-motion: no-preference)`.
- [ ] **Mặc định nội dung phải hiển thị**: hidden state chỉ áp dụng dưới `html.js` (thêm bằng một inline script 1 dòng) **và** bên trong `prefers-reduced-motion: no-preference`. Script lỗi thì trang không bị trắng. (nguồn: gsap, impeccable)
- [ ] **`will-change`**: chỉ bật ngay trước animation đã biết trước và gỡ sau khi xong. Không đặt cố định trong CSS cho hàng loạt phần tử. (nguồn: impeccable)
- [ ] **Tránh layout thrash**: không xen kẽ đọc `getBoundingClientRect`/`offsetHeight` với ghi style trong cùng frame. Đọc hết trước rồi ghi sau (FLIP). Khi drag, cập nhật `transform` trực tiếp trên phần tử, không đổi CSS variable ở parent vì sẽ recalc style cho toàn bộ con. (nguồn: emil)
- [ ] **Interrupt**: UI có thể bị bấm liên tục (toggle, toast, menu) phải dùng **CSS transition** (retarget được giữa chừng), không dùng `@keyframes` (chạy lại từ 0). Logic động/có velocity thì dùng spring hoặc WAAPI. (nguồn: emil, impeccable)
- [ ] **Hover chỉ trên thiết bị có hover thật**: `@media (hover: hover) and (pointer: fine) { ... }`. (nguồn: emil)
- [ ] Hover phải **tăng** contrast, không giảm. Không đổi `font-weight` khi hover vì gây reflow. (nguồn: gsap)
- [ ] Loop không thiết yếu (marquee, video) phải dừng khi ra khỏi viewport hoặc khi tab bị ẩn, và có nút pause. (nguồn: impeccable, gsap)
- [ ] Reveal khi scroll: dùng IntersectionObserver hoặc ScrollTrigger, **chạy 1 lần**, không replay khi phần tử vào lại viewport, không gắn `scroll` listener thô. (nguồn: gsap)
- [ ] `animation-timeline: view()` bên trong frame `overflow: hidden` sẽ không chạy. Dùng `overflow: clip` hoặc `view-timeline-name`. (nguồn: gsap)
- [ ] Debug: chạy chậm 2–5x (DevTools Animations panel) để soi lỗi ở frame đầu/cuối. Đo trên thiết bị thật, đừng mặc định "dùng transform là sẽ mượt". (nguồn: emil, impeccable)

## 6. Chọn công cụ

| Nhu cầu | Công cụ | Lý do |
|---|---|---|
| Hover, press, state toggle, enter/exit đơn giản | **CSS transition** | Chạy off-main-thread, interrupt được, không thêm dependency (nguồn: emil, impeccable) |
| Chuỗi cố định, có giới hạn (loader, load sequence ≤1.2s) | **CSS `@keyframes`** | Đã định trước, vẫn mượt khi main thread đang bận (nguồn: emil, gsap) |
| Cần điều khiển bằng JS nhưng không muốn thêm lib (clip-path động, sequence ngắn) | **WAAPI** `el.animate()` | Có hardware acceleration và interrupt được (nguồn: emil) |
| React: layout animation, shared element, exit (`AnimatePresence`), gesture/drag | **Framer Motion (Motion)** | Spring + velocity + interrupt. Lưu ý: chạy bằng rAF nên rớt frame khi main thread bận (nguồn: emil) |
| Đổi route/state cần giữ mạch | **View Transitions API** | Shared-element gốc của trình duyệt, có fallback tức thì (nguồn: impeccable, gsap) |
| Progress/parallax nhẹ gắn với scroll | **CSS scroll-driven** (`animation-timeline: view()/scroll()`) | Linear, không cần JS. Bắt buộc có `@supports` fallback (nguồn: gsap, impeccable) |
| Timeline phức tạp, pin/sticky stage, scrub nhiều lớp, split text (landing Persuade) | **GSAP + ScrollTrigger** | Chỉ khi quan hệ với scroll mang nghĩa. Dùng `gsap.matchMedia()` cho reduced-motion và breakpoint (nguồn: gsap, scroll-world) |
| Sticky scene nhiều chương | `position: sticky` stage cao `(hold + 1) * 100vh` + timeline scrub | Không hijack wheel scroll gốc (nguồn: scroll-world) |
| Smooth-scroll (Lenis) | **Mặc định: không dùng** | Chỉ thêm khi landing đã có GSAP scrub. Lerp 0.1–0.14, tắt trên touch và khi reduced-motion (nguồn: gsap; impeccable cấm thêm dependency khi không cần) |

Quy tắc: **không thêm dependency cho hiệu ứng mà stack hiện tại đã làm gọn được.** Project đã có motion lib thì dùng tiếp lib đó. (nguồn: impeccable)

## 7. AI slop về motion: cấm

1. Cùng một fade-and-slide-up, cùng timing, áp cho **mọi** block/section. Đây là dấu hiệu dễ nhận ra nhất của trang do máy sinh. (nguồn: gsap, impeccable)
2. Biến mỗi section khi scroll tới thành một list có stagger. (nguồn: impeccable)
3. Hover lift + shadow tràn lan trên mọi card mà không có thesis. (nguồn: impeccable)
4. Easing `bounce`/`elastic`/overshoot dùng theo phản xạ, trên UI thường. (nguồn: impeccable, gsap)
5. `scale(0)` → `scale(1)` cho popover/modal. (nguồn: emil)
6. `transition: all 300ms` hoặc `ease-in` cho UI. (nguồn: emil)
7. Feedback/UI kéo dài > 300ms. Màn dàn dựng khi load trên app/dashboard bắt người dùng phải chờ. (nguồn: emil, impeccable)
8. Nội dung bị ẩn đến khi JS chạy (`opacity:0` không có fallback), reveal không bao giờ fire để lại một dải trắng. (nguồn: gsap, impeccable)
9. Animate thuộc tính layout (`width/height/top/left/margin`). (nguồn: impeccable, gsap)
10. Parallax/scroll-jack/hijack wheel. Pin ngang dài hơn 3 màn hình mà không hỗ trợ keyboard. (nguồn: gsap)
11. Animation cho thao tác bàn phím hoặc command palette. (nguồn: emil)
12. Scramble/decode text, typewriter, gradient chạy liên tục, glow pulse vô hạn chỉ để trang trí. (nguồn: gsap, impeccable)
13. Blur-in trên body text. Split theo ký tự cho đoạn văn dài. (nguồn: gsap)
14. Stack nhiều kỹ thuật (blur + parallax + tilt + glow) trên cùng phần tử để làm màu. (nguồn: impeccable)
15. Bỏ qua `prefers-reduced-motion`, hoặc tắt sạch mọi motion kể cả feedback mang nghĩa. (nguồn: impeccable)
16. Enter và exit cùng tốc độ. (nguồn: emil)

## 8. Mâu thuẫn giữa nguồn và lựa chọn

| Chủ đề | Các nguồn nói | Đã chọn |
|---|---|---|
| Curve ease-out chính | impeccable `0.16,1,0.3,1`; emil `0.23,1,0.32,1`; gsap `0.22,1,0.36,1` (+ expo cho ≥800ms) | Mặc định impeccable (expo). Curve của emil giữ làm `--ease-out-ui` cho UI <300ms. Bỏ curve của gsap. |
| Trần duration | emil: UI <300ms; impeccable: focal ≤800ms; gsap: reveal 600–1000ms, mở ảnh 1100–1600ms | Theo impeccable: trần 800ms. Các số >800ms của gsap chỉ dùng được dưới dạng scroll-scrub (không có duration). |
| Thuộc tính được animate | emil: nghiêng hẳn về transform/opacity; impeccable: cho phép blur/clip/filter nếu có giới hạn | Theo impeccable: mặc định transform/opacity, các thuộc tính khác chỉ trong vùng cô lập. |
| Quota motion | gsap: trang có dưới 8 phần tử chuyển động là fail; impeccable: không animate chỉ vì vùng đó có mặt | Theo impeccable: **bỏ quota**. |
| `ease-in` khi exit | gsap: `--ease-exit` (ease-in) cho phần tử rời đi hẳn; emil: cấm ease-in cho UI | Theo emil: exit vẫn dùng ease-out, chỉ cần nhanh hơn enter. |
| Bounce | emil: 0.1–0.3 cho drag; gsap: cấm; impeccable: "không dùng theo phản xạ" | Mặc định bounce 0. Chỉ gesture vật lý (drag-dismiss) được 0.1–0.2. |
| Stagger | emil 30–80ms; gsap 50–120ms tùy loại; impeccable: có trần tổng | App dùng mức của emil, landing dùng mức của gsap. Tổng ≤500ms. |
| Smooth-scroll Lenis | gsap: tùy chọn; impeccable: không thêm dependency khi không cần | Mặc định tắt. |
