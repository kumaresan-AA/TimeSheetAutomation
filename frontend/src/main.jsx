import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@mui/material/styles";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Login } from "./components/Login";
import { Portal } from "./components/Portal";
import { theme } from "./theme";
import { ACCESS_TOKEN_KEY, CURRENT_USER_KEY, UNAUTHORIZED_EVENT } from "./api";
import "./style.css";

function restoreUser() {
  const storedUser = window.sessionStorage.getItem(CURRENT_USER_KEY);
  const accessToken = window.sessionStorage.getItem(ACCESS_TOKEN_KEY);
  if (!storedUser || !accessToken) {
    window.sessionStorage.removeItem(CURRENT_USER_KEY);
    return null;
  }

  try {
    const user = JSON.parse(storedUser);
    if (user && Number.isInteger(user.id)) return user;
  } catch {
    window.sessionStorage.removeItem(CURRENT_USER_KEY);
  }
  window.sessionStorage.removeItem(ACCESS_TOKEN_KEY);
  return null;
}

function App() {
  const [user, setUser] = useState(restoreUser);

  React.useEffect(() => {
    function handleUnauthorized() {
      setUser(null);
    }

    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    return () =>
      window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
  }, []);

  function handleLogin(userData, accessToken) {
    window.sessionStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    window.sessionStorage.setItem(CURRENT_USER_KEY, JSON.stringify(userData));
    setUser(userData);
  }

  function logout() {
    window.sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    window.sessionStorage.removeItem(CURRENT_USER_KEY);
    setUser(null);
  }

  return (
    <ThemeProvider theme={theme}>
      {user ? (
        <Portal user={user} logout={logout} />
      ) : (
        <Login onLogin={handleLogin} />
      )}
    </ThemeProvider>
  );
}

createRoot(document.getElementById("root")).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
