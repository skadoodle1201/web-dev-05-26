/* ==========================================================================
   Two browser session end to end check.

   Launches the real built app on a throwaway port, opens it in two fully
   separate Chrome contexts (own storage, own socket, own seat) and walks the
   whole flow a pair of friends would: mode screen -> invite link -> lobby ->
   teams -> ready -> live match -> refresh -> result. A third context proves
   single player is still untouched.

   Run with: npm run test:browser
   ========================================================================== */

const fs = require("fs");
const net = require("net");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");
const puppeteer = require("puppeteer-core");

const ROOT = path.join(__dirname, "..");

const CHROME_CANDIDATES = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium-browser",
];

/* ------------------------------------------------------------ helpers */

const assert = (condition, message) => {
  if (!condition) throw new Error(`FAIL: ${message}`);
};

const eq = (actual, expected, message) =>
  assert(
    actual === expected,
    `${message} (got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)})`,
  );

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const findChrome = () => CHROME_CANDIDATES.find((candidate) => fs.existsSync(candidate));

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on("error", reject);
    probe.listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

const get = (url) =>
  new Promise((resolve, reject) => {
    const request = http.get(url, (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    request.on("error", reject);
    request.setTimeout(4000, () => request.destroy(new Error("timeout")));
  });

const waitForServer = async (url, timeout = 25000) => {
  const deadline = Date.now() + timeout;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const status = await get(url);
      if (status === 200) return;
    } catch (error) {
      lastError = error;
    }
    await delay(200);
  }
  throw new Error(`FAIL: the server never came up (${lastError && lastError.message})`);
};

// NOTE: the app uppercases most headings through CSS, and `innerText`
// reports the *rendered* text, so every match here is case insensitive.
const waitForText = (page, needle, timeout = 20000) =>
  page.waitForFunction(
    (text) =>
      (document.body.innerText || "")
        .toLowerCase()
        .includes(String(text).toLowerCase()),
    { timeout },
    needle,
  );

const waitForSelector = (page, selector, timeout = 20000) =>
  page.waitForSelector(selector, { timeout });

const textOf = (page, selector) =>
  page.$eval(selector, (element) => element.textContent.trim());

const clickText = async (page, selector, needle) => {
  const handle = await page.evaluateHandle(
    (sel, txt) =>
      [...document.querySelectorAll(sel)].find((element) =>
        element.textContent.includes(txt),
      ),
    selector,
    needle,
  );

  const element = handle.asElement();
  if (!element) {
    await handle.dispose();
    throw new Error(`FAIL: no "${selector}" containing "${needle}"`);
  }

  await element.click();
  await handle.dispose();
};

const hud = async (page) => ({
  you: await textOf(page, ".hud-side-you .hud-name"),
  them: await textOf(page, ".hud-side-them .hud-name"),
  yourHp: await textOf(page, ".hud-side-you .hud-hp-num"),
  themHp: await textOf(page, ".hud-side-them .hud-hp-num"),
  round: await textOf(page, ".hud-round"),
  status: await textOf(page, ".hud-status"),
});

const statusIs = (page, expected) =>
  page.evaluate(
    (want) => {
      const node = document.querySelector(".hud-status");
      return Boolean(node) && node.textContent.trim() === want;
    },
    expected,
  );

// Both clients get the same frame at slightly different moments, so every
// shared-state assertion waits on its own page instead of hoping the other
// one already caught up.
const waitHp = (page, side, value) =>
  page.waitForFunction(
    (target, want) => {
      const node = document.querySelector(`.hud-side-${target} .hud-hp-num`);
      return Boolean(node) && node.textContent.trim() === String(want);
    },
    { timeout: 20000 },
    side,
    value,
  );

const waitRound = (page, value) =>
  page.waitForFunction(
    (want) => {
      const node = document.querySelector(".hud-round");
      return Boolean(node) && node.textContent.trim() === String(want);
    },
    { timeout: 20000 },
    value,
  );

const canAct = (page) =>
  page.evaluate(
    () =>
      Boolean(document.querySelector(".battle-result")) ||
      [...document.querySelectorAll(".move-slot")].some(
        (button) => !button.disabled,
      ),
  );

