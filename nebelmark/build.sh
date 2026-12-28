#!/bin/sh
# Checks, tests and builds the game into nebelmark.wasm.
set -eu
cd "$(dirname "$0")/blood"
PATH="$HOME/.blood/bin:$PATH"
blood check
blood test
blood build nebelmark.root -o ../nebelmark.wasm --cdylib --target wasm32-unknown-unknown
ls -l ../nebelmark.wasm
