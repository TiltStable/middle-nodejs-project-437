// Hardcoded catalog stubs so the store renders before the database exists.
// The database step replaces these reads with queries and moves the data
// into migrations and seeding.

const money = (amount) => ({ amount, currency: 'RUB' });

const gpuCategory = { id: '1', slug: 'videokarty', name: 'Видеокарты' };
const cpuCategory = { id: '2', slug: 'processory', name: 'Процессоры' };

const gpu1 = {
  id: '101',
  slug: 'nvidia-geforce-rtx-4070',
  name: 'NVIDIA GeForce RTX 4070',
  description: 'Видеокарта для игры в 1440p с трассировкой лучей',
  price: money(54990),
  categoryId: gpuCategory.id,
  imageUrl: '/images/nvidia-geforce-rtx-4070.svg',
  available: true,
};

const gpu2 = {
  id: '102',
  slug: 'nvidia-geforce-rtx-4060-ti',
  name: 'NVIDIA GeForce RTX 4060 Ti',
  description: 'Энергoeffективная видеокарта для сборки начального уровня',
  price: money(39990),
  categoryId: gpuCategory.id,
  imageUrl: '/images/nvidia-geforce-rtx-4060-ti.svg',
  available: true,
};

const cpu1 = {
  id: '201',
  slug: 'amd-ryzen-7-7800x3d',
  name: 'AMD Ryzen 7 7800X3D',
  description: 'Игровой процессор с 3D V-Cache',
  price: money(36990),
  categoryId: cpuCategory.id,
  imageUrl: '/images/amd-ryzen-7-7800x3d.svg',
  available: false,
};

export const categories = [gpuCategory, cpuCategory];

export const products = [gpu1, gpu2, cpu1];

export const promos = [
  {
    id: 'p1',
    title: 'Игровой ПК мечты',
    text: 'Собери сборку с RTX 4070 — хватит на любую игру в 2K',
    product: gpu1,
  },
  {
    id: 'p2',
    title: 'Апгрейд за полчаса',
    text: 'Новый процессор — и старый компьютер оживает',
    product: cpu1,
  },
];
