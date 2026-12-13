import { describe, expect, it } from "vitest";
import { formatLocation, isRoute, parseLocation, ROUTES } from "../../src/ui/routes";

describe("routes", () => {
  it("knows the pages", () => {
    expect([...ROUTES]).toEqual(["home", "session", "calendar", "stats", "trophies", "settings", "review", "wrapup"]);
    expect(isRoute("calendar")).toBe(true);
    expect(isRoute("nope")).toBe(false);
    expect(isRoute(undefined)).toBe(false);
  });

  it("parses route and params from the hash", () => {
    expect(parseLocation("#calendar?event=exam-informatik-systeme&day=27")).toEqual({
      route: "calendar",
      params: { event: "exam-informatik-systeme", day: "27" },
    });
    expect(parseLocation("#/session?toast=1")).toEqual({ route: "session", params: { toast: "1" } });
    expect(parseLocation("")).toEqual({ route: "home", params: {} });
    expect(parseLocation("#unknown?x=1")).toEqual({ route: "home", params: { x: "1" } });
    expect(parseLocation("#%E0%A4%A")).toEqual({ route: "home", params: {} });
  });

  it("round-trips params with special characters", () => {
    const params = { title: "Def-Lücken & Co", path: "Fächer/a b?c" };
    expect(parseLocation(formatLocation("stats", params))).toEqual({ route: "stats", params });
    expect(formatLocation("home")).toBe("#home");
  });
});
