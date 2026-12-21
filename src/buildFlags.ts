import Constants from 'expo-constants';

const extra = ((Constants.expoConfig as any)?.extra || {}) as Record<string, unknown>;
const configEnv = extra.appEnv ? String(extra.appEnv) : extra.isProd === true ? 'production' : '';
const env = String(process.env.APP_ENV || process.env.EXPO_PUBLIC_APP_ENV || configEnv || (globalThis as any)?.__APP_ENV__ || '').trim();

export const APP_ENV = env || (typeof __DEV__ !== 'undefined' && __DEV__ ? 'development' : 'production');
export const IS_PROD = APP_ENV === 'production';
export const DEV_TOOLS_ENABLED = !IS_PROD;
