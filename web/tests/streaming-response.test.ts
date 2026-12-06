import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StreamingResponse } from "~/components/ui/streaming-response";

const title = "4. Полные возвраты (Refunded) — 1 заказ";
const render = (text: string) =>
  renderToStaticMarkup(
    createElement(StreamingResponse, { text, actions: false }),
  );

describe("chat Markdown headings", () => {
  it.each([
    [1, "h3"],
    [2, "h4"],
    [3, "h5"],
    [4, "h6"],
    [5, "h6"],
    [6, "h6"],
  ])("renders level %i without showing Markdown markers", (level, tag) => {
    const html = render(`${"#".repeat(Number(level))} ${title}`);
    expect(html).toMatch(new RegExp(`<${tag}(?:\\s|>)`));
    expect(html.replace(/<[^>]*>/g, "")).toBe(title);
  });

  it("recognizes a deep heading immediately after a paragraph", () => {
    const html = render(`Результаты аудита\n#### ${title}`);
    expect(html).toContain("</p><h6");
    expect(html).not.toContain("####");
  });

  it("preserves literal heading markers in fenced code", () => {
    const html = render(`\`\`\`markdown\n#### ${title}\n\`\`\``);
    expect(html).toContain("####");
    expect(html).not.toContain("<h6");
  });

  it("keeps seven hashes as text instead of treating them as a heading", () => {
    const html = render(`####### ${title}`);
    expect(html).toContain("#######");
    expect(html).not.toMatch(/<h[3-6](?:\s|>)/);
  });
});

describe("chat Markdown separators", () => {
  it.each([
    "---",
    "----",
    "- - -",
    "***",
    "* * *",
    "___",
    "_ _ _",
    "  ---  ",
    "---\r",
  ])("renders %s as a horizontal rule", (separator) => {
    const html = render(`Первый блок\n\n${separator}\n\nВторой блок`);
    expect(html).toMatch(/<hr(?:\s|\/?>)/);
    expect(html.replace(/<[^>]*>/g, "")).toBe("Первый блокВторой блок");
  });

  it("separates adjacent list blocks instead of consuming the rule as a list item", () => {
    const html = render("- Первый пункт\n- - -\n- Второй пункт");
    expect(html).toContain("</ul><hr");
    expect(html).toMatch(/<hr[^>]*\/><ul/);
  });

  it("preserves dashes inside ordinary text and fenced code", () => {
    const text = "Текст с --- внутри строки";
    expect(render(text).replace(/<[^>]*>/g, "")).toBe(text);
    const html = render("```text\n---\n```");
    expect(html).toContain("---");
    expect(html).not.toContain("<hr");
  });
});
