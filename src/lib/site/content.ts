/**
 * Nội dung chữ + món trưng bày của trang giới thiệu công ty (chumchumbakery.com — app/gioi-thieu).
 * Địa chỉ, SĐT, giờ nhận hàng, giá, ảnh lấy TRỰC TIẾP từ CSDL, không ghi ở đây.
 * Các đoạn văn bên dưới là bản viết sẵn — sửa lại cho đúng câu chuyện thật của tiệm.
 */
export const FOUNDED_YEAR = 2013;

export const SITE_CONTENT = {
  brand: 'Chum Chum Bakery',
  tagline: 'Bánh làm mỗi ngày',
  heroLead: 'Bánh mì, bánh ngọt và bánh sinh nhật, làm tại xưởng của tiệm ở Hà Nội.',

  /**
   * Ảnh trên trang = ảnh món trong Menu bán, chọn theo MÃ MÓN (món phải đang hiện trên web và có ảnh).
   * Mã không còn dùng được → trang tự lấy món khác có ảnh.
   */
  heroItem: 'BA486', // Cuộn Ngàn Lớp
  storyItem: 'BA299', // Quẩy Ngàn Lớp (cả khay)
  /** Món đầu tiên hiện to nhất */
  featured: ['BA302', 'BA285', 'BA166', 'BA05', 'BA453'],

  productsTitle: 'Bánh của tiệm',
  storyTitle: 'Làm bánh từ năm 2013',
  story: [
    'Chum Chum bắt đầu với một mong muốn giản dị: làm những chiếc bánh mà chính mình muốn mang về cho gia đình, tươi, vừa ngọt và làm trong ngày.',
    'Căn bếp nhỏ ngày đó nay đã thành xưởng bánh. Cách làm vẫn vậy: từng mẻ được làm mới và kiểm tra trước khi lên kệ, chữ trên bánh sinh nhật vẫn viết tay theo ý khách.',
  ],
};
