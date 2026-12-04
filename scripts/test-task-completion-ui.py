"""Run only against the local staff_scope_test database with STAFF_SCOPE_UI_FIXTURE=1."""
import os
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

db = urlparse(os.environ["DATABASE_URL"])
assert db.hostname == "127.0.0.1" and db.path == "/staff_scope_test"
assert os.environ.get("VERCEL_ENV") != "production"
base = os.environ.get("TASK_UI_BASE", "http://127.0.0.1:3567")
assert urlparse(base).hostname == "127.0.0.1"
category = "staff-fixture-a"
dashboard = f"{base}/dashboard?kategori={category}"

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("TASK_UI_CHROMIUM", "/usr/bin/chromium"), args=["--no-sandbox", "--disable-dev-shm-usage"])
    def login(email, width):
        ctx = browser.new_context(viewport={"width": width, "height": 900})
        csrf = ctx.request.get(base + "/api/auth/csrf").json()["csrfToken"]
        ctx.request.post(base + "/api/auth/callback/credentials", form={"csrfToken": csrf, "email": email, "password": "local-test-password", "callbackUrl": dashboard}, max_redirects=0)
        assert ctx.request.get(base + "/api/auth/session").json()["user"]["email"] == email
        page = ctx.new_page()
        page.set_default_timeout(20000)
        return ctx, page

    admin, page = login("alice@example.test", 1440)
    page.goto(dashboard)
    expect(page.get_by_test_id("stat-pendingTasks")).to_have_attribute("data-value", "1")
    team = page.get_by_test_id("dashboard-team-tasks")
    expect(team.get_by_test_id("dashboard-team-task")).to_have_count(3)
    expect(team.get_by_text("Atayan: Bob · Atanan: Bob", exact=False)).to_have_count(3)
    expect(team.get_by_text("Fixture own task")).to_have_count(0)
    page.get_by_role("link", name="Bekleyen görevlerim", exact=False).click()
    expect(page.get_by_test_id("record-range")).to_contain_text("/ 1 kayıt")
    page.get_by_role("button", name="Firma A1", exact=True).click()
    panel = page.get_by_test_id("agency-detail-panel")
    expect(panel.get_by_text("Fixture own task", exact=True)).to_be_visible()
    expect(panel.get_by_text("Fixture other task", exact=True)).to_have_count(0)
    panel.get_by_role("button", name="Görevi tamamla", exact=True).click()
    note = panel.get_by_label("Tamamlama açıklaması")
    submit = panel.get_by_role("button", name="Görevi tamamla", exact=True)
    expect(submit).to_be_disabled()
    note.fill("   ")
    expect(submit).to_be_disabled()
    # Also test the normal API rejects a missing note, without changing data.
    invalid = admin.request.post(base + "/api/agencies/workspace", data={"action":"complete","categoryId":category,"agencyId":"firm-a1","taskId":"alice-task"})
    assert invalid.status == 400
    note.fill("Panel üzerinden tamamlandı.")
    submit.click()
    expect(panel.get_by_text("Görev tamamlandı.", exact=True)).to_be_visible()
    page.goto(dashboard)
    expect(page.get_by_test_id("stat-pendingTasks")).to_have_attribute("data-value", "0")
    expect(page.get_by_test_id("dashboard-team-tasks").get_by_test_id("dashboard-team-task")).to_have_count(3)
    print("PASS administrator personal counter, own filtered firms, team view, panel required note and API validation.")

    staff, page = login("bob@example.test", 390)
    page.goto(dashboard)
    expect(page.get_by_test_id("stat-pendingTasks")).to_have_attribute("data-value", "2")
    expect(page.get_by_test_id("dashboard-team-tasks")).to_have_count(0)
    recent = page.get_by_test_id("dashboard-recent")
    recent.get_by_role("link", name="Fixture other task", exact=False).click()
    page.get_by_role("button", name="Tamamla", exact=True).click()
    dialog = page.get_by_role("dialog", name="Görevi Tamamla")
    note = dialog.get_by_label("Tamamlama açıklaması")
    submit = dialog.get_by_role("button", name="Görevi tamamla", exact=True)
    expect(submit).to_be_disabled()
    note.fill("  ")
    expect(submit).to_be_disabled()
    note.fill("İşletme kartından tamamlandı.")
    submit.click()
    expect(dialog).to_have_count(0)
    expect(page.get_by_text("İşletme kartından tamamlandı.", exact=True)).to_be_visible()
    page.goto(dashboard)
    expect(page.get_by_test_id("stat-pendingTasks")).to_have_attribute("data-value", "1")
    print("PASS staff mobile view, recent operation completion, required note, persisted history and counter refresh.")
    browser.close()
