"""Browser acceptance checks against the isolated responsive fixture only."""
import os
import io
import re
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import Error as PlaywrightError, TimeoutError as PlaywrightTimeoutError, expect, sync_playwright
from openpyxl import load_workbook

BASE = os.environ.get("RESPONSIVE_TEST_BASE", "http://127.0.0.1:36432")
assert urlparse(BASE).hostname == "127.0.0.1"
assert urlparse(os.environ["DATABASE_URL"]).hostname == "127.0.0.1"
assert urlparse(os.environ["DATABASE_URL"]).path == "/responsive_ui_fixture"
assert not os.environ.get("CRM_YENI_DATABASE_URL") and not os.environ.get("VERCEL_ENV")
expect.set_options(timeout=25000)

SIZES = [(320, 568), (390, 844), (430, 932), (768, 1024), (1024, 768), (844, 390), (1440, 900)]
A, B = "responsive-a", "responsive-b"
SCREENSHOTS = os.environ.get("RESPONSIVE_SCREENSHOTS")


def authenticated(context):
    csrf = context.request.get(BASE + "/api/auth/csrf").json()["csrfToken"]
    context.request.post(BASE + "/api/auth/callback/credentials", form={
        "csrfToken": csrf, "email": "admin@example.test",
        "password": "responsive-fixture-only-password", "callbackUrl": BASE + "/dashboard",
    }, max_redirects=0)
    assert context.request.get(BASE + "/api/auth/session").json()["user"]["email"] == "admin@example.test"


def goto(page, path):
    page.goto(BASE + path, wait_until="domcontentloaded")
    expect(page.locator(".crm-main")).to_be_visible()
    page.wait_for_load_state("load")
    # A local Next development server restart can interrupt asset loading.
    # Verify the actual shell stylesheet, not just the server-rendered DOM.
    styled = """() => getComputedStyle(document.querySelector('.crm-shell')).display === 'flex' &&
        (innerWidth < 1280 ? getComputedStyle(document.querySelector('.crm-mobile-header')).display !== 'none' &&
        getComputedStyle(document.querySelector('aside')).display === 'none' :
        getComputedStyle(document.querySelector('.crm-mobile-header')).display === 'none')"""
    try:
        page.wait_for_function(styled, timeout=10000)
    except PlaywrightTimeoutError:
        page.reload(wait_until="load")
        page.wait_for_function(styled)
    # Wait for streamed route content to hydrate before exercising controls.
    page.wait_for_load_state("networkidle")


def fits(page):
    dimensions = page.evaluate("""() => ({
      viewport: innerWidth,
      root: document.documentElement.scrollWidth,
      main: document.querySelector('.crm-main')?.scrollWidth,
      mainWidth: document.querySelector('.crm-main')?.clientWidth,
    })""")
    assert dimensions["root"] <= dimensions["viewport"] + 1, dimensions
    if dimensions["main"]:
        assert dimensions["main"] <= dimensions["mainWidth"] + 1, dimensions


def within_viewport(page, locator):
    box = locator.filter(visible=True).bounding_box()
    assert box, "Element is missing"
    assert box["x"] >= -2 and box["x"] + box["width"] <= page.viewport_size["width"] + 2, box
    assert box["y"] >= -2 and box["y"] + box["height"] <= page.viewport_size["height"] + 2, box


def target_size(locator):
    box = locator.bounding_box()
    assert box and box["width"] >= 43.5 and box["height"] >= 43.5, box


def screenshot(page, name):
    if SCREENSHOTS:
        directory = Path(SCREENSHOTS)
        directory.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(directory / (name + ".png")))


