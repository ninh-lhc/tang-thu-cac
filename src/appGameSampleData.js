// Dữ liệu mẫu tĩnh cho khung UI Game.
// Chỉ phục vụ minh họa giao diện. Không phải dữ liệu đã lưu.

export const SAMPLE_GAMES = [
  {
    id: 'demo-arena',
    name: 'Đấu Trường Ảo',
    blurb: 'Kho mẫu: tướng, tháp và quân bài chiến đấu.',
    art: 'default',
    groups: [
      {
        id: 'nhan-vat',
        label: 'Nhân vật',
        cards: [
          { id: 'c1', name: 'Lan Hỏa', stats: ['ATK 72', 'HP 890'] },
          { id: 'c2', name: 'Thủy Văn', stats: ['ATK 58', 'HP 1040'] },
        ],
      },
      {
        id: 'tuong',
        label: 'Tướng',
        cards: [
          { id: 'c3', name: 'Huyền Giáp', stats: ['Cost 5', 'Rank A'] },
          { id: 'c4', name: 'Bão Lôi', stats: ['Cost 4', 'Rank B'] },
        ],
      },
      {
        id: 'thap',
        label: 'Tháp / Công trình',
        cards: [{ id: 'c5', name: 'Tháp Canh Đông', stats: ['DEF 120', 'Tầm 3'] }],
      },
      {
        id: 'quan',
        label: 'Quân',
        cards: [
          { id: 'c6', name: 'Lính Giáo', stats: ['Số lượng 8'] },
          { id: 'c7', name: 'Kỵ Binh', stats: ['Số lượng 4'] },
        ],
      },
      {
        id: 'vat-pham',
        label: 'Công cụ / Vật phẩm',
        cards: [{ id: 'c8', name: 'Bùa Tăng Tốc', stats: ['Hiệu lực 2 lượt'] }],
      },
    ],
  },
  {
    id: 'demo-expedition',
    name: 'Viễn Chinh Sao',
    blurb: 'Kho mẫu: nhân vật thám hiểm và công cụ.',
    art: 'alt',
    groups: [
      {
        id: 'nhan-vat',
        label: 'Nhân vật',
        cards: [{ id: 'e1', name: 'Thuyền Trưởng Ly', stats: ['Uy tín 9'] }],
      },
      {
        id: 'tuong',
        label: 'Tướng',
        cards: [{ id: 'e2', name: 'Đô Đốc Sao', stats: ['Hạm đội 3'] }],
      },
      {
        id: 'thap',
        label: 'Tháp / Công trình',
        cards: [{ id: 'e3', name: 'Trạm Quan Sát', stats: ['Radar +2'] }],
      },
      {
        id: 'quan',
        label: 'Quân',
        cards: [{ id: 'e4', name: 'Máy Bay Trinh Sát', stats: ['Tốc độ 6'] }],
      },
      {
        id: 'vat-pham',
        label: 'Công cụ / Vật phẩm',
        cards: [
          { id: 'e5', name: 'La Bàn Sao', stats: ['Độ bền 40'] },
          { id: 'e6', name: 'Hộp Nhiên Liệu', stats: ['+20 năng lượng'] },
        ],
      },
    ],
  },
];
