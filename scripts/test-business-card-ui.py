"""Verify the same shared business renders exactly the selected category's form."""
import json
import os
import subprocess
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ["DISCOVERY_TEST_BASE"]
db = urlparse(os.environ["DATABASE_URL"])
assert db.hostname == urlparse(base).hostname == "127.0.0.1" and db.path == "/discovery_fixture"
assert not os.environ.get("CRM_YENI_DATABASE_URL") and not os.environ.get("VERCEL_ENV")
fixture = json.loads(subprocess.check_output(["node", "--import", "tsx", "scripts/test-business-card.cjs"]))
types = {
    "short": ["İşletme adı", "Adres", "Telefon", "E-posta", "Yetkili kişi adı", "Sektör", "İl", "Instagram adresi"],
    "travel": ["Firma Adı", "TÜRSAB / Belge No", "Yetkili Kişi", "Telefon", "E-posta", "Adres", "İl", "İlçe", "Web Sitesi", "BTK Bölgesi"],
}
expect.set_options(timeout=20000)

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("REPORT_TEST_CHROMIUM", "/tmp/chromium"),
        args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-zygote", "--single-process"])
    ctx = browser.new_context(viewport={"width":1440,"height":950})
    csrf = ctx.request.get(base+"/api/auth/csrf").json()["csrfToken"]
    ctx.request.post(base+"/api/auth/callback/credentials", form={"csrfToken":csrf,"email":"discovery-admin@example.test",
        "password":"local-discovery-fixture-password","callbackUrl":base+"/agents"},max_redirects=0)
    assert ctx.request.get(base+"/api/auth/session").json()["user"]["id"] == "discovery-admin"
    page = ctx.new_page()
    errors, external = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    def protect(route):
        if urlparse(route.request.url).hostname != "127.0.0.1":
            external.append(route.request.url); route.abort()
        else:
            route.continue_()
    page.route("**/*", protect)

    def test_card(card, kind):
        fields = card.get_by_test_id("business-card-fields")
        expect(fields).to_be_visible()
        assert fields.locator("dt").all_text_contents() == types[kind]
        expect(fields.locator('[data-business-field="companyName"] dd')).to_have_text("Şeker CRM Kart Fixture")
        expect(fields.locator('[data-business-field="phone"] a')).to_have_attribute("href","tel:+902125550123")
        extra = card.get_by_test_id("business-card-extra-contact")
        expect(extra.locator('[data-business-field="phone"] dd')).to_have_text("+902125550124")
        if kind == "short":
            for key in ["documentNo","btkZone","district","website"]:
                expect(card.locator(f'[data-business-field="{key}"]')).to_have_count(0)
            expect(fields.locator('[data-business-field="instagramUrl"] a')).to_have_attribute("href","https://www.instagram.com/card_fixture/")
            expect(fields.locator('[data-business-field="sector"] dd')).to_have_text("Sağlık")
            assert "Fixture BTK" not in card.inner_text() and "0018675309" not in card.inner_text()
        else:
            for key in ["sector","instagramUrl"]:
                expect(card.locator(f'[data-business-field="{key}"]')).to_have_count(0)
            expect(fields.locator('[data-business-field="btkZone"] dd')).to_have_text("Fixture BTK")
            expect(fields.locator('[data-business-field="documentNo"] dd')).to_have_text("0018675309")
            expect(fields.locator('[data-business-field="website"] a')).to_have_attribute("href","https://card.example.test/")
            expect(extra.locator('[data-business-field="district"] dd')).to_have_text("Kadıköy")

    def open_panel(kind):
        page.set_viewport_size({"width":1440,"height":950})
        page.goto(base+"/agents?categoryId="+fixture[kind]["categoryId"])
        page.get_by_role("button",name="Şeker CRM Kart Fixture",exact=True).click()
        panel=page.get_by_test_id("agency-detail-panel")
        expect(panel).to_be_visible()
        test_card(panel,kind)
        for width,height in [(320,568),(390,844),(768,1024),(1440,950)]:
            page.set_viewport_size({"width":width,"height":height})
            assert panel.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        return panel

    panel=open_panel("short")
    panel.get_by_role("button",name="Düzenle",exact=True).click()
    expect(panel.get_by_role("textbox",name="Yetkili kişi adı",exact=True)).to_be_visible()
    expect(panel.get_by_role("textbox",name="BTK Bölgesi",exact=True)).to_have_count(0)
    panel.get_by_role("textbox",name="Yetkili kişi adı",exact=True).fill("Düzenlenen Yetkili")
    panel.get_by_role("button",name="Ortak bilgileri kaydet",exact=True).click()
    expect(panel.get_by_test_id("business-card-fields").locator('[data-business-field="authorizedPerson"] dd')).to_have_text("Düzenlenen Yetkili")
    panel.get_by_role("button",name="Detay panelini kapat").click()
    panel=open_panel("travel")
    expect(panel.get_by_test_id("business-card-fields").locator('[data-business-field="authorizedPerson"] dd')).to_have_text("Düzenlenen Yetkili")
    panel.get_by_role("button",name="Detay panelini kapat").click()
    for kind in ("short","travel"):
        page.goto(base+"/agents/"+fixture[kind]["agencyId"])
        card=page.get_by_test_id("agency-business-card")
        test_card(card,kind)
        for width,height in [(320,568),(390,844),(768,1024),(1440,950)]:
            page.set_viewport_size({"width":width,"height":height})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        expect(page.get_by_role("button",name="Çağrı Notu",exact=True)).to_be_visible()
    assert not errors and not external, (errors,external)
    print("PASS short/travel read and edit fields, same company in both categories, direct detail and panel, mobile/tablet/desktop, no external traffic.")
    browser.close()

subprocess.run(["node","--import","tsx","scripts/test-business-card.cjs","verify"],check=True)
