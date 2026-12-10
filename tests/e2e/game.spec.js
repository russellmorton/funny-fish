import { test, expect } from "@playwright/test";
import { sea, boat, PLACES, CREATURES, SPOOKY, MERRY } from "../../src/sea.js";

// The everyday game. Halloween (all of October) and Christmas (12 November to 6 January) are switched off here so
// the tests don't depend on the date, and have their own tests at the end.
let errors;
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/?halloween=0&christmas=0");
});
test.afterEach(() => expect(errors).toEqual([]));

const state = page => page.evaluate(() => document.body.dataset.state);
const caught = page => page.locator("#bucket li.full");

async function play(page) {
  await page.locator("#title-screen").click();
  await expect(page.locator("#title-screen")).toBeHidden();
  await expect.poll(() => state(page)).toBe("fish");
}
// The sea as the game lays it out, in page coordinates.
async function geometry(page) {
  const v = page.viewportSize();
  const S = sea(v.width, v.height);
  return { S, B: boat(S), water: (fx, fy) => ({ x: v.width * fx, y: S.top + (S.maxY - S.top) * fy }) };
}
// Taps the water and waits for whatever bites to be shown off, then taps it into the bucket.
async function catchOne(page, fx = .3, fy = .6) {
  const { water } = await geometry(page);
  const before = await caught(page).count();
  const p = water(fx, fy);
  await page.mouse.click(p.x, p.y);
  await expect.poll(() => state(page), { timeout: 5000 }).toBe("show");
  await page.waitForTimeout(800);
  await page.mouse.click(p.x, p.y);
  await expect.poll(() => state(page)).not.toBe("stow");
  if (before < 4) await expect(caught(page)).toHaveCount(before + 1);
}

test("the title shows until you tap, then the game says what to do", async ({ page }) => {
  await expect(page.locator("#title")).toHaveAttribute("aria-label", "Funny Fish");
  await expect.poll(() => state(page)).toBe("title");
  await play(page);
  await expect(page.locator("#caption")).toHaveText("Let's go fishing! Tap the water.");
});

test("tapping anywhere in the water always catches something from this place", async ({ page }) => {
  await play(page);
  await catchOne(page, .8, .9);
  const kind = await caught(page).first().getAttribute("data-kind");
  expect(PLACES[0].creatures).toContain(kind);
  await expect(page.locator("#caption")).toHaveText(CREATURES[kind].say);
  await expect(caught(page).first()).toHaveAttribute("aria-label", new RegExp(CREATURES[kind].name, "i"));
});

test("the catch goes into the bucket by itself if you don't tap", async ({ page }) => {
  await play(page);
  const { water } = await geometry(page);
  const p = water(.5, .5);
  await page.mouse.click(p.x, p.y);
  await expect.poll(() => state(page), { timeout: 5000 }).toBe("show");
  await expect(caught(page)).toHaveCount(1, { timeout: 6000 });
  await expect.poll(() => state(page)).toBe("fish");
});

test("tapping the boat toots the horn instead of casting", async ({ page }) => {
  await play(page);
  const { B } = await geometry(page);
  await page.mouse.click(B.x - 8 * B.k, B.y - 88 * B.k);   // the captain's hat, out of reach of a floating duck
  await page.waitForTimeout(300);
  expect(await state(page)).toBe("fish");
});

test("five fish fill the bucket, and the boat sails on to the next place", async ({ page }) => {
  test.setTimeout(120_000);
  await play(page);
  for (let i = 0; i < 5; i++) await catchOne(page, .2 + i * .15, .3 + (i % 3) * .25);
  await expect.poll(() => state(page)).toBe("party");
  await expect(page.locator("#caption")).toHaveText("Your bucket is full! Let's sail to the big blue sea!");
  await expect.poll(() => state(page), { timeout: 6000 }).toBe("sail");
  await expect.poll(() => state(page), { timeout: 8000 }).toBe("fish");
  await expect(page.locator("body")).toHaveAttribute("data-place", "sea");
  await expect(caught(page)).toHaveCount(0);
  await expect(page.locator("#caption")).toHaveText("Welcome to the big blue sea!");

  // the boat is still there after a reload, and the book remembers all five
  await page.reload();
  await expect(page.locator("body")).toHaveAttribute("data-place", "sea");
  await page.getByRole("button", { name: "Fish book" }).click();
  const stickers = page.locator(".sticker:not(.no)");
  const total = await stickers.evaluateAll(els => els.reduce((n, b) => n + +b.querySelector(".n").textContent.slice(1), 0));
  expect(total).toBe(5);
});

