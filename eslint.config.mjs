import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const config = [
  ...nextVitals,
  ...nextTs,
  { ignores: [".next/**", ".next-local/**", ".local-bundle/**", "node_modules/**", "next-env.d.ts", "desktop/**"] },
];

export default config;
