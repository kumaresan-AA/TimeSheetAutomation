import axios from "axios";

export const api = axios.create({
  baseURL: "/api",
  timeout: 15000,
});

export async function downloadWorkbook(endpoint, params) {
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
    : "Weekly Utilization Report.xlsx";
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
