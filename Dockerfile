# Same runtime for build and serve, so a multi-stage build would add
# nothing: the frontend package ships a ready bundle.
FROM node:26-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .
RUN npm run build

ENV NODE_ENV=production
CMD ["npm", "start"]
