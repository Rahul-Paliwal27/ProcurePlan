"""Local-only browser journey through the rendered V2 marketplace.

This creates one simulated project in the local development database. Credentials
are read from the git-ignored .runtime file and never logged or captured.
"""

import json
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
BASE = "http://localhost:3140"
PRIVATE = ROOT / ".runtime" / "demo-credentials.json"
EVIDENCE = ROOT / ".runtime" / "v2-browser"


def require_local():
    parsed = urlparse(BASE)
    assert parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1"}
    assert PRIVATE.is_file()
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    accounts = json.loads(PRIVATE.read_text(encoding="utf-8"))["v2"]["accounts"]
    return {row["user_id"]: row for row in accounts}, {row["organization"]: row for row in accounts}


def new_page(browser):
    context = browser.new_context(viewport={"width": 1440, "height": 960}, timezone_id="Asia/Kolkata")
    page = context.new_page()
    return context, page


def login_ui(page, account):
    page.goto(f"{BASE}/login")
    page.get_by_label("Work email").fill(account["email"])
    page.get_by_label("Password").fill(account["password"])
    page.get_by_role("button", name="Sign in", exact=False).click()
    page.wait_for_url("**/marketplace", timeout=30000)


def login_api(context, page, account):
    response = context.request.post(f"{BASE}/api/v1/auth/login",
        headers={"Origin": BASE}, data={"email": account["email"], "password": account["password"]})
    assert response.status == 200, response.status
    page.goto(f"{BASE}/marketplace")
    expect(page.get_by_role("heading", level=1)).to_be_visible()


def get(context, path):
    response = context.request.get(f"{BASE}/api/v1/v2{path}")
    assert response.status == 200, f"GET {path}: {response.status}"
    return response.json()


