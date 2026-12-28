import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { listFor, record } from "./record.mts";

const NOW = new Date("2026-12-28T22:00:00+09:00");
const VOICE = Buffer.from("RIFF example");
const HASH = createHash("sha256").update(VOICE).digest("hex");
const call = (id: string, at: string, more: object = {}) => ({
  callId: id,
  direction: "outbound",
  duration: 300,
  recording: true,
  recordingUrl: `/recordings/${id}`,
  dateCreated: `2026-12-28T${at}:00+09:00`,
  dateUpdated: `2026-12-28T${at}:00+09:00`,
  ...more,
});

/** 전화 회사와 친구들의 서버인 척해요. 숫자를 정해 두지 않은 통화는 아직 되짚지 않은 거예요. */
async function setUp(t: TestContext) {
  const here = await mkdtemp(join(tmpdir(), "log-"));
  t.after(() => rm(here, { recursive: true }));
  const world = { calls: [] as object[], numbers: {} as Record<string, object>, asked: [] as URL[] };
  t.mock.method(globalThis, "fetch", async (address: string, init: RequestInit = {}) => {
    const url = new URL(address);
    world.asked.push(url);
    const key = (init.headers as Record<string, string> | undefined)?.authorization;
    if (url.hostname === "files.example") {
      assert.equal(key, undefined);
      return new Response(VOICE);
    }
    if (url.pathname.startsWith("/numbers/")) {
      const numbers = world.numbers[url.pathname.slice("/numbers/".length)];
      return numbers ? Response.json(numbers) : new Response("{}", { status: 404 });
    }
    assert.equal(key, "Bearer example");
    if (url.pathname.includes("/recordings/")) {
      return new Response(null, { status: 302, headers: { location: "https://files.example/x" } });
    }
    return Response.json({ data: world.calls, meta: { total: world.calls.length } });
  });
  const run = (now = NOW) =>
    record({
      apiKey: "example",
      accountId: "AC1",
      number: "01012345678",
      here,
      vault: `${here}/vault`,
      now,
    });
  const entry = async (name: string) =>
    JSON.parse(await readFile(`${here}/calls/${name}.json`, "utf8"));
  return { here, world, run, entry };
}

test("받은 통화를 오래된 것부터 번호를 붙여 남기고, 녹음은 통째로 보관해요", async (t) => {
  const { here, world, run, entry } = await setUp(t);
  const level = { value: 2.4567, give: 0.8765 };
  world.calls = [
    call("CA2", "20:20", { direction: "inbound", recording: false, recordingUrl: null }),
    call("CA0", "19:00", { duration: 0 }),
    call("CA1", "19:40"),
  ];
  world.numbers = {
    CA1: { friend: "Emma", words: 210, level },
    CA2: { friend: "Victor", words: 0, level: null },
  };
  assert.deepEqual(await run(), ["calls/0001.json", "calls/0002.json"]);
  assert.deepEqual(await entry("0001"), {
    number: 1,
    date: "2026-12-28",
    friend: "Emma",
    calledBy: "friend",
    seconds: 300,
    words: 210,
    level: { value: 2.46, give: 0.88 },
    voice: HASH,
    callId: "CA1",
  });
  const { voice, calledBy, words } = await entry("0002");
  assert.deepEqual([voice, calledBy, words], [null, "me", 0]);
  assert.deepEqual(await readdir(`${here}/vault`), ["0001.wav"]);
  assert.deepEqual(await readFile(`${here}/vault/0001.wav`), VOICE);
  assert.equal(world.asked[0]?.searchParams.get("number"), "01012345678");
  assert.deepEqual(
    (await listFor(here)).map(({ isOpen }) => isOpen),
    [false, false],
  );
});

test("이미 남긴 통화는 건드리지 않고 다음 번호부터 이어 가요", async (t) => {
  const { world, run, entry } = await setUp(t);
  const numbers = { friend: "Emma", words: 10, level: null };
  world.calls = [call("CA1", "19:40")];
  world.numbers = { CA1: numbers, CA2: numbers };
  await run();
  world.numbers.CA1 = { ...numbers, words: 9999 };
  world.calls = [call("CA2", "20:20"), call("CA1", "19:40")];
  assert.deepEqual(await run(), ["calls/0002.json"]);
  assert.equal((await entry("0001")).words, 10);
  assert.deepEqual(await run(), []);
});

test("녹음이나 숫자가 아직 없으면 기다리고, 오래 지나면 없다고 남겨요", async (t) => {
  const { world, run, entry } = await setUp(t);
  world.calls = [call("CA1", "19:40", { recordingUrl: null }), call("CA2", "20:20")];
  world.numbers = {
    CA1: { friend: "Emma", words: 10, level: null },
    CA2: { friend: "Victor", words: 20, level: null },
  };
  assert.deepEqual(await run(), []);
  assert.deepEqual(await run(new Date("2026-12-29T02:00:00+09:00")), [
    "calls/0001.json",
    "calls/0002.json",
  ]);
  assert.deepEqual([(await entry("0001")).voice, (await entry("0002")).voice], [null, HASH]);

  world.calls.push(call("CA3", "23:50"));
  assert.deepEqual(await run(new Date("2026-12-29T00:10:00+09:00")), []);
  assert.deepEqual(await run(new Date("2026-12-29T06:00:00+09:00")), ["calls/0003.json"]);
  const { friend, words } = await entry("0003");
  assert.deepEqual([friend, words], [null, null]);
});

test("전화 회사가 답하지 않으면 아무것도 남기지 않아요", async (t) => {
  const { here, run } = await setUp(t);
  t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 503 }));
  await assert.rejects(run(), /503/);
  assert.deepEqual(await readdir(`${here}/calls`), []);
});
