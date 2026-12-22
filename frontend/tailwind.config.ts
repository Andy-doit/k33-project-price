import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Xanh K33 (#004B89 ở bậc 600) thay cho xanh mặc định: các lớp text-blue-*, bg-blue-* cũ tự theo màu thương hiệu.
        // Cùng thang với accent Radix trong globals.css.
        blue: {
          50: "#f2f7fc",
          100: "#e3eef8",
          200: "#c0d6ec",
          300: "#86afd4",
          400: "#5b90c2",
          500: "#1e63a3",
          600: "#004b89",
          700: "#003f74",
          800: "#00345f",
          900: "#0b2c4d",
          950: "#061b30",
        },
        // Cam K33: chỉ làm điểm nhấn (vạch mục đang mở, số đếm). Trên nền cam dùng chữ k33-ink, không dùng chữ trắng.
        k33: {
          blue: "#004b89",
          orange: "#f48120",
          ink: "#0b2c4d",
        },
      },
    },
  },
  plugins: [],
};
export default config;
