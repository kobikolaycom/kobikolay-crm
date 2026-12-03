"""Real CRM UI and import/export API, isolated synthetic source responses only."""
import csv
import json
import os
import subprocess
from io import BytesIO
from urllib.parse import urlparse, parse_qs

from openpyxl import load_workbook
from playwright.sync_api import sync_playwright, expect

base = os.environ.get("DISCOVERY_TEST_BASE", "http://127.0.0.1:3307")
db = urlparse(os.environ["DATABASE_URL"])
assert urlparse(base).hostname == db.hostname == "127.0.0.1" and db.path == "/discovery_fixture"
assert not os.environ.get("CRM_YENI_DATABASE_URL") and not os.environ.get("VERCEL_ENV")
fixture = json.loads(subprocess.check_output(["node", "--import", "tsx", "scripts/test-business-discovery.cjs", "fixtures"]))
rows = fixture["rows"]
expect.set_options(timeout=20000)

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("REPORT_TEST_CHROMIUM", "/tmp/chromium"),
        args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-zygote", "--single-process"])
    context = browser.new_context(viewport={"width":1440,"height":950}, accept_downloads=True)
    def login(ctx, identity):
        csrf = ctx.request.get(base+"/api/auth/csrf").json()["csrfToken"]
        ctx.request.post(base+"/api/auth/callback/credentials", form={"csrfToken":csrf, "email":identity+"@example.test",
            "password":"local-discovery-fixture-password", "callbackUrl":base+"/business-discovery"}, max_redirects=0)
        assert ctx.request.get(base+"/api/auth/session").json()["user"]["id"] == identity
    login(context,"discovery-admin")
    page=context.new_page()
    errors=[]
    page.on("pageerror",lambda error: errors.append((page.url,str(error))))
    page.on("dialog",lambda dialog: dialog.accept())
    pending=[]
    external=[]
    seen=[]
    location_calls=[]

    def block_real_external(route):
        if urlparse(route.request.url).hostname not in ("127.0.0.1",None):
            external.append(route.request.url)
            route.abort()
        else:
            route.continue_()
    page.route("**/*",block_real_external)

    def mock_providers(route):
        request=route.request
        if request.method=="GET":
            params=parse_qs(urlparse(request.url).query)
            location_calls.append(params)
            if params.get("kind")==["district"]:
                if params.get("id")==["6"]:
                    # A failed optional list must show a retry and explicit manual entry.
                    if sum(call.get("kind")==["district"] and call.get("id")==["6"] for call in location_calls)==1:
                        route.fulfill(status=502,json={"error":"Fixture list temporarily unavailable"})
                    else:
                        route.fulfill(json={"locations":[{"id":6001,"name":"Çankaya"},{"id":6002,"name":"Keçiören"}]})
                else:
                    assert params.get("id")==["34"]
                    route.fulfill(json={"locations":[{"id":2001,"name":"Ümraniye"},{"id":2002,"name":"Kadıköy"}]})
            else:
                if params.get("id")==["6001"]:
                    route.fulfill(json={"locations":[{"id":11,"name":"Ayrancı"},{"id":12,"name":"Bahçelievler"}]})
                else:
                    assert params.get("id")==["2001"]
                    route.fulfill(json={"locations":[{"id":10,"name":"Atakent"}]})
            return
        payload=request.post_data_json
        action=payload["action"]
        seen.append(action)
        if action=="search":
            assert payload["search"]=={"country":"TR","province":"İstanbul","district":"Ümraniye","neighborhood":"Atakent","query":"Çiçek atölyesi","limit":50}
            assert payload["researchSite"] is True
            assert payload["categoryId"] in ("discovery-a","discovery-b","discovery-travel") and payload["transferFilter"]=="all"
            route.fulfill(json={"rows":rows if seen.count("search")==1 else fixture["settled"]})
        elif action=="enrich":
            if payload["token"]==rows[0]["token"]:
                route.fulfill(json={"row":fixture["enriched"]})
            elif payload["token"]==rows[1]["token"]:
                pending.append(route) # Stop must cancel the browser request and no further work may start.
            else:
                raise AssertionError("Unexpected enrichment request")
        elif action=="google":
            route.fulfill(json={"place":{"name":"Google-only konum Fixture","address":"Google-only adres Fixture","mapsUrl":"https://maps.google.com/maps?q=fixture","attributions":[]}})
        elif action in ("import","export"):
            route.continue_() # Real local CRM server/database, not a stub.
        else:
            raise AssertionError(action)
    page.route("**/api/discovery**",mock_providers)

    page.goto(base+"/business-discovery")
    expect(page.get_by_role("heading",name="İşletme Keşfi",exact=True)).to_be_visible()
    expect(page.get_by_role("link",name="İşletme Keşfi",exact=True)).to_be_visible()
    def picker(label):
        return page.get_by_role("combobox",name=label,exact=label!="Mahalle")
    def choose(label,name,filter_value=None,keyboard=False):
        picker(label).click()
        field=page.get_by_role("textbox",name=label+" ara",exact=True)
        expect(field).to_be_focused()
        field.fill(filter_value or name)
        option=page.get_by_role("option",name=name,exact=True)
        expect(option).to_be_visible()
        if keyboard: field.press("Enter")
        else: option.click()
        expect(picker(label)).to_contain_text(name)
        expect(picker(label)).to_have_attribute("aria-expanded","false")
    expect(picker("Ülke")).to_contain_text("Türkiye")
    expect(picker("İlçe")).to_be_disabled()
    expect(picker("Mahalle")).to_be_disabled()
    expect(page.get_by_role("button",name="Taramayı başlat",exact=True)).to_be_disabled()
    choose("İl / şehir","Ankara","ankara",True)
    picker("İlçe").click()
    expect(page.get_by_role("button",name="Tekrar yükle",exact=True)).to_be_visible()
    page.get_by_role("textbox",name="İlçe ara",exact=True).fill("Çankaya")
    expect(page.get_by_role("option",name="“Çankaya” olarak kullan",exact=True)).to_be_visible()
    page.get_by_role("button",name="Tekrar yükle",exact=True).click()
    expect(page.get_by_role("option",name="Çankaya",exact=True)).to_be_visible()
    page.get_by_role("textbox",name="İlçe ara",exact=True).fill("cankaya")
    page.get_by_role("option",name="Çankaya",exact=True).click()
    choose("Mahalle","Ayrancı","ayranci",True)
    page.get_by_role("button",name="Mahalle seçimini temizle",exact=True).click()
    expect(picker("Mahalle")).to_contain_text("Tüm ilçede ara")
    expect(picker("İlçe")).to_contain_text("Çankaya")
    expect(picker("İl / şehir")).to_contain_text("Ankara")
    choose("Mahalle","Bahçelievler","bahceli")
    page.get_by_role("button",name="İlçe seçimini temizle",exact=True).click()
    expect(picker("İlçe")).to_contain_text("İlçe seçin")
    expect(picker("Mahalle")).to_be_disabled()
    expect(page.get_by_role("button",name="Mahalle seçimini temizle",exact=True)).to_have_count(0)
    choose("İlçe","Çankaya","cankaya")
    choose("Mahalle","Ayrancı")
    page.get_by_role("button",name="İl seçimini temizle",exact=True).click()
    expect(picker("İl / şehir")).to_contain_text("İl seçin")
    expect(picker("İlçe")).to_be_disabled()
    expect(picker("Mahalle")).to_be_disabled()
    expect(page.get_by_role("button",name="İlçe seçimini temizle",exact=True)).to_have_count(0)
    page.get_by_role("button",name="Ülke seçimini temizle",exact=True).click()
    expect(picker("İl / şehir")).to_be_disabled()
    choose("Ülke","Türkiye","turkiye")

    # Search, keyboard interaction, dismissal, and mobile menu bounds.
    page.set_viewport_size({"width":390,"height":844})
    picker("İl / şehir").click()
    expect(page.get_by_role("listbox",name="İl / şehir seçenekleri")).to_be_visible()
    assert page.locator("main").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
    box=page.get_by_role("listbox",name="İl / şehir seçenekleri").bounding_box()
    assert box["x"]>=0 and box["x"]+box["width"]<=391
    folder=os.environ.get("DISCOVERY_SCREENSHOTS")
    if folder:
        os.makedirs(folder,exist_ok=True)
        page.screenshot(path=os.path.join(folder,"discovery-location-mobile.png"))
    page.get_by_role("textbox",name="İl / şehir ara").press("Escape")
    expect(picker("İl / şehir")).to_have_attribute("aria-expanded","false")
    page.set_viewport_size({"width":1440,"height":950})
    picker("İl / şehir").click()
    if folder: page.screenshot(path=os.path.join(folder,"discovery-location-menu.png"))
    page.get_by_role("textbox",name="İl / şehir ara").press("Escape")
    choose("İl / şehir","İstanbul","istanbul",True)
    choose("İlçe","Ümraniye","umraniye",True)
    choose("Mahalle","Atakent","atakent")
    print("PASS styled search pickers, Turkish folding, keyboard, independent clears, cascade reset, retry and mobile menu layout.")
    page.get_by_label("Sektör veya işletme adı",exact=True).fill("Çiçek atölyesi")
    expect(page.get_by_label("Maksimum işletme",exact=True)).to_have_value("50")
    expect(page.get_by_role("button",name="Taramayı başlat",exact=True)).to_be_disabled()
    page.get_by_role("combobox",name="Hedef kategori",exact=True).select_option("discovery-b")
    page.get_by_role("combobox",name="Aktarım durumu",exact=True).select_option("all")
    page.get_by_role("button",name="Taramayı başlat",exact=True).click()
    expect(page.locator("tbody tr")).to_have_count(4)
    expect(page.get_by_role("cell",name="info@florist.example.test Kaynak",exact=True)).to_be_visible()
    expect(page.get_by_role("link",name="@fixture_florist",exact=True)).to_be_visible()
    for _ in range(40):
        if pending: break
        page.wait_for_timeout(100)
    assert len(pending)==1
    expect(page.get_by_role("button",name="Durdur",exact=True)).to_be_enabled()
    page.get_by_role("button",name="Durdur",exact=True).click()
    expect(page.get_by_text("Tarama durduruldu. Bulunan sonuçlar korundu.",exact=True)).to_be_visible()
    try: pending[0].abort()
    except Exception: pass
    expect(page.locator("tbody tr")).to_have_count(4)
    assert seen.count("enrich")==2
    expect(page.get_by_role("button",name="Durdur",exact=True)).to_be_disabled()
    stats=page.get_by_label("Tarama istatistikleri",exact=True)
    for label,value in [("Bulunan işletme","4"),("Taranan işletme","3"),("Bulunan e-posta","2"),("Instagram hesabı","1")]:
        expect(stats.get_by_text(label,exact=True).locator("..").locator("p").last).to_have_text(value)
    print("PASS free-text arbitrary sector, cascading location controls, progressive result counts and stop preserving four rows.")

    def check_layout(width,height):
        page.set_viewport_size({"width":width,"height":height})
        assert page.locator("main").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
        assert page.get_by_role("heading",name="İşletme Keşfi",exact=True).is_visible()
        folder=os.environ.get("DISCOVERY_SCREENSHOTS")
        if folder:
            os.makedirs(folder,exist_ok=True)
            page.screenshot(path=os.path.join(folder,f"discovery-{width}.png"))
    check_layout(390,844);check_layout(768,950);check_layout(1440,950)
    print("PASS mobile, tablet and desktop layout: table scrolls inside its card, without page overflow.")

    expect(page.get_by_role("button",name="Tüm uygunları seç (3)",exact=True)).to_be_enabled()
    first=page.locator("tbody tr").filter(has_text="Işıl Çiçek Atölyesi UI Fixture")
    first.get_by_role("button",name="Aktar",exact=True).click()
    expect(first.get_by_text("Yeni işletme",exact=True)).to_be_visible()
    expect(page.get_by_role("button",name="Tüm uygunları seç (2)",exact=True)).to_be_enabled()
    page.get_by_role("button",name="Tüm uygunları seç (2)",exact=True).click()
    page.get_by_role("button",name="Seçilenleri aktar (2)",exact=True).click()
    expect(page.get_by_role("status").filter(has_text="2 yeni işletme, 0 kategoriye bağlandı, 0 zaten kayıtlı.")).to_be_visible()
    expect(page.locator("tbody tr").filter(has_text="İletişim Yok UI Fixture").get_by_role("button",name="Aktar",exact=True)).to_be_disabled()
    page.get_by_role("combobox",name="Hedef kategori",exact=True).select_option("discovery-a")
    page.get_by_role("button",name="Taramayı başlat",exact=True).click()
    expect(page.get_by_text("Tarama tamamlandı.",exact=True)).to_be_visible()
    first.get_by_role("button",name="Aktar",exact=True).click()
    expect(first.get_by_text("Kategoriye bağlandı",exact=True)).to_be_visible()
    page.get_by_role("combobox",name="Hedef kategori",exact=True).select_option("discovery-travel")
    page.get_by_role("button",name="Taramayı başlat",exact=True).click()
    expect(page.get_by_text("Tarama tamamlandı.",exact=True)).to_be_visible()
    hospital=page.locator("tbody tr").filter(has_text="Çağrı Hastane UI Fixture")
    expect(hospital.get_by_role("button",name="Aktar",exact=True)).to_be_disabled()
    hospital.get_by_role("textbox",name="Çağrı Hastane UI Fixture belge numarası").fill("019104")
    hospital.get_by_role("button",name="Aktar",exact=True).click()
    expect(hospital.get_by_text("Kategoriye bağlandı",exact=True)).to_be_visible()
    print("PASS single-row and selected bulk real imports, other-category shared link, no-contact exclusion and full travel form document requirement.")

    page.get_by_label("Sektör veya işletme adı",exact=True).fill("Işıl Çiçek Atölyesi")
    page.get_by_role("button",name="Konumu kontrol et",exact=True).click()
    expect(page.get_by_text("Google-only konum Fixture",exact=True)).to_be_visible()
    expect(page.locator("tbody tr")).to_have_count(4)
    with page.expect_download() as xlsx_info: page.get_by_role("button",name="Excel",exact=True).click()
    xlsx=xlsx_info.value;assert xlsx.suggested_filename=="isletme-kesfi.xlsx"
    with open(xlsx.path(),"rb") as file: book=load_workbook(BytesIO(file.read()),read_only=True,data_only=False)
    assert book.sheetnames==["İşletmeler","Kaynak ve lisans"]
    data=list(book["İşletmeler"].values);assert len(data)==5
    assert data[1][0]=="Işıl Çiçek Atölyesi UI Fixture" and data[1][8]=="info@florist.example.test"
    assert all("Google-only" not in str(row) for row in data)
    book.close()
    with page.expect_download() as csv_info: page.get_by_role("button",name="CSV",exact=True).click()
    downloaded=csv_info.value;assert downloaded.suggested_filename=="isletme-kesfi.csv"
    with open(downloaded.path(),encoding="utf-8-sig",newline="") as file:
        exported=list(csv.reader(file));assert len(exported)==5
        assert exported[1][0]=="Işıl Çiçek Atölyesi UI Fixture" and "OpenStreetMap contributors" in exported[1][-2]
    print("PASS true .xlsx and UTF-8 CSV downloads with attributed four source rows; separate Google preview excluded.")

    page.goto(base+"/settings/integrations/google-places")
    expect(page.get_by_role("heading",name="Google Places API",exact=True)).to_be_visible()
    expect(page.locator('input[type="password"]')).to_have_value("")
    expect(page.get_by_text("Bağlı",exact=True)).to_be_visible()
    expect(page.get_by_role("button",name="Bağlantıyı test et",exact=False)).to_be_visible()
    print("PASS real integration tab, masked API key field and saved connection status.")
    assert not errors,errors
    assert not external,external
    # Single-process Chromium in constrained Linux environments can terminate
    # when its first context is closed. Use a fresh login in the same context.
    context.clear_cookies()
    login(context,"discovery-viewer")
    page.goto(base+"/business-discovery")
    expect(page.get_by_role("alert").filter(has_text="aktarım yetkiniz yok")).to_be_visible()
    expect(page.get_by_role("link",name="İşletme Keşfi",exact=True)).to_have_count(0)
    assert not errors,errors
    assert not external,external
    context.close()
    browser.close()
    print("PASS restricted user has no discovery menu or data. No external provider requests or browser errors.")
