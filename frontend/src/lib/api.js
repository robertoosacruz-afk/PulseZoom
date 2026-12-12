import axios from "axios";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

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
  return Promise.reject(error);
});