test("the fish book shows what you've caught and hides the rest", async ({ page }) => {
  await play(page);
  await catchOne(page);
  const kind = await caught(page).first().getAttribute("data-kind");
  await page.getByRole("button", { name: "Fish book" }).click();
  const dialog = page.getByRole("dialog", { name: "Fish book" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".sticker")).toHaveCount(PLACES.length * 4);
  await expect(dialog.locator(".sticker:not(.no)")).toHaveCount(1);
  await expect(dialog.locator(`.sticker[data-kind="${kind}"]`)).toHaveAttribute("aria-label", new RegExp(`${CREATURES[kind].name}, caught 1`, "i"));
  await expect(dialog.getByText(`1 of ${PLACES.length * 4} found`)).toBeVisible();
  await dialog.locator(`.sticker[data-kind="${kind}"]`).click();
  await expect(page.locator("#caption")).toHaveText(CREATURES[kind].say);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("sound can be turned off, and stays off", async ({ page }) => {
  const mute = page.locator("#mute");
  await expect(mute).toHaveAttribute("aria-pressed", "false");
  await mute.click();
  await expect(mute).toHaveAttribute("aria-pressed", "true");
  await expect(mute).toHaveAttribute("aria-label", "Sound off");
  await page.reload();
  await expect(page.locator("#mute")).toHaveAttribute("aria-pressed", "true");
});

test("Enter on the sea casts for a fish", async ({ page }) => {
  await play(page);
  await page.locator("#sea").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => state(page), { timeout: 5000 }).toBe("show");
});

test("nothing spills off the side of the screen", async ({ page }) => {
  await play(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  const hud = await page.locator(".hud").boundingBox();
  const right = await page.locator(".btns").boundingBox();
  expect(right.x + right.width).toBeLessThanOrEqual(hud.width);
  const bucket = await page.locator(".bucket").boundingBox();
  expect(bucket.x + bucket.width).toBeLessThan(right.x);
});

test.describe("at Halloween", () => {
  // Starts the game at a given stop on the journey, as if the boat had sailed there before.
  async function at(page, place, halloween = 1) {
    await page.evaluate(place => {
      const saved = JSON.parse(localStorage.getItem("funny-fish")) || {};
      localStorage.setItem("funny-fish", JSON.stringify({ ...saved, place }));
    }, place);
    await page.goto(`/?halloween=${halloween}&christmas=0`);
  }

  test("the title says Happy Halloween, and so does the game", async ({ page }) => {
    await page.goto("/?halloween=1");
    await expect(page.locator(".title .tag")).toHaveText("Happy Halloween!");
    await expect(page.locator(".title .tag")).toBeVisible();
    await play(page);
    await expect(page.locator("#caption")).toHaveText("Happy Halloween! Let's go fishing! Tap the water.");
  });

  test("the night sea sails on to the spooky sea, where the Halloween creatures live", async ({ page }) => {
    test.setTimeout(120_000);
    await at(page, PLACES.length - 1);
    await play(page);
    for (let i = 0; i < 5; i++) await catchOne(page, .2 + i * .15, .3 + (i % 3) * .25);
    await expect(page.locator("#caption")).toHaveText("Your bucket is full! Let's sail to the spooky sea!");
    await expect.poll(() => state(page), { timeout: 14000 }).toBe("fish");
    await expect(page.locator("body")).toHaveAttribute("data-place", "spooky");
    await catchOne(page);
    expect(SPOOKY.creatures).toContain(await caught(page).first().getAttribute("data-kind"));

    // after October the boat is back at the pond, and the spooky page stays in the fish book
    await at(page, PLACES.length, 0);
    await expect(page.locator("body")).toHaveAttribute("data-place", "pond");
    await expect(page.locator(".title .tag")).toBeHidden();
    await page.getByRole("button", { name: "Fish book" }).click();
    await expect(page.getByRole("heading", { name: "The spooky sea" })).toBeVisible();
  });

  test("picking Halloween on the title screen turns it on on any day, and is remembered", async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 4, 12, 10, 0));   // May
    await page.goto("/");
    const pick = page.getByRole("radio", { name: "Halloween" });
    await expect(page.getByRole("radio", { name: "Auto" })).toBeChecked();
    await expect(page.locator(".title .tag")).toBeHidden();

    await pick.click();
    await expect(pick).toBeChecked();
    await expect(page.getByRole("radio", { name: "Auto" })).not.toBeChecked();
    await expect(page.locator(".title .tag")).toBeVisible();
    await expect.poll(() => state(page)).toBe("title");   // picking isn't a tap to start
    await page.reload();
    await expect(page.getByRole("radio", { name: "Halloween" })).toBeChecked();
    await play(page);
    await expect(page.locator("#caption")).toHaveText("Happy Halloween! Let's go fishing! Tap the water.");
  });

  test("picking Everyday at the spooky sea takes the boat back to the pond", async ({ page }) => {
    await at(page, PLACES.length);
    await expect(page.locator("body")).toHaveAttribute("data-place", "spooky");
    await page.goto("/");   // no address override, so the chooser decides
    await page.clock.setFixedTime(new Date(2026, 9, 20, 10, 0));
    await page.reload();
    await page.getByRole("radio", { name: "Everyday" }).click();
    await expect(page.locator("body")).toHaveAttribute("data-place", "pond");
    await expect(page.locator("body")).not.toHaveAttribute("data-halloween");
    await play(page);
    await expect(page.locator("#caption")).toHaveText("Let's go fishing! Tap the water.");
  });

  test("the fish book leaves out the spooky sea after October until something from it is caught", async ({ page }) => {
    await page.goto("/?halloween=0&christmas=0");
    await page.getByRole("button", { name: "Fish book" }).click();
    await expect(page.locator(".sticker")).toHaveCount(PLACES.length * 4);
    await expect(page.getByRole("heading", { name: "The spooky sea" })).toHaveCount(0);
  });
});

