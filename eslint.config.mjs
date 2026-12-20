export default [
  {
    ignores: ['out/**', 'dist/**', 'node_modules/**', 'services/pdf-engine/.venv/**']
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-debugger': 'error',
      'no-var': 'error',
      'prefer-const': 'warn'
    }
  }
]
