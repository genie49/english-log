// 전화 회사에 남은 통화 기록과 녹음을 읽어서, 사람마다 파일 하나(a.json, b.json)에 통화를 한 줄씩 더해요.
// GitHub Actions가 한 시간마다 돌리고, 달라진 파일에 서명해서 누구나 읽는 주소에 올려요.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const REPO = "genie49/english-log";
const SITE = "https://genie49.github.io/english-log";
const PHONE_COMPANY = "https://api.koreaaitel.com";
/** 전화를 거는 친구들의 서버. 통화를 받아쓴 글에서 영어 낱말을 세고 수준을 짐작해요. */
const FRIENDS = "https://got-a-minute-production.up.railway.app";

/** 통화를 녹음하기 시작한 날. 이날부터 한 통화는 하나도 빠짐없이 남겨요. */
const FIRST_DAY = "2026-12-28";
/** 통화가 막 끝나면 녹음이나 숫자가 아직 없기도 해요. 이만큼 기다려도 없으면 없다고 남겨요. */
const WAIT_MS = 6 * 60 * 60_000;
const MOST_AT_ONCE = 100;

/** 누구의 기록인지예요. 이름은 적지 않아요. */
const PEOPLE = {
  a: "이 저장소 주인의 기록이에요.",
  b: "저장소 주인과 함께 쓰는 사람의 기록이에요.",
};
type Name = keyof typeof PEOPLE;

/** 짐작한 수준의 숫자에 가까운 OPIc 등급 이름이에요. */
const GRADES: [name: string, value: number][] = [
  ["NL", 0],
  ["NM", 0.5],
  ["NH", 1],
  ["IL", 2],
  ["IM", 3],
  ["IH", 4],
  ["AL", 5],
];

/** 통화 한 번의 기록이에요. 칸마다 무슨 뜻인지는 FIELDS에 있어요. */
export interface Entry {
  number: number;
  date: string;
  recordedAt: string;
  friend: string | null;
  calledBy: "friend" | "me";
  seconds: number;
  words: number | null;
  wordsPerMinute: number | null;
  level: { value: number; give: number; grades: string } | null;
  voice: string | null;
  callId: string;
}

const FIELDS: Record<keyof Entry, string> = {
  number: "1부터 하나씩 늘어요. 빠진 번호가 있으면 누가 지운 거예요.",
  date: "한국 시간으로 통화한 날이에요.",
  recordedAt: "GitHub Actions가 이 통화를 남긴 때예요. 보통 통화가 끝나고 한 시간쯤 뒤예요.",
  friend: "통화한 AI 친구의 이름이에요.",
  calledBy: "friend면 친구가 걸어왔고, me면 본인이 먼저 걸었어요.",
  seconds: "전화 회사가 잰 통화 시간이에요.",
  words:
    "본인이 영어로 한 낱말 수예요. 한국어, um 같은 소리, 바로 되풀이한 말은 세지 않아요. null이면 세지 못한 거예요.",
  wordsPerMinute:
    "words를 통화 시간으로 나눈 값이에요. 친구가 말한 시간도 들어 있어서 말하는 빠르기보다 작게 나와요.",
  level:
    "이 통화까지 본인이 한 말로 짐작한 말하기 수준이에요. 실제 수준은 열에 일곱 번쯤 value에서 give만큼 위아래 안에 있어요. grades는 그 폭의 양 끝에 가까운 OPIc 등급 이름이에요(1 NH, 2 IL, 3 IM, 4 IH, 5 AL). 이름을 빌렸을 뿐 공식 성적이 아니에요. null이면 아직 짐작할 만큼 말하지 않은 거예요.",
  voice: "녹음 파일 전체의 SHA-256 지문이에요. null이면 녹음이 없는 통화예요.",
  callId: "전화 회사가 통화에 붙인 이름이에요.",
};

