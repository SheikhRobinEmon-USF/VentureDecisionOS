import next from "eslint-config-next";

const config = [...next, { ignores: ["out/**", "out-demo/**", "out-local/**", ".next/**", "playwright-report/**", "test-results/**"] }];
export default config;
