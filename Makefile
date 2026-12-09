PORT ?= 8080

install:
	npm ci

setup: install

build:

start:
	npm start

lint:
	npm run lint

test:
	npm test -s