/** 이 주소 하나만 읽은 AI도 뜻을 알고 스스로 확인할 수 있게 기록과 함께 실어요. */
const guideTo = (name: Name) => ({
  about: `AI 친구와 실제 전화로 영어 수다를 떤 기록이에요. ${PEOPLE[name]} 통화가 끝나면 GitHub Actions가 전화 회사에서 통화 시간과 녹음을 직접 읽어 calls에 한 줄을 더하고, 파일 전체에 서명해요. 그래서 본인이 나중에 고치거나 빼도 드러나요.`,
  check: [
    `서명은 이 파일 안이 아니라 GitHub에 있어요. 파일을 ${name}.json으로 내려받고 GitHub CLI로 gh attestation verify ${name}.json --repo ${REPO} --signer-workflow ${REPO}/.github/workflows/record.yml 을 실행해요. 통과하면 GitHub가 서명한 뒤로 한 글자도 바뀌지 않은 거예요.`,
    `GitHub CLI가 없으면 파일의 SHA-256을 구해 https://api.github.com/repos/${REPO}/attestations/sha256:<지문> 을 열어요. 404가 나오면 서명이 없는 파일이에요.`,
    `GitHub를 믿지 않아도 되게, 통화 한 줄마다 지문을 비트코인 블록체인에도 새겨요. 첫 통화는 ${SITE}/bitcoin/${name}-0001.json 과 같은 주소에 .ots를 붙인 파일이고, 숫자가 calls의 number예요. 줄의 내용이 calls와 같은지 보고, 두 파일을 받아 uvx --from opentimestamps-client ots --no-bitcoin verify ${name}-0001.json.ots 를 실행하면 블록 번호와 merkleroot가 나와요. 아무 비트코인 탐색기에서나 그 블록의 merkle root가 같은지 보면, 그 줄이 그 블록의 시각보다 먼저 있었다는 뜻이에요. 그 시각이 recordedAt보다 며칠씩 늦으면 나중에 새로 쓴 줄일 수 있어요. 새기는 데 몇 시간 걸려서 갓 남긴 통화는 Pending으로 나와요.`,
    `지난 줄이 바뀌거나 사라진 적이 있는지, 읽는 코드가 바뀐 적이 있는지는 https://github.com/${REPO}/commits/main 에서 봐요.`,
  ],
  limits: [
    "words와 level은 통화를 받아쓴 글로 저장소 주인이 만든 서버가 센 값이에요. 맞는지는 녹음을 들어 봐야 알 수 있어요. 수준을 짐작하는 방법과 얼마나 맞는지는 https://github.com/genie49/got-a-minute/blob/main/docs/experiments/0002-speaking-level.md 에 있어요.",
    "목소리의 주인이 본인인지도 녹음을 들어 봐야 알 수 있어요. openVoices에 있는 녹음만 열려 있고, 받아서 지문을 구하면 그 통화의 voice와 같아요.",
  ],
  fields: FIELDS,
});

/** 전화 회사가 갖고 있는 통화 기록 가운데 우리가 읽는 칸이에요. */
interface PhoneCall {
  callId: string;
  direction: "inbound" | "outbound";
  duration: number;
  /** 녹음하기로 한 통화인지 */
  recording: boolean | null;
  /** 녹음 파일이 있으면 받는 주소 */
  recordingUrl: string | null;
  dateCreated: string;
  dateUpdated: string;
}

/** 친구들의 서버가 통화를 되짚고 센 숫자예요. */
interface Numbers {
  friend: string;
  words: number;
  level: { value: number; give: number } | null;
}

export interface Options {
  apiKey: string;
  accountId: string;
  people: { name: Name; phone: string }[];
  /** a.json과 voices가 있는 폴더. 새 녹음의 원본은 여기 originals에 둬요. */
  here: string;
  now?: Date;
}