const waitTurnHandover = (actor, other) =>
  Promise.all([
    // The player who just moved is locked out...
    actor.waitForFunction(
      () =>
        Boolean(document.querySelector(".battle-result")) ||
        [...document.querySelectorAll(".move-slot")].every(
          (button) => button.disabled,
        ),
      { timeout: 20000 },
    ),
    // ...and the opponent is unlocked.
    other.waitForFunction(
      () =>
        Boolean(document.querySelector(".battle-result")) ||
        [...document.querySelectorAll(".move-slot")].some(
          (button) => !button.disabled,
        ),
      { timeout: 20000 },
    ),
  ]);

// Wait until `page` can either act or the match is already decided.
const waitUntilReadyToAct = (page) =>
  page.waitForFunction(
    () =>
      Boolean(document.querySelector(".battle-result")) ||
      [...document.querySelectorAll(".move-slot")].some(
        (button) => !button.disabled,
      ),
    { timeout: 20000 },
  );

// "Random 3" then lock the team in - the same two clicks a player makes.
const buildTeam = async (page, continueLabel) => {
  await clickText(page, ".lobby-team-cta, .builder-actions ~ *", "Set up your team");
  await waitForSelector(page, ".builder");
  await clickText(page, ".builder-actions button", "Random 3");
  await page.waitForFunction(
    () => document.querySelectorAll(".team-slot-filled").length === 3,
    { timeout: 30000 },
  );
  await clickText(page, ".builder-foot button", continueLabel);
};

/* --------------------------------------------------------------- run */

