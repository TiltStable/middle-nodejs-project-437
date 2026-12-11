// Deterministic catalog data for seeding. The course checker relies on the
// properties of this set (see the requirements table of the database step):
// >=3 categories, >=12 products, >=2 per category, >=1 unavailable, >=1
// without an image, prices of different orders, >=2 pages at perPage 6,
// >=2 promos on available products with no product in two blocks.
// Ids come from serial on insert; slugs are the idempotency keys.

export const categories = [
  { slug: 'videokarty', name: 'Видеокарты' },
  { slug: 'processory', name: 'Процессоры' },
  { slug: 'materinskie-platy', name: 'Материнские платы' },
];

export const products = [
  // Видеокарты (5)
  {
    slug: 'nvidia-geforce-rtx-4070',
    name: 'NVIDIA GeForce RTX 4070',
    description: 'Видеокарта для игры в 1440p с трассировкой лучей',
    price: 54990,
    categorySlug: 'videokarty',
    imageUrl: '/images/nvidia-geforce-rtx-4070.svg',
    available: true,
  },
  {
    slug: 'nvidia-geforce-rtx-4060-ti',
    name: 'NVIDIA GeForce RTX 4060 Ti',
    description: 'Энергоэффективная видеокарта для сборки начального уровня',
    price: 39990,
    categorySlug: 'videokarty',
    imageUrl: '/images/nvidia-geforce-rtx-4060-ti.svg',
    available: true,
  },
  {
    slug: 'nvidia-geforce-rtx-4090',
    name: 'NVIDIA GeForce RTX 4090',
    description: 'Флагман для 4K и тяжёлой трассировки',
    price: 199990,
    categorySlug: 'videokarty',
    imageUrl: '/images/nvidia-geforce-rtx-4090.svg',
    available: false,
  },
  {
    slug: 'amd-radeon-rx-7800-xt',
    name: 'AMD Radeon RX 7800 XT',
    description: 'Много видеопамяти и высокая скорость растеризации в 1440p',
    price: 49990,
    categorySlug: 'videokarty',
    imageUrl: '/images/amd-radeon-rx-7800-xt.svg',
    available: true,
  },
  {
    slug: 'nvidia-geforce-rtx-5080',
    name: 'NVIDIA GeForce RTX 5080',
    description: 'Новое поколение: DLSS 4 и повышенная энергоэффективность',
    price: 119990,
    categorySlug: 'videokarty',
    imageUrl: null,
    available: true,
  },

  // Процессоры (5)
  {
    slug: 'amd-ryzen-5-7600x',
    name: 'AMD Ryzen 5 7600X',
    description: 'Шесть производительных ядер Zen 4 для игрового ПК',
    price: 19990,
    categorySlug: 'processory',
    imageUrl: '/images/amd-ryzen-5-7600x.svg',
    available: true,
  },
  {
    slug: 'amd-ryzen-7-7800x3d',
    name: 'AMD Ryzen 7 7800X3D',
    description: 'Игровой процессор с 3D V-Cache',
    price: 36990,
    categorySlug: 'processory',
    imageUrl: '/images/amd-ryzen-7-7800x3d.svg',
    available: false,
  },
  {
    slug: 'amd-ryzen-9-7950x',
    name: 'AMD Ryzen 9 7950X',
    description: 'Шестнадцать ядер для рабочих станций',
    price: 49990,
    categorySlug: 'processory',
    imageUrl: '/images/amd-ryzen-9-7950x.svg',
    available: true,
  },
  {
    slug: 'intel-core-i7-14700k',
    name: 'Intel Core i7-14700K',
    description: 'Двадцать ядер для игр и тяжёлых задач',
    price: 34990,
    categorySlug: 'processory',
    imageUrl: '/images/intel-core-i7-14700k.svg',
    available: true,
  },
  {
    slug: 'intel-core-i5-14600kf',
    name: 'Intel Core i5-14600KF',
    description: 'Разогнанный средний сегмент без встроенной графики',
    price: 24990,
    categorySlug: 'processory',
    imageUrl: null,
    available: true,
  },

  // Материнские платы (4)
  {
    slug: 'asus-prime-b650m-a',
    name: 'ASUS Prime B650M-A',
    description: 'Надёжная плата начального уровня под AM5',
    price: 12990,
    categorySlug: 'materinskie-platy',
    imageUrl: '/images/asus-prime-b650m-a.svg',
    available: true,
  },
  {
    slug: 'msi-mag-b760-tomahawk',
    name: 'MSI MAG B760 Tomahawk',
    description: 'Мощная подсистема питания под Intel',
    price: 17990,
    categorySlug: 'materinskie-platy',
    imageUrl: '/images/msi-mag-b760-tomahawk.svg',
    available: true,
  },
  {
    slug: 'gigabyte-x670-aorus-elite',
    name: 'Gigabyte X670 AORUS Elite',
    description: 'Топовая плата с PCIe 5.0 и WiFi 6E',
    price: 29990,
    categorySlug: 'materinskie-platy',
    imageUrl: '/images/gigabyte-x670-aorus-elite.svg',
    available: true,
  },
  {
    slug: 'gigabyte-b650-gaming-x',
    name: 'Gigabyte B650 Gaming X',
    description: 'Игровая плата среднего звена под AM5',
    price: 8990,
    categorySlug: 'materinskie-platy',
    imageUrl: null,
    available: true,
  },
];

export const promos = [
  {
    title: 'Игровой ПК мечты',
    text: 'Собери сборку с RTX 4070 — хватит на любую игру в 2K',
    productSlug: 'nvidia-geforce-rtx-4070',
  },
  {
    title: 'Апгрейд процессора',
    text: 'Ryzen 5 7600X — и старый компьютер оживает',
    productSlug: 'amd-ryzen-5-7600x',
  },
  {
    title: 'Фундамент сборки',
    text: 'ASUS Prime B650M-A — крепкая база под AM5',
    productSlug: 'asus-prime-b650m-a',
  },
];
