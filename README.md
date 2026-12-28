# 전화로 늘려 가는 영어

AI 친구와 실제 전화로 나눈 영어 통화의 기록이에요. 통화가 끝날 때마다 저절로 쌓이고, 본인이 나중에 고치거나 빼도 드러나요. 통화마다 지문을 비트코인에도 새겨요.

## AI가 읽는 주소

| 누구의 기록 | 주소 |
| --- | --- |
| 이 저장소 주인 | <https://genie49.github.io/english-log/a.json> |
| 함께 쓰는 사람 | <https://genie49.github.io/english-log/b.json> |

키 없이 누구나 읽을 수 있어요. 칸마다 무슨 뜻인지와 확인하는 방법도 파일 안에 적혀 있어서, AI에게는 주소만 주면 돼요.

> https://genie49.github.io/english-log/a.json 을 읽고, 서명이 맞는지 확인한 다음 영어가 얼마나 늘었는지 알려 줘.

통화 하나는 한 줄이에요. 아래는 지어낸 값이에요.

```json
{"number":1,"date":"2027-01-02","recordedAt":"2027-01-02T21:17:09+09:00","friend":"Victor","calledBy":"friend","seconds":412,"words":188,"wordsPerMinute":27,"level":{"value":2.1,"give":0.9,"grades":"NH~IM"},"voice":"9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08","callId":"CAexample"}
```

## 왜 본인도 고칠 수 없나요

1. [전화 회사](https://koreaaitel.com)가 통화를 통째로 녹음해요. 본인은 이 파일을 지울 수는 있어도 고치거나 바꿔 넣을 수는 없어요.
2. 한 시간마다 [GitHub Actions](.github/workflows/record.yml)가 전화 회사에서 통화 시간과 녹음을 직접 읽고, [저장소 주인이 만든 서버](https://github.com/genie49/got-a-minute)에서 영어 낱말 수와 짐작한 수준을 받아요. 읽는 코드는 [record.mts](record.mts)예요. 녹음은 파일 전체의 SHA-256 지문으로 들어가요.
3. GitHub가 파일에 [서명](https://docs.github.com/en/actions/concepts/security/artifact-attestations)하고, 서명한 때를 지울 수 없는 [공개 장부](https://docs.sigstore.dev/logging/overview/)에 남겨요. 커밋 날짜는 누구나 마음대로 적을 수 있지만 이 서명은 GitHub Actions만 만들 수 있어요.
4. 통화 한 줄마다 지문을 [비트코인 블록체인](https://opentimestamps.org)에도 새겨요. 저장소 주인이 이 저장소를 지우거나 이력을 고쳐 써도, GitHub가 사라져도, 블록에 새긴 날짜는 바꿀 수 없어요. 지난 통화를 고치거나 빼서 번호를 다시 매기면 새로 새겨야 해서 날짜가 늦어져요.
5. 다음 통화를 더하기 전에 지금 파일의 서명부터 확인해요. 손으로 고친 기록에는 이어 쓰지 않고 멈춰요.

코드를 바꿔서 다르게 적게 하면 그 [이력](https://github.com/genie49/english-log/commits/main)이 남아요.

## 확인하기

[GitHub CLI](https://cli.github.com)로 확인해요.

```sh
curl -sO https://genie49.github.io/english-log/a.json
gh attestation verify a.json --repo genie49/english-log \
  --signer-workflow genie49/english-log/.github/workflows/record.yml
```

통화 하나가 그때 정말 있던 기록인지는 GitHub 없이 확인해요. 첫 통화라면 이렇게 해요.

```sh
curl -sO https://genie49.github.io/english-log/bitcoin/a-0001.json
curl -sO https://genie49.github.io/english-log/bitcoin/a-0001.json.ots
uvx --from opentimestamps-client ots --no-bitcoin verify a-0001.json.ots
```

나온 블록의 merkle root를 [아무 비트코인 탐색기](https://blockstream.info)에서 견줘요. 같으면 그 줄은 그 블록의 시각보다 먼저 있었어요. 새기는 데 몇 시간 걸려서, 갓 남긴 통화는 아직 `Pending`이에요.

`openVoices`에 있는 녹음은 받아서 들을 수 있어요. 지문이 그 통화의 `voice`와 같으면 그때 그 녹음이에요.

```sh
curl -sO https://genie49.github.io/english-log/voices/a-0001.wav
shasum -a 256 a-0001.wav
```

## 이 기록만으로는 알 수 없는 것

- 낱말 수와 수준은 서버가 통화를 받아쓴 글로 센 값이에요. 전화 회사나 GitHub가 센 것이 아니라서, 맞는지는 녹음을 들어 봐야 알 수 있어요.
- 수준은 [통화에서 한 말로 짐작한 값](https://github.com/genie49/got-a-minute/blob/main/docs/experiments/0002-speaking-level.md)이에요. OPIc 등급 이름을 빌렸을 뿐 공식 성적이 아니에요.
- 목소리의 주인이 본인인지도 들어 봐야 알 수 있어요.
