import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        korean: ['"Apple SD Gothic Neo"', '"Noto Sans KR"', "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
export default config;
