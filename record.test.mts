import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { record } from "./record.mts";

const [OWNER, OTHER] = ["01012345678", "01011112222"];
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
  const world = { calls: {} as Record<string, object[]>, numbers: {} as Record<string, object> };
  t.mock.method(globalThis, "fetch", async (address: string, init: RequestInit = {}) => {
    const url = new URL(address);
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
    const data = world.calls[url.searchParams.get("number") ?? ""] ?? [];
    return Response.json({ data, meta: { total: data.length } });
  });
  const run = (now = NOW) =>
    record({
      apiKey: "example",
      accountId: "AC1",
      people: [
        { name: "a", phone: OWNER },
        { name: "b", phone: OTHER },
      ],
      here,
      now,
    });
  const textOf = (name: string) => readFile(`${here}/${name}.json`, "utf8");
  const logOf = async (name: string) => JSON.parse(await textOf(name));
  return { here, world, run, textOf, logOf };
}

test("통화를 오래된 것부터 번호를 붙여 남기고, 녹음 원본을 통째로 내려받아요", async (t) => {
  const { here, world, run, logOf } = await setUp(t);
  world.calls[OWNER] = [
    call("CA2", "20:20", { direction: "inbound", recording: false, recordingUrl: null }),
    call("CA0", "19:00", { duration: 0 }),
    call("CA1", "19:40"),
  ];
  world.numbers = {
    CA1: { friend: "Emma", words: 210, level: { value: 2.4567, give: 0.8765 } },
    CA2: { friend: "Victor", words: 0, level: null },
  };
  assert.deepEqual(await run(), ["a.json", "b.json"]);
  const { calls, fields } = await logOf("a");
  assert.deepEqual(calls[0], {
    number: 1,
    date: "2026-12-28",
    recordedAt: "2026-12-28T22:00:00+09:00",
    friend: "Emma",
    calledBy: "friend",
    seconds: 300,
    words: 210,
    wordsPerMinute: 42,
    level: { value: 2.46, give: 0.88, grades: "IL~IM" },
    voice: HASH,
    callId: "CA1",
  });
  assert.deepEqual(
    [calls[1].number, calls[1].calledBy, calls[1].words, calls[1].voice, calls.length],
    [2, "me", 0, null, 2],
  );
  assert.deepEqual(Object.keys(fields), Object.keys(calls[0]));
  assert.deepEqual(await readdir(`${here}/originals`), ["a-0001.wav"]);
  assert.deepEqual(await readFile(`${here}/originals/a-0001.wav`), VOICE);
});

test("사람마다 파일을 따로 두고, 누구인지는 적지 않아요", async (t) => {
  const { world, run, textOf, logOf } = await setUp(t);
  world.calls = { [OWNER]: [call("CA1", "19:40")], [OTHER]: [call("CA2", "20:20")] };
  const numbers = { friend: "Emma", words: 10, level: null };
  world.numbers = { CA1: numbers, CA2: numbers };
  await run();
  const callIdsOf = async (name: string) =>
    (await logOf(name)).calls.map(({ callId }: { callId: string }) => callId);
  assert.deepEqual([await callIdsOf("a"), await callIdsOf("b")], [["CA1"], ["CA2"]]);
  assert.doesNotMatch((await textOf("a")) + (await textOf("b")), new RegExp(`${OWNER}|${OTHER}`));
});

test("이미 남긴 통화는 다시 쓰지 않고, 새 통화만 한 줄 더해요", async (t) => {
  const { here, world, run, textOf, logOf } = await setUp(t);
  const numbers = { friend: "Emma", words: 10, level: null };
  assert.deepEqual(await run(), ["a.json", "b.json"]);
  assert.deepEqual((await logOf("a")).calls, []);
  world.calls[OWNER] = [call("CA1", "19:40")];
  world.numbers = { CA1: numbers, CA2: numbers };
  assert.deepEqual(await run(), ["a.json"]);
  const before = await textOf("a");

  world.numbers.CA1 = { ...numbers, words: 9999 };
  world.calls[OWNER] = [call("CA2", "20:20"), call("CA1", "19:40")];
  assert.deepEqual(await run(), ["a.json"]);
  const [linesBefore, linesAfter] = [before.split("\n"), (await textOf("a")).split("\n")];
  assert.equal(linesAfter.length, linesBefore.length + 1);
  assert.equal((await logOf("a")).calls[0].words, 10);
  assert.deepEqual(await readdir(`${here}/bitcoin`), ["a-0001.json", "a-0002.json"]);
  const row = await readFile(`${here}/bitcoin/a-0001.json`, "utf8");
  assert.deepEqual(JSON.parse(row), (await logOf("a")).calls[0]);
  assert.deepEqual(await run(), []);
});

test("녹음이나 숫자가 아직 없으면 기다리고, 오래 지나면 없다고 남겨요", async (t) => {
  const { world, run, logOf } = await setUp(t);
  world.calls[OWNER] = [call("CA1", "19:40", { recordingUrl: null }), call("CA2", "20:20")];
  world.numbers = {
    CA1: { friend: "Emma", words: 10, level: null },
    CA2: { friend: "Victor", words: 20, level: null },
  };
  await run();
  assert.deepEqual((await logOf("a")).calls, []);
  await run(new Date("2026-12-29T02:00:00+09:00"));
  const voices = (await logOf("a")).calls.map(({ voice }: { voice: string | null }) => voice);
  assert.deepEqual(voices, [null, HASH]);

  world.calls[OWNER].push(call("CA3", "23:50"));
  assert.deepEqual(await run(new Date("2026-12-29T00:10:00+09:00")), []);
  assert.deepEqual(await run(new Date("2026-12-29T06:00:00+09:00")), ["a.json"]);
  const { friend, words, wordsPerMinute } = (await logOf("a")).calls[2];
  assert.deepEqual([friend, words, wordsPerMinute], [null, null, null]);
});

test("열어 둔 녹음은 지문이 기록과 같을 때만 주소를 실어요", async (t) => {
  const { here, world, run, logOf } = await setUp(t);
  world.calls[OWNER] = [call("CA1", "19:40"), call("CA2", "20:20")];
  const numbers = { friend: "Emma", words: 10, level: null };
  world.numbers = { CA1: numbers, CA2: numbers };
  await run();
  assert.deepEqual((await logOf("a")).openVoices, []);
  await mkdir(`${here}/voices`);
  await writeFile(`${here}/voices/a-0001.wav`, "바꿔 넣은 녹음");
  await writeFile(`${here}/voices/a-0002.wav`, VOICE);
  assert.deepEqual(await run(), ["a.json"]);
  assert.deepEqual((await logOf("a")).openVoices, [
    "https://genie49.github.io/english-log/voices/a-0002.wav",
  ]);
});

test("전화 회사가 답하지 않으면 아무것도 남기지 않아요", async (t) => {
  const { here, run } = await setUp(t);
  t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 503 }));
  await assert.rejects(run(), /503/);
  assert.deepEqual(await readdir(here), []);
});
