const crypto = require('node:crypto');

module.exports = {
  getRandomBytesAsync: jest.fn(async (length) => new Uint8Array(crypto.randomBytes(length))),
  randomUUID: jest.fn(() => crypto.randomUUID()),
};
