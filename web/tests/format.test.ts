import { describe, expect, it } from "vitest";
import {
  money,
  profileFromUrl,
  seatsLabel,
  themeStyle,
  withProfile,
} from "~/lib/format";

describe("profile in URL", () => {
  it("falls back to the default profile", () => {
    expect(profileFromUrl(new URL("http://x/"))).toBe("dvizh");
    expect(profileFromUrl(new URL("http://x/?profile=../etc"))).toBe("dvizh");
  });

  it("keeps the selected profile across pages", () => {
    expect(profileFromUrl(new URL("http://x/admin?profile=studio"))).toBe("studio");
    expect(withProfile("/admin", "studio")).toBe("/admin?profile=studio");
    expect(withProfile("/admin", "dvizh")).toBe("/admin");
  });
});

describe("formatting", () => {
  it("formats kopecks as roubles", () => {
    expect(money(250000).replace(/\s/g, " ")).toBe("2 500 ₽");
    expect(money(50050).replace(/\s/g, " ")).toBe("500,5 ₽");
  });

  it("declines seats", () => {
    expect([1, 2, 5, 11, 21, 24].map(seatsLabel)).toEqual([
      "1 место",
      "2 места",
      "5 мест",
      "11 мест",
      "21 место",
      "24 места",
    ]);
  });

  it("maps the profile theme to CSS variables", () => {
    expect(
      themeStyle({ primary: "#b4532a", displayFont: "lora", radius: "0.25rem" }),
    ).toMatchObject({ "--primary": "#b4532a", "--radius": "0.25rem" });
  });
});