def main():
    by_id, by_name = require_local()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        try:
            customer, customer_page = new_page(browser)
            login_ui(customer_page, by_id["CU001"])
            customer_page.get_by_role("link", name="Create project").click()
            expect(customer_page.get_by_role("heading", name="Create solar project")).to_be_visible()
            customer_page.get_by_label("Project name").fill("V2 browser verified simulated project")
            customer_page.get_by_label("Site location").fill("Test site, Punjab")
            customer_page.get_by_label("Region").select_option("Punjab")
            customer_page.get_by_label("AC capacity (MW)").fill("0.5")
            customer_page.get_by_label("DC/AC ratio").fill("1.2")
            customer_page.get_by_label("Site area (acres)").fill("2.43")
            customer_page.get_by_label("Planned start date").fill(date.today().isoformat())
            customer_page.get_by_label("Target completion date").fill((date.today()+timedelta(days=160)).isoformat())
            customer_page.get_by_label("Maximum project budget (INR)").fill("100000000")
            customer_page.get_by_role("button", name="Create planning project").click()
            customer_page.wait_for_url("**/marketplace/projects/*", timeout=30000)
            project_id = customer_page.url.rsplit("/", 1)[-1]
            initial_lines = get(customer, f"/projects/{project_id}")["bom"]["data"]["lines"]
            extra = next(row for row in get(customer, "/equipment")
                         if row["item_id"] not in {line["item_id"] for line in initial_lines})
            customer_page.get_by_label("Add catalog item").select_option(extra["item_id"])
            customer_page.get_by_label("New item quantity").fill("2")
            with customer_page.expect_response(lambda reply: reply.url.endswith("/bom") and reply.request.method == "PATCH") as added:
                customer_page.get_by_role("button", name="Save baseline").click()
            assert added.value.status == 200
            assert len(get(customer, f"/projects/{project_id}")["bom"]["data"]["lines"]) == len(initial_lines)+1
            customer_page.get_by_label(f"Remove {extra['item_name']}").check()
            with customer_page.expect_response(lambda reply: reply.url.endswith("/bom") and reply.request.method == "PATCH") as removed:
                customer_page.get_by_role("button", name="Save baseline").click()
            assert removed.value.status == 200
            assert len(get(customer, f"/projects/{project_id}")["bom"]["data"]["lines"]) == len(initial_lines)
            expect(customer_page.get_by_role("heading", name="Eligible contractor shortlist")).to_be_visible()
            ranked = get(customer, f"/projects/{project_id}/shortlist")["top_five"]
            assert len(ranked) == 5
            customer_page.screenshot(path=str(EVIDENCE / "customer-shortlist.png"), full_page=True)
            customer_page.get_by_role("button", name="Send contractor RFQ").click()
            expect(customer_page.get_by_role("heading", name="Contractor responses")).to_be_visible(timeout=30000)
            print("Browser: customer created project and sent five invitations")

            chosen = ranked[0]
            contractor, contractor_page = new_page(browser)
            login_ui(contractor_page, by_id[chosen["external_id"]])
            invitations = get(contractor, "/invitations")
            invitation_id = next(row["id"] for row in invitations if row["project_id"] == project_id)
            contractor_page.goto(f"{BASE}/marketplace/invitations/{invitation_id}")
            contractor_page.get_by_role("button", name="Accept and prepare proposal").click()
            expect(contractor_page.get_by_role("heading", name="Supplier matches")).to_be_visible(timeout=30000)
            contractor_page.get_by_text("Set limits").first.click()
            contractor_page.get_by_label("Maximum unit price (INR)").first.fill("0.01")
            with contractor_page.expect_response(lambda reply: reply.url.endswith("/proposal") and reply.request.method == "PATCH") as strict:
                contractor_page.get_by_role("button", name="Save proposal version").click()
            assert strict.value.status == 200
            assert not get(contractor, f"/invitations/{invitation_id}/matches")["matches"][0]["top_five"]
            contractor_page.reload()
            contractor_page.get_by_text("Set limits").first.click()
            contractor_page.get_by_label("Maximum unit price (INR)").first.fill("")
            with contractor_page.expect_response(lambda reply: reply.url.endswith("/proposal") and reply.request.method == "PATCH") as restored:
                contractor_page.get_by_role("button", name="Save proposal version").click()
            assert restored.value.status == 200
            assert get(contractor, f"/invitations/{invitation_id}/matches")["matches"][0]["top_five"]
            contractor_page.reload()
            for other in ranked[1:]:
                context, page = new_page(browser)
                login_api(context, page, by_id[other["external_id"]])
                inv = next(row["id"] for row in get(context, "/invitations") if row["project_id"] == project_id)
                page.goto(f"{BASE}/marketplace/invitations/{inv}")
                with page.expect_response(lambda reply: reply.url.endswith("/respond") and reply.request.method == "POST", timeout=30000) as declined:
                    page.get_by_role("button", name="Decline", exact=True).click()
                assert declined.value.status == 200
                assert get(context, f"/invitations/{inv}")["invitation"]["status"] == "DECLINED"
                context.close()
            contractor_page.reload()
            with contractor_page.expect_response(lambda reply: reply.url.endswith("/requests") and reply.request.method == "POST", timeout=45000) as sent_requests:
                contractor_page.get_by_role("button", name="Send grouped supplier requests").click()
            assert sent_requests.value.status == 200, sent_requests.value.status
            requests = [row for row in get(contractor, "/requests") if row["project_id"] == project_id]
            assert len(requests) > 1
            print(f"Browser: contractor accepted, others declined, {len(requests)} grouped supplier requests sent")

            # Every supplier confirms via its own browser context and the visible bulk form.
            for number, request in enumerate(requests):
                supplier, supplier_page = new_page(browser)
                account = by_name[request["supplier_name"]]
                if number == 0:
                    login_ui(supplier_page, account)
                else:
                    login_api(supplier, supplier_page, account)
                supplier_page.goto(f"{BASE}/marketplace/requests/{request['id']}")
                expect(supplier_page.get_by_role("heading", name="Review and confirm lines")).to_be_visible()
                if number == 0:
                    supplier_page.screenshot(path=str(EVIDENCE / "supplier-grouped-request.png"), full_page=True)
                with supplier_page.expect_response(lambda reply: reply.url.endswith("/responses") and reply.request.method == "POST", timeout=30000) as sent:
                    supplier_page.get_by_role("button", name="Submit reviewed responses").click()
                assert sent.value.status == 200, f"Supplier response {sent.value.status}"
                saved = get(supplier, f"/requests/{request['id']}")
                assert all(row["response"] and row["response"]["status"] == "CONFIRMED" for row in saved["lines"])
                supplier.close()
            print("Browser: suppliers explicitly confirmed every required line in separate contexts")

            contractor_page.reload()
            expect(contractor_page.get_by_role("button", name="Build feasible allocation")).to_be_enabled(timeout=30000)
            with contractor_page.expect_response(lambda reply: reply.url.endswith("/allocation") and reply.request.method == "POST", timeout=45000) as allocated:
                contractor_page.get_by_role("button", name="Build feasible allocation").click()
            assert allocated.value.status == 200, allocated.value.status
            expect(contractor_page.get_by_role("heading", name="Submit contractor bid")).to_be_visible(timeout=30000)
            contractor_page.get_by_label("Proposal terms").fill("Simulated browser proposal; no external commitment")
            contractor_page.get_by_role("button", name="Submit bid to customer").click()
            expect(contractor_page.get_by_role("heading", name="Submitted bid")).to_be_visible(timeout=30000)
            print("Browser: contractor built allocation and submitted quote-backed bid")

            customer_page.reload()
            expect(customer_page.get_by_role("heading", name="Compare submitted bids")).to_be_visible(timeout=30000)
            customer_page.get_by_text("Compare itemized proposals and scores").click()
            customer_page.get_by_label("Message to this contractor").fill("Please confirm the quoted delivery scope")
            with customer_page.expect_response(lambda reply: reply.url.endswith("/messages") and reply.request.method == "POST") as clarified:
                customer_page.get_by_role("button", name="Send clarification").click()
            assert clarified.value.status == 200
            customer_page.locator('input[type="radio"][name="bid"]').first.check()
            customer_page.get_by_role("button", name="Select contractor").click()
            expect(customer_page.get_by_text("was selected for", exact=False)).to_be_visible(timeout=30000)
            customer_page.screenshot(path=str(EVIDENCE / "customer-selected.png"), full_page=True)
            assert get(customer, f"/projects/{project_id}")["status"] == "CONTRACTOR_AWARDED"
            print("Browser: customer explicitly selected contractor; state survived refresh")

            observer, observer_page = new_page(browser)
            observer_account = next(row for row in by_id.values() if row["role"] == "observer")
            login_ui(observer_page, observer_account)
            expect(observer_page.get_by_role("heading", name="Organizations", exact=True)).to_be_visible()
            observer_page.screenshot(path=str(EVIDENCE / "observer-directory.png"), full_page=True)
            denied = observer.request.get(f"{BASE}/api/v1/v2/projects/{project_id}")
            assert denied.status == 403
            observer.close()
            customer.close()
            contractor.close()
            print("Browser: observer directory visible, project API denied")
        finally:
            browser.close()


if __name__ == "__main__":
    main()
