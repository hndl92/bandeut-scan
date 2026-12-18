#!/bin/sh
# sh build.sh <이름>  → t/<이름> (엔진 소스 전부 + t/<이름>.cpp)
O=/home/claude/work/native/ocv_x86; cd /home/claude/work/native/t && g++ -O2 -std=c++17 -ffp-contract=off -Wall -Wno-misleading-indentation -I/home/claude/work/native/llvm/libc -DLIBC_NAMESPACE=bdlibc $1.cpp ../eng/*.cpp -I$O/include/opencv4 -L$O/lib -L$O/lib/opencv4/3rdparty -lopencv_imgcodecs -lopencv_imgproc -lopencv_core -llibjpeg-turbo -llibpng -lzlib -lpthread -ldl -o $1
