import { createTheme } from "@mui/material/styles";

export const theme = createTheme({
  palette: {
    primary: { main: "#111111" },
    secondary: { main: "#37aeb0" },
    background: { default: "#f6f6f6" },
  },
  typography: { fontFamily: "Inter, Segoe UI, Arial, sans-serif" },
  shape: { borderRadius: 12 },
});
