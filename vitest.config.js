import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  resolve: {
    preserveSymlinks: true,
  },
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{js,ts,jsx,tsx}'],
    // Node 25+ gắn localStorage toàn cục; không có --localstorage-file thì getter trả về undefined
    // và che localStorage của jsdom. Worker của Vitest không kế thừa execArgv của process cha.
    poolOptions: {
      threads: {
        execArgv: ['--no-experimental-webstorage'],
      },
    },
  },
})
