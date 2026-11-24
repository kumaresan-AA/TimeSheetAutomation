import React from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Typography,
} from "@mui/material";

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("React render error", error, info);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <Box className="center-page">
        <Card sx={{ maxWidth: 650, width: "100%" }}>
          <CardContent sx={{ p: 4 }}>
            <Alert severity="error">{this.state.error.message}</Alert>
            <Typography variant="h5" fontWeight={900} mt={3}>
              TimeTrack could not display this page
            </Typography>
            <Typography color="text.secondary" my={2}>
              Reload the application. If the issue continues, copy the error
              shown above.
            </Typography>
            <Button
              variant="contained"
              onClick={() => window.location.reload()}
            >
              Reload application
            </Button>
          </CardContent>
        </Card>
      </Box>
    );
  }
}
