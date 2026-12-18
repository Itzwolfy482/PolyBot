FROM node:20-alpine

WORKDIR /polybot

COPY package*.json ./
RUN npm install

COPY . .

# Persist the database outside the container
VOLUME /polybot/data

# Secrets come from the runtime environment (e.g. `docker run --env-file .env`),
# so commands are registered at startup rather than at build time
CMD ["sh", "-c", "npm run deploy; exec npm start"]
