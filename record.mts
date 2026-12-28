// 전화 회사에 남은 통화 기록과 녹음을 읽어서, 통화마다 calls/0001.json처럼 파일을 하나씩 남겨요.
// GitHub Actions가 한 시간마다 돌리고 새 파일에 서명해요. 같은 통화는 언제 다시 돌려도 똑같은 파일이 돼요.
import { createHash } from "node:crypto";
import { access, appendFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

/** 통화를 녹음하기 시작한 날. 이날부터 한 통화는 하나도 빠짐없이 남겨요. */
const FIRST_DAY = "2026-12-28";
const PHONE_COMPANY = "https://api.koreaaitel.com";
/** 전화를 거는 친구들의 서버. 통화를 받아쓴 글에서 영어 낱말을 세고 수준을 짐작해요. */
const FRIENDS = "https://got-a-minute-production.up.railway.app";
/** 통화가 막 끝나면 녹음이나 숫자가 아직 없기도 해요. 이만큼 기다려도 없으면 없다고 남겨요. */
const WAIT_MS = 6 * 60 * 60_000;
const MOST_AT_ONCE = 100;

/** 통화 한 번의 기록이에요. */
export interface Entry {
  /** 1부터 하나씩 늘어요. 빠진 번호가 있으면 누가 지운 거예요. */
  number: number;
  /** 한국 시간으로 통화한 날 */
  date: string;
  friend: string | null;
  calledBy: "friend" | "me";
  /** 전화 회사가 잰 통화 시간 */
  seconds: number;
  /** 내가 영어로 한 낱말 수 */
  words: number | null;
  /** 이 통화까지 듣고 짐작한 수준. OPIc으로 치면 1은 NH, 2는 IL, 3은 IM, 4는 IH, 5는 AL쯤이에요. */
  level: { value: number; give: number } | null;
  /** 녹음 파일 전체의 SHA-256 지문. 녹음하지 않은 통화면 null이에요. */
  voice: string | null;
  /** 전화 회사가 통화에 붙인 이름 */
  callId: string;
}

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

export interface Options {
  apiKey: string;
  accountId: string;
  /** 내 전화번호 */
  number: string;
  /** calls와 voices가 있는 폴더 */
  here: string;
  /** 녹음 원본을 보관하는, 나만 보는 폴더 */
  vault: string;
  now?: Date;
}

const nameOf = (number: number) => String(number).padStart(4, "0");
const dayOf = (at: string) =>
  new Date(at).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });

/** 아직 남기지 않은 통화를 오래된 것부터 남기고, 새로 만든 파일의 이름을 돌려줘요. */
export async function record(options: Options): Promise<string[]> {
  const { here, vault, now = new Date() } = options;
  await mkdir(`${here}/calls`, { recursive: true });
  await mkdir(vault, { recursive: true });
  const known = await entriesIn(here);
  const made: string[] = [];
  for (const call of await callsSince(options, known.at(-1)?.date ?? FIRST_DAY)) {
    if (known.some(({ callId }) => callId === call.callId)) continue;
    const [numbers, voice] = [await numbersOf(call), await voiceOf(options, call)];
    const isMissing = !numbers || (call.recording && !voice);
    // 여기서 건너뛰고 다음 통화를 먼저 남기면 번호가 통화한 순서와 달라져요.
    if (isMissing && now.getTime() - Date.parse(call.dateUpdated) < WAIT_MS) break;
    const number = known.length + 1;
    const entry: Entry = {
      number,
      date: dayOf(call.dateCreated),
      friend: numbers?.friend ?? null,
      calledBy: call.direction === "outbound" ? "friend" : "me",
      seconds: call.duration,
      words: numbers?.words ?? null,
      level: numbers?.level
        ? { value: rounded(numbers.level.value), give: rounded(numbers.level.give) }
        : null,
      voice: voice && createHash("sha256").update(voice).digest("hex"),
      callId: call.callId,
    };
    if (voice) await writeFile(`${vault}/${nameOf(number)}.wav`, voice);
    const file = `calls/${nameOf(number)}.json`;
    await writeFile(`${here}/${file}`, `${JSON.stringify(entry, null, 2)}\n`);
    known.push(entry);
    made.push(file);
  }
  return made;
}

/** 웹페이지가 한 번에 읽을 목록이에요. 녹음을 열어 둔 통화에는 표시를 해요. */
export async function listFor(here: string): Promise<(Entry & { isOpen: boolean })[]> {
  const entries = await entriesIn(here);
  return Promise.all(
    entries.map(async (entry) => ({
      ...entry,
      isOpen: await access(`${here}/voices/${nameOf(entry.number)}.wav`).then(
        () => true,
        () => false,
      ),
    })),
  );
}

async function entriesIn(here: string): Promise<Entry[]> {
  const files = (await readdir(`${here}/calls`)).filter((name) => name.endsWith(".json")).sort();
  return Promise.all(
    files.map(async (name) => JSON.parse(await readFile(`${here}/calls/${name}`, "utf8"))),
  );
}

async function callsSince(options: Options, day: string): Promise<PhoneCall[]> {
  const query = new URLSearchParams({
    number: options.number,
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

async function numbersOf(
  call: PhoneCall,
): Promise<{ friend: string; words: number; level: Entry["level"] } | undefined> {
  const response = await fetch(`${FRIENDS}/numbers/${call.callId}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`숫자를 받지 못했어요: ${response.status}`);
  return response.json();
}

function askPhoneCompany({ apiKey, accountId }: Options, path: string): Promise<Response> {
  return fetch(`${PHONE_COMPANY}/v1/accounts/${accountId}/${path}`, {
    headers: { authorization: `Bearer ${apiKey}` },
    // 녹음은 잠깐만 열리는 다른 주소로 보내 줘요. 그쪽에는 키를 보내지 않아요.
    redirect: "manual",
    signal: AbortSignal.timeout(30_000),
  });
}

const rounded = (value: number) => Math.round(value * 100) / 100;

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const setting = (name: string) => {
    const value = process.env[name];
    if (!value) throw new Error(`${name}이 없어요.`);
    return value;
  };
  const here = import.meta.dirname;
  const made = await record({
    apiKey: setting("PHONE_KEY"),
    accountId: setting("PHONE_ACCOUNT"),
    number: setting("MY_NUMBER"),
    here,
    vault: setting("VAULT"),
  });
  await writeFile(`${here}/calls.json`, JSON.stringify(await listFor(here)));
  console.log(made.length > 0 ? `새로 남긴 통화: ${made.join(", ")}` : "새로 남길 통화가 없어요.");
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, `files<<END\n${made.join("\n")}\nEND\n`);
  }
}
