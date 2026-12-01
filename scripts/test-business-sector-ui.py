"""UI regression on the local fixture seeded by test-category-import.cjs."""
import os
import re
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright, expect

base = os.environ["IMPORT_TEST_BASE"]
assert urlparse(base).hostname == "127.0.0.1"
assert urlparse(os.environ["DATABASE_URL"]).path == "/category_import_fixture"
assert urlparse(os.environ["DATABASE_URL"]).hostname == "127.0.0.1"

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("REPORT_TEST_CHROMIUM", "/tmp/chromium"),
                                 args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"])
    ctx = browser.new_context(viewport={"width": 1440, "height": 1000})
    csrf = ctx.request.get(base + "/api/auth/csrf").json()["csrfToken"]
    ctx.request.post(base + "/api/auth/callback/credentials", form={
        "csrfToken": csrf, "email": "admin@example.test", "password": "local-test-password",
        "callbackUrl": base + "/agents?categoryId=fixture-short",
    }, max_redirects=0)
    assert ctx.request.get(base + "/api/auth/session").json()["user"]["email"] == "admin@example.test"
    page = ctx.new_page()
    page.set_default_timeout(15000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.goto(base + "/agents?categoryId=fixture-short")
    page.get_by_role("button", name="Yeni işletme", exact=True).click()
    dialog = page.get_by_role("dialog")
    expect(dialog.get_by_label("Sektör", exact=True)).to_be_visible()
    dialog.get_by_label("İşletme adı *", exact=True).fill("İmalat Fixture")
    dialog.get_by_label("Telefon *", exact=True).fill("02124444444")
    dialog.get_by_label("E-posta *", exact=True).fill("manufacturing@example.test")
    dialog.get_by_label("Sektör", exact=True).fill("İmalat")
    dialog.get_by_role("button", name=re.compile("Kaydet")).click()
    expect(dialog).to_have_count(0)
    table = page.locator("table").filter(visible=True)
    row = table.get_by_role("row").filter(has_text="İmalat Fixture")
    row.get_by_role("button", name="İmalat Fixture", exact=True).click()
    panel=page.get_by_test_id("agency-detail-panel")
    expect(panel.get_by_text("İmalat", exact=True)).to_be_visible()
    panel.get_by_role("button",name="Düzenle",exact=True).click()
    expect(panel.get_by_label("Sektör",exact=True)).to_have_value("İmalat")
    panel.get_by_label("Sektör",exact=True).fill("Lojistik")
    panel.get_by_role("button",name="Ortak bilgileri kaydet").click()
    expect(panel.get_by_text("Lojistik", exact=True)).to_be_visible()
    panel.get_by_role("button",name="Detay panelini kapat").click()
    row.get_by_role("checkbox").click()
    send = page.get_by_role("button", name="Mailing", exact=True).filter(has=page.locator("svg"))
    expect(send).to_be_visible()
    page.get_by_role("button",name="Filtreler",exact=True).click()
    dialog.get_by_label("Sektör",exact=True).select_option(label="Sağlık")
    dialog.get_by_role("button",name="Uygula",exact=True).click()
    expect(table.get_by_role("row").filter(has_text="Sağlık Firması 1")).to_be_visible()
    expect(table.get_by_role("row").filter(has_text="Lojistik Firması")).to_have_count(0)
    expect(row).to_have_count(0)
    expect(send).to_have_count(0)
    page.get_by_role("checkbox", name="Bu sayfadaki işletmeleri seç").click()
    expect(page.get_by_test_id("selection-count")).to_contain_text("2 seçili")
    # Only the mailing preview dialog is opened; never submit an email.
    send.click()
    expect(page.get_by_role("dialog").get_by_text("İşletme kategorisi", exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog")).to_have_count(0)
    table.get_by_role("button", name="Sağlık Firması 1",exact=True).click()
    expect(panel.get_by_text("Sektör", exact=True)).to_be_visible()
    expect(panel.get_by_text("Sağlık", exact=True)).to_be_visible()
    page.goto(base + "/agents?categoryId=fixture-0")
    page.get_by_role("button", name="Yeni işletme", exact=True).click()
    expect(dialog.get_by_label("TÜRSAB / Belge No *",exact=True)).to_be_visible()
    expect(dialog.get_by_label("Sektör",exact=True)).to_have_count(0)
    assert not errors, errors
    browser.close()
    print("PASS: short create/edit/detail, sector filter and selected mailing count; travel form unchanged; no message sent.")
