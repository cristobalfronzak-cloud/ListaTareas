module.exports = {
  preset: 'jest-expo',
  testEnvironment: 'node',
  setupFiles: ['<rootDir>/__tests__/setup.js'],
  testMatch: ['<rootDir>/__tests__/**/*.test.js'],
  collectCoverageFrom: [
    '<rootDir>/App.js',
    '<rootDir>/App.styles.js',
    '<rootDir>/src/**/*.{js,jsx}',
    '!<rootDir>/src/**/__tests__/**',
    '!<rootDir>/src/**/*.test.js',
  ],
  coverageDirectory: '<rootDir>/coverage',
  coverageReporters: ['text', 'lcov'],
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@noble/hashes/.*))',
  ],
  clearMocks: true,
  restoreMocks: true,
  testTimeout: 30000,
};
