import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        vk: {
          blue: '#0B63F6',
          cyan: '#00B8D9',
          amber: '#FF8A00',
          magenta: '#D91B7A',
          ink: '#0F172A',
        },
      },
    },
  },
  plugins: [],
};

export default config;
