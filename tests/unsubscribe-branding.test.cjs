const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const load = require("./helpers/load-module.cjs");

test("the public unsubscribe page uses the company identity and all three local brand images even on an invalid link", () => {
  const { default: Page } = load("app/unsubscribe/page.tsx", {
    "next/navigation": { useSearchParams: () => new URLSearchParams() },
    "next/image": { default: ({ src, alt, width, height, className }) => React.createElement("img", { src, alt, width, height, className }) },
    "@/lib/utils": { errorMessage: (_error, fallback) => fallback },
    "@/components/ui/button": { Button: "button" },
    "@/components/ui/checkbox": { Checkbox: "input" },
    "@/components/ui/label": { Label: "label" },
  });
  const html = renderToStaticMarkup(React.createElement(Page));
  assert.match(html, /<h1[^>]*>.*alt="Kobi Kolay".*<\/h1>/);
  assert.match(html, /Kobi Kolay Yazılım Limited Şirketi/);
  assert.match(html, /kobikolay\.com/);
  assert.match(html, /Bağlantı Hatası/);
  assert.match(html, /mailto:info@kobikolay\.com/);
  for (const [file, name] of [
    ["kobi-kolay", "Kobi Kolay"],
    ["acente-yazilim", "Acente Yazılım"],
    ["acente-muhasebe", "Acente Muhasebe"],
    ["kobi-seyahat", "Kobi Seyahat"],
  ]) {
    assert.ok(html.includes(`src="/unsubscribe-brands/${file}.png"`));
    assert.ok(html.includes(`alt="${name}"`));
    const bytes = fs.readFileSync(path.join(__dirname, "../public/unsubscribe-brands", `${file}.png`));
    assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  }
  assert.doesNotMatch(html, /(?:src|href)="https?:\/\//);
  assert.doesNotMatch(html, /acenteyazılım\.com|destek@acenteyazilim\.com|Dijital Teknoloji Partneriniz/);
});

test("unsubscribe metadata prevents indexing and sharing the private link as a referrer", () => {
  const { metadata } = load("app/unsubscribe/layout.tsx", {});
  assert.equal(metadata.title, "E-posta Tercihleri | Kobi Kolay");
  assert.equal(metadata.referrer, "no-referrer");
  assert.deepEqual(metadata.robots, { index: false, follow: false });
});
