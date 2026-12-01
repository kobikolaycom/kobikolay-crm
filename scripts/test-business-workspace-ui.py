"""Isolated browser acceptance tests. Run after test-business-workspace.cjs seed and api."""
import io
import os
import re
from urllib.parse import urlparse

from openpyxl import Workbook, load_workbook
from playwright.sync_api import sync_playwright, expect
expect.set_options(timeout=20000)

base = os.environ.get("WORKSPACE_TEST_BASE", "http://127.0.0.1:3303")
db = urlparse(os.environ["DATABASE_URL"])
assert urlparse(base).hostname == db.hostname == "127.0.0.1"
assert db.path == "/agency_workspace_fixture"
assert not os.environ.get("CRM_YENI_DATABASE_URL") and not os.environ.get("VERCEL_ENV")
A, B, C = "fixture-a", "fixture-b", "fixture-c"

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=os.environ.get("REPORT_TEST_CHROMIUM", "/tmp/chromium"),
        args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-zygote", "--single-process"],
    )
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
    csrf = ctx.request.get(base + "/api/auth/csrf").json()["csrfToken"]
    ctx.request.post(base + "/api/auth/callback/credentials", form={
        "csrfToken": csrf, "email": "admin@example.test", "password": "workspace-local-fixture-password",
        "callbackUrl": base + "/agents?categoryId=" + A,
    }, max_redirects=0)
    assert ctx.request.get(base + "/api/auth/session").json()["user"]["email"] == "admin@example.test"
    page = ctx.new_page()
    page.set_default_timeout(20000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    panel = page.get_by_test_id("agency-detail-panel")
    table = page.get_by_role("table")
    count = page.get_by_test_id("record-count").filter(visible=True)
    scroller = page.get_by_test_id("agency-table-scroll").filter(visible=True)
    tabs = page.get_by_role("navigation", name="İşletme kategorileri")
    def go(category, query=""):
        page.goto(base + "/agents?categoryId=" + category + query)
        expect(page.get_by_role("heading", name="İşletmeler", exact=True)).to_be_visible()
    def search(term):
        page.get_by_role("textbox", name="İşletme ara").fill(term)
        expect(page).to_have_url(re.compile("search=" + (term.replace(" ", r"\+") if term.isascii() else ".*"))) if term else None
    def no_page_overflow():
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth+2")
    def snapshot(name):
        directory = os.environ.get("WORKSPACE_SCREENSHOTS")
        if directory:
            os.makedirs(directory, exist_ok=True)
            page.screenshot(path=os.path.join(directory, name + ".png"))

    go(A)
    expect(count).to_have_text("15.029 kayıt")
    expect(table.locator("tbody tr")).to_have_count(50)
    no_page_overflow()
    snapshot("desktop-1440")
    # Phone & mail links, checkbox and row actions are independent of panel.
    first = table.locator("tbody tr").first
    first.locator("a").first.evaluate("(a)=>a.addEventListener('click',e=>e.preventDefault(),{once:true})")
    first.locator("a").first.click()
    expect(panel).to_have_count(0)
    first.locator("a").last.evaluate("(a)=>a.addEventListener('click',e=>e.preventDefault(),{once:true})")
    first.locator("a").last.click()
    expect(panel).to_have_count(0)
    # Preserve page and scroll when inspecting a row.
    row = table.locator("tbody tr").nth(12)
    button = row.locator("td").nth(1).get_by_role("button")
    button.scroll_into_view_if_needed()
    before = scroller.evaluate("(el)=>el.scrollTop")
    before_url = page.url
    button.click()
    expect(panel.get_by_text("Ortak işletme bilgileri", exact=True)).to_be_visible()
    assert 520 <= panel.bounding_box()["width"] <= 600
    snapshot("detail-desktop")
    panel.get_by_role("button", name="Detay panelini kapat").click()
    expect(panel).to_have_count(0)
    assert page.url == before_url
    assert abs(scroller.evaluate("(el)=>el.scrollTop") - before) < 5
    expect(button).to_be_focused()

    # Page selection remains on page 2; all filtered selection is a descriptor,
    # not 15,000 IDs in the request.
    page.get_by_role("checkbox", name="Bu sayfadaki işletmeleri seç").click()
    expect(page.get_by_test_id("selection-count")).to_contain_text("50 seçili")
    page.get_by_role("button", name="Sonraki sayfa").click()
    expect(page.get_by_test_id("record-range")).to_contain_text("51–100")
    expect(page.get_by_test_id("selection-count")).to_contain_text("50 seçili")
    expect(table.get_by_role("checkbox", name="Bu sayfadaki işletmeleri seç")).not_to_be_checked()
    page.get_by_role("button", name=re.compile("Filtreye uyan tüm .* kaydı seç")).click()
    expect(page.get_by_test_id("selection-count")).to_contain_text("15.029 seçili")
    snapshot("bulk-selection")
    page.get_by_role("button", name="Temsilci ata", exact=True).click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("Temsilci", exact=True).select_option("fixture-rep")
    with page.expect_request(lambda req: req.url.endswith("/api/agencies/workspace") and req.method == "POST") as requested:
        dialog.get_by_role("button", name="Kontrol et").click()
    body = requested.value.post_data_json
    assert body["selection"]["mode"] == "filtered" and not body["selection"].get("ids")
    assert len(requested.value.post_data) < 1000
    expect(dialog.get_by_text("Uygun: 15.029", exact=True)).to_be_visible()
    dialog.get_by_role("button", name="Vazgeç").click()
    tabs.get_by_role("button", name="Acente Muhasebe Fixture").click()
    expect(count).to_have_text("3 kayıt")
    expect(page.get_by_test_id("selection-count")).to_have_count(0)
    tabs.get_by_role("button", name="Acente Yazılım Fixture").click()
    expect(count).to_have_text("15.029 kayıt")

    # AND filters, saved view, and table preferences.
    page.get_by_role("button", name="Filtreler", exact=True).click()
    dialog.get_by_label("Şehir", exact=True).select_option("İstanbul")
    dialog.get_by_label("Sektör", exact=True).select_option("Sağlık")
    dialog.get_by_label("Temsilci", exact=True).select_option("fixture-rep")
    dialog.get_by_label("Satış aşaması", exact=True).select_option("INTERESTED")
    snapshot("filters")
    dialog.get_by_role("button", name="Uygula").click()
    expect(count).to_have_text("501 kayıt")
    expect(page.get_by_test_id("record-range")).to_contain_text("1–50")
    page.get_by_role("button", name="Kaydedilmiş görünümler").click()
    dialog.get_by_label("Görünüm adı").fill("İstanbul sağlık fixture")
    dialog.get_by_role("button", name="Kaydet", exact=True).click()
    expect(dialog.get_by_role("button", name="İstanbul sağlık fixture", exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Filtreleri temizle", exact=True).click()
    expect(count).to_have_text("15.029 kayıt")
    page.get_by_role("button", name="Kaydedilmiş görünümler").click()
    dialog.get_by_role("button", name="İstanbul sağlık fixture", exact=True).click()
    expect(count).to_have_text("501 kayıt")
    page.get_by_role("button", name="Mailing", exact=True).click()
    expect(table.get_by_role("columnheader", name="Son kampanya")).to_be_visible()
    expect(count).to_have_text("501 kayıt")
    page.get_by_role("button", name="Satış ve arama", exact=True).click()
    expect(table.get_by_role("columnheader", name="Sonraki takip")).to_be_visible()
    page.get_by_role("button", name="Genel", exact=True).click()
    page.get_by_role("button", name="Sütunlar", exact=True).click()
    dialog.get_by_label("Kompakt", exact=True).check()
    dialog.get_by_label("Sektör", exact=True).check()
    dialog.get_by_role("button", name="Kaydet", exact=True).click()
    expect(dialog).to_have_count(0)
    expect(table.get_by_role("columnheader", name="Sektör", exact=True)).to_be_attached()
    page.reload()
    expect(table.get_by_role("columnheader", name="Sektör", exact=True)).to_be_attached()
    expect(count).to_have_text("501 kayıt")

    # Edit and refresh just the category row from the panel. Dirty forms
    # cannot be silently discarded.
    page.get_by_role("button", name="Filtreleri temizle", exact=True).click()
    search("seker")
    expect(count).to_have_text("1 kayıt")
    opener = table.get_by_role("button", name="Şeker Çığ Firması", exact=True)
    opener.click()
    expect(panel.get_by_text("Işıl Güncel", exact=True)).to_be_visible()
    panel.get_by_label("Satış aşaması", exact=True).select_option("DEMO_PLANNED")
    expect(panel.get_by_role("status").filter(has_text="Satış aşaması güncellendi")).to_be_visible()
    expect(panel.get_by_label("Satış aşaması", exact=True)).to_have_value("DEMO_PLANNED")
    panel.get_by_role("tab", name="Notlar").click()
    panel.get_by_label(re.compile("Kategori notu")).fill("UI kaydedilmemiş not")
    page.once("dialog", lambda d: d.dismiss())
    panel.get_by_role("button", name="Detay panelini kapat").click()
    expect(panel).to_be_visible()
    page.once("dialog", lambda d: d.accept())
    panel.get_by_role("button", name="Detay panelini kapat").click()
    expect(panel).to_have_count(0)
    expect(table.get_by_text("Demo planlandı", exact=True)).to_be_visible()
    expect(opener).to_be_focused()
    # Excel export of the selected result is an actual xlsx workbook.
    table.get_by_role("checkbox", name="Şeker Çığ Firması seç").click()
    page.get_by_role("button", name="Dışa aktar", exact=True).click()
    expect(dialog.get_by_label("Seçili kayıtlar (1)")).to_be_checked()
    with page.expect_download() as dl:
        dialog.get_by_role("button", name="Excel indir").click()
    with open(dl.value.path(),"rb") as downloaded:
        exported = load_workbook(io.BytesIO(downloaded.read()), read_only=True)
    assert exported["Veri"].max_row == 2
    assert exported["Veri"]["A2"].value == "Şeker Çığ Firması"
    page.keyboard.press("Escape")
    # All view deduplicates legacy identity and demands an explicit process category.
    go("all", "&search=Legacy+Ortak")
    expect(count).to_have_text("1 kayıt")
    expect(table.get_by_role("columnheader", name="Satış durumu")).to_have_count(0)
    table.get_by_role("button", name="Legacy Ortak", exact=True).click()
    expect(panel.get_by_label("İşlem kategorisi")).to_have_value("")
    panel.get_by_label("İşlem kategorisi").select_option(B)
    expect(panel.get_by_label("Satış aşaması", exact=True)).to_have_value("")
    panel.get_by_role("tab", name="Aramalar").click()
    expect(panel.get_by_text("Bu kategoride henüz görüşme kaydı yok.")).to_be_visible()
    panel.get_by_role("button", name="Detay panelini kapat").click()

    # Form type and the Excel mapping/preview UI.
    go(C)
    page.get_by_role("button", name="Yeni işletme", exact=True).click()
    expect(dialog.get_by_label("TÜRSAB / Belge No *", exact=True)).to_be_visible()
    expect(dialog.get_by_label("Sektör", exact=True)).to_have_count(0)
    page.keyboard.press("Escape")
    go(B)
    page.get_by_role("button", name="Yeni işletme", exact=True).click()
    expect(dialog.get_by_label("Sektör", exact=True)).to_be_visible()
    expect(dialog.get_by_label("İl", exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Excel işlemleri").click()
    page.get_by_role("menuitem", name="İçe aktar").click()
    expect(dialog.get_by_label("Hedef kategori")).to_have_value(B)
    book = Workbook()
    sheet = book.active
    sheet.title = "Veri"
    sheet.append(["İşletme adı *","Adres","Telefon *","E-posta *","Yetkili kişi adı","Sektör","İl"])
    sheet.append(["UI Fixture İmalat","Test","02121237654","ui-fixture@example.test","Çağrı","İmalat","İstanbul"])
    data = io.BytesIO()
    book.save(data)
    dialog.get_by_label("Excel dosyası").set_input_files({"name":"ui-fixture.xlsx","mimeType":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","buffer":data.getvalue()})
    dialog.get_by_role("button", name="Alanları eşleştir ve önizle").click()
    expect(dialog.get_by_text("Alan eşlemesi", exact=True)).to_be_visible()
    expect(dialog.get_by_role("button", name="1 kaydı aktar")).to_be_visible()
    snapshot("excel-preview")
    dialog.get_by_role("button", name="1 kaydı aktar").click()
    expect(dialog.get_by_text("Aktarım tamamlandı", exact=False)).to_be_visible()
    dialog.get_by_role("button", name="Kapat", exact=True).click()
    expect(table.get_by_role("button", name="UI Fixture İmalat", exact=True)).to_be_visible()

    # Verify reference viewports and mobile controls.
    page.set_viewport_size({"width":1280,"height":800})
    go(A)
    no_page_overflow()
    expect(page.get_by_role("button", name="Yeni işletme", exact=True)).to_be_visible()
    snapshot("desktop-1280")
    page.set_viewport_size({"width":390,"height":844})
    go(B)
    no_page_overflow()
    expect(page.get_by_role("textbox", name="İşletme ara")).to_be_visible()
    expect(page.get_by_role("button", name="Excel işlemleri")).to_be_visible()
    snapshot("mobile")
    table.get_by_role("button", name="UI Fixture İmalat", exact=True).click()
    expect(panel.get_by_text("Ortak işletme bilgileri", exact=True)).to_be_visible()
    assert abs(panel.bounding_box()["width"]-390)<2
    snapshot("mobile-panel")
    panel.get_by_role("button", name="Detay panelini kapat").click()
    assert not errors, errors
    browser.close()
    print("PASS browser 1440/1280/390px: layout, filters/views, focus/scroll, scoped selection, edit, Excel preview/commit/export, category context and no page errors.")
