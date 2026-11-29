import { describe, expect, it } from "vitest";

import { inlineAllBut } from "./inline-deps.js";

describe("inlineAllBut: every dependency is inlined except oxmutate’s own files", () => {
  const npxCache =
    "/root/.npm/_npx/437ac0e52a7c6ce0/node_modules/oxmutate/dist";

  it("inlines the project’s dependencies, jsdom included", () => {
    const inline = inlineAllBut(npxCache);
    expect(inline.test("/work/app/node_modules/jsdom/lib/api.js")).toBe(true);
    expect(
      inline.test(
        "/work/app/node_modules/.pnpm/react@19.0.0/node_modules/react/index.js",
      ),
    ).toBe(true);
    expect(
      inline.test(
        "/root/.npm/_npx/437ac0e52a7c6ce0/node_modules/burgee/dist/index.js",
      ),
    ).toBe(true);
  });

  it("leaves oxmutate’s runner and the modules it imports to Node, installed anywhere", () => {
    expect(inlineAllBut(npxCache).test(`${npxCache}/runner.js`)).toBe(false);
    expect(inlineAllBut(npxCache).test(`/@fs${npxCache}/runtime.js`)).toBe(
      false,
    );
    expect(
      inlineAllBut("/work/app/node_modules/oxmutate/dist/").test(
        "/work/app/node_modules/oxmutate/dist/runner.js",
      ),
    ).toBe(false);
    expect(
      inlineAllBut("/work/app/node_modules/oxmutate/dist//").test(
        "/work/app/node_modules/oxmutate/dist/runner.js",
      ),
    ).toBe(false);
  });

  it("reads a Windows directory and a path with regex characters literally", () => {
    expect(
      inlineAllBut("C:\\Users\\a b\\oxmutate\\dist").test(
        "C:/Users/a b/oxmutate/dist/runner.js",
      ),
    ).toBe(false);
    const odd = inlineAllBut("/tmp/x+y (1)/oxmutate/dist");
    expect(odd.test("/tmp/x+y (1)/oxmutate/dist/runner.js")).toBe(false);
    expect(odd.test("/tmp/xxy 1/oxmutate/dist/runner.js")).toBe(true);
    // A sibling whose name starts with the same letters is not oxmutate's.
    expect(
      inlineAllBut("/a/oxmutate/dist").test("/a/oxmutate/dist-old/x.js"),
    ).toBe(true);
  });
});
