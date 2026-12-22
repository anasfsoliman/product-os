import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const css = readFileSync(
  new URL("../app/globals.css", import.meta.url),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");
function rule(selector: string) {
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]+)\}/g)].filter((m) =>
    m[1]
      .split(",")
      .map((x) => x.trim())
      .includes(selector),
  );
  return Object.fromEntries(
    rules.flatMap((m) =>
      m[2]
        .split(";")
        .map((d) => d.trim().split(/:\s*/))
        .filter((x) => x.length === 2),
    ),
  );
}
function luminance(hex: string) {
  let s = hex.replace("#", "");
  if (s.length === 3)
    s = s
      .split("")
      .map((x) => x + x)
      .join("");
  const c = [0, 2, 4]
    .map((i) => parseInt(s.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
}
function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function resolve(value: string, tokens: Record<string, string>): string {
  for (let i = 0; i < 10 && value?.includes("var("); i++)
    value = value.replace(/var\((--[a-z0-9-]+)\)/g, (_, k) => tokens[k]);
  return value;
}
for (const theme of ["light", "dark"])
  test(theme + " semantic colors meet WCAG AA", () => {
    const tokens = {
      ...rule(":root"),
      ...(theme === "dark" ? rule(':root[data-theme="dark"]') : {}),
    };
    for (const selector of [
      ".badge",
      ".badge.green",
      ".badge.amber",
      ".badge.red",
      ".btn.primary",
      ".modal",
      ".risk-finding",
      '.drag-handle[data-dragging="true"]',
      ".workspace-nav a.active",
    ]) {
      const r = rule(selector);
      assert.ok(
        contrast(resolve(r.color, tokens), resolve(r.background, tokens)) >=
          4.5,
        theme + selector,
      );
    }
    for (const name of [
      "--text",
      "--text-secondary",
      "--critical",
      "--warning",
      "--success",
    ])
      assert.ok(contrast(tokens[name], tokens["--surface"]) >= 4.5, name);
    assert.ok(contrast(tokens["--control-border"], tokens["--surface"]) >= 3);
    assert.ok(
      contrast(tokens["--text"], tokens["--surface"]) >= 3,
      "focus ring",
    );
  });
test("literal colors appear only in theme token declarations", () => {
  const rest = css.replace(/--[\w-]+:\s*#[\da-f]+/gi, "");
  assert.equal(/#[\da-f]{3,8}\b/i.test(rest), false);
});
