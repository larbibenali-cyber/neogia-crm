/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: '#4527EA',
          50: '#F1EEFE',
          100: '#E3DDFD',
          200: '#C7BBFB',
          300: '#AB99F9',
          400: '#8F77F5',
          500: '#6B4FF0',
          600: '#4527EA',
          700: '#3620BB',
          800: '#28188C',
          900: '#1A105D',
        },
        slate2: {
          DEFAULT: '#8D9AB0',
          50: '#F5F6F8',
          100: '#EBEDF1',
          200: '#D3D8E0',
          300: '#BBC2CF',
          400: '#A3ACBF',
          500: '#8D9AB0',
          600: '#6E7C95',
          700: '#556076',
          800: '#3D4657',
          900: '#252C38',
        },
      },
      fontFamily: {
        heading: ['Poppins', 'Inter', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px 0 rgba(26,16,93,0.06), 0 1px 3px 0 rgba(26,16,93,0.08)',
        'card-hover': '0 4px 12px 0 rgba(26,16,93,0.10)',
      },
      borderRadius: {
        xl2: '1rem',
      },
      // Animation de célébration (passage d'un besoin en statut "Gagné") —
      // voir components/CelebrationContext.jsx.
      keyframes: {
        'confetti-fall': {
          '0%': { transform: 'translateY(-10vh) rotate(0deg)', opacity: '1' },
          '85%': { opacity: '1' },
          '100%': { transform: 'translateY(105vh) rotate(600deg)', opacity: '0' },
        },
        'celebration-pop': {
          '0%': { transform: 'scale(0.4) translateY(10px)', opacity: '0' },
          '55%': { transform: 'scale(1.08)', opacity: '1' },
          '70%': { transform: 'scale(1)', opacity: '1' },
          '100%': { transform: 'scale(1)', opacity: '0' },
        },
      },
      animation: {
        'confetti-fall': 'confetti-fall 2.6s ease-in forwards',
        'celebration-pop': 'celebration-pop 2.4s ease-out forwards',
      },
    },
  },
  plugins: [],
};
