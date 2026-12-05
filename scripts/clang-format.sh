#!/bin/bash
set -e
if which clang-format >/dev/null; then
  find packages \( -path '*/cpp/*' -o -path '*/ios/*' -o -path '*/android/src/main/cpp/*' \) -type f \( -name "*.h" -o -name "*.hpp" -o -name "*.cpp" -o -name "*.m" -o -name "*.mm" -o -name "*.c" \) -print0 2>/dev/null | while read -d $'\0' file; do
    clang-format -style=file:./config/.clang-format -i "$file"
  done
  echo "C++ format done!"
else
  echo "error: clang-format not installed."
  exit 1
fi
