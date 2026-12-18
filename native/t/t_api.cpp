// 앱 다리 함수(scanFile)를 PC 에서: JPEG 파일 + 모서리 → 결과 폴더. 쓰는 법: t_api <사진.jpg> <결과 폴더> <작업본 가로> <작업본 세로> <돌림> <모서리 8개>
#include "../eng/bd_api.h"
#include <cstdio>
#include <cstdlib>
int main(int ac, char** av) { if (ac < 14) return 2; double q[8]; for (int i = 0; i < 8; i++) q[i] = atof(av[6 + i]);
  std::string st = bd::scanFile(av[1], av[2], q, atof(av[3]), atof(av[4]), atoi(av[5]), 2800, 0, 0); printf("%s\n", st.c_str()); return st == "ok" ? 0 : 1; }
