// Hardcoded product/promo stubs: temporary until the catalog and homepage
// steps move these reads to the database. Categories already live in the
// database (migrations + seeding). The category ids here match the serial
// ids the seed creates, so the frontend category filter keeps working.

const money = (amount) => ({ amount, currency: 'RUB' });

const gpu1 = {
  id: '101',
  slug: 'nvidia-geforce-rtx-4070',
  name: 'NVIDIA GeForce RTX 4070',
  description: 'Видеокарта для игры в 1440p с трассировкой лучей',
  price: money(54990),
  categoryId: '1',
  imageUrl: '/images/nvidia-geforce-rtx-4070.svg',
  available: true,
};

const gpu2 = {
  id: '102',
  slug: 'nvidia-geforce-rtx-4060-ti',
  name: 'NVIDIA GeForce RTX 4060 Ti',
  description: 'Энергоэффективная видеокарта для сборки начального уровня',
  price: money(39990),
  categoryId: '1',
  imageUrl: '/images/nvidia-geforce-rtx-4060-ti.svg',
  available: true,
};

const cpu1 = {
  id: '201',
  slug: 'amd-ryzen-7-7800x3d',
  name: 'AMD Ryzen 7 7800X3D',
  description: 'Игровой процессор с 3D V-Cache',
  price: money(36990),
  categoryId: '2',
  imageUrl: '/images/amd-ryzen-7-7800x3d.svg',
  available: false,
};

export const products = [gpu1, gpu2, cpu1];

// Each promo points at an available product; no product appears twice
export const promos = [
  {
    id: 'p1',
    title: 'Игровой ПК мечты',
    text: 'Собери сборку с RTX 4070 — хватит на любую игру в 2K',
    product: gpu1,
  },
  {
    id: 'p2',
    title: 'Апгрейд начального уровня',
    text: 'RTX 4060 Ti — и старый компьютер оживает',
    product: gpu2,
  },
];
