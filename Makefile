PORT ?= 8080

.PHONY: install setup build start lint test contract migrate seed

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

migrate:
	node src/db/run.js migrate

seed:
	node src/db/run.js seed