test.describe("at Christmas", () => {
  async function at(page, place, christmas = 1) {
    await page.evaluate(place => {
      const saved = JSON.parse(localStorage.getItem("funny-fish")) || {};
      localStorage.setItem("funny-fish", JSON.stringify({ ...saved, place }));
    }, place);
    await page.goto(`/?christmas=${christmas}&halloween=0`);
  }

  test("the title says Merry Christmas, and so does the game", async ({ page }) => {
    await page.goto("/?christmas=1");
    await expect(page.locator(".title .tag-xmas")).toHaveText("Merry Christmas!");
    await expect(page.locator(".title .tag-xmas")).toBeVisible();
    await expect(page.locator(".title .tag")).toBeHidden();
    await play(page);
    await expect(page.locator("#caption")).toHaveText("Merry Christmas! Let's go fishing! Tap the water.");
  });

  test("the night sea sails on to the Christmas sea, where the Christmas creatures live", async ({ page }) => {
    test.setTimeout(120_000);
    await at(page, PLACES.length - 1);
    await play(page);
    for (let i = 0; i < 5; i++) await catchOne(page, .2 + i * .15, .3 + (i % 3) * .25);
    await expect(page.locator("#caption")).toHaveText("Your bucket is full! Let's sail to the Christmas sea!");
    await expect.poll(() => state(page), { timeout: 14000 }).toBe("fish");
    await expect(page.locator("body")).toHaveAttribute("data-place", "xmas");
    await catchOne(page);
    expect(MERRY.creatures).toContain(await caught(page).first().getAttribute("data-kind"));

    // after Christmas the boat is back at the pond, and the Christmas page stays in the fish book
    await at(page, PLACES.length, 0);
    await expect(page.locator("body")).toHaveAttribute("data-place", "pond");
    await page.getByRole("button", { name: "Fish book" }).click();
    await expect(page.getByRole("heading", { name: "The Christmas sea" })).toBeVisible();
  });

  test("the theme chooser picks one theme at a time, is remembered, and Auto goes back to the date", async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 9, 20, 10, 0));   // October: Halloween by the date
    await page.goto("/");
    const radio = name => page.getByRole("radio", { name });
    await expect(radio("Auto")).toBeChecked();
    await expect(page.locator(".title .tag")).toBeVisible();

    await radio("Christmas").click();
    await expect(radio("Christmas")).toBeChecked();
    await expect(radio("Auto")).not.toBeChecked();
    await expect(page.locator(".title .tag-xmas")).toBeVisible();
    await expect(page.locator(".title .tag")).toBeHidden();
    await expect.poll(() => state(page)).toBe("title");   // picking isn't a tap to start
    await page.reload();
    await expect(radio("Christmas")).toBeChecked();

    // the arrow keys move along the chooser
    await radio("Christmas").focus();
    await page.keyboard.press("ArrowLeft");
    await expect(radio("Halloween")).toBeChecked();
    await page.keyboard.press("ArrowLeft");
    await expect(radio("Everyday")).toBeChecked();
    await expect(page.locator(".title .tag")).toBeHidden();
    await expect(page.locator(".title .tag-xmas")).toBeHidden();
    await expect.poll(() => state(page)).toBe("title");

    await radio("Auto").click();
    await expect(page.locator(".title .tag")).toBeVisible();
    await play(page);
    await expect(page.locator("#caption")).toHaveText("Happy Halloween! Let's go fishing! Tap the water.");
  });

  test("it comes by itself in December", async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 12, 10, 0));
    await page.goto("/");
    await expect(page.getByRole("radio", { name: "Auto" })).toBeChecked();
    await expect(page.locator("body")).toHaveAttribute("data-christmas", "");
    await expect(page.locator(".title .tag-xmas")).toBeVisible();
  });
});

