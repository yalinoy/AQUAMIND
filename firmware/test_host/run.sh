#!/bin/sh
# מריצים מתוך התיקייה הראשית של האפליקציה: sh firmware/test_host/run.sh
set -e
npx vitest run tests/trace.test.ts
cd firmware/test_host
g++ -std=c++17 -O1 -Wall -Wextra -fsanitize=address,undefined -I../lib/KitCore/src compare.cpp ../lib/KitCore/src/KitCore.cpp -o compare
./compare trace.txt