const run = async () => {
  const chrome = findChrome();
  if (!chrome) throw new Error("FAIL: no Chrome or Edge installation found");

  if (!fs.existsSync(path.join(ROOT, "dist", "index.html"))) {
    throw new Error("FAIL: dist/ is missing - run `npm run build` first");
  }

  const port = await freePort();
  const server = spawn(process.execPath, ["index.js"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let serverLog = "";
  server.stdout.on("data", (chunk) => {
    serverLog += chunk;
  });
  server.stderr.on("data", (chunk) => {
    serverLog += chunk;
  });

  const base = `http://127.0.0.1:${port}`;
  let browser = null;

  try {
    await waitForServer(`${base}/`);

    browser = await puppeteer.launch({
      executablePath: chrome,
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-gpu",
        "--hide-scrollbars",
        "--window-size=1500,950",
        "--force-device-scale-factor=1",
      ],
    });

    const makeSession = async (label) => {
      const context = browser.createBrowserContext
        ? await browser.createBrowserContext()
        : await browser.createIncognitoBrowserContext();
      const page = await context.newPage();
      await page.setViewport({ width: 1500, height: 950 });

      const problems = [];
      page.on("pageerror", (error) => problems.push(`${label}: ${error.message}`));
      page.on("requestfailed", (request) => {
        const failure = request.failure();
        // Aborting a navigation during a reload is expected.
        if (failure && failure.errorText !== "net::ERR_ABORTED") {
          problems.push(`${label}: request failed ${request.url()}`);
        }
      });

      return { context, page, problems };
    };

    const alice = await makeSession("alice");
    const bob = await makeSession("bob");
    const solo = await makeSession("solo");

    /* ---------------------------------------------------- create room */

    await alice.page.goto(base, { waitUntil: "domcontentloaded" });
    await waitForSelector(alice.page, ".mode-select");
    await waitForText(alice.page, "Choose your battle");
    await clickText(alice.page, ".mode-card", "Play with friends");
    await waitForSelector(alice.page, "#mp-name");
    await alice.page.type("#mp-name", "Alice");
    await clickText(alice.page, ".lobby-actions button", "Create room");
    await waitForSelector(alice.page, ".invite-url");

    const invite = await textOf(alice.page, ".invite-url");
    assert(invite.includes("?room="), `invite link looks wrong: ${invite}`);
    const roomId = decodeURIComponent(invite.split("room=")[1]);
    eq(roomId.length, 6, "room code length");
    await waitForText(alice.page, `Room ${roomId}`);

    /* ------------------------------------------------------- join link */

    await bob.page.goto(invite, { waitUntil: "domcontentloaded" });
    await waitForSelector(bob.page, "#mp-name");
    eq(
      await bob.page.$eval(".field-code", (element) => element.value),
      roomId,
      "the invite link must prefill the room code",
    );
    await bob.page.type("#mp-name", "Bob");
    await clickText(bob.page, ".lobby-actions button", "Join");
    await waitForSelector(bob.page, ".invite-url");

    await waitForText(alice.page, "Both players in");
    await waitForText(alice.page, "Bob");
    await waitForText(bob.page, "Alice");

    /* ------------------------------------------------------ both teams */

    await clickText(alice.page, ".lobby-team-cta", "Set up your team");
    await waitForSelector(alice.page, ".builder");
    await clickText(alice.page, ".builder-actions button", "Random 3");
    await alice.page.waitForFunction(
      () => document.querySelectorAll(".team-slot-filled").length === 3,
      { timeout: 30000 },
    );
    await clickText(alice.page, ".builder-foot button", "Lock in team");
    await waitForSelector(alice.page, ".invite");

    await clickText(bob.page, ".lobby-team-cta", "Set up your team");
    await waitForSelector(bob.page, ".builder");
    await clickText(bob.page, ".builder-actions button", "Random 3");
    await bob.page.waitForFunction(
      () => document.querySelectorAll(".team-slot-filled").length === 3,
      { timeout: 30000 },
    );
    await clickText(bob.page, ".builder-foot button", "Lock in team");
    await waitForSelector(bob.page, ".invite");

    /* ------------------------------------------------------- ready up */

    const readyEnabled = (page) =>
      page.waitForFunction(
        () => {
          const button = document.querySelector(".lobby-ready");
          return Boolean(button) && !button.disabled;
        },
        { timeout: 20000 },
      );

    await readyEnabled(alice.page);
    await readyEnabled(bob.page);

    // Staggered: the first ready must not start anything on its own.
    await alice.page.click(".lobby-ready");
    await waitForText(alice.page, "Ready - click to cancel");
    await delay(400);
    assert(
      !(await alice.page.$(".arena-layout")),
      "the match must not start while only one player is ready",
    );

    await bob.page.click(".lobby-ready");

    await waitForSelector(alice.page, ".arena-layout", 30000);
    await waitForSelector(bob.page, ".arena-layout", 30000);

    /* ----------------------------------------------- shared fight state */

    let aliceHud = await hud(alice.page);
    let bobHud = await hud(bob.page);
    eq(aliceHud.you, bobHud.them, "Alice's lead must be Bob's opponent");
    eq(aliceHud.them, bobHud.you, "Bob's lead must be Alice's opponent");
    eq(aliceHud.yourHp, "100", "Alice starts at full HP");
    eq(bobHud.yourHp, "100", "Bob starts at full HP");
    eq(aliceHud.round, bobHud.round, "both sides agree on the round");

    // Alice moves first; Bob's command panel must be locked while he waits.
    await waitUntilReadyToAct(alice.page);
    assert(
      await bob.page.evaluate(() =>
        [...document.querySelectorAll(".move-slot")].every(
          (button) => button.disabled,
        ),
      ),
      "Bob must not be able to act on Alice's turn",
    );
    eq(await statusIs(bob.page, "wait…"), true, "Bob sees he is waiting");

    await clickText(alice.page, ".move-slot", "slot 0");
    await waitTurnHandover(alice.page, bob.page);
    await Promise.all([
      waitHp(alice.page, "them", 90),
      waitHp(bob.page, "you", 90),
    ]);
    aliceHud = await hud(alice.page);
    bobHud = await hud(bob.page);
    eq(aliceHud.themHp, "90", "Alice sees the damage she dealt");
    eq(bobHud.yourHp, "90", "Bob sees the damage he took");
    eq(await statusIs(alice.page, "wait…"), true, "Alice handed the turn over");
    eq(await statusIs(bob.page, "fight!"), true, "it is Bob's turn now");

    // Bob answers and the tables turn.
    await waitUntilReadyToAct(bob.page);
    await clickText(bob.page, ".move-slot", "slot 0");
    await waitTurnHandover(bob.page, alice.page);
    await Promise.all([
      waitHp(alice.page, "you", 90),
      waitHp(bob.page, "them", 90),
    ]);
    aliceHud = await hud(alice.page);
    bobHud = await hud(bob.page);
    eq(aliceHud.yourHp, "90", "Alice sees the damage she took");
    eq(bobHud.themHp, "90", "Bob sees the damage he dealt");
    eq(aliceHud.round, bobHud.round, "both sides still agree on the round");

    /* ------------------------------------------------------- refresh */

    const beforeReload = await hud(bob.page);
    await bob.page.reload({ waitUntil: "domcontentloaded" });
    await waitForSelector(bob.page, ".arena-layout", 30000);
    // The shell paints first, the projected state arrives a beat later.
    await waitHp(bob.page, "you", beforeReload.yourHp);
    await waitRound(bob.page, beforeReload.round);
    await bob.page.waitForFunction(
      (want) => {
        const node = document.querySelector(".hud-status");
        return Boolean(node) && node.textContent.trim() === want;
      },
      { timeout: 20000 },
      beforeReload.status,
    );
    const afterReload = await hud(bob.page);
    eq(afterReload.you, beforeReload.you, "refresh keeps the same lead");
    eq(afterReload.yourHp, beforeReload.yourHp, "refresh keeps the same HP");
    eq(afterReload.round, beforeReload.round, "refresh keeps the same round");
    eq(afterReload.status, beforeReload.status, "refresh keeps the turn");

    /* ------------------------------------------------ play to a result */

    for (let step = 0; step < 130; step += 1) {
      if (await alice.page.$(".battle-result")) break;

      // Wait until somebody's command panel unlocks. One of the two is always
      // able to act mid-match; both are able to act once it is over.
      const deadline = Date.now() + 20000;
      let aliceToAct = false;
      let bobToAct = false;
      while (Date.now() < deadline) {
        aliceToAct = await canAct(alice.page);
        bobToAct = await canAct(bob.page);
        if (aliceToAct || bobToAct) break;
        await delay(60);
      }
      assert(
        aliceToAct || bobToAct,
        "nobody was able to act within the timeout",
      );
      if (await alice.page.$(".battle-result")) break;

      assert(
        aliceToAct !== bobToAct,
        `exactly one player must be able to act (alice=${aliceToAct}, bob=${bobToAct})`,
      );

      const actor = aliceToAct ? alice.page : bob.page;
      const other = aliceToAct ? bob.page : alice.page;

      await clickText(actor, ".move-slot", "slot 0");
      await waitTurnHandover(actor, other);
    }

    await waitForSelector(alice.page, ".battle-result", 60000);
    await waitForSelector(bob.page, ".battle-result", 60000);

    const aliceResult = await textOf(alice.page, ".battle-result");
    const bobResult = await textOf(bob.page, ".battle-result");
    eq(aliceResult, "you win", "Alice struck first, so Alice wins");
    eq(bobResult, "you lose", "Bob sees the mirror image of that result");

    // Both players are done: leaving must not leave a stale room behind.
    await clickText(alice.page, ".command-exit-row button", "Leave match");
    await waitForSelector(alice.page, ".mode-select", 30000);

    /* ------------------------------------- duplicate tab takes the seat */

    // Opening the same room twice in one browser must not leave the first
    // tab frozen: it is told why it lost the seat and the lobby works again.
    await clickText(alice.page, ".mode-card", "Play with friends");
    await waitForSelector(alice.page, "#mp-name");
    await clickText(alice.page, ".lobby-actions button", "Create room");
    await waitForSelector(alice.page, ".invite-url");

    const seatToken = await alice.page.evaluate(() =>
      sessionStorage.getItem("mp.session"),
    );
    assert(seatToken, "the seated tab must hold a session token");
    const dupInvite = await textOf(alice.page, ".invite-url");

    const dup = await makeSession("duplicate");
    await dup.page.goto(base, { waitUntil: "domcontentloaded" });
    await dup.page.evaluate(
      (token) => sessionStorage.setItem("mp.session", token),
      seatToken,
    );
    await dup.page.goto(dupInvite, { waitUntil: "domcontentloaded" });
    await waitForSelector(dup.page, ".invite-url", 30000);

    await waitForText(alice.page, "already open in another tab", 20000);
    await waitForText(alice.page, "Play with friends", 20000);
    await alice.page.waitForFunction(
      () => {
        const button = [...document.querySelectorAll(".lobby-actions button")].find(
          (node) => node.textContent.includes("Create room"),
        );
        return Boolean(button) && !button.disabled;
      },
      { timeout: 20000 },
    );
    assert(
      !(await alice.page.$(".invite-url")),
      "the kicked tab must no longer show a room it does not own",
    );

    /* -------------------------------------------------- solo still works */

    await solo.page.goto(base, { waitUntil: "domcontentloaded" });
    await waitForSelector(solo.page, ".mode-select");
    await clickText(solo.page, ".mode-card", "Play solo");
    await waitForSelector(solo.page, ".builder");

    await clickText(solo.page, ".builder-actions button", "Random 3");
    await solo.page.waitForFunction(
      () => document.querySelectorAll(".team-slot-filled").length === 3,
      { timeout: 30000 },
    );
    await clickText(solo.page, ".builder-foot button", "Next: enemy team");
    await solo.page.waitForFunction(
      () => document.querySelectorAll(".team-grid-enemy").length === 1,
      { timeout: 20000 },
    );
    await clickText(solo.page, ".builder-actions button", "Random 3");
    await solo.page.waitForFunction(
      () => document.querySelectorAll(".team-slot-filled").length === 3,
      { timeout: 30000 },
    );
    await clickText(solo.page, ".builder-foot button", "Enter the arena");
    await waitForSelector(solo.page, ".arena-layout", 30000);

    await waitUntilReadyToAct(solo.page);
    await clickText(solo.page, ".move-slot", "slot 0");
    // Our hit lands on the CPU - slot 0 is always 10 damage.
    await waitHp(solo.page, "them", 90);
    // ...and the CPU still answers after its delay, exactly as before. It
    // picks one of its three moves at random, so any of them is a hit.
    await solo.page.waitForFunction(
      () => {
        const node = document.querySelector(".hud-side-you .hud-hp-num");
        return Boolean(node) && node.textContent.trim() !== "100";
      },
      { timeout: 20000 },
    );
    const soloYourHp = await textOf(solo.page, ".hud-side-you .hud-hp-num");
    assert(
      ["90", "87.25", "79"].includes(soloYourHp),
      `unexpected solo counter damage (got ${soloYourHp})`,
    );
    await solo.page.waitForFunction(
      () => {
        const node = document.querySelector(".hud-status");
        return Boolean(node) && node.textContent.trim() === "fight!";
      },
      { timeout: 20000 },
    );
    eq(
      await statusIs(solo.page, "fight!"),
      true,
      "solo hands the turn back after the CPU answers",
    );

    /* ------------------------------------------------------- hygiene */

    const problems = [
      ...alice.problems,
      ...bob.problems,
      ...solo.problems,
      ...dup.problems,
    ];
    assert(
      problems.length === 0,
      `the pages reported errors:\n  ${problems.join("\n  ")}`,
    );

    console.log("room       create -> invite link -> join -> both seats filled");
    console.log("lobby      teams locked in, staggered ready, match starts");
    console.log("battle     shared HP, turn order, refresh, win / lose");
    console.log("kick       duplicate tab takes the seat, first tab recovers");
    console.log("solo       unchanged local engine");
    console.log("ALL BROWSER CHECKS PASSED");
  } catch (error) {
    if (serverLog.trim()) {
      console.error("--- server output ---\n" + serverLog.trim());
    }
    throw error;
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {
        /* already gone */
      }
    }
    server.kill();
  }
};

run().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
