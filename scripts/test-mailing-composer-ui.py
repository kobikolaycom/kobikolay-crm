"""Real browser and local APIs. The final confirmation is intercepted; no delivery."""
import json
import os
import subprocess
import time
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright, expect

base = os.environ.get("MAILING_TEST_BASE", "http://127.0.0.1:3306")
db = urlparse(os.environ["DATABASE_URL"])
assert urlparse(base).hostname == db.hostname == "127.0.0.1"
assert db.path == "/mailing_modal_fixture"
assert not os.environ.get("CRM_YENI_DATABASE_URL") and not os.environ.get("VERCEL_ENV")
expect.set_options(timeout=25000)

def fixture(phase):
    subprocess.run(["node", "scripts/test-mailing-composer-fixture.cjs", phase], check=True)

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=os.environ.get("REPORT_TEST_CHROMIUM", "/tmp/chromium"),
        args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-zygote", "--single-process"],
    )
    ctx = browser.new_context(viewport={"width":1440,"height":900})
    def login(api,email):
        csrf = api.get(base+"/api/auth/csrf").json()["csrfToken"]
        api.post(base+"/api/auth/callback/credentials",form={
            "csrfToken":csrf,"email":email,"password":"mailing-fixture-password","callbackUrl":base+"/agents",
        },max_redirects=0)
        assert api.get(base+"/api/auth/session").json()["user"]["email"] == email
    login(ctx.request,"admin@example.invalid")
    page=ctx.new_page()
    page.set_default_timeout(20000)
    errors=[]
    def observe(tab):
        tab.on("pageerror",lambda error: errors.append(str(error)))
    observe(page)
    modal=page.get_by_test_id("mailing-composer")
    template=modal.locator("#mail-template")
    sender=modal.locator("#mail-sender")
    preview_button=modal.get_by_role("button",name="Alıcıları Önizle",exact=True)
    confirm=modal.get_by_role("button",name="Onayla ve Gönderimi Başlat",exact=True)
    template_missing="Bu kategoriye atanmış bir e-posta şablonu bulunmuyor."
    smtp_missing="Gönderim için bu kategoriye bir aktif SMTP hesabı atamanız gerekiyor."

    def snapshot(name):
        directory=os.environ.get("MAILING_SCREENSHOTS")
        if directory:
            os.makedirs(directory,exist_ok=True)
            page.screenshot(path=os.path.join(directory,name+".png"))

    def open_modal(category, firm_count):
        page.goto(base+"/agents?categoryId="+category)
        page.get_by_role("checkbox",name="Bu sayfadaki işletmeleri seç").click()
        page.get_by_role("button",name="Mailing",exact=True).filter(has=page.locator("svg")).click()
        expect(modal.get_by_role("heading",name="Tanıtım E-postası Gönder")).to_be_visible()
        expect(modal.get_by_test_id("mailing-category-count")).to_have_text(str(firm_count))

    def close_modal():
        modal.get_by_role("button",name="Mailing penceresini kapat").click()
        expect(modal).to_have_count(0)

    def popup_for(name):
        with page.expect_popup() as popup:
            modal.get_by_role("link",name=name,exact=True).click()
        tab=popup.value
        observe(tab)
        tab.wait_for_load_state("domcontentloaded")
        return tab

    def return_to_modal(tab):
        tab.close()
        page.bring_to_front()

    def check_layout(width,height):
        page.set_viewport_size({"width":width,"height":height})
        box=modal.bounding_box()
        assert box and box["x"]>=0 and box["y"]>=0
        assert box["x"]+box["width"]<=width+1 and box["y"]+box["height"]<=height+1
        expected_radius="16px" if width>=1280 else "22px 22px 0px 0px"
        assert modal.evaluate("(el)=>getComputedStyle(el).borderRadius")==expected_radius
        assert modal.evaluate("(el)=>el.scrollWidth<=el.clientWidth+1")
        if width>=1280: assert 760<=box["width"]<=800
        button_box=confirm.bounding_box()
        assert button_box and button_box["y"]+button_box["height"]<=height
        assert 44<=button_box["height"]<=48.5

    # Both prerequisites are missing. Counts must exclude soft-deleted firms.
    open_modal("fixture-create",4)
    expect(modal.get_by_text(template_missing,exact=True)).to_be_visible()
    expect(modal.get_by_text(smtp_missing,exact=True)).to_be_visible()
    expect(template).to_be_disabled()
    expect(sender).to_contain_text("aktif SMTP hesabı atanmamış")
    expect(preview_button).to_be_disabled()
    expect(confirm).to_be_disabled()
    expect(modal.locator("#mailing-action-help")).to_contain_text("şablonu ve kategoriye atanmış aktif gönderici")
    assert modal.evaluate("(el)=>getComputedStyle(el.previousElementSibling).backdropFilter")!="none"
    check_layout(1440,900);snapshot("desktop-missing-both")
    check_layout(768,950);snapshot("tablet-missing-both")
    check_layout(390,844);snapshot("mobile-missing-both")
    check_layout(1440,900)

    # The real creation form opens preselected and the original modal survives.
    setup=popup_for("Şablon oluştur")
    editor=setup.get_by_role("dialog")
    expect(editor.get_by_role("heading",name="Yeni Şablon Oluştur")).to_be_visible()
    expect(editor.locator("#form-business-category")).to_have_value("fixture-create")
    editor.locator("#form-name").fill("Fixture Yeni Tanıtım")
    editor.locator("#form-subject").fill("Kurumsal tanıtım")
    editor.locator("#form-content").fill("Sayın {{companyName}},\nÜrün tanıtımı için sentetik test içeriği.")
    editor.get_by_role("button",name="Oluştur",exact=True).click()
    expect(editor).to_have_count(0)
    return_to_modal(setup)
    expect(template.locator("option",has_text="Fixture Yeni Tanıtım")).to_have_count(1)
    expect(template).not_to_have_value("")
    expect(modal.get_by_text(template_missing,exact=True)).to_have_count(0)
    expect(modal.get_by_text(smtp_missing,exact=True)).to_be_visible()
    expect(confirm).to_be_disabled()
    snapshot("desktop-missing-smtp")
    print("PASS no template/no SMTP, responsive dimensions, direct template creation and automatic refresh.")

    # The assignment action is distinct from creation and preserves source categories.
    close_modal();open_modal("fixture-assign",1)
    setup=popup_for("Mevcut şablonu ata")
    dialog=setup.get_by_role("dialog")
    expect(dialog.get_by_role("heading",name="Mevcut şablonu ata")).to_be_visible()
    dialog.locator("#mailing-assignment-template").select_option("unassigned-template")
    dialog.get_by_role("button",name="Şablonu ata",exact=True).click()
    expect(dialog.get_by_text("Şablon kategoriye eklendi.",exact=False)).to_be_visible()
    return_to_modal(setup)
    expect(template).to_have_value("unassigned-template")
    expect(modal.get_by_text(template_missing,exact=True)).to_have_count(0)
    close_modal();open_modal("fixture-copy",1)
    setup=popup_for("Mevcut şablonu ata")
    dialog=setup.get_by_role("dialog")
    dialog.locator("#mailing-assignment-template").select_option("existing-template")
    expect(dialog.get_by_text("Orijinal şablon ve geçmişi korunur.",exact=False)).to_be_visible()
    dialog.get_by_role("button",name="Kopyasını ata",exact=True).click()
    expect(dialog.get_by_text("Şablon kategoriye eklendi.",exact=False)).to_be_visible()
    return_to_modal(setup)
    expect(template.locator("option",has_text="Kurumsal Tanıtım")).to_have_count(1)
    expect(template).not_to_have_value("existing-template")
    close_modal()
    print("PASS existing template assignment/copy, live refresh and original category preserved.")

    # Add a real persisted SMTP account through the existing settings UI.
    # The server only verifies a loopback SMTP stub that rejects delivery.
    open_modal("fixture-create",4)
    setup=popup_for("E-posta (SMTP) Ayarları")
    setup.get_by_role("button",name="Hesap ekle").click()
    setup.locator("#field-assignment").select_option("fixture-create")
    for key,value in {
        "name":"Fixture Satış","fromName":"Fixture Satış","fromEmail":"sender@example.invalid",
        "host":"127.0.0.1","port":"2529","username":"fixture","password":"fixture-only",
    }.items():
        setup.locator("#field-"+key).fill(value)
    setup.locator("#field-security").select_option("NONE")
    setup.get_by_role("button",name="Kaydet",exact=True).click()
    expect(setup.get_by_text("Kaydedildi.",exact=True)).to_be_visible()
    expect(setup.get_by_text("Fixture Satış",exact=False).filter(visible=True).first).to_be_visible()
    return_to_modal(setup)
    expect(sender).to_contain_text("Fixture Satış")
    expect(modal.get_by_text(smtp_missing,exact=True)).to_have_count(0)
    expect(preview_button).to_be_enabled()
    expect(confirm).to_be_disabled()
    expect(modal.locator("#mailing-action-help")).to_contain_text("alıcıları önizleyin")
    snapshot("desktop-configured")
    # A different category's active SMTP must never appear as a choice.
    fixture("second")
    # A real focus return triggers the refresh. No page reload.
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(sender).to_contain_text("Fixture Satış")
    assert len(ctx.request.get(base+"/api/mailings?categoryId=fixture-create").json()["accounts"])==1
    expect(sender).not_to_contain_text("Fixture Destek")
    assert ctx.request.get(base+"/api/mailings?categoryId=fixture-existing").json()["accounts"][0]["name"]=="Fixture Destek"
    print("PASS actual SMTP assignment via settings, refresh and category isolation.")
    # Real preview uses server selection and separates format validity from eligibility.
    preview_button.click()
    result=modal.get_by_role("region",name="Alıcı önizlemesi")
    expect(result).to_be_visible()
    def statistic(label,value):
        expect(result.get_by_text(label,exact=True).locator("..").get_by_text(str(value),exact=True)).to_be_visible()
    statistic("Geçerli e-posta adresli firma",3)
    statistic("Gönderime uygun",2)
    statistic("Atlanacak",2)
    expect(confirm).to_be_enabled()
    expect(result.get_by_text("4 seçili firma incelendi",exact=True)).to_be_visible()
    snapshot("desktop-preview")
    check_layout(768,950);snapshot("tablet-preview")
    check_layout(390,844);snapshot("mobile-preview")
    check_layout(1440,900)

    # Changes in selected sender configuration invalidate the approved preview.
    fixture("disable-first")
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(sender).to_contain_text("aktif SMTP hesabı atanmamış")
    expect(result).to_have_count(0)
    expect(confirm).to_be_disabled()
    expect(modal.locator("#mailing-action-help")).to_contain_text("aktif SMTP hesabı")
    fixture("enable-first")
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(sender).to_contain_text("Fixture Satış")

    fixture("pause")
    preview_button.click()
    expect(result).to_be_visible()
    expect(confirm).to_be_disabled()
    expect(modal.locator("#mailing-action-help")).to_contain_text("güvenlik nedeniyle duraklatıldı")
    fixture("resume")
    modal.get_by_role("button",name="Önizlemeyi Yenile",exact=True).click()
    expect(confirm).to_be_enabled()

    # Explicitly intercept confirmation only; no actual job/queue submission.
    confirmations=[]
    def intercept(route):
        body=route.request.post_data_json
        if body.get("action")!="confirm":
            route.continue_();return
        confirmations.append(body)
        time.sleep(0.5)
        route.fulfill(status=503 if len(confirmations)==1 else 200,content_type="application/json",body=json.dumps(
            {"error":"Fixture: bağlantı yeniden denenmeli."} if len(confirmations)==1 else {"id":body["id"]}
        ))
    page.route("**/api/bulk",intercept)
    confirm.evaluate("""button => {
      window.fixtureLoading=false;
      const observer=new MutationObserver(()=>{if(button.disabled&&button.innerText.includes('kuyruğa alınıyor'))window.fixtureLoading=true;});
      observer.observe(button,{attributes:true,childList:true,subtree:true,characterData:true});
      button.click();button.click();
    }""")
    expect(modal.get_by_text("Fixture: bağlantı yeniden denenmeli.",exact=True)).to_be_visible()
    assert len(confirmations)==1
    assert page.evaluate("window.fixtureLoading")
    expect(confirm).to_be_enabled()
    confirm.click()
    expect(modal.get_by_text("Gönderim kuyruğa alındı",exact=True)).to_be_visible()
    assert len(confirmations)==2 and confirmations[0]["id"]==confirmations[1]["id"]
    assert confirmations[0]["signature"]==confirmations[1]["signature"]
    assert len(confirmations[0]["signature"])==64
    modal.get_by_role("button",name="Kapat",exact=True).click()
    page.unroute("**/api/bulk",intercept)
    print("PASS real preview counts (3 valid/2 eligible/2 excluded), pause lock, configuration invalidation, simulated confirmation loading, double-click and identical retry ID.")

    fixture("template-options")
    open_modal("fixture-no-template",1)
    expect(modal.get_by_text(template_missing,exact=True)).to_be_visible()
    expect(modal.get_by_text(smtp_missing,exact=True)).to_have_count(0)
    expect(sender).to_contain_text("Şablonsuz Gönderici")
    expect(preview_button).to_be_disabled()
    expect(confirm).to_be_disabled()
    close_modal()
    open_modal("fixture-existing",1)
    expect(template).to_have_value("")
    expect(preview_button).to_be_disabled()
    template.select_option("existing-template")
    expect(preview_button).to_be_enabled()
    preview_button.click()
    expect(result).to_be_visible()
    expect(confirm).to_be_enabled()
    template.select_option("alternate-template")
    expect(result).to_have_count(0)
    expect(confirm).to_be_disabled()
    close_modal()
    print("PASS template-only missing state, explicit template choice and preview invalidation on template change.")

    open_modal("fixture-zero",1)
    preview_button.click()
    expect(result).to_be_visible()
    statistic("Geçerli e-posta adresli firma",0)
    statistic("Gönderime uygun",0)
    expect(confirm).to_be_disabled()
    expect(modal.locator("#mailing-action-help")).to_contain_text("uygun alıcı bulunamadı")
    snapshot("desktop-no-recipients")
    close_modal()
    restricted=pw.request.new_context()
    login(restricted,"restricted@example.invalid")
    assert restricted.get(base+"/api/mailings?categoryId=fixture-create").status==403
    assert restricted.get(base+"/api/mailings?categoryId=fixture-existing").status==200
    restricted.dispose()
    assert not errors,errors
    browser.close()
    print("PASS no eligible recipients, permissions and browser runtime. No real e-mail sent.")
