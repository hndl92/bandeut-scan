# ml2 — 시험 화면의 두 번째 모서리 모델 (12-14, 판 1214i)

- docaligner_t8.onnx: DocAligner fastvit_t8 (DocsaidLab, Apache-2.0 — LICENSE-docaligner.txt). 원본 파일 이름 fastvit_t8_h_e_bifpn_256_fp32.onnx, 개발사 구글 드라이브에서 받음. 입력 256×256 RGB(0~1), 출력 모서리 4개 확률 지도 128×128.
- ort.wasm.min.mjs, ort-wasm-simd-threaded.mjs/.wasm: onnxruntime-web 1.31.1 전체판(MIT — LICENSE-onnxruntime.txt). ml/의 작게 줄인 판에는 이 모델이 쓰는 Einsum 계산이 없어서 따로 둠.
- 문서 모드에서만 씀. 책은 거의 못 봄(정지 사진 29장 중 2장).
