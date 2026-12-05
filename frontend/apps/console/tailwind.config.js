/** @type {import('tailwindcss').Config} */
module.exports = {
  presets: [require('@mechware/config/tailwind.preset.js')],
  content: [
    './src/**/*.{js,ts,jsx,tsx,mdx}',
    // only the source: the package's node_modules must not be scanned (slow, and Tailwind warns)
    '../../packages/ui/src/**/*.{js,ts,jsx,tsx,mdx}',
    '../../packages/ui/index.ts'
  ]
};
