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
        <AccessTimeRounded className="hero-icon" />
        <Typography variant="h2" fontWeight={900}>
          Time, clearly tracked.
        </Typography>
        <Typography variant="h6">
          Fund-level time capture with employee, manager and admin views.
        </Typography>
      </Box>
      <Card className="login-card">
        <CardContent sx={{ p: 4 }}>
          <Typography color="secondary" fontWeight={900}>
            TIME & UTILIZATION
          </Typography>
          <Typography variant="h4" fontWeight={900} mt={1}>
            Welcome back
          </Typography>
          <Typography color="text.secondary" mb={3}>
            Sign in to continue.
          </Typography>
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}
          <TextField
            fullWidth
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
            disabled={busy}
            onClick={submit}
            sx={{ mt: 3, py: 1.4 }}
          >
            {busy ? <CircularProgress size={24} color="inherit" /> : "Sign in"}
          </Button>
          <Paper variant="outlined" sx={{ p: 2, mt: 3, bgcolor: "#f7fafc" }}>
            <b>Demo accounts</b>
            <br />
            User: manjula / demo123
            <br />
            Manager: manager / demo123
            <br />
            Admin: admin / demo123
          </Paper>
        </CardContent>
      </Card>
    </Box>
  );
}
