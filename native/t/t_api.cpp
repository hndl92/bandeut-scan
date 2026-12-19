#include <vector>
// 앱 다리 함수를 PC 에서.
//  펴기:   t_api <사진> <결과 폴더> <작업본 가로> <작업본 세로> <돌림> <긴 변> <flags> <f35> <모서리 8개>
//  모서리: t_api corners <사진> <작업본 가로> <작업본 세로> <돌림>
#include "../eng/bd_api.h"
#include <cstdio>
#include <cstdlib>
#include <cstring>
int main(int ac, char** av) {
  if (ac >= 6 && !strcmp(av[1], "op")) { std::vector<double> v; for (int i = 6; i < ac; i++) v.push_back(atof(av[i])); printf("%s", bd::opFile(av[2], av[3], av[4], v.data(), (int)v.size(), atoi(av[5])).c_str()); return 0; }   // t_api op <op> <사진> <폴더> <돌림> <값...>
  if (ac >= 6 && !strcmp(av[1], "corners")) { printf("%s", bd::cornersFile(av[2], atof(av[3]), atof(av[4]), atoi(av[5])).c_str()); return 0; }
  if (ac < 17) return 2; double q[8]; for (int i = 0; i < 8; i++) q[i] = atof(av[9 + i]);
  std::string st = bd::scanFile(av[1], av[2], q, atof(av[3]), atof(av[4]), atoi(av[5]), atof(av[6]), atoi(av[7]), atof(av[8])); printf("%s", st.c_str()); return 0; }
