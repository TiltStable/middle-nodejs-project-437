PORT ?= 8080

.PHONY: install setup build start lint test contract

install:
	npm ci

setup: install

build:
	npm run build

start:
	npm start

lint:
	npm run lint

test:
	npm test -s

contract:
	npx tsp compile contract
