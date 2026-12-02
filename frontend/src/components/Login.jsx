import { useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  InputAdornment,
  Paper,
  TextField,
  Typography,
} from "@mui/material";
import { AccessTimeRounded, PeopleRounded } from "@mui/icons-material";
import { api } from "../api";

export function Login({ onLogin }) {
  const [form, setForm] = useState({
    username: "manjula",
    password: "demo123",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const response = await api.post("/login", form);
      onLogin(response.data.user, response.data.access_token);
    } catch (err) {
      setError(
        err.response?.data?.detail || "Unable to connect to the backend.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Box className="login-page">
      <Box className="login-hero">
        <Box className="login-brand">
          <Box className="hero-icon-wrap">
            <AccessTimeRounded className="hero-icon" />
          </Box>
          <Typography className="login-brand-name">TIME TRACKER</Typography>
        </Box>
        <Box className="login-hero-copy">
          <Typography className="login-hero-kicker">
            TIME & UTILIZATION
          </Typography>
          <Typography variant="h2" className="login-hero-title">
            Time, clearly tracked.
          </Typography>
          <Typography variant="h6" className="login-hero-description">
            Fund-level time capture with employee, manager and admin views.
          </Typography>
          <Box className="login-feature-list" aria-label="Platform features">
            <span>Timesheets</span>
            <span>Team visibility</span>
            <span>Utilization insights</span>
          </Box>
        </Box>
      </Box>
      <Card className="login-card">
        <CardContent className="login-card-content" sx={{ p: 4 }}>
          <Typography className="login-card-eyebrow" color="secondary">
            TIME & UTILIZATION
          </Typography>
          <Typography variant="h4" className="login-card-title" mt={1}>
            Welcome back
          </Typography>
          <Typography className="login-card-description" color="text.secondary">
            Sign in to continue.
          </Typography>
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}
          <TextField
            fullWidth
            className="login-field"
            label="Username"
            value={form.username}
            sx={{ mb: 2 }}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <PeopleRounded />
                  </InputAdornment>
                ),
              },
            }}
          />
          <TextField
            fullWidth
            className="login-field"
            type="password"
            label="Password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && submit()}
          />
          <Button
            fullWidth
            size="large"
            variant="contained"
            className="login-submit"
            disabled={busy}
            onClick={submit}
            sx={{ mt: 2.5, py: 1.4 }}
          >
            {busy ? <CircularProgress size={24} color="inherit" /> : "Sign in"}
          </Button>
          <Paper
            className="login-demo-accounts"
            variant="outlined"
            sx={{ p: 2, mt: 3 }}
          >
            <Typography className="login-demo-heading">
              Demo accounts
            </Typography>
            <Box className="login-demo-row">
              <span>User</span>
              <code>manjula / demo123</code>
            </Box>
            <Box className="login-demo-row">
              <span>Manager</span>
              <code>manager / demo123</code>
            </Box>
            <Box className="login-demo-row">
              <span>Admin</span>
              <code>admin / demo123</code>
            </Box>
          </Paper>
        </CardContent>
      </Card>
    </Box>
  );
}
