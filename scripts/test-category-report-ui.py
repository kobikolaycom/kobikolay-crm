"""End-to-end regression for the isolated, populated category_report_fixture only."""
import io
import json
import os
import re
import subprocess
import time
from urllib.parse import urlencode, urlparse, parse_qs
from pathlib import Path
from openpyxl import load_workbook
from playwright.sync_api import sync_playwright, expect

db = os.environ["DATABASE_URL"]
assert urlparse(db).hostname == "127.0.0.1" and urlparse(db).path == "/category_report_fixture"
base = os.environ.get("REPORT_TEST_BASE", "http://127.0.0.1:3295")
assert urlparse(base).hostname == "127.0.0.1"
out = Path(os.environ["REPORT_TEST_OUTPUT"])
A, B, EMPTY = "report-a", "report-b", "report-empty"
results, times = {}, {"dashboard_ms": [], "activities_ms": [], "api_ms": [], "excel_ms": []}

def sql(query):
    return subprocess.check_output(["psql", db, "-XAt", "-v", "ON_ERROR_STOP=1", "-c", query], text=True).strip()

def check(test, detail):
    results.setdefault(test, []).append(detail)
    print(f"PASS {test}: {detail}", flush=True)

def expected(category):
    assert category in (A, B, EMPTY)
    counts = json.loads(sql(f"""SELECT json_build_object(
        'totalAgencies',(SELECT count(*) FROM agencies WHERE category_id='{category}' AND status <> 'DELETED'),
        'activeConversations',(SELECT count(*) FROM conversations WHERE agency_id IN (SELECT id FROM agencies WHERE category_id='{category}' AND status <> 'DELETED') AND status='OPEN' AND channel_type <> 'MANUAL_NOTE' AND id IN (SELECT conversation_id FROM conversation_messages)),
        'pendingTasks',(SELECT count(*) FROM activities WHERE agency_id IN (SELECT id FROM agencies WHERE category_id='{category}' AND status <> 'DELETED') AND status='PENDING' AND assigned_to_id='admin' AND type IN ('TASK_ASSIGNMENT','SELF_REMINDER')),
        'sentPromotions',(SELECT count(*) FROM mail_logs WHERE agency_id IN (SELECT id FROM agencies WHERE category_id='{category}' AND status <> 'DELETED') AND status='SENT') + (SELECT count(*) FROM campaign_logs WHERE agency_id IN (SELECT id FROM agencies WHERE category_id='{category}' AND status <> 'DELETED') AND status='SENT'),
        'totalCalls',(SELECT count(*) FROM activities WHERE agency_id IN (SELECT id FROM agencies WHERE category_id='{category}' AND status <> 'DELETED') AND type='CALL_LOG'))"""))
    if os.environ.get("NEXT_PUBLIC_CRM_MESSAGING_ENABLED") != "true":
        del counts["activeConversations"]
    return counts

def history_expected(category, period="all", kind="all", rep="all"):
    assert category in (A, B, EMPTY)
    assert period in ("all", "today", "week", "month") and kind in ("all", "TASK_ASSIGNMENT", "SELF_REMINDER", "CALL_LOG", "MANUAL_NOTE", "EMAIL")
    rep_sql = "" if rep == "all" else " AND representative_id IS NULL" if rep == "unassigned" else " AND representative_id='" + rep + "'"
    assert rep in ("all", "unassigned", "limited", "limited2")
    days = {"today": 0, "week": 6, "month": 29}
    date = "" if period == "all" else f" AND created_at >= (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Istanbul')::date::timestamp - interval '3 hours' - interval '{days[period]} days' AND created_at < (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Istanbul')::date::timestamp - interval '3 hours' + interval '1 day'"
    agencies = f"(SELECT id FROM agencies WHERE category_id='{category}' AND status <> 'DELETED'{rep_sql})"
    counts = []
    if kind in ("all", "TASK_ASSIGNMENT", "SELF_REMINDER", "CALL_LOG"):
        counts.append(f"(SELECT count(*) FROM activities WHERE agency_id IN {agencies}{date}" + ("" if kind == "all" else f" AND type='{kind}'") + ")")
    if kind in ("all", "MANUAL_NOTE"):
        counts.append(f"(SELECT count(*) FROM conversations WHERE agency_id IN {agencies} AND channel_type='MANUAL_NOTE'{date})")
    if kind in ("all", "EMAIL"):
        counts.extend([f"(SELECT count(*) FROM {table} WHERE agency_id IN {agencies}{date})" for table in ("mail_logs", "campaign_logs")])
    return int(sql("SELECT " + "+".join(counts)))

