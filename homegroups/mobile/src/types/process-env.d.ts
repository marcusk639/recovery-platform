// There is no Node `process` at runtime: react-native-dotenv (babel.config.js)
// replaces each `process.env.X` with its value from .env at bundle time. This
// declaration only lets TypeScript accept those reads under the strict API.
declare const process: {env: {[key: string]: string | undefined}};
