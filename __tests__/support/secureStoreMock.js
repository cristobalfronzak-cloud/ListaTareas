const items = new Map();

module.exports = {
  WHEN_UNLOCKED: 'WHEN_UNLOCKED',
  isAvailableAsync: jest.fn(async () => true),
  getItemAsync: jest.fn(async (key) => items.get(key) ?? null),
  setItemAsync: jest.fn(async (key, value) => { items.set(key, value); }),
  deleteItemAsync: jest.fn(async (key) => { items.delete(key); }),
  __items: items,
};