def menu(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
    authenticated(context)
    page = context.new_page()
    goto(page, "/dashboard")
    nav = page.get_by_test_id("mobile-navigation")
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_function("height => Math.abs(window.visualViewport.height - height) < 2", arg=height)
        page.wait_for_function("height => Math.abs(document.querySelector('.crm-shell').getBoundingClientRect().height - height) < 2", arg=height)
        fits(page)
        if width < 1280:
            expect(nav).to_be_visible()
            within_viewport(page, nav)
            assert nav.bounding_box()["y"] + nav.bounding_box()["height"] >= height - 1, (width, height, nav.bounding_box())
            for link in nav.get_by_role("link").all():
                target_size(link)
            button = nav.get_by_role("button", name="Tüm menüler")
            target_size(button)
            button.click()
            sheet = page.get_by_role("dialog", name="Menü")
            expect(sheet).to_be_visible()
            within_viewport(page, sheet)
            target_size(sheet.get_by_role("button", name="Kapat", exact=True))
            screenshot(page, f"menu-{width}")
            sheet.get_by_role("button", name="Kapat", exact=True).click()
            expect(sheet).not_to_be_visible()
        else:
            expect(nav).not_to_be_visible()
            expect(page.locator("aside").filter(visible=True)).to_be_visible()
            assert 259 <= page.locator("aside").filter(visible=True).bounding_box()["width"] <= 261
    page.set_viewport_size({"width": 390, "height": 844})
    nav.get_by_role("button", name="Tüm menüler").click()
    page.get_by_role("dialog").get_by_role("link", name="Kategoriler", exact=True).click()
    expect(page).to_have_url(re.compile("/categories"))
    expect(page.get_by_role("dialog")).not_to_be_visible()
    nav.get_by_role("link", name="Ana ekran").click()
    expect(page).to_have_url(re.compile("/dashboard"))
    context.set_offline(True)
    expect(page.get_by_role("status").filter(has_text="Bağlantı yok")).to_be_visible()
    context.set_offline(False)
    expect(page.get_by_text("Bağlantı yok")).not_to_be_visible()
    context.close()
    print("PASS menu: 7 viewport sizes, bottom navigation, sheet, route changes, touch targets and offline status", flush=True)


def login(browser):
    context = browser.new_context(viewport={"width": 320, "height": 568}, is_mobile=True, has_touch=True)
    page = context.new_page()
    page.goto(BASE + "/")
    email = page.get_by_role("textbox", name="E-posta")
    password = page.get_by_label("Şifre", exact=True)
    submit = page.get_by_role("button", name="Giriş Yap", exact=True)
    expect(submit).to_be_visible()
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        fits(page)
        for field in (email, password):
            assert int(field.evaluate("(el) => parseInt(getComputedStyle(el).fontSize, 10)")) >= 16
            target_size(field)
        target_size(submit)
        screenshot(page, f"login-{width}")
    page.set_viewport_size({"width": 390, "height": 844})
    email.fill("admin@example.test")
    password.fill("responsive-fixture-only-password")
    password.focus()
    page.set_viewport_size({"width": 390, "height": 350})
    page.wait_for_function("document.documentElement.hasAttribute('data-crm-keyboard')")
    password.scroll_into_view_if_needed()
    within_viewport(page, password)
    within_viewport(page, submit)
    screenshot(page, "login-keyboard")
    page.set_viewport_size({"width": 390, "height": 844})
    password.blur()
    context.set_offline(True)
    submit.click()
    expect(page.get_by_text("Bağlantı yok. Bilgilerinizi koruduk. Tekrar deneyin.")).to_be_visible()
    expect(email).to_have_value("admin@example.test")
    expect(password).to_have_value("responsive-fixture-only-password")
    context.set_offline(False)
    requests = []
    page.on("request", lambda request: requests.append(request.url) if request.method == "POST" and "/api/auth/callback/credentials" in request.url else None)
    page.locator("form").evaluate("(form) => { form.requestSubmit(); form.requestSubmit(); }")
    expect(page).to_have_url(re.compile("/dashboard"))
    assert len(requests) == 1, requests
    context.close()
    print("PASS login: 7 sizes, focused keyboard viewport, offline input preservation and one login request after double submission", flush=True)


def dashboard(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
    authenticated(context)
    page = context.new_page()
    goto(page, "/dashboard")
    expect(page.get_by_text("Devam etmek için bir kategori seçin")).to_be_visible()
    expect(page.get_by_test_id("dashboard-stats")).to_have_count(0)
    picker = page.get_by_test_id("category-picker")
    picker.click()
    sheet = page.get_by_role("dialog", name="İşletme kategorisi")
    expect(sheet).to_be_visible()
    within_viewport(page, sheet)
    sheet.get_by_role("searchbox", name="Kategori ara").fill("ACENTE")
    option = sheet.get_by_role("option", name=re.compile("Acente Yazılım"))
    target_size(option)
    option.click()
    expect(page.get_by_test_id("stat-totalAgencies")).to_have_attribute("data-value", "60")
    expect(page.get_by_test_id("category-mailing-state")).to_have_attribute("data-state", "closed")
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_function("height => Math.abs(document.querySelector('.crm-shell').getBoundingClientRect().height - height) < 2", arg=height)
        fits(page)
        stats = page.get_by_test_id("dashboard-stats")
        columns = stats.evaluate("(el) => getComputedStyle(el).gridTemplateColumns.split(' ').length")
        assert columns == (1 if width < 768 else 2 if width < 1280 else 4), (width, columns)
        if width < 1280:
            expect(page.get_by_test_id("report-operation-row").first).to_be_visible()
            assert page.get_by_test_id("report-operation-row").first.evaluate("(el) => getComputedStyle(el).display") == "grid"
        screenshot(page, f"dashboard-{width}")
    page.set_viewport_size({"width": 390, "height": 844})
    # Status presentation uses the existing status polling; simulate the
    # sending response without starting a mailing or changing the fixture policy.
    page.route("**/api/dashboard?*section=mailing*", lambda route: route.fulfill(json={"state": "sending", "reason": "Örnek gönderim sürüyor."}))
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    expect(page.get_by_test_id("category-mailing-state")).to_have_attribute("data-state", "sending")
    expect(page.get_by_text("Gönderiliyor", exact=True)).to_be_visible()
    picker.click()
    sheet.get_by_role("option", name=re.compile("Türkiye Seyahat")).click()
    expect(page.get_by_test_id("stat-totalAgencies")).to_have_attribute("data-value", "5")
    expect(picker).to_have_attribute("aria-haspopup", "dialog")
    page.get_by_role("button", name="Seçimi kaldır", exact=True).click()
    expect(page.get_by_text("Devam etmek için bir kategori seçin")).to_be_visible()
    context.close()
    print("PASS dashboard: category counts and selection, seven sizes, one/two/four columns, mobile history cards, closed and live status presentation", flush=True)


def businesses(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
    authenticated(context)
    page = context.new_page()
    goto(page, "/agents?categoryId=" + A)
    count = page.get_by_test_id("record-count")
    expect(count).to_have_text("60 kayıt")
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_function("height => Math.abs(document.querySelector('.crm-shell').getBoundingClientRect().height - height) < 2", arg=height)
        fits(page)
        table = page.get_by_role("table")
        row = table.locator("tbody tr").first
        assert row.evaluate("(el) => getComputedStyle(el).display") == ("grid" if width < 1280 else "table-row")
        if width < 1280:
            primary = page.get_by_role("button", name="Yeni işletme")
            target_size(primary)
            within_viewport(page, primary)
            assert primary.bounding_box()["y"] > height / 2, (width, primary.bounding_box())
        screenshot(page, f"businesses-{width}")
    page.set_viewport_size({"width": 390, "height": 844})
    search = page.get_by_role("textbox", name="İşletme ara")
    search.fill("seker")
    expect(count).to_have_text("1 kayıt")
    expect(page.locator('td[data-field="business"]').get_by_role("button", name=re.compile("^Şeker Çağrı"))).to_be_visible()
    target_size(page.get_by_role("button", name="Aramayı temizle", exact=True))
    page.get_by_role("button", name="Aramayı temizle", exact=True).click()
    expect(count).to_have_text("60 kayıt")
    page.get_by_role("button", name=re.compile("^Filtreler")).click()
    dialog = page.get_by_role("dialog", name="Filtreler")
    within_viewport(page, dialog)
    dialog.get_by_role("button", name="Şehir", exact=True).click()
    city = page.get_by_role("dialog", name="Şehir", exact=True)
    within_viewport(page, city)
    city.get_by_role("option", name="İstanbul", exact=True).click()
    expect(dialog).to_be_visible()
    dialog.get_by_role("button", name="Uygula").click()
    expect(count).to_have_text("30 kayıt")
    page.get_by_role("button", name="Filtreleri temizle", exact=True).click()
    expect(count).to_have_text("60 kayıt")
    row = page.get_by_role("table").locator("tbody tr").first
    row.get_by_role("checkbox").click()
    expect(page.get_by_test_id("selection-count")).to_contain_text("1 seçili")
    bulk = page.locator(".crm-agency-bulk-actions")
    within_viewport(page, bulk)
    bulk.get_by_role("button", name="İşlemler", exact=True).click()
    expect(page.get_by_role("dialog", name="Seçili işletmeler")).to_be_visible()
    screenshot(page, "businesses-bulk-menu")
    page.get_by_role("dialog", name="Seçili işletmeler").get_by_role("button", name="İşletmeyi tamamen sil").click()
    delete_dialog = page.get_by_role("dialog")
    expect(delete_dialog.get_by_role("button", name="Kontrol et")).to_be_visible()
    delete_dialog.get_by_role("button", name="Vazgeç").click()
    bulk.get_by_role("button", name="Seçimi temizle").click()
    page.get_by_role("button", name="İşletme kategorisi seç").click()
    page.get_by_role("dialog", name="İşletme kategorisi").get_by_role("button", name=re.compile("Türkiye Seyahat")).click()
    expect(count).to_have_text("5 kayıt")
    page.get_by_role("button", name="Yeni işletme").click()
    create = page.get_by_role("dialog", name="Yeni işletme")
    within_viewport(page, create)
    expect(create.get_by_text("TÜRSAB / Belge No *")).to_be_visible()
    create.get_by_role("button", name="Vazgeç").click()
    context.close()
    print("PASS businesses: responsive cards/table, sticky actions, Turkish search, filter sheet, correct counts, selection, deletion confirmation and travel form", flush=True)


def details(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
    authenticated(context)
    page = context.new_page()
    goto(page, "/agents?categoryId=" + A + "&search=seker")
    page.locator('td[data-field="business"]').get_by_role("button").click()
    panel = page.get_by_test_id("agency-detail-panel")
    expect(panel.get_by_text("Ortak işletme bilgileri")).to_be_visible()
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_function("height => Math.abs(document.querySelector('.crm-shell').getBoundingClientRect().height - height) < 2", arg=height)
        if width < 1280:
            page.wait_for_function("height => Math.abs(document.querySelector('.crm-agency-detail').getBoundingClientRect().height - height) < 2", arg=height)
        within_viewport(page, panel)
        if width < 1280:
            action = panel.get_by_role("button", name="Not yaz", exact=True)
            target_size(action)
            within_viewport(page, action)
        else:
            page.wait_for_function("Math.abs(document.querySelector('.crm-agency-detail').getBoundingClientRect().width - 580) < 2")
        screenshot(page, f"detail-panel-{width}")
    page.set_viewport_size({"width": 390, "height": 844})
    panel.get_by_role("button", name="Not yaz", exact=True).click()
    note = panel.locator("#agency-note-form textarea")
    save = panel.get_by_role("button", name="Notu kaydet")
    marker = "Mobil test notu " + str(os.getpid())
    note.fill(marker)
    page.set_viewport_size({"width": 390, "height": 350})
    page.wait_for_function("document.documentElement.hasAttribute('data-crm-keyboard')")
    page.wait_for_function("Math.abs(document.querySelector('.crm-agency-detail').getBoundingClientRect().height - 350) < 2")
    note.scroll_into_view_if_needed()
    within_viewport(page, note)
    within_viewport(page, save)
    screenshot(page, "detail-keyboard")
    context.set_offline(True)
    save.click()
    expect(panel.get_by_role("alert").filter(has_text="Bağlantı kesildi")).to_be_visible()
    expect(note).to_have_value(marker)
    context.set_offline(False)
    page.set_viewport_size({"width": 390, "height": 844})
    requests = []
    page.on("request", lambda req: requests.append(req.url) if req.method == "POST" and req.url.endswith("/api/agencies/workspace") else None)
    network = context.new_cdp_session(page)
    network.send("Network.enable")
    network.send("Network.emulateNetworkConditions", {"offline": False, "latency": 600, "downloadThroughput": 64000, "uploadThroughput": 32000})
    panel.locator("#agency-note-form").evaluate("(form) => { form.requestSubmit(); form.requestSubmit(); }")
    expect(panel.get_by_role("button", name="Kaydediliyor…", exact=True)).to_be_disabled()
    expect(panel.get_by_text("Not kaydedildi.")).to_be_visible()
    expect(panel.get_by_text(marker, exact=True)).to_have_count(1)
    assert len(requests) == 1, requests
    network.send("Network.emulateNetworkConditions", {"offline": False, "latency": 0, "downloadThroughput": -1, "uploadThroughput": -1})
    network.detach()
    panel.get_by_role("button", name="Görüşme", exact=True).click()
    panel.get_by_role("button", name="Görüşme sonucu").click()
    page.get_by_role("dialog", name="Görüşme sonucu", exact=True).get_by_role("option", name="İyi", exact=True).click()
    expect(panel.get_by_role("button", name="Görüşme sonucu")).to_have_text("İyi")
    # A changed draft must never be sent or discarded accidentally.
    expect(panel.get_by_role("button", name="Mail gönder")).to_be_disabled()
    page.once("dialog", lambda dialog: dialog.accept())
    panel.get_by_role("button", name="Detay panelini kapat").click()
    expect(panel).to_have_count(0)
    # The full detail route is also reachable from Dashboard/history.
    goto(page, "/agents/responsive-firm-1")
    expect(page.get_by_role("heading", name=re.compile("^Şeker Çağrı")).first).to_be_visible()
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        fits(page)
        if width < 1280:
            within_viewport(page, page.locator(".crm-agency-full-actions"))
        screenshot(page, f"detail-page-{width}")
    page.set_viewport_size({"width": 390, "height": 844})
    page.locator(".crm-agency-full-actions").get_by_role("button", name="Not yaz").click()
    expect(page.get_by_role("dialog", name="Not Ekle")).to_be_visible()
    context.close()
    print("PASS firm detail: panel and direct page, quick actions, keyboard area, offline draft, slow network pending lock and exactly one persisted note", flush=True)


def history(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
    authenticated(context)
    page = context.new_page()
    goto(page, "/dashboard?kategori=" + A)
    page.get_by_test_id("mobile-navigation").get_by_role("link", name="İşlemler").click()
    expect(page.get_by_test_id("activities-category")).to_have_attribute("data-category-id", A)
    total = page.get_by_test_id("report-total")
    original_total = int(total.get_attribute("data-total"))
    assert original_total >= 57
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        fits(page)
        expect(page.get_by_test_id("report-operation-row")).to_have_count(50)
        if width < 1280:
            within_viewport(page, page.get_by_role("navigation", name="İşlem geçmişi sayfaları"))
        screenshot(page, f"history-{width}")
    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_role("navigation", name="İşlem geçmişi sayfaları").get_by_role("link", name="Sonraki").click()
    expect(page.get_by_test_id("report-page")).to_have_attribute("data-page", "2")
    page.get_by_role("button", name=re.compile("^Filtreler")).click()
    dialog = page.get_by_role("dialog", name="İşlem filtreleri")
    dialog.get_by_role("button", name="İşlem türü").click()
    page.get_by_role("dialog", name="İşlem türü", exact=True).get_by_role("option", name="Çağrı", exact=True).click()
    dialog.get_by_role("button", name="Uygula").click()
    expect(total).to_have_attribute("data-total", "55")
    expect(page.get_by_test_id("report-page")).to_have_attribute("data-page", "1")
    page.get_by_role("button", name="Temizle", exact=True).click()
    expect(total).to_have_attribute("data-total", str(original_total))
    page.get_by_test_id("category-picker").click()
    page.get_by_role("option", name=re.compile("Türkiye Seyahat")).click()
    expect(page.get_by_text("Bu kategori için henüz işlem kaydı yok")).to_be_visible()
    expect(page.get_by_test_id("category-picker")).to_have_attribute("aria-haspopup", "dialog")
    page.get_by_test_id("mobile-navigation").get_by_role("link", name="Ana ekran").click()
    expect(page.get_by_test_id("dashboard-category")).to_have_attribute("data-category-id", B)
    context.close()
    print("PASS history: shared category, 50-row pagination, mobile filters, reset to page one, empty state, seven sizes", flush=True)


def mailing(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
    authenticated(context)
    page = context.new_page()
    goto(page, "/offers")
    expect(page.get_by_text("Gönderim kapalı", exact=True).first).to_be_visible()
    pause = page.get_by_role("button", name="Tüm toplu gönderimleri duraklat", exact=True)
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        fits(page)
        if width < 1280:
            target_size(pause)
            within_viewport(page, pause)
        screenshot(page, f"mailing-controls-{width}")
    page.set_viewport_size({"width": 390, "height": 844})
    page.locator(".crm-main").evaluate("(el) => {el.scrollTop=el.scrollHeight}")
    within_viewport(page, pause)
    pause.click()
    expect(page.get_by_text("İşlem kaydedildi.", exact=True).first).to_be_visible()
    expect(page.get_by_role("button", name="Devam et", exact=True)).to_be_disabled()
    goto(page, "/agents?categoryId=" + A + "&search=seker")
    page.get_by_role("table").locator("tbody tr").first.get_by_role("checkbox").click()
    page.locator(".crm-agency-bulk-actions").get_by_role("button", name="Mailing", exact=True).click()
    composer = page.get_by_test_id("mailing-composer")
    expect(composer.get_by_test_id("mailing-category-count")).to_have_text("60")
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_function("() => { const r=document.querySelector('[data-testid=mailing-composer]').getBoundingClientRect(); return r.top >= -1 && r.bottom <= innerHeight+1 && r.left >= -1 && r.right <= innerWidth+1; }")
        within_viewport(page, composer)
        if width < 1280:
            target_size(composer.get_by_role("button", name="Alıcıları Önizle"))
            within_viewport(page, composer.get_by_role("button", name="Onayla ve Gönderimi Başlat"))
        screenshot(page, f"mailing-composer-{width}")
    page.set_viewport_size({"width": 390, "height": 844})
    composer.get_by_role("button", name="E-posta Şablonu", exact=True).click()
    page.get_by_role("dialog", name="E-posta Şablonu", exact=True).get_by_role("option", name="Kurumsal tanıtım").click()
    composer.get_by_role("button", name="Gönderici Hesabı", exact=True).click()
    sender = page.get_by_role("dialog", name="Gönderici hesabı", exact=True)
    expect(sender).to_be_visible()
    within_viewport(page, sender)
    sender.get_by_role("checkbox", name="Test SMTP seç").click()
    sender.get_by_role("checkbox", name="Test Destek seç").click()
    sender.get_by_role("button", name="Tamam").click()
    expect(composer.get_by_role("button", name="Gönderici Hesabı", exact=True)).to_contain_text("2 gönderici hesabı seçildi")
    composer.get_by_role("button", name="Alıcıları Önizle").click()
    expect(composer.get_by_role("region", name="Alıcı önizlemesi")).to_be_visible()
    expect(composer.get_by_role("button", name="Onayla ve Gönderimi Başlat")).to_be_disabled()
    screenshot(page, "mailing-preview-390")
    composer.get_by_role("button", name="Mailing penceresini kapat").click()
    # Simulate the two missing configuration states; no mail is ever sent.
    def missing_configuration(route):
        response = route.fetch()
        data = response.json()
        data["templates"] = []
        data["accounts"] = []
        route.fulfill(response=response, json=data)
    page.route("**/api/mailings?*", missing_configuration)
    page.locator(".crm-agency-bulk-actions").get_by_role("button", name="Mailing", exact=True).click()
    expect(composer.get_by_text("Bu kategoriye atanmış bir e-posta şablonu bulunmuyor.")).to_be_visible()
    expect(composer.get_by_text("Gönderimi başlatabilmek için en az bir aktif e-posta hesabı tanımlamanız gerekiyor.")).to_be_visible()
    expect(composer.get_by_role("button", name="Onayla ve Gönderimi Başlat")).to_be_disabled()
    screenshot(page, "mailing-empty-390")
    context.close()
    print("PASS mailing: sticky stop, closed release gate, separate two-account selection, previews, no-config warnings, seven sizes; no delivery", flush=True)


def templates(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
    authenticated(context)
    page = context.new_page()
    goto(page, "/mail-sablonlari")
    expect(page.get_by_role("heading", name="Mail Şablonları", exact=True)).to_be_visible()
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        fits(page)
        if width < 1280:
            create = page.get_by_role("button", name="Yeni Şablon", exact=True)
            target_size(create)
            within_viewport(page, create)
        screenshot(page, f"templates-{width}")
    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_role("button", name="Yeni Şablon", exact=True).click()
    editor = page.get_by_role("dialog", name="Yeni Şablon Oluştur")
    expect(editor).to_be_visible()
    expect(editor.get_by_role("button", name="Oluştur", exact=True)).to_be_disabled()
    title = "Mobil Şablon " + str(os.getpid())
    editor.get_by_label("Şablon Adı *").fill(title)
    editor.get_by_role("button", name="İşletme kategorisi", exact=True).click()
    page.get_by_role("dialog", name="İşletme kategorisi", exact=True).get_by_role("option", name="Acente Yazılım").click()
    content = editor.get_by_label("İçerik *")
    content.fill("Mobil test içeriği ")
    editor.get_by_role("button", name=re.compile("Şirket Adı")).click()
    expect(content).to_have_value(re.compile(r".*\{\{companyName\}\}"))
    content.focus()
    page.set_viewport_size({"width": 390, "height": 380})
    page.wait_for_function("document.documentElement.hasAttribute('data-crm-keyboard')")
    content.scroll_into_view_if_needed()
    within_viewport(page, content)
    within_viewport(page, editor.get_by_role("button", name="Oluştur", exact=True))
    screenshot(page, "template-keyboard")
    page.set_viewport_size({"width": 390, "height": 844})
    context.set_offline(True)
    editor.get_by_role("button", name="Oluştur", exact=True).click()
    expect(page.get_by_text("Bağlantı yok. Şablon bilgileri korundu. Tekrar deneyin.")).to_be_visible()
    expect(content).to_have_value(re.compile(r".*\{\{companyName\}\}"))
    context.set_offline(False)
    editor.get_by_role("button", name="Oluştur", exact=True).evaluate("(el) => {el.click();el.click();}")
    expect(editor).not_to_be_visible()
    expect(page.get_by_role("heading", name=title, exact=True)).to_have_count(1)
    card = page.locator(".group").filter(has=page.get_by_role("heading", name=title, exact=True))
    card.get_by_role("button", name="Sil", exact=True).click()
    delete = page.get_by_role("dialog", name="Şablonu Sil")
    expect(delete.get_by_role("button", name="Evet, Sil")).to_be_visible()
    delete.get_by_role("button", name="Vazgeç").click()
    expect(page.get_by_role("heading", name=title, exact=True)).to_be_visible()
    context.close()
    print("PASS templates: seven sizes, category-required editor, touch placeholder, keyboard, offline draft, one create and deletion confirmation", flush=True)


def excel(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, accept_downloads=True)
    authenticated(context)
    page = context.new_page()
    goto(page, "/agents?categoryId=responsive-empty")
    count = page.get_by_test_id("record-count")
    before = int(count.inner_text().split()[0].replace(".", ""))
    def excel_action(name):
        page.get_by_role("button", name="Excel işlemleri", exact=True).click()
        page.get_by_role("dialog", name="Excel işlemleri").get_by_role("button", name=name, exact=True).click()
    excel_action("Şablon indir")
    template = page.get_by_role("dialog", name="Örnek Excel şablonu")
    with page.expect_download() as downloaded:
        template.get_by_role("link", name="Şablonu indir").click()
    short = load_workbook(io.BytesIO(Path(downloaded.value.path()).read_bytes()))
    short_headers = [cell.value for cell in short["Veri"][1]]
    assert short_headers[0] == "İşletme adı *"
    assert short["Veri"]["A2"].value.startswith("ÖRNEK")
    expect(template.get_by_role("heading", name="Örnek Excel şablonu")).to_be_visible()
    template.get_by_role("button", name="Hedef kategori").click()
    page.get_by_role("dialog", name="Hedef kategori", exact=True).get_by_role("option", name=re.compile("Türkiye Seyahat")).click()
    with page.expect_download() as downloaded:
        template.get_by_role("link", name="Şablonu indir").click()
    travel = load_workbook(io.BytesIO(Path(downloaded.value.path()).read_bytes()), read_only=True)
    assert travel["Veri"]["B1"].value == "TÜRSAB / Belge No *"
    travel.close()
    template.get_by_role("button", name="Kapat", exact=True).click()
    excel_action("İçe aktar")
    dialog = page.get_by_role("dialog", name="Excel ile içe aktar")
    marker = "Mobil Excel Firma " + str(os.getpid())
    values = {"İşletme adı": marker, "Telefon": "02124567890", "E-posta": f"mobil{os.getpid()}@example.test",
              "Adres": "Örnek Şişli İstanbul", "Yetkili kişi adı": "İpek Şeker", "Sektör": "Turizm", "İl": "İstanbul"}
    row = [values.get(str(header).rstrip(" *"), "") for header in short_headers]
    short["Veri"].append(row)
    short["Veri"].append(["Hatalı örnek satır"])
    output = io.BytesIO()
    short.save(output)
    dialog.get_by_label("Excel dosyası", exact=True).set_input_files({
        "name": "mobil-ornek.xlsx", "mimeType": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "buffer": output.getvalue(),
    })
    context.set_offline(True)
    dialog.get_by_role("button", name="Alanları eşleştir ve önizle").click()
    expect(dialog.get_by_text("Bağlantı yok. Dosyanız ve seçimleriniz korundu. Tekrar deneyin.")).to_be_visible()
    expect(dialog.get_by_text("mobil-ornek.xlsx", exact=True)).to_be_visible()
    context.set_offline(False)
    dialog.get_by_role("button", name="Alanları eşleştir ve önizle").click()
    expect(dialog.get_by_text("Hatalı satırlar", exact=True)).to_be_visible()
    expect(dialog.get_by_role("button", name="1 kaydı aktar")).to_be_enabled()
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_function("() => {const r=document.querySelector('.crm-excel-dialog').getBoundingClientRect();return r.top>=-1&&r.bottom<=innerHeight+1;}")
        within_viewport(page, dialog)
        if width < 1280:
            within_viewport(page, dialog.get_by_role("button", name="1 kaydı aktar"))
        screenshot(page, f"excel-import-{width}")
    page.set_viewport_size({"width": 390, "height": 844})
    dialog.get_by_role("button", name="1 kaydı aktar").evaluate("(el)=>{el.click();el.click();}")
    expect(dialog.get_by_text(re.compile("^Aktarım tamamlandı"))).to_be_visible()
    dialog.get_by_role("button", name="Kapat", exact=True).last.click()
    expect(count).to_have_text(f"{before+1} kayıt")
    page.get_by_role("textbox", name="İşletme ara").fill(marker)
    expect(count).to_have_text("1 kayıt")
    excel_action("Dışa aktar")
    exporter = page.get_by_role("dialog", name="Excel ile dışa aktar")
    with page.expect_download() as downloaded:
        exporter.get_by_role("button", name="Excel indir").click()
    exported = load_workbook(io.BytesIO(Path(downloaded.value.path()).read_bytes()), read_only=True)
    assert exported["Veri"].max_row == 2 and exported["Veri"]["A2"].value == marker
    exported.close()
    expect(exporter.get_by_role("link", name="Hazırlanan dosyayı indir")).to_be_visible()
    context.close()
    print("PASS Excel: both form templates, native file picker, offline file retention, preview/invalid row, one import and matching downloaded workbook, seven sizes", flush=True)


def settings(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
    authenticated(context)
    page = context.new_page()
    goto(page, "/settings")
    expect(page.get_by_role("heading", name="Sistem Ayarları", exact=True)).to_be_visible()
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        fits(page)
        screenshot(page, f"settings-{width}")
    page.set_viewport_size({"width": 390, "height": 844})
    goto(page, "/settings/integrations/eposta")
    expect(page.get_by_text("Test SMTP", exact=True)).to_be_visible()
    nav = page.get_by_role("navigation", name="Entegrasyonlar")
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        fits(page)
        if width < 1280:
            for link in nav.get_by_role("link").all():
                target_size(link)
        screenshot(page, f"integrations-{width}")
    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_role("button", name="Düzenle / test et").first.click()
    form = page.locator(".crm-integration-form")
    expect(form).to_be_visible()
    expect(form.get_by_label("Şifre", exact=True)).to_have_value("")
    expect(form.get_by_label("Şifre", exact=True)).to_have_attribute("type", "password")
    form.get_by_label("Hesap adı", exact=True).fill("Mobil geçici isim")
    form.get_by_role("button", name="Güvenlik türü").click()
    page.get_by_role("dialog", name="Güvenlik türü", exact=True).get_by_role("option", name="STARTTLS").click()
    context.set_offline(True)
    form.get_by_role("button", name="Kaydet", exact=True).click()
    expect(form.get_by_text("Bağlantı yok. Ayarlarınız korundu. Tekrar deneyin.")).to_be_visible()
    expect(form.get_by_label("Hesap adı", exact=True)).to_have_value("Mobil geçici isim")
    context.set_offline(False)
    nav.get_by_role("link", name="Google Places API").click()
    confirm = page.get_by_role("dialog", name="Kaydedilmemiş değişiklikler var")
    expect(confirm).to_be_visible()
    confirm.get_by_role("button", name="Vazgeç").click()
    expect(page).to_have_url(re.compile("/google-places$"))
    expect(form.get_by_label("API anahtarı")).to_have_attribute("type", "password")
    expect(form.get_by_label("Hesap adı", exact=True)).to_have_count(0)
    for tab, field in [("WhatsApp Business","Phone Number ID"),("Meta / Instagram","Uygulama kimliği"),("Meta Conversions API","Veri kümesi kimliği")]:
        nav.get_by_role("link", name=tab, exact=True).click()
        expect(form.get_by_label(field, exact=True)).to_be_visible()
        expect(form.get_by_label("API anahtarı", exact=True)).to_have_count(0)
        fits(page)
    page.reload()
    expect(nav.get_by_role("link", name="Meta Conversions API", exact=True)).to_have_attribute("aria-current","page")
    expect(form.get_by_label("Veri kümesi kimliği")).to_be_visible()
    nav.get_by_role("link", name="E-posta (SMTP)", exact=True).click()
    page.get_by_role("button", name="Hesap ekle").click()
    expect(form.get_by_role("heading", name="Yeni SMTP hesabı")).to_be_visible()
    form.get_by_role("button", name="Kaydet", exact=True).click()
    expect(form.get_by_text("Hesap adı zorunludur.")).to_be_visible()
    screenshot(page, "integrations-form-390")
    # Other settings pages: users, roles, branding and modules. No mutation
    # or real integration test is performed in these screens.
    for path, heading in [("/settings/users","Personel Yönetimi"),("/settings/roles","Rol Yönetimi"),("/settings/corporate","Kurumsal Kimlik"),("/settings/modules","Sistem Modülleri")]:
        goto(page, path)
        if path.endswith("modules"):
            expect(page.locator(".crm-main h2").first).to_be_visible()
        else:
            expect(page.get_by_role("heading", name=heading, exact=True)).to_be_visible()
        for width, height in [(320,568),(390,844),(768,1024),(1024,768),(844,390),(1440,900)]:
            page.set_viewport_size({"width":width,"height":height})
            fits(page)
        page.set_viewport_size({"width":390,"height":844})
        screenshot(page, "settings-"+path.rsplit("/",1)[1]+"-390")
        if path.endswith("users"):
            page.get_by_role("button", name="Personeli sil").last.click()
            deletion=page.get_by_role("dialog",name="Personeli Sil")
            expect(deletion.get_by_role("button",name="Evet, Sil")).to_be_visible()
            deletion.get_by_role("button",name="İptal").click()
            expect(page.get_by_text("Şule Temsilci",exact=True).filter(visible=True)).to_be_visible()
        if path.endswith("roles"):
            page.get_by_role("button",name="Yeni Rol Ekle").click()
            role=page.get_by_role("dialog",name="Yeni Rol Oluştur")
            within_viewport(page,role)
            target_size(role.get_by_role("button",name="Rolü Oluştur"))
            role.get_by_role("button",name="İptal").click()
    context.close()
    print("PASS settings: seven sizes, five tabs, URL persistence, masked passwords, offline draft, validation and mobile personnel deletion confirmation; roles, branding and modules", flush=True)


def categories(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
    authenticated(context)
    page = context.new_page()
    goto(page, "/categories")
    expect(page.get_by_role("heading", name="Kategoriler", exact=True)).to_be_visible()
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        fits(page)
        if width < 1280:
            target_size(page.get_by_role("button", name="Yeni Ekle", exact=True))
            within_viewport(page, page.get_by_role("button", name="Yeni Ekle", exact=True))
            target_size(page.get_by_role("button", name="Acente Yazılım kategorisini düzenle"))
        screenshot(page, f"categories-{width}")
    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_role("button", name="Yeni Ekle", exact=True).click()
    dialog = page.get_by_role("dialog", name="Yeni Kategori Ekle")
    within_viewport(page, dialog)
    name = "Mobil sektör örneği " + str(os.getpid())
    dialog.get_by_label("Kategori Adı *", exact=True).fill(name)
    save = dialog.get_by_role("button", name="Kaydet", exact=True)
    expect(save).to_be_disabled()
    dialog.get_by_role("button", name="Form tipi", exact=True).click()
    picker = page.get_by_role("dialog", name="Form tipi", exact=True)
    within_viewport(page, picker)
    expect(picker.get_by_role("option", name="Seyahat Acentesi Formu")).to_be_visible()
    picker.get_by_role("option", name="Kısa Form", exact=True).click()
    expect(save).to_be_enabled()
    context.set_offline(True)
    save.click()
    expect(page.get_by_text("Bağlantı yok. Girdiğiniz bilgiler korundu. Tekrar deneyin.")).to_be_visible()
    expect(dialog.get_by_label("Kategori Adı *", exact=True)).to_have_value(name)
    context.set_offline(False)
    screenshot(page, "categories-form-390")
    requests = []
    page.on("request", lambda req: requests.append(req.url) if req.method == "POST" and req.url.endswith("/categories") else None)
    save.evaluate("button => { button.click(); button.click(); }")
    expect(page.get_by_role("heading", name=name, exact=True)).to_have_count(1)
    assert len(requests) == 1, requests
    page.wait_for_load_state("networkidle")
    page.get_by_role("button", name=name+" kategorisini düzenle").click()
    edit = page.get_by_role("dialog", name="Kategoriyi Düzenle")
    expect(edit.get_by_label("Form tipi", exact=True)).to_have_attribute("readonly", "")
    expect(edit.get_by_label("Form tipi", exact=True)).to_have_value("Kısa Form")
    edit.get_by_role("button", name="İptal").click()
    page.get_by_role("button", name=name+" kategorisini sil").click()
    deletion = page.get_by_role("dialog", name="Kategoriyi Sil")
    expect(deletion.get_by_role("button", name="Sil", exact=True)).to_be_visible()
    deletion.get_by_role("button", name="İptal").click()
    expect(page.get_by_role("heading", name=name, exact=True)).to_have_count(1)
    context.close()
    print("PASS categories: seven sizes, reachable controls, required/immutable form type, offline retention, one category after repeated taps, deletion confirmation", flush=True)


def discovery(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, accept_downloads=True)
    authenticated(context)
    page = context.new_page()
    requested, pending, external = [], [], []
    row = {"provider":"openstreetmap", "sourceId":"osm:node:99101", "sourceUrl":"https://example.test/source", "observedAt":"2026-01-01T00:00:00Z",
           "companyName":"Şeker Çiçek Atölyesi – Mobil test", "address":"İğde Sokak 12", "country":"Türkiye", "province":"Ankara", "district":"Çankaya", "neighborhood":"Ayrancı",
           "sector":"Çiçekçi", "phone":"02165550101", "email":"iletisim@fixture.example.test", "website":"https://fixture.example.test/cok-uzun-bir-web-sitesi-adresi", "instagramUsername":"fixture", "instagramUrl":"https://example.test/fixture", "phoneSource":"https://example.test/phone", "emailSource":"https://example.test/email", "instagramSource":"", "websiteState":"pending", "attribution":"© OpenStreetMap contributors", "licenseUrl":"https://www.openstreetmap.org/copyright", "token":"synthetic-ui-test-only"}
    other = {**row, "sourceId":"osm:node:99102", "companyName":"İletişimsiz örnek", "phone":"", "email":"", "website":"", "instagramUrl":"", "websiteState":"no_website", "token":"synthetic-ui-test-only-2"}

    def local_only(route):
        if urlparse(route.request.url).hostname != "127.0.0.1":
            external.append(route.request.url)
            route.abort()
        else:
            route.continue_()

    def mock(route):
        req = route.request
        if req.method == "GET":
            kind = parse_qs(urlparse(req.url).query).get("kind", [""])[0]
            route.fulfill(json={"locations":[{"id":6001,"name":"Çankaya"},{"id":6002,"name":"Keçiören"}] if kind == "district" else [{"id":11,"name":"Ayrancı"}]})
            return
        payload = req.post_data_json
        action = payload["action"]
        requested.append(action)
        if action == "search":
            assert payload["search"]["province"] == "Ankara" and payload["search"]["district"] == "Çankaya"
            route.fulfill(json={"rows":[row,other]})
        elif action == "enrich":
            pending.append(route)
        elif action == "import":
            assert payload["categoryId"] == A and len(payload["rows"]) == 1
            route.fulfill(json={"outcomes":[{"sourceId":row["sourceId"],"status":"new","message":"Yalnızca yerel önizleme sonucu"}]})
        elif action == "export":
            route.fulfill(status=200, content_type="text/csv", body="İşletme\nŞeker Çiçek Atölyesi\n")
        else:
            raise AssertionError(action)

    page.route("**/*", local_only)
    page.route("**/api/discovery**", mock)
    goto(page, "/business-discovery")
    expect(page.get_by_role("heading", name="İşletme Keşfi", exact=True)).to_be_visible()
    picker = lambda label: page.get_by_role("combobox", name=label, exact=label!="Mahalle")
    for width,height in SIZES:
        page.set_viewport_size({"width":width,"height":height})
        fits(page)
        if width < 1280:
            target_size(picker("Ülke"))
            target_size(page.get_by_role("button", name="Ülke seçimini temizle", exact=True))
            within_viewport(page, page.get_by_role("button", name="Taramayı başlat", exact=True))
        screenshot(page, f"discovery-{width}")
    page.set_viewport_size({"width":390,"height":844})

    def choose(label, option, query):
        picker(label).click()
        panel = page.get_by_role("dialog", name=label, exact=True)
        within_viewport(page,panel)
        search = panel.get_by_role("textbox", name=label+" ara", exact=True)
        search.fill(query)
        choice = panel.get_by_role("option", name=option, exact=True)
        target_size(choice)
        choice.click()
        expect(picker(label)).to_contain_text(option)

    choose("İl / şehir","Ankara","ankara")
    choose("İlçe","Çankaya","cankaya")
    choose("Mahalle","Ayrancı","ayranci")
    clear = page.get_by_role("button", name="İlçe seçimini temizle", exact=True)
    target_size(clear)
    clear.click()
    expect(picker("Mahalle")).to_be_disabled()
    choose("İlçe","Çankaya","cankaya")
    page.get_by_label("Sektör veya işletme adı", exact=True).fill("çiçekçi")
    start = page.get_by_role("button", name="Taramayı başlat", exact=True)
    expect(start).to_be_disabled()
    page.get_by_role("button", name="Hedef kategori", exact=True).click()
    page.get_by_role("dialog", name="Hedef kategori", exact=True).get_by_role("option",name="Acente Yazılım",exact=True).click()
    expect(start).to_be_enabled()
    start.evaluate("button => { button.click(); button.click(); }")
    expect(page.locator(".crm-discovery-results tbody tr")).to_have_count(2)
    expect(page.get_by_role("button", name="Durdur", exact=True)).to_be_enabled()
    page.get_by_role("button",name="Durdur",exact=True).click()
    expect(page.get_by_text("Tarama durduruldu. Bulunan sonuçlar korundu.")).to_be_visible()
    for route in pending:
        try:
            route.abort("aborted")
        except PlaywrightError:
            # The browser may already have cancelled the held fixture request.
            pass
    assert requested.count("search") == 1, requested
    for width,height in SIZES:
        page.set_viewport_size({"width":width,"height":height})
        fits(page)
        if width < 1280:
            table = page.locator(".crm-discovery-results")
            assert table.evaluate("el=>el.scrollWidth<=el.clientWidth+1")
        page.locator(".crm-discovery-results tbody tr").first.scroll_into_view_if_needed()
        screenshot(page,f"discovery-results-{width}")
    page.set_viewport_size({"width":390,"height":844})
    page.get_by_role("button",name="Tüm uygunları seç (1)").click()
    transfer = page.get_by_role("button",name="Seçilenleri aktar (1)")
    expect(transfer).to_be_enabled()
    context.set_offline(True)
    transfer.click()
    expect(page.get_by_text("Bağlantı yok. Seçiminiz korundu. Tekrar deneyin.")).to_be_visible()
    expect(transfer).to_be_enabled()
    context.set_offline(False)
    page.on("dialog", lambda dialog: dialog.accept())
    transfer.evaluate("button=>{button.click();button.click();}")
    expect(page.get_by_text("1 yeni işletme, 0 kategoriye bağlandı, 0 zaten kayıtlı.")).to_be_visible()
    assert requested.count("import") == 1, requested
    with page.expect_download() as downloaded:
        page.get_by_role("button",name="CSV",exact=True).click()
    assert downloaded.value.suggested_filename == "isletme-kesfi.csv"
    assert not external, "External request was attempted during fixture test"
    context.close()
    print("PASS discovery: seven sizes, location sheets and cascading clears, card results, one scan, stop, selection retained offline, one mock import, CSV download, zero external requests", flush=True)


def desktop(browser):
    context = browser.new_context(viewport={"width":1440,"height":900}, has_touch=False)
    authenticated(context)
    page = context.new_page()
    for path in ["/dashboard?kategori="+A,"/agents?categoryId="+A,"/activities?kategori="+A,"/offers","/mail-sablonlari","/categories","/settings","/settings/integrations/eposta","/business-discovery"]:
        goto(page,path)
        page.wait_for_load_state("networkidle")
        fits(page)
        expect(page.get_by_test_id("mobile-navigation")).not_to_be_visible()
        assert page.locator("aside").filter(visible=True).bounding_box()["width"] == 260
        if path.startswith("/agents?"):
            assert page.get_by_role("table").locator("tbody tr").first.evaluate("el=>getComputedStyle(el).display") == "table-row"
        if path == "/business-discovery":
            page.get_by_role("combobox",name="İl / şehir",exact=True).click()
            expect(page.get_by_role("textbox",name="İl / şehir ara",exact=True)).to_be_focused()
            page.get_by_role("textbox",name="İl / şehir ara",exact=True).press("Escape")
    # Sweep the visible controls and input font sizes across mobile pages. The
    # small native check mark itself is wrapped in a larger clickable area.
    page.set_viewport_size({"width":390,"height":844})
    for path in ["/dashboard?kategori="+A,"/agents?categoryId="+A,"/activities?kategori="+A,"/offers","/mail-sablonlari","/categories","/settings","/settings/integrations/eposta","/business-discovery"]:
        goto(page,path)
        page.wait_for_load_state("networkidle")
        controls = page.evaluate("""() => Array.from(document.querySelectorAll('.crm-shell button,.crm-shell a[href],.crm-shell [role=button],.crm-shell [role=tab],.crm-shell select,.crm-shell input:not([type=hidden]):not([type=checkbox]):not([type=radio]),.crm-shell textarea')).flatMap(el=>{
          const r=el.getBoundingClientRect(),style=getComputedStyle(el);
          if(!r.width||!r.height||style.visibility==='hidden'||el.closest('[aria-hidden=true]'))return [];
          const field=el.matches('input,textarea,select');
          return r.width<43.5||r.height<43.5||(field&&parseFloat(style.fontSize)<16)?[{name:el.getAttribute('aria-label')||el.textContent.trim().slice(0,60),tag:el.tagName,w:r.width,h:r.height,font:style.fontSize}]:[];
        })""")
        assert not controls,(path,controls[:12])
    context.close()
    print("PASS desktop: 1440px mouse layout, existing sidebar and tables across nine screens; mobile target and input-font sweep",flush=True)


if __name__ == "__main__":
    with sync_playwright() as pw:
        available = {"menu": menu, "login": login, "dashboard": dashboard, "businesses": businesses, "details": details, "history": history, "mailing": mailing, "templates": templates, "excel": excel, "settings": settings, "categories": categories, "discovery": discovery, "desktop": desktop}
        names = sys.argv[1:] or list(available)
        for name in names:
            browser = pw.chromium.launch(
                executable_path=os.environ.get("REPORT_TEST_CHROMIUM", "/tmp/chromium"),
                args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--no-zygote", "--single-process"],
            )
            try:
                available[name](browser)
            finally:
                browser.close()
