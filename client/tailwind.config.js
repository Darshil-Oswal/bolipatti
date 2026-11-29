/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        bp: {
          cream: '#F7F6F2',
          navy: '#0D1B2A',
          slate: '#5C6B7A',
          emerald: '#00995D',
          emeraldBright: '#10B981',
          mint: '#E3F5EC',
          mintText: '#065F46',
          amberSoft: '#FCD34D',
          amberBg: '#FEF3C7',
          amberText: '#92400E',
          border: '#E6E4DD',
        },
      },
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans"',
          '"Noto Sans Devanagari"',
          'system-ui',
          '-apple-system',
          'sans-serif',
        ],
      },
      boxShadow: {
        phone: '0 20px 60px -15px rgba(13, 27, 42, 0.14)',
        card: '0 4px 20px -2px rgba(13, 27, 42, 0.06)',
        mic: '0 12px 32px -4px rgba(0, 153, 93, 0.42)',
      },
    },
  },
  plugins: [],
};
