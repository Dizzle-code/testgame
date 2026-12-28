#!/bin/sh
# Checks, tests and builds the game into docs/herzwacht.wasm.
set -eu
cd "$(dirname "$0")/game"
PATH="$HOME/.blood/bin:$PATH"
blood check
blood test
blood build herzwacht.root -o ../docs/herzwacht.wasm --cdylib --target wasm32-unknown-unknown
ls -l ../docs/herzwacht.wasm
