# 반듯 스캔

by njaykim

휴대폰으로 찍은 서류·표·노트 사진을 반듯한 스캔본으로 만드는 Android 앱입니다.

- 종이 모서리 자동 검출 (모서리 점·변 막대로 직접 조정, 선·글자줄에 자석처럼 붙음)
- 원근 보정, 표선·글자줄 굴곡 펴기
- 그림자·얼룩 제거, 흰 배경, 흑백본·컬러본, 원색본(도표·그림의 색을 사진 그대로 살리고 그림자·종이색만 정리)
- 인터넷 연결 없이 작동하고, 사진은 휴대폰 밖으로 나가지 않습니다
- 여러 장을 한꺼번에: 장마다 모서리를 확인하고, 결과도 넘겨 보며 장마다 컬러·원색·흑백·진하기를 정해 한 장씩 또는 모두 저장
- 갤러리의 `반듯스캔` 앨범에 저장, 다른 앱으로 공유, 갤러리에서 '공유 → 반듯스캔'으로 바로 열기

## 설치

[Releases](../../releases/latest) 에서 `bandeut-scan-v2.0.x.apk` 를 휴대폰으로 받아 설치합니다.
(처음 한 번 '출처를 알 수 없는 앱 설치'를 허용해야 할 수 있습니다.)

## 구조

- `android/` Android 프로젝트 (WebView + 앱 안에 들어 있는 스캔 화면과 OpenCV.js 4.10)
- `android/app/src/main/assets/index.html` 스캔 화면
- `.github/workflows/android-app.yml` 서명된 APK를 빌드해 Releases에 올림
  (저장소 Secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`)