def report_url(path, cat=None, **filters):
    return base + path + ("?" + urlencode({"kategori": cat, **filters}) if cat else "")

def api_url(path, cat=None, **filters):
    return base + path + ("?" + urlencode({"category_id": cat, **filters}) if cat else "")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("REPORT_TEST_CHROMIUM", "/tmp/chromium"), args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"])
    contexts = []
    runtime_errors = []

    def context(email):
        ctx = browser.new_context(viewport={"width": 1440, "height": 1000}, accept_downloads=True)
        contexts.append(ctx)
        csrf = ctx.request.get(base + "/api/auth/csrf").json()["csrfToken"]
        ctx.request.post(base + "/api/auth/callback/credentials", form={"csrfToken": csrf, "email": email, "password": "local-test-password", "callbackUrl": base + "/dashboard"}, max_redirects=0)
        assert ctx.request.get(base + "/api/auth/session").json()["user"]["email"] == email
        page = ctx.new_page()
        page.set_default_timeout(15000)
        page.on("pageerror", lambda err: runtime_errors.append(str(err)))
        return ctx, page

    admin, p = context("admin@example.test")
    api = admin.request
    picker = lambda page: page.get_by_test_id("category-picker").filter(visible=True)
    blank = lambda page: page.get_by_text("Devam etmek için bir kategori seçin", exact=True).filter(visible=True)
    history_locator = lambda page, cat: page.locator(f'[data-testid="activities-category"][data-category-id="{cat}"]:visible')
    dashboard_locator = lambda page, cat: page.locator(f'[data-testid="dashboard-category"][data-category-id="{cat}"]:visible')
    visible_testid = lambda page, name: page.get_by_test_id(name).filter(visible=True)

    def wait_cat(page, cat, path):
        expect((dashboard_locator if path == "dashboard" else history_locator)(page, cat)).to_be_visible()
        assert parse_qs(urlparse(page.url).query)["kategori"] == [cat]

    def choose(page, cat, text=None):
        picker(page).click()
        options = page.get_by_role("listbox", name="İşletme kategorileri").get_by_role("option")
        if text is not None:
            page.get_by_role("searchbox", name="Kategori ara").fill(text)
            expect(options).to_have_count(1)
        name = {A: "Şehir İçi Seyahat Acenteleri", B: "Çığ Otelleri", EMPTY: "Boş Kategori", "report-removed": "Silinecek Boş Kategori"}[cat]
        page.get_by_role("listbox", name="İşletme kategorileri").get_by_role("option", name=re.compile(re.escape(name))).click()

    def dashboard_values(page, cat):
        wait_cat(page, cat, "dashboard")
        actual = {key: int(visible_testid(page, "stat-" + key).get_attribute("data-value")) for key in expected(cat)}
        assert actual == expected(cat), (actual, expected(cat))
        assert int(visible_testid(page, "report-total").get_attribute("data-total")) == history_expected(cat)
        assert visible_testid(page, "report-operation-row").count() == min(10, history_expected(cat))
        assert all(r.get_attribute("data-category-id") == cat for r in visible_testid(page, "report-operation-row").all())
        if "activeConversations" not in actual:
            assert page.get_by_test_id("stat-activeConversations").count() == 0
            assert page.get_by_text("Son Sohbetler", exact=True).count() == 0
            assert page.locator('a[href="/inbox"]').count() == 0
        if cat in (A, B):
            prefix = "/agents/" + ("a-" if cat == A else "b-")
            assert all(row.get_attribute("href").startswith(prefix) for marker in ("report-conversation", "report-task") for row in visible_testid(page, marker).all())
        assert "SİSTEM GENELİ RAPOR" not in page.locator("main").inner_text()
        return actual

    def history_values(page, cat, period="all", kind="all", rep="all"):
        wait_cat(page, cat, "activities")
        expected_count = history_expected(cat, period, kind, rep)
        expect(visible_testid(page, "report-total")).to_have_attribute("data-total", str(expected_count))
        count = int(visible_testid(page, "report-total").get_attribute("data-total"))
        assert count == expected_count, (count, cat, period, kind, rep)
        assert all(r.get_attribute("data-category-id") == cat for r in visible_testid(page, "report-operation-row").all())
        assert "SİSTEM GENELİ RAPOR" not in page.locator("main").inner_text()
        return count

    if os.environ.get("NEXT_PUBLIC_CRM_MESSAGING_ENABLED") != "true":
        messages_before = int(sql("SELECT count(*) FROM conversation_messages WHERE conversation_id LIKE 'chat-%'"))
        assert messages_before > 0
        p.goto(base + "/inbox?conversationId=chat-a-1")
        p.wait_for_url(re.compile(r"/dashboard(?:\?|$)"))
        p.goto(base + "/agents/a-1")
        expect(p.get_by_role("button", name="Notlar", exact=True)).to_be_visible()
        expect(p.get_by_text("Fixture Not a 1", exact=True)).to_be_visible()
        assert p.get_by_role("button", name="İletişim", exact=True).count() == 0
        assert p.get_by_text("Fixture Mesaj a", exact=True).count() == 0
        expect(p.get_by_role("button", name=re.compile("^Mailler"))).to_be_visible()
        assert "Fixture Mesaj a" not in api.get(base + "/agents/a-1").text()
        assert api.post(base + "/api/instagram/send", data={}).status == 404
        assert int(sql("SELECT count(*) FROM conversation_messages WHERE conversation_id LIKE 'chat-%'")) == messages_before
        check("MESSAGING", "Inbox redirects; agency notes and email are visible; chat data is absent from HTML and preserved in the database")

    for path in ("/dashboard", "/activities"):
        p.goto(report_url(path))
        expect(blank(p)).to_be_visible()
        expect(visible_testid(p, "report-total")).to_have_count(0)
        expect(visible_testid(p, "dashboard-stats")).to_have_count(0)
        expect(p.get_by_role("button", name="Excel hazırla", exact=True)).to_have_count(0)
    check("T-1", "Both screens show only selector and empty state without category")

    p.get_by_role("link", name="Dashboard", exact=True).click()
    expect(blank(p)).to_be_visible()
    picker(p).click()
    opts = p.get_by_role("option").all_text_contents()
    count_text = f"{expected(A)['totalAgencies']:,}".replace(",", ".")
    assert any("Şehir İçi Seyahat Acenteleri" in o and count_text + " firma" in o for o in opts)
    count_b_text = f"{expected(B)['totalAgencies']:,}".replace(",", ".")
    assert any("Çığ Otelleri" in o and count_b_text + " firma" in o for o in opts)
    assert any("Boş Kategori – 0 firma" == o for o in opts)
    assert not any("Tümü" == o or "Tüm kategoriler" in o for o in opts)
    p.get_by_role("searchbox", name="Kategori ara").fill("sehir ici seyahat")
    expect(p.get_by_role("option")).to_have_count(1)
    p.get_by_role("option").click()
    stats_a = dashboard_values(p, A)
    check("T-2", f"A dashboard matches independent PostgreSQL counts: {stats_a}")
    check("T-7", "Selector counts match database; Turkish accent/case-insensitive search works; no all option")
    assert p.get_by_role("combobox").count() == 0 and p.get_by_text("Kayıt tarihi:", exact=True).count() == 0
    check("T-11", "Dashboard has one selector only; all visible cards, tasks and recent actions are category scoped")

    p.get_by_role("link", name="İşlem Geçmişi", exact=True).click()
    count_a = history_values(p, A)
    assert visible_testid(p, "report-operation-row").count() == 50
    check("T-3", f"Dashboard A -> history A; {count_a} scoped operations; 50 rows rendered")
    choose(p, B, "cig otelleri")
    history_values(p, B)
    p.get_by_role("link", name="Dashboard", exact=True).click()
    stats_b = dashboard_values(p, B)
    check("T-4", f"History B -> dashboard B; {stats_b}")
    p.reload()
    dashboard_values(p, B)
    p.get_by_role("link", name="İşlem Geçmişi", exact=True).click()
    history_values(p, B)
    p.reload()
    history_values(p, B)
    check("T-6", "Both reports preserve selected ID across hard reload")
    p.get_by_role("button", name="Seçimi kaldır", exact=True).click()
    expect(blank(p)).to_be_visible()
    assert "kategori" not in parse_qs(urlparse(p.url).query)
    p.get_by_role("link", name="Dashboard", exact=True).click()
    expect(blank(p)).to_be_visible()
    check("T-5", "Clear selection resets URL, data, Excel, and shared selection")

    # Measure full navigation to rendered/bounded data, not only database duration.
    choose(p, A)
    dashboard_values(p, A)
    for i in range(4):
        cat = B if i % 2 == 0 else A
        start = time.perf_counter()
        choose(p, cat); wait_cat(p, cat, "dashboard")
        times["dashboard_ms"].append(round((time.perf_counter() - start) * 1000, 1))
        start = time.perf_counter()
        p.get_by_role("link", name="İşlem Geçmişi", exact=True).click(); wait_cat(p, cat, "activities")
        times["activities_ms"].append(round((time.perf_counter() - start) * 1000, 1))
        start = time.perf_counter()
        result = api.get(api_url("/api/dashboard", cat))
        times["api_ms"].append(round((time.perf_counter() - start) * 1000, 1))
        assert result.ok and result.json()["stats"] == expected(cat)
        p.get_by_role("link", name="Dashboard", exact=True).click(); wait_cat(p, cat, "dashboard")
    assert max(times["dashboard_ms"] + times["activities_ms"]) < 2000, times
    check("T-8", f"6200/4200 businesses: browser category changes and history loads ms {times['dashboard_ms']}/{times['activities_ms']}")

    p.get_by_role("link", name="İşlem Geçmişi", exact=True).click()
    history_values(p, A)
    p.get_by_role("link", name="Sonraki", exact=True).click()
    expect(visible_testid(p, "report-page")).to_have_attribute("data-page", "2")
    p.get_by_role("link", name="Bugün", exact=True).click()
    history_values(p, A, "today")
    expect(visible_testid(p, "report-page")).to_have_attribute("data-page", "1")
    p.get_by_role("link", name="Son 7 Gün", exact=True).click()
    history_values(p, A, "week")
    p.get_by_role("link", name="Çağrı", exact=True).click()
    history_values(p, A, "week", "CALL_LOG")
    p.get_by_label("Temsilci", exact=True).select_option("limited")
    filtered = history_values(p, A, "week", "CALL_LOG", "limited")
    assert filtered > 0
    assert all("Çağrı" in row.inner_text() and "Şule Temsilci" in row.inner_text() for row in visible_testid(p, "report-operation-row").all())
    check("T-12", f"Date, type, representative AND result {filtered}; page resets to 1")

    def export(page, ctx, expected_rows, category, filename):
        start = time.perf_counter()
        page.get_by_role("button", name="Excel hazırla", exact=True).click()
        link = page.get_by_role("link", name=re.compile(r"Excel indir \(\.xlsx\)"))
        link.wait_for(timeout=90000)
        link_url = base + link.get_attribute("href")
        with page.expect_download(timeout=90000) as download:
            link.click()
        file = out / filename
        download.value.save_as(file)
        elapsed = round((time.perf_counter() - start) * 1000, 1)
        book = load_workbook(file, read_only=True, data_only=False)
        records = []
        for name in book.sheetnames:
            if name.startswith("İşlemler"):
                items = iter(book[name].values)
                headers = next(items)
                assert headers[4] == "Kategori" and headers[0] == "Tür"
                records.extend(items)
        assert len(records) == expected_rows, (len(records), expected_rows)
        names = {r[4] for r in records}
        wanted = {A: "Şehir İçi Seyahat Acenteleri", B: "Çığ Otelleri", EMPTY: "Boş Kategori"}[category]
        assert names == ({wanted} if expected_rows else set())
        summary = dict(book["Özet"].values)
        assert summary["İşlem sayısı"] == expected_rows and summary["Kategori"] == wanted
        book.close()
        times["excel_ms"].append(elapsed)
        return records, summary, link_url, elapsed

    rows, summary, filtered_link, excel_ms = export(p, admin, filtered, A, "filtreli.xlsx")
    assert all(row[0] == "Çağrı" and row[8] == "Şule Temsilci" for row in rows)
    assert summary["Temsilci"] == "Şule Temsilci" and summary["Kayıt tarihi filtresi"] == "Son 7 Gün"
    check("T-13", f"Filtered workbook has exactly {len(rows)} rows from selected category and filters; screen {filtered}")
    p.get_by_role("link", name="Dashboard", exact=True).click()
    dashboard_values(p, A)
    large_rows, large_summary, admin_link, large_ms = export(p, admin, count_a, A, "dashboard-buyuk.xlsx")
    assert len(large_rows) > 10000
    if os.environ.get("NEXT_PUBLIC_CRM_MESSAGING_ENABLED") != "true":
        assert "Aktif Sohbetler" not in large_summary
    assert large_summary["Toplam İşletme"] == stats_a["totalAgencies"]
    assert any(r[2] == "=ÖRNEK" for r in large_rows)
    big = load_workbook(out / "dashboard-buyuk.xlsx", read_only=True, data_only=False)
    assert all(cell.data_type != "f" for row in big["İşlemler"].iter_rows(min_row=2, min_col=3, max_col=3) for cell in row)
    big.close()
    check("T-14", f"Background dashboard export: {len(large_rows)} rows in {large_ms} ms; real XLSX downloaded, Turkish text and formula-looking text safe")
    p.get_by_role("link", name="İşlem Geçmişi", exact=True).click()
    assert history_values(p, A) == count_a
    long_history, _, _, history_ms = export(p, admin, count_a, A, "islem-gecmisi-buyuk.xlsx")
    assert len(long_history) == len(large_rows)
    check("T-14", f"Background history export: {len(long_history)} rows in {history_ms} ms; same complete category data")

    for path in ("/api/dashboard", "/api/activities", "/api/reports/export/missing"):
        assert api.get(api_url(path)).status == 400
        assert api.get(api_url(path, A) + "&category_id=" + B).status == 400
    assert api.post(api_url("/api/reports/export"), data={"kind":"dashboard", "expectedRows":0}).status == 400
    check("T-10", "Dashboard, history, export create and download require category_id (400)")

    def wait_export_status(ctx, category, jobid, desired):
        stop = time.monotonic() + 40
        while time.monotonic() < stop:
            response = ctx.request.get(api_url("/api/reports/export/" + jobid, category))
            assert response.ok
            job = response.json()
            if job["status"] in ("READY", "FAILED"):
                assert job["status"] == desired, job
                return job
            time.sleep(0.2)
        raise AssertionError("Background export did not complete")

    stale = api.post(api_url("/api/reports/export", A), data={"kind":"activities", "filters":{"period":"week", "type":"CALL_LOG", "representativeId":"limited"}, "expectedRows":filtered + 1})
    assert stale.status == 202
    wait_export_status(admin, A, stale.json()["id"], "FAILED")
    assert api.get(api_url("/api/reports/export/" + stale.json()["id"], A, download="1")).status == 404
    check("EDGE-stale-count", "Changed expected row count cannot publish mismatching workbook")

    limited, lp = context("limited@example.test")
    lp.goto(report_url("/dashboard"))
    picker(lp).click()
    expect(lp.get_by_role("option")).to_have_count(1)
    assert "Şehir İçi" in lp.get_by_role("option").inner_text()
    assert limited.request.get(api_url("/api/dashboard", A)).ok
    for path in ("/api/dashboard", "/api/activities", "/api/reports/export/missing"):
        assert limited.request.get(api_url(path, B)).status == 403
    assert limited.request.post(api_url("/api/reports/export", B), data={"kind":"activities", "expectedRows":0}).status == 403
    assert limited.request.get(admin_link).status == 404 # owner check even within the same category
    lp.goto(report_url("/activities", B))
    expect(blank(lp)).to_be_visible()
    expect(lp.get_by_role("alert").filter(has_text="erişim yetkiniz kaldırılmış")).to_be_visible()
    assert "kategori" not in parse_qs(urlparse(lp.url).query)
    check("T-9", "Restricted role sees only A, B returns 403 for dashboard/history/export, cross-user job returns 404 and invalid page clears")
    no_export, np = context("readonly@example.test")
    np.goto(report_url("/activities", B))
    history_values(np, B)
    assert np.get_by_role("button", name="Excel hazırla", exact=True).count() == 0
    assert no_export.request.post(api_url("/api/reports/export", B), data={"kind":"activities", "expectedRows":0}).status == 403

    lp.goto(report_url("/dashboard", A)); wait_cat(lp, A, "dashboard")
    own = limited.request.post(api_url("/api/reports/export", A), data={"kind":"activities", "filters":{"period":"week", "type":"CALL_LOG", "representativeId":"limited"}, "expectedRows":filtered})
    assert own.status == 202
    wait_export_status(limited, A, own.json()["id"], "READY")
    own_url = api_url("/api/reports/export/" + own.json()["id"], A, download="1")
    assert limited.request.get(own_url).status == 200
    p.goto(base + "/settings/roles")
    p.get_by_role("button", name="Kategori Test rolünü düzenle", exact=True).click()
    dialog = p.get_by_role("dialog")
    expect(dialog.get_by_label("Yalnızca seçilen kategoriler", exact=True)).to_be_checked()
    dialog.get_by_label("Şehir İçi Seyahat Acenteleri", exact=True).uncheck()
    dialog.get_by_label("Çığ Otelleri", exact=True).check()
    dialog.get_by_role("button", name="Değişiklikleri Kaydet", exact=True).click()
    expect(dialog).to_be_hidden(timeout=15000)
    assert sql("SELECT report_all_categories::text || ':' || array_to_string(report_category_ids,',') FROM roles WHERE id='role-limited'") == "false:report-b"
    assert limited.request.get(api_url("/api/dashboard", A)).status == 403
    assert limited.request.get(own_url).status == 403
    lp.reload(); expect(blank(lp)).to_be_visible()
    check("EDGE-revocation", "Role settings revocation invalidates existing session and previously generated file on next request/reload; no stale JWT access")
    p.goto(report_url("/activities", EMPTY)); history_values(p, EMPTY)
    expect(p.get_by_text("Bu kategori için henüz işlem kaydı yok", exact=True).filter(visible=True)).to_be_visible()
    p.goto(report_url("/dashboard", "report-removed")); wait_cat(p, "report-removed", "dashboard")
    sql("DELETE FROM business_categories WHERE id='report-removed'")
    p.reload(); expect(blank(p)).to_be_visible()
    check("EDGE-empty-deleted", "Empty category message; deleted category clears selection and displays notice")

    p.goto(report_url("/dashboard", B)); dashboard_values(p, B)
    before = expected(B)["totalAgencies"]
    sql("INSERT INTO agencies(id,company_name,document_no,category_id,updated_at) VALUES ('new-fixture','Yeni Test','FIX-NEW','report-b',now())")
    p.reload(); dashboard_values(p, B)
    assert int(visible_testid(p, "stat-totalAgencies").get_attribute("data-value")) == before + 1
    check("EDGE-refresh", "New business appears after reload, without stale aggregate cache")
    assert not runtime_errors, runtime_errors
    check("EDGE-runtime", "No uncaught browser application errors")
    for ctx in contexts: ctx.close()
    browser.close()

assert all(f"T-{i}" in results for i in range(1, 15))
(out / "results.json").write_text(json.dumps({"results": results, "times": times, "statsA": stats_a, "statsB": stats_b, "historyA": count_a, "historyFiltered": filtered}, ensure_ascii=False, indent=2))
print("ALL 14 ACCEPTANCE TESTS PASSED", flush=True)
