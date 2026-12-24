import axios from "axios";

let rawBaseUrl = (import.meta.env.VITE_API_URL || "/api").trim().replace(/\/+$/, "");
if (rawBaseUrl.startsWith("http") && !rawBaseUrl.endsWith("/api")) {
  rawBaseUrl += "/api";
}

const api = axios.create({
  baseURL: rawBaseUrl,
});

let tokenGetter = async () => null;

export function setupApi(getToken) {
  tokenGetter = getToken;
}

api.interceptors.request.use(async (config) => {
  const token = await tokenGetter();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Account/campus-level blocks (suspension, campus not onboarded, seat limit)
// are broadcast so the app shell can show a full-screen explanation.
const BLOCK_CODES = ["SUSPENDED", "CAMPUS_SUSPENDED", "NO_CAMPUS", "SEAT_LIMIT"];
api.interceptors.response.use(
  (res) => res,
  (error) => {
    const code = error.response?.data?.code;
    if (error.response?.status === 403 && BLOCK_CODES.includes(code)) {
      window.dispatchEvent(
        new CustomEvent("cc:blocked", { detail: { code, message: error.response.data.message } })
      );
    }
    return Promise.reject(error);
  }
);

/** Public (unauthenticated) API calls: landing lead form, showcase pages. */
export const publicApi = axios.create({ baseURL: rawBaseUrl });

export default api;