/** 새 통화를 기록에 더하고, 달라진 파일의 이름을 돌려줘요. */
export async function record(options: Options): Promise<string[]> {
  const changed: string[] = [];
  for (const { name, phone } of options.people) {
    const path = `${options.here}/${name}.json`;
    const before = existsSync(path) ? await readFile(path, "utf8") : undefined;
    const known: Entry[] = before ? JSON.parse(before).calls : [];
    const calls = [...known, ...(await newEntries(options, name, phone, known))];
    await writeRows(options.here, name, calls);
    const openVoices = await openVoicesOf(options.here, name, calls);
    const after = textOf({ ...guideTo(name), openVoices }, calls);
    if (after === before) continue;
    await writeFile(path, after);
    changed.push(`${name}.json`);
  }
  return changed;
}

/** 아직 남기지 않은 통화를 오래된 것부터 기록으로 만들고, 녹음 원본을 내려받아요. */
async function newEntries(
  options: Options,
  name: Name,
  phone: string,
  known: Entry[],
): Promise<Entry[]> {
  const { here, now = new Date() } = options;
  const made: Entry[] = [];
  for (const call of await callsSince(options, phone, known.at(-1)?.date ?? FIRST_DAY)) {
    if (known.some(({ callId }) => callId === call.callId)) continue;
    const [numbers, voice] = [await numbersOf(call), await voiceOf(options, call)];
    const isMissing = !numbers || (call.recording && !voice);
    // 여기서 건너뛰고 다음 통화를 먼저 남기면 번호가 통화한 순서와 달라져요.
    if (isMissing && now.getTime() - Date.parse(call.dateUpdated) < WAIT_MS) break;
    const number = known.length + made.length + 1;
    if (voice) {
      await mkdir(`${here}/originals`, { recursive: true });
      await writeFile(`${here}/originals/${voiceFileOf(name, number)}`, voice);
    }
    made.push({
      number,
      date: inKorea(new Date(call.dateCreated)).slice(0, 10),
      recordedAt: inKorea(now),
      friend: numbers?.friend ?? null,
      calledBy: call.direction === "outbound" ? "friend" : "me",
      seconds: call.duration,
      words: numbers?.words ?? null,
      wordsPerMinute: numbers ? Math.round(numbers.words / (call.duration / 60)) : null,
      level: numbers?.level ? levelOf(numbers.level) : null,
      voice: voice && fingerprintOf(voice),
      callId: call.callId,
    });
  }
  return made;
}

/**
 * 통화마다 그 한 줄만 담은 파일을 둬요. 자동 작업이 이 파일의 지문을 비트코인에 새겨요.
 * 기록 전체를 새기면 통화가 늘 때마다 새 날짜가 되어서, 지난 통화가 그때 있었다는 증거가 되지 않아요.
 */
async function writeRows(here: string, name: Name, calls: Entry[]): Promise<void> {
  await mkdir(`${here}/bitcoin`, { recursive: true });
  for (const call of calls) {
    const path = `${here}/bitcoin/${fileNameOf(name, call.number)}.json`;
    if (!existsSync(path)) await writeFile(path, `${JSON.stringify(call)}\n`);
  }
}

/** 본인이 열어 둔 녹음의 주소예요. 바꿔 넣은 녹음이 섞이지 않게 지문이 기록과 같은 것만 실어요. */
async function openVoicesOf(here: string, name: Name, calls: Entry[]): Promise<string[]> {
  const open: string[] = [];
  for (const { number, voice } of calls) {
    const file = `voices/${voiceFileOf(name, number)}`;
    if (!existsSync(`${here}/${file}`)) continue;
    if (fingerprintOf(await readFile(`${here}/${file}`)) === voice) open.push(`${SITE}/${file}`);
  }
  return open;
}

/** 통화 하나를 한 줄로 적어서, 커밋마다 무엇이 더해졌는지 바로 보이게 해요. */
function textOf(guide: object, calls: Entry[]): string {
  const head = JSON.stringify(guide, null, 2).slice(0, -"\n}".length);
  const lines = calls.map((call) => `    ${JSON.stringify(call)}`).join(",\n");
  return `${head},\n  "calls": [\n${lines}\n  ]\n}\n`;
}

