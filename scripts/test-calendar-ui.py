"""Read-only browser smoke test against the isolated demo_workflow_fixture."""
import os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ["DEMO_QA_BASE"]
db = urlparse(os.environ["DEMO_QA_DB"])
assert urlparse(base).hostname == db.hostname == "127.0.0.1"
assert db.path == "/demo_workflow_fixture"
assert not os.environ.get("CRM_YENI_DATABASE_URL") and not os.environ.get("VERCEL_ENV")
category = "demo-workflow-fixture"
calendar = f"{base}/calendar?kategori={category}&ay=2026-12&gun=2026-12-03"
expect.set_options(timeout=20000)

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=os.environ.get("REPORT_TEST_CHROMIUM", "/tmp/chromium"),
        args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
    )
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    csrf = ctx.request.get(base + "/api/auth/csrf").json()["csrfToken"]
    ctx.request.post(base + "/api/auth/callback/credentials", form={
        "csrfToken": csrf, "email": "demo-a@example.test",
        "password": "fixture-demo-login-only-2026", "callbackUrl": base + "/dashboard",
    }, max_redirects=0)
    assert ctx.request.get(base + "/api/auth/session").json()["user"]["id"] == "demo-a"
    page = ctx.new_page()
    errors, external = [], []
    page.on("pageerror", lambda err: errors.append(str(err)))

    def protect(route):
        if urlparse(route.request.url).hostname != "127.0.0.1":
            external.append(route.request.url)
            route.abort()
        else:
            route.continue_()

    page.route("**/*", protect)
    page.goto(base + "/calendar")
    expect(page.get_by_text("Devam etmek için bir kategori seçin", exact=True)).to_be_visible()
    expect(page.get_by_test_id("calendar")).to_have_count(0)
    page.goto(base + "/calendar?kategori=qa-other-sentinel")
    expect(page.get_by_text("Seçili kategori silinmiş veya kategoriye erişim yetkiniz kaldırılmış.", exact=False)).to_be_visible()
    expect(page.get_by_test_id("calendar")).to_have_count(0)
    print("PASS no data without category or for unauthorized category")

    page.goto(base + "/dashboard?kategori=" + category)
    page.get_by_role("link", name="Takvim", exact=True).click()
    expect(page.get_by_test_id("calendar")).to_have_attribute("data-category-id", category)
    page.goto(calendar, wait_until="networkidle")
    main = page.get_by_role("main")
    agenda = main.get_by_test_id("calendar-agenda")
    selected = main.locator('[data-testid="calendar-cell"][data-day="2026-12-03"]')
    day_total = int(selected.get_attribute("data-total"))
    assert day_total >= 16
    expect(agenda).to_have_attribute("data-total", str(day_total))
    expect(agenda.get_by_test_id("calendar-entry")).to_have_count(day_total)
    expect(main.get_by_test_id("calendar-cell")).to_have_count(42)
    page.get_by_role("link", name="Görüşme", exact=True).click()
    expect(agenda.get_by_test_id("calendar-entry")).to_have_count(9)
    expect(agenda.get_by_text("Tekrar aranacak", exact=True)).to_have_count(1)
    expect(agenda.get_by_text("Olumsuz", exact=True)).to_have_count(1)
    page.get_by_role("link", name="Not", exact=True).click()
    expect(agenda.get_by_test_id("calendar-entry")).to_have_count(2)
    href = agenda.get_by_test_id("calendar-entry").first.get_attribute("href")
    agenda.get_by_test_id("calendar-entry").first.click()
    expect(page).to_have_url(base+href)
    print("PASS shared category selection, all day entries, canonical call outcomes, note filtering and card navigation")

    page.goto(calendar)
    page.get_by_role("link", name="Sonraki ay", exact=True).click()
    expect(page.get_by_test_id("calendar-month")).to_have_text("Ocak 2027")
    page.get_by_role("link", name="Önceki ay", exact=True).click()
    expect(page.get_by_test_id("calendar-month")).to_have_text("Aralık 2026")
    page.goto(calendar)
    page.get_by_role("link", name="E-posta", exact=True).click()
    expect(agenda.get_by_test_id("calendar-entry")).to_have_count(5)
    page.reload()
    expect(agenda.get_by_test_id("calendar-entry")).to_have_count(5)
    print("PASS month navigation, mail filtering and refresh")

    for width, height in [(320, 568), (390, 844), (844, 390), (768, 1024), (1440, 900), (1920, 1080)]:
        page.set_viewport_size({"width": width, "height": height})
        page.goto(calendar, wait_until="networkidle")
        expect(agenda).to_have_attribute("data-total", str(day_total))
        actual = page.evaluate("""() => {
          const cells = [...document.querySelectorAll('main [data-testid=calendar-cell]')];
          const root = document.documentElement;
          return { viewport: innerWidth, scrollWidth: root.scrollWidth,
            left: Math.min(...cells.map(c => c.getBoundingClientRect().left)),
            right: Math.max(...cells.map(c => c.getBoundingClientRect().right)),
            cellHeight: cells[0].getBoundingClientRect().height };
        }""")
        assert actual["scrollWidth"] <= width+1 and actual["left"] >= -1 and actual["right"] <= width+1, actual
        assert actual["cellHeight"] >= 44, actual
        if width in (390,1920) and os.environ.get("CALENDAR_SCREENSHOT_DIR"):
            page.screenshot(path=os.path.join(os.environ["CALENDAR_SCREENSHOT_DIR"],f"calendar-{width}.png"))
        print("PASS responsive",width,height,actual)
    page.set_viewport_size({"width":390,"height":844})
    page.goto(base + "/dashboard?kategori=" + category)
    page.get_by_role("button",name="Tüm menüler").click()
    page.get_by_role("link",name="Takvim",exact=True).click()
    expect(page.get_by_test_id("calendar")).to_have_attribute("data-category-id",category)
    assert not errors and not external,(errors,external)
    print("PASS mobile menu, no page errors or external requests")
    browser.close()
