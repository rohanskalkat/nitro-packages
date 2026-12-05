#!/bin/bash
set -e
if which swift >/dev/null; then
  find packages -path '*/ios/*.swift' -type f -print0 2>/dev/null | while read -d $'\0' file; do
    swift format --in-place "$file"
  done
  echo "Swift format done!"
else
  echo "error: swift not installed, install the toolchain with Xcode."
  exit 1
fi
