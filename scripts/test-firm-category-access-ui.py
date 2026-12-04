"""Local acceptance test for the card, normal API and administrator access."""
import os
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

database = urlparse(os.environ["DATABASE_URL"])
base = os.environ.get("CATEGORY_ACCESS_TEST_BASE", "http://127.0.0.1:3568")
assert database.hostname == urlparse(base).hostname == "127.0.0.1"
assert database.path == "/firm_category_access_fixture"
assert os.environ.get("VERCEL_ENV") != "production"
url = base + "/api/agencies/workspace"
errors = []

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path="/tmp/chromium", args=["--no-sandbox", "--disable-dev-shm-usage"])

    def login(person, width):
        context = browser.new_context(viewport={"width": width, "height": 900})
        csrf = context.request.get(base + "/api/auth/csrf").json()["csrfToken"]
        context.request.post(base + "/api/auth/callback/credentials", form={
            "csrfToken": csrf, "email": person + "@example.invalid", "password": "local-category-test-password",
            "callbackUrl": base + "/agents?categoryId=category-a",
        }, max_redirects=0)
        assert context.request.get(base + "/api/auth/session").json()["user"]["email"] == person + "@example.invalid"
        page = context.new_page()
        page.set_default_timeout(20000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        return context, page

    def open_card(page):
        page.goto(base + "/agents?categoryId=category-a")
        page.get_by_role("button", name="Kategori Test Firması", exact=True).click()
        panel = page.get_by_test_id("agency-detail-panel")
        expect(panel.get_by_text("Kategori ilişkileri", exact=True)).to_be_visible()
        return panel

    for person, width in [("employee", 390), ("manager", 1440)]:
        context, page = login(person, width)
        panel = open_card(page)
        expect(panel.get_by_text("Firmanın kategorisini yalnızca Super Admin değiştirebilir.", exact=True)).to_be_visible()
        expect(panel.get_by_role("button", name="Ekle", exact=True)).to_have_count(0)
        expect(panel.get_by_role("combobox", name="Eklenecek kategori")).to_have_count(0)
        for payload in [
            {"action": "attach", "businessId": "firm-source", "categoryId": "category-b"},
            {"action": "attach", "businessId": "firm-source", "categoryId": "category-b", "canChangeCategory": True},
        ]:
            response = context.request.post(url, data=payload)
            assert response.status == 403, response.text()
        detail_response = context.request.get(url + "?businessId=firm-source&agencyId=firm-source&categoryId=category-a")
        assert detail_response.ok, detail_response.text()
        detail = detail_response.json()
        assert len(detail["memberships"]) == 1
        values = {"companyName": "Kategori Test Firması", "phone": "02125550123", "email": "contact@example.invalid", "address": "Test adresi", "authorizedPerson": "Yeni Yetkili"}
        updated = context.request.post(url, data={
            "action": "update", "businessId": detail["common"]["id"], "agencyId": "firm-source",
            "categoryId": "category-a", "version": detail["version"], "values": values,
        })
        assert updated.ok, updated.text()
        denied_duplicate = context.request.post(url, data={
            "action": "create", "categoryId": "category-b", "values": values,
        })
        assert denied_duplicate.status == 403, denied_duplicate.text()
        same_category = context.request.post(url, data={
            "action": "create", "categoryId": "category-a", "values": values,
        })
        assert same_category.ok and same_category.json()["status"] == "existing", same_category.text()
        if person == "employee":
            created = context.request.post(url, data={
                "action": "create", "categoryId": "category-b",
                "values": {"companyName": "Yeni Personel Firması", "phone": "02125550987", "email": "new@example.invalid"},
            })
            assert created.ok, created.text()
        page.goto(base + "/agents/firm-source")
        expect(page.get_by_text("Kategori A", exact=True).filter(visible=True).first).to_be_visible()
        expect(page.get_by_role("combobox", name="Eklenecek kategori")).to_have_count(0)
        print("PASS", person, "card read-only categories, forged API 403, normal company edit, existing full-page card.")
        context.close()

    admin, page = login("admin", 1440)
    panel = open_card(page)
    expect(panel.get_by_role("combobox", name="Eklenecek kategori")).to_be_visible()
    panel.get_by_role("combobox", name="Eklenecek kategori").select_option("category-b")
    panel.get_by_role("button", name="Ekle", exact=True).click()
    expect(panel.get_by_text("Kategori ilişkisi eklendi.", exact=True)).to_be_visible()
    detail_response = admin.request.get(url + "?businessId=firm-source&agencyId=firm-source&categoryId=category-a")
    assert detail_response.ok
    detail = detail_response.json()
    assert sorted(member["categoryId"] for member in detail["memberships"]) == ["category-a", "category-b"]
    page.goto(base + "/agents?categoryId=category-b")
    expect(page.get_by_role("button", name="Kategori Test Firması", exact=True)).to_be_visible()
    assert not errors, errors
    print("PASS Super Admin category control and attachment, two memberships displayed, no browser runtime errors.")
    browser.close()
