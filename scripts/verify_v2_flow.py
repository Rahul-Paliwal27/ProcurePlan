"""Disposable, isolated API smoke journey using private V2 credentials.

Requires DATABASE_URL pointing to an already imported database ending in _test or
_disposable and V2_TEST_CREDENTIALS_PATH under .runtime. Does not reset data.
"""

import json
import os
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.core.db import SessionLocal
from app.main import app
from app.models import Profile, User, V2Equipment, V2SupplierOffer


def check(reply, expected=200):
    assert reply.status_code == expected, f"HTTP {reply.status_code}: {reply.text[:500]}"
    return reply.json()


def main():
    assert os.environ["DATABASE_URL"].rsplit("/", 1)[-1].endswith(("_test", "_disposable"))
    credentials_path = Path(os.environ["V2_TEST_CREDENTIALS_PATH"])
    assert ".runtime" in credentials_path.parts
    accounts = json.loads(credentials_path.read_text(encoding="utf-8"))["v2"]["accounts"]
    assert len(accounts) == 84
    account_by_external = {row["user_id"]: row for row in accounts}
    clients = []

    def login(account):
        client = TestClient(app, headers={"Origin": "http://localhost:3000"})
        reply = check(client.post("/api/v1/auth/login", json={"email": account["email"],
                                                              "password": account["password"]}))
        client.headers["X-CSRF-Token"] = reply["csrf_token"]
        clients.append(client)
        return client

    def post(client, path, data, expected=200):
        return check(client.post(f"/api/v1/v2{path}", json=data,
                                 headers={"Idempotency-Key": str(uuid4())}), expected)

    def get(client, path, expected=200):
        return check(client.get(f"/api/v1/v2{path}"), expected)

    def revision(client, project_id):
        return get(client, f"/projects/{project_id}")["revision"]

    try:
        for account in accounts:
            client = login(account)
            me = check(client.get("/api/v1/auth/me"))
            assert me["active_membership"]["role"] == account["role"]
            client.close()
        clients.clear()
        print("Auth: 84/84 local demo accounts")
        with SessionLocal() as db:
            assert db.scalar(select(func.count()).select_from(V2Equipment)) == 42
            assert db.scalar(select(func.count()).select_from(V2SupplierOffer)) == 504
            offer_coverage = db.execute(select(V2SupplierOffer.equipment_id,
                func.count(func.distinct(V2SupplierOffer.org_id))).group_by(V2SupplierOffer.equipment_id)).all()
            assert len(offer_coverage) == 42 and all(count == 12 for _, count in offer_coverage)
            demo_users = db.scalars(select(User).where(User.email.like('%@example.test')))
            assert sum(user.password_hash.startswith('$argon2') for user in demo_users) == 84

        observer = login(account_by_external[next(row["user_id"] for row in accounts if row["role"] == "observer")])
        assert get(observer, "/directory/customers")["total"] == 10
        assert get(observer, "/directory/contractors")["total"] == 25
        assert get(observer, "/directory/suppliers")["total"] == 48
        get(observer, "/projects", 403)
        customer = login(account_by_external["CU001"])
        category = get(customer, "/categories")[0]
        payload = {"name": "V2 disposable sourcing journey", "category_id": category["id"],
            "location": "Test site, Punjab", "region": "Punjab", "ac_mw": "0.5", "dc_ac_ratio": "1.2",
            "site_acres": "2.43", "budget_min_inr": "0", "budget_max_inr": "100000000",
            "target_duration_days": 160, "tender_response_days": 7, "supplier_response_days": 3,
            "cost_weight_pct": 40, "quality_weight_pct": 30, "schedule_weight_pct": 20,
            "risk_weight_pct": 10}
        created = post(customer, "/projects", payload)
        project_id = created["project_id"]
        detail = get(customer, f"/projects/{project_id}")
        assert len(detail["bom"]["data"]["lines"]) > 20
        initial_lines = detail["bom"]["data"]["lines"]
        available_sku = next(row["item_id"] for row in get(customer, "/equipment")
                             if row["item_id"] not in {line["item_id"] for line in initial_lines})
        initial_edits = [{"id": line["id"], "quantity": line["quantity"],
                          "required_by": line["required_by"]} for line in initial_lines]
        added = check(customer.patch(f"/api/v1/v2/projects/{project_id}/bom", json={
            "lines": initial_edits, "add_lines": [{"item_id": available_sku, "quantity": "2",
            "required_by": detail["target_completion_date"]}], "reason": "Add catalog planning line",
            "expected_revision": revision(customer, project_id)},
            headers={"Idempotency-Key": str(uuid4())}))
        assert len(added["bom"]["lines"]) == len(initial_lines)+1
        removed = check(customer.patch(f"/api/v1/v2/projects/{project_id}/bom", json={
            "lines": initial_edits, "remove_ids": [available_sku],
            "reason": "Remove optional planning line", "expected_revision": revision(customer, project_id)},
            headers={"Idempotency-Key": str(uuid4())}))
        assert len(removed["bom"]["lines"]) == len(initial_lines)
        detail = get(customer, f"/projects/{project_id}")
        shortlist = get(customer, f"/projects/{project_id}/shortlist")
        assert len(shortlist["top_five"]) == 5
        tender = post(customer, f"/projects/{project_id}/tender",
                      {"org_ids": [row["org_id"] for row in shortlist["top_five"]],
                       "expected_revision": revision(customer, project_id)})
        assert len(tender["invitation_ids"]) == 5
        old_bom_lines = detail["bom"]["data"]["lines"]
        edits = [{"id": line["id"], "quantity": str(int(line["quantity"]) + (1 if index == 0 else 0)),
                  "required_by": line["required_by"]} for index, line in enumerate(old_bom_lines)]
        revised = check(customer.patch(f"/api/v1/v2/projects/{project_id}/bom",
            json={"lines": edits, "reason": "Revise first planning quantity", "expected_revision": revision(customer, project_id)},
            headers={"Idempotency-Key": str(uuid4())}))
        assert revised["reissued_tender_id"] != tender["tender_id"]
        assert get(customer, f"/projects/{project_id}")["bom"]["version"] == detail["bom"]["version"] + 1
        get(observer, f"/projects/{project_id}", 403)
        print(f"Project and tender: {len(detail['bom']['data']['lines'])} BOM lines, 5 invitations")
        chosen = shortlist["top_five"][0]
        contractor = login(account_by_external[chosen["external_id"]])
        invitation_id = next(row["id"] for row in get(contractor, "/invitations")
                             if row["project_id"] == project_id)
        post(contractor, f"/invitations/{invitation_id}/respond",
             {"decision": "ACCEPT", "expected_revision": revision(contractor, project_id)})
        proposal = get(contractor, f"/invitations/{invitation_id}")["proposal"]["data"]["lines"]
        proposal_edits = [{"id": line["id"], "quantity": line["quantity"],
                           "required_by": line["required_by"]} for line in proposal]
        added_proposal = check(contractor.patch(f"/api/v1/v2/invitations/{invitation_id}/proposal", json={
            "lines": proposal_edits, "add_lines": [{"item_id": available_sku, "quantity": "2",
            "required_by": detail["target_completion_date"]}], "reason": "Add proposal catalog item",
            "expected_revision": revision(contractor, project_id)},
            headers={"Idempotency-Key": str(uuid4())}))
        assert added_proposal["deviations"] == [{"line_id": available_sku, "change": "ADDED",
                                                  "reason": "Add proposal catalog item"}]
        check(contractor.patch(f"/api/v1/v2/invitations/{invitation_id}/proposal", json={
            "lines": proposal_edits[1:], "remove_ids": [proposal_edits[0]["id"], available_sku],
            "reason": "Attempt mandatory removal", "expected_revision": revision(contractor, project_id)},
            headers={"Idempotency-Key": str(uuid4())}), 422)
        cleared_proposal = check(contractor.patch(f"/api/v1/v2/invitations/{invitation_id}/proposal", json={
            "lines": proposal_edits, "remove_ids": [available_sku],
            "reason": "Remove my optional addition", "expected_revision": revision(contractor, project_id)},
            headers={"Idempotency-Key": str(uuid4())}))
        assert not cleared_proposal["deviations"]
        constrained = [{**line, "constraints": {"max_unit_price_inr": "0.01"}} if index == 0 else line
                       for index, line in enumerate(proposal_edits)]
        check(contractor.patch(f"/api/v1/v2/invitations/{invitation_id}/proposal", json={
            "lines": constrained, "reason": "Test strict supplier price limit",
            "expected_revision": revision(contractor, project_id)},
            headers={"Idempotency-Key": str(uuid4())}))
        assert not get(contractor, f"/invitations/{invitation_id}/matches")["matches"][0]["top_five"]
        post(contractor, f"/invitations/{invitation_id}/requests",
             {"expected_revision": revision(contractor, project_id)}, 409)
        check(contractor.patch(f"/api/v1/v2/invitations/{invitation_id}/proposal", json={
            "lines": [{**line, "constraints": {}} if index == 0 else line
                      for index, line in enumerate(proposal_edits)],
            "reason": "Restore feasible supplier sourcing",
            "expected_revision": revision(contractor, project_id)},
            headers={"Idempotency-Key": str(uuid4())}))
        assert get(contractor, f"/invitations/{tender['invitation_ids'][0]}")["invitation"]["status"] == "SUPERSEDED"
        for row in shortlist["top_five"][1:]:
            other = login(account_by_external[row["external_id"]])
            iid = next(item["id"] for item in get(other, "/invitations") if item["project_id"] == project_id)
            get(other, f"/invitations/{invitation_id}", 404)
            post(other, f"/invitations/{iid}/respond",
                 {"decision": "DECLINE", "expected_revision": revision(other, project_id)})
        matches = get(contractor, f"/invitations/{invitation_id}/matches")
        assert all(row["top_five"] for row in matches["matches"])
        chosen_pairs = [{"line_id": row["line_id"], "offer_id": row["top_five"][0]["offer_id"]}
                        for row in matches["matches"]]
        requested = post(contractor, f"/invitations/{invitation_id}/requests",
                         {"selected": chosen_pairs, "expected_revision": revision(contractor, project_id)})
        assert requested["line_supplier_pair_count"] == len(chosen_pairs)
        assert requested["group_count"] < len(chosen_pairs)
        before = get(contractor, f"/invitations/{invitation_id}/readiness")
        assert before["covered_lines"] == 0
        post(contractor, f"/invitations/{invitation_id}/allocation",
             {"expected_revision": revision(contractor, project_id)}, 409)
        print(f"Supplier requests: {requested['group_count']} groups, {len(chosen_pairs)} lines")
        with SessionLocal() as db:
            supplier_by_org = {row.org_id: row.data["external_id"] for row in db.scalars(
                select(Profile).where(Profile.kind == "supplier")) if "external_id" in row.data}
        for index, request_id in enumerate(requested["request_ids"]):
            req = get(contractor, f"/requests/{request_id}")
            supplier = login(account_by_external[supplier_by_org[req["supplier_org_id"]]])
            if len(requested["request_ids"]) > 1:
                foreign = requested["request_ids"][1 if index == 0 else 0]
                get(supplier, f"/requests/{foreign}", 404)
            lines = []
            for entry in req["lines"]:
                line = entry["data"]["line"]
                offer = entry["data"]["indicative_offer"]
                lines.append({"request_line_id": entry["id"], "status": "CONFIRMED",
                    "quantity": line["quantity"], "unit_price_inr": offer["unit_price_inr"],
                    "brand": offer["brand"], "model": offer["model"],
                    "specification": line["specification"], "unit": line["unit"],
                    "delivery_date": (date.today()+timedelta(days=30)).isoformat(),
                    "valid_until": (datetime.now(timezone.utc)+timedelta(days=30)).isoformat()})
            if index == 0:
                declined = [{**lines[0], "status": "DECLINED"}, *lines[1:]]
                post(supplier, f"/requests/{request_id}/responses",
                     {"lines": declined, "expected_revision": revision(supplier, project_id)})
                assert get(contractor, f"/invitations/{invitation_id}/readiness")["missing_line_ids"]
                post(supplier, f"/requests/{request_id}/responses",
                     {"lines": [lines[0]], "expected_revision": revision(supplier, project_id)})
            else:
                post(supplier, f"/requests/{request_id}/responses",
                     {"lines": lines, "expected_revision": revision(supplier, project_id)})
        ready = get(contractor, f"/invitations/{invitation_id}/readiness")
        assert ready["covered_lines"] == ready["total_lines"], ready
        allocated = post(contractor, f"/invitations/{invitation_id}/allocation",
                         {"expected_revision": revision(contractor, project_id)})
        assert len(allocated["selected"]) == len(chosen_pairs)
        bid = post(contractor, f"/invitations/{invitation_id}/bid",
                   {"duration_days": 150, "terms": "Simulated proposal; no external commitment.",
                    "expected_revision": revision(contractor, project_id)})
        compared = get(customer, f"/projects/{project_id}/comparison")
        assert len(compared["ranking"]) == 1
        awarded = post(customer, f"/projects/{project_id}/award",
                       {"bid_id": bid["bid"]["id"], "expected_revision": revision(customer, project_id)})
        assert awarded["status"] == "CONTRACTOR_AWARDED"
        assert get(customer, f"/projects/{project_id}")["status"] == "CONTRACTOR_AWARDED"
        post(customer, f"/projects/{project_id}/award",
             {"bid_id": bid["bid"]["id"], "expected_revision": revision(customer, project_id)}, 409)
        profile = get(contractor, "/contractor-profile")
        updated = check(contractor.patch("/api/v1/v2/contractor-profile", json={
            "capacity_mw": str(Decimal(profile["capacity_mw"])+1),
            "committed_mw": profile["committed_mw"], "regions": profile["regions"],
            "expected_revision": profile["revision"]}, headers={"Idempotency-Key": str(uuid4())}))
        assert updated["status"] == "UNVERIFIED"
        assert chosen["external_id"] not in {row["external_id"] for row in get(
            customer, f"/projects/{project_id}/shortlist")["rankings"]}
        ticket_key = str(uuid4())
        ticket_body = {"subject": "Simulated help request", "message": "Local disposable verification only"}
        first = check(customer.post("/api/v1/v2/help/tickets", json=ticket_body,
                                    headers={"Idempotency-Key": ticket_key}))
        second = check(customer.post("/api/v1/v2/help/tickets", json=ticket_body,
                                     headers={"Idempotency-Key": ticket_key}))
        assert first == second
        print("Supplier confirmations, optimal allocation, bid and customer selection: passed")
    finally:
        for client in clients:
            client.close()


if __name__ == "__main__":
    main()
