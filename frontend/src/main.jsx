import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@mui/material/styles";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Login } from "./components/Login";
import { Portal } from "./components/Portal";
import { theme } from "./theme";
import "./style.css";

function App() {
  const [user, setUser] = useState(null);

  return (
    <ThemeProvider theme={theme}>
      {user ? (
        <Portal user={user} logout={() => setUser(null)} />
      ) : (
        <Login onLogin={setUser} />
      )}
    </ThemeProvider>
  );
}

createRoot(document.getElementById("root")).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
