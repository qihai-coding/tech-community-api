import { defineConfig } from '@playwright/test'

export default defineConfig({
  timeout: 180_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://127.0.0.1:3000',
    actionTimeout: 15_000,
    navigationTimeout: 20_000
  }
})
