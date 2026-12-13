"""Isolated observer UI and project-denial check against the running local app."""

import json
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
BASE = "http://localhost:3140"
ACCOUNTS = json.loads((ROOT / ".runtime" / "demo-credentials.json").read_text(encoding="utf-8"))["v2"]["accounts"]
observer = next(row for row in ACCOUNTS if row["role"] == "observer")
customer = next(row for row in ACCOUNTS if row["user_id"] == "CU001")

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="chrome", headless=True)
    try:
        buyer = browser.new_context()
        login = buyer.request.post(f"{BASE}/api/v1/auth/login", headers={"Origin": BASE},
                                   data={"email": customer["email"], "password": customer["password"]})
        assert login.status == 200
        projects = buyer.request.get(f"{BASE}/api/v1/v2/projects").json()
        project_id = next(row["id"] for row in projects if row["name"] == "V2 browser verified simulated project")
        buyer.close()
        context = browser.new_context(viewport={"width": 390, "height": 844}, timezone_id="Asia/Kolkata")
        page = context.new_page()
        page.goto(f"{BASE}/login")
        page.get_by_label("Work email").fill(observer["email"])
        page.get_by_label("Password").fill(observer["password"])
        page.get_by_role("button", name="Sign in", exact=False).click()
        page.wait_for_url("**/marketplace")
        expect(page.get_by_role("heading", name="Organizations", exact=True)).to_be_visible()
        expect(page.get_by_text("25 organizations")).to_be_visible()
        assert context.request.get(f"{BASE}/api/v1/v2/projects/{project_id}").status == 403
        assert context.request.get(f"{BASE}/api/v1/projects").status == 403
        path = ROOT / ".runtime" / "v2-browser" / "observer-directory-mobile.png"
        path.parent.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(path), full_page=True)
        print("Observer mobile directory, count and direct/legacy project denial: passed")
        context.close()
    finally:
        browser.close()
