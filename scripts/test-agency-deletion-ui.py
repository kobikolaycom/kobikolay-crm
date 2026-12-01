"""Browser regression for synthetic agency_delete_fixture; no production data."""
import os
import re
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ["DELETE_TEST_BASE"]
db = urlparse(os.environ["DATABASE_URL"])
assert urlparse(base).hostname == db.hostname == "127.0.0.1"
assert db.path == "/agency_delete_fixture"
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("REPORT_TEST_CHROMIUM", "/tmp/chromium"),
                                 args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"])
    ctx = browser.new_context(viewport={"width": 1440, "height": 1000})
    csrf = ctx.request.get(base + "/api/auth/csrf").json()["csrfToken"]
    ctx.request.post(base + "/api/auth/callback/credentials", form={
        "csrfToken": csrf, "email": "admin@example.test", "password": "local-test-password",
        "callbackUrl": base + "/agents?categoryId=clean-category",
    }, max_redirects=0)
    assert ctx.request.get(base + "/api/auth/session").json()["user"]["email"] == "admin@example.test"
    page = ctx.new_page()
    page.set_default_timeout(15000)
    page.goto(base + "/agents?categoryId=clean-category")
    table = page.locator("table").filter(visible=True)
    def row(name):
        return table.get_by_role("row").filter(has=page.get_by_role("link", name=name, exact=True))

    # Single delete uses the same history guard.
    single = row("Single Clean")
    single.get_by_role("button", name="İşletmeyi Sil").click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_role("button", name="Evet, Sil").click()
    expect(single).to_have_count(0)
    # Bulk confirmation, cancellation and result after selecting a mixed set.
    page.get_by_role("checkbox", name="Bu sayfadaki işletmeleri seç").click()
    delete = page.get_by_role("button", name="Seçilenleri Sil")
    delete.click()
    expect(dialog.get_by_role("heading", name="Seçilen İşletmeleri Sil")).to_be_visible()
    dialog.get_by_role("button", name="Vazgeç").click()
    expect(row("Imported Clean 2")).to_be_visible()
    delete.click()
    dialog.get_by_role("button", name="Evet, Sil").click()
    expect(row("Imported Clean 2")).to_have_count(0)
    expect(row("Manual Clean")).to_have_count(0)
    for name in ("With Call", "With Note", "With Mail", "With Offer", "With Direct Offer",
                 "With Legacy Campaign", "With Campaign Log", "With Queued Mailing", "With Interaction Date", "Unsubscribed"):
        expect(row(name)).to_be_visible()
    expect(page.get_by_text("2 işletme silindi. 9 işlem geçmişi veya mailing kaydı olan işletme korundu.", exact=True)).to_be_visible()
    page.goto(base + "/agents?categoryId=other-category")
    expect(row("Other Category")).to_be_visible()
    browser.close()
    print("PASS: single/bulk selection confirmation, cancel, mixed result, preserved history and other category.")
