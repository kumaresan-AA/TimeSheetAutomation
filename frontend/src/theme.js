import { createTheme } from "@mui/material/styles";

export const theme = createTheme({
  palette: {
    primary: { main: "#173b67" },
    secondary: { main: "#0e9f9a" },
    background: { default: "#f5f7fb" },
  },
  typography: { fontFamily: "Inter, Segoe UI, Arial, sans-serif" },
  shape: { borderRadius: 14 },
});
