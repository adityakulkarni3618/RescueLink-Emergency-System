import Constants from 'expo-constants';

const extra = Constants.expoConfig?.extra as Record<string, string> | undefined;

const rawUrl =
  process.env.EXPO_PUBLIC_API_URL ||
  process.env.EXPO_PUBLIC_SERVER_URL ||
  extra?.apiUrl ||
  'http://localhost:5000';

export const API_BASE_URL = rawUrl.replace(/\/$/, '');
export const SOCKET_URL = API_BASE_URL;