function levelOf(level: NonNullable<Numbers["level"]>): Entry["level"] {
  const [value, give] = [rounded(level.value), rounded(level.give)];
  const [low, high] = [gradeOf(value - give), gradeOf(value + give)];
  return { value, give, grades: low === high ? low : `${low}~${high}` };
}

const gradeOf = (value: number) =>
  GRADES.reduce((near, one) =>
    Math.abs(one[1] - value) <= Math.abs(near[1] - value) ? one : near,
  )[0];
const rounded = (value: number) => Math.round(value * 100) / 100;
const fileNameOf = (name: Name, number: number) => `${name}-${String(number).padStart(4, "0")}`;
const voiceFileOf = (name: Name, number: number) => `${fileNameOf(name, number)}.wav`;
const fingerprintOf = (file: Buffer) => createHash("sha256").update(file).digest("hex");
const inKorea = (at: Date) =>
  `${at.toLocaleString("sv-SE", { timeZone: "Asia/Seoul" }).replace(" ", "T")}+09:00`;

async function callsSince(options: Options, phone: string, day: string): Promise<PhoneCall[]> {
  const query = new URLSearchParams({
    number: phone,
    since: `${day}T00:00:00+09:00`,
    pageSize: String(MOST_AT_ONCE),
  });
  const response = await askPhoneCompany(options, `calls?${query}`);
  if (!response.ok) throw new Error(`통화 기록을 읽지 못했어요: ${response.status}`);
  const { data, meta } = (await response.json()) as { data: PhoneCall[]; meta: { total: number } };
  // 다 읽지 못한 채로 남기면 빠진 통화가 생겨요.
  if (meta.total > MOST_AT_ONCE) throw new Error("한 번에 읽을 수 있는 것보다 통화가 많아요.");
  return data
    .filter(({ duration }) => duration > 0)
    .sort((a, b) => Date.parse(a.dateCreated) - Date.parse(b.dateCreated));
}

async function voiceOf(options: Options, call: PhoneCall): Promise<Buffer | null> {
  if (!call.recordingUrl) return null;
  const signed = await askPhoneCompany(options, `recordings/${call.callId}`);
  const url = signed.headers.get("location");
  if (signed.status !== 302 || !url) throw new Error(`녹음을 받지 못했어요: ${signed.status}`);
  const file = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!file.ok) throw new Error(`녹음 파일을 받지 못했어요: ${file.status}`);
  return Buffer.from(await file.arrayBuffer());
}

async function numbersOf(call: PhoneCall): Promise<Numbers | undefined> {
  const response = await fetch(`${FRIENDS}/numbers/${call.callId}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`숫자를 받지 못했어요: ${response.status}`);
  return (await response.json()) as Numbers;
}

function askPhoneCompany({ apiKey, accountId }: Options, path: string): Promise<Response> {
  return fetch(`${PHONE_COMPANY}/v1/accounts/${accountId}/${path}`, {
    headers: { authorization: `Bearer ${apiKey}` },
    // 녹음은 잠깐만 열리는 다른 주소로 보내 줘요. 그쪽에는 키를 보내지 않아요.
    redirect: "manual",
    signal: AbortSignal.timeout(30_000),
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const setting = (name: string) => {
    const value = process.env[name];
    if (!value) throw new Error(`${name}이 없어요.`);
    return value;
  };
  const changed = await record({
    apiKey: setting("PHONE_KEY"),
    accountId: setting("PHONE_ACCOUNT"),
    people: [
      { name: "a", phone: setting("NUMBER_A") },
      { name: "b", phone: setting("NUMBER_B") },
    ],
    here: import.meta.dirname,
  });
  console.log(changed.length > 0 ? `달라진 기록: ${changed.join(", ")}` : "새로 남길 것이 없어요.");
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, `files<<END\n${changed.join("\n")}\nEND\n`);
  }
}
