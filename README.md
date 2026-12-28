# 전화로 늘려 가는 영어

AI 친구와 실제 전화로 나눈 영어 통화의 기록이에요. 통화가 끝날 때마다 저절로 쌓이고, 저도 고치거나 뺄 수 없어요.

**[기록 보기](https://genie49.github.io/english-log/)**

## 통화 한 번이 기록되는 길

1. [전화 회사](https://koreaaitel.com)가 통화를 통째로 녹음해요. 저는 이 파일을 지울 수는 있어도 고치거나 바꿔 넣을 수는 없어요.
2. 한 시간마다 [GitHub Actions](.github/workflows/record.yml)가 전화 회사에서 통화 시간과 녹음을 읽고, [제가 만든 서버](https://github.com/genie49/got-a-minute)에서 영어 낱말 수와 짐작한 수준을 받아요. 읽는 코드는 [record.mts](record.mts)예요.
3. 통화마다 [calls](calls)에 파일이 하나씩 생겨요. 번호는 1부터 차례로 붙고, 녹음은 파일 전체의 SHA-256 지문으로 들어가요.
4. GitHub가 새 파일에 [서명](https://docs.github.com/en/actions/concepts/security/artifact-attestations)하고, 서명한 때는 지울 수 없는 [공개 장부](https://docs.sigstore.dev/logging/overview/)에 남아요.

그래서 나중에 숫자를 바꾸면 서명이 맞지 않고, 새로 서명하면 통화한 날보다 한참 뒤의 날짜가 찍혀요. 통화를 빼면 번호가 비어요.

## 확인하기

웹페이지에서 **확인**을 누르거나, [GitHub CLI](https://cli.github.com)로 직접 확인해요.

```sh
git clone https://github.com/genie49/english-log && cd english-log
gh attestation verify calls/0001.json --repo genie49/english-log \
  --signer-workflow genie49/english-log/.github/workflows/record.yml
```

열어 둔 녹음은 [voices](voices)에 있어요. 지문이 기록의 `voice`와 같으면 그때 그 녹음이에요.

```sh
shasum -a 256 voices/0001.wav
```

## 이 기록만으로는 알 수 없는 것

- 낱말 수와 수준은 서버가 통화를 받아쓴 글로 센 값이에요. 전화 회사나 GitHub가 센 것이 아니라서, 맞는지는 녹음을 들어 봐야 알 수 있어요.
- 수준은 [통화에서 한 말로 짐작한 값](https://github.com/genie49/got-a-minute/blob/main/docs/experiments/0002-speaking-level.md)이에요. OPIc 등급 이름을 빌렸을 뿐 공식 성적이 아니에요.
- 목소리의 주인이 저인지도 들어 봐야 알 수 있어요.
