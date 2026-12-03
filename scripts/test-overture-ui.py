"""The production build, synthetic source response, real local CRM import/export."""
import io
import json
import os
import subprocess
from urllib.parse import urlparse, parse_qs

from openpyxl import load_workbook
from playwright.sync_api import sync_playwright, expect

base = os.environ.get("DISCOVERY_TEST_BASE", "http://127.0.0.1:3307")
db = urlparse(os.environ["DATABASE_URL"])
assert urlparse(base).hostname == db.hostname == "127.0.0.1" and db.path == "/discovery_fixture"
assert not os.environ.get("CRM_YENI_DATABASE_URL") and not os.environ.get("VERCEL_ENV")
row = json.loads(subprocess.check_output(["node", "--import", "tsx", "scripts/test-business-discovery.cjs", "overture-fixtures"]))
expect.set_options(timeout=20000)

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("REPORT_TEST_CHROMIUM", "/usr/bin/chromium"), args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
    ctx = browser.new_context(viewport={"width":1440,"height":900}, accept_downloads=True, has_touch=True)
    csrf = ctx.request.get(base+"/api/auth/csrf").json()["csrfToken"]
    ctx.request.post(base+"/api/auth/callback/credentials",form={"csrfToken":csrf,"email":"discovery-admin@example.test","password":"local-discovery-fixture-password","callbackUrl":base+"/business-discovery"},max_redirects=0)
    assert ctx.request.get(base+"/api/auth/session").json()["user"]["id"] == "discovery-admin"
    page = ctx.new_page()
    errors, external, calls = [], [], []
    page.on("pageerror",lambda error: errors.append(str(error)))
    page.on("dialog",lambda dialog: dialog.accept())

    def block_external(route):
        if urlparse(route.request.url).hostname != "127.0.0.1":
            external.append(route.request.url);route.abort()
        else: route.continue_()

    def fixture_provider(route):
        req=route.request
        if req.method=="GET":
            params=parse_qs(urlparse(req.url).query)
            route.fulfill(json={"locations":[{"id":1183,"name":"Beşiktaş"}] if params.get("kind")==["district"] else []})
            return
        payload=req.post_data_json;calls.append(payload["action"])
        if payload["action"]=="search":
            assert payload["source"]=="auto" and payload["search"]["district"]=="Beşiktaş" and payload["search"]["query"]=="otel"
            route.fulfill(json={"rows":[row],"sources":[{"provider":"overture","status":"ok","count":1},{"provider":"osm","status":"unavailable","count":0,"message":"Fixture: bu aramada kaynak geçici olarak yanıt vermedi."}]})
        elif payload["action"] in ("import","export"):route.continue_()
        else: raise AssertionError(payload["action"])

    page.route("**/*",block_external);page.route("**/api/discovery**",fixture_provider)
    page.goto(base+"/business-discovery",wait_until="networkidle")
    expect(page.get_by_role("heading",name="İşletme Keşfi",exact=True)).to_be_visible()
    expect(page.get_by_text("BETA",exact=True)).to_be_visible()
    expect(page.get_by_text("Beta · Deneme sürümü",exact=True)).to_be_visible()
    for width,height in [(320,568),(390,844),(768,1024),(844,390),(1440,900)]:
        page.set_viewport_size({"width":width,"height":height})
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1 && document.querySelector('.crm-main').scrollWidth<=document.querySelector('.crm-main').clientWidth+1")
    # Desktop, then touch bottom-sheet selection.
    page.get_by_role("combobox",name="Veri kaynağı",exact=True).select_option("overture")
    page.set_viewport_size({"width":390,"height":844})
    mobile=page.get_by_role("button",name="Veri kaynağı",exact=True)
    expect(mobile).to_contain_text("Overture Maps (Beta)")
    mobile.click();panel=page.get_by_role("dialog",name="Veri kaynağı",exact=True)
    expect(panel).to_be_visible();panel.get_by_role("option",name="Otomatik (Overture + OpenStreetMap)",exact=True).click()
    def choose(label,option):
        page.get_by_role("combobox",name=label,exact=True).click()
        page.get_by_role("dialog",name=label,exact=True).get_by_role("option",name=option,exact=True).click()
    choose("İl / şehir","İstanbul");choose("İlçe","Beşiktaş")
    page.get_by_label("Sektör veya işletme adı",exact=True).fill("otel")
    page.get_by_role("button",name="Taramayı başlat",exact=True).click()
    expect(page.get_by_text("Tarama tamamlandı.",exact=True)).to_be_visible()
    expect(page.get_by_text("Overture Maps · 1 aday",exact=True)).to_be_visible()
    expect(page.get_by_text("OpenStreetMap · Yanıt alınamadı",exact=True)).to_be_visible()
    expect(page.get_by_text(row["companyName"],exact=True)).to_be_visible()
    expect(page.get_by_role("link",name="Overture verisi",exact=True)).to_be_visible()
    for width,height in [(320,568),(390,844),(768,1024),(1440,900)]:
        page.set_viewport_size({"width":width,"height":height})
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1 && document.querySelector('.crm-main').scrollWidth<=document.querySelector('.crm-main').clientWidth+1")
    page.set_viewport_size({"width":390,"height":844})
    with page.expect_download() as downloaded:page.get_by_role("button",name="Excel",exact=True).click()
    book=load_workbook(io.BytesIO(downloaded.value.path().read_bytes()));values=list(book["İşletmeler"].values)
    assert len(values)==2 and "Overture Maps" in values[1][-2] and "OpenStreetMap" in values[1][-2]
    page.get_by_role("button",name="Hedef kategori",exact=True).click()
    page.get_by_role("dialog",name="Hedef kategori",exact=True).get_by_role("option",name="Sektör Fixture",exact=True).click()
    page.get_by_role("button",name="Tüm uygunları seç (1)",exact=True).click()
    page.get_by_role("button",name="Seçilenleri aktar (1)",exact=True).click()
    expect(page.get_by_text("1 yeni işletme, 0 kategoriye bağlandı, 0 zaten kayıtlı.")).to_be_visible()
    assert calls.count("search")==1 and calls.count("import")==1 and calls.count("export")==1
    assert not errors,errors
    assert not external,external
    print("PASS Beta banner, source selector, mobile/tablet/desktop layout, partial result, merged attribution, real XLSX and local import; zero external or mail requests.")
    ctx.close();browser.close()
