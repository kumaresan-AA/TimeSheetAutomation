import axios from "axios";

export const ACCESS_TOKEN_KEY = "timesheet_access_token";
export const CURRENT_USER_KEY = "timesheet_current_user";
export const UNAUTHORIZED_EVENT = "timesheet:unauthorized";

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "/api";
if (!apiBaseUrl.trim()) {
  throw new Error("VITE_API_BASE_URL must not be empty.");
}

export const api = axios.create({
  baseURL: apiBaseUrl,
  timeout: 15000,
});

api.interceptors.request.use((config) => {
  const token = window.sessionStorage.getItem(ACCESS_TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (
      error.response?.status === 401 &&
      window.sessionStorage.getItem(ACCESS_TOKEN_KEY)
    ) {
      window.sessionStorage.removeItem(ACCESS_TOKEN_KEY);
      window.sessionStorage.removeItem(CURRENT_USER_KEY);
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    return Promise.reject(error);
  },
);

export async function downloadWorkbook(
  endpoint,
  params,
  fallbackFilename = "Weekly Utilization Report.xlsx",
) {
  const response = await api.get(endpoint, {
    params,
    responseType: "blob",
    timeout: 120000,
  });
  const disposition = response.headers["content-disposition"] || "";
  const filenameMatch = disposition.match(
    /filename\*?=(?:UTF-8''|")?([^";]+)/i,
  );
  const filename = filenameMatch
    ? filenameMatch[1].replace(/"/g, "").trim()
    : fallbackFilename;
  const url = window.URL.createObjectURL(response.data);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
  return filename;
}

export async function getApiErrorMessage(error, fallback) {
  const data = error.response?.data;
  if (data instanceof Blob) {
    const text = await data.text();
    try {
      const body = JSON.parse(text);
      return body.detail || body.message || fallback;
    } catch {
      return text || fallback;
    }
  }
  return data?.detail || error.message || fallback;
}
