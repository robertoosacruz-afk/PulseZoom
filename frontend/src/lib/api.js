import axios from "axios";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;
export const photoUrl = (p) => (p && p.startsWith("/api/") ? `${BACKEND_URL}${p}` : p || undefined);

export const api = axios.create({
  baseURL: API,
  withCredentials: true,
});

export const TOKEN_KEY = "pz_token";

// Self-hosted installs keep their own login token; the hosted app uses Clerk's session.
export async function getAuthToken(fresh = false) {
  return localStorage.getItem(TOKEN_KEY) || (await window.Clerk?.session?.getToken(fresh ? { skipCache: true } : undefined));
}

api.interceptors.request.use(async (config) => {
  const token = await getAuthToken(config._freshToken);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// A login token can expire while a slow request is on the way: retry once with a brand-new token.
api.interceptors.response.use(undefined, (error) => {
  const config = error.config;
  if (error.response?.status === 402) window.dispatchEvent(new Event("pz-subscription-blocked"));
  if (error.response?.status === 401 && config && !config._freshToken && window.Clerk?.session) {
    config._freshToken = true;
    return api.request(config);
  }
  // Brief server restarts (e.g. while publishing a new version): retry reads quietly, explain the rest in plain words.
  const st = error.response?.status;
  const transient = config && !axios.isCancel(error) && (!error.response || [502, 503, 504, 520, 521, 522, 523, 524, 525, 526].includes(st));
  if (transient) {
    const safe = ["get", "head"].includes((config.method || "get").toLowerCase());
    config._tries = (config._tries || 0) + 1;
    if (safe && config._tries <= 3) return new Promise((r) => setTimeout(r, 1000 * 2 ** (config._tries - 1))).then(() => api.request(config));
    if (error.response) error.response.data = { detail: "O servidor está reiniciando. Tente de novo em alguns segundos." };
  }
  return Promise.reject(error);
});
