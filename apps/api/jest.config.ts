import type { Config } from 'jest';

const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.spec\\.ts$',
  transform: {
    '^.+\\.(t|j)s$': 'ts-jest',
  },
  collectCoverageFrom: ['src/**/*.ts'],
  coverageDirectory: './coverage',
  testEnvironment: 'node',
  moduleNameMapper: {
    '^@vkshop/types$': '<rootDir>/../../packages/types/src',
    '^@vkshop/shared$': '<rootDir>/../../packages/shared/src',
    '^@vkshop/config$': '<rootDir>/../../packages/config/src',
  },
};

export default config;