// The Toy Box button sits in the top-left corner with nothing on top of it.
async function toyboxInCorner(page) {
  const link = page.locator("#toybox");
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", "https://toybox-games.vercel.app");
  const box = await link.boundingBox();
  expect(box.x).toBeLessThan(40);
  expect(box.y).toBeLessThan(40);
  const onTop = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("#toybox"),
    [box.x + box.width / 2, box.y + box.height / 2]);
  expect(onTop).toBe(true);
}

test("the Toy Box button is in the top-left corner on the title and while playing", async ({ page }) => {
  await toyboxInCorner(page);
  await play(page);
  await toyboxInCorner(page);
});

test("while playing, the theme button switches theme without leaving the game", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 6, 20, 10, 0));   // July: everyday by the date
  await page.goto("/?");
  const btn = page.locator("#theme-btn"), pop = page.locator("#theme-pop");
  const merry = () => page.evaluate(() => "christmas" in document.body.dataset);
  await expect(btn).toBeHidden();   // the title screen has the chooser itself
  await page.locator("#title-screen").click();
  await expect(page.locator("#title-screen")).toBeHidden();
  await expect(btn).toBeVisible();
  await btn.click();
  await expect(pop).toBeVisible();
  await expect(btn).toHaveAttribute("aria-expanded", "true");
  const box = await pop.boundingBox(), pickBox = await page.locator("#theme-pick").boundingBox();
  expect(pickBox.y).toBeGreaterThan(box.y);   // the chooser shows in the pop-up
  expect(pickBox.y + pickBox.height).toBeLessThan(box.y + box.height);
  await pop.getByRole("radio", { name: "Christmas" }).click();
  await expect(pop).toBeHidden();
  expect(await page.evaluate(() => document.querySelector("#theme-btn svg").outerHTML ===
    document.querySelector('#theme-pick [data-theme="christmas"] svg').outerHTML)).toBe(true);   // the button shows the look that's on
  expect(await merry()).toBe(true);
  await expect(page.locator("#title-screen")).toBeHidden();   // still playing
  // a tap elsewhere or Esc closes it without picking
  await btn.click();
  await page.keyboard.press("Escape");
  await expect(pop).toBeHidden();
  await btn.click();
  await expect(pop).toBeVisible();
  await page.mouse.click(20, (page.viewportSize().height) / 2);
  await expect(pop).toBeHidden();
  expect(await merry()).toBe(true);
  // and it's remembered
  await page.reload();
  await expect(page.getByRole("radio", { name: "Christmas" })).toBeChecked();
});
