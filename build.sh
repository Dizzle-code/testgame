#!/bin/sh
# Checks, tests and builds the game into docs/aderlass.wasm.
set -eu
cd "$(dirname "$0")/game"
PATH="$HOME/.blood/bin:$PATH"
blood check
blood test
blood build aderlass.root -o ../docs/aderlass.wasm --cdylib --target wasm32-unknown-unknown
ls -l ../docs/aderlass.wasm
