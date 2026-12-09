import os
import subprocess
import sys
import unittest


class CorsConfigurationTests(unittest.TestCase):
    def run_with_origins(self, origins, code):
        env = os.environ.copy()
        if origins is None:
            env.pop("TIMESHEET_CORS_ORIGINS", None)
        else:
            env["TIMESHEET_CORS_ORIGINS"] = origins
        return subprocess.run(
            [sys.executable, "-c", code],
            env=env,
            capture_output=True,
            text=True,
        )

    def test_configured_origins_and_exposed_download_header(self):
        result = self.run_with_origins(
            "https://frontend.example, https://other.example",
            """
from fastapi.testclient import TestClient
from app.main import app
with TestClient(app) as client:
    headers = {"Origin": "https://frontend.example", "Access-Control-Request-Method": "GET",
               "Access-Control-Request-Headers": "authorization"}
    response = client.options("/api/reports/monthly-utilization/export", headers=headers)
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "https://frontend.example"
    response = client.get("/api/users", headers={"Origin": "https://other.example"})
    assert response.headers["access-control-allow-origin"] == "https://other.example"
    assert "content-disposition" in response.headers["access-control-expose-headers"].lower()
    headers["Origin"] = "https://untrusted.example"
    assert client.options("/api/users", headers=headers).status_code == 400
""",
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_default_origins_and_empty_configuration(self):
        result = self.run_with_origins(
            None,
            """
from fastapi.testclient import TestClient
from app.main import app
with TestClient(app) as client:
    for origin in ("http://localhost:5173", "http://127.0.0.1:5174"):
        response = client.options("/api/users", headers={"Origin": origin,
                                  "Access-Control-Request-Method": "GET"})
        assert response.status_code == 200
""",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        result = self.run_with_origins(" , ", "import app.main")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("TIMESHEET_CORS_ORIGINS must contain", result.stderr)


if __name__ == "__main__":
    unittest.main()
