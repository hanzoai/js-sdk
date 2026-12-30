.DEFAULT_GOAL := build
.PHONY: build test clean

build:
	bun run build

test:
	bun run test

clean:
	rm -rf dist tsconfig.tsbuildinfo
